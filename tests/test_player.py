"""The phone's player, driven through the Android plugin"""

P = "window.__folio.player"


async def test_player(t):
    """Play, seek, pause, next and reopening the app"""
    p = await t.phone()
    p.check(await p.js(f"{P}.playing()"), 'album A plays')
    await p.js("(async()=>{const m=await import('/js/FolioEngine/player.js');m.seek(5)})()"); await p.wait(200)
    p.check(abs(await p.js(f"{P}.time()") - 5) < 0.5, 'seek moves the time', await p.js(f"{P}.time()"))
    await p.js("(async()=>{const m=await import('/js/FolioEngine/player.js');await m.pause()})()"); await p.wait(200)
    t1 = await p.js(f"{P}.time()"); await p.wait(500); t2 = await p.js(f"{P}.time()")
    p.check(not await p.js(f"{P}.playing()") and abs(t1 - t2) < 0.01, 'pause stops the clock')
    await p.js("(async()=>{const m=await import('/js/FolioEngine/player.js');await m.play()})()"); await p.wait(300)
    p.check(await p.js(f"{P}.playing()"), 'play resumes')
    await p.js("__np.next()"); await p.wait(300)
    p.check(await p.js(f"{P}.index") == 1, "the phone's own Next (notification) is followed")
    calls = await p.js("__np.calls.length")
    await p.pg.reload(); await p.wait(2500)
    after = await p.js(f"[__np.index, __np.playing, {P}.index, {P}.playing(), __np.calls.slice({calls}).map(c=>c[0])]")
    p.check(after[0] == after[2] == 1 and after[1] and after[3], 'reopening the app joins the song that plays', after)
