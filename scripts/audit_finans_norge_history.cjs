/* Inventory source scopes and test older files with the actual shared importer.
   Each source is isolated; a failure must not hide the rest of the inventory.
   This audit never writes the production feed or stages a publishable candidate. */
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const {chromium}=require('playwright');
const D=require('./market_analysis_data.js');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
async function main(){
 const out=process.argv[2],base=process.env.BAROMETER_URL||'http://127.0.0.1:8768/';
 const manifest=JSON.parse(await fs.readFile(path.join(out,'manifest.json'),'utf8'));
 const original=await fs.readFile('data/market_shares.json'),rows=[];
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox']});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  await page.goto(base,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.FBMarketData&&typeof marketUpload!=='undefined'&&marketUpload.snapshot,{},{timeout:60000});
  for(const e of manifest.entries){
   const row={...e,validation:'not_validated'};
   if(e.status==='downloaded'){
    try{
     const file=path.join(out,'originals',e.filename);
     if(sha(await fs.readFile(file))!==e.sha256)throw Error('SHA mismatch');
     await page.evaluate(()=>{if(!document.getElementById('admin-overlay').hidden)closeMarketAdmin();return openMarketAdmin();});
     await page.locator('#admin-overlay').waitFor({state:'visible'});
     await page.locator('#inline-excel').setInputFiles(file);
     await page.waitForFunction(()=>['ready','error'].includes(marketImportState),{},{timeout:60000});
     row.message=await page.locator('#admin-status').innerText();
     if(await page.evaluate(()=>marketImportState)==='ready'){
      const s=await page.evaluate(()=>adminWorkbook.analysis);
      if(!s)throw Error('No complete Tab5–16 analysis');
      D.validateSnapshot(s);
      if(s.period!==e.period||s.source_sha256!==e.sha256)throw Error('Internal period or source SHA mismatch');
      row.validation='passed';row.periods=s.periods;row.companies=s.companies;
      row.series=Object.keys(s.series).length;row.source_notes=s.source_notes||[];
      row.market_total_1000kr=s.series['5T'].premium[2];
     }else row.validation='rejected';
    }catch(err){row.validation='error';row.error=String(err.message||err);}
   }
   rows.push(row);
   console.log('HISTORICAL_VALIDATION',JSON.stringify({period:row.period,status:row.status,validation:row.validation,message:row.message,error:row.error,companies:row.companies}));
  }
 }finally{await browser.close()}
 if(sha(original)!==sha(await fs.readFile('data/market_shares.json')))throw Error('Audit altered published data');
 const accepted=rows.filter(r=>r.validation==='passed');
 await fs.writeFile(path.join(out,'audit.json'),JSON.stringify({first:'Q1 2018',requested:rows.length,passed:accepted.length,rows},null,2)+'\n');
 console.log('HISTORICAL_AUDIT_SUMMARY',JSON.stringify({requested:rows.length,downloaded:rows.filter(r=>r.status==='downloaded').length,passed:accepted.length,rejected:rows.length-accepted.length}));
 if(process.env.GITHUB_STEP_SUMMARY)await fs.appendFile(process.env.GITHUB_STEP_SUMMARY,'## Eldre historikk fra Q1 2018 (diagnostikk, ingen publisering)\n\n'+accepted.length+' / '+rows.length+' originalfiler bestod eksisterende import.\n\n| Rapportkvartal | Resultat | Merknad |\n|---|---|---|\n'+rows.map(r=>'| '+r.period+' | '+r.validation+' | '+String(r.error||r.message||'').replace(/\|/g,'/').replace(/\n/g,' ').slice(0,200)+' |').join('\n')+'\n');
}
main().catch(e=>{console.error(e);process.exitCode=1});
