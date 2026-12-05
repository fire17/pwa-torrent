// Live end-to-end test of the deployed PWA Torrent, run ON THE GITHUB ACTIONS RUNNER (never locally).
// Usage: BROWSER=chrome|chromium|webkit SITE=https://torrent.akeyo.io OUT=out node tests/live.mjs
// Writes OUT/result-<browser>.json + screenshots. Exit code 1 if any check fails.
import { chromium, webkit, devices } from 'playwright';
import fs from 'node:fs';

const BROWSER = process.env.BROWSER || 'chrome';
const SITE = (process.env.SITE || 'https://torrent.akeyo.io').replace(/\/$/, '');
const OUT = process.env.OUT || 'out';
const PLAY_BUDGET_MS = 150000;
fs.mkdirSync(OUT, { recursive: true });

const R = { browser: BROWSER, site: SITE, started: new Date().toISOString(), checks: {}, torrent: {}, linux: {}, errors: [] };
const check = (name, ok, detail) => { R.checks[name] = { ok: !!ok, detail }; console.log((ok ? 'PASS ' : 'FAIL ') + name, detail ?? ''); };
const shot = (page, name) => page.screenshot({ path: `${OUT}/${BROWSER}-${name}.png` }).catch((e) => R.errors.push('screenshot ' + name + ': ' + e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const iphone = devices['iPhone 14'];
const type = BROWSER === 'webkit' ? webkit : chromium;
const launch = BROWSER === 'chrome' ? { channel: 'chrome' } : {};   // Google Chrome has H.264/AAC; bundled Chromium does not
const { defaultBrowserType, ...ctxOpts } = iphone;

async function noHScroll(page, label) {
  const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, iw: innerWidth }));
  check('no-hscroll:' + label, m.sw <= m.cw + 1, m);
}

const browser = await type.launch(launch);
R.version = browser.version();
try {
  // ---------- 1. Torrent: Sintel magnet streams and keeps playing ----------
  {
    const ctx = await browser.newContext(ctxOpts);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => R.errors.push('pageerror: ' + e.message));
    R.console = [];
    page.on('console', (m) => {
      const s = m.type() + ': ' + m.text().slice(0, 300);
      if (R.console.length < 80) R.console.push(s);
      if (m.type() === 'error') R.errors.push('console ' + s);
    });
    page.on('requestfailed', (q) => R.errors.push('requestfailed: ' + q.url().slice(0, 160) + ' ' + (q.failure() && q.failure().errorText)));
    page.on('response', (r) => { if (r.status() >= 400) R.errors.push('HTTP ' + r.status() + ' ' + r.url().slice(0, 160)); });
    const tNav = Date.now();
    await page.goto(SITE + '/', { waitUntil: 'load', timeout: 60000 });
    R.torrent.ver = await page.textContent('#ver');
    await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 20000 })
      .then(() => { R.torrent.swControlled = true; }).catch(() => { R.torrent.swControlled = false; });
    check('sw-controls-page-on-first-visit', R.torrent.swControlled);
    await shot(page, '1-home');
    await noHScroll(page, 'home');
    // The iPhone UA opens the "add to home screen" sheet; close it like a user would, then press play.
    if (await page.isVisible('#closeBtn')) await page.click('#closeBtn');
    const magnet = await page.inputValue('#tMagnet');
    check('sintel-magnet-prefilled', magnet.includes('08ada5a7a6183aae1e09d831df6748d566095a10'));
    const tClick = Date.now();
    await page.click('#tForm button[type=submit]');

    let firstPlayMs = null, autoplayNudged = false, last = null, samples = [];
    while (Date.now() - tClick < PLAY_BUDGET_MS) {
      await sleep(500);
      last = await page.evaluate(() => {
        const v = document.getElementById('tVideo'), T = window.pwaTorrent || {};
        return { t: v.currentTime, rs: v.readyState, paused: v.paused, src: (v.currentSrc || '').slice(0, 120),
          verr: v.error && (v.error.code + ' ' + v.error.message), state: T.state, mode: T.mode, err: T.error,
          file: T.file, firstFrameMs: T.firstFrameMs, line: document.getElementById('tLine').textContent };
      });
      // Autoplay can be refused (no gesture survived the async magnet resolve): tap the video like an iPhone user.
      // Recorded as autoplayNudged / mutedFallback so the report says exactly what was needed.
      if (last.paused && last.src && last.state === 'streaming' && !autoplayNudged && Date.now() - tClick > 3000) {
        autoplayNudged = true;
        await page.tap('#tVideo').catch(() => page.click('#tVideo').catch(() => {}));
        await sleep(1000);
        const still = await page.evaluate(() => document.getElementById('tVideo').paused);
        if (still) {
          R.torrent.mutedFallback = true;
          await page.evaluate(() => { const v = document.getElementById('tVideo'); v.muted = true; return v.play().catch((e) => String(e)); });
        }
      }
      if (firstPlayMs == null && last.t > 0) firstPlayMs = Date.now() - tClick;
      if (samples.length < 400) samples.push([Date.now() - tClick, +last.t.toFixed(2), last.rs, last.mode]);
      if (last.t > 2 || last.verr) break;
    }
    if (last && last.t > 0) await shot(page, '2-playing');
    const t1 = last ? last.t : 0;
    await sleep(4000);
    const after = await page.evaluate(() => {
      const v = document.getElementById('tVideo'), T = window.pwaTorrent || {};
      return { t: v.currentTime, line: document.getElementById('tLine').textContent, mode: T.mode,
        appLog: T.log || null, warnings: T.warnings || null, appSwControlled: T.swControlled };
    });
    R.torrent.appLog = after.appLog; R.torrent.wtWarnings = after.warnings; R.torrent.appSwControlled = after.appSwControlled;
    await shot(page, '3-after');
    const peers = /עמיתים (\d+)/.exec(after.line);
    Object.assign(R.torrent, {
      navToClickMs: tClick - tNav, timeToFirstFrameMs: firstPlayMs, timeToPlay2sMs: t1 > 2 ? samples.at(-1)[0] : null,
      appFirstFrameMs: last && last.firstFrameMs, mode: after.mode, peers: peers ? +peers[1] : null, statusLine: after.line,
      file: last && last.file, src: last && last.src, videoError: last && last.verr, appError: last && last.err,
      autoplayNudged, currentTimeAtCheck: t1, currentTimeAfter4s: after.t, samples: samples.filter((_, i) => i % 4 === 0),
    });
    check('video-passes-2s', t1 > 2, { t1, verr: last && last.verr, mode: after.mode });
    check('video-keeps-advancing', after.t > t1 + 1, { t1, t2: after.t });
    check('stream-mode-reported', !!after.mode, after.mode);
    await noHScroll(page, 'playing');
    await page.click('#tStop').catch(() => {});
    await ctx.close();
  }

  // ---------- 2. ?linux=1 still boots Alpine; terminal hidden by default ----------
  {
    const ctx = await browser.newContext(ctxOpts);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => R.errors.push('linux pageerror: ' + e.message));
    const t0 = Date.now();
    await page.goto(SITE + '/?linux=1', { waitUntil: 'load', timeout: 60000 });
    if (await page.isVisible('#closeBtn')) await page.click('#closeBtn');
    let ok = false;
    try {
      await page.waitForFunction(() => /לינוקס פועל ✓/.test(document.getElementById('linuxLine').textContent), null, { timeout: 300000 });
      ok = true;
    } catch (e) { R.linux.timeout = true; }
    R.linux.ms = Date.now() - t0;
    R.linux.appBootMs = await page.evaluate(() => window.pwaLinuxBootMs ?? null);
    R.linux.line = await page.textContent('#linuxLine');
    check('linux-running', ok, R.linux);
    const termHidden = await page.evaluate(() => { const b = document.getElementById('linuxBox'); return b.hidden && getComputedStyle(b).display === 'none'; });
    check('terminal-hidden-by-default', termHidden);
    await noHScroll(page, 'linux');
    await shot(page, '4-linux');
    await ctx.close();
  }
} catch (e) {
  R.errors.push('fatal: ' + (e.stack || e.message));
  check('no-fatal', false, e.message);
} finally {
  await browser.close();
  R.finished = new Date().toISOString();
  R.pass = Object.values(R.checks).every((c) => c.ok);
  fs.writeFileSync(`${OUT}/result-${BROWSER}.json`, JSON.stringify(R, null, 2));
  console.log(JSON.stringify({ browser: BROWSER, version: R.version, pass: R.pass, torrent: { ...R.torrent, samples: undefined }, linux: R.linux, errors: R.errors.slice(0, 25), console: (R.console || []).slice(0, 25) }, null, 2));
  process.exit(R.pass ? 0 : 1);
}
