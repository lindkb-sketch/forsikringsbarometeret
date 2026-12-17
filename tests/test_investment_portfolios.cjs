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
    const labels=c==='Gjensidige'?['Totalportefølje · avkastning','Friportefølje · avkastning','Matchportefølje · avkastning','Totalportefølje · netto investeringsresultat']:['Friportefølje · avkastning',c==='Tryg'?'Samlet netto investeringsresultat':'Samlet investeringsresultat'];
    const actual=[...h.matchAll(/<div class="ip-return-item"><span>([^<]+)<\/span>/g)].map(m=>m[1]);
    assert.deepEqual(actual,labels,c+' reported cards');
    assert.doesNotMatch(h,/ip-return-missing|Ikke verifisert som prosent/);
  }
  const tryg=api.html('Tryg',quarter);
  assert.match(tryg,/0,6\s*%/);
  const alm=api.html('Alm. Brand',quarter);
  assert.doesNotMatch(alm,/ip-return-missing|Ikke verifisert som prosent/);
});
test('available values are displayed on all nine pages without placeholder cards',()=>{
  const counts={'Gjensidige':4,'Tryg':2,'Alm. Brand':2,'Protector':2,'Fremtind':2,'Frende':1,'KLP Skadeforsikring':2,'Sampo':1,'Storebrand':2};
  for(const [company,count] of Object.entries(counts)){
    const html=api.html(company,quarter);
    assert.equal([...html.matchAll(/<div class="ip-return-item">/g)].length,count,company);
    assert.doesNotMatch(html,/ip-return-missing/);
  }
  assert.match(api.html('Gjensidige',quarter),/Friportefølje · avkastning<\/span><div class="ip-return-value"><strong[^>]*>0,0 %<\/strong>/);
  assert.match(api.html('Fremtind',quarter),/Fjorårstall ikke verifisert/);
  assert.match(api.html('Storebrand',quarter),/data-yoy-direction="flat"/);
});
test('each amount card identifies the correct scope and calculation basis',()=>{
  const expected={
    Gjensidige:['Totalportefølje · netto investeringsresultat','Etter forsikringsfinans'],
    Tryg:['Samlet netto investeringsresultat','Fri- og matchportefølje samt øvrige finansposter'],
    'Alm. Brand':['Samlet investeringsresultat','Fri- og hedgeportefølje · Etter rente på forsikringsavsetninger'],
    Protector:['Netto investeringsinntekt · konsern'],
    Fremtind:['Netto investeringsinntekter · konsern'],
    Frende:['Netto investeringsinntekter · Frende Skade'],
    'KLP Skadeforsikring':['Finansinntekter · KLP Skadeforsikring'],
    Storebrand:['Netto investeringsinntekter · Storebrand Forsikring AS']
  };
  for(const [company,[label,basis]] of Object.entries(expected)){
    const html=api.html(company,quarter);
    const card=html.split('<div class="ip-return-item"><span>'+label+'</span>')[1]?.split('<div class="ip-return-item">')[0]?.split('<div class="ip-return-extra">')[0];
    assert.ok(card,company+' explicit scope in card');
    if(basis)assert.ok(card.includes(basis),company+' calculation basis in same card');
  }
  assert.match(api.html('Gjensidige',quarter),/Totalportefølje · avkastning etter forsikringsfinans/);
  assert.match(api.html('Storebrand',quarter),/Insurance-segmentet · avkastning/);
  assert.match(api.html('Storebrand',quarter),/ikke avkastning på diagrammets portefølje/);
  assert.match(api.html('Sampo',quarter),/Totalportefølje · avkastning/);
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
