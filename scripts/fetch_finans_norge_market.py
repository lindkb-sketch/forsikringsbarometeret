"""Discover and download only official quarterly non-life premium workbooks.

No parsing of financial values here: the existing browser import validates
the exact downloaded bytes. Never write the production data file.
"""
import argparse
import hashlib
from html.parser import HTMLParser
import json
from pathlib import Path
import re
from urllib.parse import urljoin, urlsplit, unquote
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.error import HTTPError
import zipfile
from datetime import date

CATALOG = "https://www.finansnorge.no/tema/statistikk-og-analyse/statistikkgrunnlag/"
HOSTS = {"www.finansnorge.no", "finansnorge.no"}
MIN_PERIOD = 2023 * 4 + 3
BASELINE = 2026 * 4 + 2
MAX_BYTES = 25 * 1024 * 1024
PATTERN = re.compile(r"premiestatistikken[_ -]*(20\d{2})q([1-4])(?:\b|_)", re.I)


def period_key(period):
    match = re.fullmatch(r"Q([1-4]) (20\d{2})", period)
    if not match:
        raise ValueError("Invalid quarter: " + str(period))
    return int(match[2]) * 4 + int(match[1]) - 1


def period_label(key):
    return f"Q{key % 4 + 1} {key // 4}"


def official(url):
    u = urlsplit(url)
    if u.scheme != "https" or u.hostname not in HOSTS or u.username or u.password or u.port not in (None, 443):
        raise ValueError(f"Non-official source URL: {url}")
    return url


def workbook_period(url):
    path = unquote(urlsplit(official(url)).path).lower()
    if "/skadeforsikring" not in path or "/premiestatistikk/" not in path or not path.endswith(".xlsx"):
        raise ValueError(f"Not an official non-life premium XLSX: {url}")
    m = PATTERN.search(path.rsplit("/", 1)[-1])
    if not m:
        raise ValueError(f"No quarterly premium period in filename: {url}")
    return f"Q{m[2]} {m[1]}"


class Anchors(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.links = []
        self.href = None
        self.parts = []

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            self.href = dict(attrs).get("href")
            self.parts = []

    def handle_data(self, data):
        if self.href is not None:
            self.parts.append(data)

    def handle_endtag(self, tag):
        if tag == "a" and self.href is not None:
            self.links.append((self.href, "".join(self.parts).strip()))
            self.href = None


def discover(html, base_url=CATALOG):
    parser = Anchors()
    parser.feed(html)
    found = {}
    for href, text in parser.links:
        label = PATTERN.search(text)
        named = PATTERN.search(unquote(href))
        if not label and not named:
            continue
        # Exclude older archive entries before applying the modern XLSX
        # naming contract (some have suffixes, old extensions or typos).
        # A modern label still has to match its own file and official host.
        if all(int(m[1]) * 4 + int(m[2]) - 1 < MIN_PERIOD for m in (label, named) if m):
            continue
        url = urljoin(base_url, href)
        # Never follow annual statistics, claims files, other domains, or
        # ambiguous links merely because their visible text looks right.
        period = workbook_period(url)
        label = PATTERN.search(text)
        if label and period != f"Q{label[2]} {label[1]}":
            raise ValueError(f"Filename and link label disagree: {text} / {url}")
        if period_key(period) < MIN_PERIOD:
            continue
        if period in found and found[period] != url:
            raise ValueError(f"Multiple official links for {period}; review revisions before import")
        found[period] = url
    return found


def check_coverage(found, current_period, today=None):
    latest_required = max(BASELINE, period_key(current_period))
    latest = max(map(period_key, found), default=-1)
    if latest < latest_required:
        raise ValueError("Official catalogue is stale or incomplete: latest required " + period_label(latest_required))
    today = today or date.today()
    current_calendar = today.year * 4 + (today.month - 1) // 3
    if latest > current_calendar:
        raise ValueError("Official catalogue contains a future reporting period")
    missing = [period_label(k) for k in range(MIN_PERIOD, latest + 1) if period_label(k) not in found]
    if missing:
        raise ValueError("Missing source quarters: " + ", ".join(missing))


class OfficialRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        official(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch(url, conditional=None):
    headers = {"User-Agent": "Forsikringsbarometeret/1.0 (official public quarterly statistics)", "Accept": "*/*"}
    headers.update(conditional or {})
    req = Request(official(url), headers=headers)
    try:
        with build_opener(OfficialRedirect()).open(req, timeout=45) as response:
            final = official(response.geturl())
            raw = response.read(MAX_BYTES + 1)
            if len(raw) > MAX_BYTES:
                raise ValueError(f"Source exceeds size limit: {url}")
            return raw, final, dict(response.headers.items())
    except HTTPError as exc:
        if exc.code == 304 and conditional:
            return None, url, {}
        raise


def check_xlsx(path):
    if not zipfile.is_zipfile(path):
        raise ValueError("Download is not XLSX: " + str(path))
    with zipfile.ZipFile(path) as archive:
        names = set(archive.namelist())
        if not {"[Content_Types].xml", "xl/workbook.xml", "xl/_rels/workbook.xml.rels"} <= names:
            raise ValueError("Incomplete XLSX: " + str(path))
        if sum(info.file_size for info in archive.infolist()) > 100 * 1024 * 1024:
            raise ValueError("Uncompressed workbook too large: " + str(path))
        if archive.testzip() is not None:
            raise ValueError("Corrupt XLSX: " + str(path))


def run(output, baseline, full):
    output.mkdir(parents=True, exist_ok=True)
    rawdir = output / "originals"
    rawdir.mkdir(exist_ok=True)
    base_bytes = baseline.read_bytes()
    base = json.loads(base_bytes)
    existing = {s["period"]: s for s in base.get("analysis", {}).get("snapshots", [])}
    html, catalog_url, _ = fetch(CATALOG)
    found = discover(html.decode("utf-8-sig"), catalog_url)
    check_coverage(found, base["period"])
    entries = []
    for period, url in sorted(found.items(), key=lambda item: period_key(item[0])):
        old = existing.get(period, {})
        headers = {}
        if not full and old.get("source_url") == url and old.get("source_sha256"):
            if old.get("source_etag"):
                headers["If-None-Match"] = old["source_etag"]
            if old.get("source_last_modified"):
                headers["If-Modified-Since"] = old["source_last_modified"]
        raw, final, received = fetch(url, headers)
        if workbook_period(final) != period:
            raise ValueError(f"Download redirect changes reporting period: {period} -> {final}")
        entry = {"period": period, "url": url, "final_url": final}
        if raw is None:
            entry.update({"status": "not_modified", "sha256": old["source_sha256"]})
        else:
            name = unquote(urlsplit(final).path.rsplit("/", 1)[-1])
            if not re.fullmatch(r"[\w. ()-]+\.xlsx", name, re.I):
                raise ValueError("Unexpected workbook filename: " + name)
            path = rawdir / name
            path.write_bytes(raw)
            check_xlsx(path)
            lower = {k.lower(): v for k, v in received.items()}
            entry.update({"status": "downloaded", "filename": name, "sha256": hashlib.sha256(raw).hexdigest(),
                          "bytes": len(raw), "etag": lower.get("etag"), "last_modified": lower.get("last-modified")})
        entries.append(entry)
        print("FINANS_NORGE_SOURCE", json.dumps(entry, ensure_ascii=False), flush=True)
    manifest = {"catalog": catalog_url, "base_sha256": hashlib.sha256(base_bytes).hexdigest(),
                "full_download": full, "entries": entries}
    (output / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"FINANS_NORGE_DISCOVERY_PASS {len(entries)} quarterly premium links; {sum(e['status']=='downloaded' for e in entries)} original XLSX downloaded")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--baseline", type=Path, default=Path("data/market_shares.json"))
    parser.add_argument("--full", action="store_true", help="Download every original; do not use HTTP validators")
    args = parser.parse_args()
    run(args.output, args.baseline, args.full)
