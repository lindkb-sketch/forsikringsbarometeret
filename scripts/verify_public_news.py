#!/usr/bin/env python3
"""Confirm news-only Pages deployment reflects the exact committed headline JSON."""
import json
import time
import urllib.request
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
LOCAL=ROOT/'data/official_news.json'
PUBLIC='https://lindkb-sketch.github.io/forsikringsbarometeret/data/official_news.json'

def verify(attempts=12):
    expected=json.loads(LOCAL.read_text(encoding='utf-8'))
    for attempt in range(attempts):
        try:
            req=urllib.request.Request(PUBLIC+'?verify='+str(time.time_ns()),
                headers={'Cache-Control':'no-cache','User-Agent':'Forsikringsbarometeret-News-Check/1.0'})
            with urllib.request.urlopen(req,timeout=25) as resp:
                if resp.status!=200:raise ValueError('Public news JSON is not HTTP 200')
                actual=json.load(resp)
            if actual!=expected:
                raise ValueError('Public headlines differ from committed source')
            print('PUBLIC_NEWS_FEED_VALID',expected.get('last_checked_at'),
                  len(expected.get('items',[])))
            return True
        except Exception as exc:
            if attempt==attempts-1:raise
            print('Awaiting Pages news feed',attempt+1,type(exc).__name__,str(exc)[:140],flush=True)
            time.sleep(8)
    raise AssertionError('Unreachable')
if __name__=='__main__':
    import sys
    verify(attempts=1 if '--once' in sys.argv else 12)
