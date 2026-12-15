/* Download actual market-analysis PowerPoints for visual inspection. */
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const BASE=process.env.BAROMETER_URL||'http://127.0.0.1:8765/';
const OUT=process.env.PPTX_AUDIT_DIR||'pptx-visual-audit';
async function otherPages(browser){
 const xml=(file,member)=>execFileSync('unzip',['-p',file,member],{encoding:'utf8'});
 const decode=s=>s.replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'");
 const strings=source=>Array.from(source.matchAll(/<a:t>(.*?)<\/a:t>/gs),m=>decode(m[1]));
 for(const width of [1440,390]){
  const mobile=width<800,page=await browser.newPage({viewport:{width,height:900},isMobile:mobile,hasTouch:mobile,acceptDownloads:true,deviceScaleFactor:1});
  try{
   await page.goto(BASE,{waitUntil:'domcontentloaded'});
   await page.waitForFunction(()=>document.querySelector('#market-overview .mo-company')&&document.querySelector('#mo-cr-history .mo-line-svg')&&window.FBQuarterly?.period,{},{timeout:60000});
   if(mobile){
    await page.locator('[data-mo-scope="norway"]').click();
    await page.locator('[data-mo-mode="ytd"]').click();
   }
   await page.locator('#mo-profitability-panel select').selectOption('Gjensidige');
   await page.locator('[data-mo-trend-metric="loss"]').click();
   const ranking=page.locator('#market-overview'),period=await ranking.getAttribute('data-period');
   const expectedNames=await ranking.locator('.mo-name button').allTextContents();
   const expectedRank=await ranking.locator('.mo-company .mo-bar-area').evaluateAll(es=>es.map(e=>e.getAttribute('aria-label')));
   const expectedHistory=await page.locator('#mo-cr-history .mo-history-values thead th').allTextContents();
   const overviewTitles=await Promise.all([ranking.locator('.mo-heading h2').innerText(),page.locator('#mo-profitability-panel h2').innerText(),page.locator('#mo-cr-history h2').innerText()]);
   const dialog=page.locator('.ma-pptx-dialog');
   const download=async(name)=>{
    await dialog.screenshot({path:path.join(OUT,name+'-dialog.png')});
    const promise=page.waitForEvent('download',{timeout:180000});
    await dialog.locator('[data-ma-pptx-footer] .ma-pptx-button').click();
    const result=await promise,file=path.join(OUT,name+'.pptx');
    await result.saveAs(file);
    const members=execFileSync('unzip',['-Z1',file],{encoding:'utf8'}).split('\n');
    await dialog.getByRole('button',{name:'Lukk',exact:true}).click();
    return {file,members,slides:members.filter(n=>/^ppt\/slides\/slide\d+\.xml$/.test(n))};
   };
   await page.locator('[data-ma-pptx-open="overview"]').click();
   await dialog.waitFor();
   assert.ok((await dialog.locator('[data-ma-pptx-summary]').innerText()).includes(period));
   if(mobile)assert.match(await dialog.locator('[data-ma-pptx-summary]').innerText(),/Norge.*HIÅ/);
   const chosen=await dialog.locator('input:checked').evaluateAll(els=>els.map(e=>e.value));
   assert.deepEqual(chosen,['overview-ranking','overview-profitability','overview-history']);
   await dialog.getByRole('button',{name:'Fjern alle'}).click();
   assert.ok(await dialog.locator('[data-ma-pptx-footer] .ma-pptx-button').isDisabled());
   await dialog.getByRole('button',{name:'Velg alle'}).click();
   const overview=await download('05-markedsoversikt-'+width);
   assert.equal(overview.slides.length,3);
   for(let i=0;i<3;i++){
    const slide=xml(overview.file,'ppt/slides/slide'+(i+1)+'.xml');
    assert.ok(strings(slide).includes(overviewTitles[i]),'Exact chart title');
    assert.match(slide,/offisielle rapporter/);
    assert.match(slide,/<p:pic>/);
   }
   const rankNotes=strings(xml(overview.file,'ppt/notesSlides/notesSlide1.xml')).join(' ');
   for(const name of expectedNames)assert.ok(rankNotes.includes(name),'Rank company '+name);
   for(const label of expectedRank)assert.ok(rankNotes.includes(label),'Exact ranking data '+label);
   const historyNotes=strings(xml(overview.file,'ppt/notesSlides/notesSlide3.xml')).join(' ');
   for(const q of expectedHistory)assert.ok(historyNotes.includes(q),'Exact history period '+q);
   console.log('PPTX_OVERVIEW_PASS',width,period,overview.slides.length);
   if(mobile)await page.locator('.exec-mobile-toggle').click();
   await page.locator('#nav-summary').click();
   await page.locator('#results-comparison table').waitFor();
   if(mobile)await page.locator('#results-comparison select').selectOption('H3');
   const table=page.locator('#results-comparison table');
   const expected=await table.evaluate(t=>Array.from(t.rows,row=>Array.from(row.cells,cell=>{
    const clone=cell.cloneNode(true),prior=clone.querySelector('.table-prior')?.textContent.trim()||'',arrow=clone.querySelector('.qoq')?.textContent.trim()||'';
    clone.querySelectorAll('.table-prior,.qoq').forEach(e=>e.remove());
    return [clone.textContent.trim(),prior,arrow].filter(Boolean);
   })));
   const title=await page.locator('#results-comparison h2').innerText();
   await page.locator('[data-ma-pptx-open="results"]').click();
   assert.ok(await dialog.locator('input[value="results-table"]').isChecked());
   const results=await download('06-resultatsammenligning-'+width);
   assert.equal(results.slides.length,1);
   const result=xml(results.file,'ppt/slides/slide1.xml'),values=strings(result);
   assert.ok(values.includes(title));
   assert.match(result,/Finans Norge/);
   assert.ok(!result.includes('<p:pic>'),'Comparison values are native PowerPoint text');
   for(const row of expected)for(const cell of row)for(const value of cell)assert.ok(values.some(v=>v.trim()===value),'Exact editable cell value '+value);
   const notes=strings(xml(results.file,'ppt/notesSlides/notesSlide1.xml')).join(' ');
   for(const row of expected)assert.ok(notes.includes(row.map(cell=>cell.join(' ')).join(' | ')),'Original row in notes');
   console.log('PPTX_RESULTS_PASS',width,title,expected.length-1,'companies');
  }finally{await page.close();}
 }
}
async function main(){
 await fs.mkdir(OUT,{recursive:true});
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox']});
 try{
  for(const cfg of [
   {name:'01-fremtind-total-yoy',width:1440,company:'Fremtind',segment:'T',comparison:'yoy',product:'5',display:'top',history:'all',charts:null},
   {name:'02-gjensidige-pm-motor-qoq',width:1440,company:'Gjensidige',segment:'P',comparison:'qoq',product:'6',display:'all',history:'all',charts:null},
   {name:'03-marked-bm-motor-yoy',width:1440,company:'*',segment:'B',comparison:'yoy',product:'6',display:'grouped',history:'recent',charts:['shares','history','market-growth','heatmap','company-premium','price-volume']},
   {name:'04-mobil-pm-motor-qoq',width:390,company:'Fremtind',segment:'P',comparison:'qoq',product:'6',display:'top',history:'recent',charts:['shares','history-bars','company-premium']}
  ]){
   const page=await browser.newPage({viewport:{width:cfg.width,height:900},isMobile:cfg.width<800,hasTouch:cfg.width<800,acceptDownloads:true,deviceScaleFactor:1});
   page.on('pageerror',error=>console.error('PAGE ERROR',error.message));
   await page.goto(BASE,{waitUntil:'domcontentloaded'});
   await page.waitForFunction(()=>window.FBMarketAnalysis&&window.FBQuarterly?.period&&marketUpload.analysis?.snapshots?.length,{},{timeout:60000});
   if(cfg.width<800)await page.locator('.exec-mobile-toggle').click();
   await page.locator('#nav-market').click();
   const view=page.locator('#market-analysis');await view.waitFor();
   for(const [key,value] of Object.entries({company:cfg.company,segment:cfg.segment,comparison:cfg.comparison,tab:cfg.product,productComparison:cfg.comparison,display:cfg.display,history:cfg.history})){
    await view.locator('[data-ma-filter="'+key+'"]').selectOption(value);
   }
   await view.locator('[data-ma-pptx-open]').click();
   const dialog=page.locator('.ma-pptx-dialog');await dialog.waitFor();
   if(cfg.charts){
    await dialog.getByRole('button',{name:'Fjern alle'}).click();
    for(const id of cfg.charts)await dialog.locator('input[value="'+id+'"]').check();
   }
   const selected=await dialog.locator('input:checked').evaluateAll(els=>els.map(e=>e.value));
   assert.ok(selected.length);
   const expectedHeatmap=selected.includes('heatmap')?await view.locator('[data-ma-chart="heatmap"] table').evaluate(t=>Array.from(t.rows).map(row=>Array.from(row.cells).map(cell=>cell.textContent.trim()))):null;
   const expectedHistory=selected.includes('history')?await view.locator('[data-ma-chart="history"] [data-ma-history-period]').evaluateAll(els=>els.map(e=>e.dataset.maHistoryPeriod)):[];
   await dialog.screenshot({path:path.join(OUT,cfg.name+'-dialog.png')});
   const downloading=page.waitForEvent('download',{timeout:180000});
   await dialog.locator('[data-ma-pptx-footer] .ma-pptx-button').click();
   const download=await downloading;
   const file=path.join(OUT,cfg.name+'.pptx');
   await download.saveAs(file);
   const members=execFileSync('unzip',['-Z1',file],{encoding:'utf8'}).split('\n');
   const slides=members.filter(n=>/^ppt\/slides\/slide\d+\.xml$/.test(n));
   assert.equal(slides.length,selected.length,'Exactly one slide per selected graph');
   const xml=name=>execFileSync('unzip',['-p',file,name],{encoding:'utf8'});
   const decode=s=>s.replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'");
   if(expectedHeatmap){
    const text=Array.from(xml('ppt/slides/slide'+(selected.indexOf('heatmap')+1)+'.xml').matchAll(/<a:t>(.*?)<\/a:t>/gs),m=>decode(m[1]));
    const flat=expectedHeatmap.flat();
    assert.ok(text.length>=flat.length+4,'Every heatmap cell is present in the slide');
    const first=text.indexOf(flat[0]);
    assert.ok(first>=0,'Heatmap heading is present');
    assert.deepEqual(text.slice(first,first+flat.length),flat,'All company and product cells match the website in order');
   }
   if(expectedHistory.length){
    const notes=xml('ppt/notesSlides/notesSlide'+(selected.indexOf('history')+1)+'.xml');
    for(const q of expectedHistory)assert.ok(notes.includes(q),'Full history preserved in speaker notes: '+q);
   }
   assert.ok(members.some(n=>/^ppt\/media\//.test(n)));
   console.log('PPTX_VISUAL_SAMPLE',cfg.name,'graphs='+selected.length,'slides='+slides.length,'bytes='+(await fs.stat(file)).size);
   await fs.writeFile(path.join(OUT,cfg.name+'.json'),JSON.stringify({config:cfg,selected,slides:slides.length},null,2));
   await page.close();
  }
  await otherPages(browser);
 }finally{await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
