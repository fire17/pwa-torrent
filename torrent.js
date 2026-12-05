// PWA Torrent: paste a magnet, watch while it downloads (WebTorrent in the page, WebRTC peers + HTTP webseeds).
// Loaded as an ES module. The vendor file is fetched + sha512-checked in CI (webtorrent@3.0.21), never committed.
// CI renames it to webtorrent.<sha7>.min.js (like linux.<sha>.js) so a stale service worker can't pair old/new code.
import WebTorrent from './vendor/webtorrent.min.js';

const $ = (id) => document.getElementById(id);
const TRACKERS = ['wss://tracker.openwebtorrent.com', 'wss://tracker.webtorrent.dev']; // probed alive 2026-12-05
const PLAYABLE = /\.(mp4|m4v|mov|webm)$/i;       // iPhone-native containers (webm: recent iOS only)
const VIDEO = /\.(mp4|m4v|mov|webm|mkv|avi|wmv|flv|ts|mpg|mpeg)$/i;
const STREAM_TIMEOUT_MS = 15000;                 // no frames by then → fall back to "play after download"
export const SINTEL =
  'magnet:?xt=urn:btih:08ada5a7a6183aae1e09d831df6748d566095a10&dn=Sintel' +
  '&tr=wss%3A%2F%2Ftracker.openwebtorrent.com&tr=wss%3A%2F%2Ftracker.webtorrent.dev' +
  '&ws=https%3A%2F%2Fwebtorrent.io%2Ftorrents%2F&xs=https%3A%2F%2Fwebtorrent.io%2Ftorrents%2Fsintel.torrent';

let client = null, server = null, current = null, ticker = null;
const T = window.pwaTorrent = { state: 'idle', mode: null, file: null, error: null, warnings: [], log: [] }; // read by tests
const note = (s) => { T.log.push(Math.round(performance.now()) + 'ms ' + s); if (T.log.length > 60) T.log.shift(); };

function line(text, cls) { const el = $('tLine'); el.textContent = text; el.className = cls || ''; }
const mb = (n) => (n / 1048576).toFixed(1);

async function ensureClient() {
  if (client) return;
  client = new WebTorrent();
  client.on('error', (e) => { T.error = String(e && e.message || e); note('client error: ' + T.error); line('שגיאה: ' + T.error, 'err'); });
  client.on('warning', (e) => { const w = String(e && e.message || e); note('client warning: ' + w); if (T.warnings.length < 30) T.warnings.push(w); });
  // Streaming goes through the page's service worker (sw.js imports WebTorrent's worker for /webtorrent/ URLs).
  if (!('serviceWorker' in navigator)) throw new Error('אין Service Worker בדפדפן הזה');
  const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((_, no) =>
    setTimeout(() => no(new Error('Service Worker לא עלה (נסה לרענן)')), 15000))]);
  note('sw ready, controller=' + !!navigator.serviceWorker.controller);
  if (!navigator.serviceWorker.controller) await new Promise((r) => {   // first visit: wait for clients.claim()
    navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }); setTimeout(r, 3000);
  });
  T.swControlled = !!navigator.serviceWorker.controller;
  server = client.createServer({ controller: reg });
  note('server created, controlled=' + T.swControlled);
}

function pick(files) {
  const vids = files.filter((f) => VIDEO.test(f.name)).sort((a, b) => b.length - a.length);
  return vids.find((f) => PLAYABLE.test(f.name)) || vids[0] || null;
}

function stats(t) {
  const pct = (t.progress * 100).toFixed(1);
  return `עמיתים ${t.numPeers} · ↓ ${mb(t.downloadSpeed)} MB/s · ${pct}% (${mb(t.downloaded)}/${mb(t.length)} MB)`;
}

async function play(magnet) {
  stop();
  T.state = 'starting'; T.mode = null; T.error = null;
  line('מתחבר…');
  try { await ensureClient(); } catch (e) { T.error = e.message; line('שגיאה: ' + e.message, 'err'); return; }
  const video = $('tVideo');
  note('add magnet');
  const added = client.add(magnet, { announce: TRACKERS }, (t) => {
    current = t;
    note('metadata: ' + t.files.length + ' files, peers ' + t.numPeers);
    const f = pick(t.files);
    if (!f) { T.state = 'novideo'; line('אין קובץ וידאו בטורנט הזה', 'err'); return; }
    T.file = { name: f.name, length: f.length };
    t.files.forEach((x) => { if (x !== f) x.deselect(); });   // only fetch the chosen file
    if (!PLAYABLE.test(f.name)) {                               // mkv/avi: can't play on iPhone
      T.state = 'unsupported';
      line('פורמט לא נתמך באייפון: ' + f.name, 'err');
      const a = $('tSave'); a.hidden = false; a.textContent = 'הורדה (' + mb(f.length) + ' MB)';
      a.onclick = () => saveWhenDone(t, f);
      return;
    }
    T.state = 'streaming'; T.mode = 'stream';
    $('tName').textContent = f.name + ' · ' + mb(f.length) + ' MB';
    video.hidden = false;
    f.streamTo(video);
    video.play().catch(() => {});                               // autoplay may need a tap on iOS; controls are shown
    const t0 = performance.now();
    const guard = setTimeout(() => {                            // streaming produced nothing → blob fallback
      if (video.currentTime > 0 || video.readyState >= 2) return;
      T.mode = 'blob'; line('סטרים לא עלה, מוריד ומנגן בסוף…');
      f.blob().then((blob) => {
        video.src = URL.createObjectURL(blob); video.play().catch(() => {});
      }).catch((e) => { T.error = e.message; line('שגיאה: ' + e.message, 'err'); });
    }, STREAM_TIMEOUT_MS);
    video.addEventListener('playing', () => {
      clearTimeout(guard);
      if (T.firstFrameMs == null) T.firstFrameMs = Math.round(performance.now() - t0);
    }, { once: true });
    ticker = setInterval(() => line(stats(t) + (T.mode === 'blob' ? ' · נגן אחרי הורדה' : '')), 1000);
    t.on('done', () => line(stats(t) + ' · הושלם ✓', 'ok'));
  });
  current = added;                                              // so stop() can destroy it before metadata
  added.on('warning', (e) => note('torrent warning: ' + (e && e.message || e)));
  added.on('error', (e) => { T.error = String(e && e.message || e); note('torrent error: ' + T.error); line('שגיאה: ' + T.error, 'err'); });
  added.once('wire', () => note('first peer wire'));
  added.once('download', () => note('first bytes'));
}

function saveWhenDone(t, f) {
  line('מוריד ' + f.name + '…');
  ticker = ticker || setInterval(() => line(stats(t)), 1000);
  f.blob().then((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
    line('הקובץ נשמר: ' + f.name, 'ok');
  }).catch((e) => line('שגיאה: ' + e.message, 'err'));
}

function stop() {
  clearInterval(ticker); ticker = null;
  if (current) { current.destroy(); current = null; }
  const v = $('tVideo'); v.pause(); v.removeAttribute('src'); v.load(); v.hidden = true;
  $('tSave').hidden = true; $('tName').textContent = '';
  T.state = 'idle'; T.mode = null; T.file = null; T.firstFrameMs = null;
}

$('tMagnet').value = SINTEL;
$('tForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const m = $('tMagnet').value.trim();
  if (!/^magnet:\?/i.test(m) && !/^https:\/\/\S+\.torrent$/i.test(m)) { line('צריך לינק magnet', 'err'); return; }
  play(m);
});
$('tStop').addEventListener('click', () => { stop(); line(''); });
T.play = play; T.stop = stop;
