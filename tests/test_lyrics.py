"""Lyrics on phones: the sheet, scrolling by hand, song changes, and the light mode for small phones"""
import lib

IS_LYRICS = "document.querySelector('.stage')?.classList.contains('is-lyrics')"


async def open_lyrics(p):
    await p.lyrics()
    await p.tapsel("document.querySelector('.dock .now')", 1300)
    await p.tapsel(p.visible('.stage [data-s=mode]'), 1400)


async def test_sheet(t):
    """The Lyrics sheet opens over Now Playing and closes by its header or by hold and drag"""
    p = await t.phone()
    await open_lyrics(p)
    p.check(await p.js(IS_LYRICS), 'Lyrics opens')
    p.check(await p.js("getComputedStyle(document.querySelector('.stage .pane.sheet')).transform") in ('none', 'matrix(1, 0, 0, 1, 0, 0)'), 'the sheet rests in place')
    p.check(await p.js("document.querySelectorAll('.stage .lyrics .viewport .ln').length") >= 10, 'the lines are there')
    hb = await p.centre("document.querySelector('.stage .sheet .lhead')")
    await p.swipe(hb[0], hb[1], hb[0], hb[1] + 300, wait=900)
    p.check(not await p.js(IS_LYRICS), 'dragging the header down closes it')
    p.check(await p.js("document.querySelectorAll('.stage .pane').length") == 1, 'only Now Playing is left')
    await p.tapsel(p.visible('.stage [data-s=mode]'), 1300)
    vp = await p.centre("document.querySelector('.stage .sheet .viewport')")
    seeks = await p.js("__np.calls.filter(c=>c[0]==='seek').length")
    await p.swipe(vp[0], vp[1] - 100, vp[0], vp[1] + 250, hold=420, wait=900)
    p.check(not await p.js(IS_LYRICS), 'hold and drag down anywhere closes it')
    p.check(await p.js("__np.calls.filter(c=>c[0]==='seek').length") == seeks, 'and does not seek')


async def test_scroll_returns(t):
    """Lines scrolled by hand go back to the sung line 2 seconds after letting go"""
    p = await t.phone()
    await open_lyrics(p)
    vp = await p.centre("document.querySelector('.stage .pane.sheet .viewport')")
    await p.swipe(vp[0], vp[1] + 100, vp[0], vp[1] - 150, wait=300)
    READING = "document.querySelector('.stage .pane.sheet .viewport').classList.contains('reading')"
    p.check(await p.js(READING), 'scrolling lets the lines go free')
    await p.wait(1200)
    p.check(await p.js(READING), 'they stay free for a moment')
    await p.wait(1600)
    p.check(not await p.js(READING), 'and follow the song again after about 2 seconds')


async def test_song_change(t):
    """A song change under the sheet keeps it covered and Now Playing below shows the new song"""
    p = await t.phone()
    await open_lyrics(p)
    await p.js("""window.__op=[];(function f(){const ps=[...document.querySelectorAll('.stage .pane.sheet')];__op.push(Math.max(0,...ps.map(p=>+getComputedStyle(p).opacity)));if(__op.length<90)requestAnimationFrame(f)})()""")
    await p.js("(async()=>{const P=await import('/js/FolioEngine/player.js');P.next()})()")
    await p.wait(1800)
    p.check(min(await p.js('__op')) == 1, 'the sheet never fades out during the change')
    title = await p.js("window.__folio.player.current().title")
    await p.pg.go_back(); await p.wait(150)
    shown = await p.js("[...document.querySelectorAll('.stage .pane:not(.sheet):not(.out)')].map(x=>x.querySelector('h1')?.textContent.trim())")
    p.check(shown == [title], 'Now Playing underneath already shows the new song', [shown, title])


async def test_soft_focus(t):
    """Phones draw soft focus as a shadow and fade the edges with shades; small phones skip soft focus"""
    p = await t.phone()
    await open_lyrics(p)
    r = await p.js("""(()=>{const bl=document.querySelector('.stage .lyrics .ln > .bl'), vp=document.querySelector('.stage .lyrics .viewport');
      return {bl: !!bl, filter: bl ? getComputedStyle(bl).filter : null, shadow: bl ? getComputedStyle(bl).textShadow : null, shade: vp.classList.contains('shade'), mask: getComputedStyle(vp).maskImage || getComputedStyle(vp).webkitMaskImage}})()""")
    p.check(r['bl'] and r['filter'] == 'none' and r['shadow'] != 'none', 'the soft copy is a text shadow, not a blur filter', r)
    p.check(r['shade'] and r['mask'] in ('none', None), 'the edges fade with shades, not a mask', r)
    q = await t.phone(lite=True)
    await open_lyrics(q)
    r = await q.js("({lite: document.documentElement.classList.contains('lite'), bl: document.querySelectorAll('.stage .lyrics .ln > .bl').length, lines: document.querySelectorAll('.stage .lyrics .ln').length})")
    q.check(r['lite'] and r['bl'] == 0 and r['lines'] > 0, 'phones with 4 GB or less: light mode, no soft copies', r)


async def test_no_lyrics_centred(t):
    """A song without lyrics shows its message in the middle of the lyrics area"""
    p = await t.phone()
    await p.tapsel("document.querySelector('.dock .now')", 1300)
    await p.tapsel(p.visible('.stage [data-s=mode]'), 1400)
    r = await p.js("""(()=>{const n=document.querySelector('.stage .pane.sheet .lyrics .none');if(!n)return null;
      const h=n.querySelector('h2').getBoundingClientRect(), c=n.getBoundingClientRect();
      return {mid: Math.abs((h.left+h.right)/2-(c.left+c.right)/2), align: getComputedStyle(n).textAlign, top: h.top-c.top, bottom: c.bottom-h.bottom}})()""")
    p.check(r is not None, 'the message shows')
    if r:
        p.check(r['mid'] < 2 and r['align'] == 'center', 'it is centred across', r)
        p.check(r['top'] > 20, 'and sits away from the top, in the middle', r)
