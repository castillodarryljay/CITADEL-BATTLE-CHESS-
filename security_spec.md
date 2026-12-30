# Security Specification — Citadel Battle Chess Online Rooms

## Collections
1. `/rooms/{roomCode}`
   - `roomCode`: 6-character uppercase alphanumeric identifier (`^[A-Z0-9]{6}$`).
   - Participants: `hostUid`, `guestUid` (empty while `status == 'waiting'`).
   - No PII stored (only chosen display nickname `hostName`/`guestName`, max 24 chars).

## Threat Model & Protections
- **Unauthenticated access**: Blocked. All reads and writes require verified Firebase Google Auth (`request.auth != null && request.auth.token.email_verified == true`).
- **Room enumeration / scraping**: `list` is strictly constrained to `resource.data.status == 'waiting'`, so private active and ended matches cannot be enumerated.
- **Unauthorized room takeover**: `join` requires `existing().status == 'waiting'`, `existing().guestUid == ''`, `request.auth.uid != existing().hostUid`, and binds `guestUid == request.auth.uid` and `blackUid == request.auth.uid`.
- **Immutability**: `roomCode`, `hostUid`, `gameVariant`, `timeControlSeconds`, and `createdAt` can never be mutated after creation.
- **Move hijacking / spoofing**: Moves require `isParticipant()`, `status == 'active'`, and the caller's UID must match the side whose turn it currently is (`whiteUid` when `turn == 'w'`, `blackUid` when `turn == 'b'`).
- **Action-based updates**: Every `update` must satisfy one explicit action (`join`, `move`, `draw_offer`, `draw_respond`, `resign`, `timeout`, `emote`, or `rematch`) verified with `diff().affectedKeys().hasOnly(...)`.
- **Terminal state locking**: Once `status == 'ended'`, gameplay fields cannot be modified; only `emote` and `rematch` actions are permitted.
- **Data bounds**: Bounded string lengths, strict enum checks, bounded `rematchVotes` (`size() <= 2`), bounded clocks (`0..900000`), and `request.time` timestamp validation on `createdAt`, `updatedAt`, and `lastTurnAt`.
- **Default deny**: All paths outside `/rooms/{roomCode}` deny read and write.

## Note on Rules Testing & Client Authority
Because this app deploys as a static PWA on Vercel without a dedicated WebSocket game server, move updates are validated structurally and by turn ownership in Firestore rules and semantically by `chess.js` / `damaEngine.ts` on both clients. Users should review and further harden `firestore.rules` (e.g., adding Cloud Functions move arbitration for competitive ranked play) before broad public release.
