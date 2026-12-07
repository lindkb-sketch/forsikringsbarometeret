"""Read-only source inventory of the older non-life premium workbooks.

Q1 2018 is the requested lower boundary. Never admit these files to production
until the existing importer has reconciled their structure and company scopes.
"""
import hashlib
import json
from pathlib import Path
import re
import sys
from urllib.parse import urljoin, urlsplit, unquote

import fetch_finans_norge_market as f

FIRST = 2018 * 4
AUDIT_END = 2023 * 4 + 3
LABEL = re.compile(r"^premiestatistikken[_ -]*(20\d{2})q([1-4])\b", re.I)


def run(output):
    output.mkdir(parents=True, exist_ok=True)
    rawdir = output / "originals"
    rawdir.mkdir(exist_ok=True)
    html, catalog, _ = f.fetch(f.CATALOG)
    parser = f.Anchors()
    parser.feed(html.decode("utf-8-sig"))
    found = {}
    for href, label in parser.links:
        m = LABEL.search(label.strip())
        if not m:
            continue
        k = int(m[1]) * 4 + int(m[2]) - 1
        if not FIRST <= k < AUDIT_END:
            continue
        url = urljoin(catalog, href)
        found.setdefault(k, set()).add(url)
    entries = []
    for k in range(FIRST, AUDIT_END):
        period = f.period_label(k)
        urls = sorted(found.get(k, ()))
        entry = {"period": period, "catalog_urls": urls}
        try:
            if len(urls) != 1:
                raise ValueError("Missing or ambiguous official catalogue link")
            url = f.official(urls[0])
            src = unquote(urlsplit(url).path).lower()
            if "/skadeforsikring" not in src or "/premiestatistikk/" not in src or not src.endswith(".xlsx"):
                raise ValueError("Not an official non-life premium XLSX")
            raw, final, _ = f.fetch(url)
            final_path = unquote(urlsplit(final).path).lower()
            if "/skadeforsikring" not in final_path or "/premiestatistikk/" not in final_path or not final_path.endswith(".xlsx"):
                raise ValueError("Unexpected download redirect")
            filename = f"{period.replace(' ', '_')}.xlsx"
            path = rawdir / filename
            path.write_bytes(raw)
            f.check_xlsx(path)
            entry.update(status="downloaded", url=url, final_url=final, filename=filename,
                         original_filename=unquote(urlsplit(final).path.rsplit("/", 1)[-1]),
                         sha256=hashlib.sha256(raw).hexdigest(), bytes=len(raw))
        except Exception as exc:
            entry.update(status="error", error=str(exc))
        entries.append(entry)
        print("HISTORICAL_SOURCE", json.dumps(entry, ensure_ascii=False), flush=True)
    manifest = {"catalog": catalog, "first": "Q1 2018", "last": f.period_label(AUDIT_END - 1), "entries": entries}
    (output / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("HISTORICAL_DOWNLOAD_SUMMARY", len(entries), sum(e["status"] == "downloaded" for e in entries))


if __name__ == "__main__":
    run(Path(sys.argv[1]))
