"""Now Playing on phones: opening and closing by tap, pull, Back and swipe"""

STATE = """(()=>({stage: !!document.querySelector('.stage'),
  dock: +getComputedStyle(document.querySelector('.dock')).opacity, dockVis: getComputedStyle(document.querySelector('.dock')).visibility,
  tabs: +getComputedStyle(document.querySelector('.sidebar')).opacity,
  under: document.querySelector('.shell > .body').style.visibility}))()"""


async def test_tap_open_and_back(t):
    """Tap the bar to open, Back to close"""
    p = await t.phone()
    await p.tapsel("document.querySelector('.dock .now')", 1200)
    s = await p.js(STATE)
    p.check(s['stage'], 'Now Playing is open')
    p.check(s['dock'] == 0 or s['dockVis'] == 'hidden', 'the bar is hidden under it', s)
    p.check(s['under'] == 'hidden', 'the page underneath is not drawn while covered', s)
    p.check(await p.js("getComputedStyle(document.querySelector('.stage')).transform") == 'none', 'it rests with no transform')
    await p.pg.go_back(); await p.wait(1000)
    s = await p.js(STATE)
    p.check(not s['stage'], 'Back closes it')
    p.check(s['dock'] == 1 and s['dockVis'] == 'visible' and s['tabs'] == 1, 'the bar and the tab bar are back', s)
    p.check(s['under'] == '', 'the page underneath is drawn again', s)


async def test_open_path(t):
    """The opening motion: the bar leaves first, the page is solid almost at once and rises evenly"""
    p = await t.phone()
    await p.js("document.querySelector('.dock .now').click()"); await p.wait(30)
    out = await p.js("""(()=>{
      const st=document.querySelector('.stage'), dock=document.querySelector('.dock');
      const as=[st,dock].map(e=>e.getAnimations()[0]); if(!as[0]||!as[1]) return null;
      const D=as[0].effect.getTiming().duration; as.forEach(a=>a.pause()); const o=[];
      for(let i=0;i<=10;i++){ as.forEach(a=>a.currentTime=D*i/10);
        o.push([new DOMMatrix(getComputedStyle(st).transform).m42, +getComputedStyle(st).opacity, +getComputedStyle(dock).opacity]); }
      as.forEach(a=>a.play()); return {o, easing: as[0].effect.getTiming().easing, frames: as[0].effect.getKeyframes().length};
    })()""")
    p.check(out is not None, 'opening runs as a browser animation on the compositor')
    if not out: return
    ys = [r[0] for r in out['o']]
    p.check(all(b <= a + 0.5 for a, b in zip(ys, ys[1:])), 'the page only rises, never back', ys)
    p.check(abs(ys[-1]) < 1, 'it ends in place', ys[-1])
    p.check(all(r[1] == 1 for r in out['o'][1:]), 'the page is solid after the first moment', [r[1] for r in out['o']])
    p.check(out['o'][2][2] == 0, 'the bar is gone early in the motion', [r[2] for r in out['o']])
    p.check(out['easing'].startswith('cubic-bezier') and out['frames'] <= 8, 'one easing curve and a few keyframes, no sampled steps', out)


async def test_pull(t):
    """Pulling the bar up: a short flick opens, pulling back down cancels, letting go after the page shows opens"""
    p = await t.phone()
    d = await p.centre("document.querySelector('.dock .now')")
    H = 915

    async def pull(path, slow=33):
        await p.touch('touchStart', d[0], d[1])
        for y in path:
            await p.touch('touchMove', d[0], y); await p.wait(slow)
        await p.touch('touchEnd', d[0], path[-1]); await p.wait(1000)

    await pull([d[1] - H * 0.08 * i / 10 for i in range(1, 11)])
    p.check(await p.has('.stage'), 'a short pull opens Now Playing')
    await p.pg.go_back(); await p.wait(900)
    up = [d[1] - H * 0.3 * i / 20 for i in range(1, 21)]
    down = [d[1] - H * 0.3 + H * 0.15 * i / 5 for i in range(1, 6)]
    await pull(up + down, 16)
    s = await p.js(STATE)
    p.check(not s['stage'] and s['dock'] == 1, 'pulling back down before letting go brings the bar back', s)
    await pull([d[1] - H * 0.45 * i / 30 for i in range(1, 31)])
    p.check(await p.has('.stage') and await p.js("getComputedStyle(document.querySelector('.stage')).transform") == 'none', 'letting go after the page has come out opens it fully')
    await p.tapsel(p.visible('.stage [data-s=info]'), 700)
    p.check(await p.has('.modal.info'), 'its buttons work right after')


async def test_swipe_down_closes(t):
    """A swipe down on Now Playing closes it"""
    p = await t.phone()
    await p.tapsel("document.querySelector('.dock .now')", 1200)
    c = await p.centre(p.visible('.stage .top .mid') + "||document.querySelector('.stage .top')")
    await p.swipe(c[0], c[1] + 20, c[0], c[1] + 420, steps=12, wait=1000)
    s = await p.js(STATE)
    p.check(not s['stage'], 'Now Playing closed')
    p.check(s['dock'] == 1, 'the bar is back', s)
