"""PHDMusafir — browser end-to-end, accessibility, responsive and performance checks.

Environment (see tests/README.md):
  WEB_URL (default http://127.0.0.1:5173)   API_URL (default http://localhost:5000/api)
  ADMIN_EMAIL / ADMIN_PASSWORD              CHROME (path to Chrome/Chromium; default: Playwright's bundled Chromium)
  AXE_PATH (path to axe.min.js from the axe-core npm package)
  SHOTS_DIR (default tests/screenshots)     RESULTS_FILE (default tests/results-e2e.json)
"""
import json, time, re, os
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
B = os.environ.get('WEB_URL', 'http://127.0.0.1:5173')
API = os.environ.get('API_URL', 'http://localhost:5000/api')
SHOTS = os.environ.get('SHOTS_DIR', os.path.join(HERE, 'screenshots'))
os.makedirs(SHOTS, exist_ok=True)
AXE = open(os.environ.get('AXE_PATH', os.path.join(HERE, 'node_modules/axe-core/axe.min.js'))).read()
PNG = os.path.join(HERE, '../client/public/hero-bg.jpg')
ADMIN_EMAIL = os.environ['ADMIN_EMAIL']
ADMIN_PASSWORD = os.environ['ADMIN_PASSWORD']
CHROME = os.environ.get('CHROME')
RESULTS_FILE = os.environ.get('RESULTS_FILE', os.path.join(HERE, 'results-e2e.json'))
results, current = [], ['']
uid = str(int(time.time()))

def area(a): current[0] = a
def rec(id, title, expected, actual, ok, **extra):
    results.append(dict(id=id, area=current[0], title=title, expected=expected, actual=actual, **{'pass': bool(ok)}, **extra))
    print(('PASS' if ok else 'FAIL'), id, title, '—', actual)

def block_external(route):
    u = route.request.url
    if u.startswith(B) or u.startswith('http://localhost:5000') or u.startswith('http://127.0.0.1'):
        return route.continue_()
    return route.abort()

with sync_playwright() as p:
    br = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox']) if CHROME else p.chromium.launch()

    def new_ctx(**kw):
        ctx = br.new_context(viewport=kw.pop('viewport', {'width': 1366, 'height': 800}), **kw)
        ctx.route('**/*', block_external)
        return ctx

    ctx = new_ctx(); pg = ctx.new_page()
    errors, dialogs = [], []
    pg.on('pageerror', lambda e: errors.append(str(e)[:300]))
    pg.on('console', lambda m: errors.append('console: ' + m.text[:200]) if m.type == 'error' and 'ERR_FAILED' not in m.text and 'Failed to load resource' not in m.text else None)
    pg.on('dialog', lambda d: (dialogs.append(d.message), d.dismiss()))

    def go(path, wait=1200):
        pg.goto(B + path, wait_until='networkidle', timeout=45000); pg.wait_for_timeout(wait)

    def toast_text():
        try:
            pg.wait_for_selector('[role="status"]', timeout=5000)
            return ' | '.join(pg.locator('[role="status"]').all_inner_texts())
        except Exception:
            return ''

    # ───────── Public navigation ─────────
    area('Navigation & public pages')
    for i, (path, label) in enumerate([('/', 'Home'), ('/discover', 'Discover'), ('/journal', 'Journal'), ('/login', 'Login'), ('/register', 'Register')], 1):
        errors.clear(); t0 = time.time(); go(path); dt = time.time() - t0
        h = pg.locator('h1, h2').first.inner_text() if pg.locator('h1, h2').count() else ''
        rec(f'UI-{i:02d}', f'{label} page renders without JS errors', 'Heading visible, no uncaught errors',
            f'heading="{h[:40].strip()}", errors={len(errors)}' + (f' ({errors[0][:120]})' if errors else ''), bool(h) and not errors)
    go('/')
    pg.click('nav >> text=Discover'); pg.wait_for_timeout(800)
    rec('UI-06', 'Navbar link "Discover" navigates client-side', 'URL /discover', pg.url.replace(B, ''), pg.url.endswith('/discover'))
    go('/this-page-does-not-exist')
    body = pg.locator('main').inner_text().strip()
    rec('UI-07', 'Unknown URL shows a 404 page', '"Page not found" message with a way back', f'main content length={len(body)} chars' + (' (blank page under the navbar)' if len(body) <= 20 else ''), len(body) > 20, severity='Low')
    titles = set()
    for path in ['/', '/discover', '/journal', '/login']:
        go(path, 300); titles.add(pg.title())
    rec('UI-08', 'Each page has its own document title', 'Distinct <title> per route', f'titles={sorted(titles)}', len(titles) > 1, severity='Low')
    go('/')
    has_meta = pg.evaluate("() => !!document.querySelector('meta[name=description]')")
    rec('UI-09', 'Meta description / social preview tags present', 'meta description + og: tags', f'meta description present={has_meta}', has_meta, severity='Low')
    socials = pg.evaluate("() => [...document.querySelectorAll('a[href^=http]')].map(a=>a.href)")
    generic = [u for u in socials if re.fullmatch(r'https://(www\.)?(facebook|pinterest|instagram|youtube|amazon|github|linkedin)\.com/?', u)]
    rec('UI-10', 'Social/footer links point to the project\'s own profiles', 'Real profile URLs', f'{len(generic)} links go to bare home pages, e.g. {sorted(set(generic))[:5]}', not generic, severity='Low')
    pg.wait_for_timeout(3000)  # let the count-up animation finish
    hero_nums = pg.evaluate(r"""() => [...document.querySelectorAll('p')].filter(p => /^\d+\+?$/.test(p.innerText.trim())).slice(0,3).map(p => p.innerText.trim())""")
    api_stats = pg.evaluate(f"""async () => {{ const d = await (await fetch('{API}/stories/map-pins')).json(); const places=[...d.data, ...(d.unmapped||[])]; return [places.reduce((n,p)=>n+p.storyCount+p.blogCount,0), places.length, new Set(d.data.flatMap(p=>p.categories)).size].map(String); }}""")
    rec('UI-11', 'Hero statistics reflect real data', 'Counts from the API', f'hero shows {hero_nums}; API says {api_stats}', hero_nums == api_stats, severity='Low')

    # ───────── XSS ─────────
    area('Security in the browser')
    dialogs.clear(); go('/discover', 2000)
    xss_text = pg.locator('text=<img src=x onerror=alert(1)>').count()
    injected = pg.evaluate("() => [...document.querySelectorAll('img')].some(i => i.getAttribute('src') === 'x')")
    rec('SEC-01', 'Stored XSS payload in story title is rendered as text', 'No script runs; text shown literally', f'dialogs={len(dialogs)}, literal text shown={xss_text > 0}, injected <img>={injected}', not dialogs and not injected)

    # ───────── Auth flows ─────────
    area('Authentication (UI)')
    go('/write-blog')
    rec('UI-12', 'Protected route while logged out', 'Redirect to /login', pg.url.replace(B, ''), '/login' in pg.url)
    go('/register')
    pg.click('button:has-text("Create Account")'); pg.wait_for_timeout(600)
    invalid = pg.evaluate("() => [...document.querySelectorAll('input')].filter(i => !i.checkValidity()).length")
    t = toast_text()
    rec('UI-13', 'Submit empty registration form', 'Inline validation, no request', f'invalid inputs={invalid}, toast="{t[:80]}"', invalid > 0 or bool(t))
    go('/register')
    email = f'ui.{uid}@example.com'
    ins = pg.locator('form input')
    ins.nth(0).fill('Priya UI'); ins.nth(1).fill(email); ins.nth(2).fill('secret123'); ins.nth(3).fill('different1')
    pg.click('button:has-text("Create Account")'); t = toast_text()
    rec('UI-14', 'Registration with mismatched confirm password', 'Error shown, account not created', f'toast="{t[:80]}", url={pg.url.replace(B, "")}', '/register' in pg.url)
    go('/register')
    ins = pg.locator('form input')
    ins.nth(0).fill('Priya UI'); ins.nth(1).fill(email); ins.nth(2).fill('secret123'); ins.nth(3).fill('secret123')
    pg.click('button:has-text("Create Account")'); t = toast_text(); pg.wait_for_timeout(800)
    tok = pg.evaluate("() => localStorage.getItem('phdmusafir_token')")
    rec('UI-15', 'Register through the UI', 'Toast + redirect home + logged in', f'toast="{t[:60]}", url={pg.url.replace(B, "") or "/"}, token stored={bool(tok)}', bool(tok) and pg.url.rstrip('/') == B)
    navname = pg.locator('nav').inner_text()
    rec('UI-16', 'Navbar shows the logged-in user', 'First name "Priya" visible', f'"Priya" in navbar={"Priya" in navname}', 'Priya' in navname)
    pg.click('button[title="Sign out"]'); pg.wait_for_timeout(800)
    tok = pg.evaluate("() => localStorage.getItem('phdmusafir_token')")
    rec('UI-17', 'Sign out clears the session', 'Token removed, redirected home', f'token={tok}, url={pg.url.replace(B, "") or "/"}', tok is None)
    go('/login')
    pg.locator('form input').nth(0).fill(email); pg.locator('form input').nth(1).fill('wrongpass')
    pg.click('button:has-text("Sign In")'); t = toast_text()
    rec('UI-18', 'Login with wrong password', 'Clear error message', f'toast="{t[:80]}"', 'invalid' in t.lower())
    go('/login')
    pg.locator('form input').nth(0).fill(email); pg.locator('form input').nth(1).fill('secret123')
    pg.click('button:has-text("Sign In")'); pg.wait_for_timeout(1500)
    rec('UI-19', 'Login with correct credentials', 'Redirect home, logged in', pg.url.replace(B, '') or '/', pg.evaluate("() => !!localStorage.getItem('phdmusafir_token')"))
    go('/admin')
    rec('UI-20', 'Regular user opens /admin', 'Redirected away', pg.url.replace(B, '') or '/', '/admin' not in pg.url)

    # ───────── Write a post ─────────
    area('Journal posts (UI)')
    go('/write-blog')
    pg.click('#wb-submit'); t = toast_text()
    rec('UI-21', 'Submit an empty post', 'Field errors highlighted', f'toast="{t[:80]}"', 'fix' in t.lower() or 'required' in t.lower())
    go('/write-blog')
    pg.fill('input[placeholder="Post Title…"]', f'UI test post {uid}')
    pg.fill('input[placeholder^="e.g. Jaipur"]', 'udaipur')
    pg.select_option('select', 'Heritage')
    pg.locator('[contenteditable]').first.click(); pg.keyboard.type('Lake Pichola at dusk.\n\nCity Palace in the morning.')
    pg.set_input_files('input[type=file]', PNG)
    pg.wait_for_timeout(500); pg.click('#wb-submit'); pg.wait_for_timeout(2500)
    ok = pg.locator('text=Submitted for Review').count() > 0
    rec('UI-22', 'Write and submit a post with a cover image', '"Submitted for Review" confirmation', f'confirmation shown={ok}', ok)
    go('/profile', 2000)
    pg.click('text=My Posts'); pg.wait_for_timeout(1000)
    listed = pg.locator(f'text=UI test post {uid}').count() > 0
    rec('UI-23', 'New post appears under Profile → My Posts as pending', 'Listed with pending status', f'listed={listed}', listed)
    pg.screenshot(path=f'{SHOTS}/profile_my_posts.png')

    # stale / forged session in localStorage
    pg.evaluate("""() => { localStorage.setItem('phdmusafir_token','expired.or.revoked'); localStorage.setItem('phdmusafir_user', JSON.stringify({_id:'x', name:'Ghost User', role:'admin'})); }""")
    errors.clear(); go('/admin', 2500)
    shows_admin = '/admin' in pg.url
    rec('UI-24', 'Invalid token + role "admin" edited into localStorage', 'Session rejected, user sent to login', f'admin page rendered={shows_admin}, url={pg.url.replace(B, "")}, fake name shown={"Ghost" in (pg.locator("nav").inner_text() if pg.locator("nav").count() else "")}, token left in storage={pg.evaluate("() => !!localStorage.getItem(\'phdmusafir_token\')")}', not shows_admin, severity='Low', note='Server still blocks the data (401), so this is a UX/consistency issue, not a privilege escalation')
    pg.evaluate("() => localStorage.clear()")

    # ───────── Admin flows ─────────
    area('Admin dashboard (UI)')
    go('/login')
    pg.locator('form input').nth(0).fill(ADMIN_EMAIL); pg.locator('form input').nth(1).fill(ADMIN_PASSWORD)
    pg.click('button:has-text("Sign In")'); pg.wait_for_timeout(1500)
    errors.clear(); go('/admin', 2500)
    pending = pg.locator(f'text=UI test post {uid}').count() > 0
    rec('UI-25', 'Admin sees the new post in the pending queue', 'Listed', f'listed={pending}, errors={len(errors)}', pending and not errors)
    pg.screenshot(path=f'{SHOTS}/admin_dashboard.png')
    acc = pg.locator('button:has-text("Accept"), button:has-text("Approve")')
    if acc.count():
        acc.first.click(); pg.wait_for_timeout(800)
        conf = pg.locator('button:has-text("Accept"), button:has-text("Confirm"), button:has-text("Approve")')
        if conf.count() > 0 and pg.locator(f'text=UI test post {uid}').count(): pass
        t = toast_text()
    else:
        t = 'no accept button'
    pub = pg.evaluate(f"""async () => (await (await fetch('{API}/blogs')).json()).data.some(b => b.title === 'UI test post {uid}')""")
    rec('UI-26', 'Admin accepts the post from the dashboard', 'Post becomes public', f'toast="{t[:60]}", public={pub}', pub)
    errors.clear()
    rb = pg.evaluate("() => document.querySelector('button[title=\"Sign out\"]').getBoundingClientRect().right")
    rec('UI-35', 'Admin can reach "Sign out" in the navbar at 1366×800', 'Button fully inside the viewport', f'button right edge at {round(rb)} px (viewport is 1366 px wide)', rb <= 1366, severity='Medium', note='Measured with fallback fonts if Google Fonts is unreachable')
    pg.evaluate("() => document.querySelector('button[title=\"Sign out\"]').click()"); pg.wait_for_timeout(1200)
    crash = [e for e in errors if 'hook' in e.lower() or 'rendered' in e.lower()]
    rec('UI-27', 'Admin signs out while on /admin', 'Clean redirect, no React errors', f'errors={errors[:1] or "none"}', not crash, note='ESLint flags 4 conditionally-called hooks in AdminDashboard.jsx (rules-of-hooks)')

    # journal drill-down + comment
    area('Journal browsing & comments (UI)')
    errors.clear(); go('/journal/city/udaipur', 2000)
    city_ok = pg.locator('text=Heritage').count() > 0
    rec('UI-28', 'City page lists categories (deep link /journal/city/udaipur)', 'Heritage category visible', f'heritage shown={city_ok}, errors={len(errors)}', city_ok and not errors)
    go('/journal/city/udaipur/Heritage', 2000)
    link = pg.locator(f'text=UI test post {uid}')
    rec('UI-29', 'Category page lists the accepted post', 'Post card visible', f'cards={link.count()}', link.count() > 0)
    if link.count():
        link.first.click(); pg.wait_for_timeout(2000)
    detail_ok = pg.locator('text=Lake Pichola at dusk.').count() > 0
    rec('UI-30', 'Post detail renders paragraphs', 'Body text visible', f'url={pg.url.replace(B, "")}, body shown={detail_ok}', detail_ok)
    bid = pg.evaluate(f"""async () => (await (await fetch('{API}/blogs')).json()).data.find(b => b.title === 'UI test post {uid}')._id""")
    detail_url = f'{B}/journal/{bid}'
    pg.goto(detail_url, wait_until='networkidle'); pg.wait_for_timeout(1500)
    rec('UI-36', 'Direct link to a post (/journal/<id>) opens the article', 'Article body visible', f'body shown={pg.locator("text=Lake Pichola at dusk.").count() > 0}', pg.locator('text=Lake Pichola at dusk.').count() > 0)
    box = pg.locator('textarea[placeholder="Share your thoughts…"]')
    rec('UI-31', 'Logged-out reader sees a sign-in prompt instead of the comment box', 'Prompt to log in', f'comment textarea visible={box.count() > 0 and box.first.is_visible()}', not (box.count() and box.first.is_visible()))

    # comment as user
    go('/login'); pg.locator('form input').nth(0).fill(email); pg.locator('form input').nth(1).fill('secret123'); pg.click('button:has-text("Sign In")'); pg.wait_for_timeout(1500)
    pg.goto(detail_url, wait_until='networkidle'); pg.wait_for_timeout(1500)
    box = pg.locator('textarea[placeholder="Share your thoughts…"]')
    if box.count():
        box.first.fill('Beautiful photos!'); pg.click('button:has-text("Post Comment")'); pg.wait_for_timeout(1500)
    shown = pg.locator('text=Beautiful photos!').count() > 0
    rec('UI-32', 'Post a comment on the article', 'Comment appears immediately', f'shown={shown}', shown)
    pg.reload(wait_until='networkidle'); pg.wait_for_timeout(1500)
    rec('UI-33', 'Comment persists after reload', 'Still visible', f'shown={pg.locator("text=Beautiful photos!").count() > 0}', pg.locator('text=Beautiful photos!').count() > 0)

    # Discover filters: case-split cities
    go('/discover', 2000)
    # filter chips only (the pill bar marks them with data-active); card labels are upper-cased by CSS
    btns = [b.strip().split('\n')[0] for b in pg.locator('button[data-active]').all_inner_texts()]
    noida = [b for b in btns if b.lower() == 'noida']
    rec('UI-34', 'Discover city filter shows one chip per city', 'Single "Noida" chip', f'chips: {noida}', len(set(noida)) <= 1, severity='Low', note='Same root cause as MAP-03: unknown cities are not case-normalised')
    pg.screenshot(path=f'{SHOTS}/discover_desktop.png')
    ctx.close()

    # ───────── Responsive ─────────
    area('Responsive layout')
    rid = 0
    for vw, label in [(375, 'mobile 375px'), (768, 'tablet 768px')]:
        c = new_ctx(viewport={'width': vw, 'height': 800}); q = c.new_page()
        for path in ['/', '/discover', '/journal', '/login', '/write-blog']:
            q.goto(B + path, wait_until='networkidle'); q.wait_for_timeout(1500)
            sw = q.evaluate('() => document.documentElement.scrollWidth')
            clipped = q.evaluate(f"""() => {{
              const inScroller = el => {{ for (let p = el.parentElement; p; p = p.parentElement) {{ const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll') return true; }} return false; }};
              return [...document.querySelectorAll('a, button, h1, h2, h3, p, input, label')].filter(e => {{
                const r = e.getBoundingClientRect(); const cs = getComputedStyle(e);
                if (!r.width || !r.height || cs.visibility === 'hidden' || r.bottom < 0 || r.top > innerHeight * 3) return false;
                return (r.left < -2 || r.right > {vw} + 2) && !inScroller(e);
              }}).map(e => e.tagName + ' "' + (e.innerText || e.placeholder || '').trim().slice(0, 28).replace(/\\n/g, ' ') + '"');
            }}""")
            name = (path.strip('/') or 'home').replace('/', '_')
            q.screenshot(path=f'{SHOTS}/{vw}_{name}.png')
            rid += 1
            rec(f'RSP-{rid:02d}', f'All content fits the screen on {path} at {label}', 'No text/controls cut off at the screen edge',
                f'scrollWidth={sw}; {len(clipped)} element(s) cut off' + (f': {clipped[:4]}' if clipped else ''), not clipped, severity=('High' if vw == 375 else 'Medium') if clipped else None)
        # Every page must still be reachable on this width: open the menu (if shown) and use it
        q.goto(B + '/', wait_until='networkidle'); q.wait_for_timeout(800)
        toggle = q.locator('button[aria-label="Open menu"]')
        if toggle.count() and toggle.first.is_visible():
            toggle.first.click(); q.wait_for_timeout(300)
            q.screenshot(path=f'{SHOTS}/{vw}_menu_open.png')
            q.locator('#pm-mobile-menu >> text=Journal').click(); q.wait_for_timeout(1200)
            journal_ok = q.url.endswith('/journal')
        else:
            try:
                q.locator('nav >> text=Journal').first.click(timeout=5000); q.wait_for_timeout(1200)
                journal_ok = q.url.endswith('/journal')
            except Exception:
                journal_ok = False  # link exists but cannot be clicked (off-screen)
        signin = q.locator('nav >> text=Sign In').first
        box = signin.bounding_box() if signin.count() else None
        signin_ok = bool(box) and box['x'] >= 0 and box['x'] + box['width'] <= vw
        rid += 1
        rec(f'RSP-{rid:02d}', f'Navigation works at {label}', 'Journal reachable through the nav; "Sign In" fully on screen', f'journal reached={journal_ok}, sign-in visible={signin_ok}', journal_ok and signin_ok, severity='High' if not (journal_ok and signin_ok) else None)
        c.close()

    # ───────── Accessibility (axe-core) ─────────
    area('Accessibility (axe-core, WCAG 2.1 A/AA)')
    c = new_ctx(); q = c.new_page()
    axe_all = {}
    for i, path in enumerate(['/', '/discover', '/journal', '/login', '/register'], 1):
        q.goto(B + path, wait_until='networkidle'); q.wait_for_timeout(2500)
        q.add_script_tag(content=AXE)
        res = q.evaluate("async () => (await axe.run(document, {runOnly: {type:'tag', values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations.map(v => ({id:v.id, impact:v.impact, help:v.help, nodes:v.nodes.length}))")
        axe_all[path] = res
        serious = [v for v in res if v['impact'] in ('serious', 'critical')]
        summ = ', '.join(f"{v['id']}({v['impact']},{v['nodes']})" for v in res) or 'none'
        rec(f'A11Y-{i:02d}', f'axe scan of {path}', 'No serious/critical violations', summ, not serious, severity='Medium' if serious else None)
    json.dump(axe_all, open(os.path.join(os.path.dirname(RESULTS_FILE), 'axe.json'), 'w'), indent=1)
    # keyboard: can a story card be reached by Tab?
    q.goto(B + '/login', wait_until='networkidle'); q.wait_for_timeout(800)
    labels = q.evaluate("() => [...document.querySelectorAll('form input')].map(i => !!(i.labels && i.labels.length) || !!i.getAttribute('aria-label'))")
    rec('A11Y-06', 'Login inputs are programmatically labelled', 'Every input has a <label for> or aria-label', f'labelled={labels}', all(labels), severity='Medium')
    q.goto(B + '/', wait_until='networkidle'); q.wait_for_timeout(1500)
    reduced = q.evaluate("() => matchMedia('(prefers-reduced-motion: reduce)').matches")
    c.close()
    c = new_ctx(reduced_motion='reduce'); q = c.new_page(); q.goto(B + '/', wait_until='networkidle'); q.wait_for_timeout(1500)
    anim = q.evaluate("() => { const el=[...document.querySelectorAll('div')].find(d => (d.style.backgroundImage||'').includes('url(') && d.style.willChange==='transform'); if(!el) return 'not found'; const a=getComputedStyle(el).transform; return new Promise(r=>setTimeout(()=>r([a, getComputedStyle(el).transform]),1500)); }")
    moving = isinstance(anim, list) and anim[0] != anim[1]
    rec('A11Y-07', 'Hero animation respects prefers-reduced-motion', 'Ken Burns zoom stops', f'transform t0 vs t+1.5s: {"changing" if moving else "static"}', not moving, severity='Low')
    c.close()

    # ───────── Performance ─────────
    area('Performance (local, production build)')
    c = new_ctx(); q = c.new_page()
    cdp = q.context.new_cdp_session(q)
    q.goto(B + '/', wait_until='load'); q.wait_for_timeout(3000)
    nav = q.evaluate("() => { const n = performance.getEntriesByType('navigation')[0]; const fcp = performance.getEntriesByName('first-contentful-paint')[0]; const res = performance.getEntriesByType('resource'); const js = res.filter(r => r.name.endsWith('.js')); return {dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd), fcp: fcp ? Math.round(fcp.startTime) : null, jsBytes: js.reduce((a,r)=>a+r.encodedBodySize,0), jsDecoded: js.reduce((a,r)=>a+r.decodedBodySize,0), maxChunk: Math.max(0, ...js.map(r => r.decodedBodySize)), jsFiles: js.length, requests: res.length}; }")
    rec('PERF-01', 'Home page first contentful paint (local, no throttling)', '< 1.8 s', f"FCP={nav['fcp']} ms, DCL={nav['dcl']} ms, load={nav['load']} ms", (nav['fcp'] or 9999) < 1800)
    rec('PERF-02', 'JavaScript bundle size', 'Every chunk < 500 kB and pages split into separate chunks', f"home page loaded {nav['jsFiles']} JS files, {round(nav['jsDecoded']/1024)} kB in total; largest chunk {round(nav['maxChunk']/1024)} kB", nav['maxChunk'] < 500 * 1024 and nav['jsFiles'] > 1, severity='Medium')
    big = q.evaluate("() => [...document.querySelectorAll('img')].filter(i => !i.loading || i.loading==='eager').length")
    rec('PERF-03', 'Off-screen images are lazy-loaded', 'loading="lazy" on below-the-fold images', f'{big} <img> elements without loading="lazy" on the home page', big <= 2, severity='Low')
    c.close()
    br.close()

json.dump(results, open(RESULTS_FILE, 'w'), indent=2)
f = sum(1 for r in results if not r['pass'])
print(f'\n{len(results)} checks, {len(results)-f} passed, {f} failed')
