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
│   │   ├── recognition.js       Offline OCR (Tesseract.js) and QR/barcode decoding (zxing-wasm)
│   │   ├── pin-session.js       Saved pin state for restore after restart
│   │   └── capture-errors.js    Friendly capture/hotkey error messages
│   ├── preload/                 contextBridge APIs (overlay, pin, gallery/settings)
│   ├── renderer/                Sandboxed UI windows
│   │   ├── overlay.*            Capture overlay: selection, snapping, loupe,
│   │   │                        colour picker, history replay, annotation editor
│   │   ├── pin.*                Floating pinned windows (images, GIFs, colour, text, rich text)
│   │   ├── gallery.*            Capture history gallery
│   │   ├── settings.*           Settings and stable-update panel
│   │   └── ui.css               Shared tokens, buttons, toast, motion base
│   └── shared/                  Pure, testable modules (Node + browser UMD)
│       ├── geometry.js          Pin placement, resize, zoom, clamping
│       ├── ui-detect.js         Visual UI-region detector, snapping helpers
│       ├── color.js             Colour parse/format (HEX, RGB, HSL, names)
│       ├── annotations.js       Overlay annotation tools, styles, callouts, eraser helpers
│       ├── pin-content.js       Safe rich-text HTML, GIF inspection, text sizing, paste plan
│       ├── pin-groups.js        Pin group labels, members and summaries
│       └── gif.js               Static GIF89a encoder (216-colour palette, LZW)
├── scripts/generate-icons.js    Brand icon generator
├── assets/icons/                App and tray icons
├── assets/tessdata/             Offline OCR model (eng.traineddata, tessdata_fast)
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
| Shared modules | Geometry (including pin rotation and flips), colour conversion, UI detection, GIF encoding, annotation helpers, safe rich-text sanitising, GIF frame inspection, text sizing and pin group helpers. Pure functions with unit tests. |
| Recognition | Main-process service. Tesseract.js reads text and zxing-wasm reads QR codes and barcodes. The English model and WASM files are bundled, so both work offline. |
| Storage | Settings JSON, PNG capture history + JPEG thumbnails, saved pins (`pins/` folder: state JSON + one image per image/GIF pin), and saves. Portable mode keeps everything in `Pinloom-data`. |

### Phase roadmap

The full product was split into four phases. All four phases are complete (Pinloom 2.0.0).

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
   - Callout leader lines with optional labels (drag when placing a callout), and callout renumbering in reading order after an erase.
   - Custom colour picker (colour swatch plus hex field) and saved style presets in the style panel.

3. **Phase 3 — Floating Paste Windows (complete)**
   - Clipboard pins: images, colour swatches, plain text, HTML/rich-text and animated GIFs.
   - Always-on-top frameless pin windows with drag, corner resize, mouse-wheel zoom, opacity and close.
   - Text and rich-text pins on a readable light card; clipboard HTML is reduced to a safe formatting subset before display.
   - Animated GIF pins keep the original GIF bytes so the pin animates. Paste from an `image/gif` clipboard item or copy the path of a local GIF or image file.
   - Rotate 90° (clockwise and counter-clockwise) and flip horizontally or vertically for image and GIF pins.
   - Pin groups: create a group, join or leave groups from any pin, drag a group together, rotate or flip grouped image pins together, or close all pins in a group.
   - Pin keyboard shortcuts: `R` / `Shift+R`, `H`, `V`, `G`.
   - Thumbnail mode (`T`), click-through mode (`X`), hide/show all pins (tray or hotkey), and restoring pins after a restart.

4. **Phase 4 — OCR & Extras (complete)**
   - Offline OCR on pinned images and GIF pins with Tesseract.js and a bundled English model (pin toolbar → Get text). Copy the text or pin it as a text pin.
   - QR code and barcode decoding from pinned images and GIF pins with zxing-wasm (pin toolbar → Scan). Copy the result or pin it as text.
   - Customizable hotkey map: screenshot, paste as pin, hide/show all pins, and repeat last region.
   - Repeat last region: captures the last selected region again and copies it.
   - Region CLI capture: `--region x,y,w,h` (with optional `--out` and `--no-copy`), plus `--help`.

---

## Feature guide

### Default hotkeys

| Where | Key | Action |
| --- | --- | --- |
| Anywhere | `F1` | Start a capture (changeable in Settings) |
| Anywhere | `F2` | Paste clipboard as a pin (image, GIF, colour value, text, rich text or local image path; changeable or can be turned off) |
| Anywhere | `F3` | Hide or show all pins (changeable or can be turned off) |
| Anywhere | `F4` | Repeat the last region: capture it again and copy it (changeable or can be turned off) |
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
| Pin window | Drag / corners / wheel | Move / resize / zoom (a grouped pin moves the whole group) |
| Pin window | `R` / `Shift+R` | Rotate image or GIF pin 90° clockwise / counter-clockwise |
| Pin window | `H` / `V` | Flip image or GIF pin horizontally / vertically |
| Pin window | `G` | Open or close the pin groups panel |
| Pin window | `T` | Toggle thumbnail mode (small pin that restores its size on the next press) |
| Pin window | `X` | Let clicks pass through this pin. Turn it off from the tray menu → **Stop click-through pins** |
| Pin window | `Esc` | Close the result panel, the groups panel, or the pin |

Every global shortcut can be changed in Settings → **Global hotkeys**. The screenshot hotkey is required; paste, hide/show all pins, and repeat last region can also be turned off. Two shortcuts can never share the same keys. If you choose `F2` as the screenshot hotkey in Settings, the paste shortcut is released; clipboard paste stays available from the tray menu and `--paste`.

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

Copy something and press `F2` to pin it. Pinloom chooses the pin kind in this order:

1. **Animated or static GIF**: an `image/gif` clipboard item, or a copied local `.gif` file path.
2. **Image**: a clipboard image, or a copied local `.png`, `.jpg`, `.jpeg`, `.webp`, `.bmp` or `.gif` file path.
3. **Colour swatch**: a colour value such as `#rgb`, `#rrggbb`, `rgb(...)`, `rgba(...)`, `hsl(...)`, or a common colour name. Pinloom shows a solid swatch window with a readable label.
4. **Rich text**: clipboard HTML. Pinloom keeps safe formatting (headings, bold, italic, lists, tables, links, code and inline data images) and removes scripts, event handlers, inline styles, forms, remote images and unsafe links. The pin renders on a light card.
5. **Plain text**: any other non-empty text. Line breaks are kept on a light card.

Local image paths can be absolute paths or `file://` URIs. On some systems the clipboard converts an animated GIF to a static image; copy the GIF file path instead to keep the animation.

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

GIF **save** writes a static image. Animated GIF **pins** keep the original GIF bytes and animate in the pin window. The selected format also chooses the save dialog filter and extension.

### Annotations, styles and eraser

- **Shapes:** `R` rectangle, `O` ellipse, `L` line, `A` arrow. Drag on the capture to draw. Size controls the stroke width.
- **Numbered callouts:** press `N` and click to place a filled circle. Drag instead of clicking to add a leader line from the circle to the release point; type an optional label at the line end and press Enter (Esc keeps the callout without a label). Callouts renumber in reading order (top to bottom, then left to right) after an erase, and the next callout takes the next number after the highest one in use.
- **Eraser:** press `E` and click or drag over an annotation to remove the whole annotation. A ring follows the cursor. Each eraser drag is one undo step, and redo can restore the removal.
- **Style panel:** click the sliders button in the toolbar to choose the line style (solid, dashed, dotted), fill (none, soft, solid for rectangles and ellipses), and shadow (on or off). The panel applies to new shapes, lines, arrows, callouts and callout leader lines. Text labels keep their own readable shadow. Existing annotations keep the style they were drawn with.
- **Custom colour and presets:** the toolbar has a colour swatch and a hex field next to the palette. In the style panel, type a name and press **Save preset** to store the current colour, size, line, fill and shadow; click a preset chip to apply it, or its × to delete it. Up to 12 presets are kept locally (renderer storage for the current app profile or portable data folder).
- **Undo and redo:** the toolbar buttons and keyboard shortcuts cover every drawing, text label and eraser drag. A new action clears the redo stack.

### Pin windows

Every pin is a small always-on-top frameless window. Hover it to show the toolbar:

- **Content opacity** slider (30%–100%).
- **Rotate** button (`R`, or `Shift+R` for counter-clockwise) and **flip** buttons (`H` horizontal, `V` vertical) for image and GIF pins. Rotating swaps the window width and height around its centre and keeps the pin inside the working area.
- **Get text** (OCR) and **Scan** (QR code / barcode) for image and GIF pins. They run offline and show the result in a panel on the pin, where you can copy it or pin it as a new text pin (`Esc` closes the panel).
- **Thumbnail** (`T`) shrinks the pin to a small preview (longest side 140 px). Press `T` again to return to the earlier size and place it back inside the working area.
- **Click-through** (`X`) makes the pin ignore the mouse so you can click and drag through it. Turn it off for all pins from the tray menu → **Stop click-through pins**.
- **Pin groups** button (`G`) and optional group badge. The panel can create a new group, join an existing group, leave the current group, or close every pin in the group.
- **Close** (`Esc`).

The tray menu also has **Repeat last region**, **Hide all pins** / **Show all pins**, **Stop click-through pins**, and **Close all pins**.

Group behaviour:

- Drag any pin in a group to move all pins in that group together. Ungrouped pins stay where they are.
- Rotate or flip any grouped image pin to apply the same change to every image or GIF pin in the group. Text and colour pins stay in the group for moving only.
- Pins and groups are saved in the app data folder (`pins/state.json` plus one image per image or GIF pin) and restored when Pinloom starts again, with the same size, position, opacity, rotation/flip, group, and thumbnail mode. A pin you close is removed from the saved set. Turn **Settings → Restore pins after restart** off to stop saving pins. Click-through mode is not restored after a restart.

Text and rich-text pins use a light card with readable dark text. Long rich text scrolls with the mouse wheel; use the corner handles or zoom to make the pin larger.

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
| `--paste` | Pin the current clipboard image, colour value, text, rich text or local image path |
| `--region x,y,w,h` | Capture that screen region directly, save it as a PNG, copy it, print the file path, and quit. Optional: `--out <file>` writes to that file; `--no-copy` skips the clipboard copy |
| `--history` | Open the history window |
| `--settings` | Open Settings |
| `--portable` | Force portable mode for this launch |
| `--help` | Show the command-line help and exit |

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
npm test          # unit tests with node:test (148 tests)
npm run test:e2e  # Electron smoke test on Linux/X11 with xdotool + Playwright
```

Unit tests cover geometry (including pin rotation, aspect swapping, work-area clamping, flips and translation), settings (defaults, the hotkey map, optional shortcuts, restore pins, last region), saved pin state (validation, unsafe file names, pruning, corrupt files), portable paths, history, capture error text, update selection/download/verification, colour parsing/formatting, UI region detection, snapping helpers, GIF encoding (including an LZW decode round-trip), annotation helpers (style normalisation and cycling, dash patterns, fill opacity, callout leader lines, labels, renumbering and radius, bounds, eraser hit-testing and HiDPI scaling, colour presets), recognition helpers (OCR text and code-result normalisation, path resolution in dev and packaged builds), and pin helpers (HTML sanitising, HTML-to-text, GIF frame inspection, text normalising and sizing, local path parsing, paste priority, and group membership/summaries).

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
- Phase 3 pins: plain text pin, sanitised HTML pin (script, unsafe link and remote image removed), animated GIF pin from a copied file path, window rotation and flips, group creation and join, group drag with `xdotool`, group rotate and flip, and closing a group
- Phase 4 pins: thumbnail mode and restore, click-through mode, `F3` hide/show all pins, `F4` repeat last region (clipboard image check), and pin restore after restarting the app (text pin with opacity, thumbnail mode, group, and bounds)

It needs Linux, a running X server (Xvfb is fine), `xdotool`, and Playwright Chromium is **not** required because it launches the installed Electron binary. Optional environment variables at the top of `scripts/e2e-smoke.js` let it run inside a sandbox wrapper.

### What has and has not been tested

- Unit tests: run and passing on Linux.
- Electron e2e: run and passing under Xvfb + openbox on Linux (x64).
- The Phase 4 checks were also run in the real app on Linux: OCR and QR/barcode scan from a pin, the Settings hotkey map (record, turn off, conflict rejection, restore-pins toggle), `--help`, and `--region ... --out` CLI capture.
- Not yet run on real Windows or macOS machines, on multi-monitor or mixed-DPI setups, or on a Wayland desktop session. Packaging is exercised by the GitHub Actions matrix.
- The OCR model is English only. OCR accuracy depends on image size and contrast; very large pins take longer.

---

## Known limits

- **Visual UI detection** is pixel-based (see above); it does not read the OS accessibility tree and may miss custom-drawn controls.
- **GIF save** is static only. Animated GIF pins need the original GIF bytes: paste an `image/gif` clipboard item or copy the path of a local `.gif` file. Some OS clipboards turn a copied animated GIF into a static PNG.
- **Rich-text pins** keep only a safe formatting subset. Scripts, inline styles, forms, remote images and non-HTTP(S)/mailto links are removed. Links are displayed but do not open from the pin.
- **Rotation and flips** apply to image and GIF pins only. Text, rich-text and colour pins cannot be rotated or flipped.
- **Restored pins** keep size, position, opacity, rotation/flip, group, and thumbnail mode, but not click-through mode. Pins are saved in the app data folder; if that folder is lost, saved pins are lost too.
- **Click-through pins** cannot be clicked, so turn them off with the tray menu item **Stop click-through pins** (this clears click-through for every pin).
- **OCR** uses the bundled English model only and runs locally; accuracy varies with text size and contrast.
- **Eraser** removes whole annotations; it does not paint away pixels from the screenshot.
- **Styles** apply to new annotations. There is no selection tool to restyle an annotation after it is drawn (undo and draw again).
- **Style presets** are stored in the renderer's local storage for the current app profile (or portable data folder).
- **Wayland** screen capture and global shortcuts depend on the desktop portal; if the portal is unavailable, use an X11 session.
- **macOS** requires Screen Recording permission; unsigned builds may need right-click → Open the first time.
- **Unsigned builds** may show SmartScreen/Gatekeeper warnings.
- **Pinned windows** are hidden from the taskbar. They are restored after a restart unless you turn that setting off.

---

## License

MIT © 2026 Moustafa Haidar. See [LICENSE](LICENSE).

Pinloom is an original implementation. It follows the capture-and-pin workflow that Snipaste popularised, but shares no code, assets, or UI files with Snipaste or any other product.

Bundled third-party components (all run locally, no telemetry):

- [tesseract.js](https://github.com/naptha/tesseract.js) and Tesseract OCR, Apache-2.0.
- English OCR model `eng.traineddata` from [tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast), Apache-2.0.
- [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) (ZXing-C++ compiled to WebAssembly), Apache-2.0.
