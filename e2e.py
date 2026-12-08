"""Browser test on an iPhone-sized screen. Run: python3 tests/e2e.py (needs Playwright)."""
import functools, http.server, json, pathlib, re, shutil, sys, tempfile, threading, urllib.parse
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp())

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{server.server_port}/'
profile = tempfile.mkdtemp()
errors = []

def ok(cond, label):
    assert cond, label
    print('PASS', label)

# Fake share sheet that records what the app hands over.
SHARE = """window.__shared=[]; Object.defineProperty(navigator,'share',{configurable:true,value:async d=>{window.__shared.push(d)}});
Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>false});"""

def launch(p, script=SHARE):
    ctx = p.chromium.launch_persistent_context(profile, viewport={'width': 390, 'height': 844}, is_mobile=True,
        has_touch=True, device_scale_factor=2, accept_downloads=True, permissions=['clipboard-read', 'clipboard-write'])
    if script: ctx.add_init_script(script)
    page = ctx.pages[0]
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    page.goto(URL); page.wait_for_selector('h1')
    return ctx, page

def button(page, name): return page.get_by_role('button', name=name, exact=True)
def sheet(page, name): page.locator('.sheet').get_by_role('button', name=name, exact=True).click()
def count(page):
    page.goto(URL + '#history'); page.wait_for_selector('.count')
    return int(page.inner_text('.count').split()[0])
def no_sideways(page): return page.evaluate('document.documentElement.scrollWidth <= innerWidth')
def shot(page, name):
    page.wait_for_selector('.toast', state='detached')
    page.screenshot(path=str(SHOTS / f'{name}.png'))

with sync_playwright() as p:
    ctx, page = launch(p)
    today = page.evaluate('Journal.toISO(new Date())')

    # five exercises, with per-set reps, reorder, delete
    button(page, '+ Add Workout').click()
    page.fill('#f-day', '12')
    names = ['Machine Chest Press', 'Lat Pull Down', 'Dumbbell Bicep Curls', 'Shoulder Press', 'Glute Bridge', 'To Delete']
    for i, n in enumerate(names):
        if i: button(page, '+ Add Exercise').click()
        box = page.locator('.exercise').nth(i)
        box.locator('.ex-name').fill(n)
        if i < 4: box.locator('.ex-weight').fill(['10', '20', '5', '7,5'][i])
        box.locator('.ex-reps').fill('12'); box.locator('.ex-sets').fill('3')
    curls = page.locator('.exercise').nth(2)
    curls.get_by_label('Different reps per set').check()
    curls.locator('.ex-setrep').nth(2).fill('10')
    curls.locator('.ex-notes').fill('Last set was hard')
    page.locator('.exercise').nth(5).get_by_label('Delete exercise').click(); sheet(page, 'Delete')
    page.locator('.exercise').nth(4).get_by_label('Move up').click()
    page.fill('#f-notes', 'Felt tired during the last exercise.')
    ok(no_sideways(page), 'form fits a 390px screen')
    shot(page, 'form')

    page.reload(); page.wait_for_selector('#f-notes')
    ok(page.locator('.exercise').count() == 5, 'unsaved form survives a reload')
    button(page, 'Save Workout').click(); page.wait_for_selector('.detail')
    text = page.inner_text('.detail').replace('\xa0', ' ')
    ok(len(page.locator('.detail li').all()) == 5 and 'SHOULDER PRESS – 7.5 kg (12 × 3)' in text, 'saved five exercises')
    ok(text.index('GLUTE BRIDGE') < text.index('SHOULDER PRESS'), 'reorder is kept')

    button(page, 'Share Today’s Workout on WhatsApp').click()
    sent = page.evaluate('__shared.at(-1).text')
    ok('Sets: 12, 12, 10 reps' in sent and 'Felt tired' in sent and 'Day 12' in sent, 'daily report goes to share sheet')
    shot(page, 'detail')

    # import the entries from Apple Notes (merge)
    page.goto(URL + '#settings')
    page.set_input_files('#import-file', str(ROOT / 'sample-data/my-notes-27-30-nov.json'))
    sheet(page, 'Add 4 missing (keeps everything)')
    ok(count(page) == 5, 'import adds missing entries and keeps existing ones')
    shot(page, 'history')

    # rest day and cardio day
    page.goto(URL + '#home'); button(page, 'REST DAY').click(); sheet(page, 'Save Rest Day'); page.wait_for_selector('.detail')
    ok('REST' in page.inner_text('.detail'), 'rest day saved')
    page.goto(URL + '#home'); button(page, 'CARDIO').click()
    page.fill('#f-activity', 'Treadmill'); page.fill('#f-minutes', '20')
    button(page, 'Save Workout').click(); sheet(page, 'Save as second entry'); page.wait_for_selector('.detail')
    ok('Treadmill, 20 min' in page.inner_text('.detail'), 'cardio saved as a separate entry')
    ok(count(page) == 7, 'nothing was overwritten')

    # search and filters
    page.fill('input[type=search]', 'chest')
    ok(page.inner_text('.count') == '2 entries', 'search by exercise name')
    page.fill('input[type=search]', ''); button(page, 'Rest').click()
    ok(page.inner_text('.count') == '2 entries', 'filter by type')
    button(page, 'All').click(); page.get_by_label('From').fill('2026-11-28'); page.get_by_label('To').fill('2026-11-29')
    ok(page.inner_text('.count') == '2 entries', 'filter by date range')
    button(page, 'Clear filters').click()

    # edit an older workout
    page.goto(URL + '#view/notes-2026-11-27'); button(page, 'Edit').click()
    page.locator('.ex-weight').first.fill('9'); button(page, 'Save Workout').click(); page.wait_for_selector('.detail')
    ok('PRESS – 9 kg' in page.inner_text('.detail'), 'older workout edited')
    ok(count(page) == 7, 'edit does not create a duplicate')

    # copy an earlier workout
    page.goto(URL + '#view/notes-2026-11-27'); button(page, 'Copy Workout').click()
    ok(page.input_value('#f-date') == today, 'copy defaults to today')
    page.locator('.ex-weight').first.fill('10')
    ok('Previous (' in page.locator('.exercise').first.inner_text(), 'previous session reference shown')
    button(page, 'Save Workout').click(); sheet(page, 'Save as second entry'); page.wait_for_selector('.detail')
    page.goto(URL + '#view/notes-2026-11-27')
    ok('PRESS – 9 kg' in page.inner_text('.detail'), 'original unchanged after copy')
    ok(count(page) == 8, 'copy added a new entry')

    # delete with confirmation
    page.goto(URL + '#view/notes-2026-11-30'); button(page, 'Delete').click(); sheet(page, 'Cancel')
    ok(count(page) == 8, 'cancel keeps the entry')
    page.goto(URL + '#view/notes-2026-11-30'); button(page, 'Delete').click(); sheet(page, 'Delete')
    page.wait_for_selector('.count')
    ok(count(page) == 7, 'delete removes the entry')

    # weekly report
    page.goto(URL + '#share')
    button(page, 'Share Weekly Report on WhatsApp').click()
    weekly = page.evaluate('__shared.at(-1).text')
    ok('WEEKLY WORKOUT REPORT' in weekly and 'Total exercises: 10' in weekly, 'weekly report shared with summary')
    button(page, 'Copy Weekly Report').click()
    ok(page.evaluate('navigator.clipboard.readText()') == weekly, 'weekly report copied')
    ok(no_sideways(page), 'share screen fits')
    shot(page, 'share')
    button(page, 'Date range').click(); page.fill('#s-from', '2026-01-01'); page.fill('#s-to', '2026-01-07')
    ok('No workouts recorded' in page.inner_text('main') and button(page, 'Share Weekly Report on WhatsApp').count() == 0, 'empty period handled')
    page.fill('#s-from', '2026-12-31'); page.fill('#s-to', '2026-01-07')
    ok('on or before' in page.inner_text('main'), 'reversed dates handled')

    page.goto(URL + '#home'); shot(page, 'home')
    ok(no_sideways(page), 'home fits')

    # close and reopen
    ctx.close(); ctx, page = launch(p)
    ok(count(page) == 7, 'entries remain after closing and reopening')

    # export, delete all, restore
    page.goto(URL + '#settings')
    with page.expect_download() as dl: button(page, 'Export Backup (JSON)').click()
    backup = SHOTS / 'backup.json'; dl.value.save_as(backup)
    ok(len(json.loads(backup.read_text())['workouts']) == 7, 'backup exported')
    with page.expect_download() as dl: button(page, 'Export CSV (for Excel)').click()
    ok(dl.value.suggested_filename.endswith('.csv'), 'CSV exported')
    button(page, 'Delete All Data').click(); sheet(page, 'Continue'); sheet(page, 'Delete everything')
    ok(count(page) == 0, 'delete all data (two confirmations)')
    page.goto(URL + '#settings'); page.set_input_files('#import-file', str(backup)); sheet(page, 'Import')
    ok(count(page) == 7, 'backup restored')
    page.goto(URL + '#settings'); page.set_input_files('#import-file', str(ROOT / 'sample-data/my-notes-27-30-nov.json'))
    sheet(page, 'Replace all with this file'); sheet(page, 'Cancel')
    ok(count(page) == 7, 'replace needs a second confirmation')
    page.goto(URL + '#settings'); page.set_input_files('#import-file', str(ROOT / 'manifest.webmanifest'))
    ok('not a My Gym Journal backup' in page.inner_text('.sheet'), 'wrong file rejected'); sheet(page, 'Cancel')

    # offline
    page.goto(URL + '#home'); page.evaluate('navigator.serviceWorker.ready'); page.reload()
    ctx.set_offline(True); server.shutdown(); server.server_close(); page.reload(); page.wait_for_selector('h1')
    ok(page.locator('article.card').count() > 0, 'opens offline with entries')
    ctx.close()

    # fallbacks when there is no share sheet
    server = http.server.ThreadingHTTPServer(('127.0.0.1', int(URL.split(':')[2][:-1])), functools.partial(Quiet, directory=str(ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    ctx, page = launch(p, "Object.defineProperty(navigator,'share',{configurable:true,value:undefined});window.__opened=[];window.open=u=>{__opened.push(u)};")
    page.locator('article.card .btn.wa').first.click()
    link = page.evaluate('__opened[0]')
    shown = page.inner_text('.sheet .report')
    ok(link.startswith('https://wa.me/?text=') and urllib.parse.unquote(link.split('text=')[1]) == shown, 'wa.me fallback is pre-filled')
    ok(page.locator('.sheet').get_by_role('button', name='Copy Report').count() == 1, 'Copy Report fallback shown')
    ctx.close()

ok(not errors, f'no browser errors {errors}')
shutil.rmtree(profile, ignore_errors=True)
server.shutdown()
print('screenshots in', SHOTS)
