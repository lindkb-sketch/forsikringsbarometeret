/* Live-source proof and staging. Use the actual site's Excel upload,
 * validation, publication merge and export, in Chrome. No separate parser,
 * guessed numbers, synthetic Excel, or writes to the checkout.
 */
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const D=require('./market_analysis_data.js');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const withoutArchive=({analysis,...rest})=>rest;

async function main(){
 const out=process.argv[2],base=process.env.BAROMETER_URL||'http://127.0.0.1:8767/';
 assert.ok(out,'Output directory required');
 const manifest=JSON.parse(await fs.readFile(path.join(out,'manifest.json'),'utf8'));
 const baseBytes=await fs.readFile('data/market_shares.json');
 assert.equal(sha(baseBytes),manifest.base_sha256,'Production baseline changed during download');
 const initial=JSON.parse(baseBytes);
 if(initial.analysis)D.validate(initial.analysis);
 const seen=new Set(),results=[];
 let staged=initial;
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox']});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});
  await page.goto(base,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.FBMarketData&&window.FBMarketAnalysis&&typeof marketUpload!=='undefined'&&marketUpload.snapshot,{},{timeout:60000});
  assert.deepEqual(await page.evaluate(()=>marketUpload.snapshot),initial,'Browser baseline differs from checked-out JSON');
  for(const entry of manifest.entries){
   assert.ok(!seen.has(entry.period),'Duplicate reporting quarter');seen.add(entry.period);
   const before=staged,old=before.analysis?.snapshots.find(s=>s.period===entry.period);
   if(entry.status==='not_modified'){
    assert.ok(!manifest.full_download&&old&&old.source_url===entry.url&&old.source_sha256===entry.sha256,'304 without matching verified snapshot');
    D.validateSnapshot(old);
    results.push({...entry,actors:old.companies.length,premium_series:Object.keys(old.series).length,count_series:Object.values(old.series).filter(s=>s.volume).length,source_notes:old.source_notes||[]});
    continue;
   }
   assert.equal(entry.status,'downloaded');
   const file=path.join(out,'originals',entry.filename),bytes=await fs.readFile(file);
   assert.equal(sha(bytes),entry.sha256,'Original bytes do not match manifest');
   await page.evaluate(()=>openMarketAdmin());
   await page.locator('#admin-overlay').waitFor({state:'visible'});
   await page.locator('#inline-excel').setInputFiles(file);
   await page.waitForFunction(()=>['ready','error'].includes(marketImportState),{},{timeout:60000});
   const status=await page.locator('#admin-status').innerText();
   assert.equal(await page.evaluate(()=>marketImportState),'ready',entry.period+': '+status);
   assert.ok(status.includes('Tab5–16 kontrollert'),entry.period+' did not pass the full original workbook importer');
   assert.equal(await page.locator('#admin-market-period').inputValue(),entry.period);
   assert.ok(await page.locator('#market-download-button').isEnabled());
   const parsed=await page.evaluate(()=>({snapshot:adminWorkbook.analysis,publication:marketDataForExport()}));
   const s=parsed.snapshot;
   assert.equal(s.period,entry.period,'Catalog period must equal workbook reporting period');
   assert.equal(s.source_sha256,entry.sha256,'Browser must hash the original downloaded bytes');
   D.validateSnapshot(s);
   assert.equal(Object.keys(s.series).length,30);
   assert.equal(Object.values(s.series).filter(v=>v.volume).length,22);
   // Exercise the actual JSON-download path, not just an in-memory result.
   const download=page.waitForEvent('download');
   await page.locator('#market-download-button').click();
   assert.deepEqual(JSON.parse(await fs.readFile(await (await download).path(),'utf8')),parsed.publication);
   if(D.order(entry.period)<D.order(before.period))assert.deepEqual(withoutArchive(parsed.publication),withoutArchive(before),'Historical import must not roll back latest cards');
   let candidate=parsed.publication;
   // Same raw bytes are not a new revision. Keep original displayed file
   // names and card metadata; check normalized values are truly identical.
   if(old?.source_sha256===entry.sha256){
    for(const k of ['periods','companies','series','marketPerson'])assert.deepEqual(s[k],old[k],entry.period+' unchanged source must parse consistently: '+k);
    candidate={...before,analysis:D.append(before.analysis,{...old,...(s.source_notes?{source_notes:s.source_notes}:{})})};
   }
   const archive=candidate.analysis;
   const snapshot=archive.snapshots.find(x=>x.period===entry.period);
   assert.equal(snapshot.source_sha256,entry.sha256);
   snapshot.source_url=entry.url;
   if(entry.etag)snapshot.source_etag=entry.etag;else delete snapshot.source_etag;
   if(entry.last_modified)snapshot.source_last_modified=entry.last_modified;else delete snapshot.source_last_modified;
   if(candidate.period===entry.period&&candidate.source_sha256===entry.sha256)candidate.source_url=entry.url;
   D.validate(archive);
   // Confirm the actual preview succeeds, then attach transport provenance.
   await page.locator('#market-preview-button').click();
   await page.locator('#admin-overlay').waitFor({state:'hidden'});
   await page.evaluate(data=>{admitMarketShares(data);marketPreview=true;},candidate);
   staged=await page.evaluate(()=>marketUpload.snapshot);
   assert.deepEqual(staged,candidate);
   const row={...entry,actors:s.companies.length,premium_series:30,count_series:22,market_total_1000kr:s.series['5T'].premium[2],source_notes:s.source_notes||[]};
   results.push(row);
   console.log('FINANS_NORGE_ORIGINAL_VALIDATED',JSON.stringify({...row,source_notes:row.source_notes.length}));
  }
  D.validate(staged.analysis);
  assert.ok(D.order(staged.period)>=D.order(initial.period));
  for(const old of initial.analysis?.snapshots||[])assert.ok(staged.analysis.snapshots.some(s=>s.period===old.period),'Archive period lost: '+old.period);
  const dates=D.available(staged.analysis),latest=dates.at(-1);
  for(const q of dates){
   const containing=staged.analysis.snapshots.filter(s=>s.periods.includes(q)).sort((a,b)=>D.order(b.period)-D.order(a.period));
   assert.equal(D.snapshot(staged.analysis,q).source_sha256,containing[0].source_sha256,'Wrong overlapping source '+q);
  }
  for(let i=1;i<dates.length;i++)if(D.previousQuarter(dates[i])===dates[i-1]){
   const s=D.snapshot(staged.analysis,dates[i]),prev=D.snapshot(staged.analysis,dates[i-1]);
   const a=D.compare(s,5,'T',dates[i],'*',prev,dates[i-1]);
   assert.ok(Number.isFinite(a.growth),'Missing verified adjacent growth '+dates[i]);
  }
  assert.equal(staged.period,latest,'Published period must match latest archive observation');
  const changed=!same(staged,initial);
  const candidateBytes=Buffer.from(JSON.stringify(staged,null,2)+'\n','utf8');
  await fs.writeFile(path.join(out,'candidate.json'),candidateBytes);
  const evidence={status:'passed',catalog:manifest.catalog,full_download:manifest.full_download,base_sha256:manifest.base_sha256,
   candidate_sha256:sha(candidateBytes),changed,latest_period:latest,archive_periods:staged.analysis.snapshots.map(s=>s.period),observations:dates,
   files:results,validated_commit:process.env.GITHUB_SHA||null};
  await fs.writeFile(path.join(out,'evidence.json'),JSON.stringify(evidence,null,2)+'\n');
  console.log('FINANS_NORGE_LIVE_IMPORT_PASS',JSON.stringify({files:results.length,downloaded:results.filter(r=>r.status==='downloaded').length,report_quarters:staged.analysis.snapshots.length,observations:dates.length,first:dates[0],latest,changed}));
  if(process.env.GITHUB_OUTPUT)await fs.appendFile(process.env.GITHUB_OUTPUT,'changed='+changed+'\n');
  if(process.env.GITHUB_STEP_SUMMARY)await fs.appendFile(process.env.GITHUB_STEP_SUMMARY,
   '## Finans Norge – Skadeforsikring / premiestatistikk\n\n'+
   results.filter(r=>r.status==='downloaded').length+' originalfiler hentet direkte og validert med den manuelle Chrome-importen.\n\n'+
   dates.length+' historiske observasjoner, '+dates[0]+' – '+latest+'.\n\n'+
   '| Rapportkvartal | SHA-256 | Resultat |\n|---|---|---|\n'+results.map(r=>'| '+r.period+' | '+r.sha256+' | '+r.status+' / validert |').join('\n')+'\n');
 }finally{await browser.close()}
 assert.equal(sha(await fs.readFile('data/market_shares.json')),manifest.base_sha256,'Audit modified production data');
}
main().catch(e=>{console.error('FINANS_NORGE_LIVE_IMPORT_FAIL',e.stack||e);process.exitCode=1});
