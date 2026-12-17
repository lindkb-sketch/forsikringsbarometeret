const test=require('node:test');
const assert=require('node:assert/strict');
const api=require('../scripts/investment_portfolios.js');
const data=require('../data/investment_portfolios.json');
const quarter={year:2026,quarter:3};
api.setData(data);

test('all nine portfolios have official source-backed period records',()=>{
  const names=['Gjensidige','Tryg','Alm. Brand','Fremtind','Protector','Frende','KLP Skadeforsikring','Sampo','Storebrand'];
  assert.deepEqual([...new Set(data.records.map(x=>x.company))].sort(),names.sort());
  for(const r of data.records)assert.ok(api.validRecord(r),r.company+' '+r.period);
  for(const company of names){
    const view=api.select(company,quarter);
    assert.ok(view.exact&&view.allocation,company);
    const html=api.html(company,quarter);
    assert.ok(html.includes('data-investment-company='));
    assert.ok(html.includes('data-ip-chart="total"'));
    assert.ok(html.includes('https://'));
    assert.equal(html.includes('data-ip-split="true"'),['Gjensidige','Tryg','Alm. Brand'].includes(company));
    assert.equal(html.includes('data-ip-chart="free"'),['Gjensidige','Tryg','Alm. Brand'].includes(company));
  }
});
test('Gjensidige displays reported quarterly return, match/free and total',()=>{
  const html=api.html('Gjensidige',quarter);
  assert.match(html,/59,5\s*%/);
  assert.match(html,/40,5\s*%/);
  assert.match(html,/68,3 mrd. NOK/);
  assert.match(html,/[-−]0,3\s*%/);
  assert.match(html,/0,0\s*%/);
  assert.match(html,/data-ip-prior="2025-Q3"/);
  assert.match(html,/data-yoy-direction="down"/);
});
test('historic and missing quarters never leak later allocation or stale returns',()=>{
  const older=api.html('Gjensidige',{year:2025,quarter:3});
  assert.doesNotMatch(older,/data-ip-chart/);
  api.setData({...data,records:data.records.filter(r=>r.period<='2026-Q3')});
  const future=api.html('Gjensidige',{year:2026,quarter:4});
  api.setData(data);
  assert.match(future,/30\.09\.2026/);
  assert.match(future,/ikke verifisert for Q4 2026/);
  assert.doesNotMatch(future,/[-−]0,3\s*%/);
  assert.match(future,/Ingen kildeverifisert isolert kvartalsavkastning/);
  const frende=api.html('Frende',quarter);
  assert.match(frende,/31\.12\.2025/);
  assert.match(frende,/Finansielle eiendeler per 30\.09\.2026/);
  assert.match(frende,/4,7 mrd. NOK/);
  assert.match(frende,/4,5 mrd. NOK/);
  assert.match(frende,/26,7 mill. NOK/);
});
test('partial allocation is identified rather than silently assigned to bonds',()=>{
  assert.match(api.html('Alm. Brand',quarter),/Hedge · ikke aktivaklassefordelt/);
  const sb=api.html('Storebrand',quarter);
  assert.match(sb,/31\.12\.2025/);
  assert.match(sb,/30\.09\.2026/);
  assert.match(sb,/Obligasjonsfond/);
  assert.match(sb,/Bredere segment enn Storebrand Forsikring AS/);
});
test('match/free companies share title order, dated holdings and prior arrows',()=>{
  for(const c of ['Gjensidige','Tryg','Alm. Brand']){
    const h=api.html(c,quarter);
    assert.match(h,/ip-return-grid-standard/);
    assert.match(h,/Beholdning per 30\.09\.2026/);
    assert.match(h,/Total investeringsportefølje/);
    assert.match(h,/data-ip-prior="2025-Q3"/);
    assert.match(h,/data-yoy-direction="down"/);
    const labels=['Total portefølje','Friportefølje','Matchportefølje','Netto investeringsresultat'];
    const start=h.indexOf('ip-return-grid-standard');
    let prev=start;
    for(const label of labels){const i=h.indexOf(label,prev);assert.ok(i>prev,c+' '+label);prev=i}
  }
  const tryg=api.html('Tryg',quarter);
  assert.match(tryg,/0,6\s*%/);
  const alm=api.html('Alm. Brand',quarter);
  assert.match(alm,/Ikke verifisert som prosent/);
});
test('bad amounts, malformed sources and duplicate period records rejected',()=>{
  const bad=structuredClone(data);
  bad.records[0].allocation.items[0].value=100;
  assert.throws(()=>api.setData(bad),/Ugyldig/);
  const badSource=structuredClone(data);
  badSource.records[0].returns[0].source.url='javascript:alert(1)';
  assert.throws(()=>api.setData(badSource),/Ugyldig/);
  assert.throws(()=>api.setData({...data,records:[...data.records,data.records[0]]}),/Duplisert/);
});
