#!/usr/bin/env python3
"""Recover missed Finans Norge polls, never publish or alter data here.

All automatic attempts use the existing validated market publication pipeline.
The timer is outside the Pages lock. Main market runs have a separate serial
lock and repeat the history guard before downloading, closing dispatch races.
A finance_next_check event also re-arms this timer if the market chain stalls.
"""
import argparse
import datetime as dt
import os
import re
import time
import urllib.error
from check_stock_schedule import github_request

UTC = dt.timezone.utc
INTERVAL = dt.timedelta(minutes=30)
WORKFLOW = 'finans-norge-market.yml'
PUBLISH_TITLE = 'Finans Norge | publisering'
MARKET_EVENT = 'market_next_check'
FINANCE_EVENT = 'finance_next_check'
ACTIVE = {'queued', 'pending', 'waiting', 'in_progress', 'requested'}
TRANSIENT = {500, 502, 503, 504}
AUDIT_STEP = 'Test official discovery and strict shared import'


def enabled(value):
    return value in ('', 'true')


def api_root(repo):
    if not re.fullmatch(r'[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+', repo):
        raise ValueError('Invalid repository')
    return 'https://api.github.com/repos/' + repo


def valid_id(run_id):
    if not re.fullmatch(r'[1-9][0-9]*', str(run_id)):
        raise ValueError('Invalid workflow run ID')
    return str(run_id)


def instant(value):
    stamp = dt.datetime.fromisoformat(value.replace('Z', '+00:00'))
    if stamp.tzinfo is None:
        raise ValueError('Workflow timestamp must be timezone-aware')
    return stamp.astimezone(UTC)


def started(row, now):
    if now.tzinfo is None:
        raise ValueError('Clock must be timezone-aware')
    value = instant(row.get('run_started_at') or row['created_at'])
    if value > now + dt.timedelta(minutes=2):
        raise ValueError('Workflow timestamp unexpectedly in the future')
    return value


def production_run(row):
    # Legacy cron/bootstrap runs predate run-name. Manual read-only audits
    # and PRs must neither arm the timer nor satisfy its freshness guard.
    return (row.get('head_branch') == 'main' and
            (row.get('event') in ('schedule', 'push') or
             (row.get('event') == 'workflow_dispatch' and
              row.get('display_title') == PUBLISH_TITLE)))


def history(repo, token, fetch=github_request):
    url = api_root(repo) + '/actions/workflows/' + WORKFLOW
    data = fetch(url + '/runs?branch=main&per_page=30', token)
    rows = data.get('workflow_runs') if isinstance(data, dict) else None
    if not isinstance(rows, list) or any(not isinstance(r, dict) or
          r.get('head_branch') != 'main' or not isinstance(r.get('status'), str)
          or not isinstance(r.get('id'), int) for r in rows):
        raise ValueError('Invalid main market workflow history')
    return [r for r in rows if production_run(r)]


def actual_attempt(repo, row, token, fetch=github_request):
    # Successful no-op duplicate admissions must NOT postpone the next slot.
    # Failed attempts count (retry at the next 30-minute slot), unless they
    # were cancelled/skipped before admission.
    if row['status'] != 'completed':
        return False
    if row.get('conclusion') in ('skipped', 'cancelled', 'neutral'):
        return False
    if row.get('conclusion') != 'success':
        return True
    data = fetch(api_root(repo) + '/actions/runs/' + valid_id(row['id']) + '/jobs?per_page=30', token)
    jobs = data.get('jobs') if isinstance(data, dict) else None
    if not isinstance(jobs, list):
        raise ValueError('Missing market job evidence')
    audits = [j for j in jobs if j.get('name') == 'audit']
    if len(audits) != 1:
        raise ValueError('Missing unique market audit job')
    audit = audits[0]
    if audit.get('conclusion') == 'skipped':
        return False
    steps = [s for s in audit.get('steps', []) if s.get('name') == AUDIT_STEP]
    if len(steps) != 1 or steps[0].get('conclusion') not in ('success', 'skipped'):
        raise ValueError('Missing market admission evidence')
    return steps[0]['conclusion'] == 'success'


def last_attempt(repo, rows, token, now, fetch=github_request, exclude=None):
    for row in sorted(rows, key=lambda r: started(r, now), reverse=True):
        if str(row['id']) != str(exclude) and actual_attempt(repo, row, token, fetch):
            return row
    return None


def admit(repo, run_id, token, now, fetch=github_request):
    """Called under the dedicated workflow lock for cron/recovery only."""
    run_id = valid_id(run_id)
    rows = history(repo, token, fetch)
    previous = last_attempt(repo, rows, token, now, fetch, exclude=run_id)
    if previous is not None and now - started(previous, now) < INTERVAL:
        print('MARKET_ADMISSION duplicate_recent', previous['id'], flush=True)
        return False
    print('MARKET_ADMISSION accepted', run_id, flush=True)
    return True


def arm(repo, run_id, token, fetch=github_request):
    fetch(api_root(repo) + '/dispatches', token,
          {'event_type': MARKET_EVENT, 'client_payload': {'source_run_id': valid_id(run_id)}})
    print('MARKET_NEXT_CHECK_ARMED', run_id, flush=True)


def validate_source(repo, run_id, origin, token, fetch=github_request):
    run_id = valid_id(run_id)
    paths = {MARKET_EVENT: '.github/workflows/' + WORKFLOW,
             FINANCE_EVENT: '.github/workflows/update.yml'}
    if origin not in paths:
        raise ValueError('Unexpected timer origin')
    row = fetch(api_root(repo) + '/actions/runs/' + run_id, token)
    if (row.get('id') != int(run_id) or row.get('head_branch') != 'main'
            or row.get('repository', {}).get('full_name') != repo
            or row.get('path', '').split('@')[0] != paths[origin]
            or (origin == MARKET_EVENT and not production_run(row))):
        raise ValueError('Unexpected timer source run')
    return row


def dispatch(repo, token, fetch=github_request):
    # Recovery checks the catalogue and conditional HTTP validators, not
    # all 35 originals on every half-hour. New/revised files still get the
    # exact same browser Excel validation and pre-publication E2E checks.
    fetch(api_root(repo) + '/actions/workflows/' + WORKFLOW + '/dispatches', token,
          {'ref': 'main', 'inputs': {'publish': 'true', 'recovery': 'true'}})


def wait_next(repo, run_id, origin, token, *, fetch=github_request,
              clock=lambda: dt.datetime.now(UTC), sleeper=time.sleep):
    source = validate_source(repo, run_id, origin, token, fetch)
    initial = clock()
    started(source, initial)
    deadline = initial + dt.timedelta(minutes=34)
    retries = 3
    # A newer finance kick cancels the old waiter, but always recomputes
    # the deadline from the last real market attempt, never from the kick.
    for _ in range(8):
        now = clock()
        rows = history(repo, token, fetch)
        active = [row for row in rows if row['status'] in ACTIVE]
        if active:
            if any(now-started(row, now) > dt.timedelta(minutes=60) for row in active):
                raise RuntimeError('Market import active over 60 minutes; inspect the workflow')
            other = [row for row in active if str(row['id']) != str(run_id)]
            if other or origin != MARKET_EVENT:
                print('MARKET_NEXT_CHECK active; no duplicate', flush=True)
                return 'active'
            due = max(started(row, now) for row in active) + INTERVAL
            # The arm job may still be finishing. Only bounded rechecks.
            delay = max(5, (due-now).total_seconds())
        else:
            previous = last_attempt(repo, rows, token, now, fetch)
            due = started(previous, now) + INTERVAL if previous else now
            delay = (due-now).total_seconds()
            if delay <= 0:
                try:
                    dispatch(repo, token, fetch)
                except urllib.error.HTTPError as exc:
                    if exc.code not in TRANSIENT or retries <= 1:
                        raise
                    retries -= 1
                    # The POST may have succeeded. Re-read history before retry.
                    print('MARKET_NEXT_CHECK transient dispatch error; rechecking history', flush=True)
                    sleeper(15)
                    continue
                print('MARKET_NEXT_CHECK dispatched', flush=True)
                return 'dispatched'
        if now + dt.timedelta(seconds=delay) > deadline:
            print('MARKET_NEXT_CHECK bounded wait exhausted; finance kick can recover', flush=True)
            return 'bounded'
        print('MARKET_NEXT_CHECK_WAIT_SECONDS', round(delay, 1), flush=True)
        sleeper(delay)
    raise RuntimeError('Market timer exceeded bounded rechecks')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('mode', choices=('admit', 'arm', 'wait'))
    args = parser.parse_args()
    repo = os.environ['GITHUB_REPOSITORY']
    if not enabled(os.environ.get('MARKET_AUTO_PUBLISH', '')):
        print('MARKET_AUTO_PUBLISH disabled', flush=True)
        if args.mode == 'admit':
            with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as out:
                out.write('admitted=false\n')
        return
    token = os.environ['GITHUB_TOKEN']
    if args.mode == 'admit':
        accepted = admit(repo, os.environ['GITHUB_RUN_ID'], token, dt.datetime.now(UTC))
        with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as out:
            out.write('admitted=' + str(accepted).lower() + '\n')
    elif args.mode == 'arm':
        arm(repo, os.environ['GITHUB_RUN_ID'], token)
    else:
        wait_next(repo, os.environ['SOURCE_MARKET_RUN_ID'],
                  os.environ['MARKET_TIMER_ORIGIN'], token)


if __name__ == '__main__':
    main()
