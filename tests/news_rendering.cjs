// Test the actual dashboard news renderer and five-minute refresh, without external requests.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const marker='<script id="live-editorial-market-updates">';
const start=html.indexOf(marker);
assert.notEqual(start,-1);
const script=html.slice(start+marker.length,html.indexOf('</script>',start));
const now=Date.parse('2026-12-10T12:00:00Z');
class FixedDate extends Date {
 constructor(...args){super(...(args.length?args:[now]));}
 static now(){return now;}
}
const row=(id,headline,hours,publisher='FinansWatch',companies=['Fremtind'],extra={})=>({
 id,headline,publisher,companies,approved:true,
 published_at:new Date(now-hours*3600000).toISOString(),
 source_url:'https://news.google.com/rss/articles/'+id,
 ...extra
});
const a=row('a','Fremtind ansetter ny forsikringsdirektør',1);
const b=row('b','Fremtind overtar stor portefølje',2);
const c=row('c','Fremtind varsler vannskader',3);
const d=row('d','Fremtind inngår partneravtale',4);
const e=row('e','Tryg advarer mot brannfare',5,'NTB Kommunikasjon',['Tryg'],{source_type:'press_release_channel'});
const old=row('old','Fremtind lanserer reiseforsikring',22*24);
const future=row('future','Fremtind varsler framtidig oppkjøp',-1);
const bad=row('bad','Fremtind utvider kundeprogram',0.1,'E24',['Fremtind'],{approved:false});
const ifStory=row('if','If forsikring varsler prisøkning',6,'E24',undefined);
delete ifStory.companies;
const klp=row('klp','KLP Skadeforsikring ansetter leder',7,'FinansWatch',['KLP Skadeforsikring']);
const alm=row('alm','Alm Brand inngår samarbeid',8,'FinansWatch',['Alm. Brand']);
let feed={items:[d,old,future,e,c,b,a,bad,ifStory,klp,alm],last_checked_at:new Date(now-300000).toISOString(),
 source_status:{queries:8,successful:8,failed_queries:[]}};
const window={FBActivePeriod:{label:'Q3 2026'}};
let refresh,timer,renderCount=0;
const fakeFetch=async url=>({ok:true,json:async()=>url.includes('official_news.json')?feed:{}});
const wrapper=new Function('window','fetch','setInterval','Date','MON_ORIG','show','current',[
 'let quarterChanges=()=>"",mediaNews=()=>"",companyMediaNews=()=>"",stockMarketSection=()=>"",quarterComment=()=>"",home=()=>"";',
 script,
 'return {overview:()=>mediaNews(),company:c=>companyMediaNews(c)};'
].join('\n'));
const view=wrapper(window,fakeFetch,(fn,ms)=>{refresh=fn;timer=ms;},FixedDate,{quarterComment:()=>''},()=>{renderCount++;},'home');
(async()=>{
 assert.equal(timer,300000,'frontend refresh cadence unchanged');
 await refresh();
 assert.deepEqual(window.FBNews.newsGroups().other.map(x=>x.id),['a','b','c','d'],'overview shows four newest valid stories, sorted by publication date');
 assert.deepEqual(window.FBNews.companyNewsItems('Fremtind').map(x=>x.id),['a','b','c'],'company shows three newest stories');
 assert.deepEqual(window.FBNews.companyNewsItems('Sampo').map(x=>x.id),['if'],'If aliases map to Sampo');
 assert.deepEqual(window.FBNews.companyNewsItems('KLP Skadeforsikring').map(x=>x.id),['klp']);
 assert.deepEqual(window.FBNews.companyNewsItems('Alm. Brand').map(x=>x.id),['alm']);
 assert.match(view.overview(),/FinansWatch/);
 assert.match(view.company('Tryg'),/NTB Kommunikasjon · Pressemelding/);
 assert.match(view.company('Fremtind'),/data-media-news-checked/);
 assert.match(view.overview(),/data-media-news-checked/);
 assert.ok(!view.overview().includes(old.headline));
 assert.ok(!view.company('Fremtind').includes(future.headline));
 assert.ok(!view.company('Fremtind').includes(bad.headline));
 const count=renderCount;
 const newest=row('newest','Fremtind åpner nytt kundesenter',0.2);
 feed={...feed,items:[...feed.items,newest],last_checked_at:new Date(now).toISOString(),
   source_status:{queries:8,successful:7,failed_queries:[1]}};
 await refresh();
 assert.ok(renderCount>count,'updated feed causes automatic rerender');
 assert.deepEqual(window.FBNews.newsGroups().other.map(x=>x.id),['newest','a','b','c']);
 assert.deepEqual(window.FBNews.companyNewsItems('Fremtind').map(x=>x.id),['newest','a','b']);
 assert.ok(!view.overview().includes(d.headline),'oldest overview item rolls out');
 assert.ok(!view.company('Fremtind').includes(c.headline),'oldest company item rolls out');
 assert.match(view.overview(),/Delvis kildekontroll/);
 assert.match(view.company('Fremtind'),/Delvis kildekontroll/);
 console.log('NEWS_RENDERING_PASS automatic refresh, nine-insurer matching, chronological rotation and source labels');
})().catch(e=>{console.error(e.stack||e);process.exitCode=1;});
