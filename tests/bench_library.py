"""A large library on the phone: scan time, bytes read, storage kept, memory, and smoothness.

    python tests/bench_library.py /path/to/folder/of/songs

Every .flac, .m4a, .mp3 and .ogg in the folder becomes a song on the fake phone (FLAC and AAC with
embedded covers make the most realistic test). Not part of the test run; it prints numbers to compare.
"""
import asyncio, json, os, re, sys, time, pathlib
sys.path.insert(0, os.path.dirname(__file__))
import lib
from playwright.async_api import async_playwright

MIME = {'.flac': 'audio/flac', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg'}


def items(folder):
    out = []
    for i, f in enumerate(sorted(p for p in pathlib.Path(folder).iterdir() if p.suffix in MIME)):
        a = (i // 10) + 1
        out.append(dict(id=1000 + i, name=f.name, size=f.stat().st_size, mtime=1700000000000, mime=MIME[f.suffix],
                        folder=f'Music/Album {a}/', title='', artist='', album='', track=0, duration=4000, year=0, albumArtist='', path=str(f)))
    return out


async def main(folder, rate=4):
    its = items(folder)
    files = {it['id']: it['path'] for it in its}
    mock = lib.MOCK.replace(json.dumps(lib.ITEMS), json.dumps([{k: v for k, v in it.items() if k != 'path'} for it in its]))
    served = {'bytes': 0, 'requests': 0, 'art': 0}

    async def media(r):
        mid = int(re.search(r'/_folio_media_/(\d+)', r.request.url).group(1))
        data = open(files[mid], 'rb').read(); rng = r.request.headers.get('range')
        served['requests'] += 1
        if rng:
            a, b = rng.split('=')[1].split('-'); a = int(a); b = min(int(b) if b else len(data) - 1, len(data) - 1)
            served['bytes'] += b + 1 - a
            await r.fulfill(status=206, body=data[a:b + 1], headers={'content-type': 'audio/flac', 'content-range': f'bytes {a}-{b}/{len(data)}'})
        else:
            served['bytes'] += len(data)
            await r.fulfill(status=200, body=data, headers={'content-type': 'audio/flac'})

    async def art(r):
        served['art'] += 1
        await r.fulfill(status=404, body='')

    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])
        ctx = await b.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=2.6, is_mobile=True, has_touch=True)
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.add_init_script(mock); await pg.add_init_script(lib.SAFE)
        await pg.add_init_script("localStorage.setItem('folio.seenApk','9999999');localStorage.setItem('folio.installed','1');")
        await pg.route('**/_folio_media_/**', media); await pg.route('**/_folio_art_/**', art)
        await pg.route('https://lrclib.net/**', lambda r: r.fulfill(status=404, body='[]'))
        cdp = await ctx.new_cdp_session(pg)

        async def settle(label, t0):
            last, quiet = served['requests'], 0
            while quiet < 6:
                await asyncio.sleep(0.5)
                quiet = quiet + 1 if served['requests'] == last else 0
                last = served['requests']
            took = time.time() - t0 - 3
            est = await pg.evaluate("navigator.storage.estimate().then(e=>({usage:e.usage, idb:e.usageDetails?.indexedDB, caches:e.usageDetails?.caches}))")
            heap = await pg.evaluate("performance.memory ? Math.round(performance.memory.usedJSHeapSize/1048576) : null")
            n = await pg.evaluate("window.__folio?.lib?.tracks?.size || 0")
            print(f"{label}: {n} songs, settled in {took:.1f} s, read {served['bytes']/1048576:.1f} MB in {served['requests']} requests, art requests {served['art']}, "
                  f"stored {est['usage']/1048576:.1f} MB (IndexedDB {((est.get('idb') or 0)/1048576):.1f}, caches {((est.get('caches') or 0)/1048576):.1f}), JS heap {heap} MB")

        t0 = time.time()
        await pg.goto(lib.URL + '/'); await pg.wait_for_timeout(1200)
        await pg.click('[data-act="pick"]')
        await settle('first scan', t0)
        for k in served: served[k] = 0
        t0 = time.time()
        await pg.reload()
        await settle('second launch', t0)
        await pg.evaluate("document.querySelectorAll('.modal').forEach(m=>m.remove())")
        await cdp.send('Emulation.setCPUThrottlingRate', {'rate': rate})
        for view in ['home', 'library', 'albums', 'artists']:
            await pg.evaluate(f"location.hash='#/{view}'"); t = time.time(); await pg.wait_for_timeout(1500)
            dom = await pg.evaluate("document.querySelectorAll('*').length")
            # a flick down the view, measuring the page's frames
            await pg.evaluate("window.__f=[];(function f(t){__f.push(t);if(__f.length<120)requestAnimationFrame(f)})(performance.now())")
            for i in range(10):
                await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart' if i == 0 else 'touchMove', 'touchPoints': [{'x': 200, 'y': 700 - i * 50, 'id': 1}]}); await pg.wait_for_timeout(16)
            await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); await pg.wait_for_timeout(1500)
            g = await pg.evaluate("__f.slice(1).map((t,i)=>t-__f[i])")
            print(f"{view:8s}: {dom} elements, scrolling at {rate}x slower CPU: worst frame {max(g):.0f} ms, frames over 34 ms: {sum(1 for x in g if x > 34)}")
        await pg.evaluate("location.hash='#/library'"); await pg.wait_for_timeout(800)
        t = await pg.evaluate("(async()=>{const {search}=await import('/js/FolioEngine/library.js');const t0=performance.now();for(const q of ['t','tr','tra','trac','track 7'])search(q,40);return Math.round(performance.now()-t0)})()")
        print(f"search: 5 keystrokes in {t} ms at {rate}x slower CPU")
        print('errors', errs[:3])
        await b.close()

if __name__ == '__main__':
    asyncio.run(main(sys.argv[1], float(sys.argv[2]) if len(sys.argv) > 2 else 4))
