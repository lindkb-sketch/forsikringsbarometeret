/* Export the actual market-analysis cards to a widescreen .pptx.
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
 function snapshot(view){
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
  return {filters,cards,period:view.dataset.period||filters.period||''};
 }
 function control(label,className){
  const button=doc.createElement('button');button.type='button';button.className=className;button.textContent=label;return button;
 }
 function showDialog(trigger,view){
  if(doc.querySelector('.ma-pptx-dialog'))return;
  let data;try{data=snapshot(view);}catch(error){root.alert(error.message);return;}
  const dialog=doc.createElement('dialog');
  if(typeof dialog.showModal!=='function'){root.alert('PowerPoint-eksport krever en oppdatert nettleser.');return;}
  dialog.className='ma-pptx-dialog';dialog.setAttribute('aria-labelledby','ma-pptx-heading');
  dialog.innerHTML='<h2 id="ma-pptx-heading">Eksporter til PowerPoint</h2><p data-ma-pptx-summary></p><p>Velg grafene fra gjeldende visning. Hver graf får en egen slide med tittel, periode og kilde. Én graf per slide, også ved full historikk og alle selskaper. Lange lister tilpasses i kolonner på samme slide. Grafene settes inn som bilder; titler og kildetekst kan redigeres.</p><div class="ma-pptx-actions" data-ma-pptx-selection></div><fieldset class="ma-pptx-list"><legend>Grafer i presentasjonen</legend></fieldset><div class="ma-pptx-actions" data-ma-pptx-footer></div><p role="status" aria-live="polite" data-ma-pptx-status></p>';
  const summary=dialog.querySelector('[data-ma-pptx-summary]');
  summary.textContent=[data.filters.company,data.period,'Segment: '+data.filters.segment,'Sammenligning: '+data.filters.comparison,'Produkt: '+data.filters.tab+' / '+data.filters.productSegment,'Produktsammenligning: '+data.filters.productComparison,data.filters.mergers,data.filters.display,data.filters.history].filter(Boolean).join(' · ');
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
   download.textContent=busy?'Genererer …':'Last ned PowerPoint ('+chosen().length+' grafer)';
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
    const [capture,Pptx]=await Promise.all(LIBRARIES.map(([symbol,url])=>library(symbol,url)));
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
 async function captureCard(card,capture){
  // Titles are editable PowerPoint text. Closed/expanded detail tables are not
  // graphs; keep the actual heatmap table and all visible chart annotations.
  card.querySelectorAll('header,details,button,[data-ma-pptx-open]').forEach(e=>e.remove());
  arrangeLists(card);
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
 const SW=13.333333,SH=7.5;
 function addSlide(pptx,entry,image,meta,page){
  const slide=pptx.addSlide();slide.background={color:'FFFFFF'};
  slide.addText('FORSIKRINGSBAROMETERET  /  MARKEDSANALYSE',{x:.45,y:.18,w:12.4,h:.22,fontFace:'Arial',fontSize:10,bold:true,color:'147D83',margin:0});
  slide.addText(entry.title,{x:.45,y:.48,w:12.4,h:.56,fontFace:'Arial',fontSize:23,bold:true,color:'173447',margin:0,fit:'shrink'});
  slide.addText([entry.context,entry.period].filter(Boolean).join('\n'),{x:.45,y:1.10,w:12.4,h:.61,fontFace:'Arial',fontSize:12,color:'526B7B',margin:0,fit:'shrink',breakLine:false});
  const area={x:.45,y:1.78,w:SW-.90,h:5.22};
  if(entry.id==='heatmap')addHeatmap(slide,entry.card,area);
  else{
   const factor=Math.min(area.w/image.width,area.h/image.height),w=image.width*factor,h=image.height*factor;
   slide.addImage({data:image.data,x:area.x+(area.w-w)/2,y:area.y+(area.h-h)/2,w,h});
  }
  const notes=notesFor(entry.card);if(notes.length)slide.addNotes(notes.join('\n'));
  slide.addText(['Kilde: Finans Norge · Forsikringsbarometeret',meta.filters.mergers,meta.filters.display].filter(Boolean).join('  |  '),{x:.45,y:7.13,w:11.7,h:.20,fontFace:'Arial',fontSize:9,color:'597181',margin:0,fit:'shrink'});
  slide.addText(String(page),{x:12.18,y:7.13,w:.70,h:.20,fontFace:'Arial',fontSize:9,color:'597181',align:'right',margin:0});
 }
 async function createPresentation(meta,selected,capture,Pptx,progress){
  const pptx=new Pptx();pptx.layout='LAYOUT_WIDE';pptx.author='Forsikringsbarometeret';pptx.subject='Markedsanalyse · Finans Norge';pptx.title='Markedsandeler · '+meta.period;pptx.lang='nb-NO';
  let page=0;
  for(let i=0;i<selected.length;i++){
   const entry=selected[i];
   progress('Gjengir graf '+(i+1)+' av '+selected.length+' · '+entry.title);
   const image=entry.id==='heatmap'?null:await captureCard(entry.card.cloneNode(true),capture);
   addSlide(pptx,entry,image,meta,++page);
  }
  if(!page)throw Error('Velg minst én graf.');
  progress('Pakker PowerPoint-filen …');
  const clean=value=>String(value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Za-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,60);
  const name=['Forsikringsbarometeret','Markedsandeler',clean(meta.period),clean(meta.filters.company)].filter(Boolean).join('_')+'.pptx';
  await pptx.writeFile({fileName:name,compression:true});
 }
 doc.addEventListener('click',event=>{
  const trigger=event.target?.closest?.('[data-ma-pptx-open]');
  if(!trigger)return;
  const view=trigger.closest('#market-analysis');
  if(view)showDialog(trigger,view);
 });
})(typeof window==='object'?window:globalThis);
