# Citadel Battle Chess

Cinematic 3D battle chess & Filipino Dama set in a customizable castle courtyard, built with TypeScript, Three.js (`GLTFLoader` + `SkeletonUtils`), `chess.js`, Web Worker minimax AI, Web Audio sound effects, and **Firebase Firestore** online PvP multiplayer. Configured as an installable **Progressive Web App (PWA)** with offline caching for local 2-player and vs-AI play.

## Features
- **Game Modes**: Classic Chess, **Filipino Dama** (8×8 mandatory captures, chain multi-jumps, Flying Dama kings), **Chess960 (Fischer Random)**, **King of the Hill**, and **Three-Check**.
- **Super Customizable**: Live-preview switcher for 5 **board themes** (incl. Narra & Bamboo), 5 **sky & lighting arenas**, 5 **army character presets**, 5 **team ring & banner palettes**, and **Knight steed mounts** (Warhorse or Skeletal Steed).
- **Mounted Knights & Responsive Battles**: Knights ride articulated 3D warhorses or skeletal nightmare steeds with gallop animations. Side-view capture battles adapt cleanly to desktop, tablet, phone portrait, and phone landscape.
- **Firebase Online PvP (Vercel Ready!)**: Works directly on Vercel with zero external WebSocket server required! Includes Google Sign-In, 6-character room codes & `?room=` invite links, Quick Match, 3m Blitz / 5m / 10m / 15m / Unlimited timers, draw offers, resign, rematch with side swap, and preset emotes.
- **Installable PWA & Offline Play**: Caches the app shell, fonts, and all 9 KayKit GLB character models (`CacheFirst`) after the first online load so **2P Local** and **vs AI** work offline without signing in.

## Local Development
```bash
npm install
npm run dev
```

## Deploying to Vercel from GitHub
Vercel deploys both the frontend PWA and Firebase online multiplayer cleanly with zero extra servers:

1. Push this repository to GitHub.
2. Go to [vercel.com](https://vercel.com), click **Add New → Project**, and import the repo.
3. Vercel reads `vercel.json` (`vite build` → `dist/` with SPA rewrites and PWA service-worker headers). Click **Deploy**.
4. In **Firebase Console → Authentication → Settings → Authorized domains**, add your deployed `*.vercel.app` domain so Google Sign-In works on every phone.
5. Open the deployed HTTPS link on your phone or desktop and tap **Install App** (or on iOS Safari: **Share → Add to Home Screen**).

> **Security note:** Review and harden `firestore.rules` (for example, adding Cloud Functions move arbitration for competitive ranked matches) before broad public launch.
