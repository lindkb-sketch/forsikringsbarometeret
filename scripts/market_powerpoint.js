/* Export the actual dashboard charts and comparison table to a widescreen .pptx.
   No recalculation or data fetch: selection, periods, rounding and missing values
   are taken from the same rendered snapshot as the web page. */
(function(root){
 'use strict';
 const doc=root.document;
 if(!doc)return;
 const LIBRARIES=[
  ['html2canvas','https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js'],
  ['PptxGenJS','https://cdn.jsdelivr.net/npm/pptxgenjs@3.12.0/dist/pptxgen.bundle.js']
 ];
 const loads=new Map();
 function library(symbol,url){
  if(typeof root[symbol]==='function')return Promise.resolve(root[symbol]);
  if(loads.has(symbol))return loads.get(symbol);
  const promise=new Promise((resolve,reject)=>{
   const script=doc.createElement('script');
   script.src=url;script.async=true;
   let timer;
   const fail=()=>{root.clearTimeout(timer);script.remove();reject(Error('Kunne ikke laste PowerPoint-biblioteket '+symbol+'. Kontroller nettforbindelsen og prøv igjen.'));};
   script.onload=()=>{root.clearTimeout(timer);if(typeof root[symbol]==='function')resolve(root[symbol]);else fail();};
   script.onerror=fail;
   timer=root.setTimeout(fail,20000);
   doc.head.append(script);
  }).catch(error=>{loads.delete(symbol);throw error;});
  loads.set(symbol,promise);
  return promise;
 }
 const read=(node,selector)=>node.querySelector(selector)?.textContent.trim()||'';
 function analysisSnapshot(view){
  const filters={};
  view.querySelectorAll('[data-ma-filter]').forEach(select=>{
   filters[select.dataset.maFilter]=select.selectedOptions[0]?.textContent.trim()||'';
  });
  const exportView=root.FBMarketAnalysis?.exportCards();
  if(!exportView)throw Error('Markedsanalysen er ikke klar for eksport.');
  const rendered=new Map(Array.from(exportView.querySelectorAll('[data-ma-chart]')).map(card=>[card.dataset.maChart,card]));
  const cards=Array.from(view.querySelectorAll('[data-ma-chart]')).map(card=>{
   const directEmpty=Array.from(card.children).find(e=>e.classList.contains('ma-empty'));
   const hasGraph=Boolean(card.querySelector('svg,.ma-bars,.ma-paired,.ma-heatmap,.ma-product-market,.ma-contributions,.ma-inline'));
   return {
    id:card.dataset.maChart,title:read(card,'header h3'),context:read(card,'.ma-chart-context'),
    period:read(card,'.ma-chart-period'),section:read(card.closest('.ma-section')||card,'.ma-section-head h2'),
    unavailable:directEmpty&&!hasGraph?directEmpty.textContent.trim():'',
    card:(rendered.get(card.dataset.maChart)||card).cloneNode(true)
   };
  });
  return {kind:'analysis',label:'Markedsanalyse',name:'Markedsandeler',filters,cards,period:view.dataset.period||filters.period||'',
   summary:[filters.company,view.dataset.period||filters.period,'Segment: '+filters.segment,'Sammenligning: '+filters.comparison,'Produkt: '+filters.tab+' / '+filters.productSegment,'Produktsammenligning: '+filters.productComparison,filters.mergers,filters.display,filters.history].filter(Boolean).join(' · '),
   source:'Finans Norge · Forsikringsbarometeret'};
 }
 // These adapters only copy the currently displayed data. Scope, periods,
 // company choices, omitted series and arrows are never recalculated.
 function overviewSnapshot(view){
  const main=view.querySelector('#market-overview'),period=main?.dataset.period||'';
  const selected=key=>main?read(main,'[data-mo-'+key+'][aria-pressed="true"]'):'';
  if(!main||!period)throw Error('Markedsoversikten er ikke klar for eksport.');
  const scope=[selected('scope'),selected('market'),selected('mode')].filter(Boolean).join(' · ');
  const range=main.dataset.locked==='true'?'Låst rapportkvartal': 'Rapportkvartal';
  const rank=main.cloneNode(true);
  const profit=view.querySelector('#mo-profitability-panel'),trend=view.querySelector('#mo-cr-history');
  const cards=[{id:'overview-ranking',title:read(main,'.mo-heading h2'),context:read(main,'.mo-heading .pill'),period:period+' · '+range,section:'Markedsoversikt',
   card:rank,unavailable:main.querySelector('.mo-company')?'':read(main,'.mo-empty')||'Ingen rapporterte tall',
   source:'Selskapenes offisielle rapporter · Norges Bank (valuta) · Forsikringsbarometeret'}];
  if(profit)cards.push({id:'overview-profitability',title:read(profit,'.profit-head h2'),context:read(profit,'.profit-axis-title'),period:Array.from(profit.querySelectorAll('.profit-quarter'),e=>e.textContent.trim()).filter(Boolean).filter((_,i,a)=>i===0||i===a.length-1).join(' – '),section:'Historikk',
   card:profit.cloneNode(true),unavailable:profit.querySelector('.profit-stack,.profit-return-point strong')?'':'Ingen rapporterte tall'});
  if(trend){
   const card=trend.cloneNode(false);
   // The desktop variant uses the identical data, metric, zoom and highlighted
   // series, but avoids exporting the narrow phone SVG when used on mobile.
   card.innerHTML=root.FBMarketOverview?.exportTrendChart?.()||trend.innerHTML;
   const periods=Array.from(card.querySelectorAll('.mo-history-values thead th')).slice(1).map(e=>e.textContent.trim());
   cards.push({id:'overview-history',title:read(card,'.mo-cr-head h2'),context:[read(card,'.mo-cr-head .hint'),read(card,'.mo-cr-coverage')].filter(Boolean).join(' · '),period:[periods[0],periods.at(-1)].filter(Boolean).join(' – '),section:'Historikk',card,unavailable:card.querySelector('.mo-line-svg')?'':read(card,'.mo-empty')||'Ingen rapporterte tall'});
  }
  return {kind:'overview',label:'Markedsoversikt',name:'Markedsoversikt',period,filters:{},cards,
   filenameContext:scope,summary:[period,scope,range].filter(Boolean).join(' · '),source:'Selskapenes offisielle rapporter · Forsikringsbarometeret'};
 }
 function cellSnapshot(cell){
  const clone=cell.cloneNode(true);
  const prior=read(clone,'.table-prior'),arrow=read(clone,'.qoq');
  const direction=clone.querySelector('.qoq');
  const tone=direction?.classList.contains('good')?'187A66':direction?.classList.contains('bad')?'A6534D':'81919E';
  clone.querySelectorAll('.table-prior,.qoq').forEach(node=>node.remove());
  return {value:clone.textContent.trim(),prior,arrow,tone};
 }
 function resultsSnapshot(view){
  const panel=view.querySelector('#results-comparison'),table=panel?.querySelector('table');
  if(!table?.tBodies[0]?.rows.length)throw Error('Resultatsammenligningen er ikke klar for eksport.');
  const title=read(panel,'.section-head h2'),period=title.split(' · ').at(-1);
  const heading=Array.from(table.tHead.rows[table.tHead.rows.length-1].cells,cell=>cell.textContent.trim());
  const rows=Array.from(table.tBodies).flatMap(body=>Array.from(body.rows,row=>({reference:row.classList.contains('reference-row'),cells:Array.from(row.cells,cellSnapshot)})));
  const unavailable=rows.some(row=>row.cells.slice(1).some(cell=>cell.value&&!/^(?:—|–|-|Ikke publisert)$/.test(cell.value)))?'':'Ingen rapporterte tall';
  return {kind:'results',label:'Resultatsammenligning',name:'Resultatsammenligning',period,filters:{},summary:title,cards:[{
   id:'results-table',title,context:'Konserntall · tall i parentes er tilsvarende periode i fjor',period,section:'Resultatsammenligning',heading,rows,card:panel.cloneNode(true),unavailable
  }],source:'Selskapenes offisielle rapporter · Finans Norge (markedsandel) · Forsikringsbarometeret'};
 }
 function control(label,className){
  const button=doc.createElement('button');button.type='button';button.className=className;button.textContent=label;return button;
 }
 function showDialog(trigger,view,kind){
  if(doc.querySelector('.ma-pptx-dialog'))return;
  let data;try{data=kind==='overview'?overviewSnapshot(view):kind==='results'?resultsSnapshot(view):analysisSnapshot(view);}catch(error){root.alert(error.message);return;}
  const dialog=doc.createElement('dialog');
  if(typeof dialog.showModal!=='function'){root.alert('PowerPoint-eksport krever en oppdatert nettleser.');return;}
  dialog.className='ma-pptx-dialog';dialog.setAttribute('aria-labelledby','ma-pptx-heading');
  const desc=kind==='results'?'Eksporter den valgte periodens resultattabell med alle selskaper, sammenligningstall og markedsandeler. Tabellen, tittelen og kildeteksten kan redigeres i PowerPoint.':kind==='overview'?'Velg grafene fra gjeldende visning. Hver graf får en egen slide med tittel, periode og kilde. Grafene settes inn som bilder; titler og kildetekst kan redigeres.':'Velg grafene fra gjeldende visning. Hver graf får en egen slide med tittel, periode og kilde. Én graf per slide, også ved full historikk og alle selskaper. Lange lister tilpasses i kolonner på samme slide. Grafene settes inn som bilder; titler og kildetekst kan redigeres.';
  dialog.innerHTML='<h2 id="ma-pptx-heading">Eksporter til PowerPoint</h2><p data-ma-pptx-summary></p><p>'+desc+'</p><div class="ma-pptx-actions" data-ma-pptx-selection></div><fieldset class="ma-pptx-list"><legend>'+(kind==='results'?'Tabell i presentasjonen':'Grafer i presentasjonen')+'</legend></fieldset><div class="ma-pptx-actions" data-ma-pptx-footer></div><p role="status" aria-live="polite" data-ma-pptx-status></p>';
  const summary=dialog.querySelector('[data-ma-pptx-summary]');
  summary.textContent=data.summary;
  const list=dialog.querySelector('fieldset'),selection=dialog.querySelector('[data-ma-pptx-selection]'),footer=dialog.querySelector('[data-ma-pptx-footer]'),status=dialog.querySelector('[data-ma-pptx-status]');
  const all=control('Velg alle','ma-reset'),none=control('Fjern alle','ma-reset'),download=control('Last ned PowerPoint (.pptx)','ma-pptx-button'),close=control('Lukk','ma-reset');
  selection.append(all,none);footer.append(download,close);
  const inputs=data.cards.map(entry=>{
   const label=doc.createElement('label'),input=doc.createElement('input'),description=doc.createElement('span'),meta=doc.createElement('small');
   label.className='ma-pptx-option';input.type='checkbox';input.value=entry.id;input.checked=!entry.unavailable;input.disabled=Boolean(entry.unavailable);
   description.textContent=entry.title;meta.textContent=entry.unavailable||[entry.section,entry.context,entry.period].filter(Boolean).join(' · ');
   description.append(meta);label.append(input,description);list.append(label);return input;
  });
  let busy=false;
  const chosen=()=>data.cards.filter((entry,i)=>inputs[i].checked&&!entry.unavailable);
  function update(){
   download.disabled=busy||chosen().length===0;
   all.disabled=none.disabled=close.disabled=busy;
   download.textContent=busy?'Genererer …':'Last ned PowerPoint ('+chosen().length+(kind==='results'?' tabell)':' grafer)');
   inputs.forEach((input,i)=>{input.disabled=busy||Boolean(data.cards[i].unavailable);});
  }
  function selectAll(on){inputs.forEach((input,i)=>{if(!data.cards[i].unavailable)input.checked=on;});update();}
  all.addEventListener('click',()=>selectAll(true));none.addEventListener('click',()=>selectAll(false));
  list.addEventListener('change',update);
  close.addEventListener('click',()=>dialog.close());
  dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  dialog.addEventListener('close',()=>{dialog.remove();(trigger.isConnected?trigger:doc.querySelector('[data-ma-pptx-open]'))?.focus();});
  download.addEventListener('click',async()=>{
   if(busy||!chosen().length)return;
   const selected=chosen();busy=true;status.dataset.error='false';update();
   try{
    status.textContent='Laster eksportbiblioteker …';
    const [capture,Pptx]=await Promise.all(LIBRARIES.map(([symbol,url])=>kind==='results'&&symbol==='html2canvas'?null:library(symbol,url)));
    await createPresentation(data,selected,capture,Pptx,message=>{status.textContent=message;});
    status.textContent='Presentasjonen er generert. Kontroller nedlastinger i nettleseren.';
   }catch(error){status.dataset.error='true';status.textContent='Eksporten mislyktes: '+(error?.message||'Ukjent feil. Prøv igjen.');}
   finally{busy=false;update();}
  });
  doc.body.append(dialog);update();dialog.showModal();
 }
 // Dense rankings use columns INSIDE the same chart/slide. The original
 // bar scales, selected actor, ordering and displayed values are retained.
 function arrangeLists(card){
  const list=card.querySelector('.ma-bars,.ma-paired');
  if(!list)return;
  const rows=Array.from(list.children),paired=list.classList.contains('ma-paired');
  const n=rows.length,company=list.classList.contains('ma-company-metrics');
  const columns=paired?(n>16?3:n>7?2:1):(n>12?2:1);
  const perColumn=Math.ceil(n/columns);
  const group=doc.createElement('div');group.className='ma-pptx-columns';
  group.style.gridTemplateColumns='repeat('+columns+',minmax(0,1fr))';
  group.style.setProperty('--ma-pptx-row-height',Math.max(paired?38:22,Math.min(paired?64:47,Math.floor((company?340:405)/Math.max(1,perColumn))))+'px');
  const axis=card.querySelector('.ma-bar-axis');
  for(let first=0;first<n;first+=perColumn){
   const col=doc.createElement('div');col.className='ma-pptx-column';
   if(axis)col.append(axis.cloneNode(true));
   const inner=list.cloneNode(false);
   rows.slice(first,first+perColumn).forEach(row=>inner.append(row));
   col.append(inner);group.append(col);
  }
  list.replaceWith(group);axis?.remove();
 }
 // Every original detail-table cell is preserved in speaker notes; this is
 // particularly useful when full quarterly history cannot label every value.
 function notesFor(card){
  return Array.from(card.querySelectorAll('details table')).flatMap(table=>Array.from(table.rows).map(row=>Array.from(row.cells).map(cell=>cell.textContent.trim()).join(' | ')));
 }
 function hexColor(value,fallback){
  const match=String(value||'').match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/i);
  if(!match)return /^#[0-9a-f]{6}$/i.test(value||'')?value.slice(1).toUpperCase():fallback;
  const alpha=match[4]===undefined?1:Number(match[4]);
  return match.slice(1,4).map(n=>Math.round(Number(n)*alpha+255*(1-alpha)).toString(16).padStart(2,'0')).join('').toUpperCase();
 }
 // Render the heatmap with actual PowerPoint text cells, not a scrollable
 // screenshot. Every row AND every product column fits on the same slide.
 function addHeatmap(slide,card,area){
  const table=card.querySelector('.ma-heatmap table'),rows=Array.from(table.rows);
  const n=rows.length-1,cols=rows[0].cells.length;
  if(!n||cols<2)throw Error('Produkttabellen er tom.');
  const labelW=cols>10?2.04:Math.min(2.4,area.w*.23),cellW=(area.w-labelW)/(cols-1);
  const headerH=.50,footH=.34,rowH=Math.min(.37,(area.h-headerH-footH-.08)/n);
  const bodyFont=Math.max(7,Math.min(12,rowH*72*.68,cellW*72/5.4));
  const headerFont=Math.min(11,Math.max(8,cellW*72/6.2));
  const y=area.y+(area.h-headerH-footH-rowH*n)/2;
  rows.forEach((row,ri)=>{
   if(row.cells.length!==cols)throw Error('Ufullstendig produkttabell.');
   Array.from(row.cells).forEach((cell,ci)=>{
    const header=ri===0,selected=row.classList.contains('ma-selected'),bg=header?'E6EFF2':ci===0?(selected?'D8EDEF':ri%2?'F6F9FA':'FFFFFF'):hexColor(cell.style.backgroundColor,'FFFFFF');
    const color=header||ci===0?'173447':hexColor(cell.style.color,'18384C');
    const x=area.x+(ci===0?0:labelW+(ci-1)*cellW),w=ci===0?labelW:cellW;
    slide.addText(cell.textContent.trim(),{x:x+.012,y:(header?y:y+headerH+(ri-1)*rowH)+.012,w:w-.024,h:(header?headerH:rowH)-.024,margin:ci===0?[0,3,0,3]:0,fontFace:'Arial',fontSize:header?headerFont:ci===0?Math.min(11,bodyFont):bodyFont,bold:header||(selected&&ci===0),align:ci===0?'left':'center',valign:'mid',fit:'shrink',color,fill:{color:bg},breakLine:false});
   });
  });
  const foot=Array.from(card.querySelectorAll('.ma-small')).map(e=>e.textContent.trim()).join(' · ');
  slide.addText(foot,{x:area.x,y:y+headerH+n*rowH+.05,w:area.w,h:footH-.03,fontFace:'Arial',fontSize:9,color:'597181',margin:0,fit:'shrink'});
 }
 function inlineSvgStyles(card){
  const properties=['fill','fill-opacity','stroke','stroke-width','stroke-opacity','stroke-linecap','stroke-linejoin','stroke-dasharray','paint-order','font-family','font-size','font-weight','font-style','font-variant-numeric','text-anchor','dominant-baseline','opacity','visibility'];
  card.querySelectorAll('svg,svg *').forEach(el=>{
   const style=root.getComputedStyle(el);
   properties.forEach(property=>{const value=style.getPropertyValue(property);if(value)el.style.setProperty(property,value);});
  });
 }
 async function captureCard(card,capture,entry){
  // Titles are editable PowerPoint text. Closed/expanded detail tables are not
  // graphs; keep the actual heatmap table and all visible chart annotations.
  const overview=entry.id.startsWith('overview-');
  if(overview){
   card.querySelectorAll('.mo-filters,.mo-heading,.profit-head,.mo-cr-head,.mo-trend-metric,.mo-cr-point-detail,.mo-cr-legend-heading,.mo-cr-analysis,details,[data-ma-pptx-open]').forEach(e=>e.remove());
   card.querySelectorAll('button').forEach(button=>{
    if(!button.matches('.mo-name button,.mo-line-legend-item')){button.remove();return;}
    const label=doc.createElement('span');label.className=button.className;
    for(const attr of ['data-company','data-visible','aria-pressed'])if(button.hasAttribute(attr))label.setAttribute(attr,button.getAttribute(attr));
    label.innerHTML=button.innerHTML;button.replaceWith(label);
   });
   card.removeAttribute('id');card.className='fb-pptx-overview '+entry.id;
  }else{
   card.querySelectorAll('header,details,button,[data-ma-pptx-open]').forEach(e=>e.remove());
   arrangeLists(card);
  }
  const stage=doc.createElement('div');stage.className='ma-pptx-stage';stage.setAttribute('aria-hidden','true');
  stage.append(card);doc.body.append(stage);
  try{
   if(doc.fonts?.ready)await doc.fonts.ready;
   // Expand a horizontally scrollable history/heatmap instead of exporting
   // just the currently visible viewport.
   for(let attempt=0;attempt<3;attempt++){
    const extra=Math.max(0,...Array.from(card.querySelectorAll('.ma-scroll,.ma-history-scroll')).map(e=>e.scrollWidth-e.clientWidth));
    if(extra<=1)break;
    stage.style.width=Math.ceil(stage.getBoundingClientRect().width+extra+4)+'px';
   }
   inlineSvgStyles(card);
   const bounds=card.getBoundingClientRect(),width=Math.ceil(Math.max(bounds.width,card.scrollWidth)),height=Math.ceil(Math.max(bounds.height,card.scrollHeight));
   if(!width||!height)throw Error('En graf kunne ikke gjengis.');
   const scale=Math.min(2,8192/Math.max(width,height),Math.sqrt(12000000/(width*height)));
   const canvas=await capture(card,{backgroundColor:'#ffffff',scale,logging:false,useCORS:true,allowTaint:false,width,height,windowWidth:Math.max(1440,root.innerWidth),windowHeight:Math.max(root.innerHeight,height),scrollX:0,scrollY:0});
   if(!canvas.width||!canvas.height)throw Error('En graf kunne ikke gjengis.');
   return {data:canvas.toDataURL('image/png'),width:canvas.width,height:canvas.height};
  }finally{stage.remove();}
 }
 function addResultsTable(slide,entry,area){
  const headers=entry.heading,rows=entry.rows,columns=headers.length;
  if(columns<2||!rows.length||rows.some(row=>row.cells.length!==columns))throw Error('Ufullstendig resultattabell.');
  const nameW=2.0,cellW=(area.w-nameW)/(columns-1),headerH=.63;
  const rowH=Math.min(.63,(area.h-headerH-.10)/rows.length);
  const y=area.y+(area.h-headerH-rowH*rows.length)/2;
  const width=i=>i===0?nameW:cellW,x=i=>area.x+(i===0?0:nameW+(i-1)*cellW);
  const fontSize=Math.max(8,Math.min(13,rowH*72*.35));
  const box=(value,ci,top,height,options)=>slide.addText(value,{x:x(ci)+.012,y:top+.012,w:width(ci)-.024,h:height-.024,margin:[0,4,0,4],fontFace:'Arial',align:ci===0?'left':'center',valign:'mid',fit:'shrink',...options});
  headers.forEach((value,ci)=>box(value,ci,y,headerH,{bold:true,fontSize:11,color:'173447',fill:{color:'E6EFF2'}}));
  rows.forEach((row,ri)=>row.cells.forEach((cell,ci)=>{
   const bg=row.reference?'D8EDEF':ri%2?'F4F8FA':'FFFFFF',top=y+headerH+ri*rowH;
   box('',ci,top,rowH,{fill:{color:bg},fontSize:fontSize});
   const hasPrior=Boolean(cell.prior),hasArrow=Boolean(cell.arrow),mainH=hasPrior?rowH*.56:rowH;
   const runs=[{text:cell.value,options:{bold:true,color:'173447'}},...(hasArrow?[{text:' '+cell.arrow,options:{color:cell.tone}}]:[])];
   box(runs,ci,top,mainH,{fontSize:ci===0?Math.min(12,fontSize):fontSize,color:'173447'});
   if(hasPrior)box(cell.prior,ci,top+mainH,rowH-mainH,{fontSize:Math.max(8,fontSize-2),color:'597181'});
  }));
 }
 const SW=13.333333,SH=7.5;
 function addSlide(pptx,entry,image,meta,page){
  const slide=pptx.addSlide();slide.background={color:'FFFFFF'};
  slide.addText('FORSIKRINGSBAROMETERET  /  '+meta.label.toUpperCase(),{x:.45,y:.18,w:12.4,h:.22,fontFace:'Arial',fontSize:10,bold:true,color:'147D83',margin:0});
  slide.addText(entry.title,{x:.45,y:.48,w:12.4,h:.56,fontFace:'Arial',fontSize:23,bold:true,color:'173447',margin:0,fit:'shrink'});
  slide.addText([entry.context,entry.period].filter(Boolean).join('\n'),{x:.45,y:1.10,w:12.4,h:.61,fontFace:'Arial',fontSize:12,color:'526B7B',margin:0,fit:'shrink',breakLine:false});
  const area={x:.45,y:1.78,w:SW-.90,h:5.22};
  if(entry.id==='heatmap')addHeatmap(slide,entry.card,area);
  else if(entry.id==='results-table')addResultsTable(slide,entry,area);
  else{
   const factor=Math.min(area.w/image.width,area.h/image.height),w=image.width*factor,h=image.height*factor;
   slide.addImage({data:image.data,x:area.x+(area.w-w)/2,y:area.y+(area.h-h)/2,w,h});
  }
  const notes=notesFor(entry.card);
  if(entry.id==='results-table')notes.push(entry.heading.join(' | '),...entry.rows.map(row=>row.cells.map(cell=>[cell.value,cell.prior,cell.arrow].filter(Boolean).join(' ')).join(' | ')));
  if(entry.id==='overview-ranking')notes.push(...Array.from(entry.card.querySelectorAll('.mo-company'),row=>[read(row,'.mo-name button'),row.querySelector('.mo-bar-area')?.getAttribute('aria-label'),read(row,'.mo-income')].filter(Boolean).join(' | ')));
  if(entry.id==='overview-profitability')notes.push(...Array.from(entry.card.querySelectorAll('.profit-column'),row=>[read(row,'.profit-quarter'),row.querySelector('.profit-stack')?.getAttribute('aria-label')||'—',read(row,'.profit-return-point')].join(' | ')));
  if(entry.id==='overview-history')notes.push(read(entry.card,'.mo-cr-note'),read(entry.card,'.mo-cr-analysis'));
  if(notes.filter(Boolean).length)slide.addNotes(notes.filter(Boolean).join('\n'));
  slide.addText(['Kilde: '+(entry.source||meta.source),meta.filters.mergers,meta.filters.display].filter(Boolean).join('  |  '),{x:.45,y:7.13,w:11.7,h:.20,fontFace:'Arial',fontSize:9,color:'597181',margin:0,fit:'shrink'});
  slide.addText(String(page),{x:12.18,y:7.13,w:.70,h:.20,fontFace:'Arial',fontSize:9,color:'597181',align:'right',margin:0});
 }
 async function createPresentation(meta,selected,capture,Pptx,progress){
  const pptx=new Pptx();pptx.layout='LAYOUT_WIDE';pptx.author='Forsikringsbarometeret';pptx.subject=meta.label+' · '+meta.source;pptx.title=meta.name+' · '+meta.period;pptx.lang='nb-NO';
  let page=0;
  for(let i=0;i<selected.length;i++){
   const entry=selected[i];
   progress('Gjengir '+(meta.kind==='results'?'tabell ':'graf ')+(i+1)+' av '+selected.length+' · '+entry.title);
   const image=['heatmap','results-table'].includes(entry.id)?null:await captureCard(entry.card.cloneNode(true),capture,entry);
   addSlide(pptx,entry,image,meta,++page);
  }
  if(!page)throw Error('Velg minst ett element.');
  progress('Pakker PowerPoint-filen …');
  const clean=value=>String(value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Za-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,60);
  const name=['Forsikringsbarometeret',meta.name,clean(meta.period),clean(meta.filters.company||meta.filenameContext)].filter(Boolean).join('_')+'.pptx';
  await pptx.writeFile({fileName:name,compression:true});
 }
 doc.addEventListener('click',event=>{
  const trigger=event.target?.closest?.('[data-ma-pptx-open]');
  if(!trigger)return;
  const kind=trigger.dataset.maPptxOpen||'analysis';
  const view=trigger.closest(kind==='analysis'?'#market-analysis':'#app');
  if(view)showDialog(trigger,view,kind);
 });
})(typeof window==='object'?window:globalThis);
