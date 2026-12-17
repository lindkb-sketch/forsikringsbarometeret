#!/usr/bin/env python3
"""Quarter-end portfolio importer, using issuer-specific explicit PDF tables.
Never extrapolate balances or calculate a percentage return from profit/closing assets.
Unknown layouts and incomplete allocations leave the previous dated snapshot intact.
Sources are the same period-matched official PDFs as the finance pipeline; every
imported value carries a page and SHA256 of the actual document.
"""
from __future__ import annotations
import argparse, calendar, hashlib, io, json, math, os, re, tempfile
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit, urldefrag
import pdfplumber

ROOT=Path(__file__).resolve().parents[1]
BASELINE='2026-Q3'
SCOPE={
 'Gjensidige':('Gjensidige Forsikring konsern · rapportert investeringsportefølje','NOK'),
 'Tryg':('Tryg A/S konsern','DKK'),
 'Alm. Brand':('Alm. Brand Group · skadeforsikring','DKK'),
 'Protector':('Protector Forsikring konsern','NOK'),
 'Fremtind':('Fremtind Holding konsern (inkl. livsforsikringsvirksomhet)','NOK'),
 'Frende':('Frende Skadeforsikring AS','NOK'),
 'KLP Skadeforsikring':('KLP Skadeforsikring AS','NOK'),
 'Sampo':('Sampo Group (inkl. If og øvrig skadeforsikring)','EUR'),
 'Storebrand':('Storebrand Forsikring AS (skadeforsikring)','NOK'),
}
HOSTS={
 'Gjensidige':{'gjensidige.com','www.gjensidige.com','gjensidige.se','www.gjensidige.se','mb.cision.com','www.gjensidige.no','live.euronext.com'},
 'Tryg':{'tryg.com','www.tryg.com','attachment.news.eu.nasdaq.com'},
 'Alm. Brand':{'investorrelations.almbrand.dk','almbrand.dk','s29.q4cdn.com','attachment.news.eu.nasdaq.com'},
 'Protector':{'investor.protectorforsikring.no','protectorforsikring.no','www.protectorforsikring.no','storage.mfn.se','mb.cision.com','attachment.news.eu.nasdaq.com'},
 'Fremtind':{'fremtind.no','www.fremtind.no','cdn.sanity.io','kommunikasjon.ntb.no','live.euronext.com'},
 'Frende':{'frende.no','www.frende.no','live.euronext.com','frende-cms-prod.s3.eu-central-1.amazonaws.com','frende.wrep.it'},
 'KLP Skadeforsikring':{'klp.no','www.klp.no'},
 'Sampo':{'sampo.com','www.sampo.com','attachment.news.eu.nasdaq.com'},
 'Storebrand':{'storebrand.com','www.storebrand.com','storebrand.no','www.storebrand.no'},
}
ASSETS={'fixed_income','equity','private_equity','real_estate','cash','other','unallocated_hedge','unallocated'}
MONTHS=('March','June','September','December')
NORSK=('mars','juni','september','desember')
ISSUER={'Gjensidige':r'gjensidige','Tryg':r'\btryg\b','Alm. Brand':r'alm\.?\s*brand','Protector':r'protector','Fremtind':r'fremtind\s+holding','Frende':r'frende\s+skadeforsikring','KLP Skadeforsikring':r'klp\s+skadeforsikring','Sampo':r'\bsampo\b','Storebrand':r'storebrand\s+forsikring'}
class Unverified(ValueError): pass

def require(ok,msg):
    if not ok: raise Unverified(msg)

def approved(company,url):
    p=urlsplit(url)
    return p.scheme=='https' and p.hostname in HOSTS[company] and not p.username and not p.password and p.port in (None,443) and (p.path.lower().endswith('.pdf') or p.hostname=='attachment.news.eu.nasdaq.com' or p.hostname=='kommunikasjon.ntb.no')

def period(y,q): return f'{y}-Q{q}'
def ending(y,q):
    m=q*3
    return calendar.monthrange(y,m)[1],m

def normalize(s):
    return s.replace('\u00a0',' ').replace('\u202f',' ').replace('−','-').replace('–','-').replace('\u00ad','').replace('\u200b','')
def compact(s):return re.sub(r'\s+',' ',normalize(s)).strip()
def date_pattern(y,q):
    d,m=ending(y,q)
    return rf'(?<!\d){d}\s*[./-]\s*0?{m}\s*[./-]\s*(?:{y}|{str(y)[2:]})\b|\b{d}\s+(?:{MONTHS[q-1]}|{NORSK[q-1]})\s+{y}\b'
def dated(s,y,q):return bool(re.search(date_pattern(y,q),compact(s),re.I))
def date_order(s,y,q):
    # Require the current quarter end before any comparative date on the same
    # header line. Reject a current-year figure in the comparative column.
    for line in normalize(s).splitlines():
        match=re.search(date_pattern(y,q),line,re.I)
        if not match:continue
        prefix=line[:match.start()]
        if not re.search(r'\b\d{1,2}[./-]\d{1,2}[./-](?:20\d{2}|\d{2})\b|\b\d{1,2}\s+(?:March|June|September|December|mars|juni|september|desember)\s+20\d{2}',prefix,re.I):return True
    return False
def q_pattern(y,q):
    return rf'(?<![\w-])Q\s*{q}\s*{y}\b|\b{q}\s*\.?\s*(?:kvartal|kv\.?|quarter)\s*{y}\b|\b{y}\s*Q\s*{q}\b|\b{3*q-2}\s*-\s*{3*q}\s*/\s*{y}\b'
def q_header(s,y,q):
    return bool(re.search(q_pattern(y,q),compact(s),re.I))
def comparison_header(s,y,q):
    # Isolated current and same quarter prior year must be distinct and
    # ordered. A YTD header, a closing balance date or a previous-year
    # column that happens to match the current quarter is not enough.
    for line in normalize(s).splitlines():
        cur=re.search(q_pattern(y,q),line,re.I)
        prev=re.search(q_pattern(y-1,q),line,re.I)
        if cur and prev and cur.start()<prev.start():return True
    return False
def verify_identity(pages,company,y,q):
    opening=compact('\n'.join(pages[:8]))
    require(re.search(ISSUER[company],opening,re.I), 'legal issuer not identified')
    # A quarterly header or explicit end date must occur in the opening
    # document pages in addition to the table-specific period check.
    require(q_header(opening,y,q) or dated(opening,y,q) or
        re.search(rf'\bQ1\s*-\s*Q{q}\s*{y}\b',opening,re.I) or
        re.search(rf'\b{q}\.?\s*kvartal\s*{y}\b',opening,re.I) or
        re.search(rf'\b{MONTHS[q-1]}\s*{y}\b',opening,re.I), 'report period not identified')

# Locale-aware numeric token extraction. Nordic space thousands are accepted
# only as a three-digit group; English commas as thousands, dot decimal.
def numbers(s,nordic=False):
    s=normalize(s)
    pat=(r'\(?-?(?:\d{1,3}(?: \d{3})+|\d+)(?:,\d+)?\)?%?|(?<!\S)[-—](?!\S)' if nordic else
         r'\(?-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?\)?%?|(?<!\S)[-—](?!\S)')
    out=[]
    for tok in re.findall(pat,s):
        if tok in ('-','—'):out.append(0.0);continue
        negative=tok.startswith('(')
        tok=tok.strip('()%')
        tok=tok.replace(' ','').replace(',','.') if nordic else tok.replace(',','')
        out.append(-float(tok) if negative else float(tok))
    return out

def vals(text,label,nordic=False):
    # Anchored label, no row may borrow numbers from an adjoining label.
    # Layout extraction and plain extraction are tried independently.
    pattern=re.compile(r'^\s*(?:'+label+r')\s*[¹²³⁴*]*\s+(?=\(?[\d−-])(.+?)\s*$',re.I)
    result=[]
    for line in normalize(text).splitlines():
        m=pattern.match(line)
        if m:
            tail=m.group(1)
            require(not re.search(r'[A-Za-zÆØÅæøå]',tail),'unexpected text in table row '+label)
            result.append(numbers(tail,nordic))
    return result

def row(text,label,nordic=False,count=None):
    options=vals(text,label,nordic)
    if count is not None:options=[v for v in options if len(v) in count]
    unique={tuple(x) for x in options if x}
    require(len(unique)==1,'missing or ambiguous row '+label)
    return list(next(iter(unique)))

def one_optional(fn):
    try:return fn()
    except Unverified:return None

def near(a,b,scale=1):
    # Only issuer rounding, never a residual dumped in "other".
    return abs(a-b)<=max(0.11,scale*0.51,abs(b)*0.00001)
def source(company,y,q,url,sha,page,caption):
    return {'title':f'{company} – Q{q} {y}, {caption}, PDF s. {page}', 'url':f'{url}#page={page}',
            'sha256':sha,'page':page,'document_period':period(y,q)}
def item(asset,value,label=None):
    require(asset in ASSETS and math.isfinite(value) and value>=0,'negative or invalid asset')
    return {'asset':asset,'value':round(value,6),**({'label':label} if label else {})}
def allocation(total,items,src,basis='Rapportert investeringsportefølje',unit='amount_m',coverage='asset_classes'):
    items=[x for x in items if x['value']>0]
    require(total>0 and items and len({x['asset'] for x in items})==len(items),'invalid allocation')
    target=100 if unit=='percent' else total
    # Renderer uses the same reconciliation threshold.
    require(abs(sum(x['value'] for x in items)-target)<=max(.11,abs(target)*.00001),'asset classes do not reconcile with reported total')
    return dict(total=round(total,6),unit=unit,items=items,source=src,basis=basis,coverage=coverage)
def result(label,v,src,unit='percent',note=None,prior=None):
    require(math.isfinite(v) and (unit!='percent' or -100<=v<=100),'invalid reported return')
    out=dict(label=label,value=round(v,6),unit=unit,source=src,**({'note':note} if note else {}))
    if prior is not None:
        require(math.isfinite(prior) and (unit!='percent' or -100<=prior<=100),'invalid prior return')
        p=src['document_period'];out.update(prior_value=round(prior,6),prior_period=str(int(p[:4])-1)+p[4:],prior_source=src)
    return out
def base(company,y,q):
    scope,currency=SCOPE[company]
    return dict(company=company,scope=scope,currency=currency,period=period(y,q))
def split_record(r,total,match,free,items,src,match_asset='fixed_income',note=None):
    require(abs(match+free-total)<=max(.11,total*.00001),'match + free does not reconcile')
    fa=allocation(free,items,src,'Andeler av friporteføljen')
    full=[dict(x) for x in items]
    if match_asset=='fixed_income':
        fixed=next((x for x in full if x['asset']=='fixed_income'),None)
        if fixed:fixed['value']=round(fixed['value']+match,6);fixed.pop('label',None)
        else:full.append(item('fixed_income',match))
    else:full.append(item('unallocated_hedge',match))
    r['allocation']=allocation(total,full,src,coverage='partial' if match_asset!='fixed_income' else 'asset_classes')
    r['split']=dict(match=match,free=free,source=src,free_allocation=fa)
    if note:r['note']=note
    return r

def gjensidige(pages,r,y,q,src):
    matches=[]
    for i,t in enumerate(pages,1):
        if not ('Closing balance' in t and date_order(t,y,q) and comparison_header(t,y,q)):continue
        try:
            # Four period-result columns followed by two dated closing balances.
            get=lambda l:row(t,l,count={6})[-2]
            match=get('Match portfolio');free=get('Free portfolio');total=get('Investment portfolio')
            fixed=sum(get(l) for l in (r'Fixed income\s*-\s*short duration','Global investment grade bonds','Global high yield bonds','Other bonds'))
            m=sum(get('Fixed[- ]income '+c) for c in ('NOK','DKK','SEK'))
            require(near(m,match),'match fixed-income rows do not reconcile')
            rr=split_record(dict(r),total,match,free,[item('fixed_income',fixed),item('equity',get('Listed equities')),item('private_equity',get('PE funds')),item('real_estate',get('Property')),item('other',get('Other'))],src(i,'Closing balance'),note='Matchporteføljen er rapportert som renteinstrumenter.')
            # Net financial result already incorporates insurance finance; retain
            # the amount separately from the percentage performance row.
            net=one_optional(lambda:row(t,'Net financial result investment portfolio',count={4}))
            if net is not None:rr['returns']=[result('Netto investeringsresultat',net[0],src(i,'Net financial result'),'amount_m','Etter forsikringsfinans',net[1])]
            matches.append(rr)
        except Unverified:continue
    rr=unique_record(matches,'Gjensidige closing balance')
    for i,t in enumerate(pages,1):
        if not ('Return per asset class' in t and comparison_header(t,y,q)):continue
        try:
            get=lambda l:row(t,l,count={4,5})
            returns=[result('Total portefølje',get('Investment portfolio')[0],src(i,'Return per asset class'),note='Før forsikringsfinans',prior=get('Investment portfolio')[1]),result('Friportefølje',get('Free portfolio')[0],src(i,'Return per asset class'),prior=get('Free portfolio')[1]),result('Matchportefølje',get('Match portfolio')[0],src(i,'Return per asset class'),note='Før forsikringsfinans',prior=get('Match portfolio')[1]),result('Total etter forsikringsfinans',get('Investment portfolio net of insurance finance')[0],src(i,'Return per asset class'),prior=get('Investment portfolio net of insurance finance')[1])]
            rr['returns']=returns+rr.get('returns',[])
            break
        except Unverified:continue
    return rr

def tryg_comparison_header(t,y,q):
    if comparison_header(t,y,q):return True
    # In the actual interim reports, quarter and year are printed on two
    # separate header lines. Require the exact opening columns in both lines.
    lines=normalize(t).splitlines()
    for a,b in zip(lines,lines[1:]):
        if re.match(rf'\s*Q{q}\s+Q{q}\s+(?:Q1-Q{q}|Full Year)',a,re.I) and re.match(rf'\s*DKKm\s+{y}\s+{y-1}\s+',b,re.I) and dated(b,y,q):
            return True
    return False

def tryg(pages,r,y,q,src):
    matches=[]
    for i,t in enumerate(pages,1):
        flat=compact(t)
        if not re.search(r'Return\s*-\s*Investments',flat,re.I) or not re.search(r'Return\s*-\s*free portfolio',flat,re.I) or not date_order(t,y,q) or not tryg_comparison_header(t,y,q):continue
        try:
            # Two distinct table layouts. Current market value is the
            # penultimate cell; use the final two explicitly dated columns.
            investment=re.split(r'Return\s*-\s*Investments',t,flags=re.I)[1]
            investment=re.split(r'Return\s*-\s*free portfolio',investment,flags=re.I)[0]
            free_section=re.split(r'Return\s*-\s*free portfolio',t,flags=re.I)[1]
            get=lambda label:row(investment,label,count={5,6,7})
            f=get('Free portfolio,? gross return')[-2];m=get('Match portfolio')[-2]
            net=get('Net investment result');total=net[-2]
            free_header=bool(comparison_header(free_section,y,q) or re.search(rf'Q{q}\s+Q{q}\s+Q{q}\s+Q{q}[^\n]*\n\s*DKKm\s+{y}\s+{y}\s*\(%\)\s+{y-1}\s+{y-1}\s*\(%\)',free_section,re.I))
            require(free_header and date_order(free_section,y,q),'free portfolio column headers not verified')
            free_get=lambda label:row(free_section,label,count={6,8,10})
            covered=free_get('Covered Bonds')[-2];government=free_get('Government Bonds')[-2];estate=free_get('Real Estate')[-2]
            fr=free_get('Total');require(near(fr[-2],f),'free reported total mismatch')
            # The text must actually describe the match portfolio as fixed
            # income; do not classify every hedging portfolio by analogy.
            require(re.search(r'match portfolio.{0,280}(?:fixed income securities|fixed-income securities)',flat,re.I),'match asset class not stated')
            rr=split_record(dict(r),total,m,f,[item('fixed_income',covered+government,'OMF og statsobligasjoner'),item('real_estate',estate)],src(i,'Return – Investments'),note='Matchporteføljen består av renteinstrumenter; friporteføljens obligasjoner er OMF og statsobligasjoner.')
            rr['returns']=[result('Friportefølje',fr[1],src(i,'Return – free portfolio'),note='Bruttoavkastning',prior=fr[3]),result('Netto investeringsresultat',net[0],src(i,'Return – Investments'),'amount_m','Inkl. match og øvrige finansposter',net[1])]
            matches.append(rr)
        except Unverified:continue
    return unique_record(matches,'Tryg investment tables')

def alm(pages,r,y,q,src):
    matches=[]
    for i,t in enumerate(pages,1):
        if not ('Investment return' in t and 'Market value' in t and comparison_header(t,y,q) and (dated(t,y,q) or re.search(rf'\b{ending(y,q)[0]}\s+{MONTHS[q-1]}\s+{y}',t,re.I))):continue
        try:
            get=lambda l:row(t,l,count={6})
            free=get(r'Total \(free portfolio\)')
            hedge=row(t,'Hedge portfolio',count={4})
            total=row(t,'Total',count={4})
            fixed=get(r'Bonds etc\.?')[0]+get('Other fixed income')[0]
            rr=split_record(dict(r),total[0],hedge[0],free[0],[item('fixed_income',fixed),item('equity',get('Equity investments|Equities')[0]),item('real_estate',get('Real estate')[0])],src(i,'Investment return'),match_asset='unallocated_hedge',note='Hedgeporteføljen er oppgitt samlet uten detaljert aktivaklassefordeling; den vises separat i totaldiagrammet.')
            rr['returns']=[result('Friportefølje',free[2],src(i,'Investment return'),note='Før kostnader',prior=free[5]),result('Netto investeringsresultat',total[1],src(i,'Investment return'),'amount_m','Etter rente på forsikringsavsetninger, kapital- og adm.kostnader',total[3])]
            matches.append(rr)
        except Unverified:continue
    return unique_record(matches,'Alm. Brand investment table')

def unique_record(records,desc):
    require(bool(records),'unrecognized '+desc)
    # Several identical disclosures can be present in an annual report.
    # Disagreeing tables are ambiguous; never pick one by position.
    def values(rec):
        return rec.get('allocation',{}).get('total'),tuple((x['asset'],x['value']) for x in rec.get('allocation',{}).get('items',[])),rec.get('reported_total',{}).get('value'),tuple((x['label'],x['value']) for x in rec.get('returns',[]))
    require(len({values(x) for x in records})==1,'conflicting '+desc)
    return records[0]

def protector(pages,r,y,q,src):
    matches=[]
    for i,t in enumerate(pages,1):
        if 'Total financial assets in investment portfolio' not in t or not date_order(t,y,q):continue
        try:
            # Restrict to the asset block; derivatives on liability page must
            # not be read as investments.
            section=re.split(r'Total financial assets in investment portfolio',t,flags=re.I)[0]
            get=lambda l:row(section,l,count={2,3})[0]
            total=row(t,'Total financial assets in investment portfolio',count={2,3})[0]
            items=[item('fixed_income',get('Loans at amorti[sz]ed cost')+get(r'Securities, bonds etc\.?'),'Obligasjoner, rentepapirer og utlån'),item('equity',get('Shares')),item('cash',get('Bank deposits')),item('other',get('Financial derivatives'),'Finansielle derivater (eiendeler)')]
            rr=dict(r,allocation=allocation(total,items,src(i,'Statement of financial position'),'Balanse: finansielle eiendeler i investeringsporteføljen'))
            matches.append(rr)
        except Unverified:continue
    rr=unique_record(matches,'Protector financial assets')
    for i,t in enumerate(pages,1):
        if not comparison_header(t,y,q):continue
        net=one_optional(lambda:row(t,'Net income from investments',count={3,4,5}))
        if net is not None:
            rr.setdefault('returns',[]).append(result('Netto investeringsinntekt',net[0],src(i,'Income statement'),'amount_m',prior=net[1]));break
    for i,t in enumerate(pages,1):
        m=re.search(rf'In Q{q}(?:\s+{y})?,\s*the investment activities yielded a (?:positive |negative )?return of NOK\s*[-\d,]+\s*m\s*\([^)]*\),?\s*or\s*(-?\d+(?:\.\d+)?)\s*%\s*\((-?\d+(?:\.\d+)?)\s*%\)',compact(t),re.I)
        if m:
            rr.setdefault('returns',[]).insert(0,result('Total portefølje',float(m[1]),src(i,'Investments'),note='Rapportert avkastning på forvaltede midler',prior=float(m[2])));break
    return rr

def sampo(pages,r,y,q,src):
    matches=[]
    d,m=ending(y,q)
    for i,t in enumerate(pages,1):
        flat=compact(t)
        dateexpr=rf'(?:at|by) the end of {MONTHS[q-1]} {y}'
        pat=rf'investment portfolio amounted to EUR\s*([\d.]+)\s*billion\s+{dateexpr}\.\s*Of this,\s*(\d+(?:\.\d+)?)\s*per cent was allocated to fixed income,\s*(\d+(?:\.\d+)?)\s*per cent to equities,?\s*(?:and\s*)?(\d+(?:\.\d+)?)\s*per cent to alternative investments'
        match=re.search(pat,flat,re.I)
        if not match:continue
        total,fi,eq,alt=map(float,match.groups())
        rr=dict(r,allocation=allocation(total*1000,[item('fixed_income',fi,'Renteinvesteringer inkl. pengemarked/kontanter'),item('equity',eq),item('other',alt,'Alternative investeringer')],src(i,'Net financial result and other items'),'Selskapets rapporterte aktivaklasseandeler','percent'))
        if comparison_header(t,y,q):
            val=one_optional(lambda:row(t,r'Investment return,?\s*%',count={3,6}))
            if val is not None:rr['returns']=[result('Total portefølje',val[0],src(i,'Investment return'),prior=val[1])]
        matches.append(rr)
    return unique_record(matches,'Sampo investment portfolio')

def klp(pages,r,y,q,src):
    matches=[]
    for i,t in enumerate(pages,1):
        if not re.search(r'NOTE\s*6\b',t,re.I) or not date_order(t,y,q) or not re.search(r'bokført verdi',t,re.I) or not re.search(r'millioner kroner',t,re.I):continue
        try:
            # Note 6: 3 fair value hierarchy levels, then current fair and
            # book value, prior quarter end fair/book, prior year-end fair/book.
            # The second table has 3 hierarchy levels then 3 dated book values.
            am=row(t,'Sum finansielle eiendeler som måles til amortisert kost',True,count={9})
            bonds=row(t,'Obligasjoner',True,count={9})
            require(near(am[4],bonds[4]),'amortized-cost bond reconciliation')
            fv=row(t,'Sum finansielle eiendeler som måles til virkelig verdi',True,count={6})[3]
            get=lambda l:row(t,l,True,count={6})[3]
            stock=get('Andeler i aksjefond');estate=get('ANS andeler investeringseiendom')
            fund=get('Andeler i rentefond');other=get('Andre finansielle eiendeler')
            require(near(stock+estate+fund+other,fv),'fair-value table mismatch')
            rr=dict(r,allocation=allocation(am[4]+fv,[item('fixed_income',bonds[4]+fund),item('equity',stock,'Aksjefond'),item('real_estate',estate),item('other',other)],src(i,'Note 6'),'Note 6: bokført verdi av investeringer'))
            matches.append(rr)
        except Unverified:continue
    rr=unique_record(matches,'KLP note 6') if matches else dict(r)
    ordinal=('første','andre','tredje','fjerde')[q-1]
    for i,t in enumerate(pages,1):
        m=re.search(rf'Finansavkastningen for (?:{ordinal}|{q}\.?) kvartal isolert var\s*(-?\d+(?:,\d+)?)\s*prosent',compact(t),re.I)
        if m:
            rr['returns']=[result('Total portefølje',float(m[1].replace(',','.')),src(i,'Finans'))];break
    require('allocation' in rr or 'returns' in rr,'KLP note or isolated financial return unavailable')
    return rr

def fremtind(pages,r,y,q,src):
    # Actual consolidated balance has parent columns to the LEFT of labels
    # and 3 consolidated columns to the RIGHT. Notes 6 and 7 reconcile the
    # whole financial assets row; no residual is treated as an asset class.
    balances=[];notes=[];derivatives=[]
    for i,t in enumerate(pages,1):
        flat=compact(t)
        if 'Balanse' in t and date_order(t,y,q) and 'Fremtind Holding konsern' in flat and re.search(r'NOK\s*1\s*000',flat,re.I):
            try:
                def group(label):
                    # Strip the parent prefix only when the exact row label
                    # is found with three following consolidated values.
                    matches=[]
                    for line in normalize(t).splitlines():
                        m=re.search(r'\b(?:'+label+r')\s+(.+)$',line,re.I)
                        if m and not re.search(r'[A-Za-zÆØÅæøå]',m[1]):
                            ns=numbers(m[1],True)
                            if len(ns)==3:matches.append(ns[0])
                    require(len(set(matches))==1,'ambiguous group balance row '+label)
                    return matches[0]
                balances.append((i,group('Kasse, bank'),group('Finansielle eiendeler til virkelig verdi'),group('Investeringer i felleskontrollert virksomhet og tilknyttede foretak'),group('Investeringseiendommer')))
            except Unverified:pass
        if re.search(r'Note\s*6\s+Finansielle eiendeler til virkelig verdi',flat,re.I) and q_header(t,y,q) and re.search(r'NOK\s*1\s*000',flat,re.I):
            try:
                get=lambda l:row(t,l,True,count={2})[0]
                eq=get('Sum aksjer og andeler til virkelig verdi')
                fi=get('Sum obligasjoner og sertifikater til virkelig verdi')
                estate=get('Eiendomsfond');pe=get('Private Equity fond')
                infra=get('Infrastruktur');other=get('Andre finansielle eiendeler')
                # The PDF layout sometimes separates two six-digit cells with
                # only a single space. Try the possible two-column splits,
                # and accept exactly one whose *reported* current subtotal
                # reconciles to the four explicit underlying values.
                subtotal=one_optional(lambda:get('Sum andre finansielle verdipapirer til virkelig verdi'))
                if subtotal is None:
                    expected=estate+pe+infra+other
                    options=[]
                    for line in normalize(t).splitlines():
                        match=re.match(r'^\s*Sum andre finansielle verdipapirer til virkelig verdi\s+([\d ]+)\s*$',line,re.I)
                        if not match:continue
                        parts=match[1].split()
                        for k in range(1,len(parts)):
                            a,b=parts[:k],parts[k:]
                            if not all(re.fullmatch(r'\d{3}',part) for part in a[1:]+b[1:]):continue
                            if len(a[0])>3 or len(b[0])>3:continue
                            val=int(''.join(a))
                            if near(val,expected,3):options.append(val)
                    require(len(set(options))==1,'ambiguous two-column subtotal')
                    subtotal=options[0]
                total=get('Sum finansielle eiendeler til virkelig verdi')
                require(near(estate+pe+infra+other,subtotal,3) and near(eq+fi+subtotal,total,3),'note 6 does not reconcile')
                notes.append((i,eq,fi,estate,pe,infra+other,total))
            except Unverified:pass
        if re.search(r'Note\s*7\s+Derivater',flat,re.I) and q_header(t,y,q):
            try:derivatives.append((i,row(t,'Sum finansielle derivater',True,count={3})[0]))
            except Unverified:pass
    rr=dict(r)
    if len(balances)==len(notes)==len(derivatives)==1:
        b,cash,fin,assoc,property_=balances[0];n,eq,fi,estate,pe,other,sec=notes[0];d,deriv=derivatives[0]
        if near(sec+deriv,fin,2):
            total=(cash+fin+assoc+property_)/1000
            rr['allocation']=allocation(total,[item('fixed_income',fi/1000),item('equity',eq/1000),item('real_estate',(property_+estate)/1000),item('private_equity',pe/1000),item('cash',cash/1000),item('other',(assoc+other+deriv)/1000)],src(b,f'Konsernbalanse og noter 6–7 (PDF s. {n}, {d})'),'Balanse og note 6–7: finansielle eiendeler, investeringseiendom, bank og tilknyttede foretak')
    ordinal=('første','andre','tredje','fjerde')[q-1]
    for i,t in enumerate(pages,1):
        # pdfplumber layout=False may interleave the three narrative
        # columns. Use the explicit phrase only; otherwise leave blank.
        flat=compact(t)
        pat=rf'avkastning på\s*(-?\d+(?:,\d+)?)\s*prosent for investeringsporteføljen i (?:{ordinal}|{q}\.?) kvartal isolert sett'
        m=re.search(pat,flat,re.I)
        if m:
            rr['returns']=[result('Total portefølje',float(m[1].replace(',','.')),src(i,'Styrets beretning'))]
            net=re.search(rf'Netto inntekt(?:er)? fra investeringer i (?:{ordinal}|{q}\.?) kvartal ble\s*([\d ]+)\s* millioner kroner\s*\(([\d ]+)\)',flat,re.I)
            if net:rr['returns'].append(result('Netto inntekter fra investeringer',float(net[1].replace(' ','')),src(i,'Styrets beretning'),'amount_m',prior=float(net[2].replace(' ',''))))
            break
    require('allocation' in rr or 'returns' in rr,'Fremtind consolidated class table or explicit rate unavailable')
    return rr

def frende(pages,r,y,q,src):
    found=[]
    for i,t in enumerate(pages,1):
        if not date_order(t,y,q) or not re.search(r'(?:Balanse|Eiendeler)',t,re.I):continue
        try:
            require(re.search(r'(?:beløp i|tall i|NOK|i)\s*(?:hele\s*)?(?:1000|1 000|tusen)',t,re.I) or re.search(r'Frende Skadeforsikring AS',compact('\n'.join(pages[:2])),re.I),'unidentified thousands balance')
            total=row(t,'Sum finansielle eiendeler|Finansielle eiendeler',True,count={2,3})[0]/1000
            rr=dict(r,reported_total=dict(value=total,label='Finansielle eiendeler',source=src(i,'Balanse')),note='Kvartalsrapportens aktivaklassefordeling vises bare når de rapporterte klassene er spesifisert; ellers vises siste daterte fordeling.')
            found.append(rr)
        except Unverified:continue
    rr=unique_record(found,'Frende financial assets')
    # Annual note 6 if present: book-value rows and total have to agree.
    for i,t in enumerate(pages,1):
        if q!=4 or not ('Finansielle eiendeler' in t and re.search(r'Note\s*6',t,re.I) and dated(t,y,q)):continue
        try:
            get=lambda l:row(t,l,True,count={1,2,4})[0]/1000
            total=get('Sum finansielle eiendeler')
            require(near(total,rr['reported_total']['value']),'annual note/balance mismatch')
            fixed=get(r'Obligasjoner/\s*rentefond')+get('Obligasjoner til amortisert kost|Obligasjoner som holdes til forfall')
            rr['allocation']=allocation(total,[item('fixed_income',fixed),item('equity',get('Aksjefond')),item('real_estate',get('Eiendomsfond')),item('cash',get('Plasseringsmidler bank'))],src(i,'Note 6'),'Finansielle eiendeler, note 6')
            rr.pop('reported_total',None);break
        except Unverified:continue
    for i,t in enumerate(pages,1):
        if not comparison_header(t,y,q):continue
        val=one_optional(lambda:row(t,'Netto inntekter fra investeringer',True,count={3,5}))
        if val is not None:
            rr['returns']=[result('Netto inntekter fra investeringer',val[0]/1000,src(i,'Resultatregnskap'),'amount_m','Kvartalets inntekt; ikke prosentavkastning',val[1]/1000)];break
    return rr

def storebrand(pages,r,y,q,src):
    found=[]
    for i,t in enumerate(pages,1):
        if not date_order(t,y,q) or not re.search(r'Balanse',t,re.I) or not re.search(r'NOK mill\.',t,re.I):continue
        try:
            get=lambda l:row(t,l,True,count={2})[0]
            securities=get('Finansielle eiendeler til virkelig verdi')
            cash=get('Bankinnskudd')
            associates=get('Investering i tilknyttet selskap')
            total=round(securities+cash+associates,6)
            rr=dict(r,reported_total=dict(value=total,label='Balansebasert investeringstotal',source=src(i,'Balanse')),note='Kvartalsrapporten gir ikke nødvendigvis underliggende aktivaklasser. Totalen er summen av finansielle eiendeler, bank og tilknyttet selskap.')
            # The annual note explicitly labels bond funds. Only if the note
            # reconciles to the very same year-end balance may we classify.
            if q==4:
                for j,nt in enumerate(pages,1):
                    if not re.search(r'Note\s*21.*Obligasjoner',compact(nt),re.I):continue
                    bond=one_optional(lambda:row(nt,'Obligasjonsfond',True,count={2})[0])
                    if bond is not None and near(bond,securities):
                        rr['allocation']=allocation(total,[item('fixed_income',bond,'Obligasjonsfond'),item('cash',cash),item('other',associates,'Investering i tilknyttet selskap')],src(j,'Note 21 og balanse'),'Balanse og note 21');rr.pop('reported_total',None);break
            found.append(rr)
        except Unverified:continue
    rr=unique_record(found,'Storebrand Forsikring balance')
    for i,t in enumerate(pages,1):
        flat=compact(t)
        m=re.search(rf'Netto inntekter fra investeringer (?:ble|utgjorde|var)\s*(-?\d+(?:,\d+)?)\s* (?:millioner|mill\.) kroner\s*\((-?\d+(?:,\d+)?)\s*millioner\)\s*i\s*{q}\.\s*kvartal',flat,re.I)
        if m:
            rr['returns']=[result('Netto inntekter fra investeringer',float(m[1].replace(',','.')),src(i,'Delårsrapport'),'amount_m','Storebrand Forsikring AS',float(m[2].replace(',','.')))];break
    return rr

PARSERS={'Gjensidige':gjensidige,'Tryg':tryg,'Alm. Brand':alm,'Protector':protector,'Fremtind':fremtind,'Frende':frende,'KLP Skadeforsikring':klp,'Sampo':sampo,'Storebrand':storebrand}

def extract_pages(company,y,q,url,sha,pages):
    require(approved(company,url),'unapproved issuer PDF URL')
    verify_identity(pages,company,y,q)
    return PARSERS[company](pages,base(company,y,q),y,q,lambda page,caption:source(company,y,q,url,sha,page,caption))

def extract(company,y,q,url,blob,expected_sha=None):
    require(approved(company,url),'unapproved PDF')
    require(blob.startswith(b'%PDF-') and len(blob)<=35_000_000,'invalid PDF bytes')
    sha=hashlib.sha256(blob).hexdigest()
    require(not expected_sha or sha==expected_sha,'PDF bytes differ from finance-verified source fingerprint')
    failures=[];parsed=[]
    with pdfplumber.open(io.BytesIO(blob)) as pdf:
        require(0<len(pdf.pages)<=450,'unexpected page count')
        for layout,cropped in ((False,False),(True,False),(False,True),(True,True)):
            pages=[]
            for page in pdf.pages:
                full=page.extract_text(layout=layout) or ''
                if cropped:
                    # Crop only the known issuer table on a matching page.
                    # Preserve full opening pages and the physical PDF indices.
                    def crop(x1,x2):
                        return page.crop((page.width*x1,0,page.width*x2,page.height)).extract_text(layout=layout) or ''
                    if company=='Gjensidige' and ('Closing balance' in full or 'Return per asset class' in full):
                        full=crop(0,.51)
                    elif company=='Tryg' and 'Return - Investments' in full:
                        # The tables span the page; the prose justifying the
                        # match assets is printed in four narrower columns.
                        full+='\n'+crop(.25,.5)
                    elif company=='Alm. Brand' and re.search(r'Investment return',full,re.I) and 'Market value' in full:
                        # The dated balance commentary is in the right column.
                        full+='\n'+crop(.66,1)
                    elif company=='Fremtind':
                        if re.search(r'Note\s*7\s+Derivater',compact(full),re.I):
                            full=crop(0,.485)
                        elif re.search(r'Note\s*6\s+Finansielle eiendeler',compact(full),re.I):
                            full=crop(0,.51)
                        elif 'investeringsporteføljen' in full.lower() and 'Styrets beretning' in full:
                            full+='\n'+crop(.333,.666)
                pages.append(full)
            try:
                rec=extract_pages(company,y,q,url,sha,pages)
                if rec.get('allocation') and rec.get('returns'):return rec
                parsed.append(rec)
            except Unverified as e:failures.append(str(e))
    if parsed:
        best=max(parsed,key=lambda x:(bool(x.get('allocation')),bool(x.get('reported_total')),bool(x.get('returns'))))
        for k in ('returns','allocation','split','reported_total'):
            if k not in best:
                other=next((x[k] for x in parsed if k in x),None)
                if other is not None:best[k]=other
        if best.get('allocation'):best.pop('reported_total',None)
        return best
    raise Unverified('; '.join(failures))

def read(root,name,default):
    p=root/'data'/name
    return json.loads(p.read_text()) if p.is_file() else default

def collect_sources(root,records,replay=False):
    """Use only current, issuer-verified period sources (no comparator rows).
    Existing official subsidiary discovery is used for Frende and Storebrand.
    """
    data=read(root,'financial_observations.json',{})
    ext=read(root,'extended_insurer_financials.json',{}).get('insurers',{})
    rows={}
    for r in data.get('observations',[]):
        c=r.get('company');y=r.get('year');q=r.get('quarter')
        if c not in SCOPE or c in ('Frende','Storebrand') or r.get('scope')!='group' or r.get('period_type')!='quarter' or r.get('metric')!='insurance_revenue' or r.get('source_type')!='official_quarterly_report':continue
        if not isinstance(y,int) or q not in (1,2,3,4):continue
        if r.get('source_document_period') not in (None,'',f'Q{q} {y}'):continue
        rows.setdefault((c,y,q),[]).append((r.get('source_url',''),r.get('source_sha256')))
    for c,r in ext.items():
        if c not in ('Alm. Brand','KLP Skadeforsikring'):continue
        for x in [r]+r.get('periods',[]):
            y,q=x.get('year'),x.get('quarter')
            if not isinstance(y,int) or q not in (1,2,3,4) or x.get('source_type')!='official_quarterly_report':continue
            rows.setdefault((c,y,q),[]).append((x.get('source_url',''),x.get('source_sha256')))
            p=x.get('presentation_evidence',{})
            if p.get('year')==y and p.get('quarter')==q and p.get('source_type')=='official_results_presentation':
                rows[(c,y,q)].append((p.get('source_url',''),p.get('source_sha256')))
    for x in read(root,'frende_skade_reports.json',{}).get('reports',[]):
        y,q=x.get('year'),x.get('quarter')
        if isinstance(y,int) and q in (1,2,3,4) and x.get('pdf_url'):
            rows.setdefault(('Frende',y,q),[]).append((x['pdf_url'],None))
    # The finance group's Storebrand report is not the AS investment scope.
    # Use the issuer's official Storebrand Forsikring archive, not group data.
    today=date.today()
    if not replay and (today.year,today.month)>=(2027,1):
        from storebrand_sources import discover
        for y in sorted({today.year,today.year-1}):
            if y<2026:continue
            try:
                for d in discover(year=y)['reports']:
                    if d.get('entity')=='Storebrand Forsikring AS':
                        rows.setdefault(('Storebrand',y,d['quarter']),[]).append((d['document_url'],None))
            except Exception as e:print('::warning::INVESTMENT_STOREBRAND_DISCOVERY',str(e)[:180],flush=True)
    # Replaying known official baseline sources is useful for the CI audit.
    # Never modify the manually verified baseline when verifying parsers.
    if replay:
        for r in records:
            if r['period']!=BASELINE:continue
            c=r['company'];y=2026;q=3
            for s in [r.get('allocation',{}).get('source'),r.get('reported_total',{}).get('source')]:
                if s:rows.setdefault((c,y,q),[]).append((urldefrag(s['url'])[0],None))
    return rows

def download(company,url):
    import urllib.request
    require(approved(company,url),'unapproved URL')
    cache=os.environ.get('BAROMETER_PDF_RUN_CACHE')
    candidate=Path(cache)/('pdf-'+hashlib.sha256(url.encode()).hexdigest()) if cache else None
    if candidate is not None and candidate.is_file():
        blob=candidate.read_bytes()
        if blob.startswith(b'%PDF-') and len(blob)<=35_000_000:return blob
    req=urllib.request.Request(url,headers={'User-Agent':'Forsikringsbarometeret/1.0'})
    with urllib.request.urlopen(req,timeout=30) as response:
        final=response.geturl()
        require(approved(company,final),'redirect outside issuer PDF host allowlist')
        return response.read(35_000_001)

def atomic_json(path,data):
    with tempfile.NamedTemporaryFile('w',encoding='utf-8',dir=path.parent,delete=False) as f:
        json.dump(data,f,ensure_ascii=False,indent=2,allow_nan=False);f.write('\n');tmp=Path(f.name)
    os.replace(tmp,path)

def check_baseline(expected,actual):
    """Compare the parsed PDF values to the independently vetted public snapshot."""
    if not expected:return False
    def equal(a,b):return isinstance(a,(int,float)) and isinstance(b,(int,float)) and abs(a-b)<.011
    def same_alloc(a,b):
        return (bool(a and b) and a['unit']==b['unit'] and equal(a['total'],b['total']) and
                {x['asset'] for x in a['items']}=={x['asset'] for x in b['items']} and
                all(equal(x['value'],next(z['value'] for z in b['items'] if z['asset']==x['asset'])) for x in a['items']))
    if expected.get('allocation') and not same_alloc(expected['allocation'],actual.get('allocation')):return False
    if expected.get('reported_total') and not equal(expected['reported_total']['value'],actual.get('reported_total',{}).get('value')):return False
    if expected.get('split'):
        sp=actual.get('split',{})
        if not all(equal(expected['split'][k],sp.get(k)) for k in ('match','free')):return False
        if not same_alloc(expected['split']['free_allocation'],sp.get('free_allocation')):return False
    # Check every machine-extracted current and prior value against the
    # manual baseline when available, and require an actual return metric.
    ret={(x['label'],x['unit']):x for x in expected.get('returns',[])}
    extracted=actual.get('returns',[])
    if not extracted:return False
    for x in extracted:
        old=ret.get((x['label'],x['unit']))
        if old is None or not equal(x['value'],old['value']):return False
        if 'prior_value' in x and 'prior_value' in old and not equal(x['prior_value'],old['prior_value']):return False
    return True

def fill_prior(rec,prior):
    if not prior or any(prior.get(k)!=rec.get(k) for k in ('company','scope','currency')):return
    y=int(rec['period'][:4]);q=rec['period'][-1]
    if prior.get('period')!=f'{y-1}-Q{q}':return
    candidates={(x['label'],x['unit']):x for x in prior.get('returns',[])}
    for x in rec.get('returns',[]):
        val=candidates.get((x['label'],x['unit']))
        if 'prior_value' not in x and val:
            x.update(prior_value=val['value'],prior_period=prior['period'],prior_source=val['source'])

def run(root=ROOT,replay=False,fetch=download,extractor=extract,source_rows=None):
    path=root/'data'/'investment_portfolios.json';state=json.loads(path.read_text())
    records=state['records'];index={(r['company'],r['period']):r for r in records}
    sources=source_rows if source_rows is not None else collect_sources(root,records,replay)
    updated=0;report=[]
    today=date.today();latest=(today.year*4+(today.month-1)//3-1)
    for (c,y,q),options in sorted(sources.items()):
        p=period(y,q)
        if (replay and p!=BASELINE) or (not replay and p<=BASELINE) or y*4+q-1>latest:continue
        old=index.get((c,p))
        # Retain a source-verified complete snapshot; retry missing portions
        # until a detailed report becomes available.
        if not replay and old and old.get('allocation') and old.get('returns'):continue
        accepted=None;errors=[]
        seen=set()
        for url,sha in options:
            url=urldefrag(url)[0]
            if url in seen or not approved(c,url):continue
            seen.add(url)
            try:
                rec=extractor(c,y,q,url,fetch(c,url),sha)
                require(rec['company']==c and rec['period']==p and rec['scope']==SCOPE[c][0],'extracted scope/period mismatch')
                if not accepted:accepted=rec
                else:
                    # Explicit, same-period supplement can fill missing
                    # fields but may never replace a previously validated field.
                    for k in ('allocation','split','reported_total','returns'):
                        if k not in accepted and k in rec:accepted[k]=rec[k]
                if accepted.get('allocation') and accepted.get('returns'):break
            except Exception as e:errors.append(str(e)[:140])
        if accepted:
            if not replay:
                # Fall back to the original same-quarter report only when the
                # current disclosure lacks the comparator. Never compute yield
                # from income/closing assets, and never use YTD comparators.
                fill_prior(accepted,index.get((c,period(y-1,q))))
                if any('prior_value' not in x for x in accepted.get('returns',[])):
                    for prior_url,prior_sha in dict.fromkeys(sources.get((c,y-1,q),[])):
                        prior_url=urldefrag(prior_url)[0]
                        if not approved(c,prior_url):continue
                        try:
                            prior_rec=extractor(c,y-1,q,prior_url,fetch(c,prior_url),prior_sha)
                            fill_prior(accepted,prior_rec)
                            if all('prior_value' in x for x in accepted.get('returns',[])):break
                        except Exception:continue
                merged={**(old or {}),**accepted}
                if old and old.get('returns'):
                    merged['returns']=list({x['label']:x for x in [*old['returns'],*accepted.get('returns',[])]}.values())
                if old and old.get('allocation') and not accepted.get('allocation'):
                    merged['allocation']=old['allocation']
                    if old.get('split'):merged['split']=old['split']
                if merged.get('allocation'):merged.pop('reported_total',None)
                if old!=merged:index[(c,p)]=merged;updated+=1
            report.append({'company':c,'period':p,'status':'verified' if accepted.get('allocation') else 'partial_verified','allocation':bool(accepted.get('allocation')),'returns':bool(accepted.get('returns'))})
            if replay:
                report[-1]['baseline_values_match']=check_baseline(old,accepted)
                if not report[-1]['baseline_values_match']:
                    print('::warning::INVESTMENT_BASELINE_REPLAY_MISMATCH',c,p,flush=True)
        else:
            report.append({'company':c,'period':p,'status':'unverified','reason':'; '.join(errors)[:240] or 'no approved PDF'})
            print('::warning::INVESTMENT_PORTFOLIO_NOT_VERIFIED',c,p,report[-1]['reason'],flush=True)
    if updated:atomic_json(path,{**state,'records':list(index.values())})
    print('INVESTMENT_PORTFOLIO_IMPORT',json.dumps({'mode':'replay' if replay else 'scheduled','updated':updated,'results':report},ensure_ascii=False),flush=True)
    return report

if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('--replay',action='store_true',help='audit baseline source parser without changing published figures');args=ap.parse_args();run(replay=args.replay)
