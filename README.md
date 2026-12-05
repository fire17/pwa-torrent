# PWA Torrent

Paste a magnet link and watch the video while it downloads, in an installable PWA (iPhone, iPad, Android, desktop).
Built from the PWA Linux template (base-v1); the small Alpine Linux still boots in the background.

- Torrents run **in the page** with [WebTorrent](https://webtorrent.io) (MIT, pinned and self-hosted, checksum-verified in CI).
- Browser limits: only peers that speak WebRTC, plus HTTP(S) webseeds. Torrents whose peers are all classic TCP/UDP
  clients will not start in a browser.
- iPhone plays mp4/mov (H.264/HEVC). mkv/avi can be downloaded but not played.

License: MIT
