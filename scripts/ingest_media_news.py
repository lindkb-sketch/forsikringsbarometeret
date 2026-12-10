#!/usr/bin/env python3
"""Independent media headline ingestion; never used as financial data."""
import datetime as dt,email.utils,hashlib,json,re,unicodedata,urllib.parse,urllib.request,xml.etree.ElementTree as ET
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
ROOT=Path(__file__).resolve().parents[1]; OUT=ROOT/'data/official_news.json'
PUBLISHERS={'dn.no':'DN','e24.no':'E24','finansavisen.no':'Finansavisen','finanswatch.no':'FinansWatch','vg.no':'VG','nrk.no':'NRK','nettavisen.no':'Nettavisen','aftenposten.no':'Aftenposten','reuters.com':'Reuters','kommunikasjon.ntb.no':'NTB Kommunikasjon','ntb.no':'NTB'}
KEYWORDS=re.compile(r'forsikr|insurance|gjensidige|fremtind|frende|protector|storebrand|tryg|sampo|klp skadeforsikring|alm[. ]+brand|if forsikring|naturskade|premie',re.I)
# Headlines are signals, not verified article content. Reject equity-market
# transactions, untitled company pages and earnings-only headlines.
NOISE=re.compile(r'(?i)aksj|børs|ticker|kursmål|kjøpsanbefal|primærinnsider|pd?mr\\b|meldepliktig|styremedlem|innsidehandel|notice of transaction|transaction by|rapportkalender|kvartalsresultat|kvartalsrapport|resultatfremleggelse|utbytte|stock|share price|analytiker')
EVENTS=re.compile(r'(?i)oppkjøp|oppkjøper|kjøper opp|fusjon|sammenslå|overtar|oppkjøpsbud|acquisition|merger|takeover|m&a|partnerskap|samarbeidsavtale|distribusjonsavtale|bankavtale|partneravtale|avtale med|strategisk samarbeid|strategisk sats|lanserer|markedsandel|konkurrans|kundeflukt|kundetap|kundevekst|prisøk|prishopp|prisvekst|øker forsikringspris|forsikringspremi|premieøk|naturskad|flom|storbrann|brannskad|ekstremvær|rekordskad|svindel|cyberangrep|dataangrep|erstatningskrav|store skader|store skade|millioner i skade|millionar i skade|insurance rates|market share|distribution deal|major claim|catastroph')
# Insurer-specific operational developments are relevant even without M&A
# terminology: claims decisions, road safety, customer satisfaction and loss trends.
INSURER_EVENT=re.compile(r'(?i)skademelding|skadetall|skadeoppgjør|vannskad|trafikkskad|påkjør|ulykk|glatt føre|vinterføre|elsparkesykkel|pipebrann|brannfare|rettshjelp|erstatning|avkort|dekke|dekning|medhold|avslag|kundetilfredshet|kundemisnøye|epsi|skadebehandling|bemanning|forebygg|advar|varsler|kostnad|rekord|direktør|konsernsjef|forsikringssjef|ny sjef|ansett|rekrutter|omorganiser|omstilling|distribusjon|satsing|inngår avtale|kundene|premier|forsikringstilbud')
# Canonical names match the nine company pages. "If" is the capitalized
# standalone insurance brand, not the English conjunction "if".
ISSUER_PATTERNS={
 'Fremtind':r'\bfremtind(?:s)?\b|\beika forsikring\b',
 'Gjensidige':r'\bgjensidige(?:s)?\b',
 'Tryg':r'\btryg(?:s)?\b',
 'Sampo':r'\bsampo(?:s)?\b|\bif\s*(?:skadeforsikring|forsikring|insurance)\b|(?-i:\bIf\b)',
 'Frende':r'\bfrende(?:s)?\b',
 'Protector':r'\bprotector(?:s)?\b',
 'Storebrand':r'\bstorebrand(?:s)?\b',
 'KLP Skadeforsikring':r'\bklp\s*(?:skadeforsikring|skade|forsikring)\b',
 'Alm. Brand':r'\balm\.?\s+brand(?:s)?\b|\bcodan\s*(?:forsikring|insurance)\b',
}
def company_names(title):
 return [name for name,pattern in ISSUER_PATTERNS.items() if re.search(pattern,title,re.I)]
def relevant(title):
 named=company_names(title)
 if NOISE.search(title) or not (KEYWORDS.search(title) or named):return False
 return bool(EVENTS.search(title) or (named and INSURER_EVENT.search(title)))
def feed_urls():
 queries=[
  '("Gjensidige" OR "Tryg forsikring" OR "Fremtind" OR "Frende" OR "Protector Forsikring" OR "Storebrand" OR "If forsikring" OR "Sampo" OR "KLP Skadeforsikring" OR "Alm. Brand") (oppkjøp OR fusjon OR samarbeid OR konkurranse OR markedsandel OR prisøkning OR forsikring) when:7d',
  '("forsikring" OR "forsikringsbransjen" OR "insurance") (oppkjøp OR partnerskap OR distribusjon OR naturskade OR storbrann OR premieøkning OR konkurranse) when:7d',
  '("Gjensidige" OR "Tryg" OR "Fremtind" OR "Frende" OR "Protector" OR "Storebrand" OR "Sampo" OR "KLP Skadeforsikring" OR "Alm. Brand") when:7d',
  '("Gjensidige" OR "Tryg Forsikring" OR "Frende Forsikring" OR "Fremtind Forsikring") (skader OR erstatning OR vinterføre OR brann OR kunder) when:7d',
  '("forsikringsbransjen" OR "forsikringsselskapene") (skadetall OR skadeoppgjør OR kundetilfredshet OR pris OR konkurranse) when:7d',
  'site:finanswatch.no (forsikring OR skadeforsikring OR forsikringsmarkedet OR forsikringsselskap) when:7d',
  'site:finanswatch.no ("Fremtind" OR "Gjensidige" OR "Tryg" OR "Frende" OR "Protector" OR "Storebrand" OR "Sampo" OR "If forsikring" OR "KLP Skadeforsikring" OR "Alm. Brand") when:7d',
  '("Protector Forsikring" OR "Sampo" OR "If Skadeforsikring" OR "KLP Skadeforsikring" OR "Alm. Brand" OR "Storebrand Forsikring") (forsikring OR kunder OR erstatning OR skade OR strategi OR oppkjøp) when:7d',
 ]
 return ['https://news.google.com/rss/search?'+urllib.parse.urlencode({'q':q,'hl':'no','gl':'NO','ceid':'NO:no'}) for q in queries]
def fetch(url):
 req=urllib.request.Request(url,headers={'User-Agent':'Forsikringsbarometeret/1.0'})
 with urllib.request.urlopen(req,timeout=30) as resp:
  if not resp.geturl().startswith('https://'):raise ValueError('Insecure redirect')
  data=resp.read(2_000_001)
 if len(data)>2_000_000:raise ValueError('RSS too large')
 return data
def parse_rss(payload,now=None):
 now=now or dt.datetime.now(dt.timezone.utc); root=ET.fromstring(payload); rows=[]
 if root.tag!='rss' or root.find('channel') is None:raise ValueError('Not a Google News RSS channel')
 for item in root.findall('.//channel/item'):
  title=(item.findtext('title') or '').strip(); src=item.find('source')
  domain=urllib.parse.urlsplit(src.attrib.get('url','')).hostname if src is not None else None
  domain=(domain or '').lower().removeprefix('www.')
  if domain not in PUBLISHERS:continue
  url=(item.findtext('link') or '').strip()
  if not url.startswith('https://') or (urllib.parse.urlsplit(url).hostname or '').removeprefix('www.') not in ('news.google.com',domain):continue
  try:
   published=email.utils.parsedate_to_datetime(item.findtext('pubDate'))
   if published.tzinfo is None:continue
   published=published.astimezone(dt.timezone.utc)
  except (ValueError,TypeError,AttributeError,OverflowError):continue
  if not dt.timedelta(0)<=now-published<=dt.timedelta(days=21):continue
  title=re.sub(r'\s+-\s+'+re.escape((src.text or '').strip())+r'$','',title,flags=re.I).strip()
  title=title[:300]
  if not relevant(title):continue
  key=hashlib.sha256((domain+'|'+re.sub(r'\W+','',title.casefold())).encode()).hexdigest()[:20]
  rows.append({'id':key,'headline':title,'publisher':PUBLISHERS[domain],'published_at':published.isoformat(),'source_url':url,'approved':True,'publisher_domain':domain,'source_type':'press_release_channel' if domain=='kommunikasjon.ntb.no' else 'editorial_media','companies':company_names(title),'provenance':'Google News RSS, attributed publisher headline only; full article not verified'})
 return rows
STOPWORDS={'med','for','til','som','har','fra','etter','det','den','og','nye','sine','etter','ved','fra','en','ett','sitt','sier','der','sin','norge','forsikring'}
def tokens(title):
 text=unicodedata.normalize('NFKD',title.casefold())
 text=''.join(c for c in text if not unicodedata.combining(c))
 text=text.replace('storbrannen','brann').replace('brannen','brann').replace('millionar','millioner').replace('kosta','kostet').replace('aukar','øker').replace('auka','økte').replace('prisane','prisene').replace('oppkjøpet','oppkjøp').replace('kjøper opp','oppkjøp')
 return set(t for t in re.split(r'[^a-z0-9æøå]+',text) if len(t)>2 and t not in STOPWORDS)
def issuers(title):
 return set(company_names(title))
def same_story(a,b):
 left,right=issuers(a['headline']),issuers(b['headline'])
 if left and right and not left.intersection(right):return False
 if a.get('source_url')==b.get('source_url'):return True
 x,y=tokens(a['headline']),tokens(b['headline'])
 if not x or not y:return False
 overlap=len(x&y)
 if overlap>=3 and overlap/min(len(x),len(y))>=0.7:return True
 # Different editorial wording about the same insurer, insured event and
 # monetary impact must not occupy two cards (including Bokmål/Nynorsk).
 important=lambda t:set(re.findall(r'[0-9]+(?:[.,][0-9]+)?',t))
 numbers_a,numbers_b=important(a['headline']),important(b['headline'])
 event_a=bool(re.search(r'brann|skad|flom|storm',a['headline'],re.I))
 event_b=bool(re.search(r'brann|skad|flom|storm',b['headline'],re.I))
 if left and left==right and event_a and event_b and numbers_a and numbers_a==numbers_b:
  return True
 return False
def merge(existing,new,now=None):
 # Old RSS items must not remain on the live news page indefinitely.
 now=now or dt.datetime.now(dt.timezone.utc)
 cutoff=now-dt.timedelta(days=21)
 def fresh(item):
  try:
   published=dt.datetime.fromisoformat(item['published_at'].replace('Z','+00:00'))
   return cutoff<=published.astimezone(dt.timezone.utc)<=now
  except (ValueError,TypeError,KeyError,AttributeError):
   return False
 items={x['id']:x for x in existing.get('items',[]) if x.get('id')}
 for x in new:items[x['id']]=x
 items={k:v for k,v in items.items() if fresh(v) and relevant(v.get('headline',''))}
 approved=sorted(items.values(),key=lambda x:dt.datetime.fromisoformat(x['published_at'].replace('Z','+00:00')),reverse=True)
 distinct=[]
 for row in approved:
  if not any(same_story(row,prior) for prior in distinct):distinct.append(row)
  if len(distinct)>=100:break
 return {'items':distinct,'last_checked_at':now.isoformat(),'latest_headline_at':distinct[0]['published_at'] if distinct else None,'source_policy':'Independent publisher-attributed media headlines, deduplicated across publishers; not quarterly reports'}
def collect(fetcher=fetch,now=None):
 """Each query is isolated. A failed source never discards successful results."""
 now=now or dt.datetime.now(dt.timezone.utc)
 urls=feed_urls()
 def one(entry):
  idx,url=entry
  try:return idx,parse_rss(fetcher(url),now),None
  except Exception as exc:return idx,[],type(exc).__name__
 with ThreadPoolExecutor(max_workers=4) as pool:
  results=list(pool.map(one,enumerate(urls,1)))
 incoming=[];failures=[]
 for idx,rows,error in results:
  if error:
   failures.append(idx)
   print(f'::warning::News RSS query {idx} failed ({error})',flush=True)
  else:incoming.extend(rows)
 if len(failures)==len(urls):raise RuntimeError('All news RSS queries failed; previous feed retained')
 return incoming,{'queries':len(urls),'successful':len(urls)-len(failures),'failed_queries':failures}
def run(fetcher=fetch,out=OUT,now=None):
 now=now or dt.datetime.now(dt.timezone.utc)
 old=json.loads(out.read_text(encoding='utf-8')) if out.exists() else {'items':[]}
 incoming,status=collect(fetcher,now)
 result=merge(old,incoming,now)
 result['source_status']=status
 if not status['failed_queries']:result['last_full_check_at']=now.isoformat()
 elif old.get('last_full_check_at'):result['last_full_check_at']=old['last_full_check_at']
 out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
 return result
if __name__=='__main__':
 print('Media headlines:',len(run()['items']))
