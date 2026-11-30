/* Exact synthetic Q4 2026 end-to-end UI assertions; never contacts issuers. */
const {chromium}=require('playwright');
const base=process.env.BAROMETER_URL;
if(!base)throw Error('BAROMETER_URL required');
(async()=>{
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox']});
try{
const page=await browser.newPage();
const res=await page.goto(base,{waitUntil:'domcontentloaded',timeout:40000});
if(res.status()!==200)throw Error('Homepage HTTP '+res.status());
await page.waitForFunction(()=>window.FBQuarterly?.period&&typeof MON_Q3!=='undefined'&&window.FBNews?.editorial,null,{timeout:35000});
const info=await page.evaluate(()=>({period:FBQuarterly.period,companies:JSON.parse(JSON.stringify(MON_Q3)),graph:profitabilityQuarters.slice(),brief:FBNews.editorial?.period}));
const companies=['Fremtind','Gjensidige','Tryg','Sampo','Frende','Protector','Storebrand'];
const assert=(condition,message)=>{if(!condition)throw Error(message)};
assert(info.period.year===2026&&info.period.quarter===4,'Wrong selected quarter: '+JSON.stringify(info.period));
assert(info.graph.length===5&&info.graph.join(',')==='Q4 2025,Q1 2026,Q2 2026,Q3 2026,Q4 2026','Graph period mismatch: '+info.graph);
assert(info.brief==='Q4 2026','Editorial period mismatch: '+info.brief);
for(let i=0;i<companies.length;i++){
const c=companies[i],view=info.companies[c];
const parse=v=>Number(String(v).replace(/[\s\u00a0]/g,'').replace('%','').replace(',','.'));
assert(view,'Missing '+c+' in browser state');
assert(Math.abs(parse(view.cr)-(80+i))<0.15,c+' CR mismatch: '+view.cr);
assert(Math.abs(parse(view.revenue)-(1000+110*i))<0.6,c+' revenue mismatch: '+view.revenue);
assert(view.source?.includes('simulation.invalid'),c+' missing isolated synthetic source');
}
// Sampo Q4 must show real quarter-bound Nordic segment values in the UI,
// not stale static values or values borrowed from group totals.
const sampoSegments=await page.evaluate(()=>JSON.parse(JSON.stringify(segmentData.Sampo)));
for(const [segment,expectedRevenue,expectedCR] of [
  ['Private Nordic',700,82],['Nordic Commercial',800,83]
]){
 const view=sampoSegments.find(x=>x.name===segment);
 assert(view,'Sampo segment missing in actual browser: '+segment);
 assert(Math.abs(Number(view.cr.replace(/[^0-9,]/g,'').replace(',','.'))-expectedCR)<0.15,
   segment+' combined ratio is not current Q4: '+view.cr);
 assert(view.note?.includes('Q4 2026')&&view.note?.includes('simulation.invalid'),
   segment+' lacks quarter-specific source evidence');
}
const sampoFeed=await page.evaluate(()=>FBQuarterly.verified.observations.filter(r=>
 r.company==='Sampo'&&r.year===2026&&r.quarter===4&&
 r.period_type==='quarter'&&r.test_only_synthetic));
for(const segment of [null,'Private Nordic','Nordic Commercial']){
 const scope=segment===null?'group':'reported_segment';
 const rows=sampoFeed.filter(r=>r.scope===scope&&(segment===null||r.segment===segment));
 assert(new Set(rows.map(r=>r.metric)).size===5,
   'Sampo '+(segment||'Group')+' missing metrics in browser verified feed');
}
for(const mode of ['quarter','ytd']){
 for(const company of companies){
  const detail=await page.evaluate(({mode,company})=>{
   period=mode==='ytd'?'H3':'Q3';
   show(company);
   const expected=FBQuarterly.selectedData[mode][company]||{};
   const cards=Array.from(document.querySelectorAll('.dynamic-kpis > .metric')).slice(0,2)
     .map(el=>({value:el.querySelector('.value')?.textContent?.trim(),
       previous:el.querySelector('.prior')?.textContent?.trim(),
       period:el.getAttribute('data-financial-period'),
       source:el.getAttribute('data-financial-source')}));
   return {expected,cards};
  },{company,mode});
  assert(detail.cards.length===2,company+' '+mode+' detail cards missing');
  const chart=await page.locator('.company-profitability');
  assert(await chart.count()===1,company+' '+mode+' profitability chart missing');
  assert((await chart.innerText()).includes('Utvikling i lønnsomhet · '+company+' · Gruppe/konsern'),
    company+' '+mode+' profitability chart shows wrong issuer');
  assert(await chart.locator('.profit-quarter').count()===5,
    company+' '+mode+' profitability timeline must contain five quarters');
  const chartLabels=await chart.locator('.profit-quarter').allTextContents();
  assert(chartLabels.join(',')==='Q4 2025,Q1 2026,Q2 2026,Q3 2026,Q4 2026',
    company+' '+mode+' profitability timeline failed Q4 rollover: '+chartLabels);

  for(const card of detail.cards)
   assert(card.source==='verified-quarterly-feed'&&card.period===mode,
     company+' '+mode+' has stale/fixed company card');
  if(detail.expected.revenue){
   assert(detail.cards[0].value?.includes(detail.expected.growth||'') && detail.cards[1].value?.includes(detail.expected.result||''),
     company+' '+mode+' figures do not match source model');
   if(detail.expected.growthPrev)
    assert(detail.cards[0].previous.includes(detail.expected.growthPrev),company+' '+mode+' wrong prior growth');
   if(detail.expected.resultPrev)
    assert(detail.cards[1].previous.includes(detail.expected.resultPrev),company+' '+mode+' wrong prior result');
  }else{
   assert(detail.cards.every(c=>c.value==='—'&&c.previous==='(—)'),
     company+' '+mode+' leaked unreleased report or prior figures: '+JSON.stringify(detail.cards));
  }
 }
}
await page.evaluate(()=>{period='Q3';show('home')});
console.log('FUTURE_BROWSER PASS 7/7 Q4 group figures + 14 issuer Q4 quarter/HIÅ detail views, graph and editorial');
}finally{await browser.close()}
})().catch(err=>{console.error('FUTURE_BROWSER FAIL',err.message);process.exit(1)});
