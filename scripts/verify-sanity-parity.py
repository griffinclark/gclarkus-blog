import hashlib
import base64
import http.cookiejar
import json
import os
import re
import unicodedata
import sys
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from email.message import Message
from pathlib import Path

from bs4 import BeautifulSoup

snapshot, candidate = sys.argv[1:3]
record_baseline = "--record-baseline" in sys.argv[3:]
use_baseline = "--use-baseline" in sys.argv[3:]
snapshot = Path(snapshot)
baseline_dir = snapshot / "public-baseline"
if record_baseline:
    baseline_dir.mkdir(mode=0o700, exist_ok=True)
baseline = "https://gclark.us"
inventory = json.loads((snapshot / "inventory.json").read_text())
documents = json.loads((snapshot / "documents.json").read_text())
failures = []


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def get(origin, path, opener=None):
    saved = baseline_dir / (hashlib.sha256(path.encode()).hexdigest() + ".json")
    if origin == baseline and use_baseline:
        response = json.loads(saved.read_text())
        headers = Message()
        for key, value in response["headers"].items():
            headers[key] = value
        return response["status"], headers, base64.b64decode(response["body"])
    handler = opener or urllib.request.build_opener(NoRedirect)
    try:
        with handler.open(origin + path, timeout=20) as response:
            result = response.status, response.headers, response.read()
    except urllib.error.HTTPError as error:
        result = error.code, error.headers, error.read()
    if origin == baseline and record_baseline:
        saved.write_text(json.dumps({"path": path, "status": result[0], "headers": dict(result[1]),
                                     "body": base64.b64encode(result[2]).decode()}))
    return result


def verify(condition, name):
    if not condition:
        failures.append(name)


def parsed(body):
    return BeautifulSoup(body, "html.parser")


def normalize(text):
    return " ".join(text.split())


def article_signature(html):
    tree = parsed(html)
    body = tree.select_one("main article .prose")
    return {
        "title": tree.select_one("main h1").get_text(strip=True),
        "canonical": tree.select_one('link[rel="canonical"]').get("href"),
        "description": tree.select_one('meta[name="description"]').get("content"),
        "body": [(el.name, normalize(el.get_text())) for el in body.select("h1,h2,h3,h4,h5,h6,p,li,pre,hr")],
        "links": [(el.get("href"), normalize(el.get_text())) for el in body.select("a[href]")],
        "images": [(el.get("src"), el.get("alt", "")) for el in tree.select("main article img[src]")],
    }


def compare_post(slug):
    path = "/posts/" + slug + "/"
    old = get(baseline, path)
    new = get(candidate, path)
    verify(old[0] == new[0] == 200, "published status " + slug)
    if old[0] == new[0] == 200:
        a, b = article_signature(old[2]), article_signature(new[2])
        for field in a:
            verify(a[field] == b[field], slug + " " + field)


published = {row["slug"] for row in inventory["inventory"] if row["status"] == "published"}
drafts = {row["slug"] for row in inventory["inventory"] if row["status"] == "draft"}
redirects = {row["slug"] for row in inventory["inventory"] if row["status"] == "redirect"}
with ThreadPoolExecutor(max_workers=5) as pool:
    list(pool.map(compare_post, sorted(published)))
for slug in sorted(drafts - published):
    path = "/posts/" + slug + "/"
    verify(get(baseline, path)[0] == get(candidate, path)[0] == 404, "private draft " + slug)
for slug in redirects:
    path = "/posts/" + slug + "/"
    old, new = get(baseline, path), get(candidate, path)
    verify(old[0] == new[0] == 301 and old[1].get("Location") == new[1].get("Location"), "redirect " + slug)
for path in ["/", "/posts/", "/about/", "/search/", "/subscribe/", "/privacy/", "/sitemap-index.xml"]:
    verify(get(baseline, path)[0] == get(candidate, path)[0] == 200, "reader route " + path)
for doc in documents:
    if doc["_type"] != "post" or doc["_id"].startswith("drafts."):
        continue
    for tag in doc.get("tags", []):
        clean_tag = unicodedata.normalize("NFKD", tag).encode("ascii", "ignore").decode().lower()
        tag_path = "/tags/" + re.sub(r"[^a-z0-9]+", "-", clean_tag).strip("-") + "/"
        old, new = get(baseline, tag_path), get(candidate, tag_path)
        verify(old[0] == new[0] == 200, "tag archive " + tag_path)
        if old[0] == new[0] == 200:
            for snapshot_html in (old[2], new[2]):
                tree = parsed(snapshot_html)
                verify(tree.select_one('main a[href="/posts/' + doc["slug"]["current"] + '/"]') is not None,
                       "tag archive post " + tag_path + " " + doc["slug"]["current"])
about_old = article_signature(get(baseline, "/about/")[2])
about_new = article_signature(get(candidate, "/about/")[2])
for field in about_old:
    verify(about_old[field] == about_new[field], "About page " + field)
rss_old, rss_new = get(baseline, "/rss.xml"), get(candidate, "/rss.xml")
verify(rss_old[0] == rss_new[0] == 200, "RSS status")
if rss_old[0] == rss_new[0] == 200:
    verify(ET.tostring(ET.fromstring(rss_old[2])) == ET.tostring(ET.fromstring(rss_new[2])), "RSS content")

static = ["/" + path.relative_to("apps/blog/public").as_posix()
          for path in Path("apps/blog/public/images/posts").glob("*/*") if path.is_file()]
image_paths = sorted(set(static + [url for _, url in inventory["imagePaths"]]))


def compare_image(path):
    old, new = get(baseline, path), get(candidate, path)
    verify(old[0] == new[0] == 200, "image HTTP status " + path)
    if old[0] == new[0] == 200:
        verify(hashlib.sha256(old[2]).digest() == hashlib.sha256(new[2]).digest(), "image bytes " + path)


with ThreadPoolExecutor(max_workers=5) as pool:
    list(pool.map(compare_image, image_paths))

preview_secret = os.environ.get("SANITY_PARITY_PREVIEW_SECRET")
if candidate == "http://127.0.0.1:4433" or preview_secret:
    jar = http.cookiejar.CookieJar()
    preview = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
    query = urllib.parse.urlencode({
        "sanity-preview-secret": preview_secret or "local-preview-test",
        "sanity-preview-pathname": "/preview/about/",
    })
    verify(get(candidate, "/api/preview/enable?" + query, preview)[0] == 200, "signed preview handshake")
    for doc in documents:
        if not doc["_id"].startswith("drafts."):
            continue
        path = "/preview/posts/" + doc["slug"]["current"] + "/"
        verify(get(candidate, path)[0] == 401, "unsigned preview " + path)
        status, headers, body = get(candidate, path, preview)
        tree = parsed(body)
        heading = tree.select_one("main h1")
        verify(status == 200 and heading and heading.get_text(strip=True).startswith(doc["title"]), "signed preview " + path)
        verify(headers.get("Cache-Control") == "private, no-store" and "noindex" in headers.get("X-Robots-Tag", ""), "preview cache policy " + path)
        verify(b'data-analytics-consent' not in body, "preview analytics banner " + path)
        prose = tree.select_one("main article .prose")
        if prose:
            text = normalize(prose.get_text(" "))
            for block in doc.get("body", []):
                if block["_type"] == "block":
                    parts = [child.get("text", "") for child in block.get("children", [])]
                    for part in parts:
                        verify(normalize(part) in text, "signed preview body " + path)
                if block["_type"] == "externalImage":
                    verify(any(image.get("src") == block["url"] for image in prose.select("img[src]")),
                           "signed preview image " + path)

print(json.dumps({
    "publishedPosts": len(published), "draftVersions": len(drafts),
    "redirects": len(redirects), "legacyImageUrls": len(image_paths),
    "failures": failures,
}, indent=2))
raise SystemExit(bool(failures))
