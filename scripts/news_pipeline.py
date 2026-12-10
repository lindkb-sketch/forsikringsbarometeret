#!/usr/bin/env python3
"""Prepare an isolated news candidate, then publish only the news JSON under the Pages lock."""
from __future__ import annotations
import argparse
import datetime as dt
import hashlib
import json
import os
import shutil
import subprocess
import urllib.parse
from pathlib import Path
from ingest_media_news import PUBLISHERS, company_names, feed_urls, fetch, merge, relevant, run

ROOT=Path(__file__).resolve().parents[1]
REL='data/official_news.json'
UTC=dt.timezone.utc
HEARTBEAT=dt.timedelta(hours=1)
PROTECTED_CODE=('scripts/ingest_media_news.py','scripts/news_pipeline.py',
                '.github/workflows/news-refresh.yml')

def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))

def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()

def stamp(value):
    if not isinstance(value,str):
        raise ValueError('Missing news timestamp')
    result=dt.datetime.fromisoformat(value.replace('Z','+00:00'))
    if result.tzinfo is None:
        raise ValueError('News timestamp must have timezone')
    return result.astimezone(UTC)

def git(root,*args):
    return subprocess.check_output(['git',*args],cwd=root,text=True).strip()

def validate(data):
    checked=stamp(data['last_checked_at'])
    rows=data['items']
    if not isinstance(rows,list) or len(rows)>100:
        raise ValueError('Invalid news collection')
    status=data['source_status']
    failures=status['failed_queries']
    count=status['queries']
    if (type(count) is not int or count!=len(feed_urls()) or
        not isinstance(failures,list) or len(set(failures))!=len(failures) or
        any(type(x) is not int or not 1<=x<=count for x in failures) or
        status['successful']!=count-len(failures) or not status['successful']):
        raise ValueError('No successful or invalid RSS source status')
    if data.get('last_full_check_at'):
        if stamp(data['last_full_check_at'])>checked:
            raise ValueError('Invalid full-check timestamp')
    if not failures and data.get('last_full_check_at')!=data['last_checked_at']:
        raise ValueError('Missing complete source check')
    seen=set()
    dates=[]
    for row in rows:
        if not isinstance(row,dict) or not isinstance(row.get('id'),str) or not row['id'] or row['id'] in seen:
            raise ValueError('Missing or duplicate headline ID')
        seen.add(row['id'])
        headline=row.get('headline')
        if (not isinstance(headline,str) or not headline or len(headline)>300
                or row.get('approved') is not True or not relevant(headline)):
            raise ValueError('Unapproved or irrelevant headline')
        publisher=row.get('publisher')
        if publisher not in PUBLISHERS.values():
            raise ValueError('Unknown publisher')
        domain=row.get('publisher_domain')
        if domain is not None and PUBLISHERS.get(domain)!=publisher:
            raise ValueError('Publisher attribution mismatch')
        url=urllib.parse.urlsplit(row.get('source_url',''))
        host=(url.hostname or '').removeprefix('www.')
        if url.scheme!='https' or (host!='news.google.com' and PUBLISHERS.get(host)!=publisher):
            raise ValueError('Untrusted headline URL')
        if 'companies' in row and row['companies']!=company_names(headline):
            raise ValueError('Incorrect company attribution')
        if 'source_type' in row and row['source_type']!=('press_release_channel' if publisher=='NTB Kommunikasjon' else 'editorial_media'):
            raise ValueError('Incorrect press release classification')
        published=stamp(row['published_at'])
        if not checked-dt.timedelta(days=21)<=published<=checked:
            raise ValueError('Stale or future headline')
        dates.append(published)
    if dates!=sorted(dates,reverse=True):
        raise ValueError('News not sorted newest first')
    if data['latest_headline_at']!=(rows[0]['published_at'] if rows else None):
        raise ValueError('Latest headline timestamp mismatch')
    if merge({'items':[]},rows,checked)['items']!=rows:
        raise ValueError('News must be deduplicated')
    return data

def prepare(stage,root=ROOT,fetcher=fetch,now=None):
    root,stage=Path(root),Path(stage)
    stage.mkdir(parents=True,exist_ok=True)
    source=root/REL
    candidate=stage/'candidate.json'
    shutil.copyfile(source,candidate)
    result=validate(run(fetcher=fetcher,out=candidate,now=now))
    manifest={'base_sha':git(root,'rev-parse','HEAD'),'base_news_sha256':digest(source),
              'candidate_sha256':digest(candidate)}
    (stage/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n',encoding='utf-8')
    counts={}
    for row in result['items']:
        counts[row['publisher']]=counts.get(row['publisher'],0)+1
    print('NEWS_AUDIT_PASS',json.dumps({'checked':result['last_checked_at'],
          'source_status':result['source_status'],'publishers':counts,
          'latest_headline_at':result['latest_headline_at'],'items':len(result['items'])},ensure_ascii=False),flush=True)
    return result

def choose(current,candidate):
    """Keep a newer committed snapshot; otherwise merge, expire, and publish a heartbeat hourly."""
    checked=stamp(candidate['last_checked_at'])
    previous=stamp(current['last_checked_at']) if current.get('last_checked_at') else None
    if previous is not None and previous>=checked:
        return None
    result=merge(current,candidate['items'],checked)
    result['source_status']=candidate['source_status']
    full=[stamp(x) for x in (current.get('last_full_check_at'),candidate.get('last_full_check_at')) if x]
    if full:
        result['last_full_check_at']=max(full).isoformat()
    # A new article, expiration, attribution, or source-health transition is
    # published immediately. Unchanged polls are logged; heartbeat once/hour.
    if (result['items']==current.get('items') and
        result['source_status']==current.get('source_status') and
        previous is not None and checked-previous<HEARTBEAT):
        return None
    return validate(result)

def publish(stage,root=ROOT):
    root,stage=Path(root),Path(stage)
    manifest=read(stage/'manifest.json')
    candidate_path=stage/'candidate.json'
    if digest(candidate_path)!=manifest['candidate_sha256']:
        raise ValueError('News artifact integrity mismatch')
    base=manifest['base_sha']
    if len(base)!=40 or any(c not in '0123456789abcdef' for c in base):
        raise ValueError('Invalid news audit commit')
    if root.resolve()==ROOT.resolve() and os.environ.get('GITHUB_SHA') not in (None,base):
        raise ValueError('News candidate does not match workflow run')
    if hashlib.sha256(subprocess.check_output(['git','show',base+':'+REL],cwd=root)).hexdigest()!=manifest['base_news_sha256']:
        raise ValueError('News baseline integrity mismatch')
    current_sha=git(root,'rev-parse','HEAD')
    if subprocess.run(['git','merge-base','--is-ancestor',base,current_sha],cwd=root).returncode:
        raise ValueError('News audit commit is not an ancestor of main')
    if git(root,'diff','--name-only',base,current_sha,'--',*PROTECTED_CODE):
        raise ValueError('News ingestion code changed after validation; retry next check')
    candidate=validate(read(candidate_path))
    target=root/REL
    result=choose(read(target),candidate)
    if result is None:
        print('NEWS_PUBLISH_NOOP no change, heartbeat not due, or newer news already on main',flush=True)
        return False
    target.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print('NEWS_PUBLISH_READY',result['last_checked_at'],len(result['items']),flush=True)
    return True

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('command',choices=('prepare','publish'))
    parser.add_argument('stage',type=Path)
    args=parser.parse_args()
    if args.command=='prepare':prepare(args.stage)
    else:publish(args.stage)
