"""The songs' own files: writing tags, covers and lyrics into them, waiting for a playing song, deleting"""
import asyncio, base64, io, json, pathlib, re
import mutagen
import lib

MEDIA = pathlib.Path(__file__).resolve().parent / 'media'
b64 = lambda b: base64.b64encode(b).decode()
LRC = '[00:00.10]夜を越えて\n[00:01.00]Second line é'

PLAN = """async ({name, data, cover, steps}) => {
  const {planTags} = await import('/js/FolioEngine/tagwrite.js');
  const bin = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const sound = async b => { const a = await new OfflineAudioContext(1, 1, 22050).decodeAudioData(b.slice(0)); return [...a.getChannelData(0)]; };
  const pic = {mime: 'image/jpeg', data: bin(cover), width: 200, height: 200};
  let cur = bin(data), out = []; const first = await sound(cur.buffer);
  for (const [fields, withCover] of steps) {
    const f = new File([cur], name);
    let lay;
    try { lay = await planTags(f, fields, withCover ? pic : null); } catch (e) { out.push({err: e.message}); break; }
    cur = new Uint8Array(await lay.slice().arrayBuffer());
    const s = await sound(cur.buffer);
    let bad = Math.abs(s.length - first.length) > 0 ? -1 : 0;
    for (let i = 0; bad >= 0 && i < s.length; i++) if (s[i] !== first[i]) bad++;
    const same = new Uint8Array(await lay.blob().arrayBuffer());
    let t = ''; for (let i = 0; i < cur.length; i += 32768) t += String.fromCharCode(...cur.subarray(i, i + 32768));
    out.push({data: btoa(t), bad, inPlace: lay.inPlace, blob: same.length === cur.length && same.every((x, i) => x === cur[i])});
  }
  return out;
}"""


def tags(name, data):
    """What an independent tag library (mutagen) finds in the file"""
    m = mutagen.File(io.BytesIO(data), easy=False) if not name.endswith('.wav') else mutagen.wave.WAVE(io.BytesIO(data))
    t = m.tags
    one = lambda v: str(v[0] if isinstance(v, list) else v)
    if name.endswith(('.mp3', '.wav')):
        g = lambda k: one(t[k].text) if k in t else ''
        return dict(title=g('TIT2'), artist=g('TPE1'), year=g('TDRC'), track=g('TRCK'), lyrics=(t.getall('USLT') or [None])[0] and t.getall('USLT')[0].text or '', cover=(t.getall('APIC') or [None])[0] and t.getall('APIC')[0].data, custom=one(t['TXXX:custom'].text) if 'TXXX:custom' in t else '')
    if name.endswith('.m4a'):
        g = lambda k: one(t.get(k, ['']))
        return dict(title=g('\xa9nam'), artist=g('\xa9ART'), year=g('\xa9day'), track='%d/%d' % t['trkn'][0], lyrics=g('\xa9lyr'), cover=bytes(t['covr'][0]) if 'covr' in t else None, custom='')
    g = lambda k: one(t.get(k, ['']))
    pic = m.pictures[0].data if getattr(m, 'pictures', None) else mutagen.flac.Picture(base64.b64decode(t['metadata_block_picture'][0])).data if 'metadata_block_picture' in t else None
    return dict(title=g('title'), artist=g('artist'), year=g('date'), track=g('tracknumber'), lyrics=g('lyrics'), cover=pic, custom=g('custom'))


async def test_writer(t):
    """Tags, lyrics and covers go into every format, other tags stay, and the sound stays identical"""
    p = await t.desktop()
    cover = (MEDIA / 'cover.jpg').read_bytes()
    steps = [[{'title': '新しい Title é', 'artist': 'A, B', 'year': '2024', 'track': 5}, False], [{'lyrics': LRC}, False], [{'title': 'Again'}, True], [{'lyrics': ''}, False]]
    for f in sorted(MEDIA.iterdir()):
        if f.suffix == '.jpg' or f.name == 'frag.m4a': continue
        out = await p.js(PLAN, dict(name=f.name, data=b64(f.read_bytes()), cover=b64(cover), steps=steps))
        if any('err' in x for x in out) or len(out) != 4: p.check(False, f'{f.name}: written', out[-1].get('err')); continue
        r = [tags(f.name, base64.b64decode(x['data'])) for x in out]
        p.check(r[0]['title'] == '新しい Title é' and r[0]['artist'] == 'A, B' and r[0]['year'] == '2024' and r[0]['track'].startswith('5'), f'{f.name}: title, artist, year and track', r[0])
        p.check(r[1]['lyrics'].replace('\r', '') == LRC and r[1]['title'] == '新しい Title é', f'{f.name}: lyrics', r[1])
        p.check(r[2]['cover'] == cover and r[2]['title'] == 'Again' and r[2]['lyrics'], f'{f.name}: cover')
        p.check(not r[3]['lyrics'] and r[3]['cover'] == cover, f'{f.name}: lyrics taken out again')
        if f.name.startswith(('plain', 'cover', 'v2', 'a.o')): p.check(r[3]['custom'] == 'keepme', f'{f.name}: a tag Folio does not know stays', r[3]['custom'])
        if f.name.startswith(('plain', 'fast')): p.check(r[0]['track'] == '5/12', f'{f.name}: the number of tracks stays', r[0]['track'])
        p.check(all(x['bad'] == 0 for x in out), f'{f.name}: every sample of the sound is the same', [x['bad'] for x in out])
        p.check(all(x['blob'] for x in out), f'{f.name}: what is checked is what is written')
    out = await p.js(PLAN, dict(name='frag.m4a', data=b64((MEDIA / 'frag.m4a').read_bytes()), cover=b64(cover), steps=steps[:1]))
    p.check('fragments' in out[0].get('err', ''), 'a file that cannot be changed safely is refused', out)


# A real folder with real handles: the browser's private file system behaves like a folder on disk
FOLDER = """async files => {
  const root = await navigator.storage.getDirectory();
  for await (const n of root.keys()) await root.removeEntry(n, {recursive: true});
  for (const [name, data] of files) { const h = await root.getFileHandle(name, {create: true}), w = await h.createWritable(); await w.write(Uint8Array.from(atob(data), c => c.charCodeAt(0))); await w.close(); }
  window.__folio.lib.dedupe = false;   // the test files are one song in many formats
  const {setRoot, scanRoot} = await import('/js/FolioEngine/library.js');
  await setRoot(root); await scanRoot();
  window.__folio.renderShell();
  return window.__folio.lib.songs.map(t => t.title);
}"""
READ = """async name => { const r = await navigator.storage.getDirectory(); try { const f = await (await r.getFileHandle(name)).getFile(); const b = new Uint8Array(await f.arrayBuffer()); let t = ''; for (let i = 0; i < b.length; i += 32768) t += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(t); } catch { return null; } }"""


async def folder(t, names):
    p = await t.desktop()
    for x in await p.js("[...window.__folio.lib.tracks.keys()]"): await p.js("id=>window.__folio.lib.tracks.delete(id)", x)
    await p.js(FOLDER, [[n + '.' + src.split('.')[1], b64((MEDIA / src).read_bytes())] for n, src in names]); await p.wait(700)
    await p.js("document.querySelectorAll('.toast').forEach(x=>x.remove())")
    return p


async def edit(p, name, fields):
    await p.js("name=>{const r=[...document.querySelectorAll('.main .trk')].find(r=>window.__folio.lib.tracks.get(r.dataset.id).name===name).getBoundingClientRect();window.__at=[r.left+60,r.top+r.height/2]}", name)
    x, y = await p.js('__at')
    await p.pg.mouse.click(x, y, button='right'); await p.wait(300)
    await p.pg.click('.cm-row:has-text("Edit tags")'); await p.wait(700)
    for k, v in fields.items(): await p.pg.fill(f'[data-tag="{k}"]', v)
    await p.pg.click('[data-tsave]'); await p.wait(900)


async def test_folder(t):
    """Computers: saving tags changes the file at once; the song that is open is written after it is closed"""
    p = await folder(t, [('one', 'plain.flac'), ('two', 'v23.mp3'), ('three', 'fast.m4a')])
    read = lambda n: p.js(READ, n)
    await edit(p, 'two.mp3', {'title': 'Fresh title', 'artist': 'Fresh artist'})
    g = tags('two.mp3', base64.b64decode(await read('two.mp3')))
    p.check(g['title'] == 'Fresh title' and g['artist'] == 'Fresh artist' and g['custom'] == 'keepme', 'the file has the new tags', g)
    p.check(await p.js("window.__folio.lib.edits.size") == 0, 'nothing is left waiting in Folio Engine')
    p.check('Tags saved' in await p.js("document.querySelector('.toast')?.textContent||''"), 'a note says so', await p.js("document.querySelector('.toast')?.textContent||''"))
    # playing: the bar follows at once, the file later
    await p.js("(async()=>{const {playQueue}=await import('/js/FolioEngine/player.js');const id=[...window.__folio.lib.tracks.values()].find(t=>t.name==='one.flac').id;await playQueue([id]);const {setRepeat}=await import('/js/FolioEngine/player.js');setRepeat('one')})()"); await p.wait(900)
    await edit(p, 'one.flac', {'title': 'Named while playing'})
    p.check(await p.js("document.querySelector('.dock .txt .t').textContent") == 'Named while playing', 'the bar shows the new title at once', await p.js("document.querySelector('.dock .txt').textContent"))
    p.check(tags('a.flac', base64.b64decode(await read('one.flac')))['title'] == 'Old', 'the file of a playing song is left alone')
    p.check('after this song' in await p.js("document.querySelector('.toast')?.textContent||''"), 'and the note says when it is written', await p.js("document.querySelector('.toast')?.textContent||''"))
    await p.js("(async()=>{const m=await import('/js/FolioEngine/lyrics.js');await m.saveLyrics(window.__folio.player.current(),'[00:00.10]Hello','paste')})()")
    await p.pg.click('.dock .now', button='right'); await p.wait(300)
    await p.pg.click('.cm-row:has-text("Close song")'); await p.wait(2500)
    p.check(await p.js("!window.__folio.player.current() && document.querySelector('.dock').classList.contains('idle')"), 'Close song empties the bar')
    g = tags('a.flac', base64.b64decode(await read('one.flac')))
    p.check(g['title'] == 'Named while playing' and g['lyrics'] == '[00:00.10]Hello', 'then the file has the title and the lyrics', g)
    r = await p.js("(async()=>{const l=await import('/js/FolioEngine/library.js');let ch=-1;await l.scanRoot(p=>{if(p.phase==='done')ch=p.changed});return [ch,window.__folio.lib.songs.map(t=>t.title)]})()")
    p.check(r[0] == 0 and 'Named while playing' in r[1], 'the next scan has nothing to read again', r)
    # old tags back
    await p.js("location.hash='#/settings'"); await p.wait(600)
    await p.js("document.querySelector('[data-emodt=library]').click()"); await p.wait(500)
    await p.js("document.querySelector('[data-eng=tags]').click()"); await p.wait(600)
    await p.js("[...document.querySelectorAll('.engrow')].find(r=>r.textContent.includes('Fresh title')).querySelector('button').click()"); await p.wait(1200)
    g = tags('two.mp3', base64.b64decode(await read('two.mp3')))
    p.check(g['title'] == 'Old' and g['artist'] == 'OldArtist', 'Old tags back writes the tags from before the first change', g)


async def test_whole_album(t):
    """Album tags go into every file of the album, and only the fields that changed are written"""
    p = await folder(t, [('one', 'plain.flac'), ('two', 'v23.mp3'), ('three', 'a.opus')])
    await p.js("(async()=>{location.hash='#/album/'+encodeURIComponent(window.__folio.lib.songs[0].albumKey)})()"); await p.wait(900)
    await p.pg.click('[data-edittags]'); await p.wait(600)
    await p.pg.fill('[data-tag="album"]', 'New album'); await p.pg.click('[data-tsave]'); await p.wait(1800)
    for n in ('one.flac', 'two.mp3', 'three.opus'):
        d = base64.b64decode(await p.js(READ, n)); m = mutagen.File(io.BytesIO(d))
        got = str(m.tags.get('TALB') or m.tags.get('album', [''])[0])
        p.check(got == 'New album' and tags(n, d)['title'] == 'Old' and tags(n, d)['year'].startswith('2019-03'), f'{n} has the new album, and its title and full date are untouched', (got, tags(n, d)['year']))


async def test_delete(t):
    """Delete song: asks first, refuses the song in the bar, then removes the file and the row"""
    p = await folder(t, [('one', 'plain.flac'), ('two', 'v23.mp3')])
    await p.js("(async()=>{const l=await import('/js/FolioEngine/library.js');const s=[...window.__folio.lib.tracks.values()];await l.saveTagEdit([s[0].id],{title:'Aaa'});await l.saveTagEdit([s[1].id],{title:'Bbb'});const {playQueue,setRepeat}=await import('/js/FolioEngine/player.js');setRepeat('one');await playQueue(s.map(x=>x.id),0);window.__folio.renderShell()})()"); await p.wait(1500)
    ids = await p.js("window.__folio.player.queue.map(id=>window.__folio.lib.tracks.get(id).name)")
    async def menu(name):
        x, y = await p.js("name=>{const r=[...document.querySelectorAll('.main .trk')].find(r=>window.__folio.lib.tracks.get(r.dataset.id).name===name).getBoundingClientRect();return [r.left+60,r.top+20]}", name)
        await p.pg.mouse.click(x, y, button='right'); await p.wait(300)
        await p.pg.click('.cm-row.danger'); await p.wait(600)
    await menu(ids[0])
    p.check(not await p.has('[data-del]') and 'Playing now' in await p.js("document.querySelector('.toast')?.textContent||''"), 'the song in the bar cannot be deleted, and a note says why')
    await menu(ids[1])
    p.check(await p.has('[data-del]') and 'cannot be undone' in await p.js("document.querySelector('.modal').textContent"), 'another song: it asks first')
    p.check(await p.js(READ, ids[1]) is not None, 'nothing is deleted before the answer')
    await p.pg.click('[data-del]'); await p.wait(1200)
    p.check(await p.js(READ, ids[1]) is None, 'the file is gone')
    left = await p.js("[window.__folio.lib.tracks.size, window.__folio.player.queue.length, document.querySelectorAll('.main .trk').length]")
    p.check(left == [1, 1, 1], 'and so is the song in the library, the queue and the page', left)


# ---------- Android: the FolioFiles plugin, faked over real bytes ----------
PLUGIN = """(()=>{const P=window.Capacitor.Plugins,call=(m,a)=>window.__phone(m,a||{});window.__asked=[];window.__grant=true;const may=new Set();
P.FolioEngineM.list=async()=>({items:await call('list')});
P.FolioFiles={access:async({ids})=>({granted:ids.every(i=>may.has(String(i)))}),
 request:async({ids})=>{__asked.push(ids);if(__grant)ids.forEach(i=>may.add(String(i)));return{granted:__grant}},
 begin:a=>call('begin',a),bytes:a=>call('bytes',a),copy:a=>call('copy',a),commit:()=>call('commit'),remove:a=>call('remove',a),unfinished:async()=>({ids:[]}),finish:async()=>{}};})()"""


async def test_android(t):
    """Android: saving asks the phone once, writes the right bytes, and a hold on a song can delete it"""
    store = {101: (MEDIA / 'plain.flac').read_bytes(), 102: (MEDIA / 'none.mp3').read_bytes(), 103: (MEDIA / 'last.m4a').read_bytes()}
    names = {101: 'one.flac', 102: 'two.mp3', 103: 'three.m4a'}; mt = dict.fromkeys(store, 1700000000000); st = {}; log = []; froms = []

    async def phone(m, a):
        log.append(m)
        if m == 'list': return [dict(id=i, name=names[i], size=len(b), mtime=mt[i], mime='audio/x', folder='Music/', title='T%d' % i, artist='OldArtist', album='OldAlbum', track=i - 100, duration=200000, year=2019, albumArtist='') for i, b in store.items()]
        if m == 'begin': froms.append((a['from'], len(store[int(a['id'])])))
        if m == 'begin': st.update(id=int(a['id']), size=a['size'], out=bytearray(store[int(a['id'])][:a['size']].ljust(a['size'], b'\0')))
        if m == 'bytes': d = base64.b64decode(a['data']); st['out'][a['at']:a['at'] + len(d)] = d
        if m == 'copy': st['out'][a['at']:a['at'] + a['len']] = store[st['id']][a['from']:a['from'] + a['len']]
        if m == 'commit': store[st['id']] = bytes(st['out']); mt[st['id']] += 5000; return dict(size=len(st['out']), mtime=mt[st['id']])
        if m == 'remove': del store[int(a['id'])]; return dict(removed=True)

    async def media(r):
        b = store.get(int(r.request.url.split('/')[-1]))
        if b is None: await r.fulfill(status=404, body=''); return
        g = re.match(r'bytes=(\d+)-(\d+)', r.request.headers.get('range', ''))
        await (r.fulfill(status=206, headers={'Content-Range': f'bytes {g[1]}-{min(int(g[2]), len(b) - 1)}/{len(b)}'}, body=b[int(g[1]):int(g[2]) + 1]) if g else r.fulfill(status=200, body=b))

    ctx = await t.browser.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=2, is_mobile=True, has_touch=True)
    pg = await ctx.new_page()
    await pg.expose_function('__phone', phone)
    for x in (lib.MOCK, lib.SAFE, PLUGIN): await pg.add_init_script(x)
    await pg.add_init_script("localStorage.setItem('folio.seenApk','9999999');localStorage.setItem('folio.installed','1');")
    await pg.route('**/_folio_art_/**', lambda r: r.fulfill(status=404, body='')); await pg.route('**/_folio_media_/**', media)
    p = lib.Page(pg, await ctx.new_cdp_session(pg), t.report); t.pages.append(p)
    await pg.goto(lib.URL + '/'); await p.wait(1500)
    await pg.click('[data-act="pick"]'); await p.wait(900); await pg.click('[data-setupgo]'); await p.wait(2500)
    await p.js("(async()=>{window.__folio.lib.dedupe=false;(await import('/js/FolioEngine/library.js')).rebuild();window.__folio.renderShell()})()"); await p.wait(900)
    # Settings and the folder list read the phone's music again: the write must still find the right song
    await p.js("(async()=>{await (await import('/js/FolioEngineM/music.js')).refreshPhoneFolders()})()")
    await p.js("(async()=>{const {playQueue}=await import('/js/FolioEngine/player.js');const s=[...window.__folio.lib.tracks.values()];await playQueue(s.map(t=>t.id).filter((_,i)=>i!==1),0)})()"); await p.wait(600)
    row = "n=>[...document.querySelectorAll('.main .trk')].find(r=>window.__folio.lib.tracks.get(r.dataset.id)?.name===n)"
    async def hold(name, item):
        c = await p.js(f"n=>{{const r=({row})(n).getBoundingClientRect();return [r.left+80,r.top+r.height/2]}}", name)
        await p.js(f"([n,x,y])=>({row})(n).dispatchEvent(new MouseEvent('contextmenu',{{bubbles:true,clientX:x,clientY:y}}))", [name, *c]); await p.wait(350)
        labels = await p.js("[...document.querySelectorAll('.cm-row')].map(b=>b.textContent)")
        if item: await p.pg.click(f'.cm-row:has-text("{item}")'); await p.wait(700)
        return labels
    await hold('two.mp3', 'Edit tags'); await pg.fill('[data-tag="title"]', 'From the phone')
    await pg.click('[data-tsave]'); await p.wait(1500)
    p.check(tags('two.mp3', store[102])['title'] == 'From the phone', 'the song on the phone has the new title')
    p.check(await p.js('__asked.length') == 1, 'Android asked once', await p.js('__asked'))
    p.check('copy' in log and len(store[102]) > len((MEDIA / 'none.mp3').read_bytes()), 'the file grew, and its sound was copied by the phone itself', log)
    p.check(await p.js('window.__folio.lib.edits.size') == 0 and await p.js("document.querySelector('.toast')?.textContent||''") == 'Tags saved', 'and FolioPlayer knows that it worked', await p.js("document.querySelector('.toast')?.textContent||''"))
    # the phone's list is behind (someone else made the file longer): the size comes from the file itself
    sound = store[102][-4000:]
    await p.js("(async()=>{const m=await import('/js/FolioEngineM/music.js');const l=window.__folio.lib,t=[...l.tracks.values()].find(t=>t.name==='two.mp3');const f=await (await (await l.root.getDirectoryHandle('Music')).getFileHandle('two.mp3')).getFile();window.__sz=f.size})()")
    store[102] = store[102][:-4000] + bytes(3000) + sound
    await hold('two.mp3', 'Edit tags'); await pg.fill('[data-tag="title"]', 'Twice'); await pg.click('[data-tsave]'); await p.wait(1500)
    p.check(tags('two.mp3', store[102])['title'] == 'Twice' and store[102][-4000:] == sound, 'saved again with an old size in the list: the end of the song is all there', (await p.js('__sz'), len(store[102])))
    p.check(all(a == b for a, b in froms), 'every write names the size it was worked out for', froms)
    # the open song waits; swiping the bar down closes it, then it is written
    await hold('one.flac', 'Edit tags'); await pg.fill('[data-tag="title"]', 'Later'); await pg.click('[data-tsave]'); await p.wait(1200)
    p.check(tags('a.flac', store[101])['title'] == 'Old', 'the open song is not touched')
    p.check(await p.js("document.querySelector('.dock .txt .t').textContent") == 'Later', 'the bar shows the new title at once')
    p.check('Delete song…' in await hold('one.flac', None), 'Delete song is in the menu of a held song')
    await p.js("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))"); await p.wait(300)
    x, y = await p.centre("document.querySelector('.dock .now')")
    await p.swipe(x, y, x, y + 70, wait=2500)
    p.check(await p.js("!window.__folio.player.current()&&getComputedStyle(document.querySelector('.dock')).display==='none'"), 'a swipe down on the bar closes the song')
    p.check(tags('a.flac', store[101])['title'] == 'Later', 'then its file is written', tags('a.flac', store[101])['title'])
    await hold('one.flac', 'Delete song'); await pg.click('[data-del]'); await p.wait(1200)
    p.check(101 not in store and await p.js('window.__folio.lib.tracks.size') == 2, 'and it can be deleted', list(store))
    # permission refused: the change stays in Folio Engine and Settings offers it
    await p.js('__grant=false')
    await hold('three.m4a', 'Edit tags'); await pg.fill('[data-tag="title"]', 'Not allowed'); await pg.click('[data-tsave]'); await p.wait(1200)
    p.check(tags('b.m4a', store[103])['title'] == 'Old' and 'FolioPlayer only' in await p.js("document.querySelector('.toast').textContent"), 'refused: the file stays as it is and a note says so')
    await p.js("__grant=true;location.hash='#/settings'"); await p.wait(900)
    await p.js("document.querySelector('[data-emodt=library]').click()"); await p.wait(700)
    p.check('1 song' in await p.js("document.querySelector('[data-filing]:not([hidden])')?.textContent||''"), 'Settings lists what is not in the files yet')
    await p.js("document.querySelector('[data-writeall]').click()"); await p.wait(1500)
    p.check(tags('b.m4a', store[103])['title'] == 'Not allowed', 'and writes it in one go')
