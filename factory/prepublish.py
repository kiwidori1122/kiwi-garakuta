"""Refuse site deployment when a listed download or source is missing."""

from __future__ import annotations

import json
import time
import urllib.parse
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def available(url: str) -> bool:
    retryable_codes = (429, 500, 502, 503, 504)
    parsed = urllib.parse.urlsplit(url)
    for attempt in range(3):
        current_url = url
        if attempt > 0 and parsed.hostname == 'github.com':
            query = urllib.parse.parse_qsl(parsed.query, keep_blank_values=True)
            query.append(('link_check', str(time.time_ns())))
            current_url = urllib.parse.urlunsplit((parsed.scheme, parsed.netloc,
                parsed.path, urllib.parse.urlencode(query), parsed.fragment))
        request = urllib.request.Request(current_url, method="HEAD", headers={
            "User-Agent": "kiwi-garakuta-publish/0.1",
            "Accept": "application/octet-stream" if "/releases/download/" in parsed.path else "text/html",
        })
        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                return response.status == 200
        except urllib.error.HTTPError as error:
            if error.code not in retryable_codes:
                return False
        except (urllib.error.URLError, TimeoutError):
            pass
        if attempt < 2:
            time.sleep(1 + attempt)
    return False


def main() -> None:
    from concurrent.futures import ThreadPoolExecutor
    catalog = json.loads((ROOT / "catalog.json").read_text(encoding="utf-8"))
    tasks = [(item["slug"], field, item[field]) for item in catalog for field in ("download_url", "source_url", "upstream_url")]
    tasks.extend((item["slug"], "dependency_source_url", item["dependency_source_url"]) for item in catalog if item.get("dependency_source_url"))
    tasks.extend((item["slug"], "upstreams", u["url"]) for item in catalog for u in item.get("upstreams", []))
    tasks.extend((item["slug"], "model_sources", m["url"]) for item in catalog for m in item.get("model_sources", []))
    settings = json.loads((ROOT / "site-settings.json").read_text(encoding="utf-8"))
    for mod in ("kiwi_helper", "stock_compass", "stream_hub", "kiwi_vc"):
        mod_download = settings.get(mod, {}).get("download_url")
        if mod_download:
            slug = mod.replace("_", "-")
            tasks.append((slug, "download_url", mod_download))
            if mod == "stock_compass":
                tasks.append((slug, "sha256", mod_download + ".sha256"))
    with ThreadPoolExecutor(max_workers=4) as executor:
        results = list(executor.map(available, (url for _, _, url in tasks)))
    for (slug, field, url), ok in zip(tasks, results):
        if not ok:
            raise SystemExit(f"Cannot publish {slug}: {field} is unavailable: {url}")
        print(f"OK: {slug} {field}", flush=True)


if __name__ == "__main__":
    main()
