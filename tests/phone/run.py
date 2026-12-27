"""FolioPlayer on a real Android system: the APK on an emulator, real files, Android's own permission dialog.

    python3 tests/phone/run.py path/to/app-debug.apk

The browser tests replace the Android plugins with a fake, so they cannot tell whether the Java side works.
This one can. It needs a running emulator (or a phone you do not mind) with adb, and an APK built with
webContentsDebuggingEnabled on. The Phone workflow does all of that.
"""
import hashlib, io, json, pathlib, re, subprocess, sys, tempfile, time, urllib.request
import mutagen
import websocket

APP = 'app.folioplayer.android'
MEDIA = pathlib.Path(__file__).resolve().parent.parent / 'media'
bad = []


def adb(*a, check=True):
    r = subprocess.run(['adb', *a], capture_output=True, timeout=120)
    if check and r.returncode: raise RuntimeError(f'adb {a}: {r.stderr.decode()[:400]}')
    return r.stdout


def check(ok, what, detail=''):
    print(f"  {'ok  ' if ok else 'FAIL'} {what}{f'  ({detail})' if not ok else ''}", flush=True)
    if not ok: bad.append(what)


class Page:
    """The app's web view, over the DevTools protocol"""
    def __init__(self):
        for _ in range(60):
            pid = adb('shell', 'pidof', APP, check=False).decode().strip()
            if pid:
                adb('forward', 'tcp:9333', f'localabstract:webview_devtools_remote_{pid}')
                try:
                    t = json.load(urllib.request.urlopen('http://127.0.0.1:9333/json', timeout=3))
                    if t: break
                except Exception: pass
            time.sleep(1)
        else: raise RuntimeError('the web view did not answer')
        self.ws = websocket.create_connection(t[0]['webSocketDebuggerUrl'], timeout=90, suppress_origin=True)
        self.n = 0

    def js(self, code):
        self.n += 1
        self.ws.send(json.dumps(dict(id=self.n, method='Runtime.evaluate', params=dict(expression=code, awaitPromise=True, returnByValue=True, userGesture=True))))
        while True:
            m = json.loads(self.ws.recv())
            if m.get('id') == self.n: break
        r = m.get('result', {})
        if 'exceptionDetails' in r: raise RuntimeError(json.dumps(r['exceptionDetails'])[:900])
        return r['result'].get('value')

    def until(self, code, sec=40):
        end = time.time() + sec
        while time.time() < end:
            v = self.js(code)
            if v: return v
            time.sleep(.5)
        return None


def allow(sec=60):
    """Presses Allow in Android's own dialog"""
    end = time.time() + sec
    while time.time() < end:
        adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml', check=False)
        x = adb('shell', 'cat', '/sdcard/ui.xml', check=False).decode(errors='replace')
        m = re.search(r'text="Allow"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', x)
        if m:
            a = list(map(int, m.groups()))
            adb('shell', 'input', 'tap', str((a[0] + a[2]) // 2), str((a[1] + a[3]) // 2)); return True
        time.sleep(.5)
    print('    on the screen:', re.findall(r'(?:text|package)="([^"]+)"', x)[:40], adb('shell', 'dumpsys window | grep mCurrentFocus', check=False).decode().strip())
    return False


def songs():
    big = (MEDIA / 'none.mp3').read_bytes()
    out = {'plain.flac': 'Armour Zone (english ver.).flac', 'cover.flac': 'With cover.flac', 'none.mp3': 'No tags.mp3', 'v24.mp3': 'Tagged.mp3', 'fast.m4a': 'Item list.m4a', 'last.m4a': 'Index at the end.m4a', 'a.opus': 'Opus.opus', 'a.wav': 'Wave.wav'}
    files = {n: (MEDIA / k).read_bytes() for k, n in out.items()}
    files['Long one.mp3'] = big * 1400      # about 12 MB
    return files


def pull(name):
    with tempfile.TemporaryDirectory() as d:
        adb('pull', f'/sdcard/Music/Test/{name}', d + '/f'); return pathlib.Path(d, 'f').read_bytes()


def main(apk):
    files = songs()
    adb('install', '-r', '-g', apk)
    adb('shell', 'rm', '-rf', '/sdcard/Music/Test'); adb('shell', 'mkdir', '-p', '/sdcard/Music/Test')
    with tempfile.TemporaryDirectory() as d:
        for n, b in files.items():
            (pathlib.Path(d) / n).write_bytes(b); adb('push', str(pathlib.Path(d) / n), f'/sdcard/Music/Test/{n}')
            adb('shell', f"content call --uri content://media --method scan_file --arg '/storage/emulated/0/Music/Test/{n}'", check=False)
    time.sleep(3)
    adb('logcat', '-c', check=False)
    adb('shell', 'am', 'start', '-n', f'{APP}/.MainActivity'); time.sleep(6)
    p = Page()
    print('WebView', p.js('navigator.userAgent'))
    p.until("!!document.querySelector('[data-act=\"pick\"]')")
    p.js("document.querySelector('[data-act=\"pick\"]').click()")
    p.until("!!document.querySelector('[data-setupgo]')"); p.js("document.querySelector('[data-setupgo]').click()")
    n = p.until(f"window.__L||import('/js/FolioEngine/library.js').then(m=>{{window.__L=m}}),window.__L&&__L.lib.tracks.size>={len(files)}&&__L.lib.tracks.size", 60)
    check(n == len(files), 'every song is in the library', p.js("[...(window.__L?.lib.tracks.values()||[])].map(t=>t.name)"))
    left = p.until("[...__L.lib.tracks.values()].some(t=>t.quick)?null:'read'", 60)
    check(left == 'read', 'and FolioPlayer has read every one of them itself', p.js("[...__L.lib.tracks.values()].filter(t=>t.quick).map(t=>t.name)"))
    p.js("import('/js/FolioEngine/files.js').then(m=>{window.__F=m});import('/js/FolioEngineM/music.js').then(m=>{window.__M=m})"); time.sleep(1)
    # pieces from anywhere in a file, byte for byte
    big = files['Long one.mp3']
    for a, z in ((0, 9), (10, 19), (300000, 300999), (len(big) - 128, len(big) - 1), (len(big) // 2, len(big) // 2 + 700000)):
        got = p.js(f"(async()=>{{const t=[...__L.lib.tracks.values()].find(t=>t.name==='Long one.mp3');const f=await __L.getFile(t);const b=new Uint8Array(await f.slice({a},{z + 1}).arrayBuffer());const h=await crypto.subtle.digest('SHA-256',b);return [...new Uint8Array(h)].map(x=>x.toString(16).padStart(2,'0')).join('')}})().catch(e=>'error '+e.message)")
        check(got == hashlib.sha256(big[a:z + 1]).hexdigest(), f'bytes {a} to {z} arrive as they are', got)
    # what went wrong, word for word
    p.js("window.__warn=[];{const w=console.warn;console.warn=(...a)=>{__warn.push(a.map(x=>x instanceof Error||x?.message?`${x.name||''} ${x.message} [${x.code||''}] ${(x.stack||'').slice(0,300)}`:String(x)).join(' '));w(...a)}}")

    def save(round_, fields):
        p.js(f"(async()=>{{const T=[...__L.lib.tracks.values()];await __L.saveTagEdit(T.map(t=>t.id),{json.dumps(fields)});window.__ok=null;__F.allow(T).then(v=>{{__ok=v}},e=>{{__ok='error '+e.message}})}})()")
        if round_ == 1: check(allow(), "Android's dialog came and Allow was pressed")
        ok = p.until('window.__ok!==null&&String(window.__ok)', 30)
        check(ok == 'true', f'round {round_}: Android allowed it', ok)
        p.js("window.__r=null;__F.write([...__L.lib.tracks.keys()]).then(r=>{__r={done:r.done.map(t=>t.name),failed:r.failed.map(([t,w])=>[t.name,w]),playing:r.playing.length}},e=>{__r={error:e.message}})")
        r = p.until('window.__r', 240)
        check(r and len(r.get('done', [])) == len(files), f'round {round_}: every file is written', json.dumps(r))
        for w in p.js('__warn.splice(0)'): print('    warn', w)
        for n, b in files.items():
            got = pull(n); m = mutagen.File(io.BytesIO(got))
            try:
                t = m.tags; al = t.get('TALB') or t.get('album') or t.get('\xa9alb')
                al = str(al if not isinstance(al, list) else al[0])
            except Exception as e: al = repr(e)
            check(al == fields['album'], f'round {round_}: {n} has the album', (al, len(b), len(got)))
            end = b[-3000:-128] if n.endswith('.mp3') else b[-3000:] if n.endswith('.flac') else b''
            if end: check(end in got[-3200:], f'round {round_}: {n} is whole to the end')

    save(1, {'album': 'From the emulator', 'year': '1999'})
    save(2, {'album': 'And once more, with a longer name than before'})      # right away: sizes in the phone's list may be behind
    time.sleep(8)
    save(3, {'album': 'Third'})
    print(adb('logcat', '-d', '-v', 'brief').decode(errors='replace') and '\n'.join(l for l in adb('logcat', '-d', '-v', 'brief').decode(errors='replace').splitlines() if re.search(r'^E/Capacitor|^[WE]/.*(folio-files|Unable to)|MediaProvider.*(Exception|denied)', l))[-5000:])
    print(f"\n{'all passed' if not bad else f'{len(bad)} failed'}")
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1]))
