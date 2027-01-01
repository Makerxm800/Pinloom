<p align="center">
  <img src="assets/icons/icon.png" alt="Pinloom icon" width="128" height="128">
</p>

<h1 align="center">Pinloom</h1>

<p align="center">
  <strong>Snip. Mark. Pin.</strong>
</p>

<p align="center">
  A fast, private screenshot, annotation and screen-pin tool<br>
  for Windows, macOS and Linux.
</p>

<p align="center">
  <a href="https://github.com/Makerxm800/Pinloom/releases/latest"><strong>Download the latest release</strong></a>
  ·
  <a href="#features">Features</a>
  ·
  <a href="#hotkeys">Hotkeys</a>
  ·
  <a href="#build-from-source">Build from source</a>
</p>

Pinloom captures any part of your screen, lets you mark it up, then copies it, saves it, or pins it on top of everything else so you can keep it in view while you work. Everything runs locally on your computer — no account, no telemetry.

<p align="center">
  <img src="docs/screenshots/hero.png" alt="Pinloom — History and Settings popup" width="720">
</p>

## Screenshots

| History | Settings popup |
| --- | --- |
| ![Pinloom History in dark theme](docs/screenshots/history-dark.png) | ![Pinloom Settings popup in dark theme](docs/screenshots/settings-popup-dark.png) |
| **Annotation toolbar + save format picker** | **Move toggle** |
| ![Pinloom annotation toolbar with the PNG/JPG/WebP/GIF format picker open](docs/screenshots/toolbar-format-picker.png) | ![Pinloom Move toggle with selection handles](docs/screenshots/move-toggle.png) |
| **History in light theme** | |
| ![Pinloom History in light theme](docs/screenshots/history-light.png) | |

## Download

Get the newest version from **[Releases](https://github.com/Makerxm800/Pinloom/releases/latest)**:

| System | Download |
| --- | --- |
| Windows | `Pinloom-Setup-…-x64.exe` (installer) or `Pinloom-Portable-…-x64.exe` (no install) |
| macOS | `Pinloom-…-mac-arm64.dmg` (Apple Silicon) or `Pinloom-…-mac-x64.dmg` (Intel) |
| Linux | `Pinloom-…-linux-x86_64.AppImage` or the `.tar.gz` |

> The builds are not code-signed yet, so Windows SmartScreen or macOS Gatekeeper may ask for confirmation the first time you open Pinloom. On macOS, allow Screen Recording in **System Settings → Privacy & Security** when asked.

## How it works

1. Press **`F1`** anywhere to start a capture.
2. Drag to select an area — or hover and click a highlighted window, pane or button to snap to it exactly.
3. Mark it up with shapes, arrows, text, callouts or redaction blocks.
4. Press **`Enter`** to copy it, **`Ctrl/Cmd+S`** to save it, or **`Ctrl/Cmd+P`** to pin it on screen.

That is the whole flow. Everything below is extra power when you want it.

## Features

### Capture

- **Smart snapping** — Pinloom detects windows, panes, cards and controls from the screenshot itself and highlights them as you hover. Click to capture one exactly, or hold `Alt` to select freely. No accessibility permission needed.
- **Magnifier + colour picker** — an 8× loupe shows the exact pixel, its coordinates and its colour while you select. Press `C` to copy the colour as HEX, RGB or HSL.
- **Pixel-perfect adjust** — nudge a selection one source pixel at a time with the arrow keys and `W A S D`, so HiDPI captures stay exact.
- **Replay earlier snips** — step back through your last captures with `[` / `]` and select from them again.
- **Repeat last region** — press `F4` to capture the same area again and copy it.
- **Save as PNG, JPG, WebP or GIF** with a clear format picker, or copy straight to the clipboard.
- **Move / resize toggle** — drag the selected area or its handles after selecting, with a visible Snap toggle beside it.
- **Capture delay** — optional 3s or 5s countdown (cancellable) so you can open a menu before the shot.

### Annotate

- Rectangle, ellipse, line, arrow, freehand pen, highlighter and text labels.
- **Numbered callouts** with optional leader lines and labels; they renumber themselves if you erase one.
- **Redaction** with mosaic and blur blocks to hide private details.
- Line styles (solid, dashed, dotted), fills, drop shadow, custom colours and saved style presets.
- **Eraser** that removes whole annotations, with full undo/redo.

### Pin anything on screen

- Press **`F2`** to pin whatever is on your clipboard: an image, an animated GIF, a colour value, plain text or rich text.
- Pins float above other windows. Drag them, resize from the corners, zoom with the wheel, change opacity, rotate, flip, shrink to a thumbnail, or make them click-through.
- **Pin groups** — move, rotate, flip or close several pins together.
- Pins are restored after a restart, with their size, position and group.
- **Offline OCR** — read the text out of a pinned image and copy it or pin it as text.
- **QR code and barcode scanning** from pinned images, also fully offline.

### Private by design

- No account, no telemetry, no tracking. Captures, history and pins never leave your computer.
- The only network feature is the update check in Settings, and it only runs when you press the button.
- **Portable mode** keeps Pinloom's data — settings, history, pins, saves, updates and app cache/session/logs — in a `Pinloom-data` folder beside the app instead of your user profile. The only exceptions are things the operating system owns: a start-on-login entry if you turn it on (on Linux that entry lives in your user config folder), a temporary single-instance lock file, and any save folder you deliberately choose outside `Pinloom-data`. A portable copy only ever updates with the Portable build, never the Setup installer.
- Capture history (last 100) lives locally, with search, sort, favorites, Grid/List view, and quick re-copy, re-pin, save, reveal-in-folder or delete. Double-click a capture to open it.
- **Dark, Light or Device theme, plus official styles** (Ocean, Meadow, Sunset, Crimson, Rose, Graphite) — Device follows your system theme live; a style repaints the whole app including borders, capture overlay, pins and window frame. History is the main window; Settings opens as a popup from the gear button in the top corner.
- **Tray icon you control** — turn "Show tray icon" off in Settings and it is removed and stays removed; closing the window then quits like a normal app.
- **Rounded corners by default** — choose Rounded, Soft or Square for pins, the selection frame and rectangle marks.
- **Pin an image…** from a file, and an optional screenshot flash when a capture lands.
- **Screenshot file name** — saves default to `Pinloom screenshot 2027-01-01 08-30.png`; change the text in Settings (`{date}` / `{time}` fill in automatically).
- **Interface size** — Compact, Normal or Large for buttons, text and spacing, capture toolbar included.
- **Info button** — everything about Pinloom in one popup, with only the latest update's changes.

## Hotkeys

| Key | Action |
| --- | --- |
| `F1` | Start a capture |
| `F2` | Paste clipboard as a pin |
| `F3` | Hide or show all pins |
| `F4` | Repeat the last region and copy it |
| Drag / click a highlighted box | Select an area / capture that UI element |
| `Alt` (hold) | Ignore snapping while selecting |
| `S` | Turn snapping on or off |
| `[` / `]` | Replay earlier / newer snips |
| `C` / `Shift+C` | Copy colour under cursor / cycle HEX → RGB → HSL |
| `R` `O` `L` `A` `P` `T` `N` `H` `M` `B` `E` | Rectangle, ellipse, line, arrow, pen, text, callout, highlighter, mosaic, blur, eraser |
| `G` | Move / resize the selected area (drag, handles, or pixel keys) |
| `M` | Turn the magnifier on or off while selecting |
| `Ctrl/Cmd+Z` / `Ctrl/Cmd+Shift+Z` | Undo / redo |
| `Enter` | Copy the image |
| `Ctrl/Cmd+S` / `Ctrl/Cmd+P` | Save / pin to screen |
| `Esc` | Cancel or close |

On a pin: `R` rotate, `H` / `V` flip, `G` groups, `T` thumbnail, `X` click-through, `Esc` close.

Every global hotkey can be changed in **Settings → Global hotkeys**. The screenshot hotkey is required; the others can be turned off.

## Command line

```text
--screenshot        Open the capture overlay now
--paste             Pin the current clipboard content
--region x,y,w,h    Capture a region, save it as PNG, copy it and quit
                    (add --out <file> and/or --no-copy)
--history           Open Pinloom (History is the main window)
--settings          Open Pinloom with the Settings popup open
--portable          Force portable mode for this launch
--help              Show help and exit
```

## Known limits

- Snapping is visual (pixel-based), so some custom-drawn controls may not snap. Free selection always works.
- GIF **saving** writes a static image; animated GIF **pins** keep their animation when pasted as a GIF or file path.
- OCR uses a bundled English model and runs locally; accuracy depends on image size and contrast.
- On Linux Wayland, capture and global shortcuts depend on the desktop portal; X11 works directly.
- Builds are unsigned for now (see the download note above).

## Build from source

You need Node.js 20 or newer and npm.

```bash
npm ci
npm start          # run Pinloom (starts in the tray)
npm test           # unit tests
npm run dist:win   # Windows installer + portable exe
npm run dist:mac   # macOS DMGs (Intel + Apple Silicon)
npm run dist:linux # Linux AppImage + tar.gz
```

Pinloom is built with Electron and plain JavaScript. The main process owns OS access (capture, hotkeys, tray, pins, history, updates); every renderer is small and sandboxed; pure logic lives in shared modules with unit tests. Offline OCR uses Tesseract.js with a bundled English model, and QR/barcode decoding uses zxing-wasm.

## License

MIT © 2026 Moustafa Haidar. See [LICENSE](LICENSE).

Pinloom is an original implementation. It follows the capture-and-pin workflow that Snipaste popularised, but shares no code, assets or UI files with Snipaste or any other product.

Bundled third-party components (all local, no telemetry): [tesseract.js](https://github.com/naptha/tesseract.js) and Tesseract OCR (Apache-2.0), the English OCR model from [tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) (Apache-2.0), and [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) (Apache-2.0).
