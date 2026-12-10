const test=require('node:test'),assert=require('node:assert/strict');
const D=require('../scripts/market_analysis_data.js');
const {workbookFromSnapshot}=require('./fixtures/market_workbook.cjs');
// Fixed audited original is independent of the moving production history.
const production=require('../data/market_shares.json');
const data=require('./fixtures/market_q3_2026_baseline.json');
const s=data.analysis.snapshots[0];
test('current production market archive validates independently of test fixture',()=>{
 D.validate(production.analysis);
 assert.ok(D.available(production.analysis).length>0);
});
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

test('historical imports preserve the latest publication, including exact source metadata and all previous imports',()=>{
 const strip=({analysis,...rest})=>rest;
 const initial=structuredClone(data),period=s.period;
 const oldPeriods=['Q2 2026','Q4 2025','Q1 2024'];
 let current=initial;
 for(const p of oldPeriods){
  const old=D.parseWorkbook(workbookFromSnapshot(s,p),{filename:p+'.xlsx',sha256:'b'.repeat(64)});
  const incoming={...strip(data),period:p,prior_period:D.prior(p),shares:{Fremtind:'1,0 %'},source_filename:old.source_filename,source_sha256:old.source_sha256};
  current=D.mergePublication(current,incoming,old);
  assert.deepEqual(strip(current),strip(initial),'Historical file may only change analysis');
  assert.equal(D.snapshot(current.analysis,p).source_filename,old.source_filename);
  assert.equal(current.period,initial.period);
 }
 assert.deepEqual(current.analysis.snapshots.map(x=>x.period),[...new Set([...initial.analysis.snapshots.map(x=>x.period),...oldPeriods])].sort((a,b)=>D.order(a)-D.order(b)));
 assert.deepEqual(data,initial,'No source mutation');
 const historical={...strip(data),period:'Q1 2024',prior_period:'Q1 2023',status:'published_manual_snapshot'};
 assert.throws(()=>D.mergePublication(current,historical),/Historisk periode/);
 assert.throws(()=>D.mergePublication(current,{...historical,status:'tab5_import'}),/Historisk periode/);
 assert.throws(()=>D.mergePublication(current,historical,s),/ulik rapportperiode/);
 const next=D.parseWorkbook(workbookFromSnapshot(s,'Q4 2026'),{filename:'new.xlsx',sha256:'c'.repeat(64)});
 const newer={...strip(data),period:next.period,prior_period:D.prior(next.period),source_filename:next.source_filename,source_sha256:next.source_sha256};
 const updated=D.mergePublication(current,newer,next);
 assert.deepEqual(strip(updated),newer);
 assert.equal(updated.analysis.snapshots.length,current.analysis.snapshots.length+1);
 const replaced={...next,source_filename:'corrected.xlsx',source_sha256:'d'.repeat(64)};
 const corrected=D.mergePublication(updated,{...newer,source_filename:replaced.source_filename,source_sha256:replaced.source_sha256},replaced);
 assert.equal(corrected.analysis.snapshots.length,updated.analysis.snapshots.length);
 assert.equal(D.snapshot(corrected.analysis,next.period).source_filename,'corrected.xlsx');
 assert.deepEqual(D.mergePublication(null,strip(data),s).analysis.snapshots,[s]);
});
test('history range includes all imported dates when selected, sorted and deduplicated without future leakage',()=>{
 let archive=data.analysis;
 for(const p of ['Q2 2026','Q1 2026','Q4 2025','Q1 2024','Q4 2023','Q2 2023']){
  const x=D.parseWorkbook(workbookFromSnapshot(s,p),{filename:p+'.xlsx',sha256:'e'.repeat(64)});
  archive=D.append(archive,x);
 }
 const dates=D.available(archive).filter(p=>D.order(p)<=D.order(s.period));
 assert.ok(dates.length>12);
 assert.deepEqual(D.historyPeriods(archive,s.period,'all'),dates);
 assert.deepEqual(D.historyPeriods(archive,s.period,'recent'),dates.slice(-12));
 assert.deepEqual(D.historyPeriods(archive,'Q1 2024','all'),dates.filter(p=>D.order(p)<=D.order('Q1 2024')));
 assert.equal(D.snapshot(archive,'Q1 2024').period,'Q1 2026','Newest reporting quarter wins even over an exact report');
 assert.equal(new Set(dates).size,dates.length);
});

test('newest reporting period wins overlaps regardless of import order; no mixing of older rows',()=>{
 const older=D.parseWorkbook(workbookFromSnapshot(s,'Q3 2025'),{filename:'older.xlsx',sha256:'d'.repeat(64)});
 const newest=s;
 for(const sequence of [[older,newest],[newest,older]]){
  const a=sequence.reduce((archive,x)=>D.append(archive,x),null);
  for(const q of ['Q3 2025','Q3 2024']){
   assert.equal(D.snapshot(a,q),newest);
   assert.notEqual(D.value(older,5,'T',q,'*'),D.value(newest,5,'T',q,'*'),'synthetic overlapping values actually differ');
   assert.equal(D.value(D.snapshot(a,q),5,'T',q,'*'),D.value(newest,5,'T',q,'*'));
  }
  assert.equal(D.snapshot(a,'Q3 2023'),older);
  assert.equal(D.available(a).length,4);
  const noFallback=D.compare(D.snapshot(a,'Q3 2025'),5,'T','Q3 2025','*',D.snapshot(a,'Q3 2024'),'Q3 2024');
  near(noFallback.growth,D.growth(D.value(newest,5,'T','Q3 2025','*'),D.value(newest,5,'T','Q3 2024','*')));
  const oldest=D.compare(D.snapshot(a,'Q3 2024'),5,'T','Q3 2024','*',D.snapshot(a,'Q3 2023'),'Q3 2023');
  near(oldest.growth,D.growth(D.value(newest,5,'T','Q3 2024','*'),D.value(older,5,'T','Q3 2023','*')));
 }
});
test('quarter-on-quarter resolves both source files and missing exact quarters safely',()=>{
 const previous=D.parseWorkbook(workbookFromSnapshot(s,'Q2 2026'),{filename:'q2.xlsx',sha256:'e'.repeat(64)});
 const archive=D.append(D.append(null,s),previous),p='Q3 2026',q=D.comparisonPeriod(p,'qoq');
 assert.equal(q,'Q2 2026');assert.equal(D.comparisonPeriod('Q1 2027','qoq'),'Q4 2026');assert.equal(D.comparisonPeriod('Q3 2026','yoy'),'Q3 2025');
 for(const [tab,,segs] of D.PRODUCTS)for(const seg of segs){
  const a=D.snapshot(archive,p),b=D.snapshot(archive,q);
  for(const c of ['*','Fremtind']){
   const r=D.compare(a,tab,seg,p,c,b,q),expected=D.growth(D.value(a,tab,seg,p,c),D.value(b,tab,seg,q,c));
   assert.equal(r.growth,expected);
   assert.equal(r.shareChange,D.diff(D.share(a,tab,seg,p,c,false),D.share(b,tab,seg,q,c,false)));
   const w=D.productChanges(a,tab,seg,p,c,b,q);
   assert.equal(w.start+w.children.reduce((sum,x)=>sum+x.value,0),w.end);
   if(D.hasPolicyCount(tab,seg)&&r.growth!==null&&r.volumeGrowth!==null&&r.averageGrowth!==null)near((1+r.volumeGrowth/100)*(1+r.averageGrowth/100),1+r.growth/100);
  }
 }
 const group=D.otherMembers(s,p),a=D.groupedSnapshot(s,group),b=D.groupedSnapshot(previous,group);
 assert.equal(D.compare(a,5,'T',p,D.OTHER,b,q).growth,D.growth(D.groupValue(s,5,'T',p,group),D.groupValue(previous,5,'T',q,group)));
 const missing=D.compare(s,6,'T',p,'Fremtind',null,q);
 for(const k of ['growth','shareChange','marketGrowth','volumeGrowth','averageGrowth','change','priorPremium'])assert.equal(missing[k],null,k);
 assert.equal(D.productChanges(s,5,'T',p,'*',null,q),null);
 assert.ok(D.marketProducts(s,'T',p,null,q).every(r=>r.growth===null));
 const person=D.marketProducts(s,'P',p,previous,q).find(r=>r.tab===9);
 assert.equal(person.growth,D.growth(D.value(s,9,'I',p,'*'),D.value(previous,9,'I',q,'*')));
 assert.ok(D.available(archive).includes('Q2 2025'));
});

// Original Q2 2026 contains these three source deviations. Reproduce them
// independently of the production archive and retain strict numeric checks.
test('original Q2 layout: explicit missing shares and known Fremtind spelling',()=>{
 const book=workbookFromSnapshot(s,'Q2 2026');
 const rows=book.Sheets.Tab10;
 const targets=rows.filter(r=>r[0]==='Fremtind');
 assert.equal(targets.length,2);
 for(const row of targets){assert.ok(row[16]>0);row[19]='-   ';}
 const names=book.Sheets.Tab11.filter(r=>r[0]==='Fremtind');
 assert.equal(names.length,2);names[0][0]='Fremtind Skadeforsikring';
 const imported=D.parseWorkbook(book,meta);
 assert.deepEqual(imported.series,s.series);
 assert.deepEqual(imported.companies,s.companies);
 assert.equal(imported.source_notes.length,3);
 assert.ok(imported.source_notes.some(n=>n.includes('Tab11')&&n.includes('Fremtind Skadeforsikring')));
 assert.equal(imported.source_notes.filter(n=>n.includes('Tab10 K')&&n.includes('Q2 2025')).length,2);
 assert.ok(D.share(imported,10,'K','Q2 2025','Fremtind')>0);
 targets[0][19]=0;assert.throws(()=>D.parseWorkbook(book,meta),/markedsandel avviker fra bestand/);
 targets[0][19]='';assert.equal(D.parseWorkbook(book,meta).source_notes.length,3);
 targets[0][19]=undefined;assert.throws(()=>D.parseWorkbook(book,meta),/markedsandel avviker fra bestand/);
 targets[0][19]='-   ';targets[0][16]+=1;assert.throws(()=>D.parseWorkbook(book,meta),/I ALT/);
 targets[0][16]-=1;names[0][0]='Ukjent selskap';assert.throws(()=>D.parseWorkbook(book,meta),/aktørlisten avviker/);
});

test('original older layout supports shifted headers, fractional premiums, documented omissions, rounding and scoped names',()=>{
 const src=structuredClone(s);
 const actor=src.companies.indexOf('Fremtind')+1;
 src.series['5T'].premium[2]+=0.25;src.series['5T'].premium[actor*3+2]+=0.25;
 const book=workbookFromSnapshot(src,'Q1 2025');
 // Both three-column metric headings were centered in the original old files.
 for(const name of book.SheetNames.filter(n=>/^Tab(?:[5-9]|1[0-6])$/.test(n))){
  const rows=book.Sheets[name];
  for(let i=2;i<rows.length;i++)if(rows[i][0]==='Selskap'){
   const m=rows[i-1];for(let j=m.length-1;j>=1;j--)if(m[j]){m[j+1]=m[j];m[j]='';}
  }
 }
 const accident=book.Sheets.Tab10.filter(r=>r[0]==='Fremtind');
 accident[0][20]=Math.round(accident[0][20]*10)/10;
 accident[1][19]='';
 // A differently scoped Tab5 row must not be renamed to an unscoped actor.
 for(const name of book.SheetNames.filter(n=>/^Tab(?:[5-9]|1[0-6])$/.test(n)))
  for(const row of book.Sheets[name])if(row[0]==='Storebrand'&&name==='Tab5')row[0]='Storebrand (inkl. ERGO International AG)';
 const parsed=D.parseWorkbook(book,meta);
 assert.deepEqual(parsed.series,src.series);
 assert.ok(parsed.companies.includes('Storebrand (inkl. ERGO International AG)'));
 assert.ok(!parsed.companies.includes('Storebrand'));
 assert.ok(parsed.source_notes.some(n=>n.includes('markedsandel mangler')));
 assert.ok(parsed.source_notes.some(n=>n.includes('avrundet')));
 assert.ok(parsed.source_notes.some(n=>n.includes('ERGO International AG')));
 assert.equal(D.value(parsed,5,'T','Q1 2025','*'),src.series['5T'].premium[2]);
 accident[0][20]=99.9;assert.throws(()=>D.parseWorkbook(book,meta),/markedsandel avviker/);
});

test('conflicting supplementary Tab3 references are omitted without changing verified Tab9 stock',()=>{
 const book=workbookFromSnapshot(s,'Q2 2025');
 const row=book.Sheets.Tab3.find(r=>String(r[0]).toUpperCase()==='PERSON I ALT');
 assert.ok(row);
 row[5]+=23748.584;
 const imported=D.parseWorkbook(book,meta);
 assert.deepEqual(imported.series,s.series);
 assert.equal(imported.marketPerson.P[1],null);
 assert.equal(imported.marketPerson.B[1],null);
 assert.equal(imported.marketPerson.P[2],s.marketPerson.P[2]);
 assert.ok(imported.source_notes.some(n=>n.includes('Tab3 Q2 2024')&&n.includes('Tab9')));
 assert.throws(()=>D.validateSnapshot({...imported,marketPerson:{P:[null,1,1],B:[null,1,1]}}),/Tab3/);
});

test('market-share product waterfall uses parent market denominator and reconciles percentage points',()=>{
 const q=D.prior(s.period);
 for(const [tab,,segments] of D.PRODUCTS)for(const seg of segments){
  const a=D.productShareChanges(s,tab,seg,s.period,'Fremtind',s,q);
  if(!a)continue;
  near(a.start,D.share(s,tab,seg,q,'Fremtind',false));
  near(a.end,D.share(s,tab,seg,s.period,'Fremtind',false));
  near(a.start+a.children.reduce((sum,r)=>sum+r.value,0),a.end);
  near(a.end-a.start,D.compare(s,tab,seg,s.period,'Fremtind').shareChange);
 }
 const a=D.productShareChanges(s,5,'T',s.period,'Fremtind',s,q);
 const motor=a.children.find(x=>x.name===D.product(6)[1]);
 near(motor.value,100*D.value(s,6,'T',s.period,'Fremtind')/D.value(s,5,'T',s.period,'*')-100*D.value(s,6,'T',q,'Fremtind')/D.value(s,5,'T',q,'*'));
 assert.equal(D.productShareChanges(s,5,'T',s.period,'*',s,q),null);
 assert.equal(D.productShareChanges(s,5,'T',s.period,'Fremtind',null,q),null);
});
test('visible history begins Q1 2018, with older source comparisons retained',()=>{
 const old=D.parseWorkbook(workbookFromSnapshot(s,'Q1 2018'),{filename:'old.xlsx',sha256:'a'.repeat(64)});
 const archive=D.append(null,old);
 assert.deepEqual(D.available(archive),['Q1 2018']);
 assert.equal(D.snapshot(archive,'Q1 2017'),old);
});
test('extra explicit zero actors are permitted only outside Tab5; nonzero is rejected',()=>{
 const book=workbookFromSnapshot(s);
 const rows=book.Sheets.Tab11;
 const total=rows.findIndex(r=>r[0]==='I ALT');
 rows.splice(total,0,['Extra zero actor',0,0,0,'-','-','-']);
 const parsed=D.parseWorkbook(book,meta);
 assert.deepEqual(parsed.series,s.series);
 assert.ok(parsed.source_notes.some(n=>n.includes('Extra zero actor')));
 rows[total][1]=1;
 assert.throws(()=>D.parseWorkbook(book,meta),/aktørlisten avviker/);
});
test('known historical source exclusions are hash-bound; no invalid column becomes selectable',()=>{
 const x=D.parseWorkbook(workbookFromSnapshot(s,'Q3 2019'),meta);
 const j=x.companies.indexOf('Fremtind')+1;
 x.source_sha256='b2fc3de8ca60ad256ac63794b89e16ad5c2486f1529b32a1dad8f9d9bdc3423f';
 x.excluded_periods=['Q3 2017','Q3 2018'];
 const a=x.series['7T'].premium;
 for(const [i,total,sum] of [[0,17629977,17663893],[1,18110624,18110639]]){
  a[i]=total;for(let k=3+i;k<a.length;k+=3)a[k]=0;a[j*3+i]=sum;
 }
 D.validateSnapshot(x);
 assert.equal(D.value(x,7,'T','Q3 2018','*'),null);
 assert.equal(D.snapshot(D.append(null,x),'Q3 2018'),null);
 const fallback=D.parseWorkbook(workbookFromSnapshot(s,'Q3 2018'),meta);
 assert.equal(D.snapshot(D.append(D.append(null,x),fallback),'Q3 2018'),fallback);
 assert.throws(()=>D.validateSnapshot({...x,source_sha256:'f'.repeat(64)}),/sperring|I ALT/);
 a[j*3+1]+=1;assert.throws(()=>D.validateSnapshot(x),/kildeavvik har endret seg/);
});
test('merger scope is a separate view, sums actual rows, never incorporates DNB Liv after 2018',()=>{
 const scoped=(period,rows)=>{
  const companies=Object.keys(rows),total=Object.values(rows).reduce((a,b)=>a+b,0);
  const arr=['*',...companies].flatMap(c=>Array(3).fill(c==='*'?total:rows[c]));
  return {period,periods:[D.prior(D.prior(period)),D.prior(period),period],companies,series:{'5T':{premium:arr},'6T':{premium:arr.slice(),volume:arr.slice()}}};
 };
 const raw=scoped('Q1 2018',{'SpareBank 1 Forsikring':60,'DNB Forsikring':30,'Eika Forsikring':20,Tryg:80,Codan:15,'Other insurer':10});
 const retro=scoped('Q1 2020',{'Fremtind Skadeforsikring':60,'DNB Livsforsikring':30,'Eika Forsikring':20,Tryg:80,Codan:15,'Fremtind Livsforsikring':0,'Other insurer':10});
 const analysis={snapshots:[raw,retro]};
 const before=JSON.stringify(retro),a=D.mergerSnapshot(analysis,retro,'Q1 2018');
 assert.equal(D.value(a,5,'T','Q1 2018','Fremtind'),110);
 assert.equal(D.value(a,5,'T','Q1 2018','Tryg'),95);
 assert.equal(D.value(a,5,'T','Q1 2018','*'),D.value(retro,5,'T','Q1 2018','*'));
 assert.equal(a.companies.includes('DNB Livsforsikring'),false,'only the proven pre-2019 historical DNB row is mapped');
 assert.equal(JSON.stringify(retro),before);
 const b=D.mergerSnapshot(analysis,scoped('Q2 2022',{'Fremtind Skadeforsikring':100,'Fremtind Livsforsikring':7,'DNB Livsforsikring':11,'Eika Forsikring':30,Tryg:110,Codan:0}),'Q2 2022');
 assert.equal(D.value(b,5,'T','Q2 2022','Fremtind'),137);
 assert.equal(D.value(b,6,'T','Q2 2022','Fremtind','volume'),137);
 assert.equal(D.value(b,5,'T','Q2 2022','DNB Livsforsikring'),11);
 assert.equal(D.value(b,5,'T','Q2 2022','Tryg'),110);
 const modern=scoped('Q3 2026',{Fremtind:200,'DNB Livsforsikring':16,'Eika Forsikring':0,Tryg:130});
 const z=D.mergerSnapshot(analysis,modern,modern.period);
 assert.equal(D.value(z,5,'T',modern.period,'Fremtind'),200);
 assert.equal(D.value(z,5,'T',modern.period,'DNB Livsforsikring'),16);
 const bad=scoped('Q3 2026',{Fremtind:200,'Eika Forsikring':1,Tryg:130,Codan:1});
 const blocked=D.mergerSnapshot(analysis,bad,bad.period);
 assert.equal(D.value(blocked,5,'T',bad.period,'Fremtind'),null);
 assert.equal(D.value(blocked,5,'T',bad.period,'Tryg'),null);
 retro.series['6T'].volume[(retro.companies.indexOf('DNB Livsforsikring')+1)*3]+=1;
 const unproven=D.mergerSnapshot(analysis,retro,'Q1 2018');
 assert.equal(D.value(unproven,5,'T','Q1 2018','Fremtind'),null);
 assert.equal(D.value(unproven,5,'T','Q1 2018','DNB Livsforsikring'),30);
});

test('company cards resolve latest FNO for current financial view and exact historical quarter for older views',()=>{
 const q2=D.parseWorkbook(workbookFromSnapshot(s,'Q2 2026'),{filename:'Q2 original.xlsx',sha256:'b'.repeat(64)});
 const corrected=D.parseWorkbook(workbookFromSnapshot(s,'Q2 2027'),{filename:'later original.xlsx',sha256:'c'.repeat(64)});
 const a=D.append(D.append(D.append(null,s),q2),corrected);
 const pub={...data,analysis:a};
 const latest=D.companyMarketView(pub,'Fremtind','Q4 2026','Q4 2026');
 assert.equal(latest.period,'Q3 2026');
 assert.equal(latest.current.total,data.shares.Fremtind);
 assert.deepEqual(latest.previous,data.previous.Fremtind);
 const historical=D.companyMarketView(pub,'Fremtind','Q2 2026','Q4 2026');
 assert.equal(historical.period,'Q2 2026');
 assert.equal(historical.prior_period,'Q2 2025');
 assert.equal(historical.source_filename,corrected.source_filename);
 const fmt=v=>v===null?null:v.toFixed(1).replace('.',',')+' %';
 for(const [key,segment] of [['total','T'],['pm','P'],['bm','B']]){
  assert.equal(historical.current[key],fmt(D.share(corrected,5,segment,'Q2 2026','Fremtind')));
  assert.equal(historical.previous[key],fmt(D.share(corrected,5,segment,'Q2 2025','Fremtind')));
 }
 const absent=D.companyMarketView(pub,'Fremtind','Q1 2026','Q4 2026');
 assert.equal(absent.period,'Q1 2026');assert.equal(absent.available,false);
 assert.deepEqual(absent.current,{total:null,pm:null,bm:null});
 assert.deepEqual(absent.previous,{total:null,pm:null,bm:null});
 assert.equal(D.companyMarketView(pub,'Fremtind','Q4 2026','Q1 2027').available,false,'historical missing newer quarter is not latest FNO');
 assert.equal(D.companyMarketView(pub,'Fremtind','Q3 2026','Q4 2026').current.total,data.shares.Fremtind);
 assert.equal(D.companyMarketView(pub,'Alm. Brand','Q2 2026','Q4 2026'),null,'no Danish portfolio substituted');
});
test('historical market cards use reported actors only, not mergers or incomplete aliases',()=>{
 const p='Q1 2018',raw={period:p,periods:['Q1 2016','Q1 2017',p],
 companies:['SpareBank 1 Forsikring','DNB Forsikring','DNB Livsforsikring','Tryg','Codan'],
 series:{'5T':{premium:[100,100,100,20,20,20,10,10,10,5,5,5,40,40,40,25,25,25]}}};
 const pub={period:'Q3 2026',analysis:{snapshots:[raw]},shares:{Fremtind:'18,2 %',Tryg:'11,8 %'}};
 assert.equal(D.companyMarketView(pub,'Fremtind',p,'Q3 2026').current.total,null,'no pre-merger company manufactured');
 assert.equal(D.companyMarketView(pub,'Tryg',p,'Q3 2026').current.total,'40,0 %','exclude Codan from reported card');
 assert.equal(D.companyMarketView(pub,'Fremtind','Q1 2017','Q3 2026').available,false,'display boundary Q1 2018');
});

test('Storebrand Danica and Frende historical projections preserve the actual source scope',()=>{
 const q='Q2 2022',old={period:q,periods:[D.prior(D.prior(q)),D.prior(q),q],companies:['Storebrand','Danica','Frende Skadeforsikring','ERGO Forsikring'],series:{'5T':{premium:[100,100,100,60,60,60,5,5,5,20,20,20,15,15,15]},'6T':{premium:[100,100,100,60,60,60,5,5,5,20,20,20,15,15,15],volume:[100,100,100,60,60,60,5,5,5,20,20,20,15,15,15]}}};
 const a=D.mergerSnapshot({snapshots:[old]},old,q);
 assert.equal(D.value(a,5,'T',q,'Storebrand'),65);
 assert.equal(D.value(a,5,'T',q,'ERGO Forsikring'),15);
 assert.equal(D.value(a,6,'T',q,'Frende Forsikring','volume'),20);
 assert.equal(D.value(a,5,'T',q,'*'),100);
 const both=structuredClone(old);both.companies[0]='Storebrand (inkl. Danica)';
 assert.equal(D.value(D.mergerSnapshot({snapshots:[both]},both,q),5,'T',q,'Storebrand'),null);
 const combined={...old,period:'Q2 2023',periods:['Q2 2021','Q2 2022','Q2 2023'],companies:['Storebrand (inkl. Danica)','Frende Forsikring','ERGO Forsikring'],series:{'5T':{premium:[100,100,100,65,65,65,20,20,20,15,15,15]},'6T':{premium:[100,100,100,65,65,65,20,20,20,15,15,15],volume:[100,100,100,65,65,65,20,20,20,15,15,15]}}};
 const renamed={...combined,period:'Q2 2024',periods:['Q2 2022','Q2 2023','Q2 2024'],companies:['Storebrand (inkl. ERGO International AG)','Frende Forsikring','ERGO Forsikring']};
 const archive={snapshots:[old,combined,renamed]};
 assert.equal(D.value(D.mergerSnapshot(archive,renamed,q),5,'T',q,'Storebrand'),65);
 assert.equal(D.value(D.mergerSnapshot({snapshots:[renamed]},renamed,q),5,'T',q,'Storebrand'),null);
});
test('price/volume drivers reconcile multiplicatively with actual growth and never use insured-person counts',()=>{
 for(const [tab,,segments] of D.PRODUCTS)for(const seg of segments){
  const p=s.period,q=D.prior(p);
  const result=D.growthDrivers(s,tab,seg,p,'*',s,q);
  if(!D.hasPolicyCount(tab,seg)){assert.equal(result,null);continue;}
  assert.ok(result);
  near(result.volume+result.averageContribution,result.total);
  near(result.averageContribution,result.average*(1+result.volume/100));
  assert.equal(result.total,D.compare(s,tab,seg,p,'*',s,q).growth);
  assert.equal(D.growthDrivers(s,tab,seg,p,'*',null,q),null);
 }
});
test('published complete archive retains continuous adjusted leading-company series and all raw market totals',()=>{
 const dates=D.available(production.analysis);
 if(dates[0]!==D.FIRST_PERIOD)return;
 for(const p of dates){
  const raw=D.snapshot(production.analysis,p),adjusted=D.mergerSnapshot(production.analysis,raw,p);
  assert.ok(adjusted.mergerPlans.every(x=>x.valid),p+' '+adjusted.mergerNotes.join(' '));
  for(const c of ['Fremtind','Tryg','Storebrand','Frende Forsikring','Gjensidige','If Skadeforsikring'])assert.ok(D.share(adjusted,5,'T',p,c)>0,p+' '+c+' missing continuity');
  for(const [key,series] of Object.entries(raw.series))for(const metric of ['premium','volume'])if(series[metric]){
   const tab=Number(key.slice(0,-1)),seg=key.slice(-1);
   const total=D.value(adjusted,tab,seg,p,'*',metric);
   const vals=adjusted.companies.map(c=>D.value(adjusted,tab,seg,p,c,metric));
   assert.ok(vals.every(Number.isFinite),p+' '+key+' missing adjusted actor');
   assert.ok(Math.abs(vals.reduce((x,y)=>x+y,0)-total)<0.00001,p+' '+key+' total mismatch');
   assert.equal(total,D.value(raw,tab,seg,p,'*',metric));
  }
 }
});

test('analytical PM/BM product scope includes original individual and collective person premiums',()=>{
 const raw=JSON.stringify(production.analysis);
 const dates=D.available(production.analysis);
 for(const [seg,personSegment] of [['P','I'],['B','K']]){
  for(const t of [9,10,12,13,14])assert.equal(D.analysisSegment(t,seg),personSegment);
  for(const t of [5,6,8,15])assert.equal(D.analysisSegment(t,seg),seg);
  for(const t of [7,11,16])assert.equal(D.analysisSegment(t,seg),null);
  assert.equal(D.hasPolicyCount(9,personSegment),false);
  for(const p of dates){
   const a=D.snapshot(production.analysis,p);
   const market=D.value(a,5,seg,p,'*');
   const parts=[6,8,9,15].map(t=>D.value(a,t,D.analysisSegment(t,seg),p,'*'));
   assert.ok(parts.every(Number.isFinite),p+' '+seg+' complete product coverage');
   near(parts.reduce((sum,v)=>sum+v,0),market);
   const person=D.marketProducts(a,seg,p).find(r=>r.tab===9);
   assert.equal(person.premium,D.value(a,9,personSegment,p,'*'));
   assert.equal(D.value(a,9,seg,p,'*'),null,'original source segments remain unmodified');
   for(const mode of ['yoy','qoq']){
    const q=D.comparisonPeriod(p,mode),b=D.snapshot(production.analysis,q);
    if(!b)continue;
    for(const c of ['*','Fremtind']){
     const parent=D.compare(a,5,seg,p,c,b,q),child=D.compare(a,9,personSegment,p,c,b,q);
     if(!D.num(parent.change)||!D.num(child.change))continue;
     const bridge=D.productChanges(a,5,seg,p,c,b,q);
     near(bridge.children.find(r=>r.name===D.product(9)[1]).value,child.change);
     near(bridge.start+bridge.children.reduce((sum,r)=>sum+r.value,0),bridge.end);
     if(c!=='*'&&D.num(parent.shareChange)){
      const share=D.productShareChanges(a,5,seg,p,c,b,q);
      near(share.children.find(r=>r.name===D.product(9)[1]).value,100*child.premium/parent.market-100*child.priorPremium/parent.priorMarket);
      near(share.start+share.children.reduce((sum,r)=>sum+r.value,0),share.end);
     }
    }
   }
  }
 }
 assert.equal(JSON.stringify(production.analysis),raw,'analytical mapping never changes the source archive');
});
