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
  const cards=Array.from(view.querySelectorAll('[data-ma-chart]')).map(card=>{
   const directEmpty=Array.from(card.children).find(e=>e.classList.contains('ma-empty'));
   const hasGraph=Boolean(card.querySelector('svg,.ma-bars,.ma-paired,.ma-heatmap,.ma-product-market,.ma-contributions,.ma-inline'));
   return {
    id:card.dataset.maChart,title:read(card,'header h3'),context:read(card,'.ma-chart-context'),
    period:read(card,'.ma-chart-period'),section:read(card.closest('.ma-section')||card,'.ma-section-head h2'),
    unavailable:directEmpty&&!hasGraph?directEmpty.textContent.trim():'',
    card:card.cloneNode(true)
   };
  });
  return {filters,cards,period:view.dataset.period||filters.period||''};
 }
 function control(label,className){
  const button=doc.createElement('button');button.type='button';button.className=className;button.textContent=label;return button;
 }
 function showDialog(trigger,view){
  if(doc.querySelector('.ma-pptx-dialog'))return;
  const data=snapshot(view);
  const dialog=doc.createElement('dialog');
  if(typeof dialog.showModal!=='function'){root.alert('PowerPoint-eksport krever en oppdatert nettleser.');return;}
  dialog.className='ma-pptx-dialog';dialog.setAttribute('aria-labelledby','ma-pptx-heading');
  dialog.innerHTML='<h2 id="ma-pptx-heading">Eksporter til PowerPoint</h2><p data-ma-pptx-summary></p><p>Velg grafene fra gjeldende visning. Hver graf får en egen slide med tittel, periode og kilde. Lange selskapslister deles ved behov. Grafene settes inn som bilder; titler og kildetekst kan redigeres.</p><div class="ma-pptx-actions" data-ma-pptx-selection></div><fieldset class="ma-pptx-list"><legend>Grafer i presentasjonen</legend></fieldset><div class="ma-pptx-actions" data-ma-pptx-footer></div><p role="status" aria-live="polite" data-ma-pptx-status></p>';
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
 // Repeat the chart's axis/legend/table headings when a long ranking is split.
 function parts(entry){
  const rules=[
   ['.ma-heatmap tbody',14],
   ['.ma-paired.ma-company-metrics',7],
   ['.ma-bars',15],
   ['.ma-paired',9]
  ];
  const rule=rules.find(([selector,limit])=>entry.card.querySelector(selector)?.children.length>limit);
  if(!rule)return [entry.card.cloneNode(true)];
  const [selector,limit]=rule,count=entry.card.querySelector(selector).children.length,output=[];
  for(let first=0;first<count;first+=limit){
   const card=entry.card.cloneNode(true);
   Array.from(card.querySelector(selector).children).forEach((row,i)=>{if(i<first||i>=first+limit)row.remove();});
   output.push(card);
  }
  return output;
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
   const canvas=await capture(card,{backgroundColor:'#ffffff',scale,logging:false,useCORS:true,allowTaint:false,width,height,windowWidth:root.innerWidth,windowHeight:Math.max(root.innerHeight,height),scrollX:0,scrollY:0});
   if(!canvas.width||!canvas.height)throw Error('En graf kunne ikke gjengis.');
   return {data:canvas.toDataURL('image/png'),width:canvas.width,height:canvas.height};
  }finally{stage.remove();}
 }
 const SW=13.333333,SH=7.5;
 function addSlide(pptx,entry,image,meta,part,total,page){
  const slide=pptx.addSlide();slide.background={color:'FFFFFF'};
  slide.addText('FORSIKRINGSBAROMETERET  /  MARKEDSANALYSE',{x:.45,y:.18,w:12.4,h:.22,fontFace:'Arial',fontSize:10,bold:true,color:'147D83',margin:0});
  slide.addText(entry.title+(total>1?' ('+part+'/'+total+')':''),{x:.45,y:.48,w:12.4,h:.56,fontFace:'Arial',fontSize:23,bold:true,color:'173447',margin:0,fit:'shrink'});
  slide.addText([entry.context,entry.period].filter(Boolean).join('\n'),{x:.45,y:1.10,w:12.4,h:.61,fontFace:'Arial',fontSize:12,color:'526B7B',margin:0,fit:'shrink',breakLine:false});
  const area={x:.45,y:1.83,w:SW-.90,h:5.15};
  const factor=Math.min(area.w/image.width,area.h/image.height),w=image.width*factor,h=image.height*factor;
  slide.addImage({data:image.data,x:area.x+(area.w-w)/2,y:area.y+(area.h-h)/2,w,h});
  slide.addText(['Kilde: Finans Norge · Forsikringsbarometeret',meta.filters.mergers,meta.filters.display].filter(Boolean).join('  |  '),{x:.45,y:7.13,w:11.7,h:.20,fontFace:'Arial',fontSize:9,color:'597181',margin:0,fit:'shrink'});
  slide.addText(String(page),{x:12.18,y:7.13,w:.70,h:.20,fontFace:'Arial',fontSize:9,color:'597181',align:'right',margin:0});
 }
 async function createPresentation(meta,selected,capture,Pptx,progress){
  const pptx=new Pptx();pptx.layout='LAYOUT_WIDE';pptx.author='Forsikringsbarometeret';pptx.subject='Markedsanalyse · Finans Norge';pptx.title='Markedsandeler · '+meta.period;pptx.lang='nb-NO';
  let page=0;
  for(let i=0;i<selected.length;i++){
   const entry=selected[i],chunks=parts(entry);
   for(let j=0;j<chunks.length;j++){
    progress('Gjengir graf '+(i+1)+' av '+selected.length+' · '+entry.title+(chunks.length>1?' ('+(j+1)+'/'+chunks.length+')':''));
    const image=await captureCard(chunks[j],capture);
    addSlide(pptx,entry,image,meta,j+1,chunks.length,++page);
   }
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
