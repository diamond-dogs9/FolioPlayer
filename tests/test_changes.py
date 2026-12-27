"""Notes that keep up, closing a song, Up next with played songs, the plain duration bar, order, tag search"""
import json
import lib

NOTE = "document.querySelector('.toast span')?.textContent || ''"


async def test_notes(t):
    """A note answers the press at once, however fast, and background news waits its turn"""
    p = await t.phone()
    await p.tapsel("document.querySelector('.dock .now')", 900)
    btn = "document.querySelector('.stage .pane:not(.out) [data-s=repeat]')"
    seen = await p.js(f"""(async()=>{{const out=[];for(let i=0;i<5;i++){{{btn}.click();await new Promise(r=>requestAnimationFrame(r));out.push([window.__folio.player.repeat,{NOTE},document.querySelectorAll('.toast').length]);await new Promise(r=>setTimeout(r,60))}}return out}})()""")
    want = {'off': 'Repeat off', 'all': 'Repeat all', 'one': 'Repeat this song'}
    p.check(all(want[r] == n and c == 1 for r, n, c in seen), 'five quick presses: the note always says the mode that is on now', seen)
    await p.js("document.querySelector('.stage .pane:not(.out) [data-s=shuffle]').click()"); await p.wait(30)
    p.check(await p.js(NOTE) == 'Shuffle on', 'another button takes the note over at once', await p.js(NOTE))
    mid = await p.js("(async()=>{const out=[];const at=()=>{const r=document.querySelector('.toast').getBoundingClientRect();out.push([document.querySelector('.toast').textContent,Math.round(r.left+r.width/2-innerWidth/2),Math.round(r.bottom)])};at();for(let i=0;i<3;i++){document.querySelector('.stage .pane:not(.out) [data-s=repeat]').click();await new Promise(r=>requestAnimationFrame(r));at()}return out})()")
    p.check(all(m[1] == 0 and m[2] == mid[0][2] for m in mid), 'a new text never moves the note: centred, at the same height', mid)
    await p.wait(1700)
    p.check(not await p.has('.toast'), 'and it leaves after about a second')


async def test_concert_note(t):
    """The note that ImConcert stays on gives way to the next press"""
    p = await t.phone()
    await p.js("document.querySelector('.dock .now').click()"); await p.wait(900)
    await p.js("document.querySelector('.stage [data-s=concert]').click()"); await p.wait(900)
    await p.pg.go_back(); await p.wait(900)
    p.check((await p.js(NOTE)).startswith('ImConcert on'), 'leaving ImConcert says that it stays on', await p.js(NOTE))
    await p.js("document.querySelector('.stage .pane:not(.out) [data-s=repeat]').click()"); await p.wait(30)
    p.check((await p.js(NOTE)).startswith('Repeat'), 'a press replaces it at once', await p.js(NOTE))


async def test_close(t):
    """Phones: pulling the bar down closes the song, a small pull does not, and Undo brings it back"""
    p = await t.phone()
    x, y = await p.centre("document.querySelector('.dock .now')")
    await p.swipe(x, y, x, y + 20, steps=10, wait=700)
    p.check(await p.js("!!window.__folio.player.current()&&getComputedStyle(document.querySelector('.dock')).opacity") == '1', 'a small pull lets the bar come back')
    await p.js("(async()=>{const m=await import('/js/FolioEngine/player.js');m.seek(42)})()"); await p.wait(200)
    before = await p.js("[window.__folio.player.queue.length, window.__folio.player.current().title]")
    await p.swipe(x, y, x, y + 70, wait=900)
    p.check(await p.js("!window.__folio.player.current() && !window.__folio.player.playing()"), 'a full pull stops the music and closes the song')
    p.check(await p.js("getComputedStyle(document.querySelector('.dock')).display") == 'none', 'the bar is gone')
    await p.js("document.querySelector('.toast button').click()"); await p.wait(900)
    after = await p.js("[window.__folio.player.queue.length, window.__folio.player.current()?.title]")
    p.check(after == before and 41 < await p.js("window.__folio.player.time()") < 46, 'Undo brings back the queue, the song and the moment', (before, after, await p.js("window.__folio.player.time()")))
    p.check(await p.js("getComputedStyle(document.querySelector('.dock')).display") != 'none' and before[1] in await p.js("document.querySelector('.dock .txt').textContent"), 'and the bar')
    await p.swipe(x, y, x, y - 500, wait=900)
    p.check(await p.has('.stage'), 'pulling up still opens Now Playing')


QUEUE = "[...document.querySelectorAll('.q .qi')].map(q=>[q.querySelector('.tt span').textContent, q.classList.contains('now')?'now':q.classList.contains('dim')?'dim':'lit'])"


async def test_queue(t):
    """Up next keeps played songs above, dimmed; the song playing and the one after it are lit"""
    p = await t.phone()
    await p.js("(async()=>{const m=await import('/js/FolioEngine/player.js');const s=[...window.__folio.lib.tracks.values()].sort((a,b)=>a.title<b.title?-1:1);await m.playQueue(s.map(x=>x.id),0)})()"); await p.wait(500)
    await p.js("document.querySelector('.dock .now').click()"); await p.wait(800)
    await p.js("document.querySelector('.stage .pane [data-s=queue]').click()"); await p.wait(900)
    S = [f'Song {i}' for i in range(1, 6)]
    q = await p.js(QUEUE)
    p.check(q == [[S[0], 'now'], [S[1], 'lit'], [S[2], 'dim'], [S[3], 'dim'], [S[4], 'dim']], 'on song 1: 2 is lit, 3 to 5 are dimmed', q)
    await p.js("(async()=>{const m=await import('/js/FolioEngine/player.js');await m.jumpTo(2)})()"); await p.wait(700)
    q = await p.js(QUEUE)
    p.check(q == [[S[0], 'dim'], [S[1], 'dim'], [S[2], 'now'], [S[3], 'lit'], [S[4], 'dim']], 'on song 3: 4 is lit; 1, 2 and 5 are dimmed and none is gone', q)
    await p.js("(async()=>{const m=await import('/js/FolioEngine/player.js');await m.jumpTo(4)})()"); await p.wait(700)
    q = await p.js(QUEUE)
    p.check([x[1] for x in q] == ['dim'] * 4 + ['now'], 'on the last song everything above is still there', q)
    await p.js("document.querySelector('.q [data-go=\"1\"]').click()"); await p.wait(500)
    p.check(await p.js("window.__folio.player.current().title") == S[1], 'a played song can be pressed to go back to it')


async def test_duration(t):
    """Settings › Theme › Duration: a plain bar in place of the waveform, which seeks"""
    p = await t.phone()
    where = "['.art','h1','.sub','.tags','.wave,.np .sbar','.np-times','.ctrls','.np-actions'].map(s=>{const r=document.querySelector('.stage .np '+s).getBoundingClientRect();return [s,Math.round(r.top),Math.round(r.bottom)]})"
    await p.js("document.querySelector('.dock .now').click()"); await p.wait(1000)
    wave = await p.js(where)
    await p.js("history.back()"); await p.wait(900)
    await p.js("location.hash='#/settings'"); await p.wait(700)
    await p.js("document.querySelector('[data-dur=bar]').click()"); await p.wait(200)
    await p.js("document.querySelector('.dock .now').click()"); await p.wait(1000)
    p.check(await p.has('.np .sbar') and not await p.has('.stage .wave'), 'Now Playing shows the bar, not the waveform')
    bar = await p.js(where)
    p.check(bar == wave, 'nothing else moves by a pixel', (wave, bar))
    y = await p.js("(()=>{const r=s=>document.querySelector('.stage .np '+s).getBoundingClientRect(),b=r('.sbar .bar');return [b.top-r('.tags').bottom,r('.np-times').top-b.bottom,b.height,b.width]})()")
    p.check(abs(y[0] - y[1]) <= 1 and y[2] >= 3 and y[3] > 300, 'and the bar is midway between the tags and the times', y)
    r = await p.js("(()=>{const r=document.querySelector('.np .sbar').getBoundingClientRect();return [r.left,r.top+r.height/2,r.width]})()")
    await p.swipe(r[0] + r[2] * .2, r[1], r[0] + r[2] * .75, r[1], wait=500)
    now = await p.js("window.__folio.player.time()")
    p.check(140 < now < 160, 'sliding along it seeks', now)
    f = await p.js("new DOMMatrix(getComputedStyle(document.querySelector('.np .sbar .bar i')).transform).a")
    p.check(abs(f - now / 200) < .03, 'and it shows where the song is', (f, now / 200))
    await p.js("document.querySelector('.stage .pane [data-s=mode]').click()"); await p.wait(1000)
    p.check(await p.has('.lyrics-foot .sbar') and not await p.has('.lyrics-foot .wave'), 'Lyrics too')


async def test_skip_fade(t):
    """Next: the old song fades out and the new one in, while the buttons stay and keep working"""
    for kind in ('phone', 'desktop'):
        p = await (t.phone() if kind == 'phone' else t.desktop())
        if kind == 'desktop':
            await p.js("(async()=>{const m=await import('/js/FolioEngine/player.js');await m.playQueue([...window.__folio.lib.tracks.keys()],0)})()"); await p.wait(900)
        await p.js("document.querySelector('.dock .now').click()"); await p.wait(1300)
        r = await p.js("""(async()=>{const nx=()=>[...document.querySelectorAll('.stage .pane:not(.out) [data-s=next]')].pop();const o=x=>x?+getComputedStyle(x).opacity:-1;const out=[];const t0=performance.now();nx().click();
          while(performance.now()-t0<1100){await new Promise(r=>requestAnimationFrame(r));const a=document.querySelector('.stage .pane.out h1'),b=document.querySelector('.stage .pane:not(.out) h1');out.push([Math.round(performance.now()-t0),a?o(a):-1,o(b),b.textContent])}return out})()""")
        fading = [x for x in r if 0 <= x[1] < 1]; rising = [x for x in r if 0 < x[2] < 1]
        p.check(fading and rising, f'{kind}: the title fades out, then in', r[::6])
        p.check(r[-1][2] == 1 and r[-1][1] == -1, f'{kind}: it ends fully shown', r[-1])
        i0 = await p.js("window.__folio.player.index")
        await p.js("(async()=>{for(let i=0;i<2;i++){[...document.querySelectorAll('.stage .pane:not(.out) [data-s=prev]')].pop().click();await new Promise(r=>setTimeout(r,40))}})()"); await p.wait(1200)
        same = await p.js("[document.querySelector('.stage h1').textContent===window.__folio.player.current().title, document.querySelectorAll('.stage .pane').length]")
        p.check(same[0] and same[1] <= 2, f'{kind}: quick presses end on the right song', (i0, same))


async def test_order(t):
    """Library is in alphabetical order by title: letters, then other scripts, then numbers"""
    p = await t.desktop()
    r = await p.js("""(async()=>{const {byName}=await import('/js/FolioEngine/library.js');return ['99 Problems','夜に駆ける','zebra','(Everything) Blue','Éclair','apple','Banana','…Ready','7 Years','10 Days'].sort(byName)})()""")
    p.check(r == ['apple', 'Banana', 'Éclair', '(Everything) Blue', '…Ready', 'zebra', '夜に駆ける', '7 Years', '10 Days', '99 Problems'], 'the order', r)
    await p.js("location.hash='#/library'"); await p.wait(700)
    r = await p.js("[...document.querySelectorAll('.main .trk')].map(r=>[r.querySelector('.no').textContent, r.querySelector('.tt span').textContent])")
    p.check(r == [['01', 'Morning'], ['02', 'Night'], ['03', 'Noon']], 'the list follows it, and the numbers only count', r)


ITUNES = {"resultCount": 3, "results": [
    {"kind": "song", "trackName": "Morning", "artistName": "Real Artist", "collectionName": "Real Album", "releaseDate": "2021-05-01T12:00:00Z", "trackNumber": 4, "discNumber": 1, "discCount": 1, "trackTimeMillis": 60000, "artworkUrl100": "https://is1-ssl.mzstatic.com/image/x/100x100bb.jpg"},
    {"kind": "song", "trackName": "Morning (Karaoke Version)", "artistName": "Real Artist", "collectionName": "Karaoke Hits", "releaseDate": "2019-05-01T12:00:00Z", "trackNumber": 1, "discNumber": 1, "discCount": 1, "trackTimeMillis": 61000},
    {"kind": "song", "trackName": "Something Else", "artistName": "Nobody", "collectionName": "Wrong", "releaseDate": "2019-05-01T12:00:00Z", "trackNumber": 1, "discNumber": 1, "discCount": 1, "trackTimeMillis": 60000}]}
MB = {"recordings": [{"score": 100, "title": "Morning", "length": 60500, "artist-credit": [{"name": "Real Artist"}], "releases": [{"id": "r1", "title": "Real Album", "date": "2021-05-01", "release-group": {"id": "g1"}, "media": [{"position": 1, "track": [{"number": "4"}]}]}]}]}


async def test_tag_search(t):
    """Find tags asks several catalogues, merges the same album, puts the best first and leaves out the rest"""
    p = await t.desktop()
    cors = {'access-control-allow-origin': '*'}; busy = [0]
    async def mb(r):
        busy[0] += 1
        if busy[0] == 1: await r.fulfill(status=503, body='{}', headers=cors); return     # busy the first time, as it often is
        await r.fulfill(status=200, content_type='application/json', body=json.dumps(MB), headers=cors)
    async def itunes(r): await r.fulfill(status=200, content_type='application/json', body=json.dumps(ITUNES), headers=cors)
    async def art(r): await r.fulfill(status=200, content_type='image/jpeg', body=(lib.pathlib.Path(__file__).parent / 'media' / 'cover.jpg').read_bytes(), headers=cors)
    await p.pg.route('https://itunes.apple.com/**', itunes); await p.pg.route('https://musicbrainz.org/**', mb); await p.pg.route('https://*.mzstatic.com/**', art)
    await p.pg.click('.main .trk:has-text("Morning")', button='right'); await p.wait(300)
    await p.pg.click('.cm-row:has-text("Edit tags")'); await p.wait(500)
    await p.pg.fill('[data-tag="artist"]', 'Real Artist')
    await p.pg.click('[data-tfind]'); await p.wait(700)
    p.check('Real Album' in await p.js("document.querySelector('[data-tresults]').textContent"), 'the first answer shows without waiting for the slow one')
    await p.wait(3500)
    r = await p.js("[...document.querySelectorAll('.tres')].map(b=>b.textContent)")
    p.check('Real Album' in r[0] and 'Best match' in r[0] and 'iTunes + MusicBrainz' in r[0], 'the same album from two places is one answer, marked best', r)
    p.check(not any('Wrong' in x for x in r), 'songs that do not fit are left out', r)
    await p.pg.click('.tres'); await p.wait(900)
    v = await p.js("Object.fromEntries([...document.querySelectorAll('[data-tag]')].map(i=>[i.dataset.tag,i.value]))")
    p.check(v['album'] == 'Real Album' and v['year'] == '2021' and v['track'] == '4', 'Use fills the fields', v)
    await p.pg.click('[data-tsave]'); await p.wait(900)
    p.check(await p.js("[...document.querySelectorAll('.main .trk')].find(r=>r.textContent.includes('Morning')).textContent.includes('Real Artist')"), 'and the library shows them')


async def test_artist(t):
    """The artist's picture is square like every other cover"""
    p = await t.desktop()
    for u in ('https://musicbrainz.org/**', 'https://www.theaudiodb.com/**', 'https://*.wikipedia.org/**'): await p.pg.route(u, lambda r: r.fulfill(status=404, body='{}', headers={'access-control-allow-origin': '*'}))
    await p.js("location.hash='#/artist/'+encodeURIComponent(window.__folio.lib.artists[0].name)"); await p.wait(900)
    r = await p.js("(()=>{const c=document.querySelector('.hero.artist .hart .cover'),r=c.getBoundingClientRect();return [parseFloat(getComputedStyle(c).borderRadius),r.width,r.height]})()")
    p.check(r[0] <= 20 and abs(r[1] - r[2]) < 1, 'square, with the usual small corners', r)


async def test_same_name(t):
    """Two artists with one name: the albums in the library decide whose text and photo are shown"""
    p = await t.desktop()
    cors = {'access-control-allow-origin': '*'}; asked = []
    async def mb(r):
        u = r.request.url
        if '/artist/?' in u: b = {"artists": [{"id": "metal", "name": "Tulus", "score": 100}, {"id": "singer", "name": "Tulus", "score": 95}]}
        elif '/release/?' in u: b = {"releases": [{"title": "Monokrom", "artist-credit": [{"name": "Tulus", "artist": {"id": "singer", "name": "Tulus"}}]}]}
        else: b = {"relations": []}
        await r.fulfill(status=200, content_type='application/json', body=json.dumps(b), headers=cors)
    async def adb(r):
        asked.append(r.request.url.split('i=')[-1])
        await r.fulfill(status=200, content_type='application/json', body=json.dumps({"artists": [{"strArtistThumb": "https://r2.theaudiodb.com/images/media/artist/thumb/x.jpg"}]}), headers=cors)
    await p.pg.route('https://musicbrainz.org/**', mb); await p.pg.route('https://www.theaudiodb.com/**', adb)
    r = await p.js("(async()=>{const m=await import('/js/FolioEngine/online.js');const i=await m.artistInfo('Tulus',{albums:['Monokrom']});return [i.mbid,i.photoUrl]})()")
    p.check(r[0] == 'singer' and asked == ['singer'] and r[1].endswith('x.jpg'), 'the singer with that album, not the band', (r, asked))


async def test_tag_editor_page(t):
    """Phones: the tag editor fills the screen and slides like Lyrics; computers keep the panel. Buttons stay on one line"""
    p = await t.phone()
    await p.js("location.hash='#/library'"); await p.wait(900)
    await p.js("(()=>{const r=document.querySelector('.main .trk'),b=r.getBoundingClientRect();r.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:100,clientY:b.top+10}))})()"); await p.wait(400)
    await p.pg.click('.cm-row:has-text("Edit tags")'); await p.wait(900)
    box = "(()=>{const r=document.querySelector('.tagpanel .panel').getBoundingClientRect();return [r.left,r.top,r.width,r.height,innerWidth,innerHeight]})()"
    b = await p.js(box)
    p.check(b[:2] == [0, 0] and b[2:4] == b[4:], 'it covers the whole screen', b)
    f = await p.js("(()=>{const r=document.querySelector('.tagpanel [data-tsave]').getBoundingClientRect();return r.bottom<=innerHeight&&r.top>innerHeight*.8})()")
    p.check(f, 'Save is at the bottom, on the screen')
    x, y = await p.centre("document.querySelector('.tagpanel .thead h2')")
    await p.swipe(x, y, x, y + 300, wait=900)
    p.check(not await p.has('.tagpanel'), 'pulling its title down closes it')
    await p.js("document.querySelector('.dock .now').click()"); await p.wait(900)
    await p.js("document.querySelector('.stage .pane [data-s=mode]').click()"); await p.wait(900)
    await p.js("(document.querySelector('.stage .pane.sheet [data-s=find]')||{click(){}}).click()"); await p.wait(900)
    if await p.has('.modal.find .foot'):
        h = await p.js("[...document.querySelectorAll('.modal.find .foot button')].map(b=>b.getBoundingClientRect().height)")
        w = await p.js("(()=>{const f=document.querySelector('.modal.find .foot');return f.scrollWidth<=f.clientWidth+1})()")
        p.check(w and max(h) < 60 and max(h) - min(h) < 2, 'the buttons under Find lyrics fit on one line', (h, w))


async def test_short_texts(t):
    """Notes and guides stay short enough to read at a glance"""
    p = await t.phone()
    src = await p.js("fetch('/js/app.js').then(r=>r.text())")
    import re
    notes = [re.sub(r'\$\{.*?\}', '', m[1]) for m in re.finditer(r"toast\((?:[^'`,;]*? )?['`]([^'`]+)['`]", src)]
    long = [n for n in notes if len(n) > 60]
    p.check(len(notes) > 40 and not long, 'no note is longer than 60 characters', long)
    await p.js("location.hash='#/settings'"); await p.wait(900)
    await p.js("document.querySelectorAll('[data-emodt][aria-expanded=false]').forEach(b=>b.click())"); await p.wait(700)
    long = await p.js("[...document.querySelectorAll('.settings .set .m')].map(m=>m.textContent.trim()).filter(x=>x.length>90)")
    p.check(not long, 'and no explanation in Settings longer than 90', long)
