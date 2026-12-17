/* Real mobile-browser checks, using the same financial data as desktop. */
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const BASE=process.env.BAROMETER_URL||'https://lindkb-sketch.github.io/forsikringsbarometeret/';
const COMPANIES=['Fremtind','Gjensidige','Tryg','Sampo','Frende','Protector','Storebrand','KLP Skadeforsikring','Alm. Brand'];
async function main(){
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox']});
 let checks=0;
 const verify=(ok,name,detail='')=>{checks++;assert.ok(ok,name+' '+detail)};
 async function viewport(page,label){
  const result=await page.evaluate(()=>({width:innerWidth,doc:document.documentElement.scrollWidth,body:document.body.scrollWidth,app:document.getElementById('app').getBoundingClientRect().right}));
  verify(result.doc<=result.width+1&&result.body<=result.width+1&&result.app<=result.width+1,'No whole-page horizontal overflow: '+label,JSON.stringify(result));
 }
 async function screenshot(page,name){
  fs.mkdirSync('data',{recursive:true});
  await page.screenshot({path:'data/browser_mobile_'+name+'.png',fullPage:true,animations:'disabled'});
 }
 try{
  for(const width of [320,390,430]){
   const page=await browser.newPage({viewport:{width,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(BASE,{waitUntil:'domcontentloaded',timeout:45000});
   await page.waitForFunction(()=>window.FBQuarterly?.period&&document.querySelector('#market-overview[data-period]:not([data-period=""])'),null,{timeout:45000});
   await page.evaluate(()=>FBMarketOverview.refresh());
   await viewport(page,width+' home');
   verify(await page.locator('.mo-mobile-scale').innerText().then(x=>x.includes('Combined ratio (%)')),'Explicit mobile bar units '+width);
   verify(await page.locator('.mo-mobile-cr').first().innerText().then(x=>x.startsWith('CR ')),'Explicit CR value label '+width);
   verify(await page.locator('.mo-history-values a,.mo-cr-comment-sources,.mo-cr-analysis-basis,.profit-foot').count()===0,'Clean market presentation '+width);
   verify(await page.locator('.profit-axis-title').first().innerText().then(x=>x.includes('(%)'))&&await page.locator('.profit-axis span').count()===3,'Profitability has percent axis '+width);
   const home=await page.evaluate(()=>{
    const bar=document.querySelector('.mo-bars'),chart=document.querySelector('#mo-cr-history .mo-line-svg'),area=document.querySelector('.mo-line-scroll');
    const labels=chart?[...chart.querySelectorAll('.mo-line-quarter')].map(x=>{const b=x.getBBox();return [b.x,b.x+b.width]}):[];
    const rows=[...document.querySelectorAll('.mo-company')];
    return {bar:bar&&getComputedStyle(bar).flexDirection,rows:rows.length,allFit:rows.every(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&el.scrollWidth<=el.clientWidth+1}),mobileValues:rows.every(el=>{const cr=el.querySelector('.mo-mobile-cr'),split=el.querySelector('.mo-mobile-split');return cr&&split&&cr.getClientRects().length&&split.getClientRects().length}),lineFit:area&&area.scrollWidth<=area.clientWidth+1,chartWidth:chart?.viewBox.baseVal.width,labels:labels.length,labelsFit:labels.every(([a,b])=>a>=0&&b<=chart.viewBox.baseVal.width)};
   });
   verify(home.bar==='column'&&home.rows>0&&home.allFit&&home.mobileValues,'All market rows fit phone '+width,JSON.stringify(home));
   verify(home.lineFit&&home.chartWidth===320&&home.labels===5&&home.labelsFit,'CR chart and all five labels fit phone '+width,JSON.stringify(home));
   verify(await page.evaluate(()=>{const a=document.querySelector('#mo-profitability-panel').getBoundingClientRect(),b=document.querySelector('#mo-cr-history').getBoundingClientRect();return b.top>=a.bottom-1&&Math.abs(b.width-a.width)<=1;}),'CR below profitability '+width);
   verify((await page.locator('#mo-cr-history h2').innerText()).includes('Gruppe/konsern')&&(await page.locator('#mo-profitability-panel h2').innerText()).includes('Gruppe/konsern'),'Group scope in both chart headings '+width);
   if(width===390)await screenshot(page,'market_390');
   const toggle=page.locator('#mo-cr-history [data-mo-cr-toggle]');
   verify(await page.locator('#mo-cr-history .mo-line-svg').getAttribute('data-cr-mode')==='all','CR defaults to full history on phone '+width);
   if(await toggle.count()){await toggle.tap();await viewport(page,width+' focused CR chart');await toggle.tap();}
   const legend=page.locator('.mo-line-legend-item:not(:disabled)').first();
   const count=await page.locator('.mo-line-series').count();
   await legend.tap();
   verify(await legend.getAttribute('aria-pressed')==='true'&&await page.locator('.mo-line-series[data-muted="true"]').count()===count-1,'Touch legend highlights company '+width);
   // The focusable SVG point and its transparent hit area share the same tap action.
   const point=page.locator('.mo-line-series[data-highlighted="true"] .mo-line-point').last();
   const pointPeriod=await point.getAttribute('data-period');
   await point.tap({force:true});
   verify((await page.locator('[data-cr-point-detail]').innerText()).includes(pointPeriod)&&await page.locator('[data-cr-point-detail] a').count()===0,'Touch point shows period without source clutter '+width);
   await legend.tap();
   verify(await legend.getAttribute('aria-pressed')==='false','Touch legend resets '+width);
   await viewport(page,width+' interactive CR chart');
   for(const [metric,label] of [['loss','Netto skadeprosent'],['cost','Kostnadsprosent']]){
    await page.locator('[data-mo-trend-metric="'+metric+'"]').tap();
    verify(await page.locator('[data-mo-trend-metric="'+metric+'"]').getAttribute('aria-pressed')==='true'&&await page.locator('.mo-line-svg').getAttribute('data-trend-metric')===metric,'Mobile metric selector '+label+' '+width);
    verify((await page.locator('#mo-cr-history h2').innerText()).includes(label)&&(await page.locator('#mo-cr-history h2').innerText()).includes('Gruppe/konsern')&&await page.locator('.mo-line-quarter').count()===5,'Mobile five quarters '+label+' '+width);
    await page.locator('.mo-line-point').first().focus();
    verify((await page.locator('[data-cr-point-detail]').innerText()).includes(label)&&await page.locator('[data-cr-point-detail] a').count()===0,'Mobile metric point detail '+label+' '+width);
    await viewport(page,width+' '+label+' chart');
   }
   await page.locator('[data-mo-trend-metric="cr"]').tap();
   // Actual menu navigation rather than programmatic show() for the first page.
   await page.locator('.exec-mobile-toggle').click();
   await page.locator('#nav-summary').click();
   await page.waitForFunction(()=>document.querySelector('#results-comparison table tbody tr'));
   await viewport(page,width+' summary');
   verify(await page.locator('.revenue-basis-notes,.financial-documentation').count()===0,'Clean mobile comparison '+width);
   verify(await page.locator('#results-comparison td[data-mobile-label]').count()>0,'Comparison cards have visible metric labels');
   verify(await page.locator('#results-comparison td[data-mobile-label="Netto skadeprosent"]').count()>0,'Mobile result table labels net loss ratio '+width);
   verify(await page.locator('#app table').count()===1&&await page.locator('#app .mon-calendar,#app .quarter-comment,#app .dynamic-kpis,#media-news,#nine-company-kpi-comparison').count()===0,'Only result comparison on phone '+width);
   for(const company of COMPANIES){
    await page.evaluate(c=>show(c,true),company);
    for(const type of ['Q3','H3']){
     await page.locator('.company-period-actions select').selectOption(type);
     const title=company+' '+type+' '+width;
     await page.waitForFunction(()=>window.FBInvestmentPortfolios?.select('Gjensidige',{year:2026,quarter:3})?.allocation,null,{timeout:30000});
     await viewport(page,title);
     const investment=page.locator('.investment-portfolio-panel');
     verify(await investment.count()===1,title+' one investment panel');
     const investmentLayout=await page.evaluate(()=>{
       const panel=document.querySelector('.investment-portfolio-panel');
       const next=document.querySelector('.stock-news-section')||document.querySelector('.stock-section')||document.querySelector('.company-media-news');
       const returnCardsFit=[...panel.querySelectorAll('.ip-return-item')].every(card=>{
         const label=card.querySelector(':scope > span'),value=card.querySelector('.ip-return-value strong'),arrow=card.querySelector('.ip-yoy');
         if(!label||!value||card.scrollWidth>card.clientWidth+2)return false;
         const lb=label.getBoundingClientRect(),vb=value.getBoundingClientRect(),ab=arrow?.getBoundingClientRect();
         return vb.top>=lb.bottom-1&&(!ab||ab.left>=vb.right-1);
       });
       return {order:!next||Boolean(panel.compareDocumentPosition(next)&Node.DOCUMENT_POSITION_FOLLOWING),
         fit:panel.scrollWidth<=panel.clientWidth+2&&returnCardsFit,
         period:window.FBQuarterly.period,charts:panel.querySelectorAll('[data-ip-chart]').length,
         split:!!panel.querySelector('[data-ip-split]'),standard:panel.querySelectorAll('.ip-return-grid-standard .ip-return-item').length,missing:panel.querySelectorAll('.ip-return-missing').length,cards:panel.querySelectorAll('.ip-return-item').length,prior:panel.querySelectorAll('[data-ip-prior]').length,sources:panel.querySelectorAll('.ip-source a').length};
     });
     verify(investmentLayout.order&&investmentLayout.fit,title+' investment panel before stock/news and fits',JSON.stringify(investmentLayout));
     if(investmentLayout.period.year===2026&&investmentLayout.period.quarter===3){
       const split=['Gjensidige','Tryg','Alm. Brand'].includes(company);
       verify(investmentLayout.charts===(split?2:1)&&investmentLayout.split===split&&investmentLayout.sources>0,title+' source-backed investment charts',JSON.stringify(investmentLayout));
       const expectedCards={'Gjensidige':4,'Tryg':2,'Alm. Brand':2,'Protector':2,'Fremtind':2,'Frende':1,'KLP Skadeforsikring':2,'Sampo':1,'Storebrand':2}[company];
       verify(investmentLayout.cards===expectedCards&&investmentLayout.missing===0,title+' reported investment return cards only',JSON.stringify(investmentLayout));
       if(split)verify(investmentLayout.standard===expectedCards&&investmentLayout.prior>0,title+' standardized match/free return cards and prior-year comparison',JSON.stringify(investmentLayout));
     }
     verify(await page.locator('.company-profitability .profit-quarter').count()===5,title+' has five historical quarters');
     verify((await page.locator('.company-profitability h2').innerText()).includes('Gruppe/konsern'),title+' has explicit group scope');
     verify(await page.locator('.company-profitability select').count()===0,title+' chart is issuer locked');
     verify(await page.locator('.company-financial-card[data-financial-metric="loss_ratio"]').innerText().then(x=>x.includes('Netto skadeprosent')),title+' uses net loss ratio label');
     verify(await page.locator('.quarter-comment a,.company-segments a,.financial-documentation,.stock-fineprint,.profit-foot,p.notice a').count()===0,title+' clean company page');
     verify(await page.locator('.company-profitability .profit-axis span').count()===3,title+' has labeled percent scale');
     if(await page.locator('.stock-chart-frame svg').count())verify(await page.locator('.stock-axis-unit').textContent().then(x=>/^Kurs \((NOK|DKK|SEK|EUR)\)$/.test(x)),title+' stock axis identifies currency');
     const layout=await page.evaluate(()=>{
      const tables=[...document.querySelectorAll('.company-segments table')],grid=document.querySelector('.kpi-seven.dynamic-kpis');
      const overflow=el=>el.scrollWidth>el.clientWidth+2;
      return {cards:!!grid&&[...grid.children].every(el=>!overflow(el)),segments:tables.every(t=>[...t.tBodies].every(b=>[...b.rows].every(tr=>!overflow(tr)&&[...tr.cells].slice(1).every(td=>td.dataset.mobileLabel&&getComputedStyle(td).display==='flex'))))};
     });
     verify(layout.cards&&layout.segments,title+' KPI and segment cards fit',JSON.stringify(layout));
    }
    if(width===390&&company==='Gjensidige'){await page.locator('.company-period-actions select').selectOption('Q3');await screenshot(page,'gjensidige_390');}
   }
   await page.waitForFunction(()=>marketUpload.snapshot);
   const automatic=await page.evaluate(()=>document.body.classList.contains('market-auto-active'));
   await page.locator('.exec-mobile-toggle').click();
   verify(await page.locator('#admin-entry').isVisible()===!automatic,width+' manual entry follows verified automatic publication');
   if(automatic){
    // Manual upload remains available only via the documented reserve link.
    await page.goto(new URL('?admin=1',BASE).href,{waitUntil:'domcontentloaded'});
   }else{
    await page.locator('#admin-entry').click();
   }
   await page.locator('#admin-overlay').waitFor({state:'visible'});
   const geometry=await page.evaluate(()=>{const d=document.querySelector('.admin-dialog'),s=document.querySelector('.admin-scroll');return {dialog:d.scrollWidth-d.clientWidth,table:s.scrollWidth-s.clientWidth,fields:document.querySelectorAll('#admin-values input').length}});
   verify(geometry.dialog<=1&&geometry.table<=1&&geometry.fields===48,width+' mobile market share editor',JSON.stringify(geometry));
   if(width===390)await screenshot(page,'admin_390');
   await page.locator('#admin-overlay').getByRole('button',{name:'Lukk ×',exact:true}).click();
   await page.goto(new URL('#metode',BASE).href,{waitUntil:'domcontentloaded'});
   await page.waitForFunction(()=>document.querySelector('#nav-methodology.active')&&window.FBQuarterly?.period);
   await page.waitForFunction(()=>document.querySelectorAll('[data-doc-company]').length===9);
   verify(await page.locator('[data-history-documentation]').count()===3,width+' centralized history source tables');
   await viewport(page,width+' methodology');
   verify(errors.length===0,width+' browser runtime errors',errors.join('; '));
   await page.close();
  }
  console.log('MOBILE_BROWSER_PASS',checks,'checks at widths 320/390/430, all nine companies, both modes, market charts, summary, admin and method');
 }finally{await browser.close();}
}
main().catch(e=>{console.error('MOBILE_BROWSER_FAIL',e.stack||e);process.exitCode=1});
