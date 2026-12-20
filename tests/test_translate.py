"""Translate on the phone (the on-device translator)"""

BTN = "[...document.querySelectorAll('.stage [data-s=tr]')].find(b=>b.offsetParent)"
CHIP = "[...document.querySelectorAll('.stage button')].find(b=>b.offsetParent&&b.textContent.trim()==={!r})"


async def test_first_press(t):
    """The first press translates, even when the language still has to download"""
    p = await t.phone(translate=True)
    await p.lyrics()
    await p.tapsel("document.querySelector('.dock .now')", 1300)
    await p.tapsel(p.visible('.stage [data-s=mode]'), 1500)
    await p.js(BTN + ".click()"); await p.wait(400)
    await p.js(CHIP.format('Indonesian') + "?.click()")
    await p.wait(2500)
    n = await p.js("[...document.querySelectorAll('.stage .ln')].filter(l=>l.textContent.includes('[id]')).length")
    p.check(n > 0, 'lines are translated once the language has downloaded, with no second press', n)


async def test_unpick_turns_off(t):
    """Unpicking the only language turns Translate off when there is nothing else to show"""
    p = await t.phone(translate=True)
    await p.lyrics("\n".join(f"[00:{i*3:02d}.00]I will never let you go tonight my love {i}" for i in range(19)))
    await p.tapsel("document.querySelector('.dock .now')", 1300)
    await p.tapsel(p.visible('.stage [data-s=mode]'), 1500)
    await p.js(BTN + ".click()"); await p.wait(600)
    on = await p.js(BTN + ".getAttribute('aria-pressed')")
    chosen = await p.js("[...document.querySelectorAll('.stage .imb')].filter(b=>b.offsetParent&&b.getAttribute('aria-pressed')==='true').map(b=>b.textContent.trim())")
    p.check(on == 'true' and chosen, 'Translate is on with a language picked', [on, chosen])
    lang = [c for c in chosen if c in ('English', 'Indonesian')]
    if lang:
        await p.js(CHIP.format(lang[0]) + ".click()"); await p.wait(400)
        p.check(await p.js(BTN + ".getAttribute('aria-pressed')") == 'false', 'unpicking it turns Translate off at once')


async def test_first_time_tip(t):
    """The first press of Translate says what to expect and what to do if nothing shows"""
    p = await t.phone(translate=True)
    await p.lyrics()
    await p.tapsel("document.querySelector('.dock .now')", 1300)
    await p.tapsel(p.visible('.stage [data-s=mode]'), 1500)
    await p.js(BTN + ".click()"); await p.wait(500)
    toasts = await p.js("[...document.querySelectorAll('.toast')].map(t=>t.textContent)")
    p.check(any('hold Translate to turn it off, then press it again' in x for x in toasts), 'a note explains what to do if nothing shows', toasts)
