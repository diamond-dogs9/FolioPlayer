"""The phone's library: choosing folders on the first run, leaving folders out, the reading banner"""
import asyncio
import lib

TITLES = "[...window.__folio.lib.tracks.values()].filter(t=>!t.hidden).map(t=>t.title).sort()"


async def first_run(t, slow=0):
    """The app up to the folder setup, with nothing scanned yet (slow: ms the phone takes per file read)"""
    ctx = await t.browser.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=2.6, is_mobile=True, has_touch=True)
    pg = await ctx.new_page()
    await pg.add_init_script(lib.MOCK); await pg.add_init_script(lib.SAFE)
    await pg.add_init_script("localStorage.setItem('folio.seenApk','9999999');localStorage.setItem('folio.installed','1');")
    await pg.route('**/_folio_art_/**', lambda r: r.fulfill(status=404, body=''))
    if slow:
        async def media(r):
            await asyncio.sleep(slow / 1000); await r.fulfill(status=404, body='')
        await pg.route('**/_folio_media_/**', media)
    p = lib.Page(pg, await ctx.new_cdp_session(pg), t.report)
    t.pages.append(p)
    await pg.goto(lib.URL + '/'); await p.wait(1500)
    await pg.click('[data-act="pick"]'); await p.wait(1200)
    return p


async def test_setup(t):
    """After allowing music access, the first run asks which folders hold music before reading anything"""
    p = await first_run(t)
    p.check(await p.has('[data-setupgo]'), 'the folder setup comes first')
    p.check(await p.js("window.__folio?.lib?.tracks?.size || 0") == 0, 'nothing is read yet')
    above = await p.js("(()=>{const b=document.querySelector('[data-setupgo]').getBoundingClientRect(),l=document.querySelector('.fsetup .flist').getBoundingClientRect();return b.bottom<=l.top})()")
    p.check(above, 'Continue sits above the folder list, so a long list cannot push it away')
    rows = await p.js("[...document.querySelectorAll('.fsetup .frow .fp')].map(e=>e.textContent)")
    p.check('Album B' in rows, 'the folders inside Music are shown', rows)
    await p.js("[...document.querySelectorAll('.fsetup .frow')].find(r=>r.querySelector('.fp').textContent==='Album B').querySelector('[data-exclude]').click()"); await p.wait(300)
    p.check(await p.js("[...document.querySelectorAll('.fsetup .frow')].find(r=>r.querySelector('.fp').textContent==='Album B').classList.contains('off')"), 'a folder can be left out')
    await p.pg.click('[data-setupgo]'); await p.wait(2500)
    titles = await p.js(TITLES)
    p.check(titles == ['Song 1', 'Song 2', 'Song 3'], 'only the songs of the folders kept are read', titles)


async def test_exclude_during_scan(t):
    """A folder left out while the library is still being read disappears once reading ends"""
    p = await first_run(t, slow=900)
    await p.pg.click('[data-setupgo]')
    await p.pg.wait_for_selector('.shell .main', timeout=5000)
    await p.js("location.hash='#/settings'")
    for _ in range(20):
        await p.wait(150)
        if await p.js("document.querySelectorAll('.main .frow').length"): break
    await p.js("[...document.querySelectorAll('.frow')].find(r=>r.querySelector('.fp')?.textContent==='Music')?.querySelector('[data-fopen]')?.click()"); await p.wait(200)
    if not await p.js("[...document.querySelectorAll('.main .frow .fp')].some(e=>e.textContent==='Album B')"):
        await p.js("[...document.querySelectorAll('.main .frow')].find(r=>r.querySelector('.fp')?.textContent==='Music')?.querySelector('[data-fopen]')?.click()"); await p.wait(200)
    btn = "[...document.querySelectorAll('.frow')].find(r=>r.querySelector('.fp')?.textContent==='Album B')?.querySelector('[data-exclude]')"
    scanning = await p.js("!document.querySelector('.scanbar')?.hidden")
    clicked = await p.js(f"(()=>{{const b={btn};if(!b)return false;b.click();return true}})()")
    p.check(clicked, 'the folder is in the list')
    p.check(scanning, 'it was left out while the library was still being read')
    await p.wait(12000)
    titles = await p.js(TITLES)
    p.check(titles == ['Song 1', 'Song 2', 'Song 3'], 'the songs of the folder left out are gone', titles)


async def test_banner(t):
    """While the library is read, a banner under the page title shows how far along it is in percent"""
    p = await first_run(t)
    await p.js("""window.__bar=[];new MutationObserver(()=>{const b=document.querySelector('.scanbar');if(b&&!b.hidden){const r=b.getBoundingClientRect(),h=document.querySelector('.vhead')?.getBoundingClientRect();__bar.push([r.top,h?h.bottom:0,b.querySelector('.pct')?.textContent||''])}}).observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true})""")
    await p.pg.click('[data-setupgo]'); await p.wait(2500)
    seen = await p.js('__bar')
    p.check(seen, 'the banner shows while reading')
    if seen:
        p.check(all(top >= head - 1 for top, head, _ in seen if head), 'it sits below the page title, clear of its buttons', seen[:3])
        p.check(any(pct.endswith('%') for *_, pct in seen), 'it shows a percentage', [x[2] for x in seen][:5])
