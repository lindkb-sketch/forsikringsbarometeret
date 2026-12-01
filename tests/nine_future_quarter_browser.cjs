/* Isolated nine-issuer Q4 and Q1 browser replay; never use a public URL. */
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.BAROMETER_URL, label=process.env.DRILL_PERIOD;
if(!/^http:\/\/127\.0\.0\.1:\d+\/$/.test(base||'')||!['Q4 2026','Q1 2027'].includes(label))throw Error('Loopback stage and explicit fixture period required');
const names=['Fremtind','Gjensidige','Tryg','Sampo','Frende','Protector','Storebrand','KLP Skadeforsikring','Alm. Brand'];
const fields=['insurance_revenue','insurance_revenue_growth','insurance_service_result','loss_ratio','expense_ratio','combined_ratio','return_on_equity','solvency_ratio','profit_before_tax'];
const amounts=new Set(['insurance_revenue','insurance_service_result','profit_before_tax']);
const norm=v=>String(v).replace(/[\s\u00a0\u202f]/g,'').replace(/−/g,'-');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox']});
 try{
  for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
   const page=await browser.newPage({viewport,isMobile:viewport.width===390,hasTouch:viewport.width===390});
   const response=await page.goto(base,{waitUntil:'domcontentloaded',timeout:40000});
   assert.equal(response.status(),200);
   const data=await (await page.request.get(base+'data/nine_insurer_comparison.json')).json();
   assert.deepEqual(data.companies.map(c=>c.company),names);
   assert.ok(data.companies.every(c=>c.period===label));
   await page.waitForFunction(({names,label})=>window.FBQuarterly?.period&&window.FBMarketOverview&&window.FBNews?.editorial?.period===label&&
    'Q'+FBQuarterly.period.quarter+' '+FBQuarterly.period.year===label&&names.every(n=>FBQuarterly.isReportPublished(n,FBQuarterly.period)),
    {names,label},{timeout:35000});
   await page.waitForFunction(label=>document.getElementById('market-overview')?.dataset.period===label&&
      document.querySelector('#mo-cr-history .mo-history-values tbody')?.children.length===9,label,{timeout:20000});
   assert.match(await page.locator('#mo-cr-history h2').innerText(),/Gruppe\/konsern/);
   assert.match(await page.locator('#mo-profitability-panel h2').innerText(),/Gruppe\/konsern/);
   const latest=page.locator('#mo-cr-history .mo-history-values tbody tr');
   assert.equal(await latest.count(),9);
   for(const c of data.companies){
    const row=latest.filter({has:page.locator('th').filter({hasText:c.company==='Sampo'?'Sampo':c.company})});
    const cell=await row.locator('td').last().textContent();
    const v=Number(norm(cell).replace('%','').replace(',','.'));
    assert.ok(Math.abs(v-c.metrics.combined_ratio)<0.11,c.company+' latest isolated CR graph mismatch');
   }
   for(const [metric,key] of [['loss','loss_ratio'],['cost','expense_ratio']]){
    await page.locator('[data-mo-trend-metric="'+metric+'"]').click();
    assert.equal(await page.locator('.mo-line-svg').getAttribute('data-trend-metric'),metric);
    assert.match(await page.locator('#mo-cr-history h2').innerText(),/Gruppe\/konsern/);
    assert.equal(await page.locator('.mo-line-quarter').count(),5);
    for(const c of data.companies){
     const values=await page.locator('.mo-line-point[data-latest="true"]').evaluateAll((els,name)=>els.filter(e=>e.dataset.company===name).map(e=>Number(e.dataset.value)),c.company);
     assert.equal(values.length,1,c.company+' '+metric+' future component missing');
     assert.ok(Math.abs(values[0]-c.metrics[key])<1e-8,c.company+' '+label+' '+metric+' future component mismatch');
    }
   }
   await page.locator('[data-mo-trend-metric="cr"]').click();
   await page.evaluate(()=>show('methodology',true));
   for(const c of data.companies){
    const links=await page.locator('[data-doc-company="'+c.company+'"] a').evaluateAll(els=>els.map(el=>el.getAttribute('href')));
    assert.ok(links.includes(c.source_url),c.company+' future report must be accessible under methodology');
   }
   assert.equal(await page.locator('[data-history-documentation]').count(),3);
   const table=page.locator('#nine-company-kpi-comparison tbody');
   await table.waitFor({state:'visible',timeout:15000});
   for(const mode of ['quarter','ytd']){
    await page.locator('#nine-kpi-view-'+mode).click();
    assert.equal(await table.locator('tr').count(),9);
    for(const [i,c] of data.companies.entries()){
     const row=table.locator('tr').nth(i);
     assert.equal((await row.locator('td').nth(0).innerText()).trim(),c.company);
     assert.equal(await row.locator('td').nth(1).innerText(),label);
     const metrics=mode==='quarter'?c.metrics:c.ytd_metrics;
     for(const [j,key] of fields.entries()){
      const actual=norm(await row.locator('td').nth(j+2).innerText());
      const value=metrics[key];
      if(value==null)assert.match(actual,/Ikkerapportert|—/,c.company+' missing '+key);
      else{
       const expected=norm(new Intl.NumberFormat('nb-NO',{maximumFractionDigits:1,minimumFractionDigits:amounts.has(key)?0:1}).format(value));
       assert.ok(actual.startsWith(expected),c.company+' '+mode+' '+key+' '+actual+' != '+expected);
      }
     }
    }
   }
   for(const c of data.companies){
    await page.evaluate(name=>{period='Q3';show(name,true)},c.company);
    const article=page.locator('.quarter-comment').first();
    await article.waitFor({state:'visible'});
    assert.ok((await article.innerText()).includes(label),c.company+' stale article period');
    const paragraphs=await article.locator('p').allTextContents();
    assert.ok(paragraphs.length>=3&&paragraphs.slice(0,3).every(p=>p.trim().length>25),c.company+' article incomplete');
    assert.ok(await page.evaluate(({paragraphs,label})=>paragraphs.slice(0,3).every(p=>FBMarketOverview.companyBriefIsQualitative(p,label)),{paragraphs,label}),c.company+' '+label+' quarterly article repeats KPI figures');
    assert.equal(await article.locator('a').count(),0,c.company+' company brief contains report links');
    assert.match(await page.locator('.company-profitability h2').innerText(),/Gruppe\/konsern/);
    const graph=page.locator('.company-profitability .profit-quarter');
    assert.equal(await graph.count(),5,c.company+' chart missing quarters');
    assert.equal((await graph.last().textContent()).trim(),label,c.company+' graph stale');
    for(const [mode,option] of [['quarter','Q3'],['ytd','H3']]){
     await page.locator('.company-period-actions select').selectOption(option);
     const card=page.locator('.company-financial-card[data-financial-metric="combined_ratio"]');
     const text=await card.locator('.financial-current').textContent();
     const number=await page.evaluate(v=>FBMarketOverview.financialNumber(v),text);
     assert.ok(typeof number==='number'&&Math.abs(number-c[mode==='quarter'?'metrics':'ytd_metrics'].combined_ratio)<0.11,c.company+' '+mode+' company CR mismatch '+text);
    }
   }
   if(viewport.width===390){
    await page.evaluate(()=>show('home',true));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Mobile page overflow');
   }
   console.log('NINE_FUTURE_BROWSER PASS',label,viewport.width,'9 articles, 9 graphs, 18 issuer views, quarter and HIÅ table');
   await page.close();
  }
 }finally{await browser.close()}
})().catch(e=>{console.error('NINE_FUTURE_BROWSER FAIL',e);process.exit(1)});
