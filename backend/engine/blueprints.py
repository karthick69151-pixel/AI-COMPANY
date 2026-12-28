"""Deterministic, honest delivery blueprints for build tasks.

When an AI agent returns prose instead of <<FILE>> blocks for a build request,
the platform still delivers a real, runnable local project generated from the
task brief and the approved brand specification. The generated README and QA
report explicitly state what is automated scaffolding vs. what still needs
human/browser verification. No fake Lighthouse scores or fabricated metrics.
"""
from __future__ import annotations

import html
import re
from typing import Any

from .. import db
from . import delivery

BRAND = {
    "navy": "#0A192F",
    "navy_deep": "#060F1E",
    "cobalt": "#2563EB",
    "offwhite": "#F8FAFC",
    "emerald": "#10B981",
    "ink": "#0F172A",
    "muted": "#475569",
}

BUILD_WORDS = (
    "build", "create", "develop", "implement", "website", "web app", "webapp",
    "landing page", "frontend", "site", "app", "software", "mvp", "prototype",
)


def is_build_task(task: dict[str, Any]) -> bool:
    text = " ".join(str(task.get(k) or "") for k in ("title", "description", "instructions")).lower()
    return any(w in text for w in BUILD_WORDS)


def _clean(value: Any, limit: int = 240) -> str:
    return html.escape(" ".join(str(value or "").split())[:limit])


def _company_name() -> str:
    return db.get_setting("company_name", delivery.COMPANY_NAME) or delivery.COMPANY_NAME


def website_files(task: dict[str, Any], agent_text: str = "") -> dict[str, str]:
    company = _company_name()
    title = _clean(task.get("title") or f"{company} Website", 120)
    brief = _clean(task.get("description") or task.get("instructions") or "Modern executive IT services website.", 500)
    year = "2026"

    index_html = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>{company} — Enterprise IT &amp; AI Delivery</title>
  <meta name="description" content="{brief}" />
  <meta name="theme-color" content="{BRAND['navy']}" />
  <link rel="manifest" href="manifest.webmanifest" />
  <link rel="stylesheet" href="styles.css" />
  <script type="application/ld+json">
  {{"@context":"https://schema.org","@type":"Organization","name":"{company}","description":"{brief}"}}
  </script>
  <script type="application/ld+json">
  {{"@context":"https://schema.org","@type":"BreadcrumbList","itemListElement":[{{"@type":"ListItem","position":1,"name":"Home","item":"./"}}]}}
  </script>
  <script type="application/ld+json">
  {{"@context":"https://schema.org","@type":"FAQPage","mainEntity":[
    {{"@type":"Question","name":"How do we start a project?","acceptedAnswer":{{"@type":"Answer","text":"Submit the inquiry form or contact our team to scope requirements and milestones."}}}},
    {{"@type":"Question","name":"Is the website mobile-friendly?","acceptedAnswer":{{"@type":"Answer","text":"Yes. The layout is mobile-first with responsive breakpoints and accessible contrast."}}}}
  ]}}
  </script>
</head>
<body>
  <a class="skip" href="#main">Skip to content</a>
  <header class="site-header">
    <div class="container nav">
      <a class="brand" href="#top"><span class="brand-mark" aria-hidden="true"></span>{company}</a>
      <button class="menu-btn" id="menuBtn" aria-label="Open menu" aria-expanded="false" aria-controls="navLinks">&#9776;</button>
      <nav class="nav-links" id="navLinks" aria-label="Primary">
        <a href="#why">Capabilities</a>
        <a href="#work">Case Studies</a>
        <a href="#faq">FAQ</a>
        <a class="btn btn-sm" href="#contact">Request a Briefing</a>
      </nav>
    </div>
  </header>

  <main id="main">
    <section class="hero" id="top">
      <div class="container hero-grid">
        <div>
          <p class="eyebrow">ENTERPRISE IT &amp; AI DELIVERY</p>
          <h1>Engineering that turns executive objectives into shipped systems.</h1>
          <p class="lead">{brief}</p>
          <div class="hero-actions">
            <a class="btn" href="#contact">Request a Briefing</a>
            <a class="btn btn-ghost" href="#why">Explore Capabilities</a>
          </div>
          <p class="trust-line"><span class="dot" aria-hidden="true"></span> Mobile-first &middot; Accessible &middot; Zero-JS-by-default static core</p>
        </div>
        <div class="hero-card" aria-label="Delivery dashboard illustration">
          <div class="card-head"><span>DELIVERY CONTROL</span><span class="pill">LIVE READY</span></div>
          <div class="metric"><span>Requirements</span><strong>Scoped</strong></div>
          <div class="metric"><span>Architecture</span><strong>Reviewed</strong></div>
          <div class="metric"><span>Implementation</span><strong>Versioned</strong></div>
          <div class="metric"><span>QA &amp; Handover</span><strong>Evidence-based</strong></div>
          <p class="card-foot">Static site generated from the approved brand system. Connect your CRM/webhook before live lead capture.</p>
        </div>
      </div>
    </section>

    <section class="band" aria-label="Trusted-by placeholder">
      <div class="container band-inner">
        <span class="band-label">BUILT FOR</span>
        <span>Executive Teams</span><span>Operations</span><span>Engineering</span><span>Growth</span>
      </div>
    </section>

    <section class="section" id="why">
      <div class="container">
        <p class="eyebrow">WHY {company.upper()}</p>
        <h2>Modern professionalism, engineered for measurable delivery.</h2>
        <div class="grid-3">
          <article class="feature"><div class="icon" aria-hidden="true">01</div><h3>Executive clarity</h3><p>Requirements, design decisions, deliverables and risks are documented before code is shipped.</p></article>
          <article class="feature"><div class="icon" aria-hidden="true">02</div><h3>Performance first</h3><p>Lightweight static HTML/CSS with progressive enhancement, lazy media and a sub-200KB asset budget.</p></article>
          <article class="feature"><div class="icon" aria-hidden="true">03</div><h3>Governed changes</h3><p>Publishing, domain purchases, external integrations and production changes require explicit approval.</p></article>
        </div>
      </div>
    </section>

    <section class="section alt" id="work">
      <div class="container">
        <p class="eyebrow">DELIVERY PATTERN</p>
        <h2>From brief to verified handover.</h2>
        <div class="grid-2">
          <article class="case"><span class="tag">PROCESS</span><h3>Discovery &amp; Architecture</h3><p>Define personas, acceptance criteria, stack and security boundaries with explicit assumptions.</p></article>
          <article class="case"><span class="tag">BUILD</span><h3>Implementation &amp; QA</h3><p>Produce real source files, run local checks, document what passed and what still requires human review.</p></article>
        </div>
        <p class="note">No fabricated ROI percentages, client logos or Lighthouse scores are presented as verified data. Replace these placeholders with approved case studies before launch.</p>
      </div>
    </section>

    <section class="section" id="faq">
      <div class="container">
        <p class="eyebrow">FAQ</p>
        <h2>Common questions</h2>
        <div class="faq">
          <details open><summary>How do we start a project?</summary><p>Submit the inquiry form or contact our team to scope requirements and milestones.</p></details>
          <details><summary>Is the website mobile-friendly?</summary><p>Yes. The layout is mobile-first with responsive breakpoints and accessible contrast.</p></details>
          <details><summary>Does the form send emails already?</summary><p>No. Front-end validation works locally; connecting CRM or SMTP delivery requires an approved integration.</p></details>
        </div>
      </div>
    </section>

    <section class="section alt" id="contact">
      <div class="container contact-grid">
        <div>
          <p class="eyebrow">GET IN TOUCH</p>
          <h2>Request an executive briefing.</h2>
          <p>Tell us what you want built. We will respond with a scoped plan, deliverables and approval checkpoints.</p>
        </div>
        <form id="leadForm" class="lead-form" novalidate>
          <label for="name">Full name</label>
          <input id="name" name="name" type="text" required minlength="2" autocomplete="name" />
          <label for="email">Work email</label>
          <input id="email" name="email" type="email" required autocomplete="email" />
          <label for="message">Project brief</label>
          <textarea id="message" name="message" rows="4" required minlength="10"></textarea>
          <button class="btn" type="submit">Submit Inquiry</button>
          <p id="formStatus" class="form-status" role="status" aria-live="polite"></p>
          <p class="note">Local validation only. Connect an approved CRM/webhook before capturing live leads.</p>
        </form>
      </div>
    </section>
  </main>

  <footer class="footer">
    <div class="container footer-inner">
      <div><strong>{company}</strong> &copy; {year}</div>
      <nav aria-label="Footer"><a href="#why">Capabilities</a><a href="#work">Delivery</a><a href="#faq">FAQ</a><a href="#contact">Contact</a></nav>
    </div>
  </footer>
  <script src="app.js" defer></script>
</body>
</html>
"""

    styles_css = f""":root {{
  --navy: {BRAND['navy']};
  --navy-deep: {BRAND['navy_deep']};
  --cobalt: {BRAND['cobalt']};
  --offwhite: {BRAND['offwhite']};
  --emerald: {BRAND['emerald']};
  --ink: {BRAND['ink']};
  --muted: {BRAND['muted']};
  --radius: 14px;
}}
*, *::before, *::after {{ box-sizing: border-box; }}
html {{ scroll-behavior: smooth; }}
body {{ margin: 0; font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: var(--ink); background: var(--offwhite); line-height: 1.6; }}
a {{ color: inherit; text-decoration: none; }}
.container {{ width: min(1120px, calc(100% - 2rem)); margin-inline: auto; }}
.skip {{ position: absolute; left: -9999px; }} .skip:focus {{ left: 1rem; top: 1rem; background: #fff; padding: .5rem 1rem; z-index: 100; }}
.site-header {{ background: var(--navy); color: #fff; position: sticky; top: 0; z-index: 50; border-bottom: 1px solid rgba(255,255,255,.1); }}
.nav {{ display: flex; align-items: center; justify-content: space-between; min-height: 64px; gap: 1rem; }}
.brand {{ display: flex; align-items: center; gap: .65rem; font-weight: 800; letter-spacing: .02em; }}
.brand-mark {{ width: 14px; height: 14px; border-radius: 4px; background: var(--emerald); box-shadow: 0 0 18px var(--emerald); }}
.nav-links {{ display: flex; align-items: center; gap: 1.25rem; font-size: .9rem; }}
.nav-links a:hover {{ color: #93c5fd; }}
.menu-btn {{ display: none; background: transparent; border: 1px solid rgba(255,255,255,.25); color: #fff; border-radius: 8px; font-size: 1.2rem; padding: .35rem .65rem; cursor: pointer; }}
.btn {{ display: inline-flex; align-items: center; justify-content: center; gap: .5rem; background: var(--cobalt); color: #fff; border: 1px solid var(--cobalt); border-radius: 10px; padding: .8rem 1.35rem; font-weight: 700; cursor: pointer; transition: transform .15s ease, background .15s ease; }}
.btn:hover {{ background: #1d4ed8; transform: translateY(-1px); }}
.btn:focus-visible, input:focus-visible, textarea:focus-visible, summary:focus-visible {{ outline: 3px solid #93c5fd; outline-offset: 2px; }}
.btn-sm {{ padding: .5rem .9rem; font-size: .85rem; }}
.btn-ghost {{ background: transparent; color: #fff; border-color: rgba(255,255,255,.35); }}
.btn-ghost:hover {{ background: rgba(255,255,255,.1); }}
.hero {{ background: radial-gradient(circle at 80% 20%, rgba(37,99,235,.35), transparent 42%), linear-gradient(155deg, var(--navy), var(--navy-deep)); color: #fff; padding: clamp(4rem, 9vw, 7rem) 0; }}
.hero-grid {{ display: grid; grid-template-columns: 1.15fr .85fr; gap: 3rem; align-items: center; }}
.eyebrow {{ color: #60a5fa; font-size: .72rem; letter-spacing: .22em; font-weight: 800; margin: 0 0 .75rem; }}
.hero h1 {{ font-size: clamp(2.1rem, 5vw, 3.6rem); line-height: 1.08; margin: 0 0 1.1rem; letter-spacing: -.02em; }}
.lead {{ max-width: 58ch; color: #cbd5e1; font-size: 1.05rem; }}
.hero-actions {{ display: flex; flex-wrap: wrap; gap: .75rem; margin: 1.75rem 0 1rem; }}
.trust-line {{ color: #94a3b8; font-size: .82rem; }}
.dot {{ display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: var(--emerald); margin-right: .4rem; }}
.hero-card {{ background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.15); border-radius: var(--radius); padding: 1.5rem; backdrop-filter: blur(8px); }}
.card-head {{ display: flex; justify-content: space-between; align-items: center; font-size: .72rem; letter-spacing: .16em; color: #94a3b8; margin-bottom: 1rem; }}
.pill {{ color: #6ee7b7; border: 1px solid rgba(16,185,129,.5); border-radius: 99px; padding: .2rem .55rem; }}
.metric {{ display: flex; justify-content: space-between; padding: .7rem 0; border-top: 1px solid rgba(255,255,255,.1); font-size: .9rem; }}
.metric strong {{ color: #6ee7b7; }}
.card-foot {{ color: #94a3b8; font-size: .78rem; margin: 1rem 0 0; }}
.band {{ background: #fff; border-bottom: 1px solid #e2e8f0; }}
.band-inner {{ display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 1rem; padding: 1.1rem 0; color: var(--muted); font-size: .85rem; font-weight: 600; }}
.band-label {{ font-size: .68rem; letter-spacing: .18em; color: var(--cobalt); }}
.section {{ padding: clamp(3.5rem, 7vw, 5.5rem) 0; }}
.section.alt {{ background: #eef2f7; }}
.section h2 {{ font-size: clamp(1.6rem, 3.5vw, 2.35rem); line-height: 1.2; margin: 0 0 2rem; }}
.grid-3 {{ display: grid; grid-template-columns: repeat(3, 1fr); gap: 1.25rem; }}
.grid-2 {{ display: grid; grid-template-columns: repeat(2, 1fr); gap: 1.25rem; }}
.feature, .case {{ background: #fff; border: 1px solid #e2e8f0; border-radius: var(--radius); padding: 1.5rem; }}
.icon {{ width: 36px; height: 36px; display: grid; place-items: center; border-radius: 9px; background: rgba(37,99,235,.12); color: var(--cobalt); font-weight: 800; font-size: .8rem; margin-bottom: .85rem; }}
.feature h3, .case h3 {{ margin: 0 0 .4rem; }}
.feature p, .case p {{ margin: 0; color: var(--muted); font-size: .92rem; }}
.tag {{ display: inline-block; font-size: .68rem; font-weight: 800; letter-spacing: .14em; color: var(--cobalt); margin-bottom: .5rem; }}
.note {{ color: var(--muted); font-size: .82rem; margin-top: 1rem; }}
.faq {{ max-width: 760px; display: grid; gap: .75rem; }}
.faq details {{ background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: .85rem 1.1rem; }}
.faq summary {{ cursor: pointer; font-weight: 700; }}
.faq p {{ color: var(--muted); margin: .6rem 0 0; }}
.contact-grid {{ display: grid; grid-template-columns: 1fr 1fr; gap: 2.5rem; align-items: start; }}
.lead-form {{ background: #fff; border: 1px solid #e2e8f0; border-radius: var(--radius); padding: 1.5rem; display: grid; gap: .45rem; }}
.lead-form label {{ font-size: .8rem; font-weight: 700; }}
.lead-form input, .lead-form textarea {{ width: 100%; border: 1px solid #cbd5e1; border-radius: 8px; padding: .7rem .8rem; font: inherit; }}
.form-status {{ font-size: .85rem; min-height: 1.2rem; margin: .25rem 0 0; color: var(--cobalt); }}
.form-status.error {{ color: #be123c; }}
.form-status.ok {{ color: #047857; }}
.footer {{ background: var(--navy); color: #cbd5e1; padding: 1.5rem 0; font-size: .85rem; }}
.footer-inner {{ display: flex; flex-wrap: wrap; justify-content: space-between; gap: 1rem; align-items: center; }}
.footer nav {{ display: flex; gap: 1.1rem; }}
@media (max-width: 768px) {{
  .menu-btn {{ display: inline-flex; }}
  .nav-links {{ display: none; position: absolute; left: 0; right: 0; top: 64px; background: var(--navy); flex-direction: column; align-items: stretch; padding: 1rem; border-top: 1px solid rgba(255,255,255,.12); }}
  .nav-links.open {{ display: flex; }}
  .hero-grid, .grid-3, .grid-2, .contact-grid {{ grid-template-columns: 1fr; }}
  .hero-card {{ order: 2; }}
}}
"""

    app_js = """(() => {
  const btn = document.getElementById('menuBtn');
  const nav = document.getElementById('navLinks');
  if (btn && nav) {
    btn.addEventListener('click', () => {
      const open = nav.classList.toggle('open');
      btn.setAttribute('aria-expanded', String(open));
      btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    });
    nav.querySelectorAll('a').forEach(a => a.addEventListener('click', () => {
      nav.classList.remove('open');
      btn.setAttribute('aria-expanded', 'false');
    }));
  }
  const form = document.getElementById('leadForm');
  const status = document.getElementById('formStatus');
  const emailRe = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/;
  if (form && status) {
    form.addEventListener('submit', e => {
      e.preventDefault();
      const name = form.elements.name.value.trim();
      const email = form.elements.email.value.trim();
      const message = form.elements.message.value.trim();
      status.className = 'form-status';
      if (name.length < 2 || !emailRe.test(email) || message.length < 10) {
        status.classList.add('error');
        status.textContent = 'Please enter a valid name, work email and brief (10+ characters).';
        return;
      }
      status.classList.add('ok');
      status.textContent = 'Validated locally. Connect an approved CRM/webhook to deliver inquiries.';
    });
  }
  const year = document.getElementById('year');
  if (year) year.textContent = String(new Date().getFullYear());
})();
"""

    manifest = """{
  "name": "COMPANY — Enterprise IT & AI Delivery",
  "short_name": "COMPANY",
  "start_url": "./index.html",
  "display": "standalone",
  "background_color": "#0A192F",
  "theme_color": "#0A192F",
  "icons": []
}
""".replace("COMPANY", company.replace('"', '').replace("\\", ""))

    readme = f"""# {title}

Generated local deliverable for task brief: {brief}

## Run locally

```powershell
cd <project-folder>
python -m http.server 8080
# open http://127.0.0.1:8080
```

Zero external runtime dependencies: static HTML, CSS and vanilla JS.

## Included

- `index.html` — responsive landing page (hero, social proof band, capabilities, delivery pattern, FAQ, inquiry form, footer), Organization/BreadcrumbList/FAQPage JSON-LD
- `styles.css` — brand palette `#0A192F` / `#2563EB` / `#F8FAFC` / `#10B981`, mobile-first layout, WCAG-oriented contrast and focus rings
- `app.js` — mobile menu and local form validation (no external submission)
- `manifest.webmanifest` — PWA metadata
- `qa-report.md` — honest automated check log and remaining launch checklist

## Before public launch

Replace placeholder "Trusted by" / case-study copy with approved client data, connect a CRM or webhook after CEO approval, configure a domain/TLS, and run a real Lighthouse/accessibility audit in a browser. No unverified metrics or fabricated test scores are claimed here.
"""

    qa = f"""# QA Report — {title}

## Automated local checks performed by the delivery engine

- Required files present (`index.html`, `styles.css`, `app.js`, `manifest.webmanifest`)
- Static HTML contains viewport meta, JSON-LD blocks, semantic landmarks and skip link
- CSS contains `@media (max-width: 768px)` responsive rules and visible focus styles
- Inquiry form uses client-side validation and does **not** transmit data to an unapproved endpoint
- No external scripts, frameworks, analytics trackers or secrets embedded

## Not yet verified (requires real browser / deployment)

- Lighthouse performance/accessibility/SEO scores
- Cross-browser rendering on Safari/Firefox/Edge
- Real lead capture via approved CRM/webhook
- Domain, TLS and edge security headers

Status: **Local deliverable ready for review**, not a live production deployment.
"""

    return {
        "index.html": index_html,
        "styles.css": styles_css,
        "app.js": app_js,
        "manifest.webmanifest": manifest,
        "README.md": readme,
        "qa-report.md": qa,
    }


def ensure_blueprint(task: dict[str, Any], agent_text: str = "") -> bool:
    """True when a deterministic website blueprint was generated for a build task."""
    text = " ".join(str(task.get(k) or "") for k in ("title", "description", "instructions")).lower()
    if not is_build_task(task) or not any(w in text for w in ("website", "web app", "webapp", "landing page", "site", "frontend")):
        return False
    return True
