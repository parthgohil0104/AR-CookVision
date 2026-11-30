# AR-CookVision

**Live Production App:** https://ar-cookvision.vercel.app

## Overview

AR-CookVision is a mobile-first, browser-based Augmented Reality Smart Cooking Assistant designed for real kitchens. Using a printed image-target marker for spatial anchoring, it overlays step-synchronized 3D AR cooking guidance onto the live smartphone camera feed and pairs it with on-device hand tracking for automated stir-motion recognition.

## Features

- **Multi-Recipe Selection Homepage**: Mobile-first landing screen featuring recipe cards for **Classic French Omelette** (7 steps, ~7 min) and **Masala Maggi** (8 steps, ~9 min) with immediate user-gesture camera activation.
- **Image-Target AR Tracking**: Real-time WebRTC camera feed and marker tracking powered by MindAR and Three.js, with scanning reticle, anchor lock feedback, and automatic tracking loss/recovery handling.
- **3D Spatial Cooking Guidance**: Recipe-synchronized 3D AR cues anchored to the stove area, including pan alignment guides, pouring indicators, seasoning cues, animated circular stir arrows, live countdown timer billboards, serving transfer guides, and completion visuals.
- **Interactive Recipe Engine & Collapsible HUD**: Step-by-step state machine (`recipeReducer`) with progress tracking, step pills, interactive countdown timers, step-specific culinary safety tips, and a full completion summary overlay.
- **On-Device Hand Tracking & Stir Detection**: MediaPipe `HandLandmarker` shares the MindAR video stream (no duplicate camera stream) and drives real-time PCA-based circular stir detection on stir steps, with instant manual fallback (`Mark Done` / `Next Step`) always available.
- **Camera Recovery & Resource Lifecycle**: Clean teardown of MediaStream tracks, Three.js geometries/materials, WebGL context, and CV resources when returning home or restarting, plus camera diagnostics and recovery controls.

## Technology Stack

| Technology | Purpose |
|---|---|
| [React](https://react.dev/) | UI framework (v19) |
| [Vite](https://vite.dev/) | Build tool & HTTPS dev server (v8.3) |
| [Three.js](https://threejs.org/) | 3D rendering for AR cooking overlays (r186) |
| [MindAR](https://hiukim.github.io/mind-ar-js-doc/) | Image-target AR tracking (v1.2.5) |
| [MediaPipe Tasks Vision](https://developers.google.com/mediapipe) | On-device hand landmark tracking & CV (v1.0.1) |
| [Oxlint](https://oxc.rs/) | Fast JavaScript linter |
| [Vercel](https://vercel.com/) | Production static hosting & edge CDN |

## Project Structure

```
ar-cookvision/
├── public/
│   ├── targets/          # AR marker images & compiled targets.mind
│   │   ├── marker.png
│   │   ├── marker-print.png
│   │   └── targets.mind
│   ├── models/           # MediaPipe task model (hand_landmarker.task)
│   ├── wasm/             # MediaPipe WebAssembly runtime binaries & loaders
│   ├── icons.svg         # SVG icon symbol sprites
│   ├── camera-test.html  # Standalone camera check tool
│   └── compile.html      # Browser-based target compiler
├── src/
│   ├── ar/               # AR tracking & 3D spatial guidance (arManager.js, guidanceManager.js)
│   ├── cv/               # Computer vision & stir detection (handLandmarkerManager.js, stirDetector.js)
│   ├── engine/           # Recipe state machine & reducer (recipeReducer.js)
│   ├── data/recipes/     # Recipe JSON definitions (omelette.json, maggi.json)
│   ├── components/       # Screens & HUD overlays (StartScreen, CookingScreen, RecipeHUD, LoadingScreen, ErrorScreen)
│   ├── hooks/            # Custom React hooks (useAR, useRecipe, useHandTracking, useStirDetection)
│   ├── App.jsx           # Application root & recipe selection routing
│   ├── index.css         # Design tokens & glassmorphism styling
│   └── main.jsx          # Vite React entry point
├── tests/                # Automated test suites (136 tests across 34 suites)
│   ├── cv-foundation.test.js
│   ├── deployment-assets.test.js
│   ├── guidance-manager.test.js
│   ├── phase6-robustness.test.js
│   ├── phase8-ui-visibility.test.js
│   ├── phase9-completion-lifecycle.test.js
│   ├── phase10-multi-recipe.test.js
│   ├── recipe-engine.test.js
│   ├── recipe-regression.test.js
│   ├── stir-detector.test.js
│   └── stir-regression.test.js
├── scripts/              # Integration scripts & MindAR target compiler
├── docs/                 # Marker placement guide & project documentation
├── index.html            # HTML entry point with mobile viewport configuration
├── vercel.json           # Vercel SPA routing & static asset cache headers
├── vite.config.js        # Vite configuration with HTTPS & BasicSSL
└── package.json
```

## Supported Recipes

1. **Classic French Omelette** (`src/data/recipes/omelette.json`) — 7 steps covering pan placement, heating oil/butter (30s timer), pouring whisked eggs, seasoning, CV-assisted circular stirring (45s timer), low-heat setting (60s timer), and plating.
2. **Masala Maggi** (`src/data/recipes/maggi.json`) — 8 steps covering pan placement, pouring water, boiling water (180s timer), adding noodle cake, adding masala tastemaker, CV-assisted circular stirring (45s timer), simmering (120s timer), and serving.

## Local Development & Testing

### Prerequisites

- Node.js >= 18
- npm

### Installation

```bash
npm install --ignore-scripts
```

### Development Server (HTTPS Enabled)

```bash
npm run dev
```

The dev server starts with HTTPS enabled at `https://localhost:5173/` and binds to `0.0.0.0` for local network mobile device access.

### Validation Commands

```bash
# Run all 136 automated tests across 34 suites (Node.js test runner)
npm test

# Run Oxlint checks
npm run lint

# Build production bundle
npm run build

# Run full validation (lint + tests + production build)
npm run validate

# Preview local production build
npm run preview
```

## Mobile & iPhone Safari Testing Guide

WebRTC camera access (`navigator.mediaDevices.getUserMedia()`) requires a **Secure Context (HTTPS)**.
- For production mobile use, open https://ar-cookvision.vercel.app.
- For local Wi-Fi testing against `npm run dev`, open the HTTPS Network URL (`https://<local-ip>:5173/`) in Safari, accept the local dev certificate prompt, allow camera access, and point the camera at the printed AR marker (`public/targets/marker-print.png`).

## Deployment

Production is deployed on **Vercel** from the `main` branch using `vercel.json`:
- Builds with `vite build` into `dist/`
- Rewrites routes to `/index.html` for SPA support
- Sets cache headers for `/targets/*`, `/models/*`, and `/wasm/*` assets

## Safety

⚠️ **Keep your phone, hands, and printed AR marker safely away from open flames, burner coils, and hot oil splashes.**
See [docs/marker-placement-guide.md](docs/marker-placement-guide.md) for marker placement guidelines.

## License

MIT
