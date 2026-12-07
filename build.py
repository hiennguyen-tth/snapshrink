#!/usr/bin/env python3
"""Static site builder for SnapShrink (adapted from the DevToolKit builder).

Each page lives in src/pages/<slug>.html and starts with a JSON header inside an
HTML comment:

<!--{"title": "...", "description": "...", "h1": "...", "lead": "...",
     "category": "compress|convert|edit|info", "badge": "JPG", "order": 10,
     "preset": {"out": "jpeg", "q": 75}, "faq": [["Q", "A"]], "related": ["slug"]}-->
...page body (HTML)...

A page with a "preset" gets the shared tool UI injected under its hero.
src/assets/* is copied to public/assets/. Run:  python3 build.py
"""
import datetime
import html
import json
import pathlib
import re
import shutil

ROOT = pathlib.Path(__file__).parent
SRC = ROOT / "src" / "pages"
ASSETS = ROOT / "src" / "assets"
OUT = ROOT / "public"
CONFIG = json.loads((ROOT / "site.json").read_text(encoding="utf-8"))
BASE = CONFIG["base_url"].rstrip("/")
PUB = CONFIG["adsense_client"]
SITE = CONFIG["site_name"]
EMAIL = CONFIG["contact_email"]
TODAY = datetime.date.today().isoformat()
HEADER_RE = re.compile(r"^\s*<!--(\{.*?\})-->", re.S)
E = html.escape

GROUPS = [("compress", "Compress"), ("convert", "Convert"), ("edit", "Edit")]

LOGO = ('<svg class="logo-mark" viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1">'
        '<stop offset="0" stop-color="#7c3aed"/><stop offset=".55" stop-color="#ec4899"/><stop offset="1" stop-color="#f97316"/></linearGradient></defs>'
        '<rect x="2" y="2" width="28" height="28" rx="9" fill="url(#lg)"/>'
        '<path d="M10 22l5-6 3.5 4 2.5-3 3 5" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>'
        '<circle cx="12" cy="11.5" r="2.2" fill="#fff"/></svg>')


def load_pages():
    pages = []
    for f in sorted(SRC.glob("*.html")):
        raw = f.read_text(encoding="utf-8")
        m = HEADER_RE.match(raw)
        if not m:
            raise SystemExit(f"Missing JSON header in {f.name}")
        meta = json.loads(m.group(1))
        meta["slug"] = f.stem
        meta["body"] = raw[m.end():].strip().replace("{{EMAIL}}", EMAIL).replace("{{SITE}}", SITE)
        meta.setdefault("category", "info")
        meta.setdefault("order", 100)
        pages.append(meta)
    pages.sort(key=lambda p: (p["order"], p["slug"]))
    return pages


def url_for(slug):
    return f"{BASE}/" if slug == "index" else f"{BASE}/{slug}/"


def href(slug):
    return "/" if slug == "index" else f"/{slug}/"


def tools(pages):
    return [p for p in pages if p["category"] != "info" and p["slug"] != "index"]


def menu_html(pages, current):
    cols = ""
    for cat, label in GROUPS:
        links = "".join(
            f'<a href="{href(p["slug"])}"{" aria-current=\"page\"" if p["slug"] == current else ""}>{E(p.get("short", p["h1"]))}</a>'
            for p in tools(pages) if p["category"] == cat)
        cols += f'<div><p class="menu-h">{label}</p>{links}</div>'
    return cols


def tool_html(preset):
    out = preset.get("out", "same")
    accept = preset.get("accept", "image/*,.heic,.heif")
    hint = preset.get("hint", "JPG, PNG, WebP, HEIC, GIF, BMP")
    fmt_opts = "".join(
        f'<option value="{v}"{" selected" if v == out else ""}>{l}</option>'
        for v, l in [("same", "Same as input"), ("jpeg", "JPG"), ("png", "PNG"), ("webp", "WebP"), ("avif", "AVIF")])
    colors = preset.get("colors", 256)
    col_opts = "".join(
        f'<option value="{v}"{" selected" if v == colors else ""}>{l}</option>'
        for v, l in [(0, "Lossless (no colour reduction)"), (256, "256 colours (recommended)"), (128, "128 colours"), (64, "64 colours"), (32, "32 colours")])
    open_more = " open" if preset.get("resize") or preset.get("exif") else ""
    data = E(json.dumps(preset, separators=(",", ":")), quote=True)
    return f"""<section class="tool" id="tool" data-preset="{data}" aria-label="Image tool">
<div class="drop" id="drop" tabindex="0" role="button" aria-describedby="drop-s">
  <input type="file" id="file" multiple accept="{E(accept)}" hidden>
  <span class="drop-ring" aria-hidden="true"></span>
  <svg class="drop-ic" viewBox="0 0 48 48" aria-hidden="true"><rect x="6" y="10" width="36" height="30" rx="8" fill="none" stroke="currentColor" stroke-width="2.5"/><path d="M24 32V18m-6 6 6-6 6 6" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
  <p class="drop-t"><b>Drop images here</b> or <span class="drop-link">browse files</span></p>
  <p class="drop-s" id="drop-s">{E(hint)} · paste with Ctrl+V · files stay on your device</p>
</div>
<div class="opts">
  <label class="opt"><span>Output format</span><select id="fmt">{fmt_opts}</select></label>
  <label class="opt" id="q-wrap"><span>Quality <output id="qv">{preset.get("q", 75)}</output></span><input type="range" id="q" min="5" max="100" value="{preset.get("q", 75)}"></label>
  <label class="opt" id="col-wrap" hidden><span>PNG colours</span><select id="colors">{col_opts}</select></label>
  <details class="more"{open_more}><summary>Resize &amp; metadata</summary>
    <div class="more-in">
      <fieldset class="seg"><legend class="sr">Resize</legend>
        <label><input type="radio" name="rs" value="none"{"" if preset.get("resize") else " checked"}><span>Original size</span></label>
        <label><input type="radio" name="rs" value="px"{" checked" if preset.get("resize") else ""}><span>Pixels</span></label>
        <label><input type="radio" name="rs" value="pct"><span>Percent</span></label>
      </fieldset>
      <div class="rs-px" id="rs-px"><label>Max width <input type="number" id="mw" min="1" max="20000" inputmode="numeric" placeholder="auto" value="{preset.get("mw", "")}"></label><label>Max height <input type="number" id="mh" min="1" max="20000" inputmode="numeric" placeholder="auto"></label><label class="chk"><input type="checkbox" id="up"> Allow enlarging</label></div>
      <div class="rs-pct" id="rs-pct" hidden><label>Scale <input type="number" id="pct" min="1" max="400" value="50" inputmode="numeric"> %</label></div>
      <p class="note">Aspect ratio is always kept: the image fits inside the box you set.</p>
      <label class="chk"><input type="checkbox" id="keep"> Keep EXIF metadata <small>(JPG → JPG only; orientation is reset because pixels are already rotated)</small></label>
    </div>
  </details>
</div>
<div class="sum" id="sum" hidden>
  <svg class="tick" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="17"/><path d="M12 20.5l5.5 5.5L28.5 15"/></svg>
  <p class="sum-t"><span id="sum-label">Saved</span> <b><span id="sum-pct">0</span>%</b> <span class="sum-d" id="sum-d"></span></p>
  <div class="sum-b"><button class="btn" id="zip" type="button" hidden>Download all (ZIP)</button><button class="btn ghost" id="clear" type="button">Clear</button></div>
</div>
<p class="sr" id="live" aria-live="polite"></p>
<ul class="files" id="files"></ul>
<div class="cmp" id="cmp" hidden>
  <div class="cmp-head"><b>Before / after</b><span id="cmp-name"></span></div>
  <div class="cmp-box" id="cmp-box">
    <img id="cmp-a" alt="Original image">
    <div class="cmp-clip" id="cmp-clip"><img id="cmp-b" alt="Processed image"></div>
    <div class="cmp-bar" id="cmp-bar" aria-hidden="true"><span></span></div>
    <span class="cmp-tag l">Original</span><span class="cmp-tag r">Result</span>
    <input type="range" id="cmp-r" min="0" max="100" value="50" aria-label="Before/after position">
  </div>
</div>
</section>"""


def grid_html(pages):
    out = ""
    for cat, label in GROUPS:
        cards = "".join(
            f'<a class="tcard" href="{href(q["slug"])}"><span class="badge">{E(q.get("badge", ""))}</span><b>{E(q["h1"])}</b><small>{E(q.get("blurb", ""))}</small></a>'
            for q in tools(pages) if q["category"] == cat)
        out += f'<h3 class="grid-h">{label}</h3><div class="grid">{cards}</div>'
    return out


def page_html(p, pages):
    title, desc, slug = p["title"], p["description"], p["slug"]
    canonical = url_for(slug)
    is_tool = "preset" in p
    by_slug = {q["slug"]: q for q in pages}
    rel = [by_slug[s] for s in p.get("related", []) if s in by_slug]
    related_html = ""
    if rel:
        cards = "".join(
            f'<a class="tcard" href="{href(q["slug"])}"><span class="badge">{E(q.get("badge", ""))}</span><b>{E(q["h1"])}</b><small>{E(q.get("blurb", ""))}</small></a>'
            for q in rel)
        related_html = f'<section class="related reveal"><h2>Related tools</h2><div class="grid">{cards}</div></section>'
    ld = {"@context": "https://schema.org", "@type": "WebApplication" if is_tool else "WebPage",
          "name": p["h1"], "url": canonical, "description": desc, "inLanguage": "en"}
    if is_tool:
        ld.update({"applicationCategory": "MultimediaApplication", "operatingSystem": "Any",
                   "browserRequirements": "Requires JavaScript and a modern browser",
                   "offers": {"@type": "Offer", "price": "0", "priceCurrency": "USD"}})
    faq_ld = faq_block = ""
    if p.get("faq"):
        faq = {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [
            {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in p["faq"]]}
        faq_ld = f'<script type="application/ld+json">{json.dumps(faq, ensure_ascii=False)}</script>'
        items = "".join(f"<details><summary>{E(q)}</summary><p>{E(a)}</p></details>" for q, a in p["faq"])
        faq_block = f'<section class="faq reveal"><h2>Frequently asked questions</h2>{items}</section>'
    crumb = "" if slug == "index" else f'<nav class="crumb" aria-label="Breadcrumb"><a href="/">Home</a><span aria-hidden="true">/</span>{E(p.get("short", p["h1"]))}</nav>'
    hero_cls = "hero home" if slug == "index" else ("hero" if is_tool else "hero slim")
    lead = f'<p class="lead">{p["lead"]}</p>' if p.get("lead") else ""
    tool = tool_html(p["preset"]) if is_tool else ""
    robots = "noindex" if p.get("noindex") else "index,follow,max-image-preview:large"
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{E(title)}</title>
<meta name="description" content="{E(desc)}">
<link rel="canonical" href="{canonical}">
<meta name="google-adsense-account" content="{PUB}">
<meta name="robots" content="{robots}">
<meta property="og:title" content="{E(title)}">
<meta property="og:description" content="{E(desc)}">
<meta property="og:url" content="{canonical}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="{SITE}">
<meta property="og:locale" content="en_US">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="{E(title)}">
<meta name="twitter:description" content="{E(desc)}">
<meta name="theme-color" content="#faf7ff" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0c0a14" media="(prefers-color-scheme: dark)">
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/assets/style.css">
<script src="/assets/app.js" defer></script>
<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>
{faq_ld}
<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client={PUB}" crossorigin="anonymous"></script>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top">
  <div class="wrap bar">
    <a class="logo" href="/">{LOGO}<span>{SITE}</span></a>
    <nav class="nav" aria-label="Main">
      <a href="/compress-jpeg/">Compress</a><a href="/heic-to-jpg/">HEIC to JPG</a><a href="/resize-image/">Resize</a>
      <details class="menu"><summary>All tools</summary><div class="menu-p">{menu_html(pages, slug)}</div></details>
    </nav>
  </div>
</header>
<main id="main">
<section class="{hero_cls}">
  <div class="blobs" aria-hidden="true"><i class="b1"></i><i class="b2"></i><i class="b3"></i></div>
  <div class="wrap">
    {crumb}
    <h1>{E(p["h1"])}</h1>
    {lead}
    {'<ul class="pills"><li>No uploads</li><li>No sign-up</li><li>Batch &amp; ZIP</li><li>Free</li></ul>' if is_tool else ''}
    {tool}
  </div>
</section>
<div class="wrap content">
{p["body"].replace("{{TOOLGRID}}", grid_html(pages))}
{faq_block}
{related_html}
</div>
</main>
<footer class="foot">
  <div class="wrap">
    <div class="foot-g">
      <div><a class="logo" href="/">{LOGO}<span>{SITE}</span></a><p class="muted">{E(CONFIG["tagline"])}</p></div>
      {menu_html(pages, "")}
      <div><p class="menu-h">{SITE}</p><a href="/about/">About</a><a href="/contact/">Contact</a><a href="/privacy-policy/">Privacy Policy</a><a href="/terms/">Terms of Use</a></div>
    </div>
    <p class="muted small">© {TODAY[:4]} {SITE}. Images are processed locally in your browser and are never uploaded.</p>
  </div>
</footer>
</body>
</html>
"""


def main():
    pages = load_pages()
    if OUT.exists():
        shutil.rmtree(OUT)
    shutil.copytree(ASSETS, OUT / "assets")
    static = ROOT / "src" / "static"
    if static.exists():
        shutil.copytree(static, OUT, dirs_exist_ok=True)
    for p in pages:
        target = OUT / "index.html" if p["slug"] == "index" else OUT / p["slug"] / "index.html"
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(page_html(p, pages), encoding="utf-8")
    urls = [url_for(p["slug"]) for p in pages]
    sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    sitemap += "".join(f"  <url><loc>{u}</loc><lastmod>{TODAY}</lastmod></url>\n" for u in urls)
    sitemap += "</urlset>\n"
    (OUT / "sitemap.xml").write_text(sitemap, encoding="utf-8")
    (OUT / "robots.txt").write_text(f"User-agent: *\nAllow: /\nSitemap: {BASE}/sitemap.xml\n", encoding="utf-8")
    (OUT / "ads.txt").write_text(f"google.com, {PUB.replace('ca-', '')}, DIRECT, f08c47fec0942fa0\n", encoding="utf-8")
    (OUT / "404.html").write_text(page_html({"slug": "404", "title": f"Page not found — {SITE}", "description": "This page does not exist.",
                                             "h1": "Page not found", "lead": 'Try the <a href="/">image compressor</a> or pick a tool from the menu.',
                                             "body": "", "noindex": True}, pages), encoding="utf-8")
    print(f"Built {len(pages)} pages -> {OUT}")


if __name__ == "__main__":
    main()
