/* Source-only overview. Rank reported quarterly income in NOK, then sort by CR.
   No historical/Group fallback for an unpublished geography or business line. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else {root.FBMarketOverview=api;api.start();}
})(typeof window==='undefined'?globalThis:window,function(){
  'use strict';
  const COMPANIES=['Fremtind','Gjensidige','Tryg','Sampo','Frende','Protector','Storebrand','KLP Skadeforsikring','Alm. Brand'];
  const METRICS=['insurance_revenue','combined_ratio','loss_ratio','expense_ratio'];
  const CORE=['combined_ratio','loss_ratio','expense_ratio'];
  const EXTENDED=['KLP Skadeforsikring','Alm. Brand'];
  const NORWAY_EQUIVALENT=['Frende','KLP Skadeforsikring','Storebrand'];
  const SCOPE_RULES={
    'Gjensidige':['group/all','group/pm','group/bm','norway/all','norway/pm','norway/bm'],
    'Tryg':['group/all','group/pm','group/bm','norway/all'],
    'Fremtind':['group/all','group/pm','group/bm','norway/all','norway/pm','norway/bm'],
    'Sampo':['group/all'],
    'Protector':['group/all','group/bm','norway/all','norway/bm'],
    'Frende':['group/all','norway/all'],
    'Storebrand':['group/all','norway/all'],
    'KLP Skadeforsikring':['group/all','norway/all'],
    'Alm. Brand':['group/all','group/pm','group/bm']
  };
  const BUSINESS_SEGMENT_ISSUERS=['Gjensidige','Tryg','Fremtind','Alm. Brand'];
  // Exact published segment labels only. Nordic segments are explicitly
  // identified, not mislabeled as Norway or as the whole consolidated group.
  const SEGMENTS={
    group:{pm:['private','private nordic','private group','privat','privat nordisk','privat konsern'],
           bm:['commercial','nordic commercial','commercial nordic','commercial group','bedrift','bedrift nordisk','bedrift konsern']},
    norway:{pm:['private norway','norway private','privat norge','norge pm','pm norge'],
            bm:['commercial norway','norway commercial','bedrift norge','norge bm','bm norge']}
  };
  const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const source=v=>typeof v==='string'&&/^https:\/\//.test(v);
  const num=v=>typeof v==='number'&&Number.isFinite(v);
  const format=(v,d=1)=>num(v)?new Intl.NumberFormat('nb-NO',{minimumFractionDigits:d,maximumFractionDigits:d}).format(v):'–';
  const pct=v=>num(v)?format(v)+' %':'Ikke rapportert';
  const growthText=v=>num(v)?(v>0?'+':'')+pct(v):'Ikke rapportert';
  const title=p=>p?'Q'+p.quarter+' '+p.year:'';
  const pretty=c=>c==='Sampo'?'Sampo / If':c;
  const currency=unit=>({NOKm:'NOK',MNOK:'NOK',DKKm:'DKK',MDKK:'DKK',EURm:'EUR',MEUR:'EUR',SEKm:'SEK',MSEK:'SEK'})[unit]||null;
  const basis=r=>{
    const d=(r?.source_definition||'').toLowerCase();
    if(d.startsWith('fremtind apm:'))return 'Forsikringsinntekter (Fremtind APM)';
    if(r?.company==='Storebrand'&&/premiums f\.o\.a\./.test(d))return 'Insurance premiums f.o.a.';
    return /sum driftsinntekter|group operating revenue/.test(d)?'Driftsinntekter':
      /not ifrs insurance revenue|segment premiums|premiums f\.o\.a\.|apm/.test(d)?'Segmentpremier (APM)':'Forsikringsinntekter';
  };
  // Do not admit an explicitly gross or adjusted claims KPI as the net
  // loss component; older rows rely on their verified issuer adapters.
  const nonNetLossLabel=s=>/(?:\b(?:gross|underlying(?:\s+frequency)?|adjusted)\s+(?:claims|loss|risk)\s+ratio\b|\b(?:claims|loss|risk)\s+ratio\s*,?\s*(?:gross|underlying|adjusted)\b|\b(?:brutto|underliggende|justert)\s+skadeprosent\b|\bskadeprosent\s*,?\s*(?:brutto|underliggende|justert)\b)/i.test(s||'');
  const valid=r=>(r.metric!=='loss_ratio'||![r.source_label,r.source_definition].some(nonNetLossLabel))&&COMPANIES.includes(r.company)&&['quarter','ytd'].includes(r.period_type)&&
    ['reported','calculated'].includes(r.status)&&
    ['official_quarterly_report','official_annual_report'].includes(r.source_type)&&
    (r.source_type!=='official_annual_report'||r.quarter===4)&&
    source(r.source_url)&&/^[0-9a-f]{64}$/.test(r.source_sha256||'')&&
    Number.isInteger(r.source_page)&&r.source_page>0&&num(r.value);
  const periodOf=s=>{const m=/^Q([1-4]) (\d{4})$/.exec(s||'');return m?{year:+m[2],quarter:+m[1]}:null;};
  const samePeriod=(a,b)=>a&&b&&a.year===b.year&&a.quarter===b.quarter;
  const cmpPeriod=(a,b)=>a.year-b.year||a.quarter-b.quarter;
  const key=r=>[r.company,r.year,r.quarter,r.period_type,r.scope,r.segment||'',r.metric].join('|');
  function allRows(feed,segments,comparison,context){
    const rows=(feed?.observations||[]).filter(valid);
    const anchors=new Set(rows.filter(r=>r.scope==='group').map(r=>[r.company,r.source_url,r.source_sha256].join('|')));
    for(const c of comparison?.companies||[]){
      const evidence=c.metric_sources?.insurance_revenue;
      if(c.company==='Alm. Brand'&&c.status==='verified_official_pdf_reconciled'&&source(c.source_url)&&
        evidence?.source_url===c.source_url&&/^[0-9a-f]{64}$/.test(evidence.source_sha256||''))
        anchors.add([c.company,c.source_url,evidence.source_sha256].join('|'));
    }
    const index=new Map(rows.map(r=>[key(r),r]));
    for(const r of segments?.observations||[]){
      const note=r.company==='Fremtind'&&r.calculation==='fremtind_reported_apm_segment';
      const anchor=note?r.market_anchor:r;
      if(!valid(r)||r.scope!=='reported_segment'||
        !BUSINESS_SEGMENT_ISSUERS.includes(r.company)||
        !['Private','Commercial'].includes(r.segment)||
        !anchors.has([r.company,anchor?.source_url,anchor?.source_sha256].join('|')))continue;
      if(note&&(!Array.isArray(r.source_documents)||!r.source_documents.length||!r.source_documents.every(d=>source(d.source_url)&&/^[0-9a-f]{64}$/.test(d.source_sha256||'')&&Number.isInteger(d.source_page)&&d.source_page>0)))continue;
      const k=key(r),old=index.get(k);
      if(!old)index.set(k,r);
      else if(Math.abs(old.value-r.value)>.001||old.unit!==r.unit)index.delete(k);
    }
    // Add independently sourced cumulative observations without replacing
    // a verified main-feed observation or accepting a different report hash.
    for(const r of context?.observations||[]){
      if(!valid(r)||r.period_type!=='ytd'||!['reported_segment','norway'].includes(r.scope)||
         !anchors.has([r.company,r.market_anchor?.source_url||r.source_url,r.market_anchor?.source_sha256||r.source_sha256].join('|')))continue;
      if(r.scope==='reported_segment'&&!['Private','Commercial','Private Norway','Commercial Norway'].includes(r.segment))continue;
      const k=key(r);if(!index.has(k))index.set(k,r);
    }
    return [...index.values()];
  }
  function selectUnique(rows,metric){
    const matches=rows.filter(r=>r.metric===metric);
    return matches.length===1?matches[0]:null;
  }
  function choosePeriod(rows,comparison){
    const grouped=new Map();
    for(const r of rows){
      if(r.period_type!=='quarter'||r.scope!=='group'||!['insurance_revenue','combined_ratio'].includes(r.metric))continue;
      const key=[r.company,r.year,r.quarter].join('|');
      if(!grouped.has(key))grouped.set(key,{year:r.year,quarter:r.quarter,metrics:new Set()});
      grouped.get(key).metrics.add(r.metric);
    }
    const choices=[...grouped.values()].filter(x=>x.metrics.size===2).map(({year,quarter})=>({year,quarter}));
    for(const c of comparison?.companies||[]){
      if(!EXTENDED.includes(c.company)||c.status!=='verified_official_pdf_reconciled'||
        !num(c.metrics?.insurance_revenue)||!num(c.metrics?.combined_ratio)||!source(c.source_url))continue;
      const p=periodOf(c.period);if(p)choices.push(p);
    }
    return choices.sort((a,b)=>cmpPeriod(b,a))[0]||null;
  }
  function groupsFor(rows,company,p,scope,market){
    if(!SCOPE_RULES[company]?.includes(scope+'/'+market))return [];
    const current=rows.filter(r=>r.company===company&&samePeriod(r,p));
    // Fremtind's PM/BM note is owner-confirmed to cover the same Norway business.
    // Do not treat the whole Holding result as an observed geographic total.
    if(company==='Fremtind'&&scope==='norway'&&market!=='all'){
      const segment=market==='pm'?'Private':'Commercial';
      return [{rows:current.filter(r=>r.scope==='reported_segment'&&r.segment===segment),
        scope:'reported_segment',segment,displaySegment:segment+' · Norge (rapportert APM)'}];
    }
    if(market==='all'){
      const exact=current.filter(r=>r.scope===scope);
      const income=selectUnique(exact,'insurance_revenue');
      const use=company==='Storebrand'&&!(income?.source_entity==='Storebrand ASA / Insurance segment'||(income?.source_definition||'').includes('Insurance segment'))?[]:exact;
      return [{rows:use,scope,segment:null}];
    }
    // Owner-approved market classification: Protector is commercially
    // oriented (commercial/public/affinity); report totals are its BM proxy.
    // Never reuse Group totals for Norway. No PM allocation is inferred.
    if(company==='Protector'){
      if(market==='pm')return [];
      return [{rows:current.filter(r=>r.scope===scope),scope,segment:null,
        displaySegment:'BM / offentlig og affinity · rapportert total'}];
    }
    const labels=SEGMENTS[scope][market];
    const matching=[...new Set(current.filter(r=>r.scope==='reported_segment'&&labels.includes(String(r.segment||'').toLowerCase().trim())).map(r=>r.segment))];
    if(matching.length!==1)return [];
    return [{rows:current.filter(r=>r.scope==='reported_segment'&&r.segment===matching[0]),scope:'reported_segment',segment:matching[0]}];
  }
  function rowFor(rows,company,p,scope,market){
    const choices=groupsFor(rows,company,p,scope,market);
    if(choices.length!==1)return null;
    const g=choices[0], values=Object.fromEntries(METRICS.map(m=>[m,selectUnique(g.rows,m)]));
    const partialAllowed=company==='Fremtind'&&g.scope==='reported_segment'&&market!=='all';
    if(!values.insurance_revenue||!values.combined_ratio)return null;
    const split=Boolean(values.loss_ratio&&values.expense_ratio);
    if(!split&&!partialAllowed)return null;
    if(Boolean(values.loss_ratio)!==Boolean(values.expense_ratio))return null;
    const revenue=values.insurance_revenue,cur=currency(revenue.unit);
    const cr=values.combined_ratio.value,loss=values.loss_ratio?.value??null,cost=values.expense_ratio?.value??null;
    if(!cur||revenue.value<=0||values.combined_ratio.unit!=='percent'||cr<0||
      (split&&(values.loss_ratio.unit!=='percent'||values.expense_ratio.unit!=='percent'||Math.min(loss,cost)<0||Math.abs(cr-loss-cost)>.25)))return null;
    const prior=rows.filter(r=>r.company===company&&r.year===p.year-1&&r.quarter===p.quarter&&r.scope===g.scope&&(g.scope!=='reported_segment'||r.segment===g.segment));
    const priorRev=selectUnique(prior,'insurance_revenue');
    const reported=selectUnique(g.rows,'insurance_revenue_growth');
    const growth=company==='Fremtind'&&g.scope==='reported_segment'&&reported?.unit==='percent'&&reported.status==='reported'?reported.value:priorRev&&priorRev.value>0&&priorRev.unit===revenue.unit&&basis(priorRev)===basis(revenue)?
      (revenue.value/priorRev.value-1)*100:reported?.unit==='percent'?reported.value:null;
    const deltas={};
    for(const key of CORE){
      const old=selectUnique(prior,key);
      deltas[key]=values[key]&&old&&old.unit==='percent'&&basis(old)===basis(values[key])?values[key].value-old.value:null;
    }
    const evidence=[...Object.values(values).filter(Boolean),...prior.filter(r=>METRICS.includes(r.metric)),...g.rows.filter(r=>r.metric==='insurance_revenue_growth')];
    const sources=[...new Map(evidence.flatMap(r=>[r,...(r.source_documents||[])]).filter(d=>source(d.source_url)).map(d=>[[d.source_url,d.source_sha256,d.source_page].join('|'),{url:d.source_url,sha256:d.source_sha256,page:d.source_page}])).values()];
    return {company,segment:g.displaySegment||g.segment,source:revenue.source_url,sources,revenue:revenue.value,currency:cur,
      revenueBasis:basis(revenue),cr,loss,cost,growth,deltas,split,calculatedCR:values.combined_ratio.status==='calculated'};
  }
  function fremtindNorway(rows,p){
    const pm=rowFor(rows,'Fremtind',p,'norway','pm'),bm=rowFor(rows,'Fremtind',p,'norway','bm');
    if(!pm||!bm||pm.currency!=='NOK'||bm.currency!=='NOK'||pm.source!==bm.source)return rowFor(rows,'Fremtind',p,'norway','all');
    if(!pm.split||!bm.split){
      // Owner confirms both business segments equal Norway. APM segment
      // amounts must reconcile to the reported complete Group total before
      // it can be reused. The partial-CR exception remains PM/BM only.
      const group=rowFor(rows,'Fremtind',p,'group','all');
      if(group?.split&&pm.revenueBasis==='Forsikringsinntekter (Fremtind APM)'&&bm.revenueBasis===pm.revenueBasis&&
         group.currency==='NOK'&&group.source===pm.source&&Math.abs(group.revenue-pm.revenue-bm.revenue)<=3)
        return {...group,segment:'PM + BM · Norge (rapportert APM-total)'};
      return rowFor(rows,'Fremtind',p,'norway','all');
    }
    const revenue=pm.revenue+bm.revenue;
    const weighted=k=>(pm[k]*pm.revenue+bm[k]*bm.revenue)/revenue;
    let growth=null;
    if(num(pm.growth)&&num(bm.growth)&&pm.growth>-100&&bm.growth>-100){
      const old=pm.revenue/(1+pm.growth/100)+bm.revenue/(1+bm.growth/100);
      growth=(revenue/old-1)*100;
    }
    const deltas={};
    for(const [k,short] of [['combined_ratio','cr'],['loss_ratio','loss'],['expense_ratio','cost']]){
      if(num(pm.deltas[k])&&num(bm.deltas[k])&&num(pm.growth)&&num(bm.growth)&&pm.growth>-100&&bm.growth>-100){
        const a=pm.revenue/(1+pm.growth/100),b=bm.revenue/(1+bm.growth/100);
        deltas[k]=weighted(short)-((pm[short]-pm.deltas[k])*a+(bm[short]-bm.deltas[k])*b)/(a+b);
      }
    }
    return {company:'Fremtind',segment:'PM + BM · Norge (beregnet)',source:pm.source,sources:[...(pm.sources||[]),...(bm.sources||[])],revenue,currency:'NOK',revenueBasis:pm.revenueBasis,
      cr:weighted('cr'),loss:weighted('loss'),cost:weighted('cost'),growth,deltas,split:true};
  }
  function extendedRow(c,p){
    if(!EXTENDED.includes(c.company)||c.status!=='verified_official_pdf_reconciled'||!samePeriod(periodOf(c.period),p)||!source(c.source_url))return null;
    const m=p.mode==='ytd'?(c.ytd_metrics||{}):(c.metrics||{});
    if(METRICS.some(k=>!num(m[k]))||m.insurance_revenue<=0||
      !['NOK','DKK','EUR','SEK'].includes(c.currency)||Math.min(m.loss_ratio,m.expense_ratio,m.combined_ratio)<0||
      Math.abs(m.combined_ratio-m.loss_ratio-m.expense_ratio)>.25)return null;
    return {company:c.company,segment:null,source:c.source_url,sources:Object.values(p.mode==='ytd'?(c.ytd_metric_sources||{}):(c.metric_sources||{})).filter(d=>source(d.source_url)).map(d=>({url:d.source_url,sha256:d.source_sha256,page:d.source_page})),revenue:m.insurance_revenue,currency:c.currency,
      revenueBasis:'Forsikringsinntekter',cr:m.combined_ratio,loss:m.loss_ratio,cost:m.expense_ratio,
      growth:num(m.insurance_revenue_growth)?m.insurance_revenue_growth:null,deltas:{}};
  }
  function model(feed,comparison,fx,scope='group',market='all',segments=null,mode='quarter',context=null){
    mode=mode==='ytd'?'ytd':'quarter';
    const all=allRows(feed,segments,comparison,context),period=choosePeriod(all,comparison);
    const p=period?{...period,mode}:null;
    const rows=all.filter(r=>r.period_type===mode);
    if(!p)return {period:null,eligible:[],selected:[],missing:COMPANIES.slice(),fxMissing:[],reported:0};
    const eligible=[];
    for(const company of COMPANIES){
      if(!SCOPE_RULES[company]?.includes(scope+'/'+market))continue;
      const equivalent=scope==='norway'&&market==='all'&&NORWAY_EQUIVALENT.includes(company);
      const actualScope=equivalent?'group':scope;
      let r=company==='Fremtind'&&scope==='norway'&&market==='all'?fremtindNorway(rows,p):rowFor(rows,company,p,actualScope,market);
      if(!r&&actualScope==='group'&&market==='all'&&EXTENDED.includes(company)){
        r=extendedRow((comparison?.companies||[]).find(c=>c.company===company)||{},p);
      }
      if(r)eligible.push({...r,scope,market,periodType:mode});
    }
    const rates=(mode==='ytd'?fx?.periods?.[title(p)]?.ytd_rates:fx?.periods?.[title(p)]?.rates)||{};
    const rate=cur=>cur==='NOK'?1:(num(rates[cur])&&rates[cur]>0?rates[cur]:null);
    const fxMissing=eligible.filter(r=>rate(r.currency)===null).map(r=>r.company);
    // Ranking is not a "top five" if some eligible issuers are unrankable.
    const ranked=fxMissing.length?[]:eligible.map(r=>({...r,revenueNok:r.revenue*rate(r.currency)}))
      .sort((a,b)=>b.revenueNok-a.revenueNok||a.company.localeCompare(b.company,'nb'));
    const selected=ranked.slice(0,5).sort((a,b)=>a.cr-b.cr||b.revenueNok-a.revenueNok||a.company.localeCompare(b.company,'nb'));
    const reported=COMPANIES.filter(c=>rowFor(rows,c,p,'group','all')||
      extendedRow((comparison?.companies||[]).find(r=>r.company===c)||{},p)).length;
    return {period,mode,eligible,selected,missing:COMPANIES.filter(c=>!eligible.some(r=>r.company===c)),fxMissing,reported};
  }
  const median=values=>{
    const v=values.filter(num).sort((a,b)=>a-b),i=Math.floor(v.length/2);
    return !v.length?null:v.length%2?v[i]:(v[i-1]+v[i])/2;
  };
  const pp=v=>format(Math.abs(v))+' prosentpoeng';
  const DRIVER_LABELS={
    price:'premie- og prisjusteringer',
    volume_up:'økt forsikringsvolum',
    volume_down:'lavere volum i deler av porteføljen',
    customer_inflow:'kundetilgang gjennom distribusjonssamarbeid',
    customer_growth:'vekst i kundebestanden',
    policy_count_growth:'vekst i antall forsikringer',
    uk_lcp_growth:'vekst i rapportert britisk LCP-bestand',
    retail_growth:'vekst i privatkundesegmentet',
    gwp_lcy_higher:'valutaeffekt på bruttopremievekst',
    volume_pm_products:'volumvekst innen eiendom, person og reise',
    portfolio_growth:'porteføljevekst i utvalgte segmenter',
    retention_up:'bedret kundelojalitet',
    risk_selection:'selektiv risikoutvelgelse og prioritering av lønnsom vekst',
    competition:'konkurransepress i enkelte næringssegmenter'
  };
  const joinNatural=xs=>xs.length<2?(xs[0]||''):xs.slice(0,-1).join(', ')+' og '+xs.at(-1);
  function scopedInsights(m,scope,market,context){
    const names=new Set(m.eligible.map(r=>r.company)),period=title(m.period),mode=m.mode||'quarter';
    return (context?.insights||[]).filter(x=>x.period===period&&x.source_document_period===period&&x.period_type===mode&&names.has(x.company)&&source(x.source_url)&&
      ['official_quarterly_report','official_results_presentation'].includes(x.source_type)&&
      /^[0-9a-f]{64}$/.test(x.source_sha256||'')&&Number.isInteger(x.source_page)&&x.source_page>0&&
      Array.isArray(x.views)&&x.views.includes(scope+'/'+market)&&typeof x.text==='string');
  }
  // Prefer specific, sourced explanations to label-only keyword lists.
  // Keep the numeric opening compact; never pad sparse early-quarter coverage.
  const wordCount=s=>String(s||'').trim().split(/\s+/).filter(Boolean).length;
  function explanatoryText(scoped,theme){
    const items=scoped.filter(x=>x.theme===theme&&typeof x.topic==='string'&&num(x.priority)&&typeof x.evidence==='string'&&x.evidence.trim()&&x.text.trim());
    const sorted=[...items].sort((a,b)=>b.priority-a.priority||a.company.localeCompare(b.company,'nb')||a.source_page-b.source_page);
    return [...new Map(sorted.reverse().map(x=>[x.company+'|'+x.topic,x])).values()].reverse().sort((a,b)=>b.priority-a.priority);
  }
  // A company's report is evidence about that company, not the whole market.
  // Keep the source issuer attached to every specific explanatory sentence.
  function attributedInsight(item){
    const text=String(item.text||'').trim();
    if(!text||!item.company)return text;
    const name=pretty(item.company);
    const escaped=item.company.replace(/[.*+?^{()|[\]\\]/g,'\\$&');
    if(new RegExp('(?:^|[^\\p{L}\\p{N}])'+escaped+'(?=$|[^\\p{L}\\p{N}])','iu').test(text))return text;
    return name+' omtaler dette i rapporten. '+text;
  }
  const TREND_LABELS={
    price:'premie- og prisjusteringer',
    volume:'økt forsikringsvolum',
    distribution:'kundetilgang gjennom distribusjonssamarbeid',
    customers:'vekst i kundebestanden',
    policies:'vekst i antall forsikringer',
    retail:'vekst i privatkundesegmentet',
    retention:'bedret kundelojalitet',
    volume_down:'lavere volum i deler av porteføljene',
    selection:'selektiv risikoutvelgelse',
    competition:'konkurransepress',
    frequency:'lavere skadefrekvens',
    underlying:'bedre underliggende skadeprosent',
    weather:'lavere værskadebelastning',
    runoff:'avviklingsgevinster',
    large_lower:'lavere storskadebelastning',
    large_higher:'høyere storskadebelastning',
    cost_control:'stram kostnadskontroll',cost_scale:'bedre kostnadsdekning fra økte inntekter',
    runoff_lower:'svakere avviklingsresultater',reinsurance:'lavere gjenforsikringskostnader'
  };
  const GROWTH_TREND_KEYS={
    price:['price'],volume_up:['volume'],volume_pm_products:['volume'],portfolio_growth:['volume'],
    customer_inflow:['distribution'],customer_growth:['customers'],policy_count_growth:['policies'],
    retail_growth:['retail'],retention_up:['retention'],volume_down:['volume_down'],
    risk_selection:['selection'],competition:['competition']
  };
  const PROFIT_TREND_KEYS={
    lower_claim_frequency:['frequency'],underlying_loss_improved:['underlying'],
    weather_lower:['weather'],runoff_gains:['runoff']
  };
  const EXPLANATION_TREND_KEYS={
    premium_adjustment:['price'],pm_product_volumes:['price','volume'],pm_price_volume:['price','volume'],
    pm_inflation_moderation:['price','volume'],group_ytd_price_volume:['price','volume'],
    bank_distribution:['distribution'],bm_selectivity:['selection','price'],bm_soft_market:['selection'],
    bm_churn_renewals:['volume_down'],retail_growth:['retail'],
    motor_property_frequency:['frequency'],motor_frequency:['frequency'],commercial_frequency:['frequency'],
    mid_sized_claims:['frequency'],motor_pricing:['underlying'],commercial_pricing_selection:['underlying'],
    weather_major_claims:['weather','large_lower','underlying'],pm_weather_runoff:['weather'],
    pm_weather_ytd:['weather','runoff'],private_weather_ytd:['weather'],commercial_ytd_weather:['weather'],
    group_weather:['weather'],private_runoff_ytd:['runoff'],runoff_property:['runoff','large_lower'],
    revenue_scale_efficiency:['cost_control','cost_scale'],cost_control:['cost_control'],
    runoff_offset:['weather','large_lower','underlying','runoff_lower'],commercial_ytd_runoff:['large_lower','runoff_lower'],reinsurance_cost:['reinsurance','underlying']
  };
  function insightTrendKeys(x){
    if(x.theme==='growth_driver')return GROWTH_TREND_KEYS[x.driver]||[];
    if(x.theme==='profit_driver')return PROFIT_TREND_KEYS[x.driver]||[];
    if(x.theme==='large_claims'){
      if(/lavere storskad/i.test(x.text))return ['large_lower'];
      if(/høyere storskad/i.test(x.text))return ['large_higher'];
    }
    if(/^(growth|loss|cost)_explanation$/.test(x.theme||''))return EXPLANATION_TREND_KEYS[x.topic]||[];
    return [];
  }
  function trendEvidence(scoped){
    const support=new Map();
    for(const x of scoped){
      // Report + presentation + several pages from the same issuer still
      // count as just ONE issuer. Do not generalise a single observation.
      if(x.theme!=='large_claims'&&!(typeof x.evidence==='string'&&x.evidence.trim()))continue;
      for(const k of insightTrendKeys(x)){
        if(!support.has(k))support.set(k,new Set());
        support.get(k).add(x.company);
      }
    }
    return support;
  }
  const cap=s=>s.charAt(0).toUpperCase()+s.slice(1);
  const possessive=s=>/[sxz]$/i.test(s)?s+'’':s+'s';
  function oneTopic(scoped,key){
    return scoped.filter(x=>x.topic===key&&/_explanation$/.test(x.theme)&&typeof x.evidence==='string'&&x.evidence.trim()).sort((a,b)=>(b.priority||0)-(a.priority||0))[0];
  }
  function mechanism(support,keys,shared,limited){
    const a=keys.filter(k=>(support.get(k)?.size||0)>=2).map(k=>TREND_LABELS[k]);
    const b=keys.filter(k=>support.get(k)?.size===1).map(k=>TREND_LABELS[k]);
    return [a.length?shared(joinNatural(a)):null,b.length?limited(joinNatural(b),a.length>0):null].filter(Boolean);
  }
  function specific(x){
    if(!x?.company||!x.text)return '';
    const name=x.company,g=possessive(name);
    let t=x.text.trim(),recent=/^I siste kvartal:\s*/i.test(t);
    t=t.replace(/^I siste kvartal:\s*/i,'');
    let s=t;
    switch(x.topic){
      case 'named_fire':
        s=t.replace(/belastet netto storskader/i,'belastet '+g+' netto storskader').replace(/kostet (.+?) netto i kvartalet/i,'kostet '+name+' $1 netto i kvartalet').replace(/ga storskader/i,'ga '+name+' storskader');break;
      case 'pm_fire':s=t.replace(/i privatporteføljen/i,'i '+g+' privatportefølje');break;
      case 'bm_large_loss':s=t.replace(/i en bedriftsportefølje/i,'i '+g+' bedriftsportefølje');break;
      case 'large_loss_ytd':s=t.replace(/^Netto storskader/i,g+' netto storskader');break;
      case 'weather_offset':s=t.replace(/^I samme portefølje/i,'Hos '+name);break;
      case 'motor_distribution':
        s=t.replace(/^Nye bilforsikringspartnerskap/i,g+' nye bilforsikringspartnerskap').replace(/^Nytt bilforsikringssamarbeid (.+?) er lansert for å/i,name+' har lansert et nytt bilforsikringssamarbeid $1 for å');break;
      case 'workers_comp_provision':s=t.replace(/^Dansk høyesterettsdom om yrkesskadeforsikring har medført/i,'For '+name+' har en dansk høyesterettsdom om yrkesskadeforsikring medført');break;
      case 'workers_comp_current':s=t.replace(/i en bedriftsportefølje/i,'i '+g+' bedriftsportefølje');break;
      case 'workers_comp_adjusted':{
        const detail=t.match(/Hos [\s\S]+$/);
        s=detail?'Den danske yrkesskadeavsetningen påvirker '+g+' rapporterte lønnsomhet. '+detail[0]:t.replace(/^Dansk (yrkesskadeavsetning|avsetning) /i,'Den danske $1 hos '+name+' ');break;
      }
      case 'revenue_recognition_base':
        s=t.replace(/^Fjorårets engangseffekt fra inntektsføring/i,'Fjorårets engangseffekt fra inntektsføring hos '+name);
        if(s===t)s=t.replace(/fra boligselgerforsikring i sammenligningskvartalet/i,'fra boligselgerforsikring hos '+name+' i sammenligningskvartalet');break;
      case 'fire_mutual_exit':s=t.replace(/^Avsluttede brannkasseavtaler/i,g+' avsluttede brannkasseavtaler');break;
      case 'realised_synergies':s=t.replace(/^Integrasjonen av Eika fortsetter/i,'Hos '+name+' fortsetter integrasjonen av Eika');break;
      case 'expense_reclassification':s=t.replace(/^I en norsk portefølje/i,'Hos '+name);break;
      case 'personnel_expenses':s=t.replace(/har bidratt til/i,'har hos '+name+' bidratt til');break;
      case 'lower_revenue_denominator':s=t.replace(/i en dansk bedriftsportefølje/i,'i '+g+' bedriftsportefølje');break;
      case 'currency_gwp':s=t.replace(/i en kommersiell portefølje/i,'hos '+name);break;
      case 'uk_volume':s=t.replace(/^Britisk privatforsikring/i,g+' britiske privatforsikring');break;
    }
    // Keep source company even for unknown future extraction topics.
    if(s===t)s=attributedInsight({...x,text:t});
    if(recent){
      if(/^Brannen i /.test(s))s=s.replace(/^Brannen i /,'Brannen i ').replace(/ (belastet|utgjorde|kostet) /,' $1 i siste kvartal ');
      else s='I siste kvartal rapporterte '+name+' følgende forhold. '+s;
    }
    return s;
  }
  function appendWithin(target,items,maxWords=116){
    for(const t of items){
      if(!t||target.includes(t)||wordCount(target.join(' '))+wordCount(t)>maxWords)continue;
      target.push(t);
    }
  }
  function growthNarrative(scoped,support,market){
    const text=mechanism(support,['price','volume'],
      x=>'På tvers av selskapene er '+x+' viktige bidrag til inntektsutviklingen.',
      (x,both)=>'I deler av markedet knyttes '+(both?'utviklingen også':'inntektsutviklingen')+' til '+x+'.');
    if(oneTopic(scoped,'pm_product_volumes')&&market!=='bm')text.push('I deler av privatmarkedet øker volumene særlig innen eiendom, person og reise, mens bilvolumet er mer stabilt.');
    else if(oneTopic(scoped,'pm_inflation_moderation')&&market!=='bm')text.push('I deler av privatmarkedet avtar bidraget fra prisgrep etter hvert som skadeinflasjonen dempes.');
    text.push(...mechanism(support,['volume_down','selection','competition'],
      x=>'På den andre siden begrenses veksten av '+x+' hos flere aktører.',
      (x,both)=>'Veksten bremses '+(both?'også ':'')+'i deler av '+(market==='pm'?'privatmarkedet':'bedriftsmarkedet')+' av '+x+'.'));
    if(oneTopic(scoped,'bm_churn_renewals')&&market!=='pm')text.push('Svakere fornyelser og tap av store bedriftskunder demper veksten i enkelte porteføljer, mens SMB-porteføljen utvikler seg bedre der dette er rapportert.');
    text.push(...mechanism(support,['distribution','customers','policies','retail','retention'],
      x=>cap(x)+' støtter også utviklingen hos flere aktører.',
      (x,both)=>'Rapporteringen viser '+(both?'i tillegg ':'')+x+' i deler av markedet.'));
    const unusual=explanatoryText(scoped,'growth_explanation').filter(x=>!insightTrendKeys(x).length&&!['uk_volume','currency_gwp'].includes(x.topic));
    if(!text.length)text.push(...unusual.slice(0,2).map(specific));
    // A materially different growth definition is worth identifying.
    const currency=oneTopic(scoped,'currency_gwp'),uk=oneTopic(scoped,'uk_volume');
    if(currency&&market==='bm')text.push(specific(currency));
    else if(!text.length&&(currency||uk))text.push(specific(currency||uk));
    return text;
  }
  function profitNarrative(scoped,support,scope,market,delta,costDelta){
    const text=mechanism(support,['frequency','underlying'],
      x=>'Flere rapporter trekker frem '+x+' som forklaring på utviklingen i skaderesultatet.',
      (x,both)=>'I deler av markedet forklares skaderesultatet '+(both?'også ':'')+'med '+x+'.');
    const adverse=oneTopic(scoped,'workers_comp_adjusted');
    if(adverse&&delta>.05)text.push(specific(adverse));
    text.push(...mechanism(support,['weather','large_lower','runoff','reinsurance'],
      x=>'I tillegg har '+x+' bidratt positivt hos flere aktører.',
      (x,both)=>'I enkelte porteføljer har '+x+' '+(both?'i tillegg ':'')+'bidratt positivt.'));
    if(support.has('runoff_lower'))text.push('Svakere avviklingsresultater trekker i motsatt retning i deler av bedriftsmarkedet.');
    if(support.has('large_higher'))text.push('Større storskadebelastning trekker samtidig ned lønnsomheten der dette er rapportert.');
    if(adverse&&!(delta>.05))text.push(specific(adverse));
    const cost=mechanism(support,['cost_control','cost_scale'],
      x=>'På kostnadssiden fremhever flere aktører '+x+'.',
      x=>'I deler av markedet fremheves '+x+'.');
    text.push(...cost);
    const regional=oneTopic(scoped,'private_cost_context');
    if(regional&&scope==='norway'&&market==='pm')text.push('For den samlede privatporteføljen er bedre kostnadsdekning og kostnadsdisiplin rapportert, men bidragene er ikke separat tallfestet for Norge.');
    const account=oneTopic(scoped,'expense_reclassification')||oneTopic(scoped,'personnel_expenses')||oneTopic(scoped,'lower_revenue_denominator');
    if(account)text.push(specific(account));
    const unknown=explanatoryText(scoped,'loss_explanation').concat(explanatoryText(scoped,'cost_explanation')).filter(x=>!insightTrendKeys(x).length&&!['workers_comp_adjusted','expense_reclassification','personnel_expenses','lower_revenue_denominator','private_cost_context'].includes(x.topic));
    // A new explanation outside the shared vocabulary remains a sourced example.
    text.push(...unknown.filter(x=>!text.some(s=>s.includes(x.text))).slice(0,2).map(specific));
    if(!cost.length&&!account&&!regional&&num(costDelta)&&!unknown.some(x=>x.theme==='cost_explanation'))text.push(Math.abs(costDelta)<=.05?'Den stabile kostnadsandelen tilsier at endringen i CR først og fremst må ses i sammenheng med skadeutviklingen.':'Rapportene gir foreløpig ingen entydig felles forklaring på kostnadsutviklingen.');
    return text;
  }
  function eventNarrative(scoped,market,support){
    const es=explanatoryText(scoped,'event_explanation'),chosen=[];
    const rank=x=>x.priority+(market==='all'&&x.topic==='named_fire'?12:0)-(market==='all'&&/^(bm_large_loss|pm_fire)$/.test(x.topic)?22:0)+(x.topic==='workers_comp_provision'?8:0)-(x.topic==='weather_offset'?35:0);
    const family=x=>/^(named_fire|pm_fire|bm_large_loss|large_loss_ytd)$/.test(x.topic)?'large_loss':/workers_comp/.test(x.topic)?'ruling':x.topic;
    for(const e of es.slice().sort((a,b)=>rank(b)-rank(a))){
      if(chosen.some(x=>x.company===e.company&&family(x)===family(e)))continue;
      chosen.push(e);
    }
    if(!chosen.length){
      const events=scoped.filter(x=>/^(regulation|material_event|weather|strategy|operations|investment|inflation|competition|large_claims)$/.test(x.theme||'')&&!/lavere storskad|høyere storskad|oppgir netto storskader på/i.test(x.text));
      for(const e of events)if(!chosen.some(x=>x.company===e.company&&x.text===e.text))chosen.push(e);
    }
    const text=[],preferred=chosen.slice(0,3);
    if(preferred.length>1&&preferred.some(x=>/large_loss|named_fire|pm_fire|bm_large_loss|workers_comp|regulation/.test(x.topic||x.theme)))text.push('Enkelthendelser gir viktige nyanser til bildet av den løpende forsikringsdriften.');
    const ordered=preferred.filter(x=>x.topic!=='motor_distribution').concat(preferred.filter(x=>x.topic==='motor_distribution'));
    for(const x of ordered){
      let t=specific(x);
      if(x.topic==='motor_distribution'&&text.length){
        const m=t.match(/^(.+?) skal (.+)$/);
        if(m)t='På distribusjonssiden skal '+m[1]+' '+m[2];
      }
      appendWithin(text,[t],115);
    }
    if(!text.length)text.push(...mechanism(support,['large_lower','large_higher'],x=>cap(x)+' er rapportert hos flere aktører.',x=>'I deler av markedet er '+x+' rapportert.'));
    if(!text.length)text.push('Ingen vesentlig særhendelse er dokumentert for valgt marked og periode.');
    return text;
  }
  function comments(m,editorial,scope,market,context=null,otherMode=null,priorView=null){
    const rows=m.eligible,period=title(m.period),mode=m.mode||'quarter';
    // Market commentary only uses period-specific reports and results decks.
    // Editorial/news remains available on the existing summary page, not here.
    const scoped=scopedInsights(m,scope,market,context),support=trendEvidence(scoped);
    const growth=[],cr=[];
    const comparable=rows.filter(r=>num(r.growth)),med=median(comparable.map(r=>r.growth));
    if(num(med)){
      const positive=comparable.filter(r=>r.growth>.05).length;
      const negative=comparable.filter(r=>r.growth<-.05).length;
      const breadth=comparable.length>=3?(positive/comparable.length>=.8?'Veksten er bredt fundert. ':negative/comparable.length>=.8?'Inntektsnedgangen er bredt fundert. ':'Vekstbildet er sammensatt. '):'';
      const measure=comparable.length>1?'Medianveksten blant aktørene er ':pretty(comparable[0].company)+' rapporterer inntektsvekst på ';
      growth.push(breadth+measure+growthText(med)+' mot samme periode i fjor.');
      // Adjacent archived quarter, same issuers and revenue definitions.
      const prior=priorView?.model;
      const adjacent=prior?.period&&m.period&&m.period.year*4+m.period.quarter===prior.period.year*4+prior.period.quarter+1;
      let comparedHistory=false;
      if(mode==='quarter'&&prior?.mode==='quarter'&&adjacent){
        const pairs=comparable.map(r=>[r,prior.eligible.find(x=>x.company===r.company&&x.revenueBasis===r.revenueBasis&&num(x.growth))]).filter(([,x])=>x);
        const dif=median(pairs.map(([a,b])=>a.growth-b.growth));
        if(pairs.length>=2&&num(dif)&&Math.abs(dif)>=.3){
          growth.push('Årsveksttakten har '+(dif>0?'økt':'avtatt')+' med '+pp(dif)+' fra forrige kvartal på samme sammenlignbare utvalg (median).');
          comparedHistory=true;
        }
      }
      if(!comparedHistory&&m.period?.quarter>1&&otherMode&&samePeriod(m.period,otherMode.period)&&otherMode.mode!==mode){
        const pairs=comparable.map(r=>[r,otherMode.eligible.find(x=>x.company===r.company&&x.revenueBasis===r.revenueBasis&&num(x.growth))]).filter(([,x])=>x);
        const dif=median(pairs.map(([a,b])=>mode==='quarter'?a.growth-b.growth:b.growth-a.growth));
        if(pairs.length>=2&&num(dif)&&Math.abs(dif)>=.3)
          growth.push('Veksttakten i siste kvartal ligger '+pp(dif)+' '+(dif>0?'over':'under')+' HIÅ-tempoet målt på samme aktører (median).');
      }
    }else growth.push('Inntektsvekst er foreløpig ikke tilgjengelig.');
    const reasons=growthNarrative(scoped,support,market);
    appendWithin(growth,reasons,110);
    if(!reasons.length&&comparable.length)appendWithin(growth,['Rapportene gir foreløpig ikke grunnlag for å forklare veksten med en sammenlignbar pris- og volumsplitt.'],110);
    const crRows=rows.filter(r=>num(r.deltas?.combined_ratio));
    const dcr=median(crRows.map(r=>r.deltas.combined_ratio));
    if(num(dcr)){
      cr.push((crRows.length===1?'Hos '+pretty(crRows[0].company)+' er lønnsomheten ': 'Lønnsomheten ')+(crRows.length===1?(dcr<-.05?'styrket':dcr>.05?'svekket':'omtrent uendret'):(dcr<-.05?'er styrket':dcr>.05?'er svekket':'er omtrent uendret'))+' mot samme periode i fjor'+
        (Math.abs(dcr)>.05?', med '+pp(dcr)+' '+(dcr<0?'lavere':'høyere')+' CR målt som '+(crRows.length>1?'medianendring':'rapportert endring'):'')+'.');
      const paired=crRows.filter(r=>num(r.deltas.loss_ratio)&&num(r.deltas.expense_ratio));
      const dl=median(paired.map(r=>r.deltas.loss_ratio)),dc=median(paired.map(r=>r.deltas.expense_ratio));
      if(num(dl)&&num(dc)){
        const change=(label,x)=>label+' er '+(x<-.05?pp(x)+' lavere':x>.05?pp(x)+' høyere':'omtrent uendret');
        cr.push((paired.length===1?'Hos '+pretty(paired[0].company)+' er '+change('netto skadeprosent',dl).replace('netto skadeprosent er','netto skadeprosent'):change('Netto skadeprosent',dl))+', mens '+change('kostnadsprosenten',dc)+'. '+(paired.length>1?'Målt som medianendringer på samme utvalg.':'Basert på tilgjengelig sammenlignbar splitt.'));
      }
    }else{
      const levels=rows.filter(r=>num(r.cr)),level=median(levels.map(r=>r.cr));
      cr.push(num(level)?(levels.length===1?'Hos '+pretty(levels[0].company)+' ligger CR på ':'CR ligger på ')+pct(level)+(levels.length>1?' målt som median':'')+'. Sammenlignbare endringstall mangler.':'CR er foreløpig ikke tilgjengelig.');
    }
    const paired=crRows.filter(r=>num(r.deltas.loss_ratio)&&num(r.deltas.expense_ratio));
    const dc=median(paired.map(r=>r.deltas.expense_ratio));
    const profit=profitNarrative(scoped,support,scope,market,dcr,dc);
    appendWithin(cr,profit,120);
    if(!profit.length&&crRows.length)appendWithin(cr,['Rapportene gir ennå ingen entydig forklaring på utviklingen i netto skadeprosent og kostnadsprosent.'],120);
    const events=eventNarrative(scoped,market,support);
    return [{label:'Inntektsvekst',paragraphs:[safe(growth.join(' '))]},{label:'CR – skade- og kostnadsprosent',paragraphs:[safe(cr.join(' '))]},{label:'Enkelthendelser og særtrekk',paragraphs:[safe(events.join(' '))]}];
  }
  const viewKey=(scope,market,mode)=>[scope,market,mode].join('/');
  function makeView(feed,comparison,fx,segments,context,editorial,scope,market,mode,priorView=null){
    const m=model(feed,comparison,fx,scope,market,segments,mode,context);
    const otherMode=m.period?.quarter>1?model(feed,comparison,fx,scope,market,segments,mode==='ytd'?'quarter':'ytd',context):null;
    const notes=scopedInsights(m,scope,market,context);
    const links=[...(priorView?.sources||[]).filter(d=>/^[0-9a-f]{64}$/.test(d.sha256||'')&&Number.isInteger(d.page)&&d.page>0),...(otherMode?.eligible||[]).flatMap(r=>(r.sources||[]).map(d=>({...d,name:pretty(r.company)}))),...m.eligible.flatMap(r=>[{name:pretty(r.company),url:r.source},...(r.sources||[]).map(d=>({...d,name:pretty(r.company)}))]),...notes.map(x=>({name:pretty(x.company),url:x.source_url,sha256:x.source_sha256,page:x.source_page,source_type:x.source_type}))];
    return {model:m,comments:comments(m,editorial,scope,market,context,otherMode,priorView),sources:[...new Map(links.filter(x=>source(x.url)).map(x=>[[x.url,x.sha256||'',x.page||''].join('|'),x])).values()]};
  }
  function archivedView(archive,requested,scope,market,mode){
    const label=requested==='latest'?archive?.active_period:requested,entry=archive?.periods?.[label],view=entry?.views?.[viewKey(scope,market,mode)];
    if(!periodOf(label)||!view||title(view.model?.period)!==label||view.model.mode!==mode)return null;
    return {...view,locked:entry.locked===true};
  }
  // Both trend charts use the SAME five consecutive isolated quarters.
  function timeline(p,count=5){
    if(!p||!Number.isInteger(p.year)||!Number.isInteger(p.quarter)||p.quarter<1||p.quarter>4)return [];
    const n=p.year*4+p.quarter-1;
    return Array.from({length:count},(_,i)=>{const v=n-count+1+i;return 'Q'+(v%4+1)+' '+Math.floor(v/4);});
  }
  function profitabilityHistory(feed,context,archive,p){
    const periods=timeline(p),observations=(feed?.observations||[]).filter(valid);
    const historic=context?.profitability_history?.points||[];
    const series=COMPANIES.map(company=>{
      const points=periods.map(label=>{
        const q=periodOf(label);
        const rows=observations.filter(r=>r.company===company&&samePeriod(r,q)&&r.scope==='group'&&r.period_type==='quarter'&&r.unit==='percent');
        const read=metric=>selectUnique(rows,metric);
        const cr=read('combined_ratio'),loss=read('loss_ratio'),cost=read('expense_ratio');
        const evidence=r=>r?{source_url:r.source_url,source_sha256:r.source_sha256,source_page:r.source_page,method:r.status}:null;
        let point=cr?{cr:cr.value,loss:loss?.value??null,cost:cost?.value??null,roe:read('return_on_equity')?.value??null,source_url:cr.source_url,source_sha256:cr.source_sha256,source_page:cr.source_page,method:cr.status,metricEvidence:{cr:evidence(cr),loss:evidence(loss),cost:evidence(cost)}}:null;
        if(point&&!num(point.roe)){
          const ytd=observations.filter(r=>r.company===company&&samePeriod(r,q)&&r.scope==='group'&&r.period_type==='ytd'&&r.unit==='percent');
          const roe=selectUnique(ytd,'return_on_equity');
          if(roe){point.roe=roe.value;point.roeBasis='HIÅ';}
        }
        if(EXTENDED.includes(company)){
          const matches=historic.filter(r=>r.company===company&&r.period===label&&r.period_type==='quarter'&&r.status==='verified'&&source(r.source_url)&&/^[0-9a-f]{64}$/.test(r.source_sha256||'')&&Number.isInteger(r.source_page)&&r.source_page>0&&num(r.cr)&&r.cr>=0);
          point=matches.length===1?{...matches[0]}:null;
          if(point&&!num(point.roe)){
            const roe=selectUnique(supplementaryCompanyRows(context).filter(r=>r.company===company&&r.scope==='group'&&r.period_type==='quarter'&&samePeriod(r,q)),'return_on_equity');
            if(roe){point.roe=roe.value;point.roe_evidence=roe;}
          }
        }
        // Archive is authoritative for its own quarter; especially do not
        // show an unreported issuer's latest point in an incomplete snapshot.
        const snapshot=archive?.periods?.[label]?.views?.['group/all/quarter'];
        if(snapshot){
          const row=snapshot.model?.eligible?.find(r=>r.company===company);
          if(!row)return null;
          const metricEvidence={};
          for(const metric of ['cr','loss','cost']){
            if(!num(row[metric]))continue;
            const ev=point?.metricEvidence?.[metric]||point;
            metricEvidence[metric]=point&&point[metric]===row[metric]&&source(ev?.source_url)?
              {source_url:ev.source_url,source_sha256:ev.source_sha256,source_page:ev.source_page,method:ev.method}:
              {source_url:row.source,method:'Verifisert kvartalsarkiv'};
          }
          point={...point,cr:row.cr,loss:row.loss,cost:row.cost,source_url:point?.source_url||row.source,metricEvidence};
        }
        return point&&num(point.cr)&&point.cr>=0?point:null;
      });
      return {company,points};
    });
    return {periods,series};
  }
  function reportQueues(label,reported,calendar,locked=false){
    const p=periodOf(label);
    if(!p)return {pending:[],next:[],nextPeriod:''};
    const following=title({year:p.year+(p.quarter===4?1:0),quarter:p.quarter===4?1:p.quarter+1});
    const done=new Set(reported);
    const rows=COMPANIES.map(company=>{
      const published=done.has(company),target=published?following:label;
      const config=calendar?.[pretty(company)]||calendar?.[company]||{};
      const events=(config.events||[]).filter(e=>e.period===target&&validDate(e.date));
      const dates=[...new Set(events.map(e=>e.date))];
      const date=dates.length===1?dates[0]:null;
      const url=events.find(e=>e.date===date)?.source_url||config.calendar_url;
      return {company,published,period:target,date,url:source(url)?url:null};
    });
    const sort=items=>items.sort((a,b)=>(a.date||'9999-99-99').localeCompare(b.date||'9999-99-99')||pretty(a.company).localeCompare(pretty(b.company),'nb'));
    return {pending:locked?[]:sort(rows.filter(x=>!x.published)),next:sort(rows.filter(x=>x.published)),nextPeriod:following};
  }
  function validDate(s){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(s||''))return false;
    const d=new Date(s+'T00:00:00Z');return Number.isFinite(d.valueOf())&&d.toISOString().slice(0,10)===s;
  }
  function reportCalendarHtml(items,kind,label,locked=false){
    if(!items.length)return '';
    const upcoming=kind==='next',heading=upcoming?'Neste kvartal – publiseringsdatoer · '+label:'Avventer kvartalstall · '+label;
    const cards=items.map(x=>{
      const date=x.date?x.date.slice(8,10)+'.'+x.date.slice(5,7)+'.'+x.date.slice(0,4):'Ingen dato oppgitt';
      const content='<span class="mon-cal-company"><strong>'+safe(pretty(x.company))+'</strong><small>'+safe(x.period)+' · '+safe(date)+'</small></span>'+
        (x.date?'<span class="mon-cal-countdown" data-report-date="'+safe(date)+'"'+(locked?' data-historical="true"':'')+'>Beregner …</span>':'');
      const attrs=' class="mon-cal-row" data-company="'+safe(x.company)+'" data-target-period="'+safe(x.period)+'"';
      return x.url?'<a'+attrs+' href="'+safe(x.url)+'" target="_blank" rel="noopener noreferrer">'+content+'</a>':'<div'+attrs+'>'+content+'</div>';
    }).join('');
    return '<section class="mon-calendar mo-report-calendar" id="mo-calendar-'+kind+'" data-report-period="'+safe(label)+'" aria-label="'+safe(heading)+'"><div class="mon-calendar-top"><div><div class="eyebrow">FINANSIELL KALENDER</div><h2>'+safe(heading)+'</h2></div></div><div class="mon-cal-grid">'+cards+'</div></section>';
  }
  const LINE_COLORS=['#126f73','#3455a4','#b65f16','#8c4a92','#b63246','#457638','#137eb4','#6c6570','#996d14'];
  const TREND_METRICS={
    cr:{label:'CR',title:'Combined ratio',lower:'CR'},
    loss:{label:'Netto skadeprosent',title:'Netto skadeprosent',lower:'netto skadeprosent'},
    cost:{label:'Kostnadsprosent',title:'Kostnadsprosent',lower:'kostnadsprosent'}
  };
  const trendKey=metric=>Object.hasOwn(TREND_METRICS,metric)?metric:'cr';
  function trendPoint(p,metric='cr'){
    metric=trendKey(metric);
    if(!p||!num(p[metric])||p[metric]<0)return null;
    const ev=p.metricEvidence?.[metric],url=ev?.source_url||p.source_url;
    if(!source(url))return null;
    return {...p,cr:p[metric],source_url:url,source_page:ev?ev.source_page:p.source_page,
      source_sha256:ev?ev.source_sha256:p.source_sha256,method:ev?.method||p.method};
  }
  function trendMetricHistory(history,metric='cr'){
    return {...history,series:history.series.map(s=>({...s,points:s.points.map(p=>trendPoint(p,metric))}))};
  }
  function trendMetricControls(metric){
    return '<div class="mo-trend-metric" role="group" aria-label="Velg nøkkeltall i historikkgrafen">'+Object.entries(TREND_METRICS).map(([key,spec])=>
      '<button type="button" data-mo-trend-metric="'+key+'" aria-pressed="'+(metric===key)+'" onclick="FBMarketOverview.selectTrendMetric(\''+key+'\')">'+safe(spec.label)+'</button>').join('')+'</div>';
  }
  const crValues=series=>series.flatMap(s=>s.points.filter(p=>p&&num(p.cr)&&p.cr>=0).map(p=>p.cr));
  const crRange=values=>values.length?Math.max(...values)-Math.min(...values):0;
  function crQuantile(sorted,q){
    const i=(sorted.length-1)*q,lo=Math.floor(i),hi=Math.ceil(i);
    return sorted[lo]+(sorted[hi]-sorted[lo])*(i-lo);
  }
  function crAxis(values){
    if(!values.length)return null;
    const min=Math.min(...values),max=Math.max(...values),pad=Math.max(0.75,(max-min)*.04);
    // A minimum ten-percentage-point window avoids exaggerating tiny differences.
    const middle=(min+max)/2,half=Math.max(5,(max-min)/2+pad);
    const from=Math.max(0,middle-half),to=middle+half;
    const steps=[1,2,2.5,5,10,20,25,50,100,200,250,500,1000];
    const step=steps.find(v=>(to-from)/v<=7)||Math.pow(10,Math.ceil(Math.log10((to-from)/7)));
    const low=Math.floor(from/step)*step,high=Math.max(low+step,Math.ceil(to/step)*step);
    return {low,high,step};
  }
  function crTrendView(history,showAll=true,metric='cr'){
    if(trendKey(metric)!=='cr')history=trendMetricHistory(history,metric);
    const available=history.series.filter(s=>crValues([s]).length);
    const values=crValues(available),sorted=values.slice().sort((a,b)=>a-b);
    let excluded=[];
    // Visual selection only: robust pooled quartiles, enough peers, whole series.
    // Never omit an individual observation or change a source value.
    if(available.length>=6&&sorted.length>=15){
      const q1=crQuantile(sorted,.25),q3=crQuantile(sorted,.75);
      const fence=Math.max(12,2.5*(q3-q1)),low=q1-fence,high=q3+fence;
      const candidates=available.flatMap(s=>{
        const points=s.points.map((p,i)=>p&&num(p.cr)&&p.cr>=0?{cr:p.cr,period:history.periods[i],distance:Math.max(low-p.cr,p.cr-high)}:null).filter(p=>p&&p.distance>0);
        points.sort((a,b)=>b.distance-a.distance);
        return points.length?[{company:s.company,cr:points[0].cr,period:points[0].period}]:[];
      });
      const kept=available.filter(s=>!candidates.some(c=>c.company===s.company));
      const range=crRange(values),remaining=crRange(crValues(kept));
      if(candidates.length&&kept.length>=Math.max(5,Math.ceil(available.length*2/3))&&range-remaining>=Math.max(8,range*.2))excluded=candidates;
    }
    const visible=showAll?available:available.filter(s=>!excluded.some(e=>e.company===s.company));
    return {visible,excluded,available,axis:crAxis(crValues(visible)),showAll:Boolean(showAll)};
  }
  // This commentary always uses the full, verified history, never a visual
  // selection. Changes and dispersion use the same matched issuer cohort.
  function crTrendSummary(history,metric='cr'){
    if(trendKey(metric)!=='cr')history=trendMetricHistory(history,metric);
    const latest=history.periods.at(-1),previous=history.periods.at(-2);
    const read=p=>p&&num(p.cr)&&p.cr>=0&&source(p.source_url)?p:null;
    const reported=history.series.map(s=>({company:s.company,now:read(s.points.at(-1)),before:read(s.points.at(-2))})).filter(s=>s.now);
    const paired=reported.filter(s=>s.before).map(s=>({...s,delta:s.now.cr-s.before.cr}));
    const rounding=v=>Math.round(v*10);
    const extreme=(rows,get,minimum)=>{
      if(!rows.length)return [];
      const rank=(minimum?Math.min:Math.max)(...rows.map(s=>rounding(get(s))));
      return rows.filter(s=>rounding(get(s))===rank);
    };
    return {latest,previous,reported,paired,
      lowest:extreme(reported,s=>s.now.cr,true),
      improved:extreme(paired.filter(s=>s.delta<-.05),s=>s.delta,true),
      worsened:extreme(paired.filter(s=>s.delta>=.05),s=>s.delta,false),
      medianChange:paired.length>=3?median(paired.map(s=>s.delta)):null,
      spreadChange:paired.length>=3?crRange(paired.map(s=>s.now.cr))-crRange(paired.map(s=>s.before.cr)):null};
  }
  function crSourceLink(point,label='Rapport'){
    if(!source(point?.source_url))return '';
    return '<a href="'+safe(point.source_url)+'" target="_blank" rel="noopener noreferrer">'+safe(label)+(Number.isInteger(point.source_page)&&point.source_page>0?' · side '+point.source_page:'')+' ↗</a>';
  }
  function crTrendComment(history,metric='cr'){
    metric=trendKey(metric);
    const spec=TREND_METRICS[metric],s=crTrendSummary(history,metric),coverage=s.reported.length,total=history.series.length;
    const nameList=items=>safe(joinNatural(items.map(r=>pretty(r.company))));
    const changeText=(v,kind)=>Math.abs(v)<.05?'var omtrent uendret':kind==='spread'?(v<0?'ble redusert med ':'økte med ')+pp(v):(v<0?'falt med ':'steg med ')+pp(v);

    let first='',second='';
    if(!coverage)first='Ingen kildeverifiserte '+(metric==='cr'?'CR-tall':'tall for '+spec.lower)+' foreligger ennå for '+safe(s.latest)+'.';
    else{
      first='I '+safe(s.latest)+' foreligger kildeverifisert '+spec.lower+' for '+coverage+' av '+total+' selskaper. ';
      if(coverage===1){first+=nameList(s.lowest)+' har rapportert '+pct(s.lowest[0].now.cr)+'.';}
      else first+='Lavest rapportert '+spec.lower+' '+(s.lowest.length===1?'har ':'deler ')+nameList(s.lowest)+' ('+pct(s.lowest[0].now.cr)+').';

    }
    if(s.paired.length){
      second='Sammenlignet med '+safe(s.previous)+' har '+s.paired.length+' selskaper tall for begge kvartaler. ';
      if(num(s.medianChange))second+=(metric==='cr'?'Medianen av de individuelle CR-endringene ':'Medianen av de individuelle endringene i '+spec.lower+' ')+changeText(s.medianChange,'median')+'. ';
      else second+='Grunnlaget er for lite til å beskrive en bredere trend. ';
      if(s.improved.length){second+='Størst bedring: '+nameList(s.improved)+' ('+pp(s.improved[0].delta)+'). ';}
      if(s.worsened.length){second+='Størst svekkelse: '+nameList(s.worsened)+' ('+pp(s.worsened[0].delta)+'). ';}
      if(!s.improved.length&&!s.worsened.length)second+='Ingen av de sammenlignbare selskapene har en endring på minst 0,1 prosentpoeng. ';
      if(num(s.spreadChange))second+='Avstanden mellom høyeste og laveste '+spec.lower+' i det samme utvalget '+changeText(s.spreadChange,'spread')+'.';
    }else if(coverage)second='Kvartalsendringen kan ikke sammenlignes før det foreligger tall for samme selskap i begge perioder.';
    const heading=metric==='cr'?'Utvikling i forsikringsmarginene':'Utvikling i '+spec.lower;
    return '<aside class="mo-cr-analysis" data-cr-analysis data-metric="'+metric+'" data-reported="'+coverage+'" data-paired="'+s.paired.length+'" aria-label="'+safe(heading)+'"><h3>'+safe(heading)+'</h3><p>'+first+'</p>'+(second?'<p>'+second+'</p>':'')+'</aside>';
  }
  function crPointContent(company,label,p,metric='cr'){
    metric=trendKey(metric);
    const point=trendPoint(p,metric);
    if(!point)return '';
    return '<strong>'+safe(pretty(company))+' · '+safe(label)+'</strong><span class="mo-cr-point-value">'+safe(TREND_METRICS[metric].label)+' '+pct(point.cr)+'</span>'+
      '<span>'+[['cr','CR'],['loss','Netto skadeprosent'],['cost','Kostnadsprosent']].filter(([key])=>key!==metric&&num(p[key])) .map(([key,name])=>safe(name)+' '+pct(p[key])).join(' · ')+'</span>';
  }
  function trendChart(history,showAll=true,compact=false,highlighted=null,metric='cr'){
    metric=trendKey(metric);
    const spec=TREND_METRICS[metric],original=history;
    if(metric!=='cr')history=trendMetricHistory(original,metric);
    const {periods,series}=history;
    const title=spec.title+' – siste fem kvartaler · Gruppe/konsern';
    if(periods.length!==5)return '<div class="section-head mo-cr-head"><h2>'+safe(title)+'</h2></div><p class="mo-empty">Avventer verifisert kvartal.</p>';
    const view=crTrendView(history,showAll);
    if(!view.axis)return '<div class="section-head mo-cr-head"><h2>'+safe(title)+'</h2></div>'+trendMetricControls(metric)+'<p class="mo-empty">Ingen kildeverifiserte historiske tall for valgt nøkkeltall.</p>'+crTrendComment(original,metric);
    const {low,high,step}=view.axis,w=compact?320:960,h=compact?300:352,left=compact?48:60,right=compact?31:42,top=18,bottom=38;
    const x=i=>left+i*(w-left-right)/4,y=v=>top+(high-v)/(high-low)*(h-top-bottom);
    const ticks=[];for(let i=low;i<=high+1e-9;i+=step)ticks.push(i);
    const focus=view.visible.some(s=>s.company===highlighted)?highlighted:null;
    const colorFor=c=>LINE_COLORS[Math.max(0,COMPANIES.indexOf(c))];
    const latest=periods.at(-1),latestCount=series.filter(s=>s.points.at(-1)&&num(s.points.at(-1).cr)&&s.points.at(-1).cr>=0).length;
    const mode=showAll?'all':'focus';
    const referenceVisible=metric==='cr'&&low<=100&&high>=100;
    let svg='<svg class="mo-line-svg" viewBox="0 0 '+w+' '+h+'" role="group" data-cr-low="'+low+'" data-cr-high="'+high+'" data-cr-step="'+step+'" data-cr-mode="'+mode+'" data-trend-metric="'+metric+'" aria-label="'+safe(title+' · '+low+'–'+high+' prosent · '+view.visible.length+' selskaper')+'">';
    svg+='<rect x="'+(x(4)-(compact?8:14))+'" y="'+top+'" width="'+(compact?8:14)+'" height="'+(h-top-bottom)+'" fill="#f0f5f6"/>';
    // Separate number and percent unit so the site-wide text formatter cannot
    // turn integer axis ticks into decimal labels.
    svg+=ticks.map(v=>'<line x1="'+left+'" x2="'+(w-right)+'" y1="'+y(v)+'" y2="'+y(v)+'" stroke="'+(referenceVisible&&v===100?'#91a7b4':'#e7edf0')+'" stroke-dasharray="'+(referenceVisible&&v===100?'5 4':'')+'"/><text x="'+(left-7)+'" y="'+(y(v)+4)+'" text-anchor="end" class="mo-cr-tick"><tspan>'+format(v,Number.isInteger(v)?0:1)+'</tspan><tspan> %</tspan></text>').join('');
    if(referenceVisible&&!ticks.includes(100))svg+='<line x1="'+left+'" x2="'+(w-right)+'" y1="'+y(100)+'" y2="'+y(100)+'" stroke="#91a7b4" stroke-dasharray="5 4"/>';
    svg+=periods.map((p,i)=>'<text x="'+x(i)+'" y="'+(h-10)+'" text-anchor="middle" class="mo-line-quarter" data-period="'+safe(p)+'"'+(i===4?' data-latest="true"':'')+'>'+safe(p)+'</text>').join('');
    const drawOrder=[...view.visible].sort((a,b)=>Number(a.company===focus)-Number(b.company===focus));
    svg+=drawOrder.map(s=>{
      const color=colorFor(s.company),active=s.company===focus,muted=Boolean(focus&&!active);
      let path='',prev=false,marks='';
      s.points.forEach((p,i)=>{
        if(!p||!num(p.cr)||p.cr<0){prev=false;return;}
        const cx=x(i),cy=y(p.cr),last=i===periods.length-1;
        path+=(prev?' L':' M')+cx.toFixed(2)+' '+cy.toFixed(2);prev=true;
        const label=pretty(s.company)+' · '+periods[i]+' · '+spec.label+' '+pct(p.cr);
        const action="FBMarketOverview.selectCrPoint('"+safe(s.company)+"',"+i+")";
        marks+='<g class="mo-line-target" onmouseenter="'+action+'" onclick="'+action+'"><circle class="mo-line-hit" cx="'+cx+'" cy="'+cy+'" r="'+(compact?9:8)+'" fill="transparent"/>'+
          '<circle class="mo-line-point" data-company="'+safe(s.company)+'" data-period="'+safe(periods[i])+'"'+(metric==='cr'?' data-cr="'+p.cr+'"':'')+' data-latest="'+last+'" data-metric="'+metric+'" data-value="'+p.cr+'" cx="'+cx+'" cy="'+cy+'" r="'+(last?4.4:2.8)+'" fill="'+color+'" stroke="white" stroke-width="'+(last?1.25:.8)+'" tabindex="0" role="button" aria-label="'+safe(label)+'" onfocus="'+action+'" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();'+action+'}"><title>'+safe(label)+'</title></circle></g>';
      });
      return '<g class="mo-line-series" data-company="'+safe(s.company)+'" data-highlighted="'+active+'" data-muted="'+muted+'"><path d="'+path+'" fill="none" stroke="'+color+'" stroke-width="'+(active?2.7:1.75)+'" stroke-linejoin="round" stroke-linecap="round"/>'+marks+'</g>';
    }).join('')+'</svg>';
    const shown=new Set(view.visible.map(s=>s.company));
    const available=new Set(view.available.map(s=>s.company));
    const legend=series.map(s=>{
      const visible=shown.has(s.company),hasData=available.has(s.company),isActive=s.company===focus,latestPoint=s.points.at(-1);
      const label=pretty(s.company),status=!hasData?'Ingen verifiserte tall':!visible?'Utenfor utsnittet':latestPoint&&num(latestPoint.cr)&&latestPoint.cr>=0?pct(latestPoint.cr):'Avventer '+latest;
      const action="FBMarketOverview.selectCrSeries('"+safe(s.company)+"')";
      return '<button type="button" class="mo-line-legend-item" data-company="'+safe(s.company)+'" data-visible="'+visible+'" aria-pressed="'+isActive+'" aria-label="'+safe(label+' · '+status+(hasData?' · fremhev serie':''))+'" '+(!hasData?'disabled':'onclick="'+action+'"')+'><span class="mo-cr-swatch" style="--cr-color:'+colorFor(s.company)+'" aria-hidden="true"></span><span class="mo-cr-legend-text"><span>'+safe(label)+'</span><small>'+safe(status)+'</small></span></button>';
    }).join('');
    const toggle=view.excluded.length?'<button type="button" class="mo-cr-toggle" data-mo-cr-toggle aria-pressed="'+(!showAll)+'" onclick="FBMarketOverview.selectCrHistory('+(!showAll)+')">'+(showAll?'Tilpass utsnitt':'Vis alle '+view.available.length)+'</button>':'';
    const note=!showAll&&view.excluded.length?'<p class="mo-cr-note" role="status">Tilpasset utsnitt: '+view.excluded.map(e=>safe(pretty(e.company)+' · '+e.period+' '+pct(e.cr))).join('; ')+' er midlertidig utelatt fra grafen. Alle kvartalstall beholdes. Velg selskapet eller «Vis alle» for å hente det tilbake.</p>':'';
    const table=historyValues(history,metric,false);
    return '<div class="section-head mo-cr-head"><div><h2>'+safe(title)+'</h2><p class="hint">Isolerte kvartaler · %</p><p class="mo-cr-coverage">'+latestCount+' av '+series.length+' rapportert i '+safe(latest)+' · '+view.visible.length+' serier i grafen</p></div>'+toggle+'</div>'+trendMetricControls(metric)+note+
      '<div class="mo-line-scroll">'+svg+'</div>'+
      (metric==='cr'?'<p class="mo-cr-reference">'+(referenceVisible?'<span aria-hidden="true"></span>':'')+'<span>100 % · teknisk balansepunkt'+(referenceVisible?'':' (utenfor utsnittet)')+'.</span></p>':'')+
      '<div class="mo-cr-point-detail" data-cr-point-detail aria-live="polite"><span>Trykk på et punkt for kvartal og verdi.</span></div>'+
      '<div class="mo-cr-legend-heading"><p>Fremhev et selskap · siste tall: '+safe(latest)+'.</p>'+(focus?'<button type="button" class="mo-cr-reset" data-mo-cr-reset onclick="FBMarketOverview.selectCrSeries(null)">Nullstill</button>':'')+'</div>'+
      '<div class="mo-line-legend" role="group" aria-label="Fremhev selskapsserie">'+legend+'</div>'+crTrendComment(original,metric)+table;
  }
  function historyValues(history,metric='cr',withSources=false){
    const spec=TREND_METRICS[trendKey(metric)],{periods,series}=history;
    return '<details class="mo-history-values"'+(withSources?' data-history-documentation="'+metric+'"':'')+'><summary>'+safe(spec.label)+' · '+(withSources?'kvartalstall og kilder':'kvartalstall')+'</summary><div class="tablewrap"><table><thead><tr><th>Selskap</th>'+periods.map(p=>'<th>'+safe(p)+'</th>').join('')+'</tr></thead><tbody>'+series.map(s=>'<tr data-company="'+safe(s.company)+'"><th>'+safe(pretty(s.company))+'</th>'+s.points.map(p=>'<td>'+(p?(withSources&&source(p.source_url)?crSourceLink(p,pct(p.cr)):pct(p.cr)):'—')+'</td>').join('')+'</tr>').join('')+'</tbody></table></div></details>';
  }
  // Documentation is rebuilt from the admitted sources, not collected from
  // pages a reader happened to visit.
  function documentCatalog(feed,segmentData,comparisonData,cx,archiveData,extra=[],editorial=null,stocks=null){
    const catalog=new Map(COMPANIES.map(c=>[c,new Map()]));
    const canonical=c=>COMPANIES.find(name=>name===c||pretty(name)===c);
    const add=(name,url,page,period,kind)=>{
      name=canonical(name);
      if(!name||!source(url))return;
      const records=catalog.get(name),old=records.get(url)||{url,pages:new Set(),periods:new Set(),kinds:new Set()};
      for(const p of Array.isArray(page)?page:[page])if(Number.isInteger(p)&&p>0)old.pages.add(p);
      if(periodOf(period))old.periods.add(period);
      if(kind)old.kinds.add(kind);
      records.set(url,old);
    };
    const fromRow=r=>{
      if(!r||!canonical(r.company)||!source(r.source_url))return;
      const label=r.source_document_period||r.period||title(r.year&&r.quarter?{year:r.year,quarter:r.quarter}:null);
      const kind=r.scope==='subsidiary'?'Frende Skadeforsikring AS':r.scope==='norway'?'Norge':r.scope==='reported_segment'?(r.segment||'Segment'):'Rapport';
      add(r.company,r.source_url,r.source_page,label,kind);
      for(const d of r.source_documents||[])add(r.company,d.source_url,d.source_page,d.source_document_period||label,kind);
    };
    for(const r of companyDetailRows(feed,segmentData,comparisonData,cx))fromRow(r);
    for(const r of extra)fromRow(r);
    for(const r of cx?.profitability_history?.points||[])if(r.status==='verified'&&/^[0-9a-f]{64}$/.test(r.source_sha256||''))fromRow(r);
    for(const x of cx?.insights||[])if(['official_quarterly_report','official_results_presentation'].includes(x.source_type)&&x.period===x.source_document_period&&/^[0-9a-f]{64}$/.test(x.source_sha256||'')&&Number.isInteger(x.source_page)&&x.source_page>0)add(x.company,x.source_url,x.source_page,x.period,x.source_type==='official_results_presentation'?'Resultatpresentasjon':'Kvartalskommentar');
    for(const c of comparisonData?.companies||[]){
      if(!['verified_official_pdf_reconciled','verified_quarterly_feed'].includes(c.status))continue;
      add(c.company,c.source_url,null,c.period,'Rapport');
      for(const d of [...Object.values(c.metric_sources||{}),...Object.values(c.ytd_metric_sources||{})])if(d)add(c.company,d.source_url,d.source_page,d.source_document_period||c.period,'Nøkkeltall');
    }
    for(const [period,entry] of Object.entries(archiveData?.periods||{}))
      for(const view of Object.values(entry.views||{}))
        for(const d of view.sources||[])add(d.name,d.url,d.page,period,'Kvartalsarkiv');
    for(const [period,entry] of Object.entries(editorial?.periods||{})){
      for(const [name,c] of Object.entries(entry.by_company||{})){
        if(c.period!==period)continue;
        add(name,c.source_url,null,period,'Rapport');
        const review=c.editorial_review;
        if(review?.verified&&review.period===period)add(name,review.source_url,null,period,'Kvartalsomtale');
        for(const n of c.qualitative_notes||[])if(n.source_page)add(name,n.source_url,n.source_page,period,'Kvartalskommentar');
      }
    }
    for(const [name,q] of Object.entries(stocks?.prices||{}))if(q)add(name,q.source_url,null,null,'Aksjekurser');
    return COMPANIES.map(company=>({company,documents:[...catalog.get(company).values()].map(d=>({url:d.url,pages:[...d.pages].sort((a,b)=>a-b),periods:[...d.periods].sort((a,b)=>cmpPeriod(periodOf(b),periodOf(a))),kinds:[...d.kinds]})).sort((a,b)=>{const ap=periodOf(a.periods[0]),bp=periodOf(b.periods[0]);return ap&&bp?cmpPeriod(bp,ap):ap?-1:bp?1:a.url.localeCompare(b.url);})}));
  }
  function documentation(){
    const feed=window.FBQuarterly?.verified,p=currentView().model.period||window.FBQuarterly?.period;
    const docs=documentCatalog(feed,segments,comparison,context,archive,window.FBQuarterly?.documentationRows?.()||[],window.FBNews?.editorial,window.FBNews?.stocks);
    const lists=docs.map(c=>'<details class="method-issuer-docs" data-doc-company="'+safe(c.company)+'"><summary>'+safe(pretty(c.company))+' <small>'+c.documents.length+' dokumenter</small></summary><ul>'+c.documents.map(d=>'<li><a href="'+safe(d.url)+'" target="_blank" rel="noopener noreferrer">'+safe(d.periods[0]||d.kinds[0]||'Dokument')+' ↗</a><span>'+safe(d.kinds.join(' · '))+(d.pages.length?' · side '+safe(d.pages.join(', ')):'')+(d.periods.length>1?' · '+safe(d.periods.join(', ')):'')+'</span></li>').join('')+'</ul></details>').join('');
    const history=p?profitabilityHistory(feed,context,archive,p):null;
    return '<div class="panel"><h2>Selskapsrapporter og kildeoversikt</h2><p>Originalrapporter, segmentgrunnlag, kvartalskommentarer og aksjekilder, samlet per selskap. Kilder med flere sidereferanser vises én gang per dokument.</p><div id="financial-document-catalog">'+lists+'</div></div>'+
      '<div class="panel"><h2>Historikkgrafenes kvartalstall og kilder</h2><p>Gruppe/konsern · isolerte kvartaler'+(p?' · '+safe(title(p)):'')+'. Alle tilgjengelige selskaper og kildelenker, uavhengig av grafutsnittet.</p>'+
      (history?Object.keys(TREND_METRICS).map(metric=>historyValues(metric==='cr'?history:trendMetricHistory(history,metric),metric,true)).join(''):'')+'</div>';
  }
  function financialNumber(value){
    if(num(value))return value;
    if(typeof value!=='string')return null;
    const m=value.trim().replace(/[\s\u00a0\u202f]/g,'').replace(/−/g,'-').replace(',','.').match(/^([+-]?\d+(?:\.\d+)?)(?:%|MNOK|NOKm|MDKK|DKKm|MEUR|EURm|MSEK|SEKm)?$/i);
    return m&&Number.isFinite(Number(m[1]))?Number(m[1]):null;
  }
  function financialTrend(now,prior,lowerIsBetter=false){
    const a=financialNumber(now),b=financialNumber(prior);
    if(a===null||b===null)return null;
    const diff=a-b,direction=diff>0.00001?'up':diff< -0.00001?'down':'flat';
    return {direction,icon:direction==='up'?'▲':direction==='down'?'▼':'→',tone:direction==='flat'?'flat':(lowerIsBetter?direction==='down':direction==='up')?'good':'bad'};
  }
  function supplementaryCompanyRows(contextValue=context){
    return (contextValue?.company_segment_details?.observations||[]).filter(valid);
  }
  function companyDetailRows(feed,segmentData,comparisonData,contextValue){
    const index=new Map(allRows(feed,segmentData,comparisonData,contextValue).map(r=>[key(r),r]));
    for(const r of supplementaryCompanyRows(contextValue)){
      if(!index.has(key(r)))index.set(key(r),r);
    }
    return [...index.values()];
  }
  function companyHistoricalMetrics(name,p,type='quarter'){
    const found=(context?.profitability_history?.points||[]).filter(r=>r.company===name&&r.period===title(p)&&r.status==='verified'&&source(r.source_url)&&/^[0-9a-f]{64}$/.test(r.source_sha256||'')&&Number.isInteger(r.source_page)&&r.source_page>0);
    if(found.length!==1)return {};
    const r=found[0],out=type==='ytd'?{...(r.ytd_metrics||{})}:{...(r.metrics||{}),combined_ratio:r.cr,loss_ratio:r.loss,expense_ratio:r.cost,...(num(r.roe)?{return_on_equity:r.roe}:{})};
    const roe=selectUnique(supplementaryCompanyRows().filter(x=>x.company===name&&x.scope==='group'&&samePeriod(x,p)&&x.period_type===type),'return_on_equity');
    if(!num(out.return_on_equity)&&roe)out.return_on_equity=roe.value;
    return out;
  }
  function companyExtraObservations(){
    return (context?.company_comparisons?.observations||[]).filter(valid).filter(r=>r.scope==='group');
  }
  function profitabilityOptions(name,p,history=null){
    history=history||profitabilityHistory(window.FBQuarterly?.verified,context,archive,p);
    const s=history.series.find(s=>s.company===name),selected={},returns={};
    s?.points.forEach((r,i)=>{if(!r)return;const label=history.periods[i];if(num(r.loss)&&num(r.cost))selected[label]=[r.loss,r.cost,r.cr];if(num(r.roe))returns[label]={value:r.roe,label:r.roeBasis==='HIÅ'?'Rapportert annualisert HIÅ':'Rapportert annualisert avkastning'};});
    return {quarters:history.periods,selected,returns};
  }
  // Company-detail segments are independent of the market ranking's
  // Norway/PM/BM population. Sampo's named Nordic segments must not be
  // relabelled as Norwegian or treated as the full Group's PM/BM.
  function sampoNordicSegments(feed,p,mode='quarter',contextValue=context){
    if(!p||!periodOf(title(p)))return [];
    const metrics=['insurance_revenue','insurance_service_result',...CORE];
    const index=new Map((feed?.observations||[]).filter(valid).map(r=>[key(r),r]));
    for(const r of supplementaryCompanyRows(contextValue))if(!index.has(key(r)))index.set(key(r),r);
    const rows=[...index.values()].filter(r=>r.company==='Sampo'&&r.scope==='reported_segment'&&['Private Nordic','Nordic Commercial'].includes(r.segment));
    const sameSourceBasis=r=>/^Sampo interim statement; (Private Nordic|Nordic Commercial) reported financial table/.test(r.source_definition||'');
    function block(segment,y,q,type){
      const rr=rows.filter(r=>r.segment===segment&&r.year===y&&r.quarter===q&&r.period_type===type&&sameSourceBasis(r));
      const by=Object.fromEntries(metrics.map(k=>[k,selectUnique(rr,k)]));
      if(metrics.some(k=>!by[k]))return null;
      if(['insurance_revenue','insurance_service_result'].some(k=>by[k].unit!=='EURm')||CORE.some(k=>by[k].unit!=='percent'))return null;
      const m=Object.fromEntries(metrics.map(k=>[k,by[k].value]));
      if(m.insurance_revenue<=0||Math.min(m.combined_ratio,m.loss_ratio,m.expense_ratio)<0||Math.abs(m.combined_ratio-m.loss_ratio-m.expense_ratio)>.25)return null;
      const sourceRows=metrics.map(k=>by[k]);
      return {metrics:m,sourceRows,method:type==='ytd'?'reported_ytd':'reported_quarter'};
    }
    function aggregate(segment,y){
      const direct=block(segment,y,p.quarter,mode);
      if(direct||mode!=='ytd')return direct;
      const parts=Array.from({length:p.quarter},(_,i)=>block(segment,y,i+1,'quarter'));
      if(parts.some(x=>!x))return null;
      const total=parts.reduce((a,b)=>a+b.metrics.insurance_revenue,0);
      const m={insurance_revenue:total,insurance_service_result:parts.reduce((a,b)=>a+b.metrics.insurance_service_result,0)};
      for(const key of CORE)m[key]=parts.reduce((a,b)=>a+b.metrics[key]*b.metrics.insurance_revenue,0)/total;
      return {metrics:m,sourceRows:parts.flatMap(b=>b.sourceRows),method:p.quarter===1?'reported_quarter':'calculated_ytd'};
    }
    return ['Private Nordic','Nordic Commercial'].map(segment=>{
      const current=aggregate(segment,p.year),prior=aggregate(segment,p.year-1),older=aggregate(segment,p.year-2);
      const m=current?.metrics,prev=prior?.metrics;
      const revenue=(y)=>{const direct=selectUnique(rows.filter(r=>r.segment===segment&&r.year===y&&r.quarter===p.quarter&&r.period_type===mode&&sameSourceBasis(r)),'insurance_revenue');
        if(direct?.value>0)return direct.value;
        if(mode!=='ytd')return null;
        const parts=Array.from({length:p.quarter},(_,i)=>selectUnique(rows.filter(r=>r.segment===segment&&r.year===y&&r.quarter===i+1&&r.period_type==='quarter'&&sameSourceBasis(r)),'insurance_revenue'));
        return parts.every(r=>r?.value>0&&r.unit==='EURm')?parts.reduce((s,r)=>s+r.value,0):null;};
      const a=revenue(p.year),b=revenue(p.year-1),c=revenue(p.year-2);
      return {segment,metrics:m||null,prior:prev||null,
        growth:a>0&&b>0?100*(a/b-1):null,
        growthPrev:b>0&&c>0?100*(b/c-1):null,
        method:current?.method||null,sources:current?.sourceRows||[]};
    });
  }
  function companySegmentRows(name,p,periodType='quarter',scope='group',markets=['pm','bm']){
    if(!p||!COMPANIES.includes(name))return [];
    const rows=companyDetailRows(window.FBQuarterly?.verified,segments,comparison,context).filter(r=>r.period_type===periodType);
    return markets.map(m=>{
      const live=rowFor(rows,name,p,scope,m);
      const snap=archive?.periods?.[title(p)]?.views?.[viewKey(scope,m,periodType)];
      const row=live||(snap?snap.model.eligible.find(r=>r.company===name):null);
      if(!row)return {market:m,row:null,prior:null};
      const priorPeriod={year:p.year-1,quarter:p.quarter};
      const direct=rowFor(rows,name,priorPeriod,scope,m);
      const prior=direct&&direct.revenueBasis===row.revenueBasis&&direct.currency===row.currency?{...direct}:{};
      const g=groupsFor(rows,name,p,scope,m)[0],old=groupsFor(rows,name,priorPeriod,scope,m)[0],older=groupsFor(rows,name,{year:p.year-2,quarter:p.quarter},scope,m)[0];
      const rev=selectUnique(old?.rows||[],'insurance_revenue'),base=selectUnique(older?.rows||[],'insurance_revenue'),growth=selectUnique(old?.rows||[],'insurance_revenue_growth');
      if(!num(prior.growth)){
        if(growth?.unit==='percent')prior.growth=growth.value;
        else if(rev?.value>0&&base?.value>0&&currency(rev.unit)===currency(base.unit)&&basis(rev)===basis(base))prior.growth=100*(rev.value/base.value-1);
      }
      for(const [metric,field] of [['combined_ratio','cr'],['loss_ratio','loss'],['expense_ratio','cost']]){
        if(!num(prior[field])&&num(row[field])&&num(row.deltas?.[metric]))prior[field]=row[field]-row.deltas[metric];
      }
      const result=selectUnique(g?.rows||[],'insurance_service_result'),priorResult=selectUnique(old?.rows||[],'insurance_service_result');
      return {market:m,row,prior,result:result?.value??null,priorResult:priorResult&&result&&currency(priorResult.unit)===currency(result.unit)?priorResult.value:null,resultUnit:result?.unit||null};
    });
  }
  // Same three-part article structure for every issuer without a reviewed
  // current-quarter text. Current report numbers explain the direction;
  // qualitative causes require independently verified, period-exact text.
  // Company articles must explain the quarter rather than repeat the KPI
  // cards below. Only the selected report-period identifier may contain digits.
  function companyBriefIsQualitative(text,period=''){
    if(typeof text!=='string'||!text.trim())return false;
    const prose=periodOf(period)?text.split(period).join(''):text;
    return !/[\d%]|\b(?:prosentpoeng|prosent|MNOK|NOKm|MDKK|DKKm|MEUR|MSEK|million(?:er)?|milliard(?:er)?)\b|\b(?:mill|mrd)\./i.test(prose)&&
      !/\b(?:en|ett|to|tre|fire|fem|seks|sju|syv|åtte|ni|ti|elleve|tolv|hundre|tusen)\s+(?:kroner|DKK|NOK|EUR|SEK|euro)\b/i.test(prose);
  }
  function companyBriefInsight(x,period){
    if(!x||typeof x.text!=='string')return '';
    const t=x.text.trim().replace(/^I siste kvartal:\s*/,'');
    if(companyBriefIsQualitative(t,period))return t;
    // Qualitative equivalents of known, already validated source templates.
    // Do not mechanically strip numbers or guess a cause for unknown prose.
    let prose='';
    switch(x.topic){
      case 'uk_volume':
        if(/^Britisk privatforsikring viser et konkret volumbidrag: den rapporterte LCP-bestanden har økt /i.test(t))prose='I britisk privatforsikring bidrar vekst i den rapporterte forsikringsbestanden (LCP) til utviklingen.';
        break;
      case 'currency_gwp':
        if(/^Valuta påvirker også vekstbildet:/i.test(t))prose='Valutakursene påvirker hvordan premieutviklingen i den kommersielle porteføljen fremstår i rapporteringsvaluta sammenlignet med lokal valuta.';
        break;
      case 'bm_soft_market':
        if(/^(?:Et mykere yrkesskademarked|Svakere yrkesskademarked)/i.test(t))prose=t.split('. ')[0]+'.';
        break;
      case 'lower_revenue_denominator':
        if(/^Kostnadsprosenten steg i en dansk bedriftsportefølje selv om driftskostnadene falt fra /i.test(t))prose='I dansk bedriftsforsikring økte kostnadsprosenten selv om driftskostnadene falt, fordi inntektsgrunnlaget ble mindre.';
        break;
      case 'workers_comp_current':
        if(/^Dansk yrkesskadedom belaster fortsatt underliggende skadeprosent /i.test(t))prose='Den danske yrkesskadedommen belaster fortsatt underliggende skadeprosent i bedriftsporteføljen, etter at den store engangseffekten ble innregnet tidligere i år.';
        break;
      case 'workers_comp_provision':
        if(/^Dansk høyesterettsdom om yrkesskadeforsikring har medført en engangsavsetning /i.test(t))prose='Den danske høyesterettsdommen om yrkesskadeforsikring har medført en engangsavsetning. Belastningen hittil i år må skilles fra den løpende skadedriften.';
        break;
      case 'workers_comp_adjusted':
        if(/^Dansk yrkesskadeavsetning er en viktig forklaring /i.test(t))prose='Engangsavsetningen i dansk yrkesskadeforsikring forklarer svekkelse i rapportert lønnsomhet hittil i år. Den bør skilles fra den underliggende skadedriften.';
        break;
      case 'named_fire':{
        const m=t.match(/^Brannen i (.+?) belastet netto storskader med /i);
        if(m)prose='Brannen i '+m[1]+' belastet netto storskader, samtidig som færre løpende skader bidro positivt i porteføljen.';
        break;
      }
      case 'pm_fire':{
        const m=t.match(/^Brannen i (.+?) utgjorde /i);
        if(m)prose='Brannen i '+m[1]+' var en viktig storskade i privatporteføljen og bidro til skadebelastningen.';
        break;
      }
      case 'bm_large_loss':
        if(/^Netto storskader på /i.test(t))prose='Storskader belastet lønnsomheten i bedriftsporteføljen, selv om den løpende skadefrekvensen utviklet seg gunstigere.';
        break;
      case 'weather_offset':
        if(/^I samme portefølje var netto værskader /i.test(t)&&/lavere enn i fjor/i.test(t))prose='Lavere værskader enn året før dempet den samlede skadebelastningen i porteføljen.';
        break;
      case 'large_loss_ytd':
        if(/^Netto storskader hittil i år var /i.test(t)&&/flere brannskader/i.test(t))prose='Flere brannskader har økt netto storskader hittil i år.';
        break;
      case 'realised_synergies':
        if(/^Integrasjonen av Eika fortsetter/i.test(t))prose='Integrasjonen av Eika fortsetter, og selskapet rapporterer realiserte synergier. Disse må ikke forveksles med kostnadsbesparelsene i det enkelte kvartalet.';
        break;
      case 'revenue_recognition_base':
        if(/^En engangsinntekt på /i.test(t)&&/boligselgerforsikring/i.test(t))prose='En engangsinntekt fra boligselgerforsikring i sammenligningskvartalet demper den rapporterte veksten i norsk privatforsikring.';
        else if(/^Fjorårets engangseffekt fra inntektsføring/i.test(t))prose='Fjorårets engangseffekt fra inntektsføring demper sammenlignbar vekst hittil i år.';
        break;
      case 'pm_weather_runoff':
        if(/^Gunstige værforhold bidro også til lavere skader/i.test(t))prose='Gunstigere værforhold og lavere værskadebelastning støttet den nordiske privatporteføljen.';
        break;
      case 'group_weather':
        if(/^Gunstige værforhold reduserte værskadene/i.test(t))prose='Gunstige værforhold reduserte værskadene i den nordiske porteføljen og bidro til lavere skadeprosent.';
        break;
    }
    return companyBriefIsQualitative(prose,period)?prose:'';
  }
  function companyQuarterNarrative(name,period,feed=null,ctx=null){
    const p=periodOf(period);if(!p||!COMPANIES.includes(name))return null;
    const data=feed||(typeof window!=='undefined'?window.FBQuarterly?.verified:null),cx=ctx||context;
    const observations=(data?.observations||[]).filter(valid).filter(r=>r.company===name&&r.period_type==='quarter');
    const at=(y)=>observations.filter(r=>r.scope==='group'&&r.year===y&&r.quarter===p.quarter);
    const now=at(p.year),prior=at(p.year-1);
    const evidence=[];
    const remember=r=>{if(r&&source(r.source_url)&&Number.isInteger(r.source_page)&&r.source_page>0&&/^[0-9a-f]{64}$/.test(r.source_sha256||''))evidence.push(r);};
    const point=y=>(cx?.profitability_history?.points||[]).find(r=>r.company===name&&r.year===y&&r.quarter===p.quarter&&r.status==='verified'&&source(r.source_url)&&/^[0-9a-f]{64}$/.test(r.source_sha256||'')&&Number.isInteger(r.source_page)&&r.source_page>0);
    const hp=EXTENDED.includes(name)?point(p.year):null,op=EXTENDED.includes(name)?point(p.year-1):null;
    const cr=selectUnique(now,'combined_ratio'),income=selectUnique(now,'insurance_revenue');
    if(!hp&&(!cr||!income))return null;
    const compare=(metric)=>{
      if(hp){const x=hp.metrics?.[metric],y=op?.metrics?.[metric];if(num(x))remember(hp);if(num(y))remember(op);return [num(x)?x:null,num(y)?y:null];}
      const x=selectUnique(now,metric),y=selectUnique(prior,metric);
      if(x)remember(x);
      if(y&&x&&y.unit===x.unit&&(metric!=='insurance_revenue'||basis(x)===basis(y))){remember(y);return [x.value,y.value];}
      return [x?.value??null,null];
    };
    const [rev,oldRev]=compare('insurance_revenue'),[ratio,oldRatio]=compare('combined_ratio'),
      [result,oldResult]=compare('insurance_service_result'),[loss,oldLoss]=compare('loss_ratio'),
      [cost,oldCost]=compare('expense_ratio');
    if(!num(rev)||!num(ratio))return null;
    const label=hp?'forsikringsinntektene':(basis(income)==='Driftsinntekter'?'driftsinntektene':basis(income)==='Insurance premiums f.o.a.'||basis(income)==='Segmentpremier (APM)'?'rapporterte segmentpremier':'forsikringsinntektene');
    const moved=(a,b)=>num(a)&&num(b)?Math.abs(a-b)<.05?'omtrent uendret':a>b?'høyere':'lavere':null;
    const crMove=moved(ratio,oldRatio),rMove=moved(result,oldResult);
    const displayName=name==='Sampo'?'Sampo':name;
    const opening=crMove==='lavere'?'bedre forsikringsmarginer':crMove==='høyere'?'svakere forsikringsmarginer':'omtrent uendrede forsikringsmarginer';
    const growth=num(oldRev)&&oldRev>0?100*(rev/oldRev-1):null;
    let intro=crMove?displayName+' rapporterte '+opening+' i '+period+' enn i samme kvartal i fjor.':displayName+' har publisert kvartalstall for forsikringsvirksomheten i '+period+'. Sammenlignbare marginer fra året før mangler.';
    if(num(growth))intro+=' '+cap(label)+' '+(growth>.05?'økte':growth<-.05?'falt':'var omtrent uendret')+' sammenlignet med samme kvartal i fjor.';
    if(crMove==='høyere'&&rMove==='høyere')intro+=' Forsikringsresultatet økte likevel, til tross for svakere marginer.';
    else if(crMove==='lavere'&&rMove==='lavere')intro+=' Forsikringsresultatet falt likevel, til tross for bedre marginer.';
    const qnotes=scopedInsights({eligible:[{company:name}],period:p,mode:'quarter'},'group','all',cx);
    // Retain segment-specific causal evidence when the group panel contains
    // a total plus distinct business-line narratives. Don't repeat excerpts.
    const qualitative=(cx?.insights||[]).filter(x=>x.company===name&&x.period===period&&x.source_document_period===period&&x.period_type==='quarter'&&['official_quarterly_report','official_results_presentation'].includes(x.source_type)&&source(x.source_url)&&/^[0-9a-f]{64}$/.test(x.source_sha256||'')&&Number.isInteger(x.source_page)&&x.source_page>0&&typeof x.text==='string'&&x.text.length>30);
    const all=qualitative.concat(qnotes.filter(x=>!qualitative.includes(x)));
    const best=(theme,used=[])=>explanatoryText(all,theme).filter(x=>!used.includes(x.topic)&&companyBriefInsight(x,period));
    const selected=[];
    const select=(x)=>{const prose=companyBriefInsight(x,period);if(!prose||selected.some(y=>y.topic===x.topic||companyBriefInsight(y,period)===prose))return '';selected.push(x);remember(x);return prose;};
    // Growth context: focus on actual causes rather than reciting every KPI.
    const g=best('growth_explanation');
    const l=best('loss_explanation');
    const c=best('cost_explanation');
    const es=best('event_explanation');
    const growthNotes=[];
    const g1=g.find(x=>['klp_portfolio_transfer','sampo_private_sme','bank_distribution','pm_product_volumes','uk_volume'].includes(x.topic))||g[0];
    if(g1)growthNotes.push(select(g1));
    const g2=g.find(x=>x.topic!==g1?.topic&&['bm_soft_market','bm_selectivity','bm_churn_renewals','uk_volume','klp_sales_pricing'].includes(x.topic));
    if(g2)growthNotes.push(select(g2));
    if(name==='KLP Skadeforsikring'&&p.quarter>1){
      const annual=scopedInsights({eligible:[{company:name}],period:p,mode:'ytd'},'group','all',cx);
      const transfer=oneTopic(annual,'klp_portfolio_transfer_ytd');
      if(transfer)growthNotes.push(select(transfer));
    }
    // Qualitative segment comparison is context, not a guessed cause.
    // Sampo's two Nordic lines are not the whole Group; Alm Brand uses
    // its own Danish Private/Commercial reported segment columns.
    const detailRows=new Map(observations.map(r=>[key(r),r]));
    for(const r of supplementaryCompanyRows(cx).filter(x=>x.company===name&&x.period_type==='quarter'))if(!detailRows.has(key(r)))detailRows.set(key(r),r);
    const defs=name==='Sampo'?[['Private Nordic','nordisk privatforsikring'],['Nordic Commercial','nordisk bedriftsforsikring']]:name==='Alm. Brand'?[['Private','privatmarkedet'],['Commercial','bedriftsmarkedet']]:[];
    const detail=[];
    for(const [segment,title] of defs){
      const get=(y,metric)=>selectUnique([...detailRows.values()].filter(x=>x.scope==='reported_segment'&&x.segment===segment&&x.year===y&&x.quarter===p.quarter),metric);
      const a=get(p.year,'insurance_revenue'),b=get(p.year-1,'insurance_revenue'),r=get(p.year,'insurance_service_result'),s=get(p.year-1,'insurance_service_result');
      if(a&&b&&b.value>0&&a.unit===b.unit&&basis(a)===basis(b)&&r&&s&&r.unit===s.unit){
        [a,b,r,s].forEach(remember);
        detail.push({title,growth:100*(a.value/b.value-1),result:r.value,prior:s.value});
      }
    }
    if(detail.length===2){
      const explain=d=>d.title+' hadde '+(d.growth>.05?'inntektsvekst':d.growth<-.05?'inntektsnedgang':'omtrent uendrede inntekter')+' og '+(d.result>d.prior?'høyere':d.result<d.prior?'lavere':'uendret')+' forsikringsresultat';
      if(!growthNotes.length||Math.sign(detail[0].growth)!==Math.sign(detail[1].growth)||Math.sign(detail[0].result-detail[0].prior)!==Math.sign(detail[1].result-detail[1].prior))growthNotes.unshift(cap(explain(detail[0]))+', mens '+explain(detail[1])+'.');
    }
    if(!growthNotes.length&&num(growth))growthNotes.push('Inntektsendringen er dokumentert, men rapportgrunnlaget gir foreløpig ikke en tilstrekkelig presis fordeling mellom pris, volum og porteføljeendringer.');
    // Profitability and special circumstances: distinguish arithmetic
    // composition from actual causal explanations in the original report.
    const profitability=[];
    // Describe divergent components only when that helps interpret the
    // margin. Prefer documented causes over a prose copy of every KPI.
    if(num(loss)&&num(oldLoss)&&num(cost)&&num(oldCost)){
      const ld=moved(loss,oldLoss),cd=moved(cost,oldCost);
      if((ld==='høyere'&&cd==='lavere')||(ld==='lavere'&&cd==='høyere'))
        profitability.push('Netto skadeprosent og kostnadsprosent trekker i ulik retning sammenlignet med året før.');
    }
    const l1=l.find(x=>['klp_reserve_pressure','sampo_claims_discipline','weather_major_claims'].includes(x.topic))||l[0];
    if(l1)profitability.push(select(l1));
    const l2=l.find(x=>x.topic!==l1?.topic&&['runoff_property','klp_frequency'].includes(x.topic));
    if(l2)profitability.push(select(l2));
    if(name==='KLP Skadeforsikring'&&p.quarter>1){
      const annual=scopedInsights({eligible:[{company:name}],period:p,mode:'ytd'},'group','all',cx);
      const frequency=oneTopic(annual,'klp_frequency');
      if(frequency)profitability.push(select(frequency));
    }
    if(c[0])profitability.push(select(c[0]));
    const event=es.find(x=>!['weather_offset'].includes(x.topic));
    if(event)profitability.push(select(event));
    if(!l1&&!c[0]&&!event)profitability.push('Det er foreløpig ikke dokumentert en tilstrekkelig presis forklaring på de underliggende skade- og kostnadsdriverne.');
    if(!growthNotes.filter(Boolean).length)growthNotes.push('Sammenlignbare vekstdrivere er foreløpig ikke dokumentert i rapportgrunnlaget.');
    if(!profitability.filter(Boolean).length)profitability.push('Sammenlignbare skade- og kostnadsforklaringer er foreløpig ikke dokumentert.');
    const paragraphs=[intro,growthNotes.filter(Boolean).join(' '),profitability.filter(Boolean).join(' ')];
    if(!paragraphs.every(text=>companyBriefIsQualitative(text,period)))return null;
    return {period,paragraphs,
      sources:[...new Map(evidence.map(x=>[[x.source_url,x.source_page].join('|'),{url:x.source_url,page:x.source_page,source_type:x.source_type}])).values()]};
  }
  function trendPanels(p){
    const history=profitabilityHistory(window.FBQuarterly?.verified,context,archive,p);
    crHistory=history;
    const left=typeof profitabilityChart==='function'?profitabilityChart(profitCompany,{...profitabilityOptions(profitCompany,p,history),onChange:'FBMarketOverview.selectProfitability(this.value)'}):'<p>Henter lønnsomhetsgraf …</p>';
    return '<div class="mo-trend-stack" id="mo-trend-charts"><section class="panel" id="mo-profitability-panel">'+left+'</section><section class="panel" id="mo-cr-history">'+trendChart(history,crShowAll,typeof window!=='undefined'&&window.matchMedia('(max-width:600px)').matches,crHighlighted,crMetric)+'</section></div>';
  }
  let comparison=null,fx=null,segments=null,context=null,archive=null,calendar=null,scope='group',market='all',mode='quarter',reportPeriod='latest',profitCompany='Fremtind',crShowAll=true,crHighlighted=null,crMetric='cr',crHistory=null,pending=null,failed=false;
  function currentView(){
    if(archive?.active_period){
      return archivedView(archive,reportPeriod,scope,market,mode)||{model:{period:null,mode,eligible:[],selected:[],missing:COMPANIES.slice(),fxMissing:[],reported:0},comments:[],sources:[],locked:false};
    }
    return makeView(window.FBQuarterly?.verified,comparison,fx,segments,context,window.FBNews?.editorial,scope,market,mode);
  }
  function controls(){
    const group=(id,caption,options,current)=>'<fieldset class="mo-filter" id="'+id+'"><legend>'+caption+'</legend><div role="group" aria-label="'+caption+'">'+options.map(([key,label])=>
      '<button type="button" data-mo-'+id+'="'+key+'" aria-pressed="'+(current===key)+'" onclick="FBMarketOverview.select(\''+id+'\',\''+key+'\')">'+label+'</button>').join('')+'</div></fieldset>';
    const periods=Object.keys(archive?.periods||{}).filter(x=>periodOf(x)).sort((a,b)=>cmpPeriod(periodOf(b),periodOf(a)));
    const chosen=reportPeriod==='latest'?(archive?.active_period||''):reportPeriod;
    const periodControl=periods.length?'<fieldset class="mo-filter mo-report-filter"><legend>Rapportkvartal</legend><select id="mo-report-period" aria-label="Rapportkvartal" onchange="FBMarketOverview.select(\'reportPeriod\',this.value)">'+periods.map(label=>'<option value="'+safe(label)+'" '+(label===chosen?'selected':'')+'>'+safe(label)+(archive.periods[label].locked?' · Låst':'')+'</option>').join('')+'</select></fieldset>':'';
    return '<div class="mo-filters">'+periodControl+group('scope','Geografi',[['group','Gruppe'],['norway','Norge']],scope)+
      group('market','Marked',[['all','Totalt'],['pm','PM'],['bm','BM']],market)+group('mode','Periode',[['quarter','Kvartal'],['ytd','HIÅ']],mode)+'</div>';
  }
  function graph(m){
    if(m.fxMissing.length)return '<p class="mo-empty">Valutagrunnlaget for '+safe(title(m.period))+' er foreløpig ikke tilgjengelig for '+safe(m.fxMissing.map(pretty).join(', '))+'. Topp 5 vises når NOK-rangeringen kan beregnes korrekt.</p>';
    if(!m.selected.length)return '<p class="mo-empty">Ingen selskaper har komplett kildeverifisert inntekt, CR, netto skadeprosent og kostnadsprosent for dette valget i '+safe(title(m.period))+'.</p>';
    const cap=Math.max(100,Math.ceil(Math.max(...m.selected.map(r=>num(r.loss)&&num(r.cost)?r.loss+r.cost:r.cr))/20)*20);
    const bars=m.selected.map((r,i)=>{
      const split=num(r.loss)&&num(r.cost);
      const stack=split?r.loss+r.cost:r.cr;
      const accessible=pretty(r.company)+': CR '+pct(r.cr)+', netto skadeprosent '+pct(r.loss)+', kostnadsprosent '+pct(r.cost)+', vekst '+growthText(r.growth);
      return '<div class="mo-company" data-company="'+safe(r.company)+'" data-cr="'+r.cr+'" data-income-nok="'+r.revenueNok+'">'+
        '<div class="mo-bar-area" role="img" aria-label="'+safe(accessible)+'"><div class="mo-bar-track">'+
        '<div class="mo-stack" style="height:'+stack/cap*100+'%;--mo-stack-width:'+stack/cap*100+'%">'+
        '<span class="mo-cr">'+pct(r.cr)+'</span>'+
        (split?'<div class="mo-cost" style="height:'+(stack?r.cost/stack*100:0)+'%;--mo-part-width:'+(stack?r.cost/stack*100:0)+'%"><span>'+format(r.cost)+'</span></div>'+
        '<div class="mo-loss" style="height:'+(stack?r.loss/stack*100:0)+'%;--mo-part-width:'+(stack?r.loss/stack*100:0)+'%"><span>'+format(r.loss)+'</span></div>':
        '<div class="mo-cr-only" style="height:100%;--mo-part-width:100%" title="Fremtind rapportert samlet CR (APM). Skade-/kostnadssplitt ikke rapportert."><span>CR</span></div>')+'</div></div><strong class="mo-mobile-cr">CR '+pct(r.cr)+'</strong></div>'+
        '<div class="mo-mobile-split">'+(split?'<span>Netto skadeprosent '+pct(r.loss)+'</span><span>Kostnadsprosent '+pct(r.cost)+'</span>':'<span>Rapportert CR uten splitt</span>')+'</div>'+
        '<div class="mo-name"><button type="button" onclick="show(\''+safe(r.company)+'\')">'+safe(pretty(r.company))+'</button>'+
        (i<3?'<span class="mo-medal mo-medal-'+(i+1)+'" data-cr-rank="'+(i+1)+'" role="img" aria-label="'+(i+1)+'. plass – lavest CR" title="'+(i+1)+'. plass – lavest CR">'+['🥇','🥈','🥉'][i]+'</span>':'<span class="mo-medal-placeholder" aria-hidden="true"></span>')+
        '</div>'+
        '<div class="mo-growth '+(num(r.growth)?r.growth>0?'positive':r.growth<0?'negative':'':'')+'"><span>Inntektsvekst</span><strong>'+growthText(r.growth)+'</strong></div>'+
        '<div class="mo-income" title="'+safe(r.revenueBasis)+' · '+format(r.revenue,0)+' mill. '+r.currency+'">Inntekter · '+format(r.revenueNok,0)+' mill. NOK</div></div>';
    }).join('');
    const ticks=Array.from({length:6},(_,i)=>Math.round(cap*i/5));
    return '<div class="mo-legend"><span><i class="mo-loss-key"></i> Netto skadeprosent (%)</span><span><i class="mo-cost-key"></i> Kostnadsprosent (%)</span>'+(m.selected.some(r=>!num(r.loss)||!num(r.cost))?'<span><i class="mo-cr-only-key"></i> CR uten splitt (Fremtind PM/BM)</span>':'')+'</div><p class="mo-mobile-scale">Combined ratio (%) · skala 0–'+cap+' %</p>'+
      '<div class="mo-scroll"><div class="mo-chart" style="--mo-columns:'+m.selected.length+'"><div class="mo-axis" aria-hidden="true">'+ticks.map(t=>'<span style="bottom:'+t/cap*100+'%">'+t+' %</span>').join('')+'</div>'+
      '<div class="mo-chart-body"><div class="mo-guides" aria-hidden="true">'+ticks.map(t=>'<i style="bottom:'+t/cap*100+'%"></i>').join('')+'</div><div class="mo-bars">'+bars+'</div></div></div></div>';
  }
  function html(){
    const view=currentView(),m=view.model;
    const latest=title(m.period);
    const contextual=scope==='norway'?'Norge':'Gruppe';
    const filter=market==='all'?'Totalt':market==='pm'?'PM':'BM';
    const descriptor=contextual+' · '+filter+' · '+(mode==='ytd'?'HIÅ':'Kvartal');
    const count=m.selected.length;
    const groupSnapshot=m.period&&(archive?.periods?.[latest]?.views?.['group/all/quarter']?.model||model(window.FBQuarterly?.verified,comparison,fx,'group','all',segments,'quarter',context));
    const reported=groupSnapshot?.eligible?.map(r=>r.company)||[];
    const queue=calendar&&latest?reportQueues(latest,reported,calendar,view.locked):null;
    const topCal=queue?reportCalendarHtml(queue.pending,'pending',latest):'';
    const nextCal=queue?reportCalendarHtml(queue.next,'next',queue.nextPeriod,view.locked):'';
    const media=typeof mediaNews==='function'?mediaNews(latest):'';
    return '<div class="top mo-top"><div><div class="eyebrow">MARKEDSOVERSIKT</div><h1>Forsikringsbarometeret</h1><p class="sub">Lønnsomhet og vekst i forsikringsmarkedet</p></div>'+
      '<div class="ma-top-actions"><div class="tag" id="mo-period">'+safe(latest||'Laster rapportperiode')+'</div>'+(m.period?'<button type="button" class="ma-pptx-button" data-ma-pptx-open="overview">Eksporter til PowerPoint</button>':'')+'</div></div>'+topCal+
      '<section id="market-overview" class="panel mo-panel" data-period="'+safe(latest)+'" data-scope="'+scope+'" data-market="'+market+'" data-mode="'+mode+'" data-locked="'+Boolean(view.locked)+'">'+
      controls()+'<div class="section-head mo-heading"><div><h2>'+ (count<5&&count>0?count+' største selskaper':'Topp 5 selskaper')+' · '+safe(descriptor)+'</h2></div>'+
      (latest?'<span class="pill">'+(view.locked?'Låst · ':'')+m.reported+' / 9 rapportert</span>':'')+'</div>'+
      (!m.period?'<p class="mo-empty">'+(failed?'Datagrunnlaget er midlertidig utilgjengelig.':'Henter siste verifiserte kvartal …')+'</p>':graph(m))+
      '</section>'+
      '<section id="market-overview-comments" class="panel mo-panel mo-comments"><div class="section-head"><div><h2>Kommentarer · '+safe(descriptor)+'</h2></div></div>'+
      (latest?'<div class="mo-comment-grid">'+view.comments.map(c=>'<article><h3>'+safe(c.label==='CR – skade- og kostnadsprosent'?'CR – netto skadeprosent og kostnadsprosent':c.label)+'</h3>'+c.paragraphs.map(p=>'<p>'+p+'</p>').join('')+'</article>').join('')+'</div>':'<p class="mo-empty">Kommentarer genereres når verifiserte kvartalstall er tilgjengelige.</p>')+'</section>'+ (m.period?trendPanels(m.period):'')+media+nextCal;
  }
  function render(){
    if(typeof current!=='undefined'&&typeof show==='function'&&(current==='home'||COMPANIES.includes(current)))show(current,true);
  }
  function select(kind,value){
    if(kind==='scope'&&['group','norway'].includes(value))scope=value;
    else if(kind==='market'&&['all','pm','bm'].includes(value))market=value;
    else if(kind==='mode'&&['quarter','ytd'].includes(value))mode=value;
    else if(kind==='reportPeriod'&&archive?.periods?.[value])reportPeriod=value===archive.active_period?'latest':value;
    else return;
    render();
    if(kind==='reportPeriod')document.querySelector('#mo-report-period')?.focus({preventScroll:true});
    else document.querySelector('[data-mo-'+kind+'="'+value+'"]')?.focus({preventScroll:true});
  }
  function selectCrHistory(showAll){
    crShowAll=Boolean(showAll);
    if(crHighlighted&&crHistory&&!crTrendView(crHistory,crShowAll,crMetric).visible.some(s=>s.company===crHighlighted))crHighlighted=null;
    render();document.querySelector('#mo-cr-history [data-mo-cr-toggle]')?.focus({preventScroll:true});
  }
  function selectCrSeries(company){
    if(company!==null&&!COMPANIES.includes(company))return;
    if(company!==null&&crHistory&&!crTrendView(crHistory,crShowAll,crMetric).visible.some(s=>s.company===company)){
      if(!crTrendView(crHistory,true,crMetric).available.some(s=>s.company===company))return;
      crShowAll=true;
    }
    const previous=crHighlighted;
    crHighlighted=company===crHighlighted?null:company;
    render();
    [...document.querySelectorAll('#mo-cr-history .mo-line-legend-item')].find(el=>el.dataset.company===(company||previous))?.focus({preventScroll:true});
  }
  function selectTrendMetric(metric){
    if(!Object.hasOwn(TREND_METRICS,metric))return;
    crMetric=metric;crShowAll=true;
    if(crHighlighted&&crHistory&&!crTrendView(crHistory,true,metric).available.some(s=>s.company===crHighlighted))crHighlighted=null;
    render();document.querySelector('#mo-cr-history [data-mo-trend-metric="'+metric+'"]')?.focus({preventScroll:true});
  }
  function selectCrPoint(company,index){
    const point=crHistory?.series.find(s=>s.company===company)?.points[index],label=crHistory?.periods[index];
    const target=document.querySelector('#mo-cr-history [data-cr-point-detail]');
    if(!target||!label||!trendPoint(point,crMetric))return;
    target.innerHTML=crPointContent(company,label,point,crMetric);
  }
  function selectProfitability(name){if(COMPANIES.includes(name)){profitCompany=name;render();document.querySelector('#mo-profitability-panel select')?.focus({preventScroll:true});}}
  function refresh(){
    if(pending)return pending;
    pending=(async()=>{
    try{
      const results=await Promise.allSettled(['nine_insurer_comparison.json','market_overview_fx.json','market_overview_segments.json','market_overview_context.json','market_overview_archive.json','calendar.json'].map(async f=>{
        const r=await fetch('data/'+f+'?t='+Date.now(),{cache:'no-store'});
        if(!r.ok)throw Error('HTTP '+r.status);return r.json();
      }));
      if(results[0].status==='fulfilled')comparison=results[0].value;
      if(results[1].status==='fulfilled')fx=results[1].value;
      if(results[2].status==='fulfilled')segments=results[2].value;
      if(results[3].status==='fulfilled')context=results[3].value;
      if(results[4].status==='fulfilled'&&results[4].value?.active_period)archive=results[4].value;
      if(results[5].status==='fulfilled')calendar=results[5].value;
      failed=results.slice(0,5).some(r=>r.status==='rejected');
    }finally{pending=null;render();}
    })();
    return pending;
  }
  function start(){refresh();setInterval(refresh,300000);if(typeof window!=='undefined')window.matchMedia('(max-width:600px)').addEventListener('change',()=>render());}
  function methodology(){
    const view=currentView(),m=view.model,sourceLinks=view.sources;
    return '<div class="panel" id="market-overview-methodology"><h2>Markedsoversikt – rangering, avgrensninger og kilder</h2>'+
      '<p>De fem største selskapene velges etter rapporterte inntekter omregnet til NOK. Selskapene sorteres deretter etter stigende CR. Kvartal viser isolert kvartal; HIÅ viser fra årets start til rapporteringskvartalets slutt. Inntektsveksten beregnes mot samme periode året før i rapportert valuta. Valutakursene er gjennomsnittlige dagskurser for den valgte perioden fra <a href="https://www.norges-bank.no/tema/Statistikk/Valutakurser/" target="_blank" rel="noopener noreferrer">Norges Bank</a>.</p>'+
      '<p>Frende Holding, KLP Skadeforsikring AS og Storebrand ASA (Insurance) inngår i Gruppe totalt og Norge totalt med samme tallgrunnlag etter avgrensningen av markedsoversikten, men ikke PM eller BM. KLP gjelder skadeforsikringsselskapet, ikke hele KLP-konsernet. Frendes inntektsmål er samlede driftsinntekter, ikke et rent IFRS 17-premiemål. Storebrand gjelder Insurance-segmentet i ASA med rapportert Insurance premiums f.o.a. (APM). Protector bruker rapportert total for den geografien i BM, som omfatter offentlig sektor og affinity. Fremtind bruker de samme PM/BM-segmentene for Gruppe og Norge. Kun Fremtind PM/BM kan vises med CR uten separat skade-/kostnadssplitt. Fremtinds isolerte kvartalsinntekter kommer fra differansen mellom kumulative APM-tabeller, mens CR og vekst hentes fra rapporterte APM-tall.</p>'+
      '<p>HIÅ bruker rapporterte kumulative beløp og prosenter når de finnes. Der bare komplette kvartalstall finnes, beregnes inntekt som sum og CR-komponenter som inntektsvektet gjennomsnitt. Avrunding og ulike APM-/IFRS-definisjoner kan gi mindre avvik. Ingen eldre perioder eller konserntall brukes for et urelatert segment. Selskaper uten komplett grunnlag utelates. Kommentarene oppsummerer sammenlignbare nøkkeltall i valgt marked; hendelser brukes bare når rapportens periode og virksomhet støtter avgrensningen.</p>'+
      '<p>Netto skadeprosent er skadeandelen etter gjenforsikring, etter selskapets rapporterte definisjon. Brutto skadeprosent og underliggende/justerte skadeprosenter brukes ikke som erstatning. For Sampo brukes rapportert Risk ratio på netto forsikringsinntekter; for Storebrand Insurance brukes Claims f.o.a. mot Insurance premiums f.o.a.; for Frende brukes skadeprosent for egen regning. Alm. Brand og KLP inkluderer netto gjenforsikringsresultat i skadeandelen. Definisjoner og fordeling av skadebehandlingskostnader kan variere.</p>'+
      '<p>Historikkgrafen viser fem isolerte kvartaler med valg mellom CR, netto skadeprosent og kostnadsprosent. Y-aksen tilpasses de viste verdiene, med minst ti prosentpoeng i spenn. Alle tilgjengelige selskaper vises som standard. Ved tydelige uteliggere kan leseren velge et tilpasset utsnitt som midlertidig skjuler hele selskapsserier: kvartilgrensen er 2,5 ganger interkvartilbredden (minst 12 prosentpoeng), og utelatelsen må redusere spennet vesentlig. Minst fem og minst to tredeler av tilgjengelige selskaper beholdes. Skjulte selskaper er navngitt, «Vis alle» eller valg av en utelatt serie gjenoppretter hele grafen, og samtlige kvartalstall beholdes i tabellen. Originalkildene finnes i kildeoversikten under Forutsetninger og kilder. Tegnforklaringen fremhever valgte selskaper uten å endre utvalget. Trendkommentaren bruker hele det verifiserte datasettet; kvartalsendring og spredning sammenlignes for samme selskaper. Dette endrer ikke rangeringen, finansverdiene eller øvrige visninger.</p>'+
      '<p>Det aktive rapportkvartalet oppdateres når nye verifiserte rapporter kommer. Når neste kvartal åpnes, fryses forrige publiserte kvartals rangeringer, tall, valutagrunnlag og kommentarer. Velg et låst kvartal for å se det opprinnelige bildet.</p>'+
      (m.period?'<p><strong>Kilder for sist valgte markedsvisning · '+safe(title(m.period))+' · '+safe(mode==='ytd'?'HIÅ':'Kvartal')+'</strong></p><ul>'+sourceLinks.map(r=>'<li><a href="'+safe(r.url)+'" target="_blank" rel="noopener noreferrer">'+safe(r.name)+(r.page?' · side '+safe(r.page):'')+'</a></li>').join('')+'</ul>'+
      '<p>Uten tilstrekkelig grunnlag eller utenfor valgt avgrensning: '+safe(m.missing.map(pretty).join(', ')||'Ingen')+'.</p>':'')+'</div>';
  }
  return {exportTrendChart:()=>crHistory?trendChart(crHistory,crShowAll,false,crHighlighted,crMetric):'',model,comments,makeView,archivedView,viewKey,html,methodology,documentation,documentCatalog,historyValues,select,selectProfitability,refresh,start,timeline,profitabilityHistory,profitabilityOptions,companySegmentRows,sampoNordicSegments,financialNumber,financialTrend,companyHistoricalMetrics,companyExtraObservations,reportQueues,trendChart,trendMetricHistory,crTrendView,crTrendSummary,crTrendComment,selectTrendMetric,selectCrHistory,selectCrSeries,selectCrPoint,companyQuarterNarrative,companyBriefIsQualitative,companyBriefInsight,companyDetailRows};
});
