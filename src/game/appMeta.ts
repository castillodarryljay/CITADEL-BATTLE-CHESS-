export const APP_NAME = 'Citadel Battle Chess';
export const APP_VERSION = '2.4.1';
export const APP_RELEASE_DATE = 'January 2027';
export const APP_CREATOR = 'SHIRO';
export const TERMS_EFFECTIVE_DATE = 'December 2026';

export interface ChangelogEntry {
  version: string;
  date: string;
  tag: 'LATEST' | 'MAJOR' | 'UPDATE';
  title: string;
  highlights: string[];
}

export const CHANGELOG_ENTRIES: ChangelogEntry[] = [
  {
    version: '2.4.1',
    date: 'January 2027',
    tag: 'LATEST',
    title: 'Online PvP Sync & Matchmaking Reliability',
    highlights: [
      'Deployed updated Firestore security rules fixing PvP move submissions and cross-player matchmaking claims.',
      'Anchored matchmaking and room timers to Firestore server timestamps to eliminate cross-device clock skew.',
      'Fixed false opponent offline notices caused by first-sync presence timestamp comparison.',
      'Added automatic match fallback detection if a matchmaking push notification is dropped on mobile data.',
    ],
  },
  {
    version: '2.4.0',
    date: 'December 2026',
    tag: 'UPDATE',
    title: 'Confirmation Dialogs, Terms & Creator Info',
    highlights: [
      'Added in-game confirmation popups for Exit/Leave Match, Restart, Resign, Sign Out, Reset Settings, and Reset Customization.',
      'Added a dedicated Version & Updates changelog section and Terms of Service.',
      'Added official About & Credits section highlighting creator SHIRO.',
      'Improved Escape-key priority handling across nested modals and dialogs.',
    ],
  },
  {
    version: '2.3.0',
    date: 'December 2026',
    tag: 'MAJOR',
    title: 'Tactical Puzzles, 3D Replay & Fair-Play Clocks',
    highlights: [
      'Launched 10 interactive Tactical Puzzles with a daily rotation, hints, and streak tracking.',
      'Added post-game 3D Move Replay and Copy PGN from Game Over and Profile History.',
      'Introduced online Premoves, Best Move Hints (local/AI), clock increments (+0s/+2s/+3s), and low-time warning ticks.',
      'Hardened online match rules with 45-second disconnect grace timers and active presence heartbeats.',
    ],
  },
  {
    version: '2.2.0',
    date: 'December 2026',
    tag: 'UPDATE',
    title: 'Provisional Elo, Per-Mode Ratings & Progression',
    highlights: [
      'Upgraded Elo math with dynamic K-factor calibration (K=40 provisional, K=32 standard, K=20/K=16 high tiers).',
      'Added separate ratings for Classic, Dama, Chess960, King of the Hill, and Three-Check.',
      'Introduced daily streaks, Profile Milestones, and unlockable cosmetic boards, arenas, and armies.',
      'Added compact mobile player plaques, live captured pieces, and a 15-second rating-matched bot fallback.',
    ],
  },
  {
    version: '2.1.0',
    date: 'December 2026',
    tag: 'UPDATE',
    title: 'Rating-Based Matchmaking & Unique Usernames',
    highlights: [
      'Upgraded Find Battle to match online players by Elo rating with progressive bracket expansion.',
      'Added live queue activity indicators and pre-match commander reveal cards.',
      'Implemented case-insensitive unique username claiming and editing.',
      'Added full 360-degree character inspection and responsive framing across portrait and landscape screens.',
    ],
  },
];

export interface TermsSection {
  id: string;
  heading: string;
  body: string;
}

export const TERMS_SECTIONS: TermsSection[] = [
  {
    id: 'acceptance',
    heading: '1. Acceptance of Terms',
    body: `By accessing or playing ${APP_NAME} (created by ${APP_CREATOR}), you agree to follow these Terms of Service. If you do not agree with any part of these terms, please discontinue using the app.`,
  },
  {
    id: 'fair-play',
    heading: '2. Fair Play & Sportsmanship',
    body: 'Players are expected to play honestly during online PvP matches. Using external chess engines or automated tools to gain an unfair advantage in ranked battles, abusing bugs, harassing other players, or intentionally stalling matches is prohibited and may result in rating adjustments or account restrictions.',
  },
  {
    id: 'accounts',
    heading: '3. Accounts & Usernames',
    body: 'You may play locally or against AI without signing in. Online ranked matchmaking uses optional Google Sign-In solely for account identity and cloud stat syncing. Choose a respectful, unique username—impersonation, offensive names, or attempting to claim reserved names is not permitted.',
  },
  {
    id: 'ratings',
    heading: '4. Virtual Battle Points (Elo)',
    body: 'Battle Points (Elo), rank tiers, win streaks, achievements, and cosmetic unlocks have no real-world monetary value and cannot be exchanged, sold, or transferred. Ratings are calculated for competitive fun and fair matchmaking, and starting ratings begin at 1,200 PTS.',
  },
  {
    id: 'disconnects',
    heading: '5. Disconnections & Match Forfeits',
    body: 'Online matches include a 45-second disconnect grace period and timed clock rules. If a player loses connection beyond the grace window or runs out of time, the opponent may claim victory and Elo points will update accordingly. Leaving an active online match counts as a forfeit.',
  },
  {
    id: 'privacy',
    heading: '6. Data & Privacy',
    body: 'Local preferences, puzzle progress, and guest profiles are stored directly in your browser storage. When signed in for online play, your chosen username, rating stats, and active match state are stored in Firebase Firestore to enable matchmaking and cross-session sync. Your Google email address is never displayed publicly to other players.',
  },
  {
    id: 'ip',
    heading: '7. Creator & Intellectual Property',
    body: `${APP_NAME} is designed and created by ${APP_CREATOR}. The custom interface, matchmaking systems, progression design, and game branding belong to their respective creator and licensors. You may share gameplay clips and PGN exports for personal, non-commercial use.`,
  },
  {
    id: 'disclaimer',
    heading: '8. Disclaimer & Updates',
    body: 'This game is provided "as is" without warranties of uninterrupted online availability. Online features, rating formulas, cosmetic requirements, and these Terms of Service may be updated as the game evolves. Continued play after an update signifies acceptance of the revised terms.',
  },
];
