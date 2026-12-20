"""Touch: taps right after a swipe, and no hover left behind on touch screens"""


async def test_tap_after_swipe(t):
    """A tap soon after a swipe still presses the button (the browser drops such taps on its own)"""
    p = await t.phone()
    await p.tapsel("document.querySelector('.dock .now')", 1300)
    await p.js("window.__c=0;document.addEventListener('click',()=>__c++,true)")
    m = await p.centre(p.visible('.stage [data-s=info]'))
    for gap in (30, 200, 800):
        for sx, sy, ex, ey, label in [(300, 500, 100, 500, 'sideways'), (200, 600, 200, 350, 'up')]:
            await p.js("document.querySelectorAll('.modal').forEach(m=>m.remove())")
            await p.swipe(sx, sy, ex, ey, wait=gap)
            await p.js("document.querySelectorAll('.modal').forEach(m=>m.remove())")
            c0 = await p.js('__c')
            await p.tap(*m); await p.wait(350)
            p.check(await p.js('__c') - c0 == 1 and await p.has('.modal.info'), f'tap {gap} ms after a {label} swipe opens Info once')
            await p.js("document.querySelectorAll('.modal').forEach(m=>m.remove())")
            while await p.layer() > 1:
                await p.pg.go_back(); await p.wait(500)


async def test_no_hover_on_touch(t):
    """Touch screens have no :hover rules, so a tapped button does not stay lit"""
    p = await t.phone()
    n = await p.js("(()=>{let n=0;const w=l=>{for(const r of l.cssRules){if(r.cssRules&&!(r instanceof CSSStyleRule)){w(r);continue}if(r.selectorText?.includes(':hover'))n++}};for(const s of document.styleSheets){try{w(s)}catch{}}return n})()")
    p.check(n == 0, 'no :hover rules left', n)
    kept = await p.js("(()=>{let f=false;const w=l=>{for(const r of l.cssRules){if(r.cssRules&&!(r instanceof CSSStyleRule)){w(r);continue}if(r.selectorText==='.n.on, .nmore.open')f=true}};for(const s of document.styleSheets){try{w(s)}catch{}}return f})()")
    p.check(kept, 'the rest of a mixed rule is kept')
