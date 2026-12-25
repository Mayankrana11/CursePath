# CURSE PATH

> A mobile-first, 3-lane 3D endless runner set in a rain-slicked dark urban alley at night, built with **React, TypeScript, Vite, Three.js, Blender PBR `.glb` assets, and Web Audio API**.

---

## Features

- **True 3D Dark Alley Runner (60 FPS Mobile-First):** Over-the-shoulder Three.js camera with dynamic FOV boosts, lane-switch tilt, camera shake, falling rain streaks, flickering violet streetlamps, hanging cables, glowing wall sigils, and exponential midnight/violet fog.
- **Blender-Animated Opening Sequence:** Full-bleed native `9:16` portrait (phones) and `16:9` landscape (desktop) merged H.264 intro transitioning smoothly from **APPOLO STUDIOS** into the **CURSE PATH** dark alley tracking shot and live 3D title state.
- **Custom PBR 3D `.glb` Models:** Hand-built low-poly Blender models for the articulated hooded runner, Curse Energy orbs, Shadow Shield & Energy Magnet power-ups, low hazard barricades, overhead pipes/banners, dumpsters, modular brick alley walls with vintage streetlamps, and the grounded 3D `CURSE PATH` title.
- **Adaptive Web Audio Dark Symphony:** Procedural multi-layer Web Audio API mixer (wet alley rain, D-Phrygian sub-drone, evolving eerie string pads, speed-scaled rhythmic percussion/bass, and Curse Surge overdrive) plus stride-synced wet cobblestone footsteps, ascending energy chimes, whooshes, threat rumbles, and collision impacts—with mobile autoplay unlock and mute toggle.
- **Mobile & Desktop Controls:** Zero-latency touch swipes and double-tap activation (with pull-to-refresh/zoom/selection disabled), plus full keyboard fallback.
- **Local Persistence:** Automatically saves High Score, Lifetime Curse Energy, runs played, and audio mute state to `localStorage`.

---

## Controls

| Action | Mobile (Touch) | Desktop (Keyboard) |
|---|---|---|
| **Move Left / Right** | Swipe Left / Right | `A` / `D` or `←` / `→` |
| **Jump** | Swipe Up | `W`, `↑`, or `Space` |
| **Slide / Fast-Fall** | Swipe Down | `S`, `↓`, or `Left Ctrl` |
| **Activate Curse Surge** | Double-Tap anywhere or tap Surge Bar | `Shift` or `E` |
| **Pause / Resume** | Pause button (top-right) | `Esc` or `P` |

---

## Gameplay Mechanics

- **Obstacles:** Jump over low hazard barricades & cursed alley fissures, slide under overhead steam pipes & tattered banners, and dodge dumpsters & cursed pillars.
- **Shadowy Curse Entity:** Lurks behind the runner. Scraping an alley wall or clipping a low barrier causes a stumble and brings the entity onto your heels—stumbling again while it is close ends the run.
- **Curse Energy & Jump Collection:** Collect glowing orbs arranged in guiding lines and hurdle jump arcs (jumping through or over orbs in your lane collects them cleanly). Consecutive pickups build your score multiplier and pitch-shift the pickup chime upward.
- **Curse Surge:** Collecting orbs charges the Surge meter. Once full, unleash a temporary speed boost + automatic Energy Magnet + obstacle-smashing shield.
- **Power-Ups:** **Shadow Shield** (absorbs an impact), **Energy Magnet** (pulls orbs across all lanes), and **2× Curse Energy**.

---

## Folder Structure

```text
CursePath/
├── public/assets/
│   ├── intro/                  # Blender-rendered portrait & landscape opening videos
│   ├── models/                 # Exported PBR .glb 3D models (runner, obstacles, orbs, title)
│   └── *.png                   # Alley textures (ground, wall, sky) & HUD icons
│
└── src/
    ├── App.tsx                 # Game state & screen flow
    ├── index.css               # Mobile-first layout & HUD styles
    ├── game/
    │   ├── engine.ts           # Three.js loop, GLB loader, physics & spawning
    │   ├── audio.ts            # Web Audio adaptive dark symphony & SFX
    │   ├── controls.ts         # Touch swipe, double-tap & keyboard handler
    │   └── types.ts            # Game state & HUD TypeScript interfaces
    └── components/
        ├── IntroSequence.tsx   # Full-bleed opening video & asset preloader
        ├── StartScreen.tsx     # Title screen overlay over live 3D alley
        ├── HUD.tsx             # In-run score, energy, surge bar & power-ups
        ├── PauseMenu.tsx       # Pause overlay
        └── GameOverScreen.tsx  # Run summary & retry overlay
```

---

## Setup Guide

### Prerequisites
- **Node.js** `v20+` (tested on `v24.11.0`)
- **npm** `v10+`
- A modern browser with WebGL2 support (Chrome, Safari, Edge, Firefox on desktop, Android, or iOS)

> **Note:** No backend server, API keys, or external asset downloads are required—all 3D `.glb` models, textures, intro videos, and Web Audio synthesis run 100% locally out of the box.

### 1. Clone & Install Dependencies

```bash
git clone <your-repo-url>
cd CursePath
npm install
```

### 2. Run Development Server (Desktop)

```bash
npm run dev
```

Open the local URL printed by Vite (typically `http://localhost:5173`).

### 3. Test on Android / iOS Over Local Wi-Fi

Expose Vite on your local network so you can open the game directly on your phone:

```bash
npm run dev -- --host
```

Open the printed **Network** URL (e.g. `http://192.168.x.x:5173`) on your phone's browser.

### 4. Production Build, Lint & Preview

```bash
# Type-check with TypeScript and build production bundle into dist/
npm run build

# Run oxlint static analysis
npm run lint

# Preview the production build locally
npm run preview
```

---

## Tech Stack

- **UI Framework:** React 19 + TypeScript
- **Build Tool:** Vite 8
- **3D Rendering:** Three.js (`GLTFLoader`, ACESFilmic tone mapping, PBR materials)
- **3D Asset & Intro Pipeline:** Blender 5.3 (EEVEE + Video Sequence Editor + glTF 2.0 `.glb` export)
- **Audio:** Native Web Audio API (zero external audio dependencies)
- **Icons:** Lucide React + custom PNG HUD icons
