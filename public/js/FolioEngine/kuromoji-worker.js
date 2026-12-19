// The Japanese dictionary (kuromoji) in its own thread. Opening it takes seconds of work; done on the page it
// froze everything, Lyrics included, until it was ready. Here the page stays free: lines come in, the words
// with their readings go back, and the romaji are put together on the page as before.
//
// The page reads the dictionary files itself and hands them over ({ files: { name: ArrayBuffer } }); the
// thread never asks the network. On Android a thread's own requests may not reach the app's files, which
// sent the work back to the page and froze it for seconds.
let tokenizer = null;
const files = {};
function FileRequest() { this.status = 0; this.statusText = ''; this.response = null; }
FileRequest.prototype.open = function (m, url) { this.url = String(url); };
FileRequest.prototype.send = function () {
  const name = this.url.split('/').pop().replace(/\.gz$/, '');
  const buf = files[name];
  setTimeout(() => {
    if (buf) { this.status = 200; this.response = buf; } else { this.status = 404; this.statusText = 'missing ' + name; }
    this.onload && this.onload();
  }, 0);
};
self.onmessage = e => {
  const m = e.data || {};
  if (m.init) {
    self.window = self;
    Object.assign(files, m.files || {});
    try {
      importScripts(m.base + '/kuromoji.js');
      self.XMLHttpRequest = FileRequest;
      self.kuromoji.builder({ dicPath: '/dict/' }).build((err, t) => {
        for (const k in files) delete files[k];   // the tokenizer keeps what it needs
        if (err) { postMessage({ error: String(err) }); return; }
        tokenizer = t;
        postMessage({ ready: true });
      });
    } catch (err) { postMessage({ error: String(err) }); }
    return;
  }
  if (m.lines && tokenizer) {
    const tokens = m.lines.map(line => tokenizer.tokenize(line).map(t => [t.surface_form, t.pos, t.reading]));
    postMessage({ id: m.id, tokens });
  }
};
