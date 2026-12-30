# Citadel Battle Chess

Cinematic 3D battle chess set in a sunset castle courtyard, built with TypeScript, Three.js (`GLTFLoader` + `SkeletonUtils`), `chess.js`, Web Worker minimax AI, Web Audio sound effects, and online PvP multiplayer over WebSockets. Configured as an installable **Progressive Web App (PWA)** with offline caching for local 2-player and vs-AI play.

## Features
- **Full Chess Rules**: Castling, en passant, promotion, check, checkmate, stalemate, and draw rules via `chess.js`.
- **Modes**: 2-player same-device, vs AI (Easy / Medium / Hard minimax with alpha-beta in a Web Worker), and online PvP.
- **3D Battle Cutscenes**: Dynamic camera framing, attack styles per piece (melee, spin, dual-wield, spell), block/hit/death animations, sparks/dust/spell VFX, hitstop, slow motion, screen shake, and Skip / toggle off.
- **Installable PWA & Offline Play**: Caches the app shell, fonts, and all 9 KayKit GLB character models (`CacheFirst`) after the first online load so **2P Local** and **vs AI** work offline.
- **Online PvP Server**: Authoritative `chess.js` move validation, 6-character room codes & invite links, Quick Match, 5/10/15-minute or unlimited server clocks, draw offers, resign, rematch with side swap, preset emotes, and a 60-second reconnect grace period.

## Local Development
```bash
npm install
npm run dev
```
The app and WebSocket server both run on `http://localhost:3000`.

## Deploying to Vercel from GitHub (Frontend + PWA)
Vercel deploys the frontend and PWA cleanly as a static Vite app using the included `vercel.json`:

1. Push this repository to GitHub.
2. Go to [vercel.com](https://vercel.com), click **Add New → Project**, and import the GitHub repo.
3. Vercel automatically reads `vercel.json` (`vite build` → `dist/` with SPA rewrites and PWA service-worker headers). Click **Deploy**.
4. Open the deployed HTTPS URL on your phone or desktop and tap **Install App** (or on iOS Safari: **Share → Add to Home Screen**).

> **Offline play note:** Open the app once while connected so the service worker downloads and caches the 3D KayKit models. After that, 2P Local and vs AI work offline.

## Enabling Online PvP on Vercel
Vercel serverless functions do not host persistent stateful WebSocket servers. To enable online PvP for your Vercel frontend:

1. Deploy this same GitHub repo to a Node host that supports WebSockets (such as **Render**, **Railway**, **Fly.io**, or **Google Cloud Run**):
   - **Build command:** `npm run build`
   - **Start command:** `npm start`
   - **Optional env var:** `ALLOWED_ORIGIN=https://your-app.vercel.app`
2. In your **Vercel project settings → Environment Variables**, add:
   - `VITE_WS_URL=wss://your-node-host.example.com/ws`
3. Redeploy Vercel so the frontend connects directly to your WebSocket server.
4. No database or API keys are required.
