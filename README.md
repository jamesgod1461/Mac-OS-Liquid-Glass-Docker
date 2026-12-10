<p align="center"><img src="assets/logo.png" width="112" height="112" alt="Mac OS Liquid Glass by James God logo"></p>

<h1 align="center">Mac OS Liquid Glass by James God</h1>

<p align="center"><b>A calm, macOS-inspired Liquid Glass new tab page for Brave, Chrome, and Chromium browsers.</b></p>

<p align="center">
  <img src="https://img.shields.io/badge/Manifest-V3-4285F4?logo=googlechrome&logoColor=white" alt="Chrome Manifest V3">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green" alt="MIT license"></a>
</p>

## Features

- **Liquid Glass Shader:** Real-time SVG `feTurbulence` + `feDisplacementMap` backdrop refraction (`#displacementFilter`) with dual specular edge highlights and cursor-tracking light sheen across the dock, search pill, mode switcher, and floating widgets.
- **macOS Dock Magnification & Multi-Item Scaling:** Cosine hover magnification wave (`1.22x` peak + smooth neighbor spread), gliding pill tooltips, **Bar**, **Multi-row**, and **Hover Drawer** layouts (`3–24` icons, `55–150%` scale), live drawer filtering, and quick-edit buttons.
- **Smooth Motion:** 60/120fps GPU-composited transitions, spring FLIP layouts, `@starting-style` dialog transitions, and `requestAnimationFrame`-batched widget dragging.
- **Depth Clock & 3D Wallpaper Engine:** Built-in mountain/landscape cutouts so the clock sits behind peaks, plus an optional local on-device depth segmentation engine (`vendor/ort/` ONNX Runtime Web).
- **Private & Local:** Plain HTML, CSS, and ES modules with no build step, no tracking, and local-only browser storage (`chrome.storage.local` + IndexedDB).

## Install (Load Unpacked)

1. Download or clone this repository into a permanent folder.
2. Open `brave://extensions` (or `chrome://extensions` / `edge://extensions`).
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the folder containing `manifest.json`.
5. Open a new tab (`Ctrl+T`) and click **Keep it** if prompted.

## Credits & License

- Built on top of [BetterTab](https://github.com/rahul-codes-insta/better-tab) (MIT License)
- Liquid Glass refraction inspiration from [liquid-glass-vue](https://github.com/polidario/Frontend-Projects/tree/main/liquid-glass-vue)
