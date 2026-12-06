# Platform notes

Facts about the BUSY Bar that Focus Cafe's code depends on, and how each was checked: **[emu]** measured in BUSY Bar
Emulator 0.1.0-beta.8 (firmware 1.5.1 unless noted), **[spec]** from the firmware's OpenAPI, **[docs]** from the
linked page, **[src]** from source. The app has not run on a physical BUSY Bar, and the emulator's timings come from
its model of a bar's speed
([differences.md](https://github.com/busy-app/busybar-emulator/blob/main/public-docs/differences.md)).

## Drawing

- The `xpmbitmap` element takes XPM2 text with at most 32 colors. A color of `none` is transparent, and elements
  stack by `z_index`. It is in the 1.3.1, 1.4.1 and 1.5.1 specs. **[spec][emu]**
- Every draw request costs about 30 ms before any pixels. A full 72x16 bitmap takes 38 to 40 ms, one 12x16 tile 33
  to 35 ms, six tiles in one request 48 to 51 ms, and the 160x80 back screen about 100 ms (165 ms on 1.3.1). So
  changed elements go out together, in one request at a time. **[emu]**
- JavaScript is slow: a loop over all 1,152 front pixels takes about 55 ms, and building a full-frame XPM string
  about 42 ms. So the scene is never rendered again on each tick. It is a list of keyed layers, their XPM text is
  cached, and only layers whose key changed are sent (`bar-app/src/core/scene.ts`, `bar-app/src/display.ts`).
  **[emu]**
- The back display is 160x80 in 16 grays. Its right 12 px are covered by the firmware's status bar. When an app
  draws nothing there, the bar mirrors the front. **[emu]**
- The `tiny` font in a dim color does not read over a bitmap, so the café's corner label (minutes, a countdown, MENU)
  and DEMO are drawn in a 3x5 pixel font. **[emu]**
- Firmware 1.3.1 clears the app's screen on a short Back, so the app draws everything again after one. **[emu]**

## Input

- A short press arrives as `press`, `short`, `release`. A hold arrives as `press`, `long`, then `repeat` about every
  200 ms, then `release`. The wheel sends a `delta` of +1 or -1. **[emu]**
- A long Back force-quits the app from outside, so the app never sees it.
  [Developer reference](https://developer.busy.app/javascript-applications.html) **[docs]**
- After the short Back that ends the app, its `release` still arrives: code that stops timers must run only once.
  **[emu]**

## Lifecycle

- Starting a BUSY session quits the app, and the bar does not start it again afterwards. So everything that matters
  (the seat's credentials, the table code, a running timer, today's pastries, the regulars) is in localStorage, and
  the next launch resumes from it. **[emu]**
- localStorage is one JSON file, rewritten whole on every `setItem`, and it passes through the heap. The store stays
  under about 2 KiB and is written on changes, never on a tick. **[src][emu]**

## JavaScript

- The engine is JerryScript, and busy-cli builds to an `es2020` target with no polyfills. Classes, Map and Set,
  typed arrays, generators and template strings work. Missing: `Intl`, `TextEncoder`, `crypto`, `performance`,
  `queueMicrotask`. **[emu][src]**
- On firmware 1.4.1, busy-lib's default 3 s request timeout fired on calls to the bar's own API while the app read a
  large HTTPS response, and the bar's missing `Response.clone()` turned each failure into
  `TypeError: Expected a function`. BUSY lists this as "being looked into" and suggests calling the API with `fetch`
  until then, so the app uses plain `fetch` (`bar-app/src/bar.ts`). **[docs]** busy-lib only creates an
  `AbortController` when its timeout is above 0 (`createClient.js`, busy-lib 0.21.1). **[src]**
- Passing `headers: undefined` makes `fetch` throw, so the key is left out. **[emu]**

## Memory

- The heap is 128 KiB unless the manifest asks for more (`heap_size_kib`, up to 512). This app asks for 160.
  Running out is fatal and cannot be caught: the app ends and the bar restarts. **[emu]**
- The exit line in the log reports the heap's peak. The worst case measured (six at the table, two seats uploading
  49 events each at once, then the menu) peaks at 117.0 of 160 KiB, and a demo cycle at 106.6. **[emu]**
- A 40 KiB fetch response ran out of memory, and 16 KiB parsed fine. So a sync response stays under about 8 KiB: at
  most 50 events, short keys, and `more: true` for the rest (`bar-app/src/core/wire.ts`). **[emu]**
- Bitmaps are cached as XPM text. 64 entries cost about 13 KiB of the heap, and 24 (the oldest dropped first)
  showed no visible cost, so the cache holds 24. **[emu]**

## Network

- A bar's `fetch` gives up after 5 s without data and does not follow redirects. On firmware 1.3.1 a chunked or
  gzipped answer crashes the app. So the server sends plain `Content-Length` bodies, never sleeps, and the app's
  server URL is the final `https://` address. **[emu]**
- HTTPS with a Let's Encrypt certificate works. The server's chain ends at ISRG Root X2, which is in the CA bundle
  of firmware 1.3.1, 1.4.1 and 1.5.1. **[src][emu]**
- `GET /api/time` returns the bar's local time with its UTC offset. That is where the coarse timezone comes from,
  with no location. **[emu]**

## Audio

- `POST /api/audio/play` plays a `.snd` file: headerless 16-bit little-endian mono PCM at 44.1 kHz. A new play
  replaces the one playing, and there is no loop flag. It answers 200 even when the file is missing. **[spec][emu]**
- `tools/make-sounds.ts` synthesizes both sounds at about 20% of full scale, so they stay soft whatever the bar's
  volume. The emulator plays nothing aloud, so loudness on a real bar is unverified.

## Settings

- The app reads its settings with `GET /api/apps/settings` and cannot write them. **[emu][docs]**
- Text settings can be edited only on the bar's web page (Apps tab), which is why a friend types a table code
  there. **[docs]**

## Catalog build

- The catalog builds only the app's folder, offline: `npm ci --ignore-scripts`, then `busy-cli build`. So the code
  the server shares with the app lives inside it, in `bar-app/src/core/`. **[src]**

## Colors

- Solarized uses Ethan Schoonover's published values
  ([altercation/solarized](https://github.com/altercation/solarized)), and Nord its published Polar Night, Frost and
  Aurora values ([nordtheme.com](https://www.nordtheme.com/docs/colors-and-palettes)). Blue hour (the default), Teal
  study and Espresso are this app's own.
- A theme changes only the room's 16 colors (`ROOM_INDEX` in `bar-app/src/core/palette.ts`). The critters' coats, the
  pastries, full mugs and the lights keep theirs.
