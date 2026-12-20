"""Panels on phones: Up next and Info"""

QUEUE = "!!document.querySelector('.modal.queue')"


async def test_up_next(t):
    """Up next opens with a swipe up and closes by a tap beside it or a hold and pull"""
    p = await t.phone()
    await p.tapsel("document.querySelector('.dock .now')", 1300)
    await p.swipe(200, 600, 200, 330, wait=800)
    p.check(await p.js(QUEUE), 'a swipe up on Now Playing opens Up next')
    await p.wait(300)
    await p.tap(200, 120); await p.wait(700)
    p.check(not await p.js(QUEUE), 'a tap beside it closes it')
    await p.swipe(200, 600, 200, 330, wait=900)
    await p.swipe(200, 150, 200, 450, hold=400, wait=900)
    p.check(not await p.js(QUEUE), 'hold and pull down on the empty space closes it')
    await p.swipe(200, 600, 200, 330, wait=900)
    q = await p.centre("document.querySelector('.modal.queue .panel')")
    await p.swipe(q[0], q[1], q[0], q[1] + 300, hold=400, wait=900)
    p.check(not await p.js(QUEUE), 'hold and pull down on the panel closes it')


async def test_info_sheet(t):
    """Info comes up from the bottom as a solid sheet; only the dimming fades"""
    p = await t.phone()
    await p.tapsel("document.querySelector('.dock .now')", 1300)
    await p.tapsel(p.visible('.stage [data-s=info]'))
    await p.wait(60)
    r = await p.js("""(()=>{const m=document.querySelector('.modal.info'), b=m?.querySelector('.panel'), s=m?.querySelector(':scope > .scrim');
      return m && {y: new DOMMatrix(getComputedStyle(b).transform).m42, panel: +getComputedStyle(b).opacity, modal: +getComputedStyle(m).opacity, scrim: !!s, scrimAnim: s ? s.getAnimations().length : 0}})()""")
    p.check(r and r['y'] > 20, 'it starts below its place and slides up', r)
    p.check(r and r['panel'] == 1 and r['modal'] == 1, 'the panel itself is solid while it moves', r)
    p.check(r and r['scrim'] and r['scrimAnim'] > 0, 'the dimming behind it fades on its own layer', r)
    await p.wait(800)
    p.check(await p.js("new DOMMatrix(getComputedStyle(document.querySelector('.modal.info .panel')).transform).m42") == 0, 'it lands in place')
    await p.pg.go_back(); await p.wait(700)
    p.check(not await p.has('.modal.info'), 'Back closes it')
