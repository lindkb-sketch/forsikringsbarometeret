/* Rebuild source-layout tables from the checked workbook snapshot.
   Only used in tests; no synthetic data may enter production. */
function workbookFromSnapshot(s,period=s.period,options={}){
 const q=Number(period[1]),yr=Number(period.slice(3)),last=[31,30,30,31][q-1],month=String(q*3).padStart(2,'0'),dates=[yr-2,yr-1,yr].map(y=>last+'.'+month+'.'+y);
 const labels={T:'TOTALT',P:'PRIVAT',B:'NÆRING',I:'INDIVIDUELL',K:'KOLLEKTIV'};
 const specs={5:'TPB',6:'TPB',7:'T',8:'TPB',9:'TIK',10:'TIK',11:'T',12:'TIK',13:'TIK',14:'TIK',15:'TPB',16:'T'};
 const columns={T:1,P:8,B:15,I:8,K:15};
 const make=(tab,kind,segments)=>{
  const heading=['Tabell '+tab],metrics=[],date=['Selskap'],out=[heading,metrics,date];
  for(const seg of segments){
   const j=columns[seg],series=s.series[tab+seg];
   if(!(seg==='T'&&[7,11,13,14,16].includes(tab)))heading[j+(seg==='T'?2:0)]=labels[seg];
   const isExposure=kind==='volume'&&tab===8&&seg==='B';
   metrics[j]=kind==='premium'?'Bestandspremie i 1000 kr':isExposure?'Forsikringssum i mill. kr.':tab===7?'Antall trafikkforsikringer':tab>=9&&tab<=14?'Antall forsikrede':'Antall forsikringer';
   metrics[j+3]='Markedsandel i prosent';
   const values=isExposure?series.premium:series[kind];
   for(let p=0;p<3;p++){date[j+p]=date[j+3+p]=dates[p];}
   for(let i=1;i<=s.companies.length+1;i++){
    const ix=i===s.companies.length+1?0:i;
    const row=out[i+2]||(out[i+2]=[ix===0?'I ALT':s.companies[ix-1]]);
    for(let p=0;p<3;p++){const a=values[ix*3+p],total=values[p];row[j+p]=a;row[j+3+p]=a===0?'-   ':a/total*100;}
   }
  }
  if(options.shift){
   // Insert two empty columns before the second segment.
   for(let i=0;i<out.length;i++)out[i]=[...out[i].slice(0,8),null,null,...out[i].slice(8)];
  }
  return out;
 };
 const Sheets={};
 for(const [key,segments] of Object.entries(specs)){
  const tab=Number(key),rows=make(tab,'premium',segments);
  let vols=[...segments].filter(seg=>s.series[tab+seg]?.volume).join('');
  if(tab===8)vols='PB';
  if(vols)rows.push([], ...make(tab,'volume',vols));
  Sheets['Tab'+key]=rows;
 }
 if(s.marketPerson){
  const h=['Tabell 1.1',null,'TOTALT',null,null,null,'PRIVAT',null,null,null,'NÆRING'];
  const m=[null,'Bestandspremie i 1000 kr',null,'Endring',null,'Bestandspremie i 1000 kr',null,'Endring',null,'Bestandspremie i 1000 kr',null,'Endring'];
  const d=['Alle selskap',dates[1],dates[2],'i prosent',null,dates[1],dates[2],'i prosent',null,dates[1],dates[2],'i prosent'];
  const row=['PERSON I ALT',s.series['9T'].premium[1],s.series['9T'].premium[2],null,null,s.marketPerson.P[1],s.marketPerson.P[2],null,null,s.marketPerson.B[1],s.marketPerson.B[2]];
  Sheets.Tab3=[h,m,d,row];
 }
 return {SheetNames:Object.keys(Sheets),Sheets};
}
if(typeof module==='object'&&module.exports)module.exports={workbookFromSnapshot};