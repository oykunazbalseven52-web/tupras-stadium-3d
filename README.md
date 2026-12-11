# Tüpraş Stadium 3D — seat-view ticketing concept

An interactive 3D night model of Beşiktaş's Tüpraş Stadium on the Bosphorus, built as a frontend-only portfolio piece. Fly in over Istanbul, pick a stand block, choose a seat and see the pitch from exactly that seat before a (demo) checkout.

> **Unofficial concept demo.** Not affiliated with Beşiktaş JK or Tüpraş. No real tickets are sold and no payment is collected; all availability and prices are mock data.

## Features
- Procedural stadium: 56 blocks, 40,470 instanced seats, PTFE roof with x-ray, facade, LED boards, roof lettering
- Real surroundings from OpenStreetMap (buildings, roads, Bosphorus coastline), night grading, water reflections
- Cinematic camera: intro flight, block dive, seat-eye view (seat surface + 0.78 m)
- Overview: 360° orbit, wheel zoom, **Normal / Interior (pitch-centre look-around) / Top-down** views
- Seat map with sold/available seats, 1–4 adjacent seats, totals, demo ticket confirmation
- Keyboard navigation, reduced-motion support, adaptive resolution

## Stack
Vite · React 19 · TypeScript · three.js · @react-three/fiber · drei · postprocessing · GSAP · zustand

## Run
```bash
cd app
npm install
npm run dev
```
Open http://localhost:5173. Production build: `npm run build`.

## Project layout
- `app/src/scene/stadium` — bowl, seats, roof, facade, picking API
- `app/src/scene/environment`, `app/src/scene/post` — city, water, sky, post-processing
- `app/src/scene/camera` — camera director and transitions
- `app/src/ui` — HUD, seat map, panels
- `PROJECT_SPEC.md`, `NOTES.md`, `reviews/` — planning notes and review rounds (Turkish)

## Credits
- Map data © OpenStreetMap contributors, ODbL.
- Reference photos in `references/photos` are from Wikimedia Commons under their own licenses; see `references/CREDITS.md`.
- Fonts: Big Shoulders Display, Inter Tight, JetBrains Mono (SIL OFL, Google Fonts).
- Club and sponsor names belong to their owners and are used only to describe the real venue.
