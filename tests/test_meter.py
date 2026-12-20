"""The frame meter in Settings › Other (Android)"""

# A fake of FolioFrames.java: reports a steady 120 Hz screen
FRAMES = """(()=>{const P=window.Capacitor.Plugins;let t0=0;P.FolioFrames={
  start:async()=>{t0=performance.now()},
  stop:async()=>{const ms=Math.round(performance.now()-t0);return {hz:120,frames:Math.round(ms/8.33),ms,fps:120,start:8.3,missed:0,slow:0,worstGap:8.3,worstWork:5.1}}};})();"""


async def test_meter(t):
    """Turned on, it measures each motion and the list can be copied"""
    p = await t.phone(extra=[FRAMES])
    await p.js("location.hash='#/settings'"); await p.wait(900)
    p.check(await p.has('.fmeter'), 'Frame meter is in Settings')
    p.check(await p.js("document.querySelector('[data-fm=toggle]').textContent") == 'Off', 'it is off to begin with')
    await p.js("document.querySelector('[data-fm=toggle]').click()"); await p.wait(400)
    await p.back_to_home()
    await p.lyrics()
    await p.tapsel("document.querySelector('.dock .now')", 1300)
    await p.tapsel(p.visible('.stage [data-s=mode]'), 1300)
    await p.pg.go_back(); await p.wait(900)
    await p.tapsel(p.visible('.stage [data-s=info]'), 1000)
    await p.pg.go_back(); await p.wait(900)
    await p.pg.go_back(); await p.wait(1200)
    await p.js("location.hash='#/settings'"); await p.wait(900)
    lines = await p.js("[...document.querySelectorAll('.fmeter .fmlist > div')].map(d=>d.textContent)")
    names = [l.split(':')[0] for l in lines]
    for n in ['Now Playing open', 'Lyrics open', 'Lyrics close', 'Info open', 'Info close', 'Now Playing close']:
        p.check(n in names, f'{n} was measured', names)
    p.check(all('then 120 fps at 120 Hz' in l and '| page' in l for l in lines), 'each line has the screen and the page numbers', lines[:2])
    await p.pg.context.grant_permissions(['clipboard-read', 'clipboard-write'])
    await p.js("document.querySelector('[data-fm=copy]').click()"); await p.wait(400)
    text = await p.js("navigator.clipboard.readText()")
    p.check(text.startswith('FolioPlayer ') and 'Now Playing open:' in text, 'Copy puts the report on the clipboard', text[:120])


STORAGE = """(()=>{window.Capacitor.Plugins.FolioStorage={usage:async()=>({total:367001600,cache:283115520,folders:[
  {path:'cache/',bytes:283115520},{path:'cache/WebView/Default/HTTP Cache/',bytes:270532608},{path:'app_webview/Default/IndexedDB/',bytes:8388608}]})};})();"""


async def test_storage(t):
    """Storage in Settings lists FolioPlayer's folders by size and copies them"""
    p = await t.phone(extra=[STORAGE])
    await p.js("location.hash='#/settings'"); await p.wait(900)
    p.check(await p.has('.fstore'), 'Storage is in Settings')
    await p.js("document.querySelector('[data-st=check]').click()"); await p.wait(500)
    lines = await p.js("[...document.querySelectorAll('.fstore .fmlist > div')].map(d=>d.textContent)")
    p.check(len(lines) == 3 and 'WebView cache' in lines[1], 'the folders are listed, largest first, with plain names', lines)
    p.check('350 MB in' in await p.js("document.querySelector('.fstore .m').textContent"), 'the total is shown')
    await p.pg.context.grant_permissions(['clipboard-read', 'clipboard-write'])
    await p.js("document.querySelector('[data-st=copy]').click()"); await p.wait(300)
    text = await p.js("navigator.clipboard.readText()")
    p.check('cache/WebView/Default/HTTP Cache' in text, 'Copy puts the list on the clipboard', text[:100])
