const test=require('node:test'),assert=require('node:assert/strict');
const D=require('../scripts/market_analysis_data.js');
const {workbookFromSnapshot}=require('./fixtures/market_workbook.cjs');
const data=require('../data/market_shares.json');
const s=data.analysis.snapshots.find(x=>x.source_sha256==='89ebaf196ca940f77cfad33bdcb61e097a5fbaab344c8f7e8f05252a52a2d767')||data.analysis.snapshots[0];
const meta={filename:'synthetic.xlsx',sha256:'a'.repeat(64)};
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
test('all 52 source arrays, 31 actors and source totals reconcile',()=>{
 D.validate(data.analysis);
 assert.equal(s.companies.length,31);
 assert.equal(Object.keys(s.series).length,30);
 assert.equal(Object.values(s.series).filter(x=>x.volume).length,22);
 assert.equal(s.series['5T'].premium[2],114412898);
 assert.equal(s.series['5P'].premium[2],73498857);
 assert.equal(s.series['5B'].premium[2],40914041);
 const checks={'5T':['b7a8dbc3'],'5P':['433d9867'],'5B':['43600ba9'],'6T':['70677d97','a440c970'],'6P':['7e2dfccb','b61f661c'],'6B':['d38c666d','c5d044a6'],'7T':['4a060f87','a9e51cab'],'8T':['74c114f5'],'8P':['26e84845','43adba9f'],'8B':['73e87689'],'9T':['877820c1','50d584a9'],'9I':['1bb2e346','2f42c69f'],'9K':['14ec1cf6','cc876de8'],'10T':['2b81a358','0dfc8381'],'10I':['f3b2397f','50d3b8a5'],'10K':['f8b93e7a','8f4cd99a'],'11T':['c0b00f3d','83230446'],'12T':['fdff7c1b','09915fbb'],'12I':['abc0525a','8c45f372'],'12K':['e8995dae','8b21e67a'],'13T':['385703e8','05d6b977'],'13I':['70648bf3','02773db9'],'13K':['cf28e5ab','6857d611'],'14T':['fb8f2e3e','8d7fc366'],'14I':['71082390','5f430595'],'14K':['06ef5464','3789a2a5'],'15T':['eeb2610c'],'15P':['c0cba6bd'],'15B':['69b2d1fe'],'16T':['9164ecae','311a3ae4']};
 const hash=a=>{let h=2166136261;for(const c of a.join(','))h=Math.imul(h^c.charCodeAt(0),16777619)>>>0;return h.toString(16).padStart(8,'0');};
 if(s.source_sha256==='89ebaf196ca940f77cfad33bdcb61e097a5fbaab344c8f7e8f05252a52a2d767')for(const [k,hs] of Object.entries(checks))assert.deepEqual([s.series[k].premium,...(s.series[k].volume?[s.series[k].volume]:[])].map(hash),hs,k);
});
test('actual source layout round trips all product and segment data',()=>{
 const parsed=D.parseWorkbook(workbookFromSnapshot(s),meta);
 assert.deepEqual(parsed.series,s.series);
 assert.deepEqual(parsed.companies,s.companies);
 assert.deepEqual(parsed.marketPerson,s.marketPerson);
 assert.equal(parsed.period,s.period);
});
test('future uploads preserve historical snapshots; Q4 and Q1 rollover, moved columns',()=>{
 let analysis=data.analysis;
 for(const period of ['Q4 2026','Q1 2027']){
  const next=D.parseWorkbook(workbookFromSnapshot(s,period,{shift:true}),meta);
  assert.equal(next.period,period);
  assert.deepEqual(next.series,s.series);
  analysis=D.append(analysis,next);
  assert.ok(D.available(analysis).includes(period));
  assert.equal(D.snapshot(analysis,s.period).source_sha256,s.source_sha256);
 }
 assert.equal(D.snapshot(analysis,'Q4 2026').period,'Q4 2026');
 assert.equal(D.snapshot(analysis,'Q1 2027').period,'Q1 2027');
 assert.equal(D.prior('Q1 2027'),'Q1 2026');
 assert.equal(D.append(analysis,analysis.snapshots.at(-1)).snapshots.length,analysis.snapshots.length);
});
test('strict admission rejects missing tabs, broken dates, incorrect percentages and I ALT mismatch',()=>{
 const build=()=>workbookFromSnapshot(s);
 let b=build();delete b.Sheets.Tab7;b.SheetNames=b.SheetNames.filter(x=>x!=='Tab7');
 assert.throws(()=>D.parseWorkbook(b,meta),/Mangler Tab7/);
 b=build();b.Sheets.Tab6[2][3]='30.06.2026';assert.throws(()=>D.parseWorkbook(b,meta),/periode|rapportdato/);
 b=build();b.Sheets.Tab5[3][6]+=1;assert.throws(()=>D.parseWorkbook(b,meta),/markedsandel/);
 b=build();b.Sheets.Tab5[3][3]+=1;b.Sheets.Tab5[3][6]=100*b.Sheets.Tab5[3][3]/s.series['5T'].premium[2];assert.throws(()=>D.parseWorkbook(b,meta),/I ALT/);
});
test('financial calculations respect product scopes, annual comparison and count definitions',()=>{
 const p=s.period,market=D.compare(s,5,'T',p,'*');
 near(market.growth,8.709904653348278);
 const a=D.compare(s,6,'T',p,'Fremtind');
 near(a.average,8106896*1000/951714);near(a.growth,6.597828858257793);
 near((1+a.volumeGrowth/100)*(1+a.averageGrowth/100),1+a.growth/100);
 assert.equal(D.compare(s,7,'P',p,'Fremtind').premium,null);
 assert.equal(D.compare(s,7,'B',p,'Fremtind').average,null);
 assert.equal(D.compare(s,8,'B',p,'Fremtind').average,null);
 assert.equal(D.compare(s,8,'T',p,'Fremtind').average,null);
 assert.ok(D.compare(s,8,'P',p,'Fremtind').average>0);
 assert.equal(D.compare(s,9,'P',p,'Fremtind').premium,null);
 assert.equal(D.compare(s,11,'I',p,'Fremtind').premium,null);
 assert.equal(D.share(s,5,'P',p,'Protector Forsikring'),null);
 assert.ok(D.share(s,5,'T',p,'Landkreditt Forsikring')>0);
 assert.equal(D.volumeUnit(7),'trafikkforsikring');assert.equal(D.volumeUnit(9),'forsikret');
 near(D.marketProducts(s,'B',p).find(r=>r.tab===9).growth,5.157551313613541);
 assert.equal(D.compare(s,5,'T',s.periods[0],'Fremtind').growth,null);
 for(const [tab,,segs] of D.PRODUCTS)for(const seg of segs){
  const w=D.productChanges(s,tab,seg,p,'Fremtind');
  assert.equal(w.start+w.children.reduce((sum,r)=>sum+r.value,0),w.end);
 }
});

test('policy-count analytics exclude insured-person counts without discarding source data',()=>{
 const expected={6:'TPB',7:'T',8:'P',16:'T'};
 assert.deepEqual(D.POLICY_COUNTS,expected);
 for(const [tab,,segs] of D.PRODUCTS)for(const seg of segs){
  const eligible=Boolean((expected[tab]||'').includes(seg));
  assert.equal(D.hasPolicyCount(tab,seg),eligible,tab+seg);
  const r=D.compare(s,tab,seg,s.period,'*');
  if(eligible){assert.ok(r.average>0,tab+seg);assert.ok(Number.isFinite(r.volumeGrowth),tab+seg);assert.ok(Number.isFinite(r.averageGrowth),tab+seg);}
  else{assert.equal(r.average,null,tab+seg);assert.equal(r.averageGrowth,null,tab+seg);assert.equal(r.volumeGrowth,null,tab+seg);}
  if(tab>=9&&tab<=14){assert.equal(r.volume,D.value(s,tab,seg,s.period,'*','volume'));assert.ok(r.volume>0,tab+seg+' raw source counts retained');assert.ok(r.premium>0,tab+seg+' source premiums retained');assert.ok(Number.isFinite(r.growth),tab+seg+' premium growth retained');}
 }
});

test('grouped Others uses strict unrounded total threshold and preserves all source values',()=>{
 const p=s.period,raw=JSON.stringify(s),members=D.otherMembers(s,p),g=D.groupedSnapshot(s,members);
 assert.equal(members.length,23);
 assert.equal(g.companies.length,9);
 assert.ok(members.includes('Landkreditt Forsikring'));
 assert.ok(!members.includes('Protector Forsikring'));
 assert.ok(!members.includes('KLP Skadeforsikring'));
 near(D.share(g,5,'T',p,D.OTHER),8.494129744008408);
 D.validateSnapshot(g);
 for(const [tab,,segs] of D.PRODUCTS)for(const seg of segs)for(const q of s.periods){
  const k=tab+seg;
  for(const metric of ['premium','volume'])if(s.series[k][metric]){
   assert.equal(D.value(g,tab,seg,q,'*',metric),D.value(s,tab,seg,q,'*',metric));
   assert.equal(D.value(g,tab,seg,q,D.OTHER,metric),members.reduce((sum,c)=>sum+D.value(s,tab,seg,q,c,metric),0));
  }
  assert.equal(D.share(g,tab,seg,q,D.OTHER),D.groupShare(s,tab,seg,q,members));
 }
 const a=D.compare(g,6,'T',p,D.OTHER);
 near(a.average,a.premium*1000/a.volume);
 near(a.growth,100*(a.premium/a.priorPremium-1));
 near(a.shareChange,100*a.premium/a.market-100*a.priorPremium/a.priorMarket);
 // Protector was below 2% in Q3 2025, but above it in Q3 2026.
 // It remains separate in both years of the Q3 2026 comparison.
 assert.ok(D.otherMembers(s,D.prior(p)).includes('Protector Forsikring'));
 assert.equal(D.value(g,5,'T',D.prior(p),'Protector Forsikring'),D.value(s,5,'T',D.prior(p),'Protector Forsikring'));
 assert.equal(JSON.stringify(s),raw,'Source snapshot not mutated');
 const w=D.productChanges(g,5,'T',p,D.OTHER);
 assert.equal(w.start+w.children.reduce((sum,r)=>sum+r.value,0),w.end);
 assert.equal(D.groupShare(s,5,'T',p,[...members,'Absent actor']),null);
 const threshold={periods:['Q3 2024','Q3 2025','Q3 2026'],companies:['Exactly','Below','Above','Remainder'],series:{'5T':{premium:[100000,100000,100000,2000,2000,2000,1999,1999,1999,2001,2001,2001,94000,94000,94000]}}};
 assert.deepEqual(D.otherMembers(threshold,'Q3 2026'),['Below']);
});
