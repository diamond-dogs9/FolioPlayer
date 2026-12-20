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


async def test_download_notes(t):
    """A language that has to download says so with a note when it starts and when it ends, and shows its size growing"""
    p = await t.phone(translate=True)
    await p.lyrics()
    await p.tapsel("document.querySelector('.dock .now')", 1300)
    await p.tapsel(p.visible('.stage [data-s=mode]'), 1500)
    await p.js("localStorage.setItem('folio.trTip','1')")
    await p.js("window.__toasts=[];new MutationObserver(()=>{for(const t of document.querySelectorAll('.toast'))if(!__toasts.includes(t.textContent))__toasts.push(t.textContent)}).observe(document.body,{childList:true,subtree:true})")
    await p.js("window.__lbl=[];setInterval(()=>{const b=" + BTN + ";if(b)__lbl.push(b.textContent.trim())},100)")
    await p.js(BTN + ".click()"); await p.wait(400)
    await p.js(CHIP.format('Indonesian') + "?.click()")
    await p.wait(13000)   # later notes wait until the first has been up long enough to read
    toasts = await p.js('__toasts'); labels = await p.js('[...new Set(__lbl)]')
    p.check(any(x.startswith('Downloading') and 'for translation' in x for x in toasts), 'a note says the language is downloading', toasts)
    p.check(any('downloaded. Translating now' in x for x in toasts), 'a note says when it is done', toasts)
    p.check(not any('0%' in l for l in labels) and any('MB' in l or 'downloading' in l for l in labels), 'the button shows the download, not a stuck 0%', labels)
    before = len(toasts)
    await p.js(CHIP.format('Indonesian') + "?.click()"); await p.wait(300)
    await p.js(CHIP.format('Indonesian') + "?.click()"); await p.wait(1500)
    p.check(not any(x.startswith('Downloading') for x in (await p.js('__toasts'))[before:]), 'a language already on the phone says nothing')


async def test_no_reload_flash(t):
    """When a translation arrives, the lyrics change in place: no fading out of the whole column"""
    p = await t.phone(translate=True)
    await p.lyrics()
    await p.tapsel("document.querySelector('.dock .now')", 1300)
    await p.tapsel(p.visible('.stage [data-s=mode]'), 1500)
    await p.js("localStorage.setItem('folio.trTip','1')")
    await p.js("""window.__op=[];const col=document.querySelector('.stage .pane.sheet .lyrics .col');window.__list=col.querySelector('.list');
      (function f(){__op.push(+getComputedStyle(col).opacity);if(__op.length<240)requestAnimationFrame(f)})()""")
    await p.js(BTN + ".click()"); await p.wait(400)
    await p.js(CHIP.format('Indonesian') + "?.click()")
    await p.wait(3500)
    n = await p.js("[...document.querySelectorAll('.stage .ln')].filter(l=>l.textContent.includes('[id]')).length")
    p.check(n > 0, 'the translation arrived', n)
    p.check(min(await p.js('__op')) > 0.99, 'the lyrics never faded out', min(await p.js('__op')))
    p.check(await p.js("document.querySelector('.stage .pane.sheet .lyrics .list')===__list"), 'the same lines were kept and updated')
