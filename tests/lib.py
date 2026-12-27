"""Shared helpers for FolioPlayer's browser tests.

Every test runs the real app (public/) in Chromium through Playwright. Phone tests replace the Android
plugins with the fake below, so the page behaves as it does inside the Android app: a library of five
short songs, a player that keeps time, and plugins that record what they are asked to do.
"""
import asyncio, base64, json, math, os, pathlib, struct
from playwright.async_api import async_playwright

URL = os.environ.get('FOLIO_URL', 'http://localhost:8790')


def wav(sec, f):
    sr = 8000; n = sr * sec
    d = b''.join(struct.pack('<h', int(6000 * math.sin(i * f) * (0.4 + 0.6 * abs(math.sin(i / 9000))))) for i in range(n))
    return b'RIFF' + struct.pack('<I', 36 + len(d)) + b'WAVEfmt ' + struct.pack('<IHHIIHH', 16, 1, 1, sr, sr * 2, 2, 16) + b'data' + struct.pack('<I', len(d)) + d


DUR = 200  # seconds per song in the fake phone player
SONGS = [(101 + i, f'0{i+1} Song {i+1}.wav', 'Music/Album A/' if i < 3 else 'Music/Album B/', f'Song {i+1}', 'Artist', 'Album A' if i < 3 else 'Album B', i % 3 + 1) for i in range(5)]
WAVS = {s[0]: wav(2 + (s[0] - 100), .05 + s[0] * .003) for s in SONGS}
ITEMS = [dict(id=s[0], name=s[1], size=len(WAVS[s[0]]), mtime=1700000000000, mime='audio/wav', folder=s[2], title=s[3], artist=s[4], album=s[5], track=s[6], duration=DUR * 1000, year=2020, albumArtist='') for s in SONGS]

MOCK = """
(() => {
  const ITEMS = %s, DUR = %d;
  const saved = JSON.parse(sessionStorage.getItem('np') || 'null');
  const np = saved ? Object.assign(saved, { ls: { state: [], error: [] } }) : { items: [], index: -1, playing: false, pwr: false, pos: 0, state: 'idle', repeat: 'off', calls: [], ls: { state: [], error: [] } };
  np.at = performance.now();
  window.__np = np;
  const now = () => np.playing ? np.pos + (performance.now() - np.at) : np.pos;
  const save = () => { const { ls, ...rest } = np; rest.pos = now(); sessionStorage.setItem('np', JSON.stringify(rest)); };
  const snap = () => ({ state: np.state, playing: np.playing, playWhenReady: np.pwr, index: np.index, mediaId: np.items[np.index]?.id || '', count: np.items.length, position: Math.round(now()), duration: np.items.length ? DUR * 1000 : 0 });
  const fire = () => { save(); const s = snap(); np.ls.state.forEach(f => f(s)); };
  const setPlaying = v => { np.pos = now(); np.at = performance.now(); np.playing = v; np.pwr = v; np.state = 'ready'; };
  np.fire = fire; np.next = () => { np.index++; np.pos = 0; np.at = performance.now(); fire(); };
  np.err = id => np.ls.error.forEach(f => f({ mediaId: String(id), code: 'ERROR_CODE_IO_FILE_NOT_FOUND' }));
  setInterval(() => {
    if (np.playing && now() >= DUR * 1000) {
      if (np.index < np.items.length - 1) { np.index++; np.pos = 0; np.at = performance.now(); }
      else { np.pos = DUR * 1000; np.playing = false; np.pwr = false; np.state = 'ended'; }
      fire();
    }
    save();
  }, 100);
  const ok = () => Promise.resolve(snap());
  const P = {
    addListener(n, f) { np.ls[n].push(f); return Promise.resolve({ remove() {} }); },
    async setQueue(a) {
      np.calls.push(['setQueue', a.items.length, a.index, !!a.keep, !!a.play, a.items.map(x => x.gain)]);
      if (a.keep && np.items[np.index]?.id === a.items[a.index].id) { np.items = a.items; np.index = a.index; }
      else { np.items = a.items; np.index = a.index; np.pos = a.positionMs; np.at = performance.now(); setPlaying(!!a.play); }
      fire(); return snap();
    },
    async play() { np.calls.push(['play']); setPlaying(true); fire(); return snap(); },
    async pause() { np.calls.push(['pause']); setPlaying(false); fire(); return snap(); },
    async seek({ ms }) { np.calls.push(['seek', ms]); np.pos = ms; np.at = performance.now(); fire(); return snap(); },
    async skipTo({ index, ms, play }) { np.calls.push(['skipTo', index, ms]); np.index = index; np.pos = ms; np.at = performance.now(); setPlaying(play); fire(); return snap(); },
    async setRepeat({ mode }) { np.calls.push(['repeat', mode]); np.repeat = mode; return snap(); },
    async stop() { np.calls.push(['stop']); np.items = []; np.index = -1; np.playing = np.pwr = false; np.pos = 0; np.state = 'idle'; fire(); return snap(); },
    async setInfo(a) { np.calls.push(['info', a.index, a.title]); return snap(); },
    async setGainAt({ index, id, gain }) { np.calls.push(['gainAt', index, +gain.toFixed(3)]); return snap(); },
    async setEq(o) { (window.__eq = window.__eq || []).push(JSON.parse(JSON.stringify(o))); return {}; },
    async setGain({ gain }) { np.calls.push(['gain', +gain.toFixed(3)]); return snap(); },
    async state() { return snap(); },
  };
  const M = {
    async access() { return { state: 'granted' }; }, async requestAccess() { return { state: 'granted' }; },
    async list() { return { items: ITEMS }; },
    async peaks() { return { rms: Array.from({ length: 160 }, (_, i) => 0.1 + 0.05 * Math.sin(i)) }; },
    async watch() {},
    async signature() { return { sig: String(window.__sig || 'a') }; },
    async appInfo() { return { name: '9.9.9-test', code: 9999999 }; },
    async haptic({ kind }) { (window.__buzz = window.__buzz || []).push(kind); },
  };
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { FolioEngineM: M, FolioPlayback: P } };
})();
""" % (json.dumps(ITEMS), DUR)



# A fake of the on-device translator (Google ML Kit on the phone): it "translates" by tagging each line
TRANSLATE = """
(()=>{const P=(window.Capacitor=window.Capacitor||{}).Plugins=window.Capacitor.Plugins||{};const ready=new Set();window.__trcalls=[];
P.FolioTranslate={
 availability:async({source,target})=>(__trcalls.push(['av',source,target]),{state: ready.has(source+'>'+target)?'available':'downloadable'}),
 prepare:async({source,target})=>{__trcalls.push(['prepare',source,target]);await new Promise(r=>setTimeout(r,800));ready.add(source+'>'+target)},
 translate:async({source,target,text})=>{__trcalls.push(['tr',source,target]);return {text:text.split('\\n').map(l=>l?('['+target+'] '+l):l).join('\\n')}},
 downloadedBytes:async()=>({bytes: Math.round(performance.now()*20000)}),
 identify:async({text})=>({languages:[{lang:/[\\u3040-\\u30ff\\u4e00-\\u9fff]/.test(text)?'ja':'en',confidence:0.9}]}),
};})();
"""

SAFE = "document.addEventListener('DOMContentLoaded',()=>{document.documentElement.style.setProperty('--safe-area-inset-top','36px');document.documentElement.style.setProperty('--safe-area-inset-bottom','16px')});"

LRC = "\n".join(f"[00:{i*3:02d}.{(i*37)%100:02d}]{'夢は眠らない 夜を越えて 君と行く' if i%2 else 'Dreams never sleep we keep on running through the night'}" for i in range(0, 19))


class Failed(AssertionError):
    pass


class Page:
    """The Playwright page plus touch helpers and checks"""
    def __init__(self, pg, cdp, report):
        self.pg, self.cdp, self.report, self.errors = pg, cdp, report, []
        pg.on('pageerror', lambda e: self.errors.append(str(e)))

    def check(self, ok, what, detail=''):
        self.report(bool(ok), what, detail)

    async def js(self, code, arg=None):
        return await (self.pg.evaluate(code, arg) if arg is not None else self.pg.evaluate(code))

    async def wait(self, ms):
        await self.pg.wait_for_timeout(ms)

    async def touch(self, kind, x, y):
        await self.cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [] if kind == 'touchEnd' else [{'x': x, 'y': y, 'id': 1}]})

    async def tap(self, x, y, hold=40):
        await self.touch('touchStart', x, y); await self.wait(hold); await self.touch('touchEnd', x, y)

    async def swipe(self, x0, y0, x1, y1, hold=0, steps=8, wait=700):
        await self.touch('touchStart', x0, y0)
        if hold: await self.wait(hold)
        for i in range(1, steps + 1):
            await self.touch('touchMove', x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps); await self.wait(16)
        await self.touch('touchEnd', x1, y1); await self.wait(wait)

    async def centre(self, sel_js):
        """Centre of the first visible element a JS expression finds, or None"""
        return await self.js(f"(()=>{{const e={sel_js};if(!e)return null;const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}})()")

    async def tapsel(self, sel_js, wait=0):
        c = await self.centre(sel_js)
        if c: await self.tap(*c)
        if wait: await self.wait(wait)
        return c

    def visible(self, css):
        return f"[...document.querySelectorAll({json.dumps(css)})].find(b=>b.offsetParent)"

    async def has(self, css):
        return await self.js(f"!!document.querySelector({json.dumps(css)})")

    async def layer(self):
        return await self.js("(history.state&&history.state.folioLayer)||0")

    async def back_to_home(self):
        for _ in range(6):
            if not await self.layer(): break
            await self.pg.go_back(); await self.wait(700)

    async def lyrics(self, lrc=LRC):
        await self.js("(async lrc=>{const m=await import('/js/FolioEngine/lyrics.js');await m.saveLyrics(window.__folio.player.current(),lrc,'file')})", lrc)


async def phone(browser, report, w=412, h=915, dpr=2.6, lite=False, translate=False, size='medium', extra=()):
    """The app as it runs in the Android app on a phone, playing album A"""
    ctx = await browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=dpr, is_mobile=True, has_touch=True)
    pg = await ctx.new_page()
    await pg.add_init_script(MOCK); await pg.add_init_script(SAFE)
    if translate: await pg.add_init_script(TRANSLATE)
    for x in extra: await pg.add_init_script(x)
    if lite: await pg.add_init_script("Object.defineProperty(Navigator.prototype,'deviceMemory',{get:()=>2})")
    await pg.add_init_script(f"localStorage.setItem('folio.seenApk','9999999');localStorage.setItem('folio.installed','1');localStorage.setItem('folio.size','{size}');")
    await pg.add_init_script("window.__v=[];document.addEventListener('securitypolicyviolation',e=>window.__v.push(e.violatedDirective))")
    await pg.route('**/_folio_art_/**', lambda r: r.fulfill(status=404, body=''))
    await pg.route('https://lrclib.net/**', lambda r: r.fulfill(status=404, body='[]'))
    p = Page(pg, await ctx.new_cdp_session(pg), report)
    await pg.goto(URL + '/'); await p.wait(1500)
    await pg.click('[data-act="pick"]'); await p.wait(900)
    if await pg.query_selector('[data-setupgo]'):   # first run on Android: the folder setup
        await pg.click('[data-setupgo]')
    await p.wait(1800)
    await p.js("document.querySelectorAll('.modal').forEach(m=>m.remove())")
    await p.js("(async()=>{const {playAlbum}=await import('/js/FolioEngine/player.js');const a=window.__folio.lib.albumMap.get([...window.__folio.lib.albumMap.keys()].find(k=>k.startsWith('album a')));await playAlbum(a,0)})()")
    await p.wait(1800)
    return p


HITS_L = "\n".join(f"[00:{i:02d}.30]Line number {i} of this song" for i in range(0, 60, 2))
HITS = [{"id": 1, "trackName": "Morning", "artistName": "A", "albumName": "X", "duration": 60, "syncedLyrics": HITS_L, "plainLyrics": HITS_L}]


async def desktop(browser, report, w=1440, h=900, dpr=1):
    """The app in a desktop browser window, with three songs added from files"""
    ctx = await browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=dpr)
    pg = await ctx.new_page()
    await pg.add_init_script("window.__v=[];document.addEventListener('securitypolicyviolation',e=>window.__v.push(e.violatedDirective))")
    async def lr(r):
        body = HITS[0] if '/api/get' in r.request.url else HITS
        await r.fulfill(status=200, content_type='application/json', body=json.dumps(body), headers={'access-control-allow-origin': '*'})
    await pg.route('https://lrclib.net/**', lr)
    p = Page(pg, await ctx.new_cdp_session(pg), report)
    await pg.goto(URL + '/?app'); await p.wait(1000)
    files = [base64.b64encode(wav(60 + k * 3, .05 + k * .01)).decode() for k in range(3)]
    await p.js("async(fs)=>{const out=fs.map((b,k)=>{const bin=Uint8Array.from(atob(b),c=>c.charCodeAt(0));return new File([bin],['Morning','Noon','Night'][k]+'.wav',{type:'audio/wav'})});await window.__folio.addFiles(out)}", files)
    await p.js('window.__folio.renderShell()'); await p.wait(1200)
    return p
