"""ImConcert on the phone"""


async def test_concert(t):
    """ImConcert opens from Now Playing, sends the venue to the player and turns off on exit"""
    p = await t.phone()
    await p.tapsel("document.querySelector('.dock .now')", 1300)
    p.check(await p.js("[...document.querySelectorAll('.stage [data-s=concert]')].some(b=>b.offsetParent)"), 'the ImConcert button is there')
    await p.js(p.visible('.stage [data-s=concert]') + ".click()"); await p.wait(1800)
    p.check(await p.has('.concert'), 'ImConcert opens')
    await p.js("document.querySelector('.concert [data-venue=arena]')?.click()"); await p.wait(500)
    p.check(await p.js("(window.__eq||[]).slice(-1).map(x=>x.concert)[0]") == 'arena', 'choosing Arena tells the player')
    await p.js("document.querySelector('.concert [data-c=exit]')?.click()"); await p.wait(900)
    p.check(await p.js("(window.__eq||[]).slice(-1).map(x=>x.concert)[0]") in (None, False, ''), 'leaving turns it off')
