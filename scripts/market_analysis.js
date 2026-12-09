/* Market analysis UI. All calculations live in FBMarketData. */
(function(root){
 'use strict';
 const D=root.FBMarketData, state={period:null,tab:5,segment:'T',productSegment:'T',company:'Fremtind',display:'top',history:'all',comparison:'yoy',mergers:'adjusted',productSort:'premium-growth',productSortDirection:'desc'};
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const comparisonPeriod=p=>D.comparisonPeriod(p,state.comparison);
 const adjustedCache=new WeakMap();
 const sourceFor=(analysis,p)=>{
  const raw=D.snapshot(analysis,p);if(state.mergers!=='adjusted'||!raw)return raw;
  let cache=adjustedCache.get(analysis);if(!cache){cache=new Map();adjustedCache.set(analysis,cache);}
  if(!cache.has(p))cache.set(p,D.mergerSnapshot(analysis,raw,p));
  return cache.get(p);
 };
 const comparisonLabel=()=>state.comparison==='qoq'?'kvartal/kvartal':'år/år';
 const compare=(s,tab,segment,p,c,previous)=>D.compare(s,tab,segment,p,c,previous,comparisonPeriod(p));
 const f=(v,d=state.comparison==='qoq'?2:1)=>D.fmt(v,d),num=D.num,pct=v=>num(v)?f(v)+' %':'—',pp=v=>num(v)?(v>0?'+':'')+f(v)+' pp':'—';
 const signed=v=>num(v)?(v>0?'+':'')+f(v)+' %':'—';
 const mrd=v=>num(v)?f(v/1e6)+' mrd. kr':'—',mil=v=>num(v)?f(v/1000)+' mill. kr':'—';
 const names={'If Skadeforsikring':'If / Sampo','Protector Forsikring':'Protector','Frende Forsikring':'Frende','Frende Skadeforsikring':'Frende','Landkreditt Forsikring':'Landkreditt','KLP Skadeforsikring':'KLP','JBF Forsikring Gjensidig':'JBF'};
 const short=c=>c==='*'?'Hele markedet':c===D.OTHER?'Andre':names[c]||c;
 const productShort={5:'Totalt',6:'Motor',7:'Bil < 3,5 t',8:'Brann-komb.',9:'Person',10:'Ulykke',11:'Yrkesskade',12:'Barn',13:'Kritisk sykdom',14:'Behandling',15:'Spesial',16:'Ansvar'};
 const palette=['#137d83','#2866a2','#c18c48','#8b6fa7','#7794a8','#528c6c','#ad7585','#647480','#1b536c','#b17d54'];
 const compact=()=>typeof matchMedia==='function'&&matchMedia('(max-width:700px)').matches;
 const colorFor=(s,c)=>c===D.OTHER?'#77818b':palette[Math.max(0,s.companies.indexOf(c))%palette.length];
 const tone=v=>v>0?'positive':v<0?'negative':'neutral';
 const empty=(s='Ikke rapportert for valgt segment og periode.')=>'<p class="ma-empty">'+esc(s)+'</p>';
 const card=(id,title,sub,body,wide=false,context='')=>'<article class="ma-card'+(wide?' ma-wide':'')+'" data-ma-chart="'+id+'"><header><h3>'+esc(title)+'</h3>'+(context?'<p class="ma-chart-context">'+esc(context)+'</p>':'')+(sub?'<p class="ma-chart-period">'+esc(sub)+'</p>':'')+'</header>'+body+'</article>';
 const sec=(num,title,desc,body)=>'<section class="ma-section" data-ma-section="'+num+'"><div class="ma-section-head"><span>'+num+'</span><div><h2>'+esc(title)+'</h2><p>'+esc(desc)+'</p></div></div><div class="ma-grid">'+body+'</div></section>';
 const select=(key,label,items,value)=>'<label class="ma-field"><span>'+esc(label)+'</span><select data-ma-filter="'+key+'" aria-label="'+esc(label)+'" onchange="FBMarketAnalysis.select(\''+key+'\',this.value)">'+items.map(([v,l])=>'<option value="'+esc(v)+'"'+(String(v)===String(value)?' selected':'')+'>'+esc(l)+'</option>').join('')+'</select></label>';
 function chooseList(rows,company,n=10){
  if(state.display!=='top'||rows.length<=n)return rows;
  const out=rows.slice(0,n);
  if(company!=='*'&&rows.some(r=>r.name===company)&&!out.some(r=>r.name===company))out.push(rows.find(r=>r.name===company));
  return out;
 }
 function bars(rows,format,opts={}){
  if(!rows.length)return empty();
  const values=rows.map(r=>r.value),max=Math.max(0,...values.map(Math.abs))||1;
  const signedScale=opts.signed||values.some(v=>v<0),lo=signedScale?-max:0,hi=max;
  const position=v=>100*(v-lo)/(hi-lo);
  return '<div class="ma-bar-axis"><span>'+esc(format(lo))+'</span>'+(signedScale?'<span>'+esc(format(0))+'</span>':'')+'<span>'+esc(format(hi))+'</span></div><div class="ma-bars">'+rows.map(r=>{
   const x=position(Math.min(0,r.value)),w=Math.abs(position(r.value)-position(0));
   return '<div data-ma-actor="'+esc(r.name)+'" class="ma-bar-row'+(r.selected?' ma-selected':'')+'" title="'+esc(short(r.name)+': '+format(r.value))+'"><span class="ma-bar-label">'+esc(r.label||r.name)+'</span><div class="ma-track'+(signedScale?' ma-zero':'')+'" aria-hidden="true"><i class="'+(opts.change?tone(r.value):r.selected?'ma-accent':'ma-base')+'" style="left:'+x+'%;width:'+w+'%"></i></div><strong>'+esc(format(r.value))+'</strong></div>';
  }).join('')+'</div>';
 }
 function rank(s,tab,segment,p,c,cohort){
  const all=s.companies.map(name=>({name,label:short(name),value:D.share(s,tab,segment,p,name),selected:name===c})).filter(r=>num(r.value)).sort((a,b)=>b.value-a.value);
  return bars(state.display==='top'?all.filter(r=>cohort.includes(r.name)):all,pct);
 }
 function changes(s,tab,segment,p,c,previous,cohort){
  if(!previous)return empty('Mangler data for '+comparisonPeriod(p)+'.');
  const all=s.companies.map(name=>({name,label:short(name),value:compare(s,tab,segment,p,name,previous).shareChange,selected:name===c})).filter(r=>num(r.value)&&Math.abs(r.value)>1e-10).sort((a,b)=>b.value-a.value);
  return bars(state.display==='top'?all.filter(r=>cohort.includes(r.name)):all,pp,{signed:true,change:true});
 }
 function dimensions(height=250,wide=false){const app=document.getElementById('app'),style=app?getComputedStyle(app):null;const available=app?app.clientWidth-parseFloat(style.paddingLeft||0)-parseFloat(style.paddingRight||0):innerWidth-32;const column=!wide&&innerWidth>1000?(available-12)/2:available;const w=Math.max(250,Math.min(wide?900:600,Math.floor(column-(innerWidth<=760?26:34))));return {w,h:height,l:w<430?39:55,r:w<430?21:30,t:24,b:42};}
 function svg(w,h,label,body){return '<svg class="ma-svg" viewBox="0 0 '+w+' '+h+'" role="img" aria-label="'+esc(label)+'" xmlns="http://www.w3.org/2000/svg">'+body+'</svg>';}
 function tx(x,y,t,anchor='middle',extra=''){return '<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'" '+extra+'>'+esc(t)+'</text>';}
 function line(x1,y1,x2,y2,extra=''){return '<line x1="'+x1+'" y1="'+y1+'" x2="'+x2+'" y2="'+y2+'" '+extra+'/>';}
 function periodTicks(periods,x,y){
  const minGap=compact()?43:60,last=periods.length-1;let prev=-Infinity;
  return periods.map((p,i)=>{if(i!==last&&(x(i)-prev<minGap||x(last)-x(i)<minGap))return '';prev=x(i);return tx(x(i),y,compact()&&periods.length>3?p.slice(0,2)+" '"+p.slice(-2):p,'middle','class="ma-tick"');}).join('');
 }
 // Annual comparisons use the selected quarter number in every year. Quarterly comparisons retain every observation.
 function timePoints(analysis,p,mode=state.comparison){
  const all=D.historyPeriods(analysis,p,'all'),matched=mode==='yoy'?all.filter(q=>q[1]===p[1]):all;
  return state.history==='recent'?matched.slice(-12):matched;
 }
 function historyDimensions(height,periods,wide=false){
  const d=dimensions(height,wide);
  // Keep all quarter labels legible on desktop and mobile, without scrolling the whole page.
  d.w=Math.max(d.w,d.l+d.r+66*Math.max(1,periods.length));
  return d;
 }
 function historyPlot(w,h,label,body,periods){
  return '<div class="ma-history-scroll" tabindex="0" role="region" aria-label="Historikkgraf, rull horisontalt ved behov"><div style="min-width:'+w+'px">'+svg(w,h,label,body)+'</div></div>';
 }
 function historyRangeText(analysis,p){
  const ps=timePoints(analysis,p);
  return ps.length?(ps.length===1?ps[0]:ps[0]+'–'+ps.at(-1)):'';
 }
 // The comparison line uses the existing actor cohort and validated historical sources.
 function historySeries(analysis,s,tab,segment,p,c){
  const periods=timePoints(analysis,p);
  const ranked=s.companies.filter(name=>name!==D.OTHER).map(name=>({name,v:D.share(s,tab,segment,p,name)})).filter(r=>num(r.v)).sort((a,b)=>b.v-a.v);
  const companies=(state.display==='top'?ranked.slice(0,6):ranked).map(r=>r.name);
  // Frende belongs in the land-based market history even when it falls outside
  // the default ranking cut-off or the currently selected grouping.
  if(tab===5){
   const raw=sourceFor(analysis,p);
   for(const name of raw.companies.filter(name=>/^Frende(?:\s|$)/i.test(name))){
    if(!companies.includes(name)&&periods.some(q=>num(D.share(sourceFor(analysis,q),tab,segment,q,name))))companies.push(name);
   }
  }
  if(c!=='*'&&c!==D.OTHER&&!companies.includes(c))companies.push(c);
  const sources=periods.map(q=>sourceFor(analysis,q));
  const series=companies.map(name=>({name,values:periods.map((q,i)=>D.share(sources[i],tab,segment,q,name))}));
  return {periods,companies,series};
 }
 function historyScopeNote(periods,companies){
  return state.mergers==='adjusted'&&companies.includes('Storebrand')&&D.order(periods[0])<D.order('Q3 2024')&&D.order(periods.at(-1))>=D.order('Q3 2024')?'<p class="ma-small">Storebrand: helseporteføljen vises separat under ERGO fra Q3 2024 i nyeste FNO-kilder. Endringen i omfang er ikke organisk vekst.</p>':'';
 }
 function history(s,c,{periods,companies,series}){
  if(!periods.length||!companies.length)return empty();
  const {w,h,l,r,t,b}=historyDimensions(compact()?250:280,periods,true),right=w-r,base=h-b,top=Math.max(5,Math.ceil(Math.max(0,...series.flatMap(s=>s.values.filter(num)))/5)*5);
  const x=i=>periods.length===1?(l+right)/2:l+(right-l)*(D.order(periods[i])-D.order(periods[0]))/(D.order(periods.at(-1))-D.order(periods[0])),y=v=>base-(base-t)*v/top;
  let out='';
  for(let i=0;i<=4;i++){const v=top*i/4;out+=line(l,y(v),right,y(v),'class="ma-gridline"')+tx(l-6,y(v)+4,f(v,Number.isInteger(v)?0:1)+' %','end');}
  out+=tx(l,12,'Markedsandel (%)','start','class="ma-axis-title"')+periodTicks(periods,x,h-13);
  for(const {name,values} of series){
   const color=colorFor(s,name),strong=name===c;
   let path='',previous=false;
   values.forEach((v,i)=>{if(num(v)){path+=(previous?' L':' M')+x(i)+' '+y(v);previous=true;}else previous=false;});
   out+='<path d="'+path+'" fill="none" stroke="'+color+'" stroke-width="'+(strong?3.5:2)+'" opacity="'+(c!=='*'&&!strong?0.66:1)+'"/>';
   values.forEach((v,i)=>{if(num(v)){
    const tip=short(name)+' · '+periods[i]+'\nMarkedsandel: '+D.fmt(v,2)+' %';
    out+='<circle cx="'+x(i)+'" cy="'+y(v)+'" r="'+(strong?4.5:3)+'" fill="'+color+'" tabindex="0" data-ma-line-point="'+esc(name)+'" data-ma-line-index="'+i+'" data-ma-tip="'+esc(tip)+'" aria-label="'+esc(tip.replace('\n',' · '))+'"/>';
   }});
  }
  return '<div data-ma-line-hover>'+historyPlot(w,h,'Historiske markedsandeler, prosent',out,periods)+'</div><div class="ma-legend">'+companies.map(n=>'<span data-ma-actor="'+esc(n)+'"><i style="background:'+colorFor(s,n)+'"></i>'+esc(short(n))+'</span>').join('')+'</div>'+historyScopeNote(periods,companies)+historyTable(periods,series);
 }
 function historyTable(periods,series){
  return '<details class="ma-details"><summary>Se verdier</summary><div class="ma-scroll"><table><thead><tr><th>Selskap</th>'+periods.map(p=>'<th data-ma-history-period="'+esc(p)+'">'+esc(p)+'</th>').join('')+'</tr></thead><tbody>'+series.map(s=>'<tr data-ma-history-actor="'+esc(s.name)+'"><th>'+esc(short(s.name))+'</th>'+s.values.map(v=>'<td>'+esc(pct(v))+'</td>').join('')+'</tr>').join('')+'</tbody></table></div></details>';
 }
 // One selected scope and one premium column per quarter. Both levels and comparisons
 // use the same validated source selection as the other market analysis panels.
 function selectedHistory(analysis,tab,segment,p,c,members,mode){
  return timePoints(analysis,p,mode).map(q=>{
   const prior=D.comparisonPeriod(q,mode),s=sourceFor(analysis,q),before=sourceFor(analysis,prior);
   const current=c===D.OTHER?D.groupValue(s,tab,segment,q,members):D.value(s,tab,segment,q,c);
   const old=c===D.OTHER?D.groupValue(before,tab,segment,prior,members):D.value(before,tab,segment,prior,c);
   const ratio=D.ratio(current,D.value(s,tab,segment,q,'*')),oldRatio=D.ratio(old,D.value(before,tab,segment,prior,'*'));
   return {q,prior,premium:current,share:current===0?null:ratio,shareChange:D.diff(ratio,oldRatio),growth:D.growth(current,old)};
  });
 }
 function historyBars(analysis,tab,segment,p,c,members,companyColor,mode){
  const points=selectedHistory(analysis,tab,segment,p,c,members,mode),periods=points.map(a=>a.q),label=short(c);
  if(!points.length)return empty();
  const d=dimensions(370,true),l=120,r=24,h=370,base=256,plotHeight=205;
  const stride=mode==='yoy'?4:1,slots=(D.order(periods.at(-1))-D.order(periods[0]))/stride+1;
  // Every quarter and both comparison values remain readable, including on phones.
  const w=Math.max(d.w,l+r+slots*79),right=w-r,step=(right-l)/slots;
  const x=q=>l+step*((D.order(q)-D.order(periods[0]))/stride+.5),bar=Math.min(53,step-18);
  const max=Math.max(0,...points.map(a=>num(a.premium)?a.premium:0));
  const divisor=max>=1e6?1e6:max>=1000?1000:1,unit=divisor===1e6?'mrd. kr':divisor===1000?'mill. kr':'1 000 kr';
  const scaledMax=max/divisor,rawStep=scaledMax>0?scaledMax/4:1,magnitude=10**Math.floor(Math.log10(rawStep)),axisStep=magnitude*([1,2,2.5,5,10].find(k=>k*magnitude>=rawStep)||10);
  const axisTop=axisStep*4,y=v=>base-plotHeight*v/axisTop;
  const axisPrecision=Math.min(6,Math.max(0,-Math.floor(Math.log10(axisStep))+1));
  const shareText=v=>num(v)?D.fmt(v,2)+' %':'—';
  const premiumNumber=v=>num(v)?D.fmt(v/divisor,2):'—';
  const premiumText=v=>num(v)?premiumNumber(v)+' '+unit:'—';
  const compareName=mode==='qoq'?'Forrige kvartal':'Samme kvartal i fjor';
  const years=[...new Set(periods.map(q=>q.slice(3)))];
  const baseColor=companyColor||'#2376a5',rgb=baseColor.slice(1).match(/../g).map(x=>parseInt(x,16));
  const shadeIndex=q=>years.length===1?1:years.indexOf(q.slice(3))/(years.length-1);
  const rgbFor=q=>rgb.map(v=>Math.round(v*(.35+.65*shadeIndex(q))+255*(.65-.65*shadeIndex(q))));
  const color=q=>'#'+rgbFor(q).map(v=>v.toString(16).padStart(2,'0')).join('');
  const textColor=q=>{const v=rgbFor(q).map(n=>{const s=n/255;return s<=.04045?s/12.92:((s+.055)/1.055)**2.4;});return .2126*v[0]+.7152*v[1]+.0722*v[2]>.19?'#173447':'#ffffff';};
  let out=tx(l,16,'Bestandspremie ('+unit+')','start','class="ma-axis-title"');
  for(let i=0;i<=4;i++){
   const v=axisStep*i,yy=y(v);
   out+=line(l,yy,right,yy,'class="ma-gridline"')+tx(l-8,yy+4,D.fmt(v,axisPrecision).replace(/,0+$/,''),'end');
  }
  out+=line(l,base,right,base,'class="ma-gridline"');
  out+=tx(l-8,278,'Kvartal','end','class="ma-axis-title"');
  out+=tx(l-8,298,'Mot kvartal','end','class="ma-axis-title"');
  out+=tx(l-8,318,'Endring andel (pp)','end','class="ma-axis-title"');
  out+=tx(l-8,344,'Premievekst (%)','end','class="ma-axis-title"');
  for(const a of points){
   const xx=x(a.q),hasPremium=num(a.premium),yy=hasPremium?y(a.premium/divisor):base,bh=Math.max(0,base-yy);
   const title=label+' · '+a.q+' · Markedsandel: '+shareText(a.share)+' · Bestandspremie: '+premiumText(a.premium)+' · Mot '+a.prior+': '+pp(a.shareChange)+' markedsandelsendring, '+signed(a.growth)+' bestandspremievekst';
   const tiny=bh<24;
   if(hasPremium){
    out+='<rect data-ma-bar-metric="premium" data-ma-bar-company="'+esc(c)+'" data-ma-bar-quarter="'+esc(a.q)+'" data-ma-bar-value="'+esc(a.premium)+'" x="'+(xx-bar/2)+'" y="'+yy+'" width="'+bar+'" height="'+bh+'" rx="2" fill="'+color(a.q)+'" tabindex="0" aria-label="'+esc(title)+'"><title>'+esc(title)+'</title></rect>';
    out+=tx(xx,tiny?Math.max(32,yy-8):yy+bh/2+4,premiumNumber(a.premium),'middle','class="ma-selected-premium" data-ma-bar-premium-label="'+esc(a.q)+'" data-ma-bar-label-position="'+(tiny?'outside':'inside')+'" style="fill:'+(tiny?'#173447':textColor(a.q))+'"');
   }else{
    out+=tx(xx,base-8,'—','middle','class="ma-selected-premium" data-ma-bar-missing="'+esc(a.q)+'"');
   }
   // A missing percentage is not zero. Label values are independent of bar height.
   out+=tx(xx,Math.max(31,yy-(tiny?25:9)),shareText(a.share),'middle','class="ma-selected-share" data-ma-bar-share-label="'+esc(a.q)+'" data-ma-bar-company="'+esc(c)+'"'+(num(a.share)?' data-ma-bar-share="'+esc(a.share)+'"':''));
   out+=tx(xx,278,a.q,'middle','class="ma-tick"');
   out+=tx(xx,298,a.prior,'middle','class="ma-reference-tick" data-ma-bar-reference="'+esc(a.q)+'"');
   out+=tx(xx,318,pp(a.shareChange),'middle','class="ma-selected-change" data-ma-bar-change="share" data-ma-bar-quarter="'+esc(a.q)+'" data-ma-bar-prior="'+esc(a.prior)+'"'+(num(a.shareChange)?' data-ma-bar-change-value="'+esc(a.shareChange)+'"':''));
   out+=tx(xx,344,signed(a.growth),'middle','class="ma-selected-change" data-ma-bar-change="premium" data-ma-bar-quarter="'+esc(a.q)+'" data-ma-bar-prior="'+esc(a.prior)+'"'+(num(a.growth)?' data-ma-bar-change-value="'+esc(a.growth)+'"':''));
  }
  const last=points.at(-1);
  const summary='<div class="ma-history-summary"><span>'+esc(last.q+' · '+label)+'</span><span>Markedsandel <strong>'+esc(shareText(last.share))+'</strong></span><span>Bestandspremie <strong>'+esc(premiumText(last.premium))+'</strong></span></div><div class="ma-history-summary" data-ma-bar-comparison="'+esc(mode)+'"><span>'+esc(compareName+' · '+last.q+' mot '+last.prior)+'</span><span>Endring i markedsandel <strong>'+esc(pp(last.shareChange))+'</strong></span><span>Bestandspremievekst <strong>'+esc(signed(last.growth))+'</strong></span></div>';
  const plot='<div class="ma-history-scroll" tabindex="0" role="region" aria-label="Historiske søyler for '+esc(label)+', rull horisontalt"><div style="min-width:'+w+'px">'+svg(w,h,'Historiske bestandspremier og markedsandeler for '+label+'; '+compareName,out)+'</div></div>';
  const table='<details class="ma-details"><summary>Se verdier – markedsandel, bestandspremie og endring</summary><div class="ma-scroll"><table><thead><tr><th>Kvartal</th><th>Markedsandel (%)</th><th>Bestandspremie ('+unit+')</th><th>Mot kvartal</th><th>Endring andel (pp)</th><th>Premievekst (%)</th></tr></thead><tbody>'+points.map(a=>'<tr data-ma-bar-period="'+esc(a.q)+'"><th>'+esc(a.q)+'</th><td>'+esc(shareText(a.share))+'</td><td>'+esc(premiumNumber(a.premium))+'</td><td>'+esc(a.prior)+'</td><td>'+esc(pp(a.shareChange))+'</td><td>'+esc(signed(a.growth))+'</td></tr>').join('')+'</tbody></table></div></details>';
  const note='Bestandspremie i søylen · markedsandel over · — mangler data';
  return summary+plot+'<p class="ma-small">'+esc(note)+'</p>'+historyScopeNote(periods,c===D.OTHER?members:[c])+table;
 }
 function marketHistory(analysis,tab,segment,p,mode){
  const periods=timePoints(analysis,p,mode),points=periods.map(q=>{const prior=D.comparisonPeriod(q,mode),a=D.compare(D.snapshot(analysis,q),tab,segment,q,'*',D.snapshot(analysis,prior),prior);return {p:q,prior,premium:a.premium,growth:a.growth};});
  if(!points.some(x=>num(x.premium)))return empty();
  // Put the two numerical series in their own aligned label rows. Neither text
  // series can collide with the line or the other series, at any growth level.
  const dim=dimensions(325),h=325,l=88,r=57,t=28,base=230,w=Math.max(dim.w,l+r+periods.length*68),right=w-r;
  const pmax=Math.max(1,...points.map(x=>x.premium||0))*1.12,vs=points.map(x=>x.growth).filter(num),gmin=Math.min(0,...vs),gmax=Math.max(1,...vs);
  const lo=Math.floor(gmin/5)*5,hi=Math.max(lo+5,Math.ceil(gmax/5)*5);
  const y=v=>base-(base-t)*v/pmax,yg=v=>base-(base-t)*(v-lo)/(hi-lo),step=(right-l)/points.length,x=i=>l+step*(i+.5),bar=Math.min(46,step*.55);
  let out=tx(l,12,'Mrd. kr','start','class="ma-axis-title"')+tx(right,12,'Vekst (%)','end','class="ma-axis-title"');
  for(let i=0;i<=4;i++){const a=pmax*i/4,g=lo+(hi-lo)*i/4,yy=y(a);out+=line(l,yy,right,yy,'class="ma-gridline"')+tx(l-5,yy+4,f(a/1e6,1),'end')+tx(right+5,yy+4,f(g,Number.isInteger(g)?0:1)+' %','start');}
  points.forEach((q,i)=>{if(num(q.premium))out+='<rect x="'+(x(i)-bar/2)+'" y="'+y(q.premium)+'" width="'+bar+'" height="'+(base-y(q.premium))+'" rx="2" fill="#a8c4d4"/>';});
  let path='',previous=false;
  points.forEach((q,i)=>{if(num(q.growth)){path+=(previous?' L':' M')+x(i)+' '+yg(q.growth);previous=true;}else previous=false;});
  out+='<path d="'+path+'" fill="none" stroke="#146f76" stroke-width="2.5"/>';
  points.forEach((q,i)=>{if(num(q.growth))out+='<circle cx="'+x(i)+'" cy="'+yg(q.growth)+'" r="3.5" fill="#146f76"/>';});
  out+=line(l,256,right,256,'class="ma-gridline"')+tx(l-6,274,'Premie (mrd.)','end','class="ma-axis-title"')+tx(l-6,298,'Vekst (%)','end','class="ma-axis-title"');
  points.forEach((q,i)=>{
   const tip=q.p+' mot '+q.prior+'\nBestandspremie: '+mrd(q.premium)+'\nBestandspremievekst: '+signed(q.growth);
   out+=tx(x(i),248,q.p,'middle','class="ma-tick"');
   out+=tx(x(i),274,num(q.premium)?f(q.premium/1e6):'—','middle','class="ma-market-level-label"'+(num(q.premium)?' data-ma-premium-value="'+esc(q.p)+'" data-ma-market-premium="'+esc(q.premium)+'"':''));
   out+=tx(x(i),298,signed(q.growth),'middle','class="ma-market-rate-label"'+(num(q.growth)?' data-ma-growth-value="'+esc(q.p)+'" data-ma-market-reference="'+esc(q.prior)+'" data-ma-market-growth="'+esc(q.growth)+'"':''));
   out+='<rect x="'+(x(i)-step/2+1)+'" y="'+t+'" width="'+(step-2)+'" height="'+(base-t)+'" fill="transparent" data-ma-tip="'+esc(tip)+'" tabindex="0" aria-label="'+esc(tip.replace(/\n/g,' · '))+'"/>';
  });
  const last=points.at(-1);
  return '<div class="ma-history-summary" data-ma-market-comparison="'+esc(mode)+'"><span>'+esc(last.p)+' · Bestandspremie <strong>'+esc(mrd(last.premium))+'</strong></span><span>'+esc('Vekst mot '+last.prior)+' <strong class="'+tone(last.growth)+'">'+esc(signed(last.growth))+'</strong></span></div>'+
   historyPlot(w,h,'Bestandspremie i milliarder kroner og bestandspremievekst '+comparisonLabel()+' i prosent',out,periods)+
   '<div class="ma-legend"><span><i style="background:#a8c4d4"></i> Bestandspremie (mrd. kr)</span><span><i style="background:#146f76"></i> Bestandspremievekst '+comparisonLabel()+'</span></div><details class="ma-details"><summary>Se verdier</summary><div class="ma-scroll"><table><thead><tr><th>Kvartal</th><th>Mot kvartal</th><th>Bestandspremie</th><th>Vekst (%)</th></tr></thead><tbody>'+points.map(r=>'<tr><th>'+esc(r.p)+'</th><td>'+esc(r.prior)+'</td><td>'+esc(mrd(r.premium))+'</td><td>'+esc(signed(r.growth))+'</td></tr>').join('')+'</tbody></table></div></details>';
 }
 function marketComparison(s,segment,p,previous){
  const rows=D.marketProducts(s,segment,p,previous,comparisonPeriod(p));
  if(!rows.length)return empty('Produktfordeling er ikke tilgjengelig for dette segmentet.');
  const max=Math.max(1,...rows.flatMap(r=>[r.premium,r.priorPremium]).filter(num));
  return '<div class="ma-paired">'+rows.map(r=>'<div class="ma-pair-row"><div class="ma-pair-label"><strong>'+esc(productShort[r.tab])+'</strong><span class="'+tone(r.growth)+'">'+esc(signed(r.growth))+'</span></div><div class="ma-pair-plot"><div class="ma-pair-line"><div class="ma-pair-track">'+(num(r.priorPremium)?'<i class="ma-prior" style="width:'+100*r.priorPremium/max+'%"></i>':'')+'</div><span>'+esc(mrd(r.priorPremium))+'</span></div><div class="ma-pair-line"><div class="ma-pair-track"><i class="ma-current" style="width:'+100*r.premium/max+'%"></i></div><span>'+esc(mrd(r.premium))+'</span></div></div></div>').join('')+'</div><div class="ma-legend"><span><i class="ma-prior"></i>'+esc(comparisonPeriod(p))+'</span><span><i class="ma-current"></i>'+esc(p)+'</span></div>';
 }
 function compareGrowth(s,segment,p,c,tab,previous){
  const rows=D.PRODUCTS.filter(x=>x[2].includes(segment)).map(([t,n])=>({t,n,...compare(s,t,segment,p,c,previous)})).filter(x=>num(x.growth)&&num(x.marketGrowth));
  if(!rows.length)return empty('Ingen sammenlignbar vekst i valgt periode.');
  const max=Math.max(1,...rows.flatMap(x=>[Math.abs(x.growth),Math.abs(x.marketGrowth)])),negative=rows.some(x=>x.growth<0||x.marketGrowth<0),lo=negative?-max:0,hi=max,pos=v=>(v-lo)/(hi-lo)*100;
  const item=(r,v,market)=>'<div class="ma-pair-line"><div class="ma-track'+(negative?' ma-zero':'')+'"><i class="'+(market?'ma-prior':r.growth>=r.marketGrowth?'positive':'negative')+'" style="left:'+Math.min(pos(0),pos(v))+'%;width:'+Math.abs(pos(v)-pos(0))+'%"></i></div><span>'+esc(signed(v))+'</span></div>';
  return '<div class="ma-paired">'+rows.map(r=>'<div class="ma-pair-row'+(r.t===tab?' ma-selected':'')+'"><div class="ma-pair-label"><strong>'+esc(productShort[r.t])+'</strong><span class="'+tone(r.growth-r.marketGrowth)+'">'+esc(pp(r.growth-r.marketGrowth))+'</span></div><div class="ma-pair-plot">'+item(r,r.growth,false)+item(r,r.marketGrowth,true)+'</div></div>').join('')+'</div><div class="ma-legend"><span><i style="background:#23906c"></i> Over markedet</span><span><i style="background:#c65b58"></i> Under markedet</span><span><i class="ma-prior"></i> Marked</span></div>';
 }
 function heatmap(s,segment,p,c,tab,cohort){
  const products=D.PRODUCTS.filter(x=>x[2].includes(segment));
  const rows=s.companies.map(name=>({name,value:D.share(s,tab,segment,p,name)||0,values:products.map(([t])=>D.share(s,t,segment,p,name))})).filter(r=>r.values.some(num)).sort((a,b)=>b.value-a.value);
  if(!rows.length)return empty();
  const shown=state.display==='top'?rows.filter(r=>cohort.includes(r.name)):rows,max=Math.max(1,...shown.flatMap(r=>r.values.filter(num)));
  return '<div class="ma-scroll ma-heatmap" tabindex="0" role="region" aria-label="Markedsandeler per produkt i prosent"><table><thead><tr><th>Selskap</th>'+products.map(([t,n])=>'<th title="'+esc(n)+'">'+esc(productShort[t])+'</th>').join('')+'</tr></thead><tbody>'+shown.map(r=>'<tr data-ma-actor="'+esc(r.name)+'"'+(r.name===c?' class="ma-selected"':'')+'><th>'+esc(short(r.name))+'</th>'+r.values.map((v,i)=>{const a=num(v)?Math.min(1,v/max):0;return '<td title="'+esc(short(r.name)+' · '+products[i][1]+': '+pct(v))+'" style="'+(num(v)?'background:rgba(35,105,158,'+(.10+a*.82)+');color:'+(a>.58?'#fff':'#18384c'):'')+'">'+esc(pct(v))+'</td>';}).join('')+'</tr>').join('')+'</tbody></table></div><p class="ma-small">Markedsandel (%) · mørkere blå betyr større andel.</p>';
 }
 function waterfall(s,tab,segment,p,c,previous,shareMode=false){
  if(shareMode&&c==='*')return empty('Velg et selskap for å se produktbidrag til endring i markedsandel.');
  const a=shareMode?D.productShareChanges(s,tab,segment,p,c,previous,comparisonPeriod(p)):D.productChanges(s,tab,segment,p,c,previous,comparisonPeriod(p));
  if(!a)return empty(shareMode?'Produktbidrag krever sammenlignbar markedsandel i begge perioder.':'Produktbidrag krever bestandspremie for begge perioder.');
  const axisValue=v=>shareMode?f(v,2):f(v/1e6);
  const changeValue=v=>shareMode?(v>0?'+':'')+f(v,2)+' pp':(v>0?'+':'')+mil(v);
  const totalValue=v=>shareMode?f(v,2)+' %':mil(v);
  const list=[{name:comparisonPeriod(p),from:0,to:a.start,type:'total'},...a.children.map((r,i)=>{const from=a.start+a.children.slice(0,i).reduce((sum,r)=>sum+r.value,0);return {name:r.name,from,to:from+r.value,type:'delta'};}),{name:p,from:0,to:a.end,type:'total'}];
  const {w,h,l,r,t,b}=dimensions(260),right=w-r,base=h-b,lo=Math.min(0,...list.flatMap(x=>[x.from,x.to])),hi=Math.max(1,...list.flatMap(x=>[x.from,x.to]))*1.13,step=(right-l)/list.length,bar=step*.61,x=i=>l+step*(i+.5),y=v=>base-(base-t)*(v-lo)/(hi-lo);
  let out=tx(l,12,shareMode?'Markedsandel (%)':'Mrd. kr','start','class="ma-axis-title"');
  for(let i=0;i<=4;i++){const n=lo+(hi-lo)*i/4;out+=line(l,y(n),right,y(n),'class="ma-gridline"')+tx(l-5,y(n)+4,axisValue(n)+(shareMode?' %':''),'end');}
  list.forEach((r,i)=>{const diff=r.to-r.from,from=y(r.from),to=y(r.to),fill=r.type==='total'?'#4d85a9':diff>=0?'#23906c':'#c65b58';
   out+='<rect x="'+(x(i)-bar/2)+'" y="'+Math.min(from,to)+'" width="'+bar+'" height="'+Math.max(1,Math.abs(to-from))+'" rx="2" fill="'+fill+'"><title>'+esc(r.name+': '+(r.type==='total'?totalValue(r.to):changeValue(diff)))+'</title></rect>';
   if(i<list.length-1&&list[i+1].type!=='total')out+=line(x(i)+bar/2,to,x(i+1)-bar/2,to,'stroke="#a4b5bf" stroke-dasharray="3 3"');
   if(!compact()||list.length<=5)out+=tx(x(i),Math.min(from,to)-5,shareMode?(r.type==='delta'?changeValue(diff):totalValue(r.to)):(r.type==='delta'&&diff>0?'+':'')+axisValue(diff));
   out+=tx(x(i),h-13,r.type==='total'?r.name:String(i),'middle','class="ma-tick"');
  });
  return svg(w,h,shareMode?'Produktbidrag til endring i markedsandel':'Produktbidrag til endring i bestandspremie',out)+'<div class="ma-contributions">'+a.children.map((r,i)=>'<div><span>'+String(i+1)+'. '+esc(r.name)+'</span><strong class="'+tone(r.value)+'">'+esc(changeValue(r.value))+'</strong></div>').join('')+'</div>'+(shareMode?'<div class="ma-share-bridge"><strong>Samlet endring: '+esc(changeValue(a.end-a.start))+'</strong><p class="ma-small">Hvert produktbidrag måles mot hele markedets bestandspremie i valgt produkt/segment. Bidragene, inkludert øvrig, summerer til samlet endring før avrunding.</p></div>':'');
 }
 function priceVolume(s,segment,p,c,tab,previous){
  const rows=D.PRODUCTS.filter(([t,,segs])=>segs.includes(segment)&&D.hasPolicyCount(t,segment)).map(([t,n])=>({t,n,...compare(s,t,segment,p,c,previous)})).filter(r=>num(r.average)||num(r.volume));
  if(!rows.length)return empty('Antall forsikringer eller trafikkforsikringer er ikke tilgjengelig for valgt segment.');
  const max=Math.max(1,...rows.flatMap(r=>[r.growth,r.volumeGrowth,r.averageGrowth]).filter(num).map(Math.abs)),negative=rows.some(r=>[r.growth,r.volumeGrowth,r.averageGrowth].some(v=>num(v)&&v<0)),lo=negative?-max:0,pos=v=>(v-lo)/(max-lo)*100;
  return '<div class="ma-legend"><span><i style="background:#2866a2"></i> Bestandspremievekst</span><span><i style="background:#8db9d3"></i> Antallsvekst (forsikringer)</span><span><i style="background:#87969e"></i> Snittpremievekst</span></div><div class="ma-paired">'+rows.map(r=>'<div data-ma-policy-product="'+r.t+'" class="ma-pair-row'+(r.t===tab?' ma-selected':'')+'"><div class="ma-pair-label"><strong>'+esc(productShort[r.t])+'</strong><span>'+esc(num(r.average)?f(r.average,0)+' kr / '+D.volumeUnit(r.t):'—')+'</span></div><div class="ma-pair-plot">'+[r.growth,r.volumeGrowth,r.averageGrowth].map((v,i)=>'<div class="ma-pair-line"><div class="ma-track'+(negative?' ma-zero':'')+'">'+(num(v)?'<i style="background:'+['#2866a2','#8db9d3','#87969e'][i]+';left:'+Math.min(pos(0),pos(v))+'%;width:'+Math.abs(pos(v)-pos(0))+'%"></i>':'')+'</div><span>'+esc(signed(v))+'</span></div>').join('')+'</div></div>').join('')+'</div>';
 }
 // Product detail: the chosen product/segment only. Counts are never
 // inferred from insured-person totals or insured sums.
 // Same actor order in all three comparison charts, based on current premium.
 function productActors(s,tab,seg,p,c,previous,cohort){
  // Top mode uses the identical land-based company cohort as the overview.
  // Do not let a product-specific ranking replace the selected large actors.
  if(state.display==='top')return cohort.slice();
  const q=comparisonPeriod(p);
  return s.companies.map(name=>({name,now:D.value(s,tab,seg,p,name),before:D.value(previous,tab,seg,q,name)}))
   .filter(r=>(num(r.now)&&r.now>0)||(num(r.before)&&r.before>0)||r.name===c||(r.name===D.OTHER&&(num(r.now)||num(r.before))))
   .sort((a,b)=>(b.now??0)-(a.now??0)).map(r=>r.name);
 }
 function productKpis(a,mk,c,scope,p,eligible){
  const metrics=[['growth','Bestandspremievekst'],...(eligible?[['volumeGrowth','Antallsvekst'],['averageGrowth','Snittpremievekst']]:[])];
  const q=comparisonPeriod(p);
  const row=(name,r,market)=>'<div class="ma-product-kpi-row"><h4>'+esc(short(name))+'</h4><div class="ma-product-kpis" style="--ma-product-cols:'+metrics.length+'">'+metrics.map(([key,label])=>{
   const v=r[key],gap=market?null:D.diff(v,mk[key]);
   return '<div class="ma-kpi" data-ma-product-kpi="'+key+'" data-ma-kpi-company="'+esc(name)+'"'+(num(v)?' data-ma-kpi-value="'+esc(v)+'"':'')+(num(gap)?' data-ma-kpi-gap="'+esc(gap)+'"':'')+'><span>'+esc(label)+'</span><strong class="'+tone(v)+'">'+esc(signed(v))+'</strong><small class="'+(market?'':tone(gap))+'">'+esc(market?'Mot '+q:num(gap)?pp(gap)+' mot markedet':'Mangler sammenlignbart markedstall')+'</small></div>';
  }).join('')+'</div></div>';
  return '<div class="ma-product-summary ma-wide" data-ma-product-summary data-ma-product-comparison="'+esc(state.comparison)+'" data-ma-product-prior="'+esc(q)+'"><div class="ma-product-summary-head"><h3>'+esc(scope+' – vekst og vekstdrivere')+'</h3><p>'+esc(p+' mot '+q+' · '+comparisonLabel())+'</p></div>'+row('*',mk,true)+(c==='*'?'':row(c,a,false))+(eligible?'<p class="ma-small">Snittpremievekst inkluderer endringer i porteføljesammensetningen og er ikke ren prisvekst.</p>':'<p class="ma-small" data-ma-policy-unavailable>Finans Norge rapporterer ikke sammenlignbart antall forsikringer for dette produktet og segmentet. Derfor vises bare bestandspremie og premievekst.</p>')+'</div>';
 }
 // One shared company ordering; each metric uses its own zero-based scale.
 function productMatrix(s,tab,seg,p,c,previous,actors){
  const q=comparisonPeriod(p),eligible=D.hasPolicyCount(tab,seg);
  const definitions=[{key:'premium',label:'Bestandspremie'},...(eligible?[{key:'volume',label:tab===7?'Antall trafikkforsikringer':'Antall forsikringer'},{key:'average',label:'Gjennomsnittspremie'}]:[])];
  const read=(snap,date,name,key)=>{
   const premium=D.value(snap,tab,seg,date,name),count=D.value(snap,tab,seg,date,name,'volume');
   return key==='premium'?premium:key==='volume'?count:num(premium)&&num(count)&&count>0?premium*1000/count:null;
  };
  const rows=actors.filter(name=>name!=='*').map(name=>({name,metrics:Object.fromEntries(definitions.map(({key})=>{
   const now=read(s,p,name,key),before=read(previous,q,name,key);
   return [key,{now,before,growth:D.growth(now,before)}];
  }))}));
  const metrics=definitions.map(def=>{
   const {key}=def,max=Math.max(0,...rows.flatMap(r=>[r.metrics[key].now,r.metrics[key].before]).filter(num));
   const divisor=key==='premium'?(max>=1e6?1e6:max>=1000?1000:1):max>=1000?1000:1;
   const unit=key==='premium'?(divisor===1e6?'mrd. kr':divisor===1000?'mill. kr':'1 000 kr'):key==='volume'?(divisor===1000?'1 000 ':'')+(tab===7?'trafikkforsikringer':'forsikringer'):(divisor===1000?'1 000 kr':'kr')+' / '+D.volumeUnit(tab);
   const format=v=>!num(v)?'—':divisor!==1&&v>0&&v/divisor<.005?'<0,01':D.fmt(v/divisor,divisor===1?0:2);
   const exact=v=>num(v)?(key==='premium'?D.fmt(v*1000,2)+' kr':key==='volume'?D.fmt(v,0):D.fmt(v,2)+' kr'):'—';
   return {...def,max,unit,format,exact};
  });
  if(!metrics.some(m=>state.productSort===m.key+'-growth'||state.productSort===m.key+'-level')){
   state.productSort='premium-growth';state.productSortDirection='desc';
  }
  const [sortKey,sortType]=state.productSort.split('-'),direction=state.productSortDirection;
  const sortValue=r=>r.metrics[sortKey][sortType==='growth'?'growth':'now'];
  rows.sort((a,b)=>{
   const av=sortValue(a),bv=sortValue(b);
   if(num(av)!==num(bv))return num(av)?-1:1;
   return (num(av)&&num(bv)?(direction==='asc'?av-bv:bv-av):0)||short(a.name).localeCompare(short(b.name),'nb');
  });
  const attrs=(key,v)=>num(v)?' data-'+key+'="'+esc(v)+'"':'';
  const button=(m,type,label)=>{
   const key=m.key+'-'+type,active=state.productSort===key;
   return '<button type="button" class="ma-matrix-sort'+(active?' is-active':'')+'" data-ma-product-sort="'+key+'" aria-pressed="'+active+'" aria-label="'+esc('Sorter etter '+m.label.toLowerCase()+' – '+label.toLowerCase())+'" onclick="FBMarketAnalysis.sortProduct(\''+key+'\')">'+esc(label)+(active?' <span aria-hidden="true">'+(direction==='asc'?'↑':'↓')+'</span>':'')+'</button>';
  };
  const sortMetric=metrics.find(m=>m.key===sortKey);
  const legend='<div class="ma-matrix-legend"><div class="ma-legend"><span><i class="ma-prior"></i>'+esc(q)+'</span><span><i class="ma-current"></i>'+esc(p)+'</span></div><span class="ma-matrix-sort-status" aria-live="polite">Sortert etter '+esc(sortMetric.label.toLowerCase()+' – '+(sortType==='growth'?'vekst':'nivå')+' · '+(direction==='asc'?'lavest først':'høyest først'))+'</span></div>';
  if(!rows.length)return legend+empty('Ingen selskapsverdier for valgt omfang.');
  const pair=(m,v,kind)=>'<div class="ma-matrix-pair"><div class="ma-pair-track">'+(num(v)?'<i class="'+(kind==='prior'?'ma-prior':'ma-current')+'" style="width:'+100*v/(m.max||1)+'%" data-ma-product-column="'+kind+'" data-ma-product-value="'+esc(v)+'" aria-hidden="true"></i>':'')+'</div><span>'+esc(m.format(v))+'</span></div>';
  const cells=rows.map(r=>'<tr data-ma-product-row="'+esc(r.name)+'"'+(r.name===c?' class="ma-matrix-selected"':'')+'><th scope="row">'+esc(short(r.name))+'</th>'+metrics.map(m=>{
   const {now,before,growth}=r.metrics[m.key],tip=short(r.name)+' · '+m.label+'\n'+q+': '+m.exact(before)+'\n'+p+': '+m.exact(now)+'\nVekst: '+signed(growth);
   return '<td data-ma-product-metric="'+m.key+'" data-ma-company-metric="'+esc(r.name)+'"'+attrs('ma-product-growth',growth)+' data-ma-tip="'+esc(tip)+'" tabindex="0" aria-label="'+esc(tip.replace(/\n/g,' · '))+'"><div class="ma-matrix-growth '+tone(growth)+'">'+esc(signed(growth))+'</div>'+pair(m,before,'prior')+pair(m,now,'current')+'</td>';
  }).join('')+'</tr>').join('');
  const head='<thead><tr><th scope="col">Selskap</th>'+metrics.map(m=>'<th scope="col" data-ma-product-scale="'+esc(m.max)+'" data-ma-metric-header="'+m.key+'" aria-sort="'+(m.key===sortKey?(direction==='asc'?'ascending':'descending'):'none')+'"><span class="ma-matrix-title">'+esc(m.label)+'</span><small>'+esc(m.unit)+'</small><div class="ma-matrix-sort-buttons">'+button(m,'level','Nivå')+button(m,'growth','Vekst')+'</div></th>').join('')+'</tr></thead>';
  const table='<div class="ma-matrix-scroll" tabindex="0" role="region" aria-label="Selskapsoversikt, rull horisontalt ved behov"><table class="ma-product-matrix'+(eligible?'':' ma-matrix-one')+'" data-ma-product-matrix data-sort-key="'+esc(state.productSort)+'" data-sort-direction="'+esc(direction)+'">'+head+'<tbody>'+cells+'</tbody></table></div>';
  return legend+table;
 }
 function sortProduct(key){
  if(!/^(premium|volume|average)-(level|growth)$/.test(key))return;
  if(!key.startsWith('premium-')&&!D.hasPolicyCount(state.tab,state.productSegment))return;
  hideTip();
  if(state.productSort===key)state.productSortDirection=state.productSortDirection==='desc'?'asc':'desc';
  else{state.productSort=key;state.productSortDirection='desc';}
  if(typeof root.show==='function'){
   const scroller=document.querySelector('.ma-matrix-scroll'),left=scroller?.scrollLeft||0;
   root.show('market',true);
   const next=document.querySelector('.ma-matrix-scroll');if(next)next.scrollLeft=left;
   document.querySelector('[data-ma-product-sort="'+key+'"]')?.focus({preventScroll:true});
  }
 }
 function driverHistory(analysis,tab,seg,p){
  if(!D.hasPolicyCount(tab,seg))return empty('Veksten kan ikke deles i antall og snittpremie uten rapportert forsikringsantall for dette produktet og segmentet.');
  const periods=timePoints(analysis,p);
  const points=periods.map(q=>{const prior=comparisonPeriod(q);return {p:q,prior,d:D.growthDrivers(D.snapshot(analysis,q),tab,seg,q,'*',D.snapshot(analysis,prior),prior)};});
  const valid=points.filter(r=>r.d);if(!valid.length)return empty('Mangler sammenlignbart antall og bestandspremie.');
  const dim=historyDimensions(280,periods),{h,l,r,t,b}=dim,w=dim.w,right=w-r,base=h-b;
  const vals=valid.flatMap(({d})=>[d.total,d.volume,d.averageContribution,Math.min(0,d.volume)+Math.min(0,d.averageContribution),Math.max(0,d.volume)+Math.max(0,d.averageContribution)]);
  const lo=Math.floor(Math.min(0,...vals)/5)*5,hi=Math.max(lo+5,Math.ceil(Math.max(1,...vals)/5)*5);
  const y=v=>base-(base-t)*(v-lo)/(hi-lo),step=(right-l)/points.length,x=i=>l+step*(i+.5),bar=Math.min(20,step*.72);
  let out=tx(l,12,'Vekst (%) / bidrag (pp)','start','class="ma-axis-title"');
  for(let i=0;i<=4;i++){const v=lo+(hi-lo)*i/4;out+=line(l,y(v),right,y(v),'class="ma-gridline"')+tx(l-5,y(v)+4,f(v,1),'end');}
  out+=line(l,y(0),right,y(0),'stroke="#9aabb6"');
  let path='',connected=false;
  points.forEach(({p,d},i)=>{
   if(!d){connected=false;return;}
   let pos=0,neg=0;
   for(const [label,v,color] of [['Antallsbidrag',d.volume,'#8db9d3'],['Snittpremiebidrag',d.averageContribution,'#b9bec0']]){
    const from=v>=0?pos:neg,to=from+v;if(v>=0)pos=to;else neg=to;
    out+='<rect x="'+(x(i)-bar/2)+'" y="'+Math.min(y(from),y(to))+'" width="'+bar+'" height="'+Math.abs(y(to)-y(from))+'" fill="'+color+'"><title>'+esc(p+' · '+label+': '+pp(v))+'</title></rect>';
   }
   path+=(connected?' L':' M')+x(i)+' '+y(d.total);connected=true;
  });
  out+='<path d="'+path+'" fill="none" stroke="#146f76" stroke-width="2.5"/>';
  points.forEach(({p,prior,d},i)=>{
   if(!d)return;
   out+='<circle cx="'+x(i)+'" cy="'+y(d.total)+'" r="3" fill="#146f76"/>';
   const tip=p+' mot '+prior+'\nAntallsbidrag: '+pp(d.volume)+'\nSnittpremiebidrag: '+pp(d.averageContribution)+'\nSamlet bestandspremievekst: '+signed(d.total)+'\nSnittpremievekst: '+signed(d.average);
   // Full quarter hit area, including very small or zero-height contributions.
   out+='<rect x="'+(x(i)-step/2+1)+'" y="'+t+'" width="'+(step-2)+'" height="'+(base-t)+'" fill="transparent" tabindex="0" data-ma-driver-quarter="'+esc(p)+'" data-ma-driver-reference="'+esc(prior)+'" data-ma-driver-volume="'+esc(d.volume)+'" data-ma-driver-average="'+esc(d.averageContribution)+'" data-ma-driver-total="'+esc(d.total)+'" data-ma-tip="'+esc(tip)+'" aria-label="'+esc(tip.replace(/\n/g,' · '))+'"/>';
  });
  out+=periodTicks(periods,x,h-13);
  return historyPlot(w,h,'Historisk vekst fordelt på antall og snittpremiebidrag',out,periods)+'<div class="ma-legend"><span><i style="background:#8db9d3"></i> Antallsbidrag (pp)</span><span><i style="background:#b9bec0"></i> Snittpremiebidrag (pp)</span><span><i style="background:#146f76"></i> Bestandspremievekst</span></div><p class="ma-small">Bidragene summerer til veksten. Snittpremiebidraget inkluderer samspillet mellom antall og snittpremie; ikke ren prisvekst.</p><details class="ma-details"><summary>Se verdier</summary><div class="ma-scroll"><table><thead><tr><th>Kvartal</th><th>Bestandspremievekst</th><th>Antallsvekst</th><th>Snittpremievekst</th><th>Snittpremiebidrag</th></tr></thead><tbody>'+points.map(r=>'<tr><th>'+esc(r.p)+'</th><td>'+esc(signed(r.d?.total))+'</td><td>'+esc(signed(r.d?.volume))+'</td><td>'+esc(signed(r.d?.average))+'</td><td>'+esc(pp(r.d?.averageContribution))+'</td></tr>').join('')+'</tbody></table></div></details>';
 }
 function html(analysis){
  hideTip();
  if(!analysis)return '<div class="top"><div><div class="eyebrow">MARKEDSANALYSE</div><h1>Markedsandeler</h1></div></div><div class="panel">'+empty('Ingen komplett premiestatistikk er importert.')+'<button class="ma-import" onclick="openMarketAdmin()">Importer Excel</button></div>';
  try{D.validate(analysis);}catch(e){return '<section class="panel">'+empty('Markedsstatistikken kan ikke vises: '+e.message)+'</section>';}
  const periods=D.available(analysis);if(!periods.length)return '<div class="panel">'+empty('Ingen validerte observasjoner fra Q1 2018.')+'</div>';
  const p=periods.includes(state.period)?state.period:periods.at(-1),source=sourceFor(analysis,p),tab=5,product=D.product(tab),mode=state.comparison;
  const productTab=D.product(state.tab)?state.tab:5,chosenProduct=D.product(productTab);
  const members=state.display==='grouped'?D.otherMembers(source,p):[],s=D.groupedSnapshot(source,members);
  const q=D.comparisonPeriod(p,mode),priorSource=sourceFor(analysis,q),previous=priorSource?D.groupedSnapshot(priorSource,members):null;
  const segment=product[2].includes(state.segment)?state.segment:'T';state.segment=segment;state.tab=productTab;
  const productSegment=chosenProduct[2].includes(state.productSegment)?state.productSegment:chosenProduct[2].includes(segment)?segment:'T';state.productSegment=productSegment;
  const selected=source.mergerMap?.[state.company]||state.company;
  const company=members.includes(selected)?D.OTHER:selected==='*'||s.companies.includes(selected)?selected:'*';state.company=company;
  const historical=historySeries(analysis,s,tab,segment,p,company);
  const a=compare(s,tab,segment,p,company,previous),mk=compare(s,tab,segment,p,'*',previous),scope=product[1]+' · '+D.SEGMENTS[segment],subject=short(company);
  const pa=D.compare(s,productTab,productSegment,p,company,previous,q),pmk=D.compare(s,productTab,productSegment,p,'*',previous,q);
  const productScope=chosenProduct[1]+' · '+D.SEGMENTS[productSegment],productFocus=subject+' · '+productScope,productMarketFocus='Hele markedet · '+productScope,productByCompany='Selskaper og hele markedet · '+productScope+' · Valgt: '+subject,productAcross=subject+' · Alle relevante produkter · '+D.SEGMENTS[productSegment];
  const policyEligible=D.hasPolicyCount(productTab,productSegment),metricActors=productActors(s,productTab,productSegment,p,company,previous,historical.companies);
  const focus=subject+' · '+scope,marketFocus='Hele markedet · '+scope,marketAcross='Hele markedet · Alle relevante produkter · '+D.SEGMENTS[segment],companyAcross=subject+' · Alle relevante produkter · '+D.SEGMENTS[segment],byCompany='Selskaper og hele markedet · '+scope+' · Valgt: '+subject;
  const periodText=p+' mot '+q+' · '+comparisonLabel(),historyText=historyRangeText(analysis,p)+' · '+comparisonLabel();
  const displayControl=select('display','Selskapsvisning',[['top','Største aktører'],['grouped','Grupper under 2 %'],['all','Alle selskaper']],state.display)+select('history','Historikk',[['recent','Siste 12 datapunkter'],['all','Hele historikken']],state.history)+select('comparison','Sammenlign med',[['yoy','Samme kvartal i fjor'],['qoq','Forrige kvartal']],state.comparison)+select('mergers','Selskapsomfang',[['reported','Rapportert historikk'],['adjusted','Fusjonsjustert historikk']],state.mergers);
  const controls=select('period','Periode',periods.slice().reverse().map(x=>[x,x]),p)+select('segment','Segment',[...product[2]].map(k=>[k,D.SEGMENTS[k]]),segment)+select('company','Selskap',[['*','Hele markedet'],...s.companies.slice().sort((a,b)=>short(a).localeCompare(short(b),'nb')).map(c=>[c,short(c)])],company);
  const productControls='<div class="ma-product-filters ma-wide">'+select('tab','Produkt',D.PRODUCTS.map(([t,n])=>[t,n]),productTab)+select('productSegment','Produktsegment',[...chosenProduct[2]].map(k=>[k,D.SEGMENTS[k]]),productSegment)+'</div>';
  const metric=(label,value,sub,cls='')=>'<div class="ma-kpi"><span>'+esc(label)+'</span><strong class="'+cls+'">'+esc(value)+'</strong><small>'+esc(sub)+'</small></div>';
  let cards=metric('Bestandspremie i markedet',mrd(mk.premium),scope)+metric('Markedets bestandspremievekst',signed(mk.growth),'Mot '+comparisonPeriod(p),tone(mk.growth));
  if(company!=='*')cards+=metric('Markedsandel · '+subject,pct(a.share),pp(a.shareChange)+' mot '+comparisonPeriod(p))+metric('Bestandspremievekst · '+subject,signed(a.growth),num(a.growth)&&num(a.marketGrowth)?pp(a.growth-a.marketGrowth)+' mot markedet':'Ingen sammenlignbar vekst',tone(a.growth));
  else cards+=metric('Bestandspremieendring',mil(mk.change),'Mot '+comparisonPeriod(p))+metric('Aktører',String(source.companies.filter(c=>num(D.share(source,tab,segment,p,c))).length),'Med rapportert premieandel');
  return '<div id="market-analysis" data-period="'+esc(p)+'" data-product="'+tab+'" data-segment="'+segment+'" data-selected-product="'+productTab+'" data-product-segment="'+productSegment+'" data-company-display="'+state.display+'" data-history-range="'+state.history+'" data-comparison="'+state.comparison+'" data-comparison-period="'+esc(q)+'" data-merger-mode="'+state.mergers+'"><div class="top ma-top"><div><div class="eyebrow">MARKEDSANALYSE · NORGE</div><h1>Markedsandeler</h1><p>'+esc(scope+' · '+p)+'</p></div><div class="ma-source-status"><strong>Finans Norge</strong><span>Sist publiserte kvartal: '+esc(periods.at(-1))+'</span></div><button type="button" class="ma-import" onclick="openMarketAdmin()">Importer Excel</button></div>'+
   '<div class="ma-filters">'+controls+displayControl+'<button type="button" class="ma-reset" onclick="FBMarketAnalysis.reset()">Nullstill valg</button>'+(members.length?'<details class="ma-group-info"><summary>Andre · '+members.length+' selskaper</summary><p>Under 2 % av landbasert forsikring totalt i '+esc(p)+'. Samme gruppe i alle sammenligninger.</p><p>'+members.map(n=>esc(short(n))).join(' · ')+'</p></details>':'')+'</div><div class="ma-comparison-info"><strong>'+esc(p+' mot '+q+' · '+comparisonLabel())+'</strong>'+(previous?'':'<p>Mangler data for '+esc(q)+'. Endringer vises som — frem til dette kvartalet er importert.</p>')+'<details><summary>Kilder til valgt sammenligning</summary><p>'+esc(p+' – '+source.period+': '+source.source_filename)+'</p><p>'+esc(q+' – '+(priorSource?priorSource.period+': '+priorSource.source_filename:'Ikke importert'))+'</p></details><p>'+esc(state.mergers==='adjusted'?'Fusjonsjustert selskapsomfang · Fremtind, Tryg og Storebrand. DNB Liv og ERGO holdes separat.':'Rapportert selskapsomfang i nyeste gyldige kilde · vekst kan omfatte fusjoner.')+'</p>'+(state.mergers==='adjusted'?'<details><summary>Selskapsavgrensning i sammenligningen</summary>'+[p,...(source.mergerNotes||[]),q,...(priorSource?.mergerNotes||[])].map(n=>'<p>'+esc(n)+'</p>').join('')+'</details>':'')+'</div><div class="ma-kpis">'+cards+'</div>'+
   sec(1,'Markedsoversikt','Hvor står vi, og hvordan utvikler konkurransebildet seg?',
    card('shares','Markedsandeler',p+' · %',rank(s,tab,segment,p,company,historical.companies),false,byCompany)+
    card('change','Endring i markedsandeler',periodText+' · prosentpoeng (pp)',changes(s,tab,segment,p,company,previous,historical.companies),false,byCompany)+
    card('history','Historisk utvikling',historyRangeText(analysis,p)+' · Markedsandel (%) · '+(state.mergers==='adjusted'?'Fusjonsjustert':'Rapportert'),history(s,company,historical),true,byCompany)+
    card('history-bars','Historisk utvikling – '+subject,historyRangeText(analysis,p)+' · Markedsandel (%) / bestandspremie · '+comparisonLabel()+' · '+(state.mergers==='adjusted'?'Fusjonsjustert':'Rapportert'),historyBars(analysis,tab,segment,p,company,members,company==='*'?'#2376a5':colorFor(s,company),mode),true,focus)+
    card('market-growth','Markedets bestandspremieutvikling',historyText+' · mrd. kr / %',marketHistory(analysis,tab,segment,p,mode),false,marketFocus)+
    card('market-products',(['I','K'].includes(segment)?'Bestandspremieutvikling per personprodukt':'Bestandspremieutvikling per hovedprodukt'),periodText+' · mrd. kr / %',marketComparison(s,segment,p,previous),false,marketAcross))+
   sec(2,'Konkurranse- og vekstanalyse','Hvem vokser raskere enn markedet, og i hvilke produkter?',
    card('growth-compare','Bestandspremieutvikling mot markedet',periodText+' · vekst (%) / differanse (pp)',company==='*'?empty('Velg et selskap for å sammenligne veksten med markedet.'):compareGrowth(s,segment,p,company,tab,previous),false,companyAcross)+
    card('heatmap','Markedsandeler per produkt',p+' · %',heatmap(s,segment,p,company,tab,historical.companies),false,'Selskaper · Alle relevante produkter · '+D.SEGMENTS[segment]+' · Valgt: '+subject))+
   sec(3,'Drivere og strategiske muligheter','Bidrag fra hovedproduktene.',
    card('waterfall','Produktbidrag til bestandspremieutvikling',periodText+' · mrd. kr',waterfall(s,tab,segment,p,company,previous),false,focus)+
    card('share-waterfall','Produktbidrag til markedsandelsutvikling',periodText+' · andel (%) / bidrag (pp)',waterfall(s,tab,segment,p,company,previous,true),false,focus))+
   sec(4,'Produktutvikling','Velg produkt og segment. Periode, selskap og sammenligning følger valgene øverst.',
    productControls+productKpis(pa,pmk,company,productScope,p,policyEligible)+
    card('company-product-matrix','Produktutvikling per selskap',periodText,productMatrix(s,productTab,productSegment,p,company,previous,metricActors),true,productScope)+
    (policyEligible?card('driver-history','Historisk bestandspremievekst – antalls- og snittpremiebidrag',historyText+' · vekst (%) / bidrag (pp)',driverHistory(analysis,productTab,productSegment,p),true,productMarketFocus):'')+
    card('price-volume','Bestandspremieutvikling, antallsvekst og snittpremieutvikling',periodText+' · vekst (%)',priceVolume(s,productSegment,p,company,productTab,previous),true,productAcross)+
    (productTab!==5||productSegment!==segment?card('product-history-bars','Historisk produktutvikling – '+subject,historyText+' · Markedsandel (%) / bestandspremie',historyBars(analysis,productTab,productSegment,p,company,members,company==='*'?'#2376a5':colorFor(s,company),mode),true,productFocus):''))+'</div>';
 }
 function selectField(key,value){
  hideTip();
  if(key==='tab'){
   const product=D.product(Number(value));if(!product)return;
   state.tab=product[0];if(!product[2].includes(state.productSegment))state.productSegment=product[2].includes(state.segment)?state.segment:'T';
  }else if(key==='segment'&&'TPB'.includes(value)){
   state.segment=value;state.productSegment=D.product(state.tab)[2].includes(value)?value:'T';
  }else if(key==='productSegment'&&D.product(state.tab)[2].includes(value))state.productSegment=value;
  else if(['period','company'].includes(key))state[key]=value;else if(key==='display'&&['grouped','top','all'].includes(value))state.display=value;else if(key==='history'&&['recent','all'].includes(value))state.history=value;else if(key==='comparison'&&['yoy','qoq'].includes(value))state.comparison=value;else if(key==='mergers'&&['reported','adjusted'].includes(value))state.mergers=value;
  if(typeof root.show==='function')root.show('market',true);
 }
 function reset(){hideTip();Object.assign(state,{period:null,tab:5,segment:'T',productSegment:'T',company:'Fremtind',display:'top',history:'all',comparison:'yoy',mergers:'adjusted',productSort:'premium-growth',productSortDirection:'desc'});if(typeof root.show==='function')root.show('market',true);}
 function methodology(analysis){
  const docs=(analysis?.snapshots||[]).map(s=>'<li><strong>'+esc(s.period)+'</strong> · '+esc(s.source_filename)+' · '+s.companies.length+' aktører · '+esc(s.periods.join(', '))+'<br><small>SHA-256: '+esc(s.source_sha256)+'</small>'+(s.source_notes?.length?'<ul>'+s.source_notes.map(n=>'<li>'+esc(n)+'</li>').join('')+'</ul>':'')+'</li>').join('');
  return '<div class="panel"><h2>Markedsandeler – Finans Norge, metode og import</h2><p>Markedsanalysen bygger på Tab5–16 i Finans Norges premiestatistikk. Markedet er I ALT i hver tabell; alle aktører inkluderes. Tab3 brukes kun som aggregert referanse for personmarkedets PM/BM. Ved avvik mot Tab9-total utelates den motstridende PM/BM-referansen for den aktuelle perioden, med kildemerknad. Tab7, Tab11 og Tab16 har kun total. Individuell/kollektiv er egne segmenter og omklassifiseres ikke til PM/BM.</p><p>Bestandspremie er rapportert i 1 000 kroner, omregnet til mill. og mrd. kroner i grafene. Markedsandel = bestandspremie / I ALT. En eksplisitt tom andel eller tankestrek ved positivt, avstemt bestand gir en beregnet andel og kildemerknad, ikke en rapportert andel. Korrekt avrunding til én desimal dokumenteres; andre numeriske avvik avvises. Eldre kolonneoverskrifter kan stå én kolonne til høyre. Bestandspremier med desimaler beholdes; antall må være heltall. Rapportert historikk beholder kildens selskapsomfang. Fusjonsjustert historikk er en separat analytisk visning: Fremtind omfatter SpareBank 1/DNB Forsikring før 2019, separat Fremtind-personrisiko der kilden deler den opp, og Eika før Q4 2024. Tryg inkluderer separat Codan før Q2 2022. Storebrand inkluderer separat Danica i historiske kilder uten dobbelttelling, og Frendes dokumenterte navneendring kobles. ERGO er separat; utskilt helseportefølje markeres som omfangsendring fra Q3 2024 i de nyeste kildene. En historisk DNB-rad som senere er omdøpt, inngår kun i 2018 når alle premie- og antallsverdier er identiske med den opprinnelige DNB Forsikring-raden. DNB Liv etter 2018 er eget selskap. Positive restbestander etter fusjon eller uklart omfang sperrer den justerte serien, ikke originalen. Tankestrek ved null premie beholdes som manglende rapportert andel; eksplisitt null premie kan inngå som null i endringsberegningen. Velg «Samme kvartal i fjor» (standard) eller «Forrige kvartal». Endringer beregnes fra nyeste tilgjengelige kilde for hvert av de to kvartalene, også på tvers av Excel-filer. Forrige kvartal er alltid umiddelbart foregående kalenderkvartal (Q1 mot Q4 året før). Mangler en periode eller en aktør i den valgte kilden, vises ingen sammenlignbar endring. Kvartalsvekst er ikke annualisert eller sesongjustert. Historikken viser samme kvartal på tvers av år ved år/år og alle tilgjengelige kvartaler ved kvartal/kvartal, fra 2018 frem til valgt periode. Ingen kvartaler estimeres. Historiske sammenligningskolonner med dokumentert kildeavvik sperres i den aktuelle originalen; nyeste avstemte hele observasjon velges. Hele historikken, største aktører og fusjonsjustert selskapsomfang er standard; Fremtind er standard selskap. Markedsoversikten er alltid landbasert i alt for valgt segment. Produkt og produktsegment velges i Produktutvikling, uten å endre markedsoversikten. Frende vises i den landbaserte historikken når kildedata finnes. Velg siste 12 datapunkter ved behov. Ved kvartal/kvartal vises to desimaler; beregninger bruker uavrundede tall. Eldre komplette Excel-filer utvider historikken uten å erstatte nyeste markedsandelskort eller deres kildemetadata. Ved overlapp brukes alltid filen med nyeste rapportkvartal som inneholder observasjonen, uavhengig av importrekkefølge. Hele kvartalsobservasjonen kommer fra samme kilde; eldre enkeltverdier fyller ikke hull i nyere data.</p><p>Selskapsvisning: «Grupper under 2 %» samler aktører med uavrundet total markedsandel under 2 % i Tab5 (landbasert forsikring i alt) i valgt periode. Samme selskapsgruppe brukes på tvers av produkter og segmenter i sammenligninger. Andre vises ikke i historikkgrafen for markedsandeler, men inngår i øvrige gruppeberegninger. Eksakt 2 % beholdes separat. Bestandspremier og antall summeres før andeler, vekst og snittpremier beregnes. Markedstotalen er uendret. Mangler et medlem i en eldre kilde, vises ikke et ufullstendig historisk gruppetall. Velg «Alle selskaper» for å se aktørene enkeltvis.</p><p>Produktbidrag summerer direkte underprodukter og viser resterende bestandspremieendring separat, uten dobbelttelling. Markedsandelsbidrag beregnes som endringen i hvert underprodukts bestandspremie dividert med samme overordnede markedstotal i hver periode, ganger 100. Bidragene i prosentpoeng inklusive øvrig/ikke fordelt avstemmes mot samlet markedsandelsendring. Underproduktenes egne markedsandeler summeres ikke. I PM/BM inngår person i ikke-fordelt bidrag fordi selskapsfordelingen er individuell/kollektiv. Bestandspremieutvikling er endringen i samlet bestandspremie, mens snittpremieutvikling er endringen i bestandspremie per forsikring eller trafikkforsikring. Snittpremie = bestandspremie × 1 000 / antall forsikringer eller trafikkforsikringer. Antall forsikrede (Tab9–14) er ikke antall forsikringer; disse produktene inngår derfor ikke i grafen for snittpremie og antallsvekst. Tallene beholdes i kildegrunnlaget og bestandspremieanalysen. Snittpremievekst inkluderer endringer i produkt- og risikomiks, og er ikke ren prisvekst. Tab8 næring har forsikringssum, ikke antall; snittpremie vises derfor kun i PM. Produktutvikling viser bestandspremie, antall og gjennomsnittspremie i en felles selskapsoversikt med sortering på nivå og vekst, mens markedets vekst står i nøkkeltallene. Historisk vekst deles i antallsbidrag og snittpremiebidrag; sistnevnte inkluderer samspillet og er ikke ren prisvekst. Manglende kildeserier vises ikke som null.</p><p>Last opp komplett Excel-fil via Oppdater markedsandeler, forhåndsvis og last ned market_shares.json. Importen kontrollerer alle tabeller, perioder, summer og rapporterte markedsandeler; historiske snapshots beholdes. Ved flere historiske filer: forhåndsvis hver fil før neste import. Åpne administrasjonen igjen og last ned samlet JSON uten å endre feltene. Publiser JSON-filen i data-mappen etter kontroll. Eldre manuelle eller rene Tab5-oppdateringer kan ikke erstatte gjeldende periode. Manuelle markedsandeler erstatter ikke kildebaserte produktdata.</p>'+(docs?'<h3>Importert grunnlag</h3><ul>'+docs+'</ul>':'')+'</div>';
 }
 // Delegated tooltips. Focus-triggered scrolling must reposition, not dismiss.
 let hoverTip=null,activeTip=null;
 function hideTip(){
  if(activeTip?.el.getAttribute('aria-describedby')==='ma-hover-tooltip')activeTip.el.removeAttribute('aria-describedby');
  activeTip=null;if(hoverTip)hoverTip.hidden=true;
 }
 function nearestLinePoint(chart,event){
  const svg=chart.querySelector('svg'),matrix=svg?.getScreenCTM();if(!matrix)return null;
  const pt=svg.createSVGPoint();pt.x=event.clientX;pt.y=event.clientY;const pos=pt.matrixTransform(matrix.inverse());
  const groups=new Map();
  for(const el of svg.querySelectorAll('[data-ma-line-point]')){
   const name=el.dataset.maLinePoint;if(!groups.has(name))groups.set(name,[]);
   groups.get(name).push({el,x:Number(el.getAttribute('cx')),y:Number(el.getAttribute('cy')),i:Number(el.dataset.maLineIndex)});
  }
  let best=null,dist=12;
  const candidate=(p,d)=>{if(d<dist){dist=d;best=p.el;}};
  for(const points of groups.values()){
   for(let i=0;i<points.length;i++){
    const a=points[i];candidate(a,Math.hypot(pos.x-a.x,pos.y-a.y));
    const b=points[i+1];if(!b||b.i!==a.i+1)continue;
    const dx=b.x-a.x,dy=b.y-a.y,len=dx*dx+dy*dy;if(!len)continue;
    const t=Math.max(0,Math.min(1,((pos.x-a.x)*dx+(pos.y-a.y)*dy)/len));
    candidate(t<.5?a:b,Math.hypot(pos.x-a.x-t*dx,pos.y-a.y-t*dy));
   }
  }
  return best;
 }
 function positionTip(){
  if(!activeTip||!hoverTip)return;
  const {el,kind,x:mouseX,y:mouseY}=activeTip;
  if(!el.isConnected){hideTip();return;}
  const rect=el.getBoundingClientRect(),vw=document.documentElement.clientWidth,vh=document.documentElement.clientHeight;
  if(kind!=='pointer'&&(rect.bottom<0||rect.top>vh||rect.right<0||rect.left>vw)){hoverTip.hidden=true;return;}
  const x=kind==='pointer'?mouseX:rect.left+rect.width/2,y=kind==='pointer'?mouseY:rect.top;
  hoverTip.hidden=false;
  const box=hoverTip.getBoundingClientRect();
  hoverTip.style.left=Math.max(8,Math.min(x+14,vw-box.width-8))+'px';
  hoverTip.style.top=Math.max(8,Math.min(vh-box.height-8,y+14+box.height<=vh-8?y+14:y-box.height-12))+'px';
 }
 function showTip(el,event,kind){
  if(!el||!el.dataset.maTip){hideTip();return;}
  if(activeTip?.el!==el)hideTip();
  if(!hoverTip){hoverTip=document.createElement('div');hoverTip.className='ma-hover-tooltip';hoverTip.setAttribute('role','tooltip');hoverTip.id='ma-hover-tooltip';document.body.appendChild(hoverTip);}
  activeTip={el,kind,x:event.clientX,y:event.clientY};
  hoverTip.textContent=el.dataset.maTip;
  if(kind==='focus')el.setAttribute('aria-describedby','ma-hover-tooltip');
  positionTip();
 }
 function hoverTarget(event){
  const target=event.target;if(!target?.closest)return null;
  const direct=target.closest('[data-ma-tip]');if(direct)return direct;
  const chart=target.closest('[data-ma-line-hover]');return chart?nearestLinePoint(chart,event):null;
 }
 if(typeof document!=='undefined'&&document.addEventListener){
  document.addEventListener('pointermove',e=>{if(e.pointerType==='touch')return;const target=hoverTarget(e);if(target)showTip(target,e,'pointer');else if(activeTip?.kind!=='focus')hideTip();});
  document.addEventListener('pointerdown',e=>{if(e.pointerType!=='mouse'){const target=hoverTarget(e);if(target)showTip(target,e,'touch');else hideTip();}});
  document.addEventListener('focusin',e=>{const target=e.target?.closest?.('[data-ma-tip]');if(target)showTip(target,e,'focus');else hideTip();});
  document.addEventListener('focusout',e=>{if(activeTip?.el===e.target&&activeTip.kind==='focus')hideTip();});
  document.addEventListener('pointerout',e=>{if(!e.relatedTarget&&activeTip?.kind==='pointer')hideTip();});
  document.addEventListener('scroll',()=>{if(activeTip?.kind==='touch'||activeTip?.kind==='focus'&&document.activeElement===activeTip.el)positionTip();else hideTip();},true);
  document.addEventListener('keydown',e=>{if(e.key==='Escape')hideTip();});
  root.addEventListener?.('resize',()=>{if(activeTip&&activeTip.kind!=='pointer')positionTip();else hideTip();});
 }
 root.FBMarketAnalysis={html,select:selectField,sortProduct,reset,methodology};
 if(typeof matchMedia==='function')matchMedia('(max-width:700px)').addEventListener('change',()=>{if(typeof root.show==='function'&&document.getElementById('market-analysis'))root.show('market',true);});
})(typeof window==='object'?window:globalThis);