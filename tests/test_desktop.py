"""Computers: Now Playing, sharp text, the player modes, and the website"""


async def test_now_playing(t):
    """Now Playing opens and closes, and many quick opens leave nothing behind"""
    p = await t.desktop()
    await p.pg.click('.trk'); await p.wait(1200)
    await p.pg.click('.dock .now'); await p.wait(1500)
    p.check(await p.has('.stage'), 'Now Playing opens')
    await p.pg.click('.stage .top [data-s="close"]'); await p.wait(1200)
    p.check(not await p.has('.stage'), 'Close closes it')
    for k in range(4):
        await p.pg.click('.dock .now'); await p.wait(150 + k * 100)
        await p.pg.click('.stage .top [data-s="close"]'); await p.wait(100)
    await p.wait(1500)
    r = await p.js("({fliers:document.querySelectorAll('.flier').length, stages:document.querySelectorAll('.stage').length, cover:getComputedStyle(document.querySelector('.dock .now .cover')).visibility})")
    p.check(r == {'fliers': 0, 'stages': 0, 'cover': 'visible'}, 'opening and closing quickly leaves nothing behind', r)


async def test_sharp_text(t):
    """Ordinary screens use the hinted DM Sans; sharp screens keep the variable font"""
    p = await t.desktop(w=1366, h=768, dpr=1)
    p.check((await p.js("getComputedStyle(document.body).fontFamily")).startswith('"DM Sans Hinted"'), 'a 1080p-like screen uses hinted DM Sans')
    p.check(await p.js("getComputedStyle(document.querySelector('.shell')).willChange") == 'auto', 'no permanent layer over the whole app')
    q = await t.desktop(w=1366, h=768, dpr=2)
    q.check((await q.js("getComputedStyle(document.body).fontFamily")).startswith('"DM Sans"'), 'a sharp screen keeps the variable font')


async def test_modes(t):
    """Shuffle and repeat"""
    p = await t.desktop()
    await p.pg.click('[data-nav="library"]'); await p.wait(500)
    await p.pg.click('.trk >> nth=1'); await p.wait(700)
    Q = "(()=>{const p=window.__folio.player;return {q:p.queue.length,i:p.index,shuffle:p.shuffle,repeat:p.repeat}})()"
    await p.pg.click('.dock [data-p="shuffle"]'); await p.wait(300)
    r = await p.js(Q)
    p.check(r['shuffle'] and await p.js("document.querySelector('.dock [data-p=shuffle]').classList.contains('on')"), 'shuffle turns on', r)
    await p.pg.click('.dock [data-p="shuffle"]'); await p.wait(300)
    p.check(not (await p.js(Q))['shuffle'], 'and off')
    seen = []
    for _ in range(3):
        await p.pg.click('.dock [data-p="repeat"]'); await p.wait(200)
        seen.append((await p.js(Q))['repeat'])
    p.check(len(set(seen)) == 3, 'repeat cycles through its three modes', seen)


async def test_website(t):
    """The website shows the download page; ?app opens the player"""
    import lib
    ctx = await t.browser.new_context(viewport={'width': 1440, 'height': 900})
    pg = await ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    try:
        for path in ['/', '/settings?x=1']:
            await pg.goto('about:blank'); await pg.goto(lib.URL + path); await pg.wait_for_timeout(1200)
            t.report(await pg.evaluate("!!document.querySelector('.landing') && !document.querySelector('.shell')"), f'{path} shows the download page')
        await pg.goto('about:blank'); await pg.goto(lib.URL + '/?app'); await pg.wait_for_timeout(1200)
        t.report(await pg.evaluate("!!document.querySelector('.shell, [data-act=pick], .welcome')"), '/?app opens the player')
        t.report(not errs, 'no script errors', errs[:2])
    finally:
        await ctx.close()
