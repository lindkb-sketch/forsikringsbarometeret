/* Download actual market-analysis PowerPoints for visual inspection. */
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const BASE=process.env.BAROMETER_URL||'http://127.0.0.1:8765/';
const OUT=process.env.PPTX_AUDIT_DIR||'pptx-visual-audit';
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
 }finally{await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
