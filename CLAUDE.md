# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

AppMusic is a Windows-only Electron 28 desktop app that downloads YouTube audio as MP3 using yt-dlp + ffmpeg. Plain JavaScript (CommonJS) with no bundler, framework, linter, or test suite. User-facing strings and error messages are in Spanish.

## Commands

```bash
npm install        # also runs electron-builder install-app-deps (postinstall)
npm start          # run the app in dev (electron .)
npm run build      # Windows NSIS installer → dist/AppMusic Setup x.x.x.exe
npm run icon       # regenerate assets/icon.ico from assets/icon.png
```

There are no tests or lint scripts; verify changes by running the app.

The repo lives on the Windows filesystem and `node_modules` holds Windows binaries, so `npm start` and `npm run build` must run with Windows Node. From WSL, Linux `npm run build` fails with "wine is required"; call the Windows npm instead: `cmd.exe /c "cd /d C:\Users\work\Documents\Github\alejojaimes\music-downloader-app && npm run build"`.

## Architecture

Three-layer Electron setup with `contextIsolation: true` and `nodeIntegration: false`:

- **`main.js`**: the main process. It owns everything that touches the OS: spawning yt-dlp, filesystem operations, the history file, and dialogs. All logic is exposed as IPC handlers (`ipcMain.handle` for request/response, `ipcMain.on` for the frameless window controls).
- **`preload.js`**: the only bridge. It exposes `window.electronAPI` through `contextBridge`. Adding a feature that needs the main process means touching all three files: a handler in `main.js`, a method in `preload.js`, and the call in `renderer/app.js`. Event subscriptions (`onProgress`, `onYtDlpStatus`) keep a single listener reference and replace it on each call, to avoid leaks.
- **`renderer/`**: vanilla HTML/CSS/JS with a strict CSP in `index.html`. `app.js` drives three tabs: download (preview + quality select), copy (list/search/copy/delete MP3s), and history (search/re-download/clear).

The README has the full table of IPC channels.

### External binaries

- **yt-dlp** is not bundled. On first launch (after `did-finish-load`), `ensureYtDlp()` downloads `yt-dlp.exe` from GitHub's latest release into `app.getPath('userData')` (`%APPDATA%\AppMusic\`). It downloads it again whenever the file is older than `YTDLP_MAX_AGE_MS` (3 days), because old builds start getting HTTP 403 from YouTube; if that update fails, the app keeps using the existing binary. It then reports status to the renderer over `app:ytdlp-status`. IPC handlers throw until `ytDlpPath` is set.
- **ffmpeg** comes from `ffmpeg-static`. In dev it resolves via `require('ffmpeg-static')`; when packaged it comes from `process.resourcesPath/bin/ffmpeg.exe`, copied there by `extraResources` in `electron-builder.yml`. If you change how ffmpeg is located, update both paths.

### Download flow

`yt:download` first runs `--dump-json` to get the title, which is used for the sanitized filename and the history entry. It then spawns yt-dlp with `--newline`, parses stdout with `PROGRESS_RE`, and pushes `yt:progress` events with `phase` set to `download`, `converting` or `done`. Only one download runs at a time; the guard is the `isDownloading` flag in main, with a separate flag in the renderer. Quality is `'128'` or `'320'`. `yt:getInfo` also returns `maxAudioBitrate` from the source formats, and the renderer uses it to limit which quality options it offers.

### Data locations

- Downloads go to `~/Downloads/AppMusic/` (`DOWNLOAD_DIR`). The copy tab lists only `.mp3` files from here.
- History is `history.json` in userData, newest first, capped at 500 entries. `history:get` adds a `fileExists` field to each entry when it is read. Entries saved since the redesign also store `thumbnail` and `size`; for older entries without a thumbnail, the renderer (`entryThumb`) builds one from the YouTube video id.

### Gotchas

- The `files:move` IPC channel and the `moveFiles` API **copy** files and do not move them. This behavior changed in v1.1.0; the names were kept.
- Packaged `files` are listed explicitly in `electron-builder.yml`. A new top-level source file must be added there or it will be missing from the build.
- When releasing, update the version in `package.json`, the releases table in `README.md`, and the download link in `INSTALL.md`. Commits follow Conventional Commits (`feat(ui):`, `chore(release):`, `docs:`).
