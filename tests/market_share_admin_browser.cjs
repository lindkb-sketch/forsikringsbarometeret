/* Test owner entry in a real browser against the PR checkout, never writing published data. */
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {createHash}=require('node:crypto');
const fixture=require('./fixtures/tab5_2026q3_excerpt.json');
const fixedPublication=require('./fixtures/market_q3_2026_baseline.json');
const MarketData=require('../scripts/market_analysis_data.js');
async function openAdmin(page){await page.evaluate(()=>openMarketAdmin());await page.locator('#admin-overlay').waitFor({state:'visible'});}
async function serveFixedPublication(page){await page.route('**/data/market_shares.json*',route=>route.fulfill({json:fixedPublication}));}
const expected={
 Fremtind:['18,2','23,4','8,8','18,6','24,2','9,0'],
 Gjensidige:['25,8','23,5','30,1','26,3','23,6','30,9'],
 Tryg:['11,8','13,0','9,7','12,5','13,8','10,4'],
 Sampo:['20,5','18,3','24,3','20,6','18,3','24,5'],
 Frende:['4,0','4,9','2,3','3,7','4,6','2,0'],
 Protector:['2,2','','6,0','1,9','','5,2'],
 Storebrand:['6,3','8,3','2,6','5,7','7,7','2,2'],
 'KLP Skadeforsikring':['2,8','2,3','3,5','2,5','1,9','3,5']
};
async function tab5Upload(page,snapshot,preview=false){
 const result=await page.evaluate(rows=>{
  const parsed=parseMarketTab5(rows);
  // Inserting spacer columns must not move PM/BM to the wrong period.
  const shifted=rows.map(r=>[...r.slice(0,8),null,...r.slice(8,15),null,null,...r.slice(15)]);
  const small=structuredClone(rows);small[7][13]=0.42;
  const broken=structuredClone(rows);broken[2][20]='30.06.2026';
  const missing=structuredClone(rows);missing[1][18]='';
  const rejected=r=>{try{parseMarketTab5(r);return false}catch{return true}};
  return {parsed,shifted:parseMarketTab5(shifted),small:parseMarketTab5(small).imported.find(r=>r[0]==='Fremtind'&&r[1]==='pm')[2],zero:excelPct(0),dash:excelPct('-   '),broken:rejected(broken),missing:rejected(missing)};
 },fixture.rows);
 assert.deepEqual(result.parsed.columns,{total:{current:'G',prior:'F'},pm:{current:'N',prior:'M'},bm:{current:'U',prior:'T'}});
 assert.deepEqual(result.parsed.counts,{current:{total:8,pm:7,bm:8},prior:{total:8,pm:7,bm:8}});
 assert.deepEqual(result.shifted.imported,result.parsed.imported);
 assert.equal(result.small,'0,4');assert.equal(result.zero,'0,0');assert.equal(result.dash,'');
 assert.ok(result.broken&&result.missing,'Misaligned or missing segment headers must be rejected');
 // Exercise the real file picker and XLSX XML reader using a reduced,
 // source-derived OOXML workbook, preserving the original shared strings,
 // column coordinates, premium values, percentage points and blank cells.
 const payload=Buffer.from(await page.evaluate(async rows=>{
  const z=new JSZip(),ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const xml=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const strings=[],index=new Map();
  const str=v=>{if(!index.has(v)){index.set(v,strings.length);strings.push(v)}return index.get(v)};
  const rowXml=rows.map((r,i)=>'<row r="'+(i+4)+'">'+r.map((v,j)=>{
   if(v==null)return '';
   const ref=columnName(j)+(i+4);
   return typeof v==='number'?'<c r="'+ref+'"><v>'+v+'</v></c>':'<c r="'+ref+'" t="s"><v>'+str(v)+'</v></c>';
  }).join('')+'</row>').join('');
  z.file('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>');
  z.file('_rels/.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  z.file('xl/workbook.xml','<workbook xmlns="'+ns+'" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Tab5" sheetId="1" r:id="rId1"/></sheets></workbook>');
  z.file('xl/_rels/workbook.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>');
  z.file('xl/sharedStrings.xml','<sst xmlns="'+ns+'">'+strings.map(v=>'<si><t xml:space="preserve">'+xml(v)+'</t></si>').join('')+'</sst>');
  z.file('xl/worksheets/sheet1.xml','<worksheet xmlns="'+ns+'"><sheetData>'+rowXml+'</sheetData></worksheet>');
  return Array.from(await z.generateAsync({type:'uint8array'}));
 },fixture.rows));
 await page.locator('#admin-market-period').selectOption('Q2 2026');
 await page.locator('#inline-excel').setInputFiles({name:'Tab5_Q3_2026_regression.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:payload});
 await page.waitForFunction(()=>document.getElementById('admin-status').textContent.startsWith('Tab5 lest: Q3 2026'));
 assert.equal(await page.locator('#admin-market-period').inputValue(),'Q3 2026');
 assert.equal(await page.locator('#admin-prior-label').textContent(),'Q3 2025');
 assert.match(await page.locator('#admin-status').textContent(),/8\/8 · 7\/8 · 8\/8/);
 for(const [company,values] of Object.entries(expected)){
  let i=0;
  for(const p of ['current','prior'])for(const k of ['total','pm','bm']){
   assert.equal(await page.locator('[data-ac="'+company+'"][data-ak="'+k+'"][data-ap="'+p+'"]').inputValue(),values[i++],company+' '+p+' '+k);
  }
 }
 const exported=await page.evaluate(()=>marketDataForExport());
 const p=v=>v?v+' %':null;
 assert.equal(exported.status,'tab5_import');assert.equal(exported.period,'Q3 2026');assert.equal(exported.prior_period,'Q3 2025');
 assert.equal(exported.source_sha256,createHash('sha256').update(payload).digest('hex'));
 for(const [c,[total,pm,bm,pt,pp,pb]] of Object.entries(expected)){
  assert.equal(exported.shares[c],p(total));
  assert.deepEqual(exported.segments[c],{pm:p(pm),bm:p(bm)});
  assert.deepEqual(exported.previous[c],{total:p(pt),pm:p(pp),bm:p(pb)});
 }
 if(snapshot.source_sha256===fixture.source_sha256){
  for(const k of ['shares','segments','previous'])assert.deepEqual(exported[k],snapshot[k],'Published source-derived data must agree with exact Tab5 fixture: '+k);
 }
 const download=page.waitForEvent('download');
 await page.getByRole('button',{name:'Last ned markedsandelsdata'}).click();
 const file=await download;
 assert.deepEqual(JSON.parse(await fs.readFile(await file.path(),'utf8')),exported);
 if(preview){
  await page.getByRole('button',{name:'Forhåndsvis på siden'}).click();
  await page.locator('#admin-overlay').waitFor({state:'hidden'});
  await page.evaluate(()=>show('Fremtind',true));
  const card=await page.locator('.market-card').innerText();
  assert.ok(card.includes('Q3 2026')&&card.includes('23,4 %')&&card.includes('8,8 %'),card);
  assert.equal(await page.evaluate(()=>marketSegments.Protector.pm),null);
 }
}
const base=process.env.BAROMETER_URL;
if(!base)throw Error('BAROMETER_URL must identify the test checkout');
async function main(){
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox']});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});
  const response=await page.request.get(new URL('data/market_shares.json',base).href);
  assert(response.ok(),'Existing market data not available');
  const snapshot=await response.json();
  const input=(company,key,period)=>page.locator('[data-ac="'+company+'"][data-ak="'+key+'"][data-ap="'+period+'"]');
  const normalize=v=>v==null?'':Number(String(v).replace(/\s|%/g,'').replace(',','.')).toFixed(1).replace('.',',');
  await page.goto(new URL('?utm_source=chatgpt.com#metode',base).href,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.FBQuarterly?.period&&document.querySelector('#nav-methodology.active')&&document.querySelector('#metode'));
  assert.equal(await page.locator('#app h1').textContent(),'Forutsetninger og kilder');
  assert.equal(await page.locator('#app .top .tag').textContent(),
    await page.evaluate(()=>FBActivePeriod.label));
  await page.waitForFunction(()=>document.querySelectorAll('[data-doc-company]').length===9);
  assert.equal(await page.locator('[data-history-documentation]').count(),3);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.FBQuarterly?.period&&document.querySelector('#nav-methodology.active')&&document.querySelector('#metode'));
  await page.locator('#nav-home').click();
  await page.waitForFunction(()=>window.FBReportCalendar?.ready&&document.querySelector('#mo-calendar-next'));
  assert.equal(await page.evaluate(()=>location.hash),'','Leaving methodology must clear its deep link');
  const extended=await (await page.request.get(new URL('data/extended_insurer_financials.json',base).href)).json();
  const latest=await page.evaluate(()=>FBQuarterly.available[0]);
  const verifiedExtended=['KLP Skadeforsikring','Alm. Brand'].filter(n=>{
    const data=extended.insurers[n];
    return [data,...(data?.periods||[])].some(x=>x&&x.year===latest.year&&x.quarter===latest.quarter&&
      x.status==='verified_official_pdf_reconciled'&&Number.isFinite(x.metrics?.insurance_revenue)&&Number.isFinite(x.metrics?.combined_ratio)&&
      /^https:\/\//.test(x.source_url||'')&&/^[0-9a-f]{64}$/.test(x.source_sha256||''));
  });
  for(const n of verifiedExtended){
    assert.equal(await page.locator('#mo-calendar-pending .mon-cal-company strong').filter({hasText:n}).count(),0,n+' incorrectly pending');
    assert.equal(await page.locator('#mo-calendar-next .mon-cal-company strong').filter({hasText:n}).count(),1,n+' missing in next-quarter calendar');
  }
  await page.evaluate(()=>{location.hash='metode'});
  await page.waitForFunction(()=>document.querySelector('#nav-methodology.active')&&document.querySelector('#metode'));
  await page.waitForFunction(()=>marketUpload.snapshot);
  const entry=page.locator('#admin-entry');
  assert.equal(await entry.isVisible(),snapshot.publication_mode!=='automatic','Manual sidebar entry follows verified automatic publication');
  // The actual candidate contains every historical FNO quarter. Compare
  // a selected older financial quarter against its exact Tab5 observation.
  // On a partial baseline, missing market data must stay missing.
  const originalFinancial=await page.evaluate(()=>FBQuarterly.period);
  const financialLatest=await page.evaluate(()=>FBQuarterly.available[0]);
  const latestLabel='Q'+financialLatest.quarter+' '+financialLatest.year;
  const older=await page.evaluate(()=>FBQuarterly.available.find(q=>q.year!==FBQuarterly.available[0].year||q.quarter!==FBQuarterly.available[0].quarter));
  if(older){
   const label='Q'+older.quarter+' '+older.year;
   const expected=c=>MarketData.companyMarketView(snapshot,c,label,latestLabel);
   await page.evaluate(p=>monSetQuarter(p.year+'-'+p.quarter),older);
   await page.evaluate(()=>show('summary',true));
   assert.equal(await page.locator('#results-comparison th[data-fno-period-label="current"]').innerText(),'Markedsandel · '+label);
   const rows=await page.evaluate(()=>{
    const th=document.querySelector('#results-comparison th[data-fno-period-label="current"]');
    return [...th.closest('table').querySelectorAll('tbody tr')].map(tr=>({
      name:tr.cells[0].textContent.trim().replace(/^Frende Holding$/,'Frende'),
      value:tr.cells[th.cellIndex].textContent.trim()
    }));
   });
   for(const row of rows)if(expected(row.name))assert.ok(row.value.startsWith(expected(row.name).current.total||'—'),label+' '+row.name+' '+row.value);
   for(const company of Object.keys(snapshot.shares)){
    const view=expected(company);
    assert.equal(view.period,label);
    await page.evaluate(c=>show(c,true),company);
    const card=page.locator('#app .market-card').first();
    assert.equal(await card.locator('.name').innerText(),'Markedsandel · '+label,company+' exact financial and market quarter');
    assert.ok((await card.locator('.value').innerText()).startsWith(view.current.total||'—'),company+' exact historical FNO share');
    assert.deepEqual(await card.locator('.market-minor-row strong').allTextContents(),[view.current.pm||'—',view.current.bm||'—']);
    const prior=await card.locator('.prior').innerText();
    assert.ok(prior.includes(view.prior_period)&&prior.includes(view.previous.total||'—'),company+' exact prior-year market share');
   }
   await page.evaluate(p=>monSetQuarter(p.year+'-'+p.quarter),originalFinancial);
   await page.evaluate(()=>show('methodology',true));
   console.log('EXACT_HISTORICAL_FNO_PERIOD_PASS',label,'source available:',expected('Fremtind').available);
  }
  await openAdmin(page);
  await page.locator('#admin-overlay').waitFor({state:'visible'});
  assert.equal(await page.locator('#admin-market-period').inputValue(),snapshot.period);
  assert.equal(await page.locator('#admin-values input').count(),48);
  assert.equal(await input('KLP Skadeforsikring','total','current').count(),1);
  assert.equal(await input('KLP Skadeforsikring','pm','prior').count(),1);
  assert.equal(await page.locator('#admin-prior-label').textContent(),snapshot.prior_period);
  for(const c of Object.keys(snapshot.segments)){
   for(const k of ['total','pm','bm']){
    assert.equal(await input(c,k,'current').inputValue(),normalize(k==='total'?snapshot.shares[c]:snapshot.segments[c]?.[k]));
    assert.equal(await input(c,k,'prior').inputValue(),normalize(snapshot.previous[c]?.[k]));
   }
  }
  // Check the current shared company-card feed, including exact period and PM/BM.
  for(const [company,share] of Object.entries(snapshot.shares)){
   const card=await page.evaluate(c=>marketCard(c),company);
   assert.ok(card.includes(snapshot.period)&&card.includes(share),company+' latest card period/share');
   for(const v of [snapshot.segments[company]?.pm,snapshot.segments[company]?.bm,snapshot.previous[company]?.total])if(v)assert.ok(card.includes(v),company+' segment/prior share');
  }
  const alternate=await page.locator('#admin-market-period').evaluate((el,period)=>[...el.options].map(o=>o.value).find(v=>FBMarketData.order(v)>FBMarketData.order(period)),snapshot.period);
  assert.ok(alternate,'A newer manual test period is required');
  await page.locator('#admin-market-period').selectOption(alternate);
  assert((await page.locator('#admin-values input').evaluateAll(els=>els.map(e=>e.value))).every(v=>v===''),'New period inherited stale values');
  await input('Fremtind','total','current').fill('19,2');
  await input('KLP Skadeforsikring','total','current').fill('1,2');
  await input('KLP Skadeforsikring','total','prior').fill('1,1');
  await input('Fremtind','total','prior').fill('18,1');
  await input('Fremtind','pm','current').fill('0');
  await input('Fremtind','bm','prior').fill('101');
  await page.getByRole('button',{name:'Last ned markedsandelsdata'}).click();
  assert.match(await page.locator('#admin-status').textContent(),/Ugyldig prosent/);
  await input('Fremtind','bm','prior').fill('');
  const downloaded=page.waitForEvent('download');
  await page.getByRole('button',{name:'Last ned markedsandelsdata'}).click();
  const file=await downloaded;
  assert.equal(file.suggestedFilename(),'market_shares.json');
  const data=JSON.parse(await fs.readFile(await file.path(),'utf8'));
  assert.equal(data.period,alternate);
  assert.equal(data.prior_period,alternate.replace(/\d{4}/,y=>String(Number(y)-1)));
  assert.equal(data.status,'published_manual_snapshot');
  assert.equal(data.shares.Fremtind,'19,2 %');
  assert.equal(data.shares['KLP Skadeforsikring'],'1,2 %');
  assert.equal(data.previous['KLP Skadeforsikring'].total,'1,1 %');
  assert.equal(data.previous.Fremtind.total,'18,1 %');
  assert.equal(data.segments.Fremtind.pm,'0,0 %');
  assert.equal(data.segments.Fremtind.bm,null);
  assert(!('source_sha256' in data));
  await page.getByRole('button',{name:'Forhåndsvis på siden'}).click();
  await page.locator('#admin-overlay').waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>marketUpload.period),alternate);
  assert.equal(await page.evaluate(()=>marketShares.Fremtind),'19,2 %');
  await openAdmin(page);
  await page.locator('#admin-overlay').waitFor({state:'visible'});
  assert.equal(await input('Fremtind','total','current').inputValue(),'19,2');
  await page.keyboard.press('Escape');
  await page.locator('#admin-overlay').waitFor({state:'hidden'});
  await page.reload({waitUntil:'domcontentloaded'});
  await openAdmin(page);
  await page.locator('#admin-overlay').waitFor({state:'visible'});
  assert.equal(await input('Fremtind','total','current').inputValue(),normalize(snapshot.shares.Fremtind));
  // The fixed original Tab5 fixture stays a reproducible import test even
  // after the production period advances; the current feed was tested above.
  await serveFixedPublication(page);
  await page.reload({waitUntil:'domcontentloaded'});
  await openAdmin(page);
  await tab5Upload(page,fixedPublication,true);
  await page.unroute('**/data/market_shares.json*');
  assert.deepEqual(await (await page.request.get(new URL('data/market_shares.json',base).href)).json(),snapshot);
  await page.close();
  const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,acceptDownloads:true});
  await mobile.goto(base,{waitUntil:'domcontentloaded'});
  await mobile.locator('.exec-mobile-toggle').click();
  await mobile.waitForFunction(()=>marketUpload.snapshot);
  assert.equal(await mobile.locator('#admin-entry').isVisible(),snapshot.publication_mode!=='automatic','Mobile entry follows automatic publication');
  await openAdmin(mobile);
  await mobile.locator('#admin-overlay').waitFor({state:'visible'});
  assert.equal(await mobile.locator('#admin-values input').count(),48);
  for(const width of [390,320]){
    await mobile.setViewportSize({width,height:844});
    const geometry=await mobile.evaluate(()=>{
      const scroller=document.querySelector('.admin-scroll'),dialog=document.querySelector('.admin-dialog');
      const left=dialog.getBoundingClientRect().left,right=dialog.getBoundingClientRect().right;
      const fields=[...document.querySelectorAll('#admin-values input')];
      return {overflow:scroller.scrollWidth-scroller.clientWidth,dialogOverflow:dialog.scrollWidth-dialog.clientWidth,
        fields:fields.every(el=>{const r=el.getBoundingClientRect();return r.width>0&&r.height>=44&&r.left>=left&&r.right<=right;}),
        labels:[...document.querySelectorAll('.admin-cell-label')].every(el=>getComputedStyle(el).display!=='none')};
    });
    assert(geometry.overflow<=1&&geometry.dialogOverflow<=1&&geometry.fields&&geometry.labels,JSON.stringify({width,...geometry}));
  }
  await mobile.locator('[data-ac="Fremtind"][data-ak="total"][data-ap="current"]').fill('20,1');
  assert.equal(await mobile.locator('[data-ac="Fremtind"][data-ak="total"][data-ap="current"]').inputValue(),'20,1');
  await mobile.getByRole('button',{name:'Lukk ×',exact:true}).click();
  await mobile.locator('#admin-overlay').waitFor({state:'hidden'});
  // Prove direct fallback access on the actual current feed (also hidden UI).
  await mobile.goto(new URL('?admin=1',base).href,{waitUntil:'domcontentloaded'});
  await mobile.locator('#admin-overlay').waitFor({state:'visible'});
  assert.equal(await mobile.locator('#admin-market-period').inputValue(),snapshot.period);
  await serveFixedPublication(mobile);
  await mobile.reload({waitUntil:'domcontentloaded'});
  await mobile.locator('#admin-overlay').waitFor({state:'visible'});
  await tab5Upload(mobile,fixedPublication);
  await mobile.close();
  console.log('MARKET_SHARE_ADMIN_BROWSER PASS: desktop, mobile, direct link, existing data, period isolation, validation, JSON download, preview, real Tab5 XLSX import (all segment columns and periods), and unchanged published snapshot');
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1});
