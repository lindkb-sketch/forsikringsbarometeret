const test=require('node:test'),assert=require('node:assert/strict');
const {model,comments}=require('../scripts/market_overview.js');
const date={year:2026,quarter:3};
const rows=(company,revenue,cr,loss,cost,unit='NOKm',scope='group',segment=null,year=2026,quarter=3)=>
 Object.entries({insurance_revenue:revenue,combined_ratio:cr,loss_ratio:loss,expense_ratio:cost}).map(([metric,value])=>({company,year,quarter,scope,segment,metric,value,unit:metric==='insurance_revenue'?unit:'percent',period_type:'quarter',status:'reported',source_type:'official_quarterly_report',source_url:'https://issuer.invalid/report.pdf',source_sha256:'a'.repeat(64),source_page:3}));
const fx={periods:{'Q3 2026':{rates:{EUR:11,DKK:1.5,SEK:1}}}};
const feed={observations:[...rows('Fremtind',6000,73,52,21),...rows('Gjensidige',11000,74,62,12),...rows('Tryg',10000,77,64,13,'DKKm'),...rows('Sampo',2500,82,57,25,'EURm'),...rows('Protector',3800,83,72,11),...rows('Frende',1000,70,50,20),...rows('Storebrand',2900,80,60,20),...rows('Fremtind',5000,80,59,21,'NOKm','group',null,2025),...rows('Protector',1200,79,68,11,'NOKm','norway'),...rows('Tryg',2200,77,64,13,'DKKm','norway'),...rows('Gjensidige',5000,65,53,12,'NOKm','norway'),...rows('Gjensidige',3000,60,48,12,'NOKm','reported_segment','Private Norway'),...rows('Gjensidige',2000,72,60,12,'NOKm','reported_segment','Commercial Norway'),...rows('Sampo',1000,75,53,22,'EURm','reported_segment','Private Nordic')]};
const comp={companies:[{company:'Alm. Brand',status:'verified_official_pdf_reconciled',period:'Q3 2026',currency:'DKK',source_url:'https://issuer.invalid/alm.pdf',metrics:{insurance_revenue:3000,combined_ratio:75,loss_ratio:59,expense_ratio:16,insurance_revenue_growth:1.6}}]};
test('top five by converted income, sorted by ascending reported CR, not top five by CR',()=>{
 const m=model(feed,comp,fx);
 assert.deepEqual(m.selected.map(c=>c.company),['Fremtind','Gjensidige','Alm. Brand','Tryg','Sampo']);
 assert.ok(Math.abs(m.selected[0].growth-20)<1e-9);
 assert.equal(m.selected.find(c=>c.company==='Sampo').revenueNok,27500);
});
test('Norway and segment filters never substitute group data',()=>{
 assert.deepEqual(model(feed,comp,fx,'norway','all').selected.map(c=>c.company),['Gjensidige','Frende','Tryg','Protector']);
 assert.deepEqual(model(feed,comp,fx,'norway','pm').selected.map(c=>c.company),['Gjensidige']);
 assert.deepEqual(model(feed,comp,fx,'norway','bm').selected.map(c=>c.company),['Gjensidige','Protector']);
 assert.deepEqual(model(feed,comp,fx,'group','pm').selected.map(c=>c.company),[]);
 assert.deepEqual(model(feed,comp,fx,'group','bm').selected.map(c=>c.company),['Protector']);
});
test('no false income rank when foreign FX missing',()=>{
 const m=model(feed,comp,{periods:{}});
 assert.equal(m.selected.length,0);assert.ok(m.fxMissing.includes('Sampo'));
});
test('new verified quarter never carries previous quarter company or event forward',()=>{
 const next={observations:[...feed.observations,...rows('Protector',4000,80,68,12,'NOKm','group',null,2026,4)]};
 const m=model(next,comp,fx);
 assert.deepEqual(m.period,{year:2026,quarter:4});assert.deepEqual(m.selected.map(c=>c.company),['Protector']);
 const old={period:'Q3 2026',brief:[{theme:'large_claims',companies:['Protector'],period:'Q3 2026',text:'OLD EVENT',source_url:'https://issuer.invalid'}]};
 assert.ok(!JSON.stringify(comments(m,old,'group','all')).includes('OLD EVENT'));
});
test('missing CR components and mismatched totals excluded; missing growth never zero',()=>{
 const x={observations:[...rows('Fremtind',6000,73,52,21).filter(r=>r.metric!=='expense_ratio'),...rows('Gjensidige',11000,70,62,12),...rows('Protector',3800,83,72,11)]};
 const m=model(x,{},fx);assert.deepEqual(m.selected.map(r=>r.company),['Protector']);assert.equal(m.selected[0].growth,null);
});
test('source commentary scoped to current quarter and eligible issuers',()=>{
 const m=model(feed,comp,fx);
 const editorial={period:'Q3 2026',brief:[{period:'Q3 2026',theme:'large_claims',companies:['Fremtind'],text:'Dokumentert hendelse',source_url:'https://issuer.invalid'},{period:'Q3 2026',theme:'weather',companies:['Unknown'],text:'BAD',source_url:'https://issuer.invalid'}]};
 const c=JSON.stringify(comments(m,editorial,'group','all'));assert.ok(!c.includes('Dokumentert hendelse'));assert.ok(!c.includes('BAD'));
 const context={insights:[{company:'Fremtind',period:'Q3 2026',source_document_period:'Q3 2026',period_type:'quarter',views:['group/all'],theme:'material_event',text:'Dokumentert rapporthendelse',source_type:'official_quarterly_report',source_url:'https://issuer.invalid/report.pdf',source_sha256:'a'.repeat(64),source_page:9}]};
 assert.match(JSON.stringify(comments(m,editorial,'group','all',context)),/Dokumentert rapporthendelse/);
 assert.doesNotMatch(JSON.stringify(comments(model(feed,comp,fx,'norway','all'),editorial,'norway','all',context)),/Dokumentert rapporthendelse/);
});

test('owner examples: Protector BM, Tryg split group only, Gjensidige all six',()=>{
 const segments={observations:[
  ...rows('Tryg',7000,78,65,13,'DKKm','reported_segment','Private'),
  ...rows('Tryg',3000,74,59,15,'DKKm','reported_segment','Commercial'),
  ...rows('Gjensidige',5000,70,59,11,'NOKm','reported_segment','Private'),
  ...rows('Gjensidige',6000,67,58,9,'NOKm','reported_segment','Commercial')
 ]};
 const eligible=(scope,market)=>model(feed,comp,fx,scope,market,segments).eligible;
 const matrix={Protector:[true,false,true,true,false,true],Tryg:[true,true,true,true,false,false],Gjensidige:[true,true,true,true,true,true]};
 const filters=[['group','all'],['group','pm'],['group','bm'],['norway','all'],['norway','pm'],['norway','bm']];
 for(const [name,want] of Object.entries(matrix)){
  assert.deepEqual(filters.map(([s,m])=>eligible(s,m).some(x=>x.company===name)),want,name);
 }
 for(const s of ['group','norway']){
  const total=eligible(s,'all').find(x=>x.company==='Protector');
  const bm=eligible(s,'bm').find(x=>x.company==='Protector');
  for(const k of ['revenue','cr','loss','cost','growth'])assert.equal(total[k],bm[k]);
 }
 assert.equal(eligible('group','pm').find(x=>x.company==='Gjensidige').revenue,5000);
 assert.equal(eligible('norway','pm').find(x=>x.company==='Gjensidige').revenue,3000);
 const corrupt={observations:segments.observations.map(r=>({...r,source_sha256:'b'.repeat(64)}))};
 assert.ok(!model(feed,comp,fx,'group','pm',corrupt).eligible.some(c=>c.company==='Tryg'));
});

test('explicit owner scope register overrides unrelated available segments',()=>{
 const almSource=comp.companies[0].source_url;
 const comparison={companies:[{...comp.companies[0],metric_sources:{insurance_revenue:{source_url:almSource,source_sha256:'a'.repeat(64)}}},
  {company:'KLP Skadeforsikring',status:'verified_official_pdf_reconciled',period:'Q3 2026',currency:'NOK',source_url:'https://issuer.invalid/klp.pdf',metrics:{insurance_revenue:1000,combined_ratio:89,loss_ratio:77,expense_ratio:12}}]};
 const segments={observations:[
  ...rows('Tryg',7000,78,65,13,'DKKm','reported_segment','Private'),
  ...rows('Tryg',3000,74,59,15,'DKKm','reported_segment','Commercial'),
  ...rows('Gjensidige',5000,70,59,11,'NOKm','reported_segment','Private'),
  ...rows('Gjensidige',6000,67,58,9,'NOKm','reported_segment','Commercial'),
  ...rows('Fremtind',3500,70,50,20,'NOKm','reported_segment','Private'),
  ...rows('Fremtind',2500,80,60,20,'NOKm','reported_segment','Commercial'),
  ...rows('Alm. Brand',2000,74,60,14,'DKKm','reported_segment','Private').map(r=>({...r,source_url:almSource})),
  ...rows('Alm. Brand',1000,77,60,17,'DKKm','reported_segment','Commercial').map(r=>({...r,source_url:almSource}))
 ]};
 const f={observations:[...feed.observations.map(r=>r.company==='Storebrand'&&r.metric==='insurance_revenue'?{...r,source_entity:'Storebrand ASA / Insurance segment'}:r),
 ...rows('Storebrand',1000,90,70,20,'NOKm','norway'),...rows('Frende',500,80,60,20,'NOKm','norway')]};
 const filters=[['group','all'],['group','pm'],['group','bm'],['norway','all'],['norway','pm'],['norway','bm']];
 const want={'Gjensidige':[1,1,1,1,1,1],'Tryg':[1,1,1,1,0,0],'Fremtind':[1,1,1,1,1,1],'Sampo':[1,0,0,0,0,0],'Protector':[1,0,1,1,0,1],'Frende':[1,0,0,1,0,0],'Storebrand':[1,0,0,1,0,0],'KLP Skadeforsikring':[1,0,0,1,0,0],'Alm. Brand':[1,1,1,0,0,0]};
 for(const [name,expected] of Object.entries(want))assert.deepEqual(filters.map(([s,m])=>+model(f,comparison,fx,s,m,segments).eligible.some(r=>r.company===name)),expected,name);
 const a=model(f,comparison,fx,'group','pm',segments).eligible.find(r=>r.company==='Fremtind');
 const b=model(f,comparison,fx,'norway','pm',segments).eligible.find(r=>r.company==='Fremtind');
 assert.equal(a.revenue,b.revenue);assert.equal(a.cr,b.cr);
 const n=model(f,comparison,fx,'norway','all',segments).eligible.find(r=>r.company==='Fremtind');
 assert.equal(n.revenue,6000);assert.equal(n.cr,(3500*70+2500*80)/6000);
});

test('only Fremtind PM/BM permits total CR without components',()=>{
 const obs=[...rows('Fremtind',3500,70,50,20,'NOKm','reported_segment','Private'),
  ...rows('Fremtind',2500,80,60,20,'NOKm','reported_segment','Commercial'),
  ...rows('Tryg',7000,78,65,13,'DKKm','reported_segment','Private')].filter(r=>!['loss_ratio','expense_ratio'].includes(r.metric));
 const s={observations:obs};
 for(const scope of ['group','norway'])for(const market of ['pm','bm']){
   const m=model(feed,comp,fx,scope,market,s);
   const a=m.eligible.find(r=>r.company==='Fremtind');
   assert.ok(a);assert.equal(a.loss,null);assert.equal(a.cost,null);assert.equal(a.split,false);
   assert.ok(!m.eligible.some(r=>r.company==='Tryg'));
 }
 const total=model(feed,comp,fx,'group','all',s).eligible.find(r=>r.company==='Fremtind');
 assert.equal(total.split,true);
 assert.ok(!model(feed,comp,fx,'norway','all',s).eligible.some(r=>r.company==='Fremtind'));
});

test('Frende, KLP and Storebrand group/Norway total share source metrics; no PM/BM substitution',()=>{
 const c={companies:[...comp.companies,{company:'KLP Skadeforsikring',status:'verified_official_pdf_reconciled',period:'Q3 2026',currency:'NOK',source_url:'https://issuer.invalid/klp.pdf',metrics:{insurance_revenue:1041,combined_ratio:89,loss_ratio:77,expense_ratio:12}}]};
 const f={observations:feed.observations.map(r=>r.company==='Storebrand'&&r.metric==='insurance_revenue'?{...r,source_entity:'Storebrand ASA / Insurance segment'}:r)};
 for(const company of ['Frende','KLP Skadeforsikring','Storebrand']){
  const g=model(f,c,fx,'group','all').eligible.find(r=>r.company===company);
  const n=model(f,c,fx,'norway','all').eligible.find(r=>r.company===company);
  assert.equal(n.revenue,g.revenue);assert.equal(n.cr,g.cr);
  for(const market of ['pm','bm'])assert.ok(!model(feed,c,fx,'norway',market).eligible.some(r=>r.company===company));
 }
 assert.equal(model(feed,c,fx,'norway','all').selected.length,5);
});
test('YTD uses period-matched values and FX, never an isolated quarter',()=>{
 const f={observations:[...feed.observations,...rows('Fremtind',18500,77,55,22).map(r=>({...r,period_type:'ytd'})),...rows('Tryg',30000,81,66,15,'DKKm').map(r=>({...r,period_type:'ytd'})),...rows('Frende',2700,88,65,23).map(r=>({...r,period_type:'ytd'}))]};
 const rates={periods:{'Q3 2026':{rates:{DKK:1.5,EUR:11},ytd_rates:{DKK:1.4,EUR:10.8}}}};
 const m=model(f,comp,rates,'group','all',null,'ytd');
 assert.equal(m.eligible.find(r=>r.company==='Fremtind').cr,77);
 assert.equal(m.selected.find(r=>r.company==='Tryg').revenueNok,42000);
 assert.ok(!m.eligible.some(r=>r.company==='Sampo'));
 assert.equal(model(f,comp,fx,'group','all',null,'ytd').selected.length,0);
});
test('scoped commentary is period, company, geography and business-line specific',()=>{
 const m=model(feed,comp,fx,'norway','pm');
 const context={insights:[
  {company:'Gjensidige',period:'Q3 2026',period_type:'quarter',views:['norway/pm'],theme:'large_claims',text:'Relevant PM hendelse',source_type:'official_quarterly_report',source_document_period:'Q3 2026',source_sha256:'a'.repeat(64),source_page:9,source_url:'https://issuer.invalid/a'},
  {company:'Gjensidige',period:'Q3 2026',period_type:'quarter',views:['group/bm'],theme:'large_claims',text:'BAD BM',source_type:'official_quarterly_report',source_document_period:'Q3 2026',source_sha256:'a'.repeat(64),source_page:9,source_url:'https://issuer.invalid/a'},
  {company:'Gjensidige',period:'Q3 2026',period_type:'ytd',views:['norway/pm'],theme:'weather',text:'BAD HIÅ',source_type:'official_quarterly_report',source_document_period:'Q3 2026',source_sha256:'a'.repeat(64),source_page:9,source_url:'https://issuer.invalid/a'}
 ]};
 const c=JSON.stringify(comments(m,{},'norway','pm',context));
 assert.ok(c.includes('Relevant PM hendelse'));assert.ok(!c.includes('BAD'));
});

test('trend commentary uses fixed headings, medians and qualified ordinary drivers without company labels',()=>{
 const make=(mode,values)=>({period:{year:2026,quarter:3},mode,eligible:values.map(([company,growth,delta])=>({company,growth,cr:80,revenueBasis:'Forsikringsinntekter',deltas:{combined_ratio:delta,loss_ratio:delta,expense_ratio:0}}))});
 const q=make('quarter',[['Fremtind',8,-3],['Gjensidige',10,-4],['Tryg',12,-5]]);
 const y=make('ytd',[['Fremtind',6,-2],['Gjensidige',7,-2],['Tryg',8,-2],['Sampo',99,-2]]);
 const evidence=(company,driver,views,period_type='quarter')=>({company,driver,views,period_type,theme:'growth_driver',period:'Q3 2026',source_document_period:'Q3 2026',source_type:'official_results_presentation',text:driver,evidence:'reported phrase',source_url:'https://issuer.invalid/report.pdf',source_sha256:'a'.repeat(64),source_page:8});
 const ctx={insights:[evidence('Fremtind','price',['group/all']),evidence('Gjensidige','volume_up',['group/all']),evidence('Gjensidige','customer_inflow',['norway/pm']),evidence('Tryg','volume_down',['group/all'],'ytd')]};
 const c=comments(q,{},'group','all',ctx,y),t=JSON.stringify(c);
 assert.deepEqual(c.map(x=>x.label),['Inntektsvekst','CR – skade- og kostnadsprosent','Enkelthendelser og særtrekk']);
 assert.match(t,/Medianveksten blant aktørene er \+10,0/);
 assert.match(t,/3,0 prosentpoeng over HIÅ/);
 assert.match(t,/I deler av markedet knyttes inntektsutviklingen til premie- og prisjusteringer og økt forsikringsvolum/);
 assert.doesNotMatch(t,/Fremtind|Gjensidige/);
 assert.doesNotMatch(t,/kundetilgang|lavere volum|Tryg|\d+ av \d+|\d+\/\d+|høyest vekst/);
 assert.match(t,/4,0 prosentpoeng lavere CR/);
 const bad={insights:[{...evidence('Fremtind','price',['group/all']),source_sha256:'bad'}]};
 assert.doesNotMatch(JSON.stringify(comments(q,{},'group','all',bad)),/premie- og prisjusteringer/);
});

test('quarter trend uses adjacent archived matched data rather than a changed issuer population',()=>{
 const mk=(year,quarter,mode,values)=>({period:{year,quarter},mode,eligible:values.map(([company,growth])=>({company,growth,cr:80,revenueBasis:'Forsikringsinntekter',deltas:{}}))});
 const curr=mk(2027,1,'quarter',[['Fremtind',7],['Tryg',9]]);
 const prev=mk(2026,4,'quarter',[['Fremtind',4],['Tryg',6],['Sampo',50]]);
 const text=JSON.stringify(comments(curr,{},'group','all',{},null,{model:prev}));
 assert.match(text,/økt med 3,0 prosentpoeng fra forrige kvartal/);
 assert.doesNotMatch(JSON.stringify(comments(curr,{},'group','all',{},null,{model:mk(2026,3,'quarter',[['Fremtind',4],['Tryg',6]])})),/fra forrige kvartal/);
});

test('only verified quarter reports and result presentations enter all three market comments',()=>{
 const m=model(feed,comp,fx);
 const base={company:'Fremtind',period:'Q3 2026',source_document_period:'Q3 2026',period_type:'quarter',views:['group/all'],source_url:'https://issuer.invalid/doc.pdf',source_sha256:'a'.repeat(64),source_page:8,evidence:'verified phrase'};
 const ctx={insights:[
  {...base,source_type:'official_results_presentation',theme:'growth_driver',driver:'price',text:'price'},
  {...base,source_type:'official_results_presentation',theme:'profit_driver',driver:'underlying_loss_improved',text:'underlying'},
  {...base,source_type:'official_quarterly_report',theme:'material_event',text:'Dokumentert hendelse i rapport'},
  {...base,source_type:'official_press_release',theme:'material_event',text:'FORBIDDEN NEWS'},
  {...base,source_type:'market_statistics',theme:'growth_driver',driver:'customer_growth',text:'FORBIDDEN MARKET DATA'},
  {...base,source_type:'official_results_presentation',source_document_period:'Q2 2026',theme:'material_event',text:'FORBIDDEN PREVIOUS'},
  {...base,source_type:'official_results_presentation',source_sha256:'invalid',theme:'material_event',text:'FORBIDDEN HASH'}
 ]};
 const view=JSON.stringify(comments(m,{period:'Q3 2026',brief:[{period:'Q3 2026',companies:['Fremtind'],theme:'regulation',text:'FORBIDDEN EDITORIAL',source_url:'https://issuer.invalid/news'}]},'group','all',ctx));
 assert.match(view,/premie- og prisjusteringer/);
 assert.match(view,/bedre underliggende skadeprosent/);
 assert.match(view,/Dokumentert hendelse i rapport/);
 assert.doesNotMatch(view,/FORBIDDEN|vekst i kundebestanden/);
});

test('causal commentary prioritises why, covers the expense ratio and selects material events without duplicating themes',()=>{
 const m={period:{year:2026,quarter:3},mode:'quarter',eligible:[{company:'Fremtind',growth:8,cr:75,deltas:{combined_ratio:-4,loss_ratio:-3,expense_ratio:-1}},{company:'Gjensidige',growth:6,cr:74,deltas:{combined_ratio:-2,loss_ratio:-2,expense_ratio:0}}]};
 const base={company:'Fremtind',period:'Q3 2026',source_document_period:'Q3 2026',period_type:'quarter',views:['group/all'],source_type:'official_quarterly_report',source_sha256:'a'.repeat(64),source_page:9,source_url:'https://issuer.invalid/report.pdf',evidence:'exact original source fragment'};
 const e=(theme,topic,priority,text,category='')=>({...base,theme,topic,priority,text,category});
 const ctx={insights:[
  e('growth_explanation','pm_volume',100,'Prisøkninger og høyere volum innen boligforsikring støtter inntektene.','volume'),
  e('growth_explanation','bm_restraint',99,'I bedriftsmarkedet reduserer strengere risikoutvelgelse volumveksten.','restraint'),
  e('loss_explanation','frequency',100,'Lavere skadefrekvens på bil reduserer skadeprosenten.','frequency'),
  e('cost_explanation','reclassification',100,'Lavere kostnadsprosent skyldes omklassifisering av lånerenter, ikke bare effektivisering.'),
  e('event_explanation','named_fire',100,'Brannen i Krokstadelva kostet 176 mill. kroner netto i kvartalet.'),
  e('event_explanation','pm_fire',99,'Brannen i Krokstadelva kostet 175 mill. kroner i privatporteføljen.'),
  {...e('event_explanation','bad',120,'FORBIDDEN'),source_document_period:'Q2 2026'}
 ]};
 const c=comments(m,{},'group','all',ctx);
 assert.equal(c[0].paragraphs.length,1);
 assert.match(c[0].paragraphs[0],/Prisøkninger.*volum.*risikoutvelgelse/);
 assert.match(c[1].paragraphs[0],/skadefrekvens.*omklassifisering/);
 assert.match(c[2].paragraphs[0],/Brannen.*Fremtind.*176 mill/);
 assert.doesNotMatch(JSON.stringify(c),/FORBIDDEN|175 mill|Rapporterte vekstdrivere omfatter/);
});

test('causal editorial selection retains contrasting drivers and avoids repeating the same large-loss story',()=>{
 const m={period:{year:2026,quarter:3},mode:'ytd',eligible:[{company:'Tryg',growth:3,cr:89,deltas:{combined_ratio:14,loss_ratio:14,expense_ratio:0}},{company:'Fremtind',growth:5,cr:81,deltas:{combined_ratio:-1,loss_ratio:-1,expense_ratio:0}}]};
 const b={company:'Tryg',period:'Q3 2026',source_document_period:'Q3 2026',period_type:'ytd',views:['group/all'],source_type:'official_quarterly_report',source_sha256:'a'.repeat(64),source_page:6,source_url:'https://issuer.invalid/report.pdf',evidence:'source fragment'};
 const e=(theme,topic,priority,text,category='')=>({...b,theme,topic,priority,text,category});
 const ctx={insights:[
 e('growth_explanation','pm_product_volumes',104,'Privatveksten støttes av pris og volum innen eiendom.','volume'),
 e('growth_explanation','premium_adjustment',86,'GJENTATT PRIS','price'),
 e('growth_explanation','bm_selectivity',105,'Strengere risikoutvelgelse bremser veksten i bedrift.','restraint'),
 e('loss_explanation','workers_comp_adjusted',115,'Dansk avsetning forklarer rapportert svekkelse.','adverse'),
 e('loss_explanation','motor_frequency',102,'Lavere skadefrekvens gir motvirkende effekt.','frequency'),
 e('loss_explanation','weather',94,'Lavere værskader gir en midlertidig gevinst.','weather'),
 e('cost_explanation','control',99,'Kostnadskontrollen er stram.'),
 e('event_explanation','named_fire',105,'Brannen belastet netto storskader med 176 mill. kroner.'),
 e('event_explanation','bm_large_loss',107,'GJENTATT STORSKADE'),
 e('event_explanation','revenue_recognition_base',98,'En endring i inntektsføring påvirker sammenligningen.')
 ]};
 const c=comments(m,{},'group','all',ctx),s=JSON.stringify(c);
 assert.doesNotMatch(s,/GJENTATT/);
 assert.match(c[1].paragraphs[0],/lavere skadefrekvens/i);
 assert.match(c[1].paragraphs[0],/avsetning hos Tryg/i);
 assert.match(c[1].paragraphs[0],/Kostnadskontrollen/);
 assert.match(c[1].paragraphs[0],/Lavere værskader/);
 assert.ok(c[1].paragraphs[0].split(/\s+/).length<=125);
 assert.match(c[2].paragraphs[0],/176 mill.*inntektsføring/);
});

test('market profitability uses five contiguous quarters and all nine issuers without filling missing periods',()=>{
 const {timeline,profitabilityHistory,trendChart}=require('../scripts/market_overview.js');
 assert.deepEqual(timeline({year:2026,quarter:3}),['Q3 2025','Q4 2025','Q1 2026','Q2 2026','Q3 2026']);
 assert.deepEqual(timeline({year:2026,quarter:4}),['Q4 2025','Q1 2026','Q2 2026','Q3 2026','Q4 2026']);
 assert.deepEqual(timeline({year:2027,quarter:1}),['Q1 2026','Q2 2026','Q3 2026','Q4 2026','Q1 2027']);
 const f={observations:[...rows('Fremtind',100,80,60,20,'NOKm','group',null,2026,1),...rows('Fremtind',100,75,55,20,'NOKm','group',null,2026,3)]};
 const h=profitabilityHistory(f,{},null,{year:2026,quarter:3});
 assert.equal(h.series.length,9);
 assert.deepEqual(h.series[0].points.map(p=>p?.cr??null),[null,null,80,null,75]);
 const html=trendChart(h);
 assert.equal((html.match(/class="mo-line-point"/g)||[]).length,2);
 assert.match(html,/d=" M[^"]+ M[^"]+"/);
 assert.doesNotMatch(html,/data-period="Q2 2026" data-cr=/);
 const next=profitabilityHistory(f,{},null,{year:2026,quarter:4});
 assert.equal(next.periods[0],'Q4 2025');assert.equal(next.series[0].points.at(-1),null);
});

test('CR chart defaults to all issuers, offers explicit adaptive focus and preserves every source value',()=>{
 const {crTrendView,trendChart}=require('../scripts/market_overview.js');
 const periods=['Q3 2025','Q4 2025','Q1 2026','Q2 2026','Q3 2026'];
 const fixture={
  Fremtind:[76.7,77,79.8,77.5,73],
  Gjensidige:[79.7,88.3,79.2,78.9,73.6],
  Tryg:[78.6,81.4,84,88.8,76.8],
  Sampo:[83,84.3,84.4,82.9,82.6],
  Frende:[85.3,90.8,93.9,81.3,84],
  Protector:[83.1,85,84.9,81.5,82.7],
  Storebrand:[89,93,93,87,87],
  'KLP Skadeforsikring':[85.9,124.019,100.37,99.3,89.09],
  'Alm. Brand':[82.2,82.49,83.1,101.7,75.3]
 };
 const history={periods,series:Object.entries(fixture).map(([company,values])=>({company,points:values.map(cr=>({cr,source_url:'https://example.com/official.pdf'}))}))};
 const before=JSON.stringify(history),focus=crTrendView(history,false),full=crTrendView(history);
 assert.deepEqual(focus.excluded.map(e=>e.company),['KLP Skadeforsikring']);
 assert.equal(focus.visible.length,8);
 assert.deepEqual(focus.axis,{low:70,high:105,step:5});
 assert.equal(full.visible.length,9);
 assert.ok(full.axis.high>=124.019&&full.axis.low<=73);
 assert.ok(focus.axis.high-focus.axis.low<full.axis.high-full.axis.low);
 for(const v of [focus,full])assert.ok(v.visible.every(s=>s.points.every(p=>p.cr>=v.axis.low&&p.cr<=v.axis.high)));
 const html=trendChart(history);
 assert.match(html,/Combined ratio – siste fem kvartaler · Gruppe\/konsern/);
 assert.match(html,/Tilpass utsnitt/);
 assert.match(html,/data-cr-mode="all"/);
 assert.match(html,/class="mo-line-series" data-company="KLP Skadeforsikring"/);
 assert.match(html,/data-cr="124.019"/);
 assert.equal((html.match(/class="mo-line-series"/g)||[]).length,9);
 const focusHtml=trendChart(history,false);
 assert.match(focusHtml,/Vis alle 9/);
 assert.match(focusHtml,/KLP Skadeforsikring · Q4 2025/);
 assert.doesNotMatch(focusHtml,/class="mo-line-series" data-company="KLP Skadeforsikring"/);
 assert.match(focusHtml,/class="mo-line-legend-item" data-company="KLP Skadeforsikring" data-visible="false"/);
 assert.match(focusHtml,/<tr data-company="KLP Skadeforsikring">/);
 const highlighted=trendChart(history,true,true,'KLP Skadeforsikring');
 assert.match(highlighted,/data-company="KLP Skadeforsikring" data-highlighted="true" data-muted="false"/);
 assert.equal((highlighted.match(/data-muted="true"/g)||[]).length,8);
 assert.match(highlighted,/class="mo-line-legend-item" data-company="KLP Skadeforsikring" data-visible="true" aria-pressed="true"/);
 assert.match(highlighted,/data-period="Q3 2026" data-cr="89.09" data-latest="true"/);
 assert.match(highlighted,/data-cr-point-detail/);
 const {crTrendSummary,crTrendComment}=require('../scripts/market_overview.js');
 const trend=crTrendSummary(history);
 assert.equal(trend.reported.length,9);
 assert.equal(trend.paired.length,9);
 assert.equal(trend.lowest[0].company,'Fremtind');
 assert.equal(trend.improved[0].company,'Alm. Brand');
 assert.equal(trend.worsened[0].company,'Frende');
 assert.ok(trend.medianChange<0);
 const comment=crTrendComment(history);
 assert.ok(html.includes(comment)&&focusHtml.includes(comment)&&highlighted.includes(comment),'Visual filters must never change analysis');
 assert.equal(JSON.stringify(history),before,'Source history must never be modified');
 const calm={periods,series:history.series.map(s=>({...s,points:periods.map((_,i)=>({cr:80+i*.2}))}))};
 const calmView=crTrendView(calm);
 assert.equal(calmView.visible.length,9);assert.equal(calmView.excluded.length,0);
 assert.ok(calmView.axis.high-calmView.axis.low>=10);
 assert.ok(calmView.axis.high-calmView.axis.low<=15);
 const sparse={periods,series:history.series.slice(6)};
 assert.equal(crTrendView(sparse).excluded.length,0,'Do not hide companies when there are too few comparable peers');
 const lower={periods,series:history.series.map(s=>({...s,points:s.company==='KLP Skadeforsikring'?s.points.map((p,i)=>({...p,cr:i===1?30:83})):s.points.map(p=>({...p,cr:80+(p.cr%8)}))}))};
 assert.deepEqual(crTrendView(lower).excluded.map(e=>e.company),['KLP Skadeforsikring']);
});

test('calendar moves only reported issuers, matches exact next quarter, and hides completed pending list',()=>{
 const {reportQueues}=require('../scripts/market_overview.js');
 const calendar={'Fremtind':{events:[{period:'Q4 2026',date:'2027-02-01'},{period:'Q1 2027',date:'2027-04-29'}]},'Tryg':{events:[{period:'Q4 2026',date:'2027-01-22'}]},'Sampo / If':{events:[{period:'Q1 2027',date:'2027-05-05'}]}};
 const before=reportQueues('Q4 2026',['Tryg'],calendar);
 assert.equal(before.pending.length,8);assert.equal(before.nextPeriod,'Q1 2027');
 assert.equal(before.pending.find(r=>r.company==='Fremtind').date,'2027-02-01');
 assert.equal(before.next.find(r=>r.company==='Tryg').date,null);
 assert.equal(before.pending.find(r=>r.company==='Frende').date,null);
 const after=reportQueues('Q4 2026',['Tryg','Fremtind','Frende'],calendar);
 assert.equal(after.pending.length,6);assert.equal(after.next.length,3);
 assert.equal(after.next.find(r=>r.company==='Fremtind').date,'2027-04-29');
 assert.equal(after.next.find(r=>r.company==='Frende').date,null);
 const all=reportQueues('Q4 2026',after.pending.map(r=>r.company).concat(after.next.map(r=>r.company)),calendar);
 assert.equal(all.pending.length,0);assert.equal(all.next.length,9);
});

test('Sampo company detail has exact Nordic segment scope, quarter and complete income-weighted HIÅ',()=>{
 const {sampoNordicSegments}=require('../scripts/market_overview.js');
 const data=[];
 for(const y of [2025,2026])for(let q=1;q<=3;q++)for(const [seg,base] of [['Private Nordic',100],['Nordic Commercial',50]]){
   const revenue=base+(y===2026?10*q:0),cr=80+q,loss=60+q;
   data.push(...rows('Sampo',revenue,cr,loss,20,'EURm','reported_segment',seg,y,q).concat({...rows('Sampo',revenue,cr,loss,20,'EURm','reported_segment',seg,y,q)[0],metric:'insurance_service_result',value:revenue*.2}).map(x=>({...x,source_definition:'Sampo interim statement; '+seg+' reported financial table'})));
 }
 data.push(...rows('Sampo',9999,1,1,0,'EURm','group',null,2026,3));
 const h=sampoNordicSegments({observations:data},{year:2026,quarter:3},'ytd');
 assert.deepEqual(h.map(x=>x.segment),['Private Nordic','Nordic Commercial']);
 assert.equal(h[0].metrics.insurance_revenue,360);
 assert.equal(h[0].metrics.insurance_service_result,72);
 assert.ok(Math.abs(h[0].metrics.combined_ratio-(110*81+120*82+130*83)/360)<1e-10);
 assert.equal(h[0].method,'calculated_ytd');
 const q=sampoNordicSegments({observations:data},{year:2026,quarter:3});
 assert.equal(q[0].metrics.insurance_revenue,130);assert.equal(q[1].metrics.combined_ratio,83);
 const missing=sampoNordicSegments({observations:data.filter(x=>!(x.segment==='Private Nordic'&&x.year===2026&&x.quarter===2))},{year:2026,quarter:3},'ytd');
 assert.equal(missing[0].metrics,null);assert.ok(missing[1].metrics);
});

test('uniform financial arrows are based on the same-year comparison, never missing values',()=>{
 const {financialNumber,financialTrend}=require('../scripts/market_overview.js');
 assert.equal(financialNumber('1\u00a0234,5 MNOK'),1234.5);
 assert.equal(financialNumber('−3,2 %'),-3.2);
 assert.equal(financialNumber('Q3 2025: —'),null);
 assert.equal(financialTrend('—',0),null);
 assert.deepEqual(financialTrend(73,76.7,true),{direction:'down',icon:'▼',tone:'good'});
 assert.deepEqual(financialTrend(85,80,true),{direction:'up',icon:'▲',tone:'bad'});
 assert.deepEqual(financialTrend(4.2,3),{direction:'up',icon:'▲',tone:'good'});
 assert.equal(financialTrend(7,7).tone,'flat');
});


test('commentary names each exceptional issuer and puts shared trends first',()=>{
 const m={period:{year:2026,quarter:3},mode:'quarter',eligible:['Tryg','Fremtind','Gjensidige','Protector'].map(company=>({company,growth:8,cr:80,deltas:{combined_ratio:-2,loss_ratio:-2,expense_ratio:0}}))};
 const base={period:'Q3 2026',source_document_period:'Q3 2026',period_type:'quarter',views:['group/all'],source_type:'official_quarterly_report',source_sha256:'a'.repeat(64),source_page:8,source_url:'https://issuer.invalid/doc.pdf',evidence:'verified original report fragment'};
 const driver=(company,driver)=>({...base,company,theme:'growth_driver',driver,text:driver});
 const explain=(company,theme,topic,text,priority=100,category='')=>({...base,company,theme,topic,driver:topic,text,priority,category});
 const ctx={insights:[
  driver('Fremtind','price'),driver('Gjensidige','price'),
  {...driver('Gjensidige','price'),source_page:9,source_type:'official_results_presentation'},
  driver('Protector','volume_up'),
  explain('Gjensidige','growth_explanation','premium_adjustment','Premiejusteringer er en sentral driver i den rapporterte porteføljen.',80,'price'),
  explain('Tryg','event_explanation','motor_distribution','Nye bilforsikringspartnerskap med Mercedes-Benz i Sverige og XPENG i Norge.',110),
  explain('Fremtind','event_explanation','named_fire','Brannen i Krokstadelva ga storskader på 176 mill. kroner.',105),
  {...explain('Tryg','loss_explanation','workers_comp_adjusted','Dansk yrkesskadeavsetning påvirker CR.',105,'adverse')},
  {...explain('Gjensidige','event_explanation','stale','FORBIDDEN',120),source_document_period:'Q2 2026'}
 ]};
 const c=comments(m,{},'group','all',ctx),g=c[0].paragraphs.join(' '),cr=c[1].paragraphs.join(' '),events=c[2].paragraphs.join(' ');
 assert.match(g,/Medianveksten.*På tvers av selskapene er premie- og prisjusteringer/);
 assert.doesNotMatch(g,/Gjensidige|Fremtind|Protector|Tryg/);
 assert.match(events,/Trygs nye bilforsikringspartnerskap med Mercedes-Benz/);
 assert.match(events,/Brannen i Krokstadelva ga Fremtind storskader/);
 assert.match(cr,/yrkesskadeavsetning hos Tryg/);
 assert.doesNotMatch(JSON.stringify(c),/(?:Tryg|Gjensidige|Fremtind|Protector)\s*:/);
 assert.doesNotMatch(JSON.stringify(c),/FORBIDDEN/);
 const one={insights:[driver('Tryg','price'),{...driver('Tryg','price'),source_page:12,source_type:'official_results_presentation'}]};
 const singleton=comments(m,{},'group','all',one)[0].paragraphs.join(' ');
 assert.match(singleton,/I deler av markedet knyttes inntektsutviklingen til premie- og prisjusteringer/);
 assert.doesNotMatch(singleton,/På tvers av selskapene|Tryg/);
 const fallback={insights:[{...base,company:'Tryg',theme:'material_event',text:'Samarbeid med Mercedes-Benz.'}]};
 assert.match(comments(m,{},'group','all',fallback)[2].paragraphs.join(' '),/Tryg.*Samarbeid med Mercedes-Benz/);
 const later={...m,period:{year:2026,quarter:4}};
 assert.doesNotMatch(JSON.stringify(comments(later,{},'group','all',ctx)),/Mercedes-Benz|Krokstadelva|yrkesskadeavsetning|premie- og prisjusteringer/);
});

test('all nine issuers use three paragraphs and never reuse stale quarter causes',()=>{
 const {companyQuarterNarrative,companyBriefIsQualitative}=require('../scripts/market_overview.js');
 const companies=['Fremtind','Gjensidige','Tryg','Sampo','Frende','Protector','Storebrand','KLP Skadeforsikring','Alm. Brand'];
 const make=(year,q,rev,cr)=>companies.flatMap(c=>rows(c,rev,cr,cr-20,20,'NOKm','group',null,year,q).concat({...rows(c,rev,cr,cr-20,20,'NOKm','group',null,year,q)[0],metric:'insurance_service_result',value:rev*(100-cr)/100}));
 const f={observations:[...make(2026,4,1200,81),...make(2025,4,1000,85)]};
 const event={company:'Sampo',period:'Q4 2026',source_document_period:'Q4 2026',period_type:'quarter',views:['group/all'],theme:'growth_explanation',topic:'sampo_private_sme',priority:100,text:'Privatforsikring og SMB-segmentet bidrar bredt til inntektsveksten.',evidence:'verified source fragment',source_type:'official_quarterly_report',source_url:'https://issuer.invalid/report.pdf',source_sha256:'a'.repeat(64),source_page:5};
 const cx={insights:[event,{...event,period:'Q3 2026',source_document_period:'Q3 2026',text:'FORBIDDEN OLD QUARTER',priority:200}]};
 for(const c of companies){
   const x=companyQuarterNarrative(c,'Q4 2026',f,cx);
   assert.equal(x.period,'Q4 2026');assert.equal(x.paragraphs.length,3);
   assert.ok(x.paragraphs.every(p=>p.trim().length>25));
   assert.ok(x.sources.length);assert.match(x.paragraphs[0],/Q4 2026/);
   assert.doesNotMatch(x.paragraphs.join(' '),/FORBIDDEN/);
   assert.ok(x.paragraphs.every(p=>companyBriefIsQualitative(p,'Q4 2026')),c+' must not repeat KPI values');
   assert.equal(companyQuarterNarrative(c,'Q1 2027',f,cx),null);
 }
 const sam=companyQuarterNarrative('Sampo','Q4 2026',f,cx);
 assert.match(sam.paragraphs[1],/SMB-segmentet/);
 assert.ok(sam.sources.some(s=>s.page===5));
 const nf={observations:[...f.observations,...make(2027,1,1300,77)]};
 const later=companyQuarterNarrative('Sampo','Q1 2027',nf,cx);
 assert.match(later.paragraphs[0],/Q1 2027/);
 assert.doesNotMatch(later.paragraphs.join(' '),/SMB-segmentet|FORBIDDEN|Q4 2026/);
});


test('CR trend commentary uses paired reporting cohorts, not stale or unverified values',()=>{
 const {crTrendSummary,crTrendComment}=require('../scripts/market_overview.js');
 const p=cr=>({cr,source_url:'https://issuer.example/report.pdf',source_page:3});
 const history={periods:['Q1 2026','Q2 2026','Q3 2026','Q4 2026','Q1 2027'],series:[
  {company:'Fremtind',points:[null,null,null,p(90),p(80)]},
  {company:'Gjensidige',points:[null,null,null,p(85),p(83)]},
  {company:'Tryg',points:[null,null,null,p(80),p(79)]},
  {company:'Sampo',points:[null,null,null,null,p(50)]},
  {company:'KLP Skadeforsikring',points:[null,null,null,p(110),null]},
  {company:'Alm. Brand',points:[null,null,null,p(75),{cr:1,source_url:'http://unverified.invalid'}]}
 ]};
 const result=crTrendSummary(history);
 assert.equal(result.reported.length,4);
 assert.equal(result.paired.length,3);
 assert.equal(result.medianChange,-2);
 assert.equal(result.spreadChange,-6);
 assert.equal(result.lowest[0].company,'Sampo');
 assert.equal(result.worsened.length,0);
 assert.doesNotMatch(crTrendComment(history),/Størst svekkelse|Alm\. Brand|KLP Skadeforsikring/);
 assert.match(crTrendComment(history),/Medianen av de individuelle CR-endringene falt med 2,0 prosentpoeng/);
 const empty={...history,series:history.series.map(s=>({...s,points:s.points.slice(0,4).concat(null)}))};
 assert.match(crTrendComment(empty),/Ingen kildeverifiserte CR-tall/);
 const single={...history,series:[history.series[0]]};
 assert.equal(crTrendSummary(single).medianChange,null);
 assert.match(crTrendComment(single),/Grunnlaget er for lite/);
});


test('five-quarter selector uses actual net loss and expense components, source links and gaps',()=>{
 const {trendMetricHistory,trendChart,crTrendSummary,crTrendComment,historyValues}=require('../scripts/market_overview.js');
 const periods=['Q4 2025','Q1 2026','Q2 2026','Q3 2026','Q4 2026'];
 const p=(cr,loss,cost)=>({cr,loss,cost,source_url:'https://issuer.example/cr.pdf',source_page:2,
   metricEvidence:{cr:{source_url:'https://issuer.example/cr.pdf',source_page:2},loss:{source_url:'https://issuer.example/net.pdf',source_page:4},cost:{source_url:'https://issuer.example/cost.pdf',source_page:5}}});
 const history={periods,series:[
  {company:'Fremtind',points:[p(80,60,20),null,p(83,62,21),p(81,64,17),p(82,62,20)]},
  {company:'Tryg',points:[p(84,70,14),null,null,p(84,67,17),p(83,65,18)]},
  {company:'KLP Skadeforsikring',points:[null,null,null,p(100,88,12),p(90,null,null)]}
 ]};
 const unchanged=JSON.stringify(history);
 assert.deepEqual(trendMetricHistory(history,'loss').series[0].points.map(p=>p?.cr??null),[60,null,62,64,62]);
 assert.deepEqual(trendMetricHistory(history,'cost').series[0].points.map(p=>p?.cr??null),[20,null,21,17,20]);
 assert.equal(trendMetricHistory(history,'loss').series[0].points.at(-1).source_page,4);
 assert.equal(trendMetricHistory(history,'cost').series[0].points.at(-1).source_page,5);
 assert.equal(trendMetricHistory(history,'loss').series[2].points.at(-1),null);
 const cr=trendChart(history),loss=trendChart(history,true,false,null,'loss'),cost=trendChart(history,true,true,null,'cost');
 assert.match(cr,/data-mo-trend-metric="cr" aria-pressed="true"/);
 assert.match(loss,/Netto skadeprosent – siste fem kvartaler · Gruppe\/konsern/);
 assert.match(loss,/data-trend-metric="loss"/);
 assert.match(loss,/data-metric="loss" data-value="62"/);
 assert.doesNotMatch(loss,/https:\/\/issuer.example\/net.pdf/);
 assert.match(historyValues(trendMetricHistory(history,'loss'),'loss',true),/https:\/\/issuer.example\/net.pdf/);
 assert.doesNotMatch(loss,/100 % · teknisk balansepunkt/);
 assert.match(cost,/Kostnadsprosent – siste fem kvartaler · Gruppe\/konsern/);
 assert.match(cost,/data-metric="cost" data-value="20"/);
 assert.doesNotMatch(cost,/https:\/\/issuer.example\/cost.pdf/);
 assert.match(historyValues(trendMetricHistory(history,'cost'),'cost',true),/https:\/\/issuer.example\/cost.pdf/);
 assert.doesNotMatch(cost,/100 % · teknisk balansepunkt/);
 assert.equal(crTrendSummary(history,'loss').reported.length,2);
 assert.equal(crTrendSummary(history,'loss').paired.length,2);
 assert.equal(crTrendSummary(history,'cost').improved.length,0);
 assert.match(crTrendComment(history,'loss'),/netto skadeprosent/);
 assert.match(crTrendComment(history,'cost'),/kostnadsprosent/);
 assert.ok(loss.includes(crTrendComment(history,'loss')));
 assert.ok(trendChart(history,false,false,'Tryg','loss').includes(crTrendComment(history,'loss')));
 const empty={periods,series:[{company:'Fremtind',points:periods.map(()=>({cr:80,source_url:'https://issuer.example/report.pdf'}))}]};
 assert.match(trendChart(empty,true,false,null,'loss'),/data-mo-trend-metric="cr"/);
 assert.match(trendChart(empty,true,false,null,'loss'),/Ingen kildeverifiserte historiske tall/);
 assert.equal(JSON.stringify(history),unchanged);
});

test('explicit gross and underlying source rows cannot become net history points',()=>{
 const {profitabilityHistory}=require('../scripts/market_overview.js');
 const base=rows('Fremtind',100,80,60,20,'NOKm','group',null,2026,3);
 for(const label of ['Gross claims ratio','Underlying loss ratio','Skadeprosent brutto']){
  const feed={observations:base.map(r=>r.metric==='loss_ratio'?{...r,source_definition:label}:r)};
  const point=profitabilityHistory(feed,{},null,{year:2026,quarter:3}).series[0].points.at(-1);
  assert.equal(point.cr,80);
  assert.equal(point.loss,null);
 }
});


test('company briefs retain documented explanations, never numerical KPI repetitions',()=>{
 const {companyBriefIsQualitative:ok,companyBriefInsight,companyQuarterNarrative}=require('../scripts/market_overview.js');
 for(const text of ['CR 75,3 %','Veksten var 10 prosent','Resultatet økte 120 mill. DKK','Utbytte på fem kroner per aksje','Bedring med 4 prosentpoeng','Q3 2025 var godt'])assert.equal(ok(text,'Q3 2026'),false,text);
 assert.ok(ok('I Q3 2026 bidro bankpartnerskap til vekst.','Q3 2026'));
 const templates=[
  ['bm_soft_market','Et mykere yrkesskademarked og strengere seleksjon av store kunder trekker ned veksten. Uten yrkesskade og industrikunder var rapportert premievekst 4,2 %.','seleksjon'],
  ['lower_revenue_denominator','Kostnadsprosenten steg i en dansk bedriftsportefølje selv om driftskostnadene falt fra 500 til 450 mill. DKK, fordi inntektsgrunnlaget ble mindre.','inntektsgrunnlaget'],
  ['workers_comp_current','Dansk yrkesskadedom belaster fortsatt underliggende skadeprosent i en bedriftsportefølje med rundt 1,5 prosentpoeng i kvartalet, etter at den store engangseffekten ble innregnet tidligere i år.','yrkesskadedommen'],
  ['uk_volume','Britisk privatforsikring viser et konkret volumbidrag: den rapporterte LCP-bestanden har økt 8 % på ett år.','LCP'],
  ['klp_reserve_pressure','Tidligere skadeårs reserver utvikler seg negativt, med en særskilt belastning knyttet til yrkesskader i kvartalet.','reserver']
 ];
 for(const [topic,text,expected] of templates){
   const p=companyBriefInsight({topic,text},'Q3 2026');
   assert.ok(p.includes(expected)&&ok(p,'Q3 2026'),topic+' '+p);
 }
 assert.equal(companyBriefInsight({topic:'unknown',text:'Resultatet ble 400 MNOK.'},'Q3 2026'),'');
 const feed={observations:[...rows('Alm. Brand',1200,81,61,20,'DKKm','group',null,2026,3),...rows('Alm. Brand',1000,85,65,20,'DKKm','group',null,2025,3)]};
 const base={company:'Alm. Brand',period:'Q3 2026',source_document_period:'Q3 2026',period_type:'quarter',views:['group/bm'],priority:100,evidence:'verified source fragment',source_type:'official_quarterly_report',source_url:'https://issuer.invalid/report.pdf',source_sha256:'a'.repeat(64),source_page:5};
 const insights=templates.slice(0,3).map(([topic,text],i)=>({...base,topic,text,theme:['growth_explanation','cost_explanation','event_explanation'][i]}));
 insights.push({...base,topic:'bad',text:'CR var 75 % og resultatet 100 MDKK.',theme:'loss_explanation',priority:999});
 const article=companyQuarterNarrative('Alm. Brand','Q3 2026',feed,{insights});
 assert.ok(article.paragraphs.every(p=>ok(p,'Q3 2026')));
 assert.match(article.paragraphs.join(' '),/seleksjon/);
 assert.match(article.paragraphs.join(' '),/inntektsgrunnlaget/);
 assert.match(article.paragraphs.join(' '),/yrkesskadedommen/);
 assert.doesNotMatch(article.paragraphs.join(' '),/75 %|100 MDKK/);
 assert.ok(article.sources.some(s=>s.page===5));
});


test('central source catalog preserves official documents, historical periods, pages and entity boundaries',()=>{
 const {documentCatalog}=require('../scripts/market_overview.js');
 const feed={observations:rows('Fremtind',1200,81,61,20,'NOKm','group',null,2026,3)};
 const url=feed.observations[0].source_url;
 const extra=[{company:'Frende',scope:'subsidiary',source_url:'https://issuer.example/sub.pdf',source_page:4,source_document_period:'Q3 2026'}];
 const archive={periods:{'Q4 2025':{views:{'group/all/quarter':{sources:[{name:'KLP Skadeforsikring',url:'https://issuer.example/old.pdf',page:6}]}}}}};
 const editorial={periods:{'Q3 2026':{by_company:{Fremtind:{period:'Q3 2026',source_url:url,editorial_review:{verified:true,period:'Q3 2026',source_url:'https://issuer.example/review'}}}}}};
 const stocks={prices:{Tryg:{source_url:'https://issuer.example/stock'}}};
 const docs=documentCatalog(feed,null,null,{},archive,extra,editorial,stocks);
 assert.equal(docs.length,9);
 const get=(name,url)=>docs.find(c=>c.company===name).documents.find(d=>d.url===url);
 assert.equal(docs.find(c=>c.company==='Fremtind').documents.filter(d=>d.url===url).length,1);
 assert.ok(get('Fremtind',url).pages.length);
 assert.ok(get('Fremtind','https://issuer.example/review').kinds.includes('Kvartalsomtale'));
 assert.ok(get('Frende','https://issuer.example/sub.pdf').kinds.includes('Frende Skadeforsikring AS'));
 assert.deepEqual(get('KLP Skadeforsikring','https://issuer.example/old.pdf').periods,['Q4 2025']);
 assert.ok(get('Tryg','https://issuer.example/stock').kinds.includes('Aksjekurser'));
});
