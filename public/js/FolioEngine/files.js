// Folio Engine, the songs' own files: puts tag changes, covers and lyrics into them, and deletes a song.
//
// Folio Engine stays the first stop. A change is saved here at once and shown everywhere; writing it into
// the file comes second, and only when the person allowed it (Edge and Chrome ask for the folder, Android
// asks for the songs). Until a change is in its file it stays in Folio Engine, so nothing is lost when a
// file cannot be written now: the song is playing, permission was not given, or the format has no place
// for it. Those are listed in Settings and can be written later in one go.
import { db } from './db.js';
import { lib, EDITABLE, getFile, permission, settleTrack, dropEdits, tagCover, forgetTrack, handleOf, rebuild } from './library.js';
import { lyricKey, savedLyrics, markFiled, wantsRemoval } from './lyrics.js';
import { planTags, canHoldTags, CannotWrite } from './tagwrite.js';
import { readMeta } from './meta.js';
import { NATIVE, phoneFiles } from '../FolioEngineM/music.js';
import { freeFile } from './player.js';

const same = (a, b) => String(a ?? '').replace(/\r\n?/g, '\n').trim() === String(b ?? '').replace(/\r\n?/g, '\n').trim();

// ---------- which songs can be written ----------
// '' when it can, otherwise why not: 'format' or 'access' (files opened for this session only)
export function cannot(t) {
  if (!t) return 'access';
  if (!canHoldTags(t.name)) return 'format';
  if (NATIVE) return t.mediaId ? '' : 'access';
  if (t.src === 'drop' || (t.src === 'root' && (!lib.root || lib.root.session || !lib.root.queryPermission))) return 'access';
  return '';
}
// Ask for permission to change these songs. Called from a press: browsers only ask then.
export async function allow(tracks, request = true) {
  tracks = tracks.filter(t => !cannot(t));
  if (!tracks.length) return false;
  if (NATIVE) return phoneFiles.allow([...tracks.map(t => t.mediaId), ...(await phoneFiles.unfinished().catch(() => []))], request);
  if (tracks.some(t => t.src === 'root') && (await permission(lib.root, request, 'readwrite').catch(() => '')) !== 'granted') return false;
  for (const t of tracks) if (t.src === 'file') {
    const h = await handleOf(t).catch(() => null);
    if (!h || (await permission(h, request, 'readwrite').catch(() => '')) !== 'granted') return false;
  }
  return true;
}

// ---------- what is not in the file yet ----------
async function changesOf(t) {
  const e = lib.edits.get(t.id) || {}, fields = {};
  for (const k of EDITABLE) if (k in e && !(t.__file && same(t.__file[k] || '', e[k] || ''))) fields[k] = e[k];
  const s = await savedLyrics(t);
  if (s && !s.filed) { if (t.lyricsSrc !== 'tags' || !same(t.lyrics, s.raw)) fields.lyrics = s.raw; }
  else if (!s && t.lyrics && t.lyricsSrc === 'tags' && (await wantsRemoval(t))) fields.lyrics = '';
  return { fields, cover: !!e.cover, any: !!e.cover || Object.keys(fields).length > 0 };
}
// Songs with changes that live only in Folio Engine and could go into their files
export async function waiting() {
  const byKey = new Set((await db.all('lyrics')).filter(s => !s.filed).map(s => s.key));
  const out = [], done = [];
  for (const t of lib.tracks.values()) {
    if (cannot(t)) continue;
    if (!lib.edits.has(t.id) && !byKey.has(lyricKey(t)) && !(t.lyrics && t.lyricsSrc === 'tags' && (await wantsRemoval(t)))) continue;
    if ((await changesOf(t)).any) out.push(t);
    else if (lib.edits.has(t.id)) done.push(t);
  }
  if (done.length) await dropEdits(done);
  return out;
}

// Of these songs, the ones that have something to write
export async function changed(tracks) {
  const out = [];
  for (const t of tracks) if ((await changesOf(t)).any) out.push(t);
  return out;
}

// ---------- writing ----------
// Songs that were allowed but could not be written at once (playing now) are kept here across restarts
let wanted = null;
const loadWanted = async () => (wanted ||= new Set((await db.get('kv', 'filing').catch(() => null)) || []));
const saveWanted = () => db.set('kv', 'filing', [...wanted]);
let working = Promise.resolve();
const oneByOne = job => { const p = working.then(job, job); working = p.catch(() => {}); return p; };

async function put(t, file, lay) {
  if (NATIVE) return phoneFiles.write(t.mediaId, lay);
  // the browser writes to a copy beside the file and swaps it in only when all of it is there
  const h = await handleOf(t), w = await h.createWritable();
  try { await w.write(lay.blob()); await w.close(); }
  catch (err) { await w.abort().catch(() => {}); throw err; }
}
// The song's file with the size it has at this moment
const openNow = async t => { const f = await getFile(t, false); return f?.measure ? f.measure() : f; };
async function writeSong(t) {
  const { fields, cover, any } = await changesOf(t);
  if (!any) { if (lib.edits.has(t.id)) await dropEdits([t]); return 'done'; }
  const before = { ...lib.edits.get(t.id) };
  const pic = cover ? await tagCover(t.id) : null;
  if (cover && !pic) delete before.cover;
  const file = await openNow(t);
  if (!file) return 'gone';
  const lay = await planTags(file, fields, pic);
  if (!(await freeFile(t.id))) return 'playing';
  await put(t, file, lay);
  const now = await openNow(t), m = await readMeta(now);
  if (now.size !== lay.size || ('title' in fields && fields.title && !same(m.title, fields.title)) || ('lyrics' in fields && !same(m.lyrics, fields.lyrics))) throw Object.assign(new Error('the file did not read back as written'), { code: 'READBACK' });
  if ('lyrics' in fields) await markFiled(t);
  await settleTrack(t, now, m, before);
  return 'done';
}

// Writes what is waiting for these songs. Answers { done, playing, failed: [[track, why]] }.
export function write(ids) {
  return oneByOne(async () => {
    await loadWanted();
    await finishCutOff();
    const out = { done: [], playing: [], failed: [] };
    for (const id of ids) {
      const t = lib.tracks.get(id);
      if (!t) { wanted.delete(id); continue; }
      if (cannot(t)) { out.failed.push([t, cannot(t)]); continue; }
      let r;
      try { r = await writeSong(t); }
      catch (err) {
        console.warn('[files]', t.name, err);
        r = err;
      }
      if (r === 'done') { out.done.push(t); wanted.delete(id); }
      else if (r === 'playing') { out.playing.push(t); wanted.add(id); }
      else { out.failed.push([t, r instanceof CannotWrite ? r.message : r === 'gone' ? 'file not found' : r?.code === 'NO_SPACE' ? 'not enough free space' : r?.code || r?.name || 'unknown error']); wanted.delete(id); }
    }
    await saveWanted();
    if (out.done.length) rebuild();
    return out;
  });
}
// Songs that were waiting for the player to let go of them: tried again when the song changes or is closed
let later = 0;
export function writeLater(done) {
  clearTimeout(later);
  later = setTimeout(async () => {
    const ids = [...(await loadWanted())];
    if (!ids.length) return;
    const tracks = ids.map(id => lib.tracks.get(id)).filter(Boolean);
    if (!(await allow(tracks, false).catch(() => false))) return;    // not allowed any more: Settings lists them
    const r = await write(ids);
    if (r.done.length || r.failed.length) done?.(r);
  }, 900);
}
// Android: a write that was cut off (the phone died, the app was stopped) is finished from its journal
// Answers true when one is still left: Android wants to be asked again after a restart.
export async function finishCutOff(request = false) {
  if (!NATIVE) return false;
  const ids = await phoneFiles.unfinished().catch(() => []);
  if (!ids.length) return false;
  return !(await phoneFiles.finish(ids, request).catch(err => { console.warn('[files] unfinished', err); return false; }));
}

// ---------- deleting ----------
// Deletes the song's file for good and takes it out of the library. The caller asks first.
export async function deleteSong(t) {
  if (!(await freeFile(t.id))) return 'playing';
  if (NATIVE) {
    if (!t.mediaId) return 'access';
    if (!(await phoneFiles.remove(t.mediaId))) return 'cancelled';
  } else {
    const h = await handleOf(t);
    if (!h?.remove) return 'access';
    if ((await permission(t.src === 'root' ? lib.root : h, true, 'readwrite')) !== 'granted') return 'cancelled';
    await h.remove();
  }
  (await loadWanted()).delete(t.id); await saveWanted();
  await forgetTrack(t);
  return 'done';
}
