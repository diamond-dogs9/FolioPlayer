"""Menus: every menu button closes its menu when pressed again; More stays open until closed"""


async def test_more_toggles(t):
    """More in the bottom bar opens and closes on each press, even after another menu was used"""
    p = await t.phone()
    await p.tapsel("document.querySelector('.dock .now')", 1300)
    await p.js(f"{p.visible('.stage [data-s=more]')}?.click()"); await p.wait(400)
    await p.js("document.querySelector('.cmenu .cm-row')?.click()"); await p.wait(1200)
    await p.js("document.querySelectorAll('.modal').forEach(m=>m.remove())")
    await p.back_to_home()
    await p.js("location.hash='#/settings'"); await p.wait(900)
    for k in ['albums', 'artists', 'folders']:
        await p.pg.click(f'[data-navbar="{k}"]'); await p.wait(80)
    mo = await p.centre("document.querySelector('[data-navmore]')")
    p.check(mo is not None, 'More is in the bar')
    seen = []
    for _ in range(6):
        await p.tap(*mo); await p.wait(250)
        seen.append(await p.js("!!document.querySelector('.cmenu[data-from=navmore]')"))
    p.check(seen == [True, False] * 3, 'each press opens, then closes', seen)
    await p.tap(*mo); await p.wait(300); await p.tap(200, 300); await p.wait(300)
    p.check(await p.js("!!document.querySelector('.cmenu[data-from=navmore]')"), 'a tap elsewhere keeps More open')


async def test_now_playing_menu(t):
    """The ⋯ button in Now Playing toggles its menu"""
    p = await t.phone()
    await p.tapsel("document.querySelector('.dock .now')", 1300)
    m = await p.centre(p.visible('.stage [data-s=more]'))
    seen = []
    for _ in range(4):
        await p.tap(*m); await p.wait(350)
        seen.append(await p.js("document.querySelectorAll('.cmenu').length"))
    p.check(seen == [1, 0, 1, 0], 'each press opens, then closes', seen)


async def test_search_menu_place(t):
    """A held song in Search opens its menu below the song, never over the search box or the clock"""
    p = await t.phone()
    await p.back_to_home()
    await p.js("location.hash='#/library'"); await p.wait(900)
    await p.tapsel("document.querySelector('[data-msearch]')", 700)
    await p.js("(()=>{const i=document.querySelector('.msheet input');i.value='Song';i.dispatchEvent(new Event('input',{bubbles:true}))})()"); await p.wait(700)
    rows = await p.js("document.querySelectorAll('.msheet .sr-row').length")
    p.check(rows > 0, 'Search lists songs', rows)
    if not rows: return
    # a long press as the phone reports it: the finger stays down, then the browser sends contextmenu
    row = await p.centre("[...document.querySelectorAll('.msheet .sr-row')].pop()")
    await p.touch('touchStart', *row); await p.wait(600)
    await p.js("([x,y])=>document.elementFromPoint(x,y).dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:x,clientY:y}))", row)
    await p.touch('touchEnd', *row); await p.wait(500)
    r = await p.js("""(()=>{const m=document.querySelector('.cmenu');if(!m)return null;const r=m.getBoundingClientRect();
      const head=document.querySelector('.msheet .mtop')?.getBoundingClientRect();return {top:r.top,bottom:r.bottom,head:head?head.bottom:0,vh:innerHeight}})()""")
    p.check(r is not None, 'holding a song opens its menu')
    if r:
        p.check(r['top'] >= r['head'] and r['top'] >= 36, 'the menu stays below the search box and the clock', r)
        p.check(r['bottom'] <= r['vh'], 'and inside the screen', r)
