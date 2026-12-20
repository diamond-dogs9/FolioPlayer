"""Runs FolioPlayer's browser tests.

    python tests/run.py              every test
    python tests/run.py lyrics menus only the files test_lyrics.py and test_menus.py

Starts its own server for public/ on port 8790 unless FOLIO_URL is set. Exits with 1 if any check fails.
"""
import asyncio, importlib, os, pathlib, subprocess, sys, time, traceback, urllib.request
from playwright.async_api import async_playwright

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import lib  # noqa: E402


class Run:
    def __init__(self, browser, name):
        self.browser, self.name, self.checks, self.pages = browser, name, [], []

    def report(self, ok, what, detail=''):
        self.checks.append((ok, what, detail))
        print(f"    {'ok  ' if ok else 'FAIL'} {what}{'  (' + str(detail) + ')' if detail != '' and not ok else ''}", flush=True)

    async def phone(self, **kw):
        p = await lib.phone(self.browser, self.report, **kw); self.pages.append(p); return p

    async def desktop(self, **kw):
        p = await lib.desktop(self.browser, self.report, **kw); self.pages.append(p); return p


def server():
    if os.environ.get('FOLIO_URL'):
        return None
    proc = subprocess.Popen([sys.executable, str(HERE / 'serve.py'), str(HERE.parent / 'public'), '8790'])
    for _ in range(50):
        try:
            urllib.request.urlopen(lib.URL + '/index.html', timeout=1); return proc
        except Exception:
            time.sleep(0.1)
    raise SystemExit('the test server did not start')


async def main(only):
    files = sorted(HERE.glob('test_*.py'))
    if only: files = [f for f in files if any(f.stem == 'test_' + o or f.stem == o for o in only)]
    failed, total = [], 0
    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])
        for f in files:
            mod = importlib.import_module(f.stem)
            for name in [n for n in dir(mod) if n.startswith('test_')]:
                fn = getattr(mod, name)
                print(f"{f.stem} › {fn.__doc__ or name}", flush=True)
                run = Run(browser, name)
                try:
                    await asyncio.wait_for(fn(run), timeout=180)
                except Exception as e:
                    run.report(False, 'ran to the end', f"{type(e).__name__}: {e}".splitlines()[0][:300])
                    traceback.print_exc(limit=2)
                for pg in run.pages:
                    run.report(not pg.errors, 'no script errors', pg.errors[:2])
                    try:
                        v = await pg.js('window.__v || []')
                        run.report(not v, 'no content security policy violations', v[:3])
                    except Exception:
                        pass
                    await pg.pg.context.close()
                total += 1
                if not all(ok for ok, *_ in run.checks): failed.append(f"{f.stem} › {name}")
        await browser.close()
    print(f"\n{total - len(failed)} of {total} passed")
    for n in failed: print('  FAILED', n)
    return 1 if failed else 0


if __name__ == '__main__':
    srv = server()
    try:
        code = asyncio.run(main(sys.argv[1:]))
    finally:
        if srv: srv.terminate()
    sys.exit(code)
