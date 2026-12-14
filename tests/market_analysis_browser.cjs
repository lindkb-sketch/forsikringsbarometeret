const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const D=require('../scripts/market_analysis_data.js');
const {workbookFromSnapshot}=require('./fixtures/market_workbook.cjs');
const BASE=process.env.BAROMETER_URL||'https://lindkb-sketch.github.io/forsikringsbarometeret/';
async function zip(page,book){
 return Buffer.from(await page.evaluate(async book=>{
  const z=new JSZip(),ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  z.file('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+book.SheetNames.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+'</Types>');
  z.file('_rels/.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  z.file('xl/workbook.xml','<workbook xmlns="'+ns+'" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'+book.SheetNames.map((n,i)=>'<sheet name="'+esc(n)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>');
  z.file('xl/_rels/workbook.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+book.SheetNames.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'</Relationships>');
  for(const [i,n] of book.SheetNames.entries()){
   const rows=book.Sheets[n].map((row,r)=>'<row r="'+(r+1)+'">'+row.map((v,j)=>v==null?'':typeof v==='number'?'<c r="'+columnName(j)+(r+1)+'"><v>'+v+'</v></c>':'<c r="'+columnName(j)+(r+1)+'" t="inlineStr"><is><t xml:space="preserve">'+esc(v)+'</t></is></c>').join('')+'</row>').join('');
   z.file('xl/worksheets/sheet'+(i+1)+'.xml','<worksheet xmlns="'+ns+'"><sheetData>'+rows+'</sheetData></worksheet>');
  }
  return Array.from(await z.generateAsync({type:'uint8array'}));
 },book));
}
async function main(){
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox']});let checks=0;
 const verify=(ok,name)=>{checks++;assert.ok(ok,name);};
 try{
  for(const width of [1440,320,390,430]){
   const page=await browser.newPage({viewport:{width,height:900},isMobile:width<800,hasTouch:width<800,acceptDownloads:true,deviceScaleFactor:1});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(BASE,{waitUntil:'domcontentloaded'});
   const data=await (await page.request.get(BASE+'data/market_shares.json')).json();
   await page.waitForFunction(()=>window.FBMarketAnalysis&&window.FBQuarterly?.period&&marketUpload.analysis?.snapshots?.length);
   if(width<800)await page.locator('.exec-mobile-toggle').click();
   await page.locator('#nav-market').click();
   const root=page.locator('#market-analysis');await root.waitFor();
   const latest=data.analysis.snapshots.at(-1),expected=D.compare(latest,5,'T',latest.period,'*');
   const viewDates=(analysis,p,range,mode='yoy')=>{const all=D.historyPeriods(analysis,p,'all').filter(q=>mode!=='yoy'||q[1]===p[1]);return range==='recent'?all.slice(-12):all;};
   verify(await root.getAttribute('data-period')===latest.period,'latest market period');
   const automated=data.publication_mode==='automatic';
   verify(await root.locator('.ma-import').isVisible()!==automated,'manual import hidden only for automated publication');
   verify(await root.locator('.ma-source-status').isVisible()===automated,'source status replaces manual import');
   if(automated){
    verify((await root.locator('.ma-source-status').innerText()).includes(latest.period),'source status reports latest quarter');
    verify(await page.locator('#admin-entry').isHidden(),'sidebar import hidden');
    const periods=D.available(data.analysis);
    verify(periods[0]===D.FIRST_PERIOD&&periods.length===D.order(latest.period)-D.order(D.FIRST_PERIOD)+1,'complete published history');
   }
   verify(await root.locator('[data-ma-chart]').count()===12,'default product has twelve panels without invalid count and average charts');
   verify(await root.locator('[data-ma-chart="growth-share"],[data-ma-chart="bubble"]').count()===0,'removed obsolete charts');
   const shareBridge=root.locator('[data-ma-chart="share-waterfall"]');
   verify(await shareBridge.count()===1,'product market share bridge exists');
   verify((await shareBridge.locator('h3').innerText()).includes('markedsandelsutvikling'),'correct product market share chart title');
   if(width===1440){
    // Real browser download: one land-based graph and one product graph.
    await root.locator('[data-ma-filter="comparison"]').selectOption('qoq');
    await root.locator('[data-ma-filter="tab"]').selectOption('6');
    await root.locator('[data-ma-filter="productComparison"]').selectOption('qoq');
    const shareTitle=await root.locator('[data-ma-chart="change"] h3').innerText();
    const productContext=await root.locator('[data-ma-chart="company-premium"] .ma-chart-context').innerText();
    const prior=await root.getAttribute('data-comparison-period');
    await root.locator('[data-ma-pptx-open]').click();
    const dialog=page.locator('.ma-pptx-dialog');
    await dialog.waitFor();
    verify((await dialog.locator('[data-ma-pptx-summary]').innerText()).includes('Forrige kvartal'),'export reflects quarter-on-quarter selection');
    await dialog.getByRole('button',{name:'Fjern alle'}).click();
    verify(await dialog.locator('[data-ma-pptx-footer] .ma-pptx-button').isDisabled(),'empty export prevented');
    await dialog.locator('input[value="change"]').check();
    await dialog.locator('input[value="company-premium"]').check();
    const downloading=page.waitForEvent('download',{timeout:90000});
    await dialog.locator('[data-ma-pptx-footer] .ma-pptx-button').click();
    const download=await downloading;
    verify(download.suggestedFilename().endsWith('.pptx'),'PowerPoint filename');
    const path=await download.path();
    const unzip=(...args)=>require('node:child_process').execFileSync('unzip',args,{encoding:'utf8'});
    const slides=unzip('-Z1',path).split('\n').filter(n=>/^ppt\/slides\/slide\d+\.xml$/.test(n));
    verify(slides.length===2,'exactly one slide per chosen graph');
    const first=unzip('-p',path,'ppt/slides/slide1.xml'),second=unzip('-p',path,'ppt/slides/slide2.xml');
    verify(first.includes(shareTitle)&&first.includes(prior)&&first.includes('Finans Norge'),'first slide title, comparison and source');
    verify(second.includes(productContext.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'))&&second.includes('Bestandspremie per selskap'),'product slide context');
    verify(unzip('-Z1',path).includes('ppt/media/'),'PowerPoint contains embedded chart images');
    await dialog.getByRole('button',{name:'Lukk',exact:true}).click();
    await root.locator('.ma-reset').click();
   }
   const mergerFilter=root.locator('[data-ma-filter="mergers"]');
   verify(await mergerFilter.inputValue()==='adjusted','adjusted is the default');
   verify(await root.locator('[data-ma-filter="history"]').inputValue()==='all','complete history is default');
   verify(await root.locator('[data-ma-filter="company"]').inputValue()==='Fremtind','Fremtind default');
   await mergerFilter.selectOption('reported');
   verify(await root.getAttribute('data-merger-mode')==='reported','reported scope selected');
   await mergerFilter.selectOption('adjusted');
   verify(await root.getAttribute('data-merger-mode')==='adjusted','adjusted scope restored');
   verify((await root.locator('.ma-comparison-info').innerText()).includes('Fusjonsjustert'),'scope identified');
   const orderCards=await root.locator('[data-ma-chart]').evaluateAll(els=>els.map(e=>e.dataset.maChart));
   const historyBars=root.locator('[data-ma-chart="history-bars"]');
   verify(orderCards.indexOf('history-bars')===orderCards.indexOf('history')+1,'historical columns directly below line history');
   verify(await historyBars.locator('.ma-history-fit').count()===1&&await historyBars.locator('.ma-history-scroll').count()===0,'all historical columns fit without scrolling');
   verify((await historyBars.locator('.ma-chart-context').innerText()).includes('Fremtind · Landbasert i alt · Total'),'column chart scope');
   verify((await historyBars.locator('svg').getAttribute('aria-label')).includes('bestandspremier'),'both column metrics identified');
   async function checkHorizontalDates(chart,attribute,dates){
    const labels=await chart.locator('svg ['+attribute+']').allTextContents();
    assert.deepEqual(labels,dates.map(q=>q.slice(0,2)+' '+q.slice(-2)),'short quarter labels');checks++;
    verify(await chart.locator('svg text[transform*="rotate"]').count()===0,'all chart text stays horizontal');
    const separated=await chart.locator('svg ['+attribute+']').evaluateAll(els=>{
     const boxes=els.map(e=>e.getBoundingClientRect());
     return boxes.every((a,i)=>boxes.slice(i+1).every(b=>a.right<=b.left+0.5||b.right<=a.left+0.5||a.bottom<=b.top+0.5||b.bottom<=a.top+0.5));
    });
    verify(separated,'short horizontal quarter labels do not overlap');
   }
   async function checkDetailsButton(chart){
    const details=chart.locator('details.ma-history-values'),summary=details.locator('summary');
    verify(await details.count()===1&&await summary.innerText()==='Se verdier','explicit details control');
    verify(await details.locator('table').isHidden(),'detail table is closed by default');
    await summary.click();
    verify(await details.locator('table').isVisible(),'details control reveals full table');
    await summary.click();
    verify(await details.locator('table').isHidden(),'details control hides table again');
   }
   async function checkHistoryBars(tab,seg,p,mode,range,compareMode='yoy'){
    const historyBars=root.locator('[data-ma-chart="history-bars"]');
    const dates=viewDates(data.analysis,p,range,compareMode),name=await root.locator('[data-ma-filter="company"]').inputValue();
    const source=q=>{const s=D.snapshot(data.analysis,q);return mode==='adjusted'&&s?D.mergerSnapshot(data.analysis,s,q):s;};
    const cohort=name===D.OTHER?D.otherMembers(source(p),p):[];
    const premium=(s,q)=>name===D.OTHER?D.groupValue(s,tab,seg,q,cohort):D.value(s,tab,seg,q,name);
    const expected=dates.map(q=>{
     const prior=D.comparisonPeriod(q,compareMode),s=source(q),prev=source(prior),v=premium(s,q),old=premium(prev,prior),ratio=D.ratio(v,D.value(s,tab,seg,q,'*')),oldRatio=D.ratio(old,D.value(prev,tab,seg,prior,'*'));
     return {q,prior,premium:v,share:v===0?null:ratio,shareChange:D.diff(ratio,oldRatio),growth:D.growth(v,old)};
    });
    assert.deepEqual(await historyBars.locator('[data-ma-bar-period]').evaluateAll(els=>els.map(e=>e.dataset.maBarPeriod)),dates,'same history dates');checks++;
    const actual=await historyBars.locator('rect[data-ma-bar-metric="premium"]').evaluateAll(els=>els.map(e=>[e.dataset.maBarCompany,e.dataset.maBarQuarter,Number(e.dataset.maBarValue)]));
    assert.deepEqual(actual,expected.filter(a=>D.num(a.premium)).map(a=>[name,a.q,a.premium]),'one actual premium column per selected scope and quarter');checks++;
    // Reconcile every source observation in the table and every visible label.
     const max=Math.max(0,...expected.map(a=>D.num(a.premium)?a.premium:0)),divisor=max>=1e6?1e6:max>=1000?1000:1;
     const digits=compareMode==='qoq'?2:1;
     const format=(v,unit)=>D.num(v)?(v>0?'+':'')+D.fmt(v,digits)+' '+unit:'—';
     const table=await historyBars.locator('tr[data-ma-bar-period]').evaluateAll(els=>els.map(e=>Array.from(e.cells,c=>c.textContent)));
     assert.deepEqual(table,expected.map(a=>[a.q,D.num(a.share)?D.fmt(a.share,2)+' %':'—',D.num(a.premium)?D.fmt(a.premium/divisor,2):'—',a.prior,format(a.shareChange,'pp'),format(a.growth,'%')]),'complete table reconciles all source values and reference quarters');checks++;
     const shares=await historyBars.locator('[data-ma-bar-share-label]').evaluateAll(els=>els.map(e=>[e.dataset.maBarCompany,e.dataset.maBarShareLabel,e.dataset.maBarShare===undefined?null:Number(e.dataset.maBarShare)]));
     const labelDates=shares.map(a=>a[1]),labeled=expected;
     assert.deepEqual(labelDates,dates,'every quarter has a visible share label');checks++;
     assert.deepEqual(await historyBars.locator('[data-ma-bar-date]').evaluateAll(els=>els.map(e=>e.dataset.maBarDate)),dates,'every quarter has a date label');checks++;
     assert.deepEqual(shares,labeled.map(a=>[name,a.q,a.share]),'visible shares match exact source');checks++;
     verify(await historyBars.locator('[data-ma-bar-comparison]').getAttribute('data-ma-bar-comparison')===compareMode,'comparison mode visible');
     verify(await historyBars.locator('svg [data-ma-bar-reference],svg [data-ma-bar-change],svg .ma-selected-change').count()===0,'comparison and growth rows removed from plot, retained in detail table');
     await checkHorizontalDates(historyBars,'data-ma-bar-date',dates);
     await checkDetailsButton(historyBars);
     verify(await historyBars.locator('[data-ma-bar-premium-label]').count()===labeled.filter(a=>D.num(a.premium)).length,'one value label per labeled column');
     const placement=await historyBars.locator('svg').evaluate(svg=>Array.from(svg.querySelectorAll('rect[data-ma-bar-metric]')).every(r=>{
      const q=r.dataset.maBarQuarter,p=Array.from(svg.querySelectorAll('[data-ma-bar-premium-label]')).find(e=>e.dataset.maBarPremiumLabel===q),s=Array.from(svg.querySelectorAll('[data-ma-bar-share-label]')).find(e=>e.dataset.maBarShareLabel===q);
      if(!p||!s)return false;
      const y=Number(r.getAttribute('y')),h=Number(r.getAttribute('height')),py=Number(p.getAttribute('y')),sy=Number(s.getAttribute('y'));
      return sy<y&&(p.dataset.maBarLabelPosition==='inside'?py>y&&py<y+h:py<y);
     }));
     verify(placement,'visible share above column and premium inside non-tiny columns');
     const premiumLabels=await historyBars.locator('[data-ma-bar-premium-label]').allTextContents();
     assert.deepEqual(premiumLabels,expected.filter(a=>D.num(a.premium)).map(a=>D.fmt(a.premium/divisor,2)),'all column premium labels display the correct source values');checks++;
     assert.deepEqual(await historyBars.locator('[data-ma-bar-share-label]').allTextContents(),expected.map(a=>D.num(a.share)?D.fmt(a.share,2)+' %':'—'),'all share labels display the correct source values');checks++;
     verify(await historyBars.locator('.ma-history-fit').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'historical columns fit plot container');
    }
    async function checkSmoothLine(chart,expectedPoints,description){
     if(!expectedPoints)return;
     const path=await chart.locator('[data-ma-growth-line="smooth"]').getAttribute('d');
     const endpoints=Array.from(path.matchAll(/[MC]([^MC]+)/g),m=>m[1].trim().split(/\s+/).map(Number).slice(-2));
     const dots=await chart.locator('svg circle').evaluateAll(els=>els.map(e=>[Number(e.getAttribute('cx')),Number(e.getAttribute('cy'))]));
     assert.deepEqual(endpoints,dots,description+' passes through every actual data point');checks++;
     verify(dots.length===expectedPoints,description+' retains all observed values');
     if(path.match(/M/g)?.length<expectedPoints)verify(path.includes('C'),description+' uses smooth cubic segments');
    }
    async function checkMarketHistory(seg,p,range,mode){
    const dates=viewDates(data.analysis,p,range,mode),chart=root.locator('[data-ma-chart="market-growth"]');
    const expected=dates.map(q=>{const prev=D.comparisonPeriod(q,mode),a=D.compare(D.snapshot(data.analysis,q),5,seg,q,'*',D.snapshot(data.analysis,prev),prev);return {q,prev,premium:a.premium,growth:a.growth};});
    const growth=await chart.locator('[data-ma-growth-value]').evaluateAll(els=>els.map(e=>[e.dataset.maGrowthValue,e.dataset.maMarketReference,Number(e.dataset.maMarketGrowth),e.textContent]));
    const digits=mode==='qoq'?2:1;
    assert.deepEqual(growth,expected.filter(a=>D.num(a.growth)).map(a=>[a.q,a.prev,a.growth,(a.growth>0?'+':'')+D.fmt(a.growth,digits)+' %']),'market history exact growth in expandable table for every quarter');checks++;
    const premiums=await chart.locator('[data-ma-premium-value]').evaluateAll(els=>els.map(e=>[e.dataset.maPremiumValue,Number(e.dataset.maMarketPremium)]));
    assert.deepEqual(premiums,expected.filter(a=>D.num(a.premium)).map(a=>[a.q,a.premium]),'market premium levels reconcile');checks++;
    verify(await chart.locator('[data-ma-market-comparison]').getAttribute('data-ma-market-comparison')===mode,'market comparison mode visible');
    verify((await chart.locator('[data-ma-market-comparison]').innerText()).includes(expected.at(-1).prev),'latest market reference visible');
    verify(await chart.locator('svg [data-ma-growth-value],svg [data-ma-premium-value],svg .ma-market-level-label,svg .ma-market-rate-label').count()===0,'numeric rows moved out of plot into detail table');
    const table=await chart.locator('tr[data-ma-market-period]').evaluateAll(els=>els.map(e=>Array.from(e.cells,c=>c.textContent)));
    const fmtGrowth=v=>D.num(v)?(v>0?'+':'')+D.fmt(v,digits)+' %':'—';
    assert.deepEqual(table,expected.map(a=>[a.q,a.prev,D.num(a.premium)?D.fmt(a.premium/1e6,digits)+' mrd. kr':'—',fmtGrowth(a.growth)]),'every source value and comparison quarter retained in market detail table');checks++;
    await checkHorizontalDates(chart,'data-ma-market-date',dates);
    await checkDetailsButton(chart);
     assert.deepEqual(await chart.locator('[data-ma-market-date]').evaluateAll(els=>els.map(e=>e.dataset.maMarketDate)),dates,'every market quarter is labeled');checks++;
     assert.deepEqual(await chart.locator('[data-ma-market-bar]').evaluateAll(els=>els.map(e=>e.dataset.maMarketBar)),expected.filter(a=>D.num(a.premium)).map(a=>a.q),'all market premium columns are present');checks++;
     verify(await chart.locator('.ma-history-fit').count()===1&&await chart.locator('.ma-history-scroll').count()===0&&await chart.locator('.ma-history-fit').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'market history fits without horizontal scrolling');
     await checkSmoothLine(chart,expected.filter(a=>D.num(a.growth)).length,'market growth line');
   }
   await checkHistoryBars(5,'T',latest.period,'adjusted','all');
   await checkMarketHistory('T',latest.period,'all','yoy');
   const linePanel=root.locator('[data-ma-chart="history"]');
   const point=linePanel.locator('[data-ma-line-point="Fremtind"]').last();
   // Start above the chart, then focus the point: Chrome scrolls both the page
   // and its plot container. The tooltip must survive that automatic scroll.
   await page.evaluate(()=>window.scrollTo(0,0));
   await point.focus();
   const tooltip=page.locator('#ma-hover-tooltip');
   await tooltip.waitFor({state:'visible'});
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   verify(await tooltip.isVisible()&&(await tooltip.textContent())===await point.getAttribute('data-ma-tip'),'accessible share tooltip survives automatic focus scrolling');
   verify(await point.getAttribute('aria-describedby')==='ma-hover-tooltip','point is associated with its tooltip');
   const focusTipFits=await tooltip.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1;});
   verify(focusTipFits,'tooltip fits viewport');
   await page.keyboard.press('Escape');verify(await tooltip.isHidden(),'Escape dismisses tooltip');
   if(width<800){
    await point.tap();
    await tooltip.waitFor({state:'visible'});
    verify((await tooltip.textContent())===await point.getAttribute('data-ma-tip'),'touch displays exact share');
    await page.keyboard.press('Escape');
   }
   if(width===1440){
    const segment=linePanel.locator('[data-ma-line-point="Fremtind"]').nth(1);
    await segment.scrollIntoViewIfNeeded();
    const coords=await linePanel.locator('[data-ma-line-point="Fremtind"]').evaluateAll(els=>{const a=els[0].getBoundingClientRect(),b=els[1].getBoundingClientRect();return {x:(a.left+a.width/2+b.left+b.width/2)/2,y:(a.top+a.height/2+b.top+b.height/2)/2};});
    await page.mouse.move(coords.x,coords.y);
    await tooltip.waitFor({state:'visible'});
    verify(await tooltip.isVisible()&&(await tooltip.innerText()).includes('Fremtind')&&(await tooltip.innerText()).includes('Markedsandel:'),'hover between actual line points');
    await page.mouse.move(1,1);
   }
   await page.keyboard.press('Escape');
   await mergerFilter.selectOption('reported');
   await checkHistoryBars(5,'T',latest.period,'reported','all');
   await mergerFilter.selectOption('adjusted');
   verify(orderCards.indexOf('share-waterfall')===orderCards.indexOf('waterfall')+1,'share bridge next to premium bridge');
   verify(await root.locator('[data-ma-section="4"] [data-ma-chart="price-volume"]').count()===1,'price/volume in product development');
   verify(await root.locator('.ma-filters [data-ma-filter="tab"]').count()===0&&await root.locator('[data-ma-section="4"] [data-ma-filter="tab"]').count()===1,'product selector only in product development');
   verify(!(await root.locator('[data-ma-chart="history"] header').innerText()).includes('observasjoner'),'clean history heading');
   verify(await root.locator('[data-ma-chart="history"] .ma-legend [data-ma-actor="Frende Forsikring"]').count()===1,'Frende included in land-based history');
   verify(await root.locator('[data-ma-chart="price-volume"].ma-wide').count()===1,'price/volume uses full next row');
   verify(await root.locator('.ma-chart-context').count()===12,'all default chart contexts are explicit');
   verify((await shareBridge.locator('.ma-chart-context').innerText()).includes('Fremtind · Landbasert i alt · Total'),'selected company product segment in chart header');
   verify((await shareBridge.locator('.ma-chart-period').innerText()).includes('andel (%) / bidrag (pp)'),'share units explicit');
   verify((await root.locator('[data-ma-chart="market-growth"] .ma-chart-context').innerText()).includes('Hele markedet'),'market chart subject');
   if(width===1440){
    const boxes=await root.locator('[data-ma-chart="waterfall"],[data-ma-chart="share-waterfall"]').evaluateAll(els=>els.map(el=>el.getBoundingClientRect().height));
    verify(Math.abs(boxes[0]-boxes[1])<1,'waterfalls equal height');
   }
   if(automated){
    const n=viewDates(data.analysis,latest.period,'all').length;
    for(const c of ['Fremtind','Tryg','Storebrand','Gjensidige','If Skadeforsikring','Frende Forsikring']){
     const row=root.locator('[data-ma-history-actor="'+c+'"]');
     if(await row.count())verify((await row.locator('td').allTextContents()).length===n&&(await row.locator('td').allTextContents()).every(v=>v!=='—'),'continuous historical '+c);
    }
    verify(await root.locator('[data-ma-chart="market-growth"] [data-ma-premium-value]').count()===n,'premium values in detail table for every quarter');
   }
   verify((await root.locator('[data-ma-chart="growth-compare"] h3').innerText()).includes('Bestandspremieutvikling'),'explicit premium growth terminology');
   verify((await root.locator('.ma-kpi').first().innerText()).includes(D.fmt(expected.market/1e6)),'market total');
   const company=root.locator('[data-ma-filter="company"]');
   const display=root.locator('[data-ma-filter="display"]');
   const projected=D.mergerSnapshot(data.analysis,latest,latest.period);
   const members=D.otherMembers(projected,latest.period),grouped=D.groupedSnapshot(projected,members);
   const otherShare=D.share(grouped,5,'T',latest.period,D.OTHER);
   const rank=root.locator('[data-ma-chart="shares"]');
   verify(await display.inputValue()==='top','largest actors is default');
   verify(await company.locator('option').count()===projected.companies.length+1,'largest actors keeps company choices');
   await display.selectOption('grouped');
   verify(await company.locator('option').count()===grouped.companies.length+1,'grouped company options');
   verify(await company.locator('option[value="'+D.OTHER+'"]').count()===1,'Others is selectable');
   verify(await rank.locator('[data-ma-actor="'+D.OTHER+'"]').count()===1,'Others occurs once in share ranking');
   verify((await rank.locator('[data-ma-actor="'+D.OTHER+'"]').innerText()).includes(D.fmt(otherShare)+' %'),'correct grouped market share');
   verify(await root.locator('[data-ma-chart="heatmap"] [data-ma-actor="'+D.OTHER+'"]').count()===1,'Others in heatmap');
   verify(await root.locator('[data-ma-chart="history"] .ma-legend [data-ma-actor="'+D.OTHER+'"]').count()===0,'Others removed from historical shares');
   verify(await root.locator('[data-ma-chart="change"] [data-ma-actor="'+D.OTHER+'"]').count()===1,'Others in change chart');
   const allRows=await rank.locator('[data-ma-actor]').evaluateAll(els=>els.map(e=>e.dataset.maActor));
   verify(allRows.every(c=>!members.includes(c)),'no double counted individual group members');
   await company.selectOption(D.OTHER);
   verify((await root.locator('.ma-kpis').innerText()).includes('Markedsandel · Andre'),'group aggregate can be selected');
   await checkHistoryBars(5,'T',latest.period,'adjusted','all');
   await company.selectOption('*');
   await checkHistoryBars(5,'T',latest.period,'adjusted','all');
   verify((await historyBars.locator('h3').innerText()).includes('Hele markedet'),'total market explicit');
   await company.selectOption(D.OTHER);
   await display.selectOption('all');
   verify(await company.locator('option').count()===projected.companies.length+1,'all company options');
   verify(await rank.locator('[data-ma-actor="'+D.OTHER+'"]').count()===0,'no synthetic group when disabled');
   verify(await company.locator('option[value="'+D.OTHER+'"]').count()===0,'group option removed');
   await company.selectOption('Landkreditt Forsikring');
   verify((await root.locator('.ma-kpis').innerText()).includes('Landkreditt'),'Landkreditt selection');
   await checkHistoryBars(5,'T',latest.period,'adjusted','all');
   await display.selectOption('grouped');
   verify(await company.inputValue()===D.OTHER,'individual group member maps to Others');
   await display.selectOption('top');
   verify(await company.locator('option').count()===projected.companies.length+1,'largest actors mode keeps individual choices');
   await display.selectOption('grouped');
   await company.selectOption('Fremtind');
   async function checkProductDevelopment(tab,seg,p,comparisonMode){
    const eligible=D.hasPolicyCount(tab,seg),q=D.comparisonPeriod(p,comparisonMode),sel=await company.inputValue();
    const mode=await mergerFilter.inputValue(),getSource=date=>{const raw=D.snapshot(data.analysis,date);return raw&&mode==='adjusted'?D.mergerSnapshot(data.analysis,raw,date):raw;};
    const source=getSource(p),prior=getSource(q),groupMembers=(await display.inputValue())==='grouped'?D.otherMembers(source,p):[];
    const current=D.groupedSnapshot(source,groupMembers),old=prior?D.groupedSnapshot(prior,groupMembers):null,market=D.compare(current,tab,seg,p,'*',old,q),keys=eligible?['growth','volumeGrowth','averageGrowth']:['growth'];
    const names=sel==='*'?['*']:['*',sel],summary=root.locator('[data-ma-product-summary]');
    verify(await summary.getAttribute('data-ma-product-prior')===q,'product exact comparison period');
     verify(await root.getAttribute('data-product-comparison')===comparisonMode&&await summary.getAttribute('data-ma-product-comparison')===comparisonMode,'product independent comparison mode');
     verify(await root.getAttribute('data-product-comparison-period')===q,'product root exact comparison period');
    verify(await summary.locator('[data-ma-policy-unavailable]').count()===(eligible?0:1),'unavailable count explicitly marked');
    const expectedKpis=names.flatMap(name=>{const a=D.compare(current,tab,seg,p,name,old,q);return keys.map(key=>[name,key,a[key],name==='*'?null:D.diff(a[key],market[key])]);});
    const kpis=await summary.locator('[data-ma-product-kpi]').evaluateAll(els=>els.map(e=>[e.dataset.maKpiCompany,e.dataset.maProductKpi,e.dataset.maKpiValue===undefined?null:Number(e.dataset.maKpiValue),e.dataset.maKpiGap===undefined?null:Number(e.dataset.maKpiGap)]));
    assert.deepEqual(kpis,expectedKpis,'product market and selected KPI growth values and unrounded gaps');checks++;
    const actualOrder=[],displayMode=await display.inputValue();
    const expectedNames=displayMode==='top'?await root.locator('[data-ma-chart="history"] .ma-legend [data-ma-actor]').evaluateAll(els=>els.map(e=>e.dataset.maActor)):
     current.companies.map(name=>({name,now:D.value(current,tab,seg,p,name),before:D.value(old,tab,seg,q,name)})).filter(r=>(D.num(r.now)&&r.now>0)||(D.num(r.before)&&r.before>0)||r.name===sel||(r.name===D.OTHER&&(D.num(r.now)||D.num(r.before)))).sort((a,b)=>(b.now??0)-(a.now??0)).map(r=>r.name);
    for(const [id,metric] of [['company-premium','premium'],...(eligible?[['company-count','volume'],['company-average','average']]:[])]){
     const panel=root.locator('[data-ma-chart="'+id+'"]');
     const names=await panel.locator('[data-ma-company-metric]').evaluateAll(els=>els.map(e=>e.dataset.maCompanyMetric));
     assert.deepEqual(names,expectedNames,'product actors follow shared company filter');checks++;
     verify(!names.includes('*'),'market is not a company bar');
     actualOrder.push(names);
     verify(await panel.locator('[data-ma-product-market]').count()===1,'market in separate summary');
     verify(await panel.locator('[data-ma-product-market] [data-ma-product-column]').count()===0,'no market bar');
     const rows=await panel.locator('[data-ma-company-metric]').evaluateAll(els=>els.map(e=>[e.dataset.maCompanyMetric,e.dataset.maProductGrowth===undefined?null:Number(e.dataset.maProductGrowth),Array.from(e.querySelectorAll('[data-ma-product-column]')).map(r=>[r.dataset.maProductColumn,Number(r.dataset.maProductValue)])]));
     const read=(s,date,c)=>{const a=D.value(s,tab,seg,date,c),n=D.value(s,tab,seg,date,c,'volume');return metric==='premium'?a:metric==='volume'?n:D.num(a)&&D.num(n)&&n>0?a*1000/n:null;};
     const exp=names.map(c=>{const before=read(old,q,c),now=read(current,p,c);return [c,D.growth(now,before),[['prior',before],['current',now]].filter(([,v])=>D.num(v))];});
     assert.deepEqual(rows,exp,'each product metric bar and growth matches source');checks++;
     const marketValues=await panel.locator('[data-ma-market-column]').evaluateAll(els=>els.map(e=>[e.dataset.maMarketColumn,e.dataset.maMarketValue===undefined?null:Number(e.dataset.maMarketValue)]));
     assert.deepEqual(marketValues,[['prior',read(old,q,'*')],['current',read(current,p,'*')]],'separate market values');checks++;
      if(metric==='average'){
       verify((await panel.locator('.ma-product-market-head span').innerText()).startsWith('kr / '),'average premium uses kroner');
       assert.deepEqual(await panel.locator('[data-ma-market-column]').allTextContents(),[read(old,q,'*'),read(current,p,'*')].map(v=>D.num(v)?v>0&&v<.005?'<0,01':D.fmt(v,0):'—'),'visible average premium is in whole kroner');checks++;
      }
     const marketGrowth=await panel.locator('[data-ma-product-market]').getAttribute('data-ma-product-market-growth');
     assert.equal(marketGrowth===null?null:Number(marketGrowth),D.growth(read(current,p,'*'),read(old,q,'*')));checks++;
     if(names.length){
      verify(await panel.locator('[data-ma-product-horizontal]').count()===1&&await panel.locator('svg').count()===0,'horizontal company bars');
      const scale=Number(await panel.locator('[data-ma-product-horizontal]').getAttribute('data-ma-product-scale'));
      assert.equal(scale,Math.max(0,...exp.flatMap(r=>r[2].map(a=>a[1]))),'scale excludes total market');checks++;
     }
    }
    verify(actualOrder.every(a=>JSON.stringify(a)===JSON.stringify(actualOrder[0])),'same company order across comparison charts');
     const volumeRows=await root.locator('[data-ma-chart="price-volume"] [data-ma-policy-product]').evaluateAll(els=>els.map(e=>[Number(e.dataset.maPolicyProduct),Array.from(e.querySelectorAll('.ma-pair-line>span'),x=>x.textContent)]));
     const digits=comparisonMode==='qoq'?2:1,fmt=v=>D.num(v)?(v>0?'+':'')+D.fmt(v,digits)+' %':'—';
     for(const [t,values] of volumeRows){const a=D.compare(current,t,seg,p,sel,old,q);assert.deepEqual(values,[a.growth,a.volumeGrowth,a.averageGrowth].map(fmt),'premium, volume and average comparison follow product filter');checks++;}
    if(eligible){
     const driver=root.locator('[data-ma-chart="driver-history"]'),dates=viewDates(data.analysis,p,await root.locator('[data-ma-filter="history"]').inputValue(),comparisonMode);
     const expected=dates.map(date=>{const prior=D.comparisonPeriod(date,comparisonMode),d=D.growthDrivers(D.snapshot(data.analysis,date),tab,seg,date,'*',D.snapshot(data.analysis,prior),prior);return d?[date,prior,d.volume,d.averageContribution,d.total]:null;}).filter(Boolean);
     const values=await driver.locator('[data-ma-driver-quarter]').evaluateAll(els=>els.map(e=>[e.dataset.maDriverQuarter,e.dataset.maDriverReference,Number(e.dataset.maDriverVolume),Number(e.dataset.maDriverAverage),Number(e.dataset.maDriverTotal)]));
     assert.deepEqual(values,expected,'exact historical contributions and periods');checks++;
      if(expected.length){
       verify(await driver.locator('.ma-history-fit').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'all growth-driver quarters fit without scrolling');
       const stacks=await driver.locator('[data-ma-driver-stack]').evaluateAll(els=>els.map(e=>[e.dataset.maDriverStackPeriod,e.dataset.maDriverStack,Number(e.dataset.maStackFrom),Number(e.dataset.maStackTo)]));
       const expectedStacks=expected.flatMap(([date,,volume,average])=>{const start=(volume>=0&&average>=0)||(volume<0&&average<0)?average:0;return [[date,'average',0,average],[date,'volume',start,start+volume]];});
       assert.deepEqual(stacks,expectedStacks,'average premium contribution at zero baseline and volume contribution stacked on same sign');checks++;
       const tips=await driver.locator('[data-ma-driver-quarter]').evaluateAll(els=>els.map(e=>e.dataset.maTip));
       verify(tips.every(t=>t.includes('Snittpremiebidrag:')&&t.includes('Antallsbidrag:')&&t.includes('Samlet bestandspremievekst:')&&!t.includes('Snittpremievekst:')&&t.split('\n').length===4),'hover shows exactly the three requested metrics');
       await checkSmoothLine(driver,expected.length,'product growth line');
      }
    }
   }
   const mainCards=root.locator('[data-ma-section="1"],[data-ma-section="2"],[data-ma-section="3"]');
   const mainBaseline=await mainCards.allTextContents(),mainKpis=await root.locator('.ma-kpis').innerText();
   const viewport=async()=>page.evaluate(()=>({w:innerWidth,doc:document.documentElement.scrollWidth,body:document.body.scrollWidth,root:document.querySelector('#market-analysis').getBoundingClientRect().right}));
   for(const [tab,,segments] of (process.env.MARKET_ANALYSIS_SMOKE==='1'?D.PRODUCTS.filter(p=>[5,7,8,9].includes(p[0])):D.PRODUCTS)){
    await root.locator('[data-ma-filter="tab"]').selectOption(String(tab));
    const choices=await root.locator('[data-ma-filter="productSegment"] option').evaluateAll(els=>els.map(e=>e.value));
    verify(choices.join('')===segments,'scope '+tab);
    for(const seg of segments){
     await root.locator('[data-ma-filter="productSegment"]').selectOption(seg);
     verify(await root.getAttribute('data-product-segment')===seg&&await root.getAttribute('data-selected-product')===String(tab),'active product scope');
     verify(await root.getAttribute('data-segment')==='T'&&await root.getAttribute('data-product')==='5','land-based overview independent of product');
     assert.deepEqual(await mainCards.allTextContents(),mainBaseline,'product choices do not change overview charts');checks++;
     verify(await root.locator('.ma-kpis').innerText()===mainKpis,'product choices do not change overview KPIs');
     const v=await viewport();verify(v.doc<=v.w+1&&v.body<=v.w+1&&v.root<=v.w+1,JSON.stringify({width,tab,seg,...v}));
     verify(!(await root.innerText()).includes('NaN'),'no NaN');
     const actorRows=await root.locator('[data-ma-chart="shares"] [data-ma-actor]').evaluateAll(els=>els.map(e=>e.dataset.maActor));
     const expectedActors=grouped.companies.filter(c=>Number.isFinite(D.share(grouped,5,'T',latest.period,c)));
     assert.deepEqual([...actorRows].sort(),[...expectedActors].sort(),'grouped ranking reconciles '+tab+seg);checks++;
     verify((await root.locator('.ma-kpi').first().innerText()).includes(D.fmt(D.value(latest,5,'T',latest.period,'*')/1e6)),'market premium unchanged by grouping');
     const countChart=root.locator('[data-ma-chart="price-volume"]');
     const policyProducts=await countChart.locator('[data-ma-policy-product]').evaluateAll(els=>els.map(e=>Number(e.dataset.maPolicyProduct)));
     const expectedPolicy={T:[6,7,16],P:[6,8],B:[6],I:[],K:[]}[seg];
     assert.deepEqual(policyProducts,expectedPolicy,'policy-only product scope '+tab+seg);checks++;
     verify((await countChart.locator('h3').innerText()).includes('Bestandspremieutvikling')&&(await countChart.locator('h3').innerText()).includes('snittpremieutvikling'),'distinct premium labels');
     verify(await countChart.locator('[data-ma-policy-product]').count()===0||!(await countChart.innerText()).includes('kr / forsikret'),'never average per insured person');
     const eligible=D.hasPolicyCount(tab,seg);
     verify(await root.locator('[data-ma-chart]').count()===(eligible?15:12),'product panels follow policy count availability');
     for(const chart of ['company-premium','company-count','company-average','driver-history']){
      const panel=root.locator('[data-ma-chart="'+chart+'"]'),present=chart==='company-premium'||eligible;
      verify(await panel.count()===(present?1:0),'chart availability '+chart+' '+tab+seg);
      if(present)verify((await panel.locator('.ma-chart-context').innerText()).includes(D.product(tab)[1]+' · '+D.SEGMENTS[seg]),'exact chart scope '+chart+' '+tab+seg);
     }
     await checkProductDevelopment(tab,seg,latest.period,'yoy');
    }
   }
   await root.locator('.ma-reset').click();
   const history=root.locator('[data-ma-filter="history"]'),historyChart=root.locator('[data-ma-chart="history"]');
   verify(await history.inputValue()==='all','reset restores full history');
   verify(await display.inputValue()==='top','reset restores largest actors');
   verify(await mergerFilter.inputValue()==='adjusted','reset restores adjusted history');
   verify(await company.inputValue()==='Fremtind','reset restores Fremtind');
   const comparison=root.locator('[data-ma-filter="comparison"]'),productComparison=root.locator('[data-ma-filter="productComparison"]');
    verify(await comparison.inputValue()==='yoy','default annual comparison');
    verify(await productComparison.inputValue()==='yoy','default annual product comparison');
    const productBefore=await root.locator('[data-ma-section="4"]').textContent();
    await comparison.selectOption('qoq');
    verify(await productComparison.inputValue()==='yoy'&&await root.locator('[data-ma-section="4"]').textContent()===productBefore,'global comparison leaves product section unchanged');
   const q=D.previousQuarter(latest.period);
   verify(await root.getAttribute('data-comparison-period')===q,'immediate previous quarter selected');
   verify((await root.locator('[data-ma-chart="change"] header').innerText()).includes(q),'change chart reference period');
   const changes=await root.locator('[data-ma-chart="change"] .ma-bar-row strong').allTextContents();
   verify(changes.every(v=>/^[+−-]?\d+,\d{2} pp$/.test(v)),'quarterly market-share differences two decimals in pp');
   const marketGrowth=await root.locator('[data-ma-chart="market-growth"] [data-ma-growth-value]').allTextContents();
   verify(marketGrowth.length>0&&marketGrowth.every(v=>/^[+−-]?(?:\d+|\d{1,3}(?:[\u00a0\u202f ]\d{3})+),\d{2}[\u00a0\u202f ]%$/.test(v.trim())),'quarterly growth two decimals in percent: '+JSON.stringify(marketGrowth));
   verify((await root.locator('[data-ma-chart="market-growth"] .ma-legend').innerText()).includes('kvartal/kvartal'),'historical growth label switched');
   await checkHistoryBars(5,'T',latest.period,'adjusted','all','qoq');
   await checkMarketHistory('T',latest.period,'all','qoq');
   assert.deepEqual(await root.locator('[data-ma-chart="history"] [data-ma-history-period]').evaluateAll(els=>els.map(e=>e.dataset.maHistoryPeriod)),viewDates(data.analysis,latest.period,'all','qoq'));checks++;
   await comparison.selectOption('yoy');
   await checkHistoryBars(5,'T',latest.period,'adjusted','all','yoy');
   await checkMarketHistory('T',latest.period,'all','yoy');
   assert.deepEqual(await root.locator('[data-ma-chart="history"] [data-ma-history-period]').evaluateAll(els=>els.map(e=>e.dataset.maHistoryPeriod)),viewDates(data.analysis,latest.period,'all','yoy'));checks++;
   await comparison.selectOption('qoq');
   await checkHistoryBars(5,'T',latest.period,'adjusted','all','qoq');
   await checkMarketHistory('T',latest.period,'all','qoq');
   verify((await historyBars.locator('[data-ma-bar-comparison]').innerText()).includes(q),'column comparison exact prior quarter');
   if(!D.snapshot(data.analysis,q))verify((await root.locator('.ma-comparison-info').innerText()).includes('Mangler data for '+q),'missing exact quarter is explicit');
   const cv=await viewport();verify(cv.doc<=cv.w+1&&cv.body<=cv.w+1&&cv.root<=cv.w+1,'comparison filter fits viewport');
   await root.locator('[data-ma-filter="tab"]').selectOption('6');
   await root.locator('[data-ma-filter="productSegment"]').selectOption('B');
    await checkProductDevelopment(6,'B',latest.period,'yoy');
    const overviewBefore=await mainCards.allTextContents(),kpisBefore=await root.locator('.ma-kpis').innerText();
    await productComparison.selectOption('qoq');
    assert.deepEqual(await mainCards.allTextContents(),overviewBefore,'product filter leaves other sections unchanged');checks++;
    verify(await root.locator('.ma-kpis').innerText()===kpisBefore&&await comparison.inputValue()==='qoq','product filter leaves overview KPIs and global filter unchanged');
    await checkProductDevelopment(6,'B',latest.period,'qoq');
   const driverPoint=root.locator('[data-ma-driver-quarter]').last();
   if(await driverPoint.count()){
    await driverPoint.focus();
    const tip=page.locator('#ma-hover-tooltip');
    await tip.waitFor({state:'visible'});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    verify(await tip.isVisible()&&(await tip.textContent())===await driverPoint.getAttribute('data-ma-tip')&&(await tip.innerText()).includes('Antallsbidrag:')&&(await tip.innerText()).includes('Snittpremiebidrag:'),'both exact historical contributions visible after focus scrolling');
    await page.keyboard.press('Escape');
    if(width===1440){await driverPoint.hover();await tip.waitFor({state:'visible'});verify((await tip.innerText()).includes('Snittpremiebidrag:'),'contribution hover');}
    else{await driverPoint.tap();await tip.waitFor({state:'visible'});verify((await tip.textContent())===await driverPoint.getAttribute('data-ma-tip'),'touch displays both exact contributions');}
    await page.keyboard.press('Escape');
   }
   await display.selectOption('all');await checkProductDevelopment(6,'B',latest.period,'qoq');
   await display.selectOption('grouped');await checkProductDevelopment(6,'B',latest.period,'qoq');
   await display.selectOption('top');
   await company.selectOption('Gjensidige');
   await checkProductDevelopment(6,'B',latest.period,'qoq');
   await company.selectOption('*');
   await checkProductDevelopment(6,'B',latest.period,'qoq');
   await company.selectOption('Fremtind');
   await comparison.selectOption('yoy');
    await checkProductDevelopment(6,'B',latest.period,'qoq');
    await productComparison.selectOption('yoy');
    await checkProductDevelopment(6,'B',latest.period,'yoy');
   await root.locator('[data-ma-filter="tab"]').selectOption('5');
   await root.locator('[data-ma-filter="segment"]').selectOption('T');
   const actualPeriods=viewDates(data.analysis,latest.period,'all');
   await history.selectOption('all');
   assert.deepEqual(await historyChart.locator('[data-ma-history-period]').evaluateAll(els=>els.map(e=>e.dataset.maHistoryPeriod)),actualPeriods);checks++;
   await history.selectOption('recent');
   assert.deepEqual(await historyChart.locator('[data-ma-history-period]').evaluateAll(els=>els.map(e=>e.dataset.maHistoryPeriod)),actualPeriods.slice(-12));checks++;
   await checkHistoryBars(5,'T',latest.period,'adjusted','recent');
   await root.locator('[data-ma-filter="tab"]').selectOption('8');
   await root.locator('[data-ma-filter="productSegment"]').selectOption('B');
   verify(await root.locator('[data-ma-chart="product-history-bars"]').count()===0,'redundant product history removed');
   await checkProductDevelopment(8,'B',latest.period,'yoy');
   await checkHistoryBars(5,'T',latest.period,'adjusted','recent');
   await root.locator('[data-ma-filter="segment"]').selectOption('B');
   await checkHistoryBars(5,'B',latest.period,'adjusted','recent');
   await checkMarketHistory('B',latest.period,'recent','yoy');
   async function checkPersonMapping(seg,mode){
    const sourceSegment=seg==='P'?'I':'K',p=latest.period,q=D.comparisonPeriod(p,mode);
    const raw=D.snapshot(data.analysis,p),rawPrior=D.snapshot(data.analysis,q);
    const current=D.mergerSnapshot(data.analysis,raw,p),old=rawPrior?D.mergerSnapshot(data.analysis,rawPrior,q):null;
    const selected=await company.inputValue(),market=D.compare(current,9,sourceSegment,p,'*',old,q),person=D.compare(current,9,sourceSegment,p,selected,old,q);
    const marketProduct=root.locator('[data-ma-chart="market-products"] [data-ma-market-product="9"]');
    verify(await marketProduct.count()===1,'Person visible in PM/BM market breakdown');
    assert.equal(await marketProduct.getAttribute('data-ma-source-segment'),sourceSegment);checks++;
    assert.equal(Number(await marketProduct.getAttribute('data-ma-product-premium')),market.premium);checks++;
    const heatmap=root.locator('[data-ma-chart="heatmap"]');
    verify(await heatmap.locator('[data-ma-share-product="9"][data-ma-source-segment="'+sourceSegment+'"]').count()===1,'Person visible in PM/BM market share heatmap');
    const cell=heatmap.locator('[data-ma-actor="'+selected+'"] [data-ma-share-product-value="9"]');
    const share=await cell.getAttribute('data-ma-share-value');
    assert.equal(share===null?null:Number(share),person.share);checks++;
    if(D.num(person.growth)&&D.num(market.growth)){
     const growth=root.locator('[data-ma-chart="growth-compare"] [data-ma-growth-product="9"]');
     verify(await growth.count()===1,'Person visible in PM/BM growth comparison');
     assert.equal(await growth.getAttribute('data-ma-source-segment'),sourceSegment);checks++;
     assert.equal(Number(await growth.getAttribute('data-ma-company-growth')),person.growth);checks++;
     assert.equal(Number(await growth.getAttribute('data-ma-market-growth')),market.growth);checks++;
    }
    if(D.num(person.change)){
     const contribution=root.locator('[data-ma-chart="waterfall"] [data-ma-product-contribution="Person i alt"]');
     verify(await contribution.count()===1,'Person included as own premium contribution');
     assert.equal(Number(await contribution.getAttribute('data-ma-contribution-value')),person.change);checks++;
     const parent=D.compare(current,5,seg,p,selected,old,q);
     if(D.num(parent.shareChange)){
      const contributionShare=root.locator('[data-ma-chart="share-waterfall"] [data-ma-product-contribution="Person i alt"]');
      verify(await contributionShare.count()===1,'Person included as own market-share contribution');
      const expected=D.diff(D.ratio(person.premium,parent.market),D.ratio(person.priorPremium,parent.priorMarket));
      assert.equal(Number(await contributionShare.getAttribute('data-ma-contribution-value')),expected);checks++;
     }
    }
    verify((await root.locator('[data-ma-chart="market-products"] [data-ma-person-mapping]').innerText()).includes(seg==='P'?'individuell':'kollektiv'),'mapping disclosed in UI');
    await root.locator('[data-ma-filter="tab"]').selectOption('9');
    verify(await root.locator('[data-ma-filter="productSegment"]').inputValue()===sourceSegment,'person product filter maps PM/BM to original source segment');
    await checkProductDevelopment(9,sourceSegment,p,'yoy');
    verify(await root.locator('[data-ma-chart="company-average"],[data-ma-chart="company-count"]').count()===0,'insured persons are not treated as policy counts');
    await root.locator('[data-ma-filter="tab"]').selectOption('8');
   }
   verify(await root.locator('[data-ma-filter="productSegment"]').inputValue()==='B','global segment propagates to compatible product segment');
   for(const seg of ['B','P']){
    await root.locator('[data-ma-filter="segment"]').selectOption(seg);
    for(const mode of ['yoy','qoq']){
     await comparison.selectOption(mode);
     await checkPersonMapping(seg,mode);
    }
   }
   await comparison.selectOption('yoy');
   await root.locator('[data-ma-filter="tab"]').selectOption('5');
   await root.locator('[data-ma-filter="segment"]').selectOption('T');
   await company.selectOption('Fremtind');
   if(width===390||width===1440)await page.screenshot({path:'data/browser_market_analysis_'+width+'.png',fullPage:true,animations:'disabled'});
   verify(errors.length===0,errors.join('; '));
   if(process.env.MARKET_ANALYSIS_SMOKE!=='1'&&(width===1440||width===390)){
    await page.evaluate(()=>openMarketAdmin());await page.locator('#admin-overlay').waitFor({state:'visible'});
    // Import older, distinct workbooks out of order and confirm each preview.
    // The current publication, including provenance, must not move backwards.
    const strip=({analysis,...x})=>x;
    const oldPeriods=[D.previousQuarter(latest.period),D.previousQuarter(D.previousQuarter(latest.period))];
    let staged=data;
    for(const historical of oldPeriods){
     const older=workbookFromSnapshot(latest,historical,{shift:true});
     if(historical===oldPeriods[1])for(const name of older.SheetNames.filter(n=>/^Tab(?:[5-9]|1[0-6])$/.test(n))){const rows=older.Sheets[name];for(let i=2;i<rows.length;i++)if(rows[i][0]==='Selskap'){const m=rows[i-1];for(let j=m.length-1;j>=1;j--)if(m[j]){m[j+1]=m[j];m[j]='';}}}
     if(historical==='Q2 2026'&&latest.period==='Q3 2026'){
      for(const row of older.Sheets.Tab10.filter(r=>r[0]==='Fremtind')){verify(row[18]>0,'positive underlying Q2 collective fixture');row[21]='-   ';}
      older.Sheets.Tab11.find(r=>r[0]==='Fremtind')[0]='Fremtind Skadeforsikring';
     }
     const payload=await zip(page,older);
     await page.locator('#inline-excel').setInputFiles({name:historical+'.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:payload});
     await page.waitForFunction(()=>document.getElementById('admin-status').textContent.includes('Historisk import:'),null,{timeout:15000});
     verify(await page.locator('#admin-market-period').inputValue()===historical,'historical workbook detected');
     const exported=await page.evaluate(()=>marketDataForExport());
     assert.deepEqual(strip(exported),strip(data));checks++;
     verify(exported.analysis.snapshots.some(x=>x.period===historical),'older snapshot included');
     if(historical==='Q2 2026'&&latest.period==='Q3 2026'){
      verify(exported.analysis.snapshots.find(x=>x.period===historical).source_notes?.length===3,'original Q2 anomalies recorded');
      verify((await page.locator('#admin-status').textContent()).includes('Kildemerknader (3)'),'source warnings shown');
      verify(await page.locator('#market-download-button').isEnabled(),'download enabled after verified import');
     }
     verify(staged.analysis.snapshots.every(x=>exported.analysis.snapshots.some(y=>y.period===x.period)),'previous imports retained');
     staged=exported;
     await page.getByRole('button',{name:'Forhåndsvis på siden'}).click();await page.locator('#admin-overlay').waitFor({state:'hidden'});
     verify(await root.getAttribute('data-period')===latest.period,'historical import did not roll back analysis');
     verify(await page.evaluate(()=>marketUpload.period)===data.period,'company cards remain latest');
     if(historical===D.previousQuarter(latest.period)){
      await comparison.selectOption('qoq');
      const old=D.snapshot(staged.analysis,historical),fresh=D.snapshot(staged.analysis,latest.period),expected=D.compare(fresh,5,'T',latest.period,'*',old,historical);
      verify(await root.getAttribute('data-comparison-period')===historical,'import unlocks previous quarter');
      verify(!(await root.locator('.ma-comparison-info').innerText()).includes('Mangler data'),'comparison now available');
      verify((await root.locator('.ma-kpi').nth(1).innerText()).includes(D.fmt(expected.growth,2)+' %'),'market quarterly growth from separate source');
      verify((await root.locator('[data-ma-chart="market-products"] .ma-legend').innerText()).includes(historical),'product comparison matches exact quarter');
      await comparison.selectOption('yoy');
     }
     await root.locator('[data-ma-filter="period"]').selectOption(historical);
     verify(await root.getAttribute('data-period')===historical,'historical import selectable');
     await root.locator('.ma-reset').click();
     await page.evaluate(()=>openMarketAdmin());await page.locator('#admin-overlay').waitFor({state:'visible'});
     verify(await page.locator('#admin-market-period').inputValue()===data.period,'reopened admin retains latest cards');
     assert.deepEqual(await page.evaluate(()=>marketDataForExport()),staged);checks++;
    }
    const combined=page.waitForEvent('download');await page.getByRole('button',{name:'Last ned markedsandelsdata'}).click();
    assert.deepEqual(JSON.parse(await fs.readFile(await (await combined).path(),'utf8')),staged);checks++;
    // Older partial / manually entered shares must be rejected.
    await page.locator('#admin-market-period').selectOption(oldPeriods[0]);
    await page.locator('[data-ac="Fremtind"][data-ak="total"][data-ap="current"]').fill('1,0');
    const rejected=await page.evaluate(()=>{try{marketDataForExport();return '';}catch(e){return e.message;}});
    verify(rejected.includes('Historisk periode'),'older manual edit rejected');
    const partial=workbookFromSnapshot(latest,oldPeriods[0]);partial.SheetNames=['Tab5'];partial.Sheets={Tab5:partial.Sheets.Tab5};
    await page.locator('#inline-excel').setInputFiles({name:'historical_tab5_only.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:await zip(page,partial)});
    await page.waitForFunction(()=>document.getElementById('admin-status').textContent.includes('Kunne ikke lese Excel: Historisk periode'));
    verify(await page.evaluate(()=>marketUpload.period)===data.period,'partial historical file cannot roll back current cards');
    // Future quarter drill. Use source data for the values and synthetic
    // reporting dates; this never writes a production file.
    const future=latest.period==='Q3 2026'?'Q4 2026':latest.period==='Q4 2026'?'Q1 2027':('Q'+(Number(latest.period[1])%4+1)+' '+(Number(latest.period.slice(3))+(latest.period[1]==='4'?1:0)));
    const b=workbookFromSnapshot(latest,future),payload=await zip(page,b);
    await page.locator('#inline-excel').setInputFiles({name:'synthetic_market_next.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:payload});
    await page.waitForFunction(()=>document.getElementById('admin-status').textContent.includes('Tab5–16 kontrollert'),null,{timeout:15000});
    verify(await page.locator('#admin-market-period').inputValue()===future,'auto-selected future period');
    const exported=await page.evaluate(()=>marketDataForExport());
    verify(staged.analysis.snapshots.every(s=>exported.analysis.snapshots.some(x=>x.period===s.period))&&exported.analysis.snapshots.some(s=>s.period===future),'append preserved history, including out-of-order imports');
    const next=exported.analysis.snapshots.find(s=>s.period===future);
    assert.deepEqual(next.series,latest.series);checks++;
    const dl=page.waitForEvent('download');await page.getByRole('button',{name:'Last ned markedsandelsdata'}).click();
    assert.deepEqual(JSON.parse(await fs.readFile(await (await dl).path(),'utf8')),exported);checks++;
    await page.getByRole('button',{name:'Forhåndsvis på siden'}).click();await page.locator('#admin-overlay').waitFor({state:'hidden'});
    await root.waitFor();verify(await root.getAttribute('data-period')===future,'preview new quarter');
    await page.evaluate(()=>show('Fremtind',true));
    const futureCard=page.locator('.market-card').first();
    verify((await futureCard.innerText()).includes(future),'company card follows new market quarter when financial view is latest');
    for(const v of [exported.shares.Fremtind,exported.segments.Fremtind.pm,exported.segments.Fremtind.bm])if(v)verify((await futureCard.innerText()).includes(v),'company card follows new market share');
    await page.evaluate(()=>show('market',true));await root.waitFor();
    verify(await root.getAttribute('data-period')===future,'latest market period after returning from company page');
    await root.locator('[data-ma-filter="period"]').selectOption(latest.period);verify(await root.getAttribute('data-period')===latest.period,'historical view retained');
    // Reject an incomplete multi-tab upload before it changes the fields.
    await page.evaluate(()=>openMarketAdmin());await page.locator('#admin-overlay').waitFor({state:'visible'});
    const before=await page.locator('#admin-values input').evaluateAll(els=>els.map(e=>e.value));
    delete b.Sheets.Tab7;b.SheetNames=b.SheetNames.filter(x=>x!=='Tab7');
    await page.locator('#inline-excel').setInputFiles({name:'broken.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:await zip(page,b)});
    await page.waitForFunction(()=>document.getElementById('admin-status').textContent.includes('Mangler Tab7'));
    verify(await page.locator('#market-download-button').isDisabled(),'invalid workbook cannot overwrite source error with download');
    verify(await page.locator('#market-preview-button').isDisabled(),'invalid workbook cannot preview stale values');
    const errorText=await page.locator('#admin-status').textContent();
    await page.evaluate(()=>downloadMarketSite());
    assert.equal(await page.locator('#admin-status').textContent(),errorText);checks++;
    assert.deepEqual(await page.locator('#admin-values input').evaluateAll(els=>els.map(e=>e.value)),before);checks++;
    await page.getByRole('button',{name:'Lukk ×',exact:true}).click();
    await page.locator('#admin-overlay').waitFor({state:'hidden'});
    // Expand an isolated test archive beyond twelve real date slots.
    let long=exported.analysis;
    for(const p of ['Q1 2026','Q1 2024','Q4 2023','Q2 2023','Q3 2022']){
     if(!long.snapshots.some(s=>s.period===p))long=D.append(long,D.parseWorkbook(workbookFromSnapshot(latest,p),{filename:p+'.xlsx',sha256:'f'.repeat(64)}));
    }
    const allDates=D.historyPeriods(long,future,'all');
    verify(allDates.length>12,'long history has more than twelve observations');
    await page.evaluate(data=>{admitMarketShares(data);FBMarketAnalysis.reset();FBMarketAnalysis.select('comparison','qoq');},{...exported,analysis:long});
    assert.deepEqual(await historyChart.locator('[data-ma-history-period]').evaluateAll(els=>els.map(e=>e.dataset.maHistoryPeriod)),allDates);checks++;
    await history.selectOption('recent');
    assert.deepEqual(await historyChart.locator('[data-ma-history-period]').evaluateAll(els=>els.map(e=>e.dataset.maHistoryPeriod)),allDates.slice(-12));checks++;
    await history.selectOption('all');
    assert.deepEqual(await historyChart.locator('[data-ma-history-period]').evaluateAll(els=>els.map(e=>e.dataset.maHistoryPeriod)),allDates);checks++;
    verify(await historyChart.locator('.ma-history-scroll').count()===1,'all history uses a scrollable plot');
    verify(await root.locator('[data-ma-chart="market-growth"] .ma-history-fit').count()===1&&await root.locator('[data-ma-chart="market-growth"] .ma-history-scroll').count()===0,'all premium history fits without scrolling');
    assert.deepEqual(await root.locator('[data-ma-chart="market-growth"] [data-ma-market-date]').evaluateAll(els=>els.map(e=>e.dataset.maMarketDate)),allDates,'all dates retained in compact extended history');checks++;
    const v=await viewport();verify(v.doc<=v.w+1&&v.body<=v.w+1&&v.root<=v.w+1,'long history must not overflow the page: '+JSON.stringify(v));
    await history.selectOption('recent');
    verify(await historyChart.locator('[data-ma-history-period]').count()===12,'recent filter restored');
    verify(await page.evaluate(()=>marketUpload.period)===future,'latest publication still current after history range changes');
    assert.deepEqual(await (await page.request.get(BASE+'data/market_shares.json')).json(),data);checks++;
   }
   await page.close();
  }
  console.log('MARKET_ANALYSIS_BROWSER_PASS',checks,'checks: 1440/320/390/430, all products and segments, full Excel import, period rollover, archive and export');
 }finally{await browser.close();}
}
main().catch(e=>{console.error('MARKET_ANALYSIS_BROWSER_FAIL',e.stack||e);process.exitCode=1});