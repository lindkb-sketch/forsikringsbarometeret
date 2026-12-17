/* Source-backed investment portfolio panel. Amounts and period evidence live
 * in data/investment_portfolios.json, not in the renderer. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports){module.exports=api;return;}
  root.FBInvestmentPortfolios=api;
  let pending=false;
  async function refresh(){
    if(pending)return;
    pending=true;
    try{
      const res=await fetch('data/investment_portfolios.json',{cache:'no-store'});
      if(!res.ok)throw Error('HTTP '+res.status);
      const data=await res.json();
      const changed=api.setData(data);
      if(changed&&typeof show==='function'&&typeof current!=='undefined'&&api.hasCompany(current))
        show(current,true);
    }catch(err){console.warn('[Forsikringsbarometeret] Investeringsdata utilgjengelig',err);}
    finally{pending=false;}
  }
  refresh();
  setInterval(refresh,300000);
})(typeof window!=='undefined'?window:globalThis,function(){
  'use strict';
  const CLASSES={
    fixed_income:['Rentepapirer / obligasjoner','#245c7b'],
    equity:['Aksjer / aksjefond','#0b8886'],
    private_equity:['Private equity','#9466aa'],
    real_estate:['Eiendom','#d39948'],
    cash:['Bank / kontanter','#8eb8d1'],
    other:['Øvrige investeringer','#798795'],
    unallocated_hedge:['Hedge · ikke aktivaklassefordelt','#596270'],
    unallocated:['Ikke aktivaklassefordelt','#a4a9b0']
  };
  const COMPANIES=new Set(['Gjensidige','Tryg','Alm. Brand','Fremtind','Protector','Frende','KLP Skadeforsikring','Sampo','Storebrand']);
  const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const num=(n,d=1)=>Number(n).toLocaleString('nb-NO',{minimumFractionDigits:d,maximumFractionDigits:d});
  const pct=n=>num(n,1)+' %';
  const amount=(n,c)=>num(n/1000,1)+' mrd. '+c;
  const money=(n,c)=>num(n,Math.abs(n)%1>0?1:0)+' mill. '+c;
  const sourceOK=s=>s&&typeof s.title==='string'&&s.title.trim()&&typeof s.url==='string'&&/^https:\/\/[^\s<>"']+$/.test(s.url);
  const sourceLink=s=>sourceOK(s)?'<a href="'+esc(s.url)+'" target="_blank" rel="noopener noreferrer">'+esc(s.title)+' ↗</a>':'';
  const periodOK=s=>typeof s==='string'&&/^20\d{2}-Q[1-4]$/.test(s);
  const periodLabel=s=>'Q'+s.slice(-1)+' '+s.slice(0,4);
  const endDate=s=>['31.03.','30.06.','30.09.','31.12.'][Number(s.slice(-1))-1]+s.slice(0,4);
  const key=p=>p&&Number.isInteger(p.year)&&Number.isInteger(p.quarter)&&p.quarter>=1&&p.quarter<=4?p.year+'-Q'+p.quarter:null;
  const sum=items=>items.reduce((a,b)=>a+b.value,0);
  const near=(a,b)=>Math.abs(a-b)<=Math.max(.11,Math.abs(b)*.00001);
  const finite=n=>typeof n==='number'&&Number.isFinite(n);
  const positive=n=>finite(n)&&n>0;
  let records=[],stamp='';
  function validAllocation(a){
    return a&&positive(a.total)&&['amount_m','percent'].includes(a.unit)&&
      ['asset_classes','partial'].includes(a.coverage)&&typeof a.basis==='string'&&sourceOK(a.source)&&
      Array.isArray(a.items)&&a.items.length>0&&a.items.every(i=>Object.hasOwn(CLASSES,i.asset)&&positive(i.value))&&
      new Set(a.items.map(i=>i.asset)).size===a.items.length&&
      near(sum(a.items),a.unit==='percent'?100:a.total);
  }
  function validRecord(r){
    if(!r||!COMPANIES.has(r.company)||!periodOK(r.period)||!['NOK','DKK','EUR','SEK'].includes(r.currency)||
        typeof r.scope!=='string'||!r.scope||(!r.allocation&&!r.reported_total&&!(r.returns||[]).length))return false;
    if(r.allocation&&!validAllocation(r.allocation))return false;
    if(r.split){
      const s=r.split;
      if(!r.allocation||!positive(s.match)||!positive(s.free)||!sourceOK(s.source)||
        !near(s.match+s.free,r.allocation.total)||!validAllocation(s.free_allocation)||
        s.free_allocation.unit!=='amount_m'||!near(s.free_allocation.total,s.free))return false;
    }
    if(r.reported_total&&(!positive(r.reported_total.value)||!sourceOK(r.reported_total.source)||typeof r.reported_total.label!=='string'))return false;
    return (r.returns===undefined||Array.isArray(r.returns)&&r.returns.every(x=>x&&finite(x.value)&&
      ['percent','amount_m'].includes(x.unit)&&typeof x.label==='string'&&sourceOK(x.source)&&
      (x.prior_value===undefined||(finite(x.prior_value)&&x.prior_period===String(Number(r.period.slice(0,4))-1)+r.period.slice(4)&&sourceOK(x.prior_source)))));
  }
  function setData(data){
    if(!data||data.schema_version!==1||!Array.isArray(data.records)||!data.records.every(validRecord))
      throw Error('Ugyldig kildegrunnlag for investeringsportefølje');
    const keys=data.records.map(r=>r.company+'|'+r.period);
    if(new Set(keys).size!==keys.length)throw Error('Duplisert porteføljeperiode');
    const digest=JSON.stringify(data.records);
    if(digest===stamp)return false;
    records=data.records.slice();stamp=digest;return true;
  }
  function select(company,period){
    const selected=key(period);
    if(!selected||!COMPANIES.has(company))return null;
    const eligible=records.filter(r=>r.company===company&&r.period<=selected).sort((a,b)=>b.period.localeCompare(a.period));
    const exact=eligible.find(r=>r.period===selected)||null;
    // Never use a future allocation or apply stale returns to a selected period.
    // An older allocation is explicitly dated, and cannot be combined with a
    // newer total or a changed entity/currency.
    const allocation=eligible.find(r=>r.allocation&&(!exact||(r.scope===exact.scope&&r.currency===exact.currency)))||null;
    return {selected,exact,allocation};
  }
  function pie(a,title,c,identity,date,stale){
    const denom=a.unit==='percent'?100:a.total;
    const angleTotal=sum(a.items);
    let end=0;
    const ordered=[...a.items].sort((a,b)=>Object.keys(CLASSES).indexOf(a.asset)-Object.keys(CLASSES).indexOf(b.asset));
    const sectors=ordered.map((item,index)=>{
      const start=end;
      end=index===ordered.length-1?100:end+item.value/angleTotal*100;
      const [label,color]=CLASSES[item.asset];
      const share=item.value/denom*100;
      return {label:item.label||label,color,share,value:item.value,start,end};
    });
    const gradient=sectors.map(s=>s.color+' '+s.start+'% '+s.end+'%').join(', ');
    const legend=sectors.map(s=>'<li><span class="ip-dot" style="background:'+s.color+'"></span><span>'+esc(s.label)+'</span><strong>'+pct(s.share)+'</strong>'+
      (a.unit==='amount_m'?'<small>'+money(s.value,c)+'</small>':'')+'</li>').join('');
    return '<figure class="ip-pie-card" data-ip-chart="'+identity+'"><figcaption><h3>'+esc(title)+'</h3><strong class="ip-chart-total">'+amount(a.total,c)+'</strong>'+
      '<span class="'+(stale?'ip-stale':'ip-chart-date')+'">Beholdning per '+esc(date)+'</span>'+
      (a.coverage==='partial'?'<span class="ip-coverage">Hedge ikke aktivaklassefordelt</span>':'')+'</figcaption>'+
      '<div class="ip-pie-body"><div class="ip-pie" aria-hidden="true" style="background:conic-gradient('+gradient+')"></div>'+
      '<ul class="ip-legend" aria-label="Porteføljeandeler">'+legend+'</ul></div>'+
      '<p class="ip-chart-basis">'+esc(a.basis)+'</p></figure>';
  }
  function splitBar(s,a,c,date){
    const m=s.match/(s.match+s.free)*100,f=100-m;
    return '<div class="ip-split" data-ip-split="true"><div class="ip-split-top"><h3>Match / fri portefølje <span class="ip-chart-date">· beholdning per '+esc(date)+'</span></h3><span>Samlet portefølje: <strong>'+amount(a.total,c)+'</strong></span></div>'+
      '<div class="ip-split-labels"><span><i class="ip-dot ip-match-bg"></i>Match / hedge</span><span><i class="ip-dot ip-free-bg"></i>Friportefølje</span></div>'+
      '<div class="ip-split-bar" role="img" aria-label="Match / hedge '+pct(m)+', '+amount(s.match,c)+'. Friportefølje '+pct(f)+', '+amount(s.free,c)+'">'+
      '<div class="ip-match-bg" style="width:'+m+'%"><b>'+pct(m)+'</b><small>'+amount(s.match,c)+'</small></div>'+
      '<div class="ip-free-bg" style="width:'+f+'%"><b>'+pct(f)+'</b><small>'+amount(s.free,c)+'</small></div></div>'+
      '<div class="ip-split-mobile"><span>Match / hedge: '+pct(m)+' · '+amount(s.match,c)+'</span><span>Friportefølje: '+pct(f)+' · '+amount(s.free,c)+'</span></div></div>';
  }
  function withPrior(exact){
    if(!exact)return exact;
    const priorPeriod=String(Number(exact.period.slice(0,4))-1)+exact.period.slice(4);
    const old=records.find(r=>r.company===exact.company&&r.period===priorPeriod&&r.scope===exact.scope&&r.currency===exact.currency);
    return {...exact,returns:(exact.returns||[]).map(r=>{
      if(finite(r.prior_value))return r;
      const previous=old?.returns?.find(x=>x.label===r.label&&x.unit===r.unit);
      return previous?{...r,prior_value:previous.value,prior_source:previous.source,prior_period:priorPeriod}:r;
    })};
  }
  function priorMarkup(r,c,part='both'){
    if(!finite(r.prior_value))return part==='arrow'?'':'<small class="ip-prior">Fjorårstall ikke verifisert</small>';
    const d=r.value-r.prior_value;
    const dir=Math.abs(d)<1e-7?'flat':d>0?'up':'down';
    const symbol=dir==='up'?'▲':dir==='down'?'▼':'–';
    const prior='<small class="ip-prior" data-ip-prior="'+esc(r.prior_period)+'">('+esc(r.unit==='percent'?pct(r.prior_value):money(r.prior_value,c))+') · '+esc(periodLabel(r.prior_period))+'</small>';
    const arrow='<span class="qoq '+(dir==='up'?'good':dir==='down'?'bad':'flat')+' ip-yoy" data-yoy-direction="'+dir+'" aria-label="Sammenlignet med tilsvarende kvartal i fjor">'+symbol+'</span>';
    return part==='arrow'?arrow:part==='prior'?prior:prior+arrow;
  }
  // Canonical report labels remain stable for imports and prior-year matching.
  // Presentation labels make the measure, portfolio scope and reported basis
  // explicit; do not equate insurers' differently defined net results.
  function returnPresentation(company,r){
    const rateLabels={
      'Total portefølje':'Totalportefølje · avkastning',
      'Friportefølje':'Friportefølje · avkastning',
      'Matchportefølje':'Matchportefølje · avkastning',
      'Total etter forsikringsfinans':'Totalportefølje · avkastning etter forsikringsfinans',
      'Avkastning – Insurance-segmentet':'Insurance-segmentet · avkastning'
    };
    const amountLabels={
      Protector:'Netto investeringsinntekt · konsern',
      Fremtind:'Netto investeringsinntekter · konsern',
      Frende:'Netto investeringsinntekter · Frende Skade',
      Storebrand:'Netto investeringsinntekter · Storebrand Forsikring AS',
      'KLP Skadeforsikring':'Finansinntekter · KLP Skadeforsikring'
    };
    const note=r.note||'';
    if(r.unit==='percent')return {label:rateLabels[r.label]||r.label,note};
    if(r.label==='Netto investeringsresultat'){
      if(company==='Gjensidige')return {label:'Totalportefølje · netto investeringsresultat',note:/forsikringsfinans/i.test(note)?'Etter forsikringsfinans':note};
      if(company==='Tryg')return {label:'Samlet netto investeringsresultat',note:/øvrige finansposter/i.test(note)?'Fri- og matchportefølje samt øvrige finansposter':note};
      if(company==='Alm. Brand')return {label:'Samlet investeringsresultat',note:'Fri- og hedgeportefølje'+(note?' · '+note:'')};
    }
    if(['Netto investeringsinntekt','Netto inntekter fra investeringer','Finansinntekter'].includes(r.label))return {label:amountLabels[company]||r.label,note};
    return {label:r.label,note};
  }
  function returnsHtml(exact,selected,hasSplit){
    if(!exact||!exact.returns?.length)return '<p class="ip-muted">Ingen kildeverifisert isolert kvartalsavkastning for '+periodLabel(selected)+'.</p>';
    const rates=exact.returns.filter(r=>r.unit==='percent');
    const core=[['Total portefølje','Total portefølje','percent'],['Friportefølje','Friportefølje','percent'],['Matchportefølje','Matchportefølje','percent'],['Netto investeringsresultat','Netto investeringsresultat','amount_m']];
    const used=new Set();
    const item=r=>{
      const value=(r.value>0?'+':'')+(r.unit==='percent'?pct(r.value):money(r.value,exact.currency));
      const display=returnPresentation(exact.company,r);
      return '<div class="ip-return-item"><span>'+esc(display.label)+'</span><div class="ip-return-value"><strong class="'+(r.value<0?'ip-negative':r.value>0?'ip-positive':'')+'">'+esc(value)+'</strong>'+priorMarkup(r,exact.currency,'arrow')+'</div>'+
        priorMarkup(r,exact.currency,'prior')+(display.note?'<small>'+esc(display.note)+'</small>':'')+'</div>';
    };
    // Omit undisclosed metrics completely. A reported zero is a real
    // number and remains visible, as does a current value without a comparator.
    let shown=hasSplit?core.flatMap(([,match,unit])=>{
      const r=exact.returns.find(x=>x.label===match&&x.unit===unit);
      if(!r)return [];
      used.add(r);
      return [r];
    }):exact.returns;
    const extra=hasSplit&&shown.length?exact.returns.filter(r=>!used.has(r)):[];
    if(!shown.length)shown=exact.returns;
    const standard=shown.map(item).join('');
    return '<div class="ip-return-block"><h3>Investeringsavkastning og resultat · '+periodLabel(selected)+' (isolert kvartal)</h3>'+
      '<div class="ip-return-grid'+(hasSplit?' ip-return-grid-standard':'')+'">'+standard+'</div>'+
      (extra.length?'<div class="ip-return-extra">'+extra.map(r=>{const display=returnPresentation(exact.company,r);return '<span><b>'+esc(display.label)+':</b> '+esc((r.value>0?'+':'')+(r.unit==='percent'?pct(r.value):money(r.value,exact.currency)))+' '+priorMarkup(r,exact.currency)+(display.note?' · '+esc(display.note):'')+'</span>'}).join('')+'</div>':'')+
      (!rates.length?'<p class="ip-muted">Prosentavkastning for kvartalet er ikke verifisert. Beløp vist i lokal valuta.</p>':'')+'</div>';
  }

  function html(company,period){
    if(!COMPANIES.has(company))return '';
    const result=select(company,period);
    const head='<section class="panel investment-portfolio-panel" aria-label="Investeringsportefølje for '+esc(company)+'" data-investment-company="'+esc(company)+'"><div class="section-head ip-head"><div><h2>Investeringsportefølje</h2>';
    if(!result||(!result.exact&&!result.allocation)){
      return head+'</div></div><p class="ip-muted">'+(!stamp?'Laster kildebaserte investeringsdata …':'Ingen kildeverifisert porteføljedata for valgt kvartal eller tidligere perioder.')+'</p></section>';
    }
    const {selected,allocation:r}=result;
    const exact=withPrior(result.exact);
    const scope=exact?.scope||r?.scope;
    const stale=r&&r.period!==selected;
    const a=r?.allocation,c=r?.currency||exact.currency;
    const date=r?endDate(r.period):endDate(selected);
    const sources=[exact?.reported_total?.source,...(exact?.returns||[]).flatMap(x=>[x.source,x.prior_source]),r?.allocation?.source,r?.split?.source,r?.split?.free_allocation?.source].filter(sourceOK);
    const links=[...new Map(sources.map(s=>[s.url,s])).values()].map(sourceLink).join(' · ');
    return head+'<p class="hint">'+esc(scope)+' · valgt '+periodLabel(selected)+'</p></div><span class="ip-period">'+(stale?'Fordeling per '+date:'Beholdning per '+date)+'</span></div>'+
      (stale?'<p class="ip-warning">Ny aktivaklassefordeling er ikke verifisert for '+periodLabel(selected)+'. Diagrammet viser siste kildebelagte fordeling per '+date+'.</p>':'')+
      (exact?.reported_total?'<div class="ip-current-total"><span>'+esc(exact.reported_total.label)+' per '+endDate(selected)+'</span><strong>'+amount(exact.reported_total.value,exact.currency)+'</strong></div>':'')+
      returnsHtml(exact,selected,!!r?.split)+
      (a?(r.split?splitBar(r.split,a,c,date):'')+
        '<div class="ip-charts'+(r.split?' ip-charts-dual':'')+'">'+
        pie(a,'Total investeringsportefølje',c,'total',date,stale)+
        (r.split?pie(r.split.free_allocation,'Friportefølje · aktivaklasser',c,'free',date,stale):'')+'</div>':
        '<p class="ip-muted">Ingen kildeverifisert aktivaklassefordeling tilgjengelig.</p>')+
      (!r?.split?'<p class="ip-muted">Ingen separat, kildeverifisert match-/friportefølje for denne rapporteringen.</p>':'')+
      (r?.note||exact?.note?'<p class="ip-note">'+esc(exact?.note||r.note)+(exact&&r&&exact.note!==r.note&&r.note?' '+esc(r.note):'')+'</p>':'')+
      '<p class="ip-source"><strong>Kilder:</strong> '+links+'</p></section>';
  }
  return {html,select,setData,validRecord,validAllocation,hasCompany:c=>COMPANIES.has(c)};
});
