/* Finans Norge market statistics: source-normalized model, no financial-feed mixing. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.FBMarketData=api;
})(typeof globalThis==='object'?globalThis:this,function(){
 'use strict';
 const PRODUCTS=[
  [5,'Landbasert i alt','TPB',null],[6,'Motorvogn i alt','TPB',5],
  [7,'Person- og varebil < 3,5 t','T',6],[8,'Brann-kombinert','TPB',5],
  [9,'Person i alt','TIK',5],[10,'Ulykke','TIK',9],[11,'Yrkesskade','T',9],
  [12,'Barn','TIK',9],[13,'Kritisk sykdom','TIK',9],[14,'Behandling','TIK',9],
  [15,'Spesial i alt','TPB',5],[16,'Ansvar','T',15]
 ];
 const SEGMENTS={T:'Total',P:'PM – Privat',B:'BM – Næring',I:'Individuell',K:'Kollektiv'};
 const VOLUME={6:'TPB',7:'T',8:'P',9:'TIK',10:'TIK',11:'T',12:'TIK',13:'TIK',14:'TIK',16:'T'};
 // Source volume series also include insured persons; those are retained for
 // provenance, but must never enter the policy-count / average-premium analysis.
 const POLICY_COUNTS={6:'TPB',7:'T',8:'P',16:'T'};
 const hasPolicyCount=(tab,segment)=>Boolean((POLICY_COUNTS[tab]||'').includes(segment));
 const volumeUnit=tab=>tab===7?'trafikkforsikring':tab>=9&&tab<=14?'forsikret':'forsikring';
 const product=tab=>PRODUCTS.find(p=>p[0]===Number(tab));
 // Analytical PM/BM projection only. The original Tab9–14 I/K keys,
 // source totals, insured-person units and workbook admission are unchanged.
 // Tab7, Tab11 and Tab16 remain total-only; never invent a split.
 function analysisSegment(tab,segment){
  const segments=product(tab)?.[2]||'';
  if(segments.includes(segment)&&segment)return segment;
  const mapped=segment==='P'?'I':segment==='B'?'K':null;
  return mapped&&segments.includes(mapped)?mapped:null;
 }
 const norm=v=>String(v??'').normalize('NFC').trim().replace(/\s+/g,' ').toLowerCase();
 // Keep the Tab5 corporate scope. Only verified spelling/name changes are
 // normalized across workbooks; other aliases are for matching tables within
 // one workbook, not for merging distinct historical corporate scopes.
 const companyName=v=>({'egro forsikring':'ERGO Forsikring','jernbanepersonalets forsikring':'JBF Forsikring Gjensidig'}[norm(v)]||String(v??'').trim());
 const companyKey=v=>({'fremtind skadeforsikring':'fremtind','storebrand (inkl. ergo international ag)':'storebrand','storebrand (ergo international ag)':'storebrand'}[norm(companyName(v))]||norm(companyName(v)));
 const num=v=>typeof v==='number'&&Number.isFinite(v);
 const order=p=>Number(String(p).slice(3))*4+Number(String(p)[1])-1;
 const validPeriod=p=>/^Q[1-4] 20\d{2}$/.test(p);
 const FIRST_PERIOD='Q1 2018';
 // Exact original SHA-bound defects. Retain raw numbers but exclude the entire affected comparison observation.
 const KNOWN_DEFECTS={
  'b2fc3de8ca60ad256ac63794b89e16ad5c2486f1529b32a1dad8f9d9bdc3423f':[
   {key:'7T',period:'Q3 2017',total:17629977,sum:17663893},
   {key:'7T',period:'Q3 2018',total:18110624,sum:18110639}],
  '3b7fdbf7406fe75335ea07259a5dbeba011b766483d088c3bbfa3ebf4190d5ec':[
   {key:'11T',period:'Q1 2018',total:2207634,sum:2228481}]
 };
 const knownDefects=s=>KNOWN_DEFECTS[s.source_sha256]||[];
 const excludedDates=s=>[...new Set(knownDefects(s).map(x=>x.period))].sort((a,b)=>order(a)-order(b));
 const eligible=(s,p)=>Boolean(s&&s.periods.includes(p)&&!s.excluded_periods?.includes(p));
 const prior=p=>p.replace(/\d{4}/,y=>String(Number(y)-1));
 // Quarter-on-quarter means the immediately preceding calendar quarter, never the last available observation.
 const previousQuarter=p=>{const q=Number(p[1]),y=Number(p.slice(3));return q===1?'Q4 '+(y-1):'Q'+(q-1)+' '+y;};
 const comparisonPeriod=(p,mode='yoy')=>mode==='qoq'?previousQuarter(p):prior(p);
 const group={totalt:'T',privat:'P','næring':'B',individuell:'I',kollektiv:'K'};
 const fmt=(v,d=1)=>num(v)?new Intl.NumberFormat('nb-NO',{minimumFractionDigits:d,maximumFractionDigits:d}).format(Math.abs(v)<1e-10?0:v):'—';
 const growth=(a,b)=>num(a)&&num(b)&&b>0?100*(a/b-1):null;
 const ratio=(a,b)=>num(a)&&num(b)&&b>0?100*a/b:null;
 const diff=(a,b)=>num(a)&&num(b)?a-b:null;
 function periodOf(v){
  let y,m,d;
  if(Number.isInteger(v)&&v>30000&&v<80000){
   const x=new Date(Date.UTC(1899,11,30)+v*86400000);[y,m,d]=[x.getUTCFullYear(),x.getUTCMonth()+1,x.getUTCDate()];
  }else{
   const s=String(v??'').trim(),a=/^(\d{1,2})[./](\d{1,2})[./](20\d{2})$/.exec(s),b=/^(20\d{2})-(\d{2})-(\d{2})$/.exec(s);
   if(a)[d,m,y]=a.slice(1).map(Number);else if(b)[y,m,d]=b.slice(1).map(Number);else return null;
  }
  return [3,6,9,12].includes(m)&&d===new Date(Date.UTC(y,m,0)).getUTCDate()?'Q'+m/3+' '+y:null;
 }
 const validStock=(v,kind)=>num(v)&&v>=0&&v<=Number.MAX_SAFE_INTEGER&&(kind==='premium'||Number.isSafeInteger(v));
 const equalStock=(a,b,kind)=>kind==='premium'?Math.abs(a-b)<=0.000001:a===b;
 function stock(v,where,kind='volume'){
  if(typeof v==='string'&&/^\d+(?:[.,]\d+)?$/.test(v.trim()))v=Number(v.trim().replace(',','.'));
  if(!validStock(v,kind))throw Error(where+': mangler gyldig bestandstall');
  return v;
 }
 function checkArray(a,n,where,kind='volume',snapshot=null,key=''){
  if(!Array.isArray(a)||a.length!==n*3||!a.every(v=>validStock(v,kind)))throw Error(where+': ugyldig dataserie');
  for(let j=0;j<3;j++){
   const sum=a.slice(3+j).filter((_,i)=>i%3===0).reduce((s,x)=>s+x,0);
   const known=kind==='premium'&&snapshot?knownDefects(snapshot).find(x=>x.key===key&&x.period===snapshot.periods[j]):null;
   if(known){
    if(a[j]!==known.total||sum!==known.sum)throw Error(where+': dokumentert historisk kildeavvik har endret seg');
   }else if(!equalStock(a[j],sum,kind))throw Error(where+': selskapsrader avviker fra I ALT');
  }
 }
 function validateSnapshot(s){
  if(!s||!validPeriod(s.period)||!Array.isArray(s.periods)||s.periods.length!==3||
    s.periods[2]!==s.period||s.periods[1]!==prior(s.period)||s.periods[0]!==prior(s.periods[1])||
    !/^[0-9a-f]{64}$/.test(s.source_sha256||'')||!s.source_filename||
    !Array.isArray(s.companies)||!s.companies.length||
    s.companies.some(c=>typeof c!=='string'||!c.trim()||norm(c)==='i alt')||
    new Set(s.companies.map(companyKey)).size!==s.companies.length)throw Error('Ugyldig Finans Norge-snapshot');
  const expectedExcluded=excludedDates(s);
  if(expectedExcluded.some(p=>!s.periods.includes(p)||p===s.period)||JSON.stringify(s.excluded_periods||[])!==JSON.stringify(expectedExcluded))throw Error('Ugyldig sperring av historisk kildeobservasjon');
  const keys=PRODUCTS.flatMap(([tab,,segments])=>[...segments].map(k=>tab+k));
  if(!s.series||Object.keys(s.series).length!==keys.length||keys.some(k=>!s.series[k]))throw Error('Mangler produkt-/segmentserier i Tab5–16');
  for(const [k,v] of Object.entries(s.series)){
   const tab=Number(k.slice(0,-1)),segment=k.slice(-1);
   checkArray(v.premium,s.companies.length+1,k+' bestandspremie','premium',s,k);
   const shouldVolume=(VOLUME[tab]||'').includes(segment);
   if(shouldVolume!==Boolean(v.volume))throw Error(k+': antall må samsvare med kildens enhet');
   if(v.volume)checkArray(v.volume,s.companies.length+1,k+' antall');
  }
  if(s.source_notes!==undefined&&(!Array.isArray(s.source_notes)||s.source_notes.some(n=>typeof n!=='string'||!n.trim())))throw Error('Ugyldige kildemerknader');
  if(s.marketPerson){
   for(const k of ['P','B'])if(!Array.isArray(s.marketPerson[k])||s.marketPerson[k].length!==3||s.marketPerson[k].some(v=>v!==null&&!validStock(v,'premium')))throw Error('Tab3: ugyldig personmarked');
   for(let j=0;j<3;j++){const a=s.marketPerson.P[j],b=s.marketPerson.B[j];if(num(a)&&num(b)&&!equalStock(a+b,s.series['9T'].premium[j],'premium'))throw Error('Tab3: personmarked avviker fra Tab9 total');}
  }
  return s;
 }
 function validate(analysis){
  if(!analysis||analysis.version!==1||!Array.isArray(analysis.snapshots)||!analysis.snapshots.length)throw Error('Mangler markedsanalysedata');
  const seen=new Set();for(const s of analysis.snapshots){validateSnapshot(s);if(seen.has(s.period))throw Error('Duplisert importperiode');seen.add(s.period);}
  return analysis;
 }
 // Read each table by its actual header, metric, dates and I ALT row.
 // Preserve zero premiums, but keep the source's dash as an absent published share.
 function readTable(rows,i,kind,tab,expected){
  const heading=rows[i-2]||[],metrics=rows[i-1]||[],dates=rows[i]||[];
  const groups=[];
  for(let j=1;j<metrics.length;j++){
   const label=norm(metrics[j]);
   const isPremium=label==='bestandspremie i 1000 kr';
   const isVolume=['antall forsikringer','antall trafikkforsikringer','antall forsikrede'].includes(label);
   const isExposure=label.startsWith('forsikringssum');
   if(!(kind==='premium'?isPremium:isVolume||isExposure))continue;
   // Original files through Q1 2026 place both metric headings one column
   // into their three-date block. Newer files place them at its start.
   const shifted=j>1&&periodOf(dates[j-1])&&!norm(metrics[j-1])&&periodOf(dates[j+2])===periodOf(dates[j-1]);
   const start=j-(shifted?1:0),k=start+3;
   if(norm(metrics[k+(shifted?1:0)])!=='markedsandel i prosent')throw Error('Tab'+tab+': ukjent kolonneoppsett');
   const ps=[],shares=[];
   for(let x=start;x<k;x++)if(periodOf(dates[x]))ps.push({p:periodOf(dates[x]),col:x});
   for(let x=k;x<k+3;x++)if(periodOf(dates[x]))shares.push({p:periodOf(dates[x]),col:x});
   if(ps.length!==3||shares.length!==3||new Set(ps.map(a=>a.p)).size!==3||ps.some(a=>!shares.some(b=>b.p===a.p)))throw Error('Tab'+tab+': manglende samsvar mellom tre perioder');
   const labels=heading.slice(start,k+shares.length).map(norm).map(x=>group[x]).filter(Boolean);
   const segment=labels.length?labels[0]:start===1?'T':null;
   if(!segment||labels.some(x=>x!==segment)||groups.some(x=>x.segment===segment))throw Error('Tab'+tab+': tvetydig segment');
   if(isExposure){if(tab!==8||segment!=='B')throw Error('Tab'+tab+': forsikringssum er ikke antall');continue;}
   if(kind==='volume'){
    const expectedLabel=tab===7?'antall trafikkforsikringer':tab>=9&&tab<=14?'antall forsikrede':'antall forsikringer';
    if(label!==expectedLabel)throw Error('Tab'+tab+': antallsenhet er endret');
   }
   groups.push({segment,ps,shares});
  }
  if(groups.map(g=>g.segment).sort().join('')!==[...expected].sort().join(''))throw Error('Tab'+tab+': uventede segmenter i '+kind);
  let end=i+1;while(end<rows.length&&norm(rows[end]?.[0])!=='i alt')end++;
  if(end>=rows.length)throw Error('Tab'+tab+': finner ikke I ALT');
  const records=new Map();
  for(const r of rows.slice(i+1,end)){
   const originalName=String(r?.[0]??'').trim();
   if(!originalName)continue;
   const name=companyName(originalName),key=companyKey(name);
   if(records.has(key))throw Error('Tab'+tab+': duplisert selskap '+name);
   records.set(key,{name,originalName,row:r});
  }
  if(!records.size)throw Error('Tab'+tab+': ingen selskaper');
  return {records,total:rows[end],groups};
 }
 function parseWorkbook(book,meta){
  const sheet=tab=>{const n=book.SheetNames.find(n=>norm(n)==='tab'+tab);return n?book.Sheets[n]:null;};
  const names=[];let periods;const series={},notes=new Set();
  for(const [tab,,segments] of PRODUCTS){
   const rows=sheet(tab);if(!rows)throw Error('Mangler Tab'+tab+' – last opp komplett premiestatistikk.');
   const heads=rows.map((r,i)=>norm(r?.[0])==='selskap'?i:-1).filter(i=>i>=2);
   const premiumHeads=heads.filter(i=>(rows[i-1]||[]).some(v=>norm(v)==='bestandspremie i 1000 kr'));
   if(premiumHeads.length!==1)throw Error('Tab'+tab+': finner ikke entydig premietabell');
   const tables=[['premium',readTable(rows,premiumHeads[0],'premium',tab,segments)]];
   if(VOLUME[tab]){
    const vheads=heads.filter(i=>(rows[i-1]||[]).some(v=>norm(v).startsWith('antall ')));
    if(vheads.length!==1)throw Error('Tab'+tab+': finner ikke entydig antallstabell');
    tables.push(['volume',readTable(rows,vheads[0],'volume',tab,VOLUME[tab])]);
   }
   for(const [kind,t] of tables){
    if(!names.length)names.push(...[...t.records.values()].map(r=>r.name));
    if(names.some(n=>!t.records.has(companyKey(n))))throw Error('Tab'+tab+': aktørlisten avviker fra Tab5');
    // Extra actors not in Tab5 are permitted only if all stock and share cells are explicitly zero.
    const nameKeys=new Set(names.map(companyKey));
    for(const [key,extra] of t.records)if(!nameKeys.has(key)){
     const zero=t.groups.every(g=>g.ps.every(x=>stock(extra.row[x.col],'Tab'+tab+' '+extra.originalName,kind)===0)&&g.shares.every(x=>{const v=extra.row[x.col];return v===0||v==='0'||v===null||v===undefined||String(v).trim()===''||/^[-–—]$/.test(String(v).trim());}));
     if(!zero)throw Error('Tab'+tab+': aktørlisten avviker fra Tab5');
     notes.add('Tab'+tab+' '+kind+': «'+extra.originalName+'» utenfor Tab5 har eksplisitt null bestand i alle perioder; raden påvirker ingen summer.');
    }
    for(const n of names){const row=t.records.get(companyKey(n));if(row.originalName!==n)notes.add('Tab'+tab+': «'+row.originalName+'» er samme aktør som «'+n+'» i denne filen.');}
    for(const g of t.groups){
     const ps=g.ps.map(x=>x.p).sort((a,b)=>order(a)-order(b));
     if(!periods)periods=ps;
     if(ps.join('|')!==periods.join('|'))throw Error('Tab'+tab+': rapportdato avviker fra Tab5');
     const values=[],all=[t.total,...names.map(n=>t.records.get(companyKey(n)).row)];
     for(let i=0;i<all.length;i++)for(const p of periods){
      const col=g.ps.find(x=>x.p===p).col,sc=g.shares.find(x=>x.p===p).col;
      const row=all[i],where='Tab'+tab+' '+g.segment+' '+String(row[0])+' '+p;
      const v=stock(row[col],where,kind),total=stock(t.total[col],where+' I ALT',kind),reported=row[sc];
      const expectedShare=ratio(v,total),parsed=typeof reported==='string'&&/^\d+(?:[.,]\d+)?$/.test(reported.trim())?Number(reported.replace(',','.')):reported;
      if(v===0){if(!(parsed==null||parsed===''||parsed===0||/^[-–—]$/.test(String(parsed).trim())))throw Error(where+': markedsandel avviker fra null bestand');}
      else if(i>0&&(parsed===''||/^[-–—]$/.test(String(parsed).trim()))&&num(expectedShare)){
       // An explicit blank/dash is not a reported zero. The source stock and
       // market total must still reconcile; mark the share as derived.
       notes.add(where+' ('+(kind==='premium'?'bestandspremie':'antall')+'): markedsandel mangler i kilden; beregnet fra rapportert bestand og I ALT.');
      }else if(!num(parsed)||!num(expectedShare)||Math.abs(parsed-expectedShare)>0.000001){
       // Accept only a mathematically correct rounding to one decimal;
       // never accept arbitrary numerical deviations.
       if(i>0&&num(parsed)&&num(expectedShare)&&parsed>=0&&parsed<=100&&Math.abs(parsed-Math.round(expectedShare*10)/10)<=1e-9)
        notes.add(where+' ('+(kind==='premium'?'bestandspremie':'antall')+'): rapportert andel avrundet til én desimal; fullpresis andel beregnet fra bestand.');
       else throw Error(where+': markedsandel avviker fra bestand');
      }
      values.push(v);
     }
     const key=tab+g.segment;series[key]??={};series[key][kind]=values;
    }
   }
  }
  const s={period:periods[2],periods,source_filename:meta.filename,source_sha256:meta.sha256,companies:names,series,...(notes.size?{source_notes:[...notes]}:{})};
  // Tab3 is only an aggregate reference. Individual/collective company
  // rows are never reclassified as PM/BM.
  const tab3=sheet(3);
  if(tab3){
   const row=tab3.find(r=>norm(r?.[0])==='person i alt'),i=tab3.findIndex(r=>norm(r?.[0])==='alle selskap');
   if(row&&i>=2){
    const h=tab3[i-2],m=tab3[i-1],d=tab3[i],marketPerson={P:[null,null,null],B:[null,null,null]};
    for(let j=1;j<m.length;j++)if(norm(m[j])==='bestandspremie i 1000 kr'){
     const g=h.slice(j,j+3).map(norm).map(x=>group[x]).find(Boolean);
     if(!['P','B'].includes(g))continue;
     for(let c=j;c<j+2;c++){const p=periodOf(d[c]),index=periods.indexOf(p);if(index>=0)marketPerson[g][index]=stock(row[c],'Tab3 '+g+' '+p,'premium');}
    }
    // Tab3 is supplementary, not the company-level Tab9 source. Exclude
    // only the conflicting reference period if the two scopes disagree.
    for(let j=0;j<3;j++){const a=marketPerson.P[j],b=marketPerson.B[j];if(num(a)&&num(b)&&!equalStock(a+b,s.series['9T'].premium[j],'premium')){notes.add('Tab3 '+periods[j]+': personmarked PM/BM summerer til '+(a+b)+' mot Tab9 total '+s.series['9T'].premium[j]+'. PM/BM-referansen utelates for perioden; Tab9 beholdes.');marketPerson.P[j]=null;marketPerson.B[j]=null;}}
    if(marketPerson.P.some(num)&&marketPerson.B.some(num))s.marketPerson=marketPerson;
   }
  }
  const excluded=excludedDates(s);
  if(excluded.length){s.excluded_periods=excluded;for(const x of knownDefects(s))notes.add(x.period+' Tab'+x.key+': original I ALT '+x.total+', selskapsrader '+x.sum+' (1000 kr). Hele denne historiske kolonnen er sperret i denne kilden; nyeste andre avstemte original brukes.');}
  if(notes.size)s.source_notes=[...notes];
  return validateSnapshot(s);
 }
 function append(analysis,s){
  validateSnapshot(s);
  const old=analysis?validate(analysis).snapshots:[];
  return {version:1,snapshots:[...old.filter(x=>x.period!==s.period),s].sort((a,b)=>order(a.period)-order(b.period))};
 }
 // An older import adds evidence to the archive only. Keep the newest
 // publication's exact values, period and provenance (including manual status).
 function mergePublication(current,incoming,sourceSnapshot=null){
  if(!incoming||!validPeriod(incoming.period))throw Error('Ugyldig markedsandelsperiode');
  if(current&&!validPeriod(current.period))throw Error('Ugyldig gjeldende markedsandelsperiode');
  if(sourceSnapshot&&sourceSnapshot.period!==incoming.period)throw Error('Produktanalysen og Tab5 har ulik rapportperiode.');
  const older=Boolean(current&&order(incoming.period)<order(current.period));
  if(older&&!sourceSnapshot)throw Error('Historisk periode: last opp komplett Excel-fil med Tab5–16. Gjeldende markedsandeler beholdes.');
  const archive=sourceSnapshot?append(current?.analysis,sourceSnapshot):current?.analysis;
  const result={...(older?current:incoming)};
  if(archive)result.analysis=validate(archive);
  return result;
 }
 function available(analysis){return [...new Set((analysis?.snapshots||[]).flatMap(s=>s.periods.filter(p=>eligible(s,p)&&order(p)>=order(FIRST_PERIOD))))].sort((a,b)=>order(a)-order(b));}
 function historyPeriods(analysis,p,range='recent'){
  const periods=available(analysis).filter(q=>order(q)<=order(p));
  return range==='all'?periods:periods.slice(-12);
 }
 function snapshot(analysis,p){
  const all=(analysis?.snapshots||[]).filter(s=>eligible(s,p)).sort((a,b)=>order(b.period)-order(a.period));
  // A later reporting quarter is authoritative even for its historical columns.
  return all[0]||null;
 }
 function value(s,tab,segment,p,company,metric='premium'){
  if(!eligible(s,p)||(s.view_period&&s.view_period!==p))return null;
  const j=s.periods.indexOf(p),i=company==='*'?0:s.companies.findIndex(c=>c===company)+1;
  if(j<0||(company!=='*'&&i===0))return null;
  const x=s.series[tab+segment]?.[metric]?.[i*3+j];return num(x)?x:null;
 }
 // Group membership is based on the unrounded Tab5 total share in the
 // selected period, never the selected product/segment. The same cohort
 // is used in the comparison year and historical trend.
 const OTHER='__market_other__';
 function otherMembers(s,p){
  const total=value(s,5,'T',p,'*');
  if(!num(total)||total<=0)return [];
  return s.companies.filter(c=>{
   const premium=value(s,5,'T',p,c);
   return num(premium)&&premium*100<total*2;
  });
 }
 function groupValue(s,tab,segment,p,members,metric='premium'){
  if(!members.length)return null;
  const values=members.map(c=>value(s,tab,segment,p,c,metric));
  return values.every(num)?values.reduce((a,b)=>a+b,0):null;
 }
 function groupShare(s,tab,segment,p,members){
  const a=groupValue(s,tab,segment,p,members);
  return a===0?null:ratio(a,value(s,tab,segment,p,'*'));
 }
 function groupedSnapshot(s,members){
  if(!members.length)return s;
  const set=new Set(members),companies=s.companies.filter(c=>!set.has(c));
  companies.push(OTHER);
  const series={};
  for(const [key,row] of Object.entries(s.series)){
   const tab=Number(key.slice(0,-1)),segment=key.slice(-1);
   series[key]={};
   for(const metric of ['premium','volume'])if(row[metric]){
    series[key][metric]=['*',...companies].flatMap(c=>s.periods.map(p=>
     c===OTHER?groupValue(s,tab,segment,p,members,metric):value(s,tab,segment,p,c,metric)));
   }
  }
  // View projection only. Never store/export this derived snapshot.
  return {...s,companies,series,otherMembers:members.slice()};
 }

 // A period-specific analytical projection, never stored in the source archive.
 const matches=(s,labels)=>s.companies.filter(c=>labels.includes(norm(c)));
 function zeroRow(s,p,c){
  return Object.entries(s.series).every(([k,series])=>['premium','volume'].every(metric=>!series[metric]||value(s,Number(k.slice(0,-1)),k.slice(-1),p,c,metric)===0));
 }
 function sameHistoricalRow(s,c,original,d,p){
  if(!original||!eligible(original,p)||!eligible(s,p)||Object.keys(s.series).length!==Object.keys(original.series).length)return false;
  let checked=0;
  for(const [k,series] of Object.entries(s.series))for(const metric of ['premium','volume']){
   if(Boolean(series[metric])!==Boolean(original.series[k]?.[metric]))return false;
   if(!series[metric])continue;
   const a=value(s,Number(k.slice(0,-1)),k.slice(-1),p,c,metric),b=value(original,Number(k.slice(0,-1)),k.slice(-1),p,d,metric);
   if(!num(a)||!num(b)||a!==b)return false;checked++;
  }
  return checked>0;
 }
 function mergerSnapshot(analysis,s,p){
  if(!eligible(s,p))return null;
  const rows=(labels)=>matches(s,labels),plans=[],notes=[],map={};
  const add=(name,members,problems,extra=[])=>{
   const unique=[...new Set(members)];if(!unique.length)return;
   const valid=!problems.length;
   plans.push({name,members:unique,valid});
   unique.forEach(c=>{map[c]=name;});
   notes.push(name+': '+(valid?unique.join(' + '):'Ikke sammenlignbart – '+problems.join('; '))+'.'+(extra.length?' '+extra.join(' '):''));
  };
  const tryg=rows(['tryg']),codan=rows(['codan']),trygProblems=[];
  if(tryg.length!==1)trygProblems.push('entydig Tryg-rad mangler');
  if(codan.length>1)trygProblems.push('flere Codan-rader');
  if(order(p)<order('Q2 2022')){
   if(codan.length!==1||!(value(s,5,'T',p,codan[0])>0))trygProblems.push('separat positiv Codan-bestand før fusjonen er ikke dokumentert');
  }else if(codan.some(c=>!zeroRow(s,p,c)))trygProblems.push('Codan har restbestand etter fusjonsdato; omfang må kontrolleres');
  add('Tryg',[...tryg,...codan],trygProblems);
  const main=rows(['fremtind','fremtind forsikring','fremtind skadeforsikring','sparebank 1 forsikring','sparebank 1 skadeforsikring']);
  const life=rows(['fremtind livsforsikring','sparebank 1 livsforsikring']),eika=rows(['eika forsikring']);
  const problems=[],extra=[],members=[...main,...life,...eika];
  if(main.length!==1)problems.push('entydig hovedrad mangler');
  if(life.length>1)problems.push('flere livs-/personrisikorader');
  if(order(p)<order('Q1 2019')){
   if(life.some(c=>!zeroRow(s,p,c)))problems.push('personrisikoens historiske avgrensning er uklar');
   const dnb=rows(['dnb forsikring']),dnbLife=rows(['dnb livsforsikring']);
   if(dnb.length===1&&!dnbLife.length)members.push(dnb[0]);
   else if(!dnb.length&&dnbLife.length===1){
    // The 2020 files relabel historical 2018 DNB Forsikring as DNB Liv.
    // Admit that historical column ONLY after exact identity to the original.
    const original=analysis?.snapshots.find(x=>x.period===p&&eligible(x,p));
    const actual=original?matches(original,['dnb forsikring']):[];
    if(actual.length===1&&sameHistoricalRow(s,dnbLife[0],original,actual[0],p)){
     members.push(dnbLife[0]);extra.push('2018-kolonnen «'+dnbLife[0]+'» er identisk med opprinnelig DNB Forsikring i samtlige premie- og antallsserier. Kun denne historiske skadeporteføljen inngår.');
    }else problems.push('historisk DNB Forsikring kan ikke identifiseres entydig');
   }else problems.push('historisk DNB Forsikring mangler eller har tvetydig omfang');
  }else{
   if(main.length===1){
    const combined=norm(main[0])==='fremtind';
    if(combined&&life.some(c=>!zeroRow(s,p,c)))problems.push('samlet Fremtind og positiv separat Fremtind Liv kan overlappe');
    if(!combined&&life.length!==1)problems.push('historisk separat personrisikoportefølje mangler');
   }
   extra.push('DNB Livsforsikring og eventuell DNB-restbestand holdes separat.');
  }
  if(eika.length>1)problems.push('flere Eika-rader');
  if(order(p)<order('Q4 2024')){
   if(eika.length!==1||!(value(s,5,'T',p,eika[0])>0))problems.push('separat positiv Eika-bestand før fusjonen er ikke dokumentert');
  }else if(eika.some(c=>!zeroRow(s,p,c)))problems.push('Eika har restbestand etter fusjonsdato; omfang må kontrolleres');
  add('Fremtind',members,problems,extra);
  // Storebrand acquired Danica in July 2022 and merged it in January 2023.
  // Use the newest admissible original and its actual row scope. Danica is
  // sometimes separate even in later retrospective columns (Q4 2022).
  const store=rows(['storebrand','storebrand (inkl. danica)','storebrand (inkl. ergo international ag)','storebrand (ergo international ag)']);
  const danica=rows(['danica']),storeProblems=[],storeNotes=[];
  if(store.length){
   if(store.length!==1||danica.length>1)storeProblems.push('tvetydig Storebrand/Danica-avgrensning');
   else{
    const namedCombined=norm(store[0])==='storebrand (inkl. danica)';
    if(namedCombined&&danica.some(c=>!zeroRow(s,p,c)))storeProblems.push('samlet Storebrand og positiv separat Danica kan overlappe');
    if(!danica.length&&!namedCombined&&order(p)<order('Q1 2023')){
     // A retrospectively renamed combined row is accepted only when the
     // explicitly combined source agrees in every reported stock series.
     const proof=analysis?.snapshots.some(old=>{
      const names=matches(old,['storebrand (inkl. danica)']);
      if(names.length===1&&sameHistoricalRow(s,store[0],old,names[0],p))return true;
      // Some newer originals revised the product allocation of the
      // explicitly combined row. Exact sum of the original separate
      // Storebrand/Danica rows is equally strong identity evidence.
      const parts=[...matches(old,['storebrand']),...matches(old,['danica'])];
      if(parts.length!==2||!matches(old,['storebrand']).length||!matches(old,['danica']).length||!eligible(old,p))return false;
      return Object.entries(s.series).every(([key,series])=>['premium','volume'].every(metric=>{
       if(Boolean(series[metric])!==Boolean(old.series[key]?.[metric]))return false;
       if(!series[metric])return true;
       const tab=Number(key.slice(0,-1)),segment=key.slice(-1);
       const x=value(s,tab,segment,p,store[0],metric),y=groupValue(old,tab,segment,p,parts,metric);
       return num(x)&&num(y)&&equalStock(x,y,metric);
      }));
     });
     if(!proof)storeProblems.push('historisk Danica-omfang kan ikke identifiseres');
     else storeNotes.push('Historisk samlet Storebrand/Danica-rad bekreftet i alle premie- og antallsserier mot eksplisitt samlet kilde eller summen av originale separate rader.');
    }
    if(order(p)>=order('Q1 2023')&&danica.some(c=>!zeroRow(s,p,c)))storeProblems.push('positiv separat Danica etter fusjon må kontrolleres');
   }
   storeNotes.push('Danica summeres bare ved separat rad; ERGO holdes separat. Helseporteføljen er skilt ut i de nyeste kildene fra Q3 2024.');
   add('Storebrand',[...store,...danica],storeProblems,storeNotes);
  }
  // Frende's earlier and later labels agree in all 52 source series in
  // overlapping 2019–2021 observations. Never sum two positive aliases.
  const frende=rows(['frende skadeforsikring','frende forsikring','frende']);
  if(frende.length)add('Frende Forsikring',frende,frende.length===1?[]:['tvetydige Frende-rader'],['Dokumentert navneendring i overlappende kilder.']);
  const byName=new Map(plans.map(x=>[x.name,x])),consumed=new Set(plans.flatMap(x=>x.members));
  const companies=[...s.companies.filter(c=>!consumed.has(c)),...plans.map(x=>x.name)];
  const series={};
  for(const [key,row] of Object.entries(s.series)){
   const tab=Number(key.slice(0,-1)),segment=key.slice(-1);series[key]={};
   for(const metric of ['premium','volume'])if(row[metric]){
    series[key][metric]=['*',...companies].flatMap(c=>s.periods.map(q=>{
     if(q!==p)return null;
     const plan=byName.get(c);
     if(!plan)return value(s,tab,segment,p,c,metric);
     return plan.valid?groupValue(s,tab,segment,p,plan.members,metric):null;
    }));
   }
  }
  return {...s,companies,series,view_period:p,mergerMap:map,mergerNotes:notes,mergerPlans:plans};
 }
 function share(s,tab,segment,p,c,display=true){
  const a=value(s,tab,segment,p,c),b=value(s,tab,segment,p,'*');
  return display&&a===0?null:ratio(a,b);
 }
 function compare(s,tab,segment,p,c,previous=s,q=prior(p)){
  const a=value(s,tab,segment,p,c),b=value(previous,tab,segment,q,c),ma=value(s,tab,segment,p,'*'),mb=value(previous,tab,segment,q,'*');
  const v=value(s,tab,segment,p,c,'volume'),pv=value(previous,tab,segment,q,c,'volume');
  const policy=hasPolicyCount(tab,segment);
  const avg=policy&&num(a)&&num(v)&&v>0?a*1000/v:null,oldAvg=policy&&num(b)&&num(pv)&&pv>0?b*1000/pv:null;
  const dc=diff(a,b);
  return {premium:a,priorPremium:b,market:ma,priorMarket:mb,share:share(s,tab,segment,p,c),priorShare:share(previous,tab,segment,q,c),
   shareChange:diff(ratio(a,ma),ratio(b,mb)),growth:growth(a,b),marketGrowth:growth(ma,mb),
   volume:v,priorVolume:pv,average:avg,volumeGrowth:policy?growth(v,pv):null,averageGrowth:growth(avg,oldAvg),change:dc};
 }
 // Exact additive decomposition of premium growth, using the count
 // effect at prior average premium and the average-premium effect at
 // current count. Interaction belongs to the latter. It is not pure price.
 function growthDrivers(s,tab,segment,p,c,previous=s,q=prior(p)){
  if(!hasPolicyCount(tab,segment))return null;
  const a=compare(s,tab,segment,p,c,previous,q);
  if(![a.growth,a.volumeGrowth,a.averageGrowth].every(num))return null;
  return {total:a.growth,volume:a.volumeGrowth,average:a.averageGrowth,averageContribution:a.growth-a.volumeGrowth};
 }
 function productChanges(s,tab,segment,p,c,previous=s,q=prior(p)){
  const parent=compare(s,tab,segment,p,c,previous,q);
  if(!num(parent.premium)||!num(parent.priorPremium))return null;
  const children=PRODUCTS.filter(x=>x[3]===tab&&analysisSegment(x[0],segment)).map(([t,n])=>({name:n,value:compare(s,t,analysisSegment(t,segment),p,c,previous,q).change})).filter(x=>num(x.value));
  const residual=parent.change-children.reduce((sum,r)=>sum+r.value,0);
  if(!children.length||residual!==0)children.push({name:children.length?'Øvrig / ikke fordelt':'Netto endring',value:residual});
  return {start:parent.priorPremium,end:parent.premium,children};
 }
 // Additive share bridge uses the SAME parent market denominator for each child per period.
 function productShareChanges(s,tab,segment,p,c,previous=s,q=prior(p)){
  if(c==='*')return null;
  const a=compare(s,tab,segment,p,c,previous,q);
  const start=ratio(a.priorPremium,a.priorMarket),end=ratio(a.premium,a.market);
  if(!num(start)||!num(end))return null;
  const children=PRODUCTS.filter(x=>x[3]===tab&&analysisSegment(x[0],segment)).map(([t,name])=>{
   const childSegment=analysisSegment(t,segment);
   return {name,value:diff(ratio(value(s,t,childSegment,p,c),a.market),ratio(value(previous,t,childSegment,q,c),a.priorMarket))};
  }).filter(x=>num(x.value));
  const residual=end-start-children.reduce((sum,x)=>sum+x.value,0);
  if(!children.length||Math.abs(residual)>1e-10)children.push({name:children.length?'Øvrig / ikke fordelt':'Netto endring',value:residual});
  return {start,end,children};
 }
 // Company pages use the reported Tab5 scope, not the analytical merger
 // projection. Exact aliases only: never add a predecessor or DNB Liv.
 const CARD_ACTORS={
  Fremtind:['fremtind','fremtind forsikring','fremtind skadeforsikring'],
  Gjensidige:['gjensidige','gjensidige forsikring','gjensidige forsikring asa'],
  Tryg:['tryg','tryg forsikring'],
  Sampo:['if skadeforsikring','if skade','if forsikring'],
  Frende:['frende forsikring','frende skadeforsikring','frende'],
  Protector:['protector','protector forsikring','protector forsikring asa'],
  Storebrand:['storebrand','storebrand (inkl. danica)','storebrand (inkl. ergo international ag)','storebrand (ergo international ag)'],
  'KLP Skadeforsikring':['klp skadeforsikring','klp skadeforsikring as','klp']
 };
 const cardFormat=v=>num(v)&&v>=0&&v<=100?v.toFixed(1).replace('.',',')+' %':null;
 function cardPublishedPct(v){
  if(num(v))return cardFormat(v);
  const raw=String(v??'').trim().replace(/\s*%$/,'').trim();
  return /^\d+(?:[.,]\d+)?$/.test(raw)?cardFormat(Number(raw.replace(',','.'))):null;
 }
 function companyCardPeriod(publication,selectedFinance,latestFinance){
  // Only the latest financial view may use the most recently published
  // market quarter even when reporting dates are out of sync.
  return validPeriod(selectedFinance)&&validPeriod(latestFinance)&&order(selectedFinance)<order(latestFinance)
   ?selectedFinance:(validPeriod(publication?.period)?publication.period:'');
 }
 function companyMarketView(publication,c,selectedFinance,latestFinance){
  if(!Object.prototype.hasOwnProperty.call(CARD_ACTORS,c))return null;
  const period=companyCardPeriod(publication,selectedFinance,latestFinance),q=period?prior(period):'';
  const empty=()=>({total:null,pm:null,bm:null});
  const historical=(s,p)=>{
   if(!s)return empty();
   const names=s.companies.filter(n=>CARD_ACTORS[c].includes(norm(n)));
   if(names.length!==1)return empty(); // no ambiguous aggregation
   return {total:cardFormat(share(s,5,'T',p,names[0])),pm:cardFormat(share(s,5,'P',p,names[0])),bm:cardFormat(share(s,5,'B',p,names[0]))};
  };
  let current=empty(),previous=empty(),source=null,available=false;
  if(period&&period===publication?.period){
   // Use the admitted current Tab5 publication, including the manual
   // fallback if applicable. Do not silently replace its card values.
   current={total:cardPublishedPct(publication.shares?.[c]),pm:cardPublishedPct(publication.segments?.[c]?.pm),bm:cardPublishedPct(publication.segments?.[c]?.bm)};
   const old=publication.previous?.[c];
   previous={total:cardPublishedPct(old?.total),pm:cardPublishedPct(old?.pm),bm:cardPublishedPct(old?.bm)};
   source=publication.source_filename||null;available=true;
  }else if(period&&order(period)>=order(FIRST_PERIOD)){
   // Select the latest admissible COMPLETE original for each observation,
   // never the nearest quarter or the current production card as fallback.
   const s=snapshot(publication?.analysis,period),old=snapshot(publication?.analysis,q);
   current=historical(s,period);
   if(s)previous=historical(old,q);
   source=s?.source_filename||null;available=Boolean(s);
  }
  return {period,prior_period:q,current,previous,available,source_filename:source};
 }
 function marketProducts(s,segment,p,previous=s,q=prior(p)){
  return (['I','K'].includes(segment)?[10,12,13,14,9]:[6,8,9,15,5]).map(t=>{
   const childSegment=analysisSegment(t,segment);
   const a=childSegment?value(s,t,childSegment,p,'*'):null;
   const b=childSegment?value(previous,t,childSegment,q,'*'):null;
   return {tab:t,label:product(t)[1],premium:num(a)?a:null,priorPremium:num(b)?b:null,growth:growth(a,b)};
  }).filter(r=>num(r.premium));
 }
 return {PRODUCTS,SEGMENTS,VOLUME,POLICY_COUNTS,OTHER,FIRST_PERIOD,analysisSegment,eligible,otherMembers,groupValue,groupShare,groupedSnapshot,mergerSnapshot,hasPolicyCount,product,volumeUnit,periodOf,validPeriod,order,prior,previousQuarter,comparisonPeriod,companyCardPeriod,companyMarketView,fmt,growth,ratio,diff,num,parseWorkbook,validate,validateSnapshot,append,mergePublication,available,historyPeriods,snapshot,value,share,compare,growthDrivers,productChanges,productShareChanges,marketProducts};
});