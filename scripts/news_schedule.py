#!/usr/bin/env python3
"""Best-effort 15-minute news watchdog independent of the shared Pages lock."""
import argparse
import datetime as dt
import json
import os
import re
import time
import urllib.request

UTC=dt.timezone.utc
WORKFLOW='news-refresh.yml'
NAME='Oppdater forsikringsnyheter (egen pipeline)'
EVENT='news_next_check'
ACTIVE={'queued','pending','waiting','in_progress','requested'}
INTERVAL=dt.timedelta(minutes=15)

def api_root(repo):
    if not re.fullmatch(r'[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+',repo):
        raise ValueError('Invalid repository')
    return 'https://api.github.com/repos/'+repo

def request(url,token,data=None):
    headers={'Accept':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',
             'User-Agent':'Forsikringsbarometeret-news-watchdog','Authorization':'Bearer '+token}
    if data is not None:
        headers['Content-Type']='application/json'
    req=urllib.request.Request(url,headers=headers,
        data=json.dumps(data).encode('utf-8') if data is not None else None,
        method='POST' if data is not None else 'GET')
    with urllib.request.urlopen(req,timeout=25) as response:
        if data is not None:
            if response.status!=204:
                raise ValueError('Unexpected GitHub dispatch response')
            return None
        return json.load(response)

def stamp(value):
    instant=dt.datetime.fromisoformat(value.replace('Z','+00:00'))
    if instant.tzinfo is None:
        raise ValueError('Timestamp must be timezone-aware')
    return instant.astimezone(UTC)

def arm(repo,run_id,token,fetch=request):
    if not re.fullmatch(r'[1-9][0-9]*',str(run_id)):
        raise ValueError('Invalid news run ID')
    fetch(api_root(repo)+'/dispatches',token,
          {'event_type':EVENT,'client_payload':{'source_run_id':str(run_id)}})
    print('NEWS_INTERVAL_ARMED',run_id,flush=True)

def guard(repo,token,now,fetch=request):
    if now.tzinfo is None:
        raise ValueError('Clock must be timezone-aware')
    url=api_root(repo)+'/actions/workflows/'+WORKFLOW
    runs=fetch(url+'/runs?branch=main&per_page=30',token).get('workflow_runs')
    if not isinstance(runs,list):
        raise ValueError('Invalid news workflow run history')
    for row in runs:
        if row.get('head_branch')!='main':
            continue
        if row.get('status') in ACTIVE:
            return 'active'
        age=now-stamp(row['created_at'])
        if -dt.timedelta(minutes=2)<=age<dt.timedelta(minutes=14):
            return 'recent'
    fetch(url+'/dispatches',token,{'ref':'main'})
    return 'dispatched'

def continue_interval(repo,run_id,token,fetch=request,clock=None,sleeper=time.sleep):
    if not re.fullmatch(r'[1-9][0-9]*',str(run_id)):
        raise ValueError('Invalid source news run ID')
    clock=clock or (lambda:dt.datetime.now(UTC))
    source=fetch(api_root(repo)+'/actions/runs/'+str(run_id),token)
    if (source.get('id')!=int(run_id) or source.get('name')!=NAME or
        source.get('head_branch')!='main' or source.get('repository',{}).get('full_name')!=repo):
        raise ValueError('Unexpected source news workflow')
    due=stamp(source['created_at'])+INTERVAL
    remaining=max(0,(due-clock()).total_seconds())
    if remaining>16*60:
        raise ValueError('Unexpected future news run timestamp')
    if remaining:
        sleeper(remaining)
    result=guard(repo,token,clock(),fetch)
    print('NEWS_INTERVAL',result,flush=True)
    return result

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('command',choices=('arm','continue'))
    args=parser.parse_args()
    repo=os.environ['GITHUB_REPOSITORY']
    token=os.environ['GITHUB_TOKEN']
    if args.command=='arm':
        arm(repo,os.environ['GITHUB_RUN_ID'],token)
    else:
        continue_interval(repo,os.environ['SOURCE_NEWS_RUN_ID'],token)
