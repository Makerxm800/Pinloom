# Pinloom

**Snip. Mark. Pin.**

Pinloom is a free, open-source (MIT) desktop screenshot, annotation, and screen-pinning tool for Windows, macOS, and Linux. It is built with Electron and plain JavaScript, runs locally, and sends no telemetry. The only network feature is the manual stable-release update check in Settings.

> Pinloom was called SnapPin in early development. The app name, app ID, data folder, and repository now use **Pinloom**.

---

## Architecture

Pinloom keeps the main process responsible for OS access and keeps every renderer small, sandboxed, and feature-focused. Pure logic lives in shared modules that work in both Node and the browser, so it can be unit-tested without Electron.

### Folder structure

```text
pinloom/
├── src/
│   ├── main/                    Electron main process modules
│   │   ├── main.js              Windows, capture session, pins, tray, IPC
│   │   ├── paths.js             Portable/profile storage layout
│   │   ├── settings.js          Hotkey and settings validation/store
│   │   ├── history.js           On-disk capture history + thumbnails
│   │   ├── updater.js           Stable GitHub release check/download/verify
│   │   └── capture-errors.js    Friendly capture/hotkey error messages
│   ├── preload/                 contextBridge APIs (overlay, pin, gallery/settings)
│   ├── renderer/                Sandboxed UI windows
│   │   ├── overlay.*            Capture overlay: selection, snapping, loupe,
│   │   │                        colour picker, history replay, annotation editor
│   │   ├── pin.*                Floating pinned windows (images and colour swatches)
│   │   ├── gallery.*            Capture history gallery
│   │   ├── settings.*           Settings and stable-update panel
│   │   └── ui.css               Shared tokens, buttons, toast, motion base
│   └── shared/                  Pure, testable modules (Node + browser UMD)
│       ├── geometry.js          Pin placement, resize, zoom, clamping
│       ├── ui-detect.js         Visual UI-region detector, snapping helpers
│       ├── color.js             Colour parse/format (HEX, RGB, HSL, names)
│       └── gif.js               Static GIF89a encoder (216-colour palette, LZW)
├── scripts/generate-icons.js    Brand icon generator
├── assets/icons/                App and tray icons
├── build/                       Installer icons (ICO, ICNS, PNG set)
├── test/                        node:test unit tests + Playwright Electron e2e
├── electron-builder.yml         Windows/macOS/Linux packaging targets
└── .github/workflows/build.yml  Test, build matrix, stable release job
```

### How the parts connect

| Layer | Responsibility |
| --- | --- |
| Main process | Captures each display with `desktopCapturer`, opens one frameless overlay per display, owns global hotkeys, tray, clipboard, pins, history, saves, and updates. |
| Preloads | Expose only the IPC calls each window needs. No Node access in renderers. |
| Overlay renderer | Freezes the capture as an image, lets the user select from the live screen or an earlier snip, shows the magnifier/colour HUD, detects UI regions from pixels, and hosts the annotation editor. |
| Shared modules | Geometry, colour conversion, UI detection, GIF encoding, annotation styles, callout numbering, bounds and eraser hit-testing. Pure functions with unit tests. |
| Storage | Settings JSON, PNG capture history + JPEG thumbnails, and saves. Portable mode keeps everything in `Pinloom-data`. |

### Phase roadmap

The full product is split into four phases. Phases 1 and 2 are complete; the repo already contains working parts of Phase 3.

1. **Phase 1 — Core Capture (complete)**
   - Global capture hotkey, one overlay per display, HiDPI-aware pixel mapping.
   - Visual UI element detection and hover snapping to windows, panes, cards, and controls.
   - Drag selection, click-to-capture a highlighted UI box, pixel fine-tuning with arrow keys and WASD.
   - Magnifier loupe with zoomed pixels, coordinates, and the colour under the cursor.
   - Built-in colour picker with HEX / RGB / HSL formats, copy value, and clipboard colour → solid swatch pin.
   - In-overlay history playback of earlier snips (`[` / `]` / PageUp / PageDown).
   - Copy, pin, and save as PNG, JPG, WebP, or GIF.
   - Clipboard image and colour paste as floating pins (F2, tray, or `--paste`).

2. **Phase 2 — Annotations & Redaction (complete)**
   - Shapes: rectangle, ellipse, straight line, arrow.
   - Freehand: pen, text label, numbered callouts, highlighter.
   - Redaction: mosaic and blur blocks.
   - Eraser tool removes whole annotations under the cursor (drag to sweep).
   - Undo and redo stack (buttons plus `Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`, `Ctrl+Y`) for drawing, text and erasing.
   - Style panel for new annotations: line style solid / dashed / dotted, fill none / soft / solid, and an optional drop shadow. Applies to rectangles, ellipses, lines, arrows and callouts.
   - Colour palette and stroke, text, block or callout size.
   - Later polish: leader lines and renumbering for callouts, custom colour picker, and saved style presets.

3. **Phase 3 — Floating Paste Windows (in progress)**
   - Working now: clipboard image pins and colour swatch pins, always-on-top frameless windows, drag, resize, mouse-wheel zoom, opacity, close.
   - Still planned: plain text and HTML/rich-text pins, animated GIF pins, rotate and flip, thumbnail mode, click-through mode, hide/show-all, pin groups, and keyboard transforms.

4. **Phase 4 — OCR & Extras (planned)**
   - Offline OCR on a selected region or pinned image (planned: local Tesseract.js).
   - Barcode and QR decoding from captures and pins (planned: WASM decoder).
   - Fully customizable hotkey map, repeat-last-region and region CLI capture, and more utilities.

---

## Feature guide

### Default hotkeys

| Where | Key | Action |
| --- | --- | --- |
| Anywhere | `F1` | Start a capture (changeable in Settings) |
| Anywhere | `F2` | Paste clipboard as a pin (image or colour value) |
| Selecting | Drag | Draw a selection |
| Selecting | Click a highlighted box | Capture that detected UI element |
| Selecting | `Alt` (hold) | Bypass UI snapping |
| Selecting | `S` | Turn UI snapping on/off |
| Selecting | `[` / `]` or `PageUp` / `PageDown` | Replay newer / earlier snips |
| Selecting | `C` | Copy the colour under the cursor in the current format |
| Selecting | `Shift+C` | Cycle colour format: HEX → RGB → HSL |
| Selecting | `Esc` | Cancel capture |
| Editing | `R` `O` `L` `A` `P` `T` `N` `H` `M` `B` `E` | Rectangle, ellipse, line, arrow, pen, text, numbered callout, highlighter, mosaic, blur, eraser |
| Editing | `G` | Adjust the selected area pixel by pixel |
| Editing | `Ctrl/Cmd+Z` | Undo the last annotation or eraser step |
| Editing | `Ctrl/Cmd+Shift+Z` or `Ctrl+Y` | Redo |
| Editing | Style button (sliders icon) | Open the line / fill / shadow style panel; `Esc` closes it without cancelling the capture |
| Editing | `Enter` or `Ctrl/Cmd+C` | Copy the image |
| Editing | `Ctrl/Cmd+S` | Save in the chosen format |
| Editing | `Ctrl/Cmd+P` | Pin to the screen |
| Adjusting area | Arrow keys / `W A S D` | Move the area / grow that edge by one image pixel |
| Adjusting area | `Shift` + key | Move by 10 image pixels |
| Adjusting area | `Alt` + `W A S D` | Shrink that edge inward |
| Adjusting area | `Enter` | Finish adjusting |
| Pin window | Drag / corners / wheel | Move / resize / zoom |
| Pin window | `Esc` | Close pin |

If you choose `F2` as the screenshot hotkey in Settings, the paste hotkey releases `F2`; clipboard paste stays available from the tray menu and `--paste`.

### UI element detection: how it works

Pinloom detects UI regions from the screenshot itself. It finds flat rectangular areas separated by colour edges (windows, panes, cards, buttons, fields, title bars) and rejoins aligned neighbours, such as a title bar and content area, into a full-window target. It is an original, cross-platform visual approach: it needs **no accessibility permissions** and behaves the same on Windows, macOS, and Linux.

- Hover with snapping on to see the smallest detected element under the cursor.
- Click it, or drag near its edges, to snap to it.
- Hold `Alt` while dragging to ignore detected UI and place the selection freely.
- Detection runs on each display at up to 960 px and scales boxes back to source pixels. It is a visual aid, not a full accessibility tree: custom-drawn controls may be split into panes, and some unusual layouts may not snap. The mouse always remains usable.

### Magnifier and colour picker

While choosing an area, the loupe shows an 8× view of pixels around the cursor with the centre pixel outlined, the pixel's coordinates in the current frame, and the colour under the cursor. Use the top-right picker HUD, `C`, and `Shift+C` to copy values and cycle formats:

```text
#ff5c8a
rgb(255, 92, 138)
hsl(343, 100%, 68%)
```

Copy a colour value (or an image) anywhere and press `F2`. A colour value can be `#rgb`, `#rrggbb`, `rgb(...)`, `rgba(...)`, `hsl(...)`, or a common colour name. Pinloom pins it as a solid colour swatch window with a readable label. Plain text and rich-text pins are planned for Phase 3; until then Pinloom explains that it can only pin images and colour values.

### Replaying earlier snips

Each capture overlay opens on the live screen. Press `]` or `PageDown`, or use the top-left arrows, to step back through the last eight snips stored in history; press `[` or `PageUp` to come forward again. You can select an area and copy, save, or pin it exactly like a fresh capture. Selecting from a history frame adds the new result to history as a new entry. Frames are loaded on demand from disk, so switching does not keep eight full screenshots in memory.

### Pixel fine-tuning

After selecting an area, press `G` or click the adjust icon in the toolbar to enter **Adjust area**. The step size is one source image pixel, which keeps Retina/HiDPI captures exact:

- Arrow keys move the whole area.
- `W`, `A`, `S`, `D` grow the top, left, bottom, or right edge outward.
- `Alt` with an edge key shrinks that edge inward.
- `Shift` multiplies the step by 10.
- `Enter` returns to the annotation toolbar.

Adjustment is available while there are no annotations. Undo annotations first if the adjust button is disabled.

### Output formats

The **Save as** selector in the annotation toolbar writes:

| Format | Notes |
| --- | --- |
| PNG | Lossless, default format, also used for clipboard, pins, and history |
| JPG | Quality 92, opaque |
| WebP | Quality 92, encoded by Chromium |
| GIF | Static single-frame GIF89a, 216-colour web-safe palette with ordered dithering and LZW compression |

GIF output is a static image; animated GIF support for pins is planned for Phase 3. The selected format also chooses the save dialog filter and extension.

### Annotations, styles and eraser

- **Shapes:** `R` rectangle, `O` ellipse, `L` line, `A` arrow. Drag on the capture to draw. Size controls the stroke width.
- **Numbered callouts:** press `N` and click (or drag) to place a filled circle. The number starts at 1 and always takes the next number after the highest callout already placed. Erasing a callout does not renumber the others.
- **Eraser:** press `E` and click or drag over an annotation to remove the whole annotation. A ring follows the cursor. Each eraser drag is one undo step, and redo can restore the removal.
- **Style panel:** click the sliders button in the toolbar to choose the line style (solid, dashed, dotted), fill (none, soft, solid for rectangles and ellipses), and shadow (on or off). The panel applies to new shapes, lines, arrows and callouts. Text labels keep their own readable shadow. Existing annotations keep the style they were drawn with.
- **Undo and redo:** the toolbar buttons and keyboard shortcuts cover every drawing, text label and eraser drag. A new action clears the redo stack.

### History playback and the gallery

Every copy, save, or pin adds a PNG copy with a thumbnail to Pinloom's local history (last 100 captures). Open **History** from the tray or the gallery to re-copy, re-pin, save, or delete entries. History files never leave the computer.

---

## Install and run

Requirements: Node.js 20 or newer (Node 22 recommended) and npm.

```bash
npm ci
npm start                 # starts hidden in the tray
npm run start:history     # opens the history gallery
npm run start:settings    # opens settings
```

On Linux, Electron needs the usual GTK/NSS/X11 libraries. Wayland users should also have a working XDG portal for screen capture and global shortcuts.

### Command-line flags

| Flag | Action |
| --- | --- |
| `--screenshot` | Open the capture overlay now |
| `--paste` | Pin the current clipboard image or colour value |
| `--history` | Open the history window |
| `--settings` | Open Settings |
| `--portable` | Force portable mode for this launch |
| `--help` | *Planned for Phase 4 with region capture* |

Region capture (`--region x,y,w,h`) is planned for Phase 4.

---

## Portable mode

Portable mode keeps settings, history, saves, updates, and Chromium's cache in `Pinloom-data` beside the app instead of the user profile.

- Turn it on in **Settings → Portable mode**; Pinloom moves existing data and relaunches. A `portable.txt` marker is created beside the app.
- Forced portable builds/flags: set `PINLOOM_PORTABLE=1`, pass `--portable`, or use the Windows portable exe (electron-builder sets `PORTABLE_EXECUTABLE_DIR`).
- On macOS, the portable base is the folder that contains `Pinloom.app`. For AppImage builds it is the folder that contains the `.AppImage` file.
- If the folder beside the app is not writable, Pinloom warns you and falls back to the normal profile folder.
- Storage location override for tests: `PINLOOM_USER_DATA_DIR`.

---

## Builds and releases

```bash
npm run icons       # regenerate icons (optional)
npm run pack        # unpacked app for the current platform
npm run dist:win    # NSIS installer + portable exe (x64)
npm run dist:mac    # DMG for Intel x64 and Apple Silicon arm64
npm run dist:linux  # AppImage + tar.gz (x64)
```

Built artifacts:

- `Pinloom-Setup-<version>-x64.exe`, `Pinloom-Portable-<version>-x64.exe`
- `Pinloom-<version>-mac-x64.dmg`, `Pinloom-<version>-mac-arm64.dmg`
- `Pinloom-<version>-linux-x86_64.AppImage`, `Pinloom-<version>-linux-x64.tar.gz`

(The Linux AppImage uses electron-builder's `x86_64` architecture suffix and the tar.gz uses `x64`; the updater accepts both.)

### GitHub Actions

`.github/workflows/build.yml` runs on pushes to `main`, on `v*` tags, and on manual dispatch:

1. `test` runs `npm ci` and `npm test` on Linux.
2. `build` builds Windows, macOS, and Linux on their native runners and uploads the artifacts.
3. `release` downloads all artifacts and publishes or updates a **stable** GitHub Release tagged `v<package.json version>`. Tag pushes must match the package version. Pre-releases are never created by this workflow.

### In-app updates

Settings → Updates checks `https://api.github.com/repos/Makerxm800/Pinloom/releases/latest` only when you press a button. Pre-releases are ignored. When a newer stable version exists, Pinloom:

1. Picks the asset for your OS and CPU (installer/portable on Windows, DMG on macOS, AppImage on Linux).
2. Downloads it over HTTPS from this repository's GitHub release and checks the SHA-256 digest GitHub publishes when available.
3. Offers an install action:
   - **Windows installer** — opens the setup file and closes Pinloom so it can replace the files.
   - **Windows portable** — restarts from the downloaded portable exe; you can move the new file over your old copy.
   - **macOS DMG** — opens the disk image and closes Pinloom; drag Pinloom into Applications.
   - **Linux AppImage** — swaps the running AppImage atomically and restarts.
   - Any other build reveals the downloaded file in the file manager.

Windows and macOS builds are unsigned, so SmartScreen or Gatekeeper may ask for confirmation on first launch. macOS builds need Screen Recording permission in System Settings → Privacy & Security; on first failure Pinloom shows a button that opens the right settings pane. Wayland sessions depend on the desktop portal; X11 sessions use regular X11 capture and global shortcuts.

---

## Tests

```bash
npm test          # unit tests with node:test (107 tests)
npm run test:e2e  # Electron smoke test on Linux/X11 with xdotool + Playwright
```

Unit tests cover geometry, settings, portable paths, history, capture error text, update selection/download/verification, colour parsing/formatting, UI region detection, snapping helpers, GIF encoding (including an LZW decode round-trip), and annotation helpers (style normalisation and cycling, dash patterns, fill opacity, callout numbering and radius, bounds, eraser hit-testing and HiDPI scaling).

The end-to-end smoke test (`scripts/e2e-smoke.js`) starts the real Electron app on a Linux X11 display, opens a test window, and drives the app with the real global hotkeys and mouse/keyboard:

- F1 capture overlay, visual UI detection, snap-box hover and click capture
- Magnifier visibility, pixel coordinates, and colour readout
- Colour copy (`C`) and format cycling (HEX/RGB/HSL)
- Pixel fine-tuning (arrows, WASD, Shift, Alt) and returning to the editor
- History playback (`]` / `[`)
- Phase 2 annotations: style panel state, dashed ellipse with soft fill and shadow, line, two numbered callouts, eraser removal, undo/redo via keyboard and the Redo button, and a rectangle redraw check
- Saving real PNG, GIF, WebP, and JPEG files and checking their signatures
- Copy action and image pin creation
- Clipboard colour paste with F2 and colour swatch window contents

It needs Linux, a running X server (Xvfb is fine), `xdotool`, and Playwright Chromium is **not** required because it launches the installed Electron binary. Optional environment variables at the top of `scripts/e2e-smoke.js` let it run inside a sandbox wrapper.

### What has and has not been tested

- Unit tests: run and passing on Linux.
- Electron e2e: run and passing under Xvfb + openbox on Linux (x64).
- Not yet run on real Windows or macOS machines, on multi-monitor or mixed-DPI setups, or on a Wayland desktop session. Packaging is exercised by the GitHub Actions matrix.

---

## Known limits

- **Visual UI detection** is pixel-based (see above); it does not read the OS accessibility tree and may miss custom-drawn controls.
- **GIF save** is static only.
- **Eraser** removes whole annotations; it does not paint away pixels from the screenshot.
- **Styles** apply to new annotations. There is no selection tool to restyle an annotation after it is drawn (undo and draw again).
- **Callouts** do not renumber after one is erased; the next callout uses the next number after the highest one in use.
- **Text and HTML pins** are not enabled yet; clipboard paste currently accepts images and colour values. Animated GIF pins are also Phase 3.
- **Wayland** screen capture and global shortcuts depend on the desktop portal; if the portal is unavailable, use an X11 session.
- **macOS** requires Screen Recording permission; unsigned builds may need right-click → Open the first time.
- **Unsigned builds** may show SmartScreen/Gatekeeper warnings.
- **Pinned windows** are hidden from the taskbar and not restored after a restart (persistent pins are planned later).

---

## License

MIT © 2026 Moustafa Haidar. See [LICENSE](LICENSE).

Pinloom is an original implementation. It follows the capture-and-pin workflow that Snipaste popularised, but shares no code, assets, or UI files with Snipaste or any other product.
