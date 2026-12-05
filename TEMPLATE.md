# Using this repo as a template

This repo is a base for any installable PWA (iPhone, iPad, Android, desktop) that can run a small
Linux in the background. Frozen reference: tag `base-v1` / branch `base-v1-stable`.

Create a new app with **Use this template** on GitHub, then change the items below.

## Must change

| File | What |
|---|---|
| `CNAME` | Your domain, or **delete the file** to use `<user>.github.io/<repo>`. Leaving it copies this app's domain. |
| `manifest.webmanifest` | `name`, `short_name`, `theme_color`, `background_color` |
| `index.html` | `<title>`, `apple-mobile-web-app-title`, header text, `VERSION` |
| `icon.svg`, `icon-180/192/512.png` | Your icons (180 is the iPhone home-screen icon) |

Then in the new repo: **Settings → Pages → Source: GitHub Actions**.

## Usually change

| File | What |
|---|---|
| `linux.js` → `ACTIONS` | Buttons that run commands silently in Linux. One line each: `{ label, cmd, parse }`. Each command runs in its own subshell, so it can't break the user's shell. |
| `linux.js` → `RELAY_DEFAULT` | A `wisps://…` relay URL for internet inside Linux. Empty means no network. `?relay=…` overrides it for testing. |
| `linux/build.sh`, `linux/init` | Kernel options and what starts at boot. Changing anything under `linux/` builds a new kernel release in CI (about 2.5 min, once). |

## Leave as is

- `sw.js` and the per-deploy `linux.<sha>.js` naming in `.github/workflows/pages.yml`. They make sure a
  new page never runs with old cached code.
- The emulator files (v86, BIOS, xterm) are fetched and checksum-verified in CI. Nothing large is committed.

## What you get

- **Install flow:** opened in a browser tab, the app shows how to add it to the home screen. On iOS that's
  Share → scroll → Add to Home Screen. Opened from the home screen, it shows a ✓.
- **Linux:** Alpine Linux 3.25 (i386) boots in the browser via v86 in about 2–3 s. The first launch
  downloads about 8.3 MB; later launches work offline.
- **Terminal:** hidden by default and opened with a button.
- **Test mode:** `?linux=1` boots Linux in a normal browser tab.
