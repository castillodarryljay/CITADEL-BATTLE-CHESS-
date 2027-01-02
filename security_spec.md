# Security Specification — Citadel Battle Chess Online PvP

## Collections
1. `/pvpRooms/{roomCode}`
   - `roomCode`: 6-character uppercase alphanumeric identifier (`^[A-Z0-9]{6}$`).
   - Participants: `hostUid`, `guestUid` (empty while private `status == 'waiting'`).
   - Stores match configuration (`gameVariant`, `timeControlSeconds`, `incrementSeconds`), live board state (`initialStateStr`, `stateStr`, `turn`, `moveCount`, `whiteChecks`, `blackChecks`), clocks (`whiteClockMs`, `blackClockMs`, `lastTurnAt`), outcome (`status`, `winner`, `endReason`), draw/rematch state, and emotes.
   - No PII stored (only chosen display usernames `hostName`/`guestName`, max 24 chars).
2. `/pvpRooms/{roomCode}/moves/{moveId}`
   - Immutable move history entries (`${matchSeq}_${moveNumber}`), readable only by the two participants of `/pvpRooms/{roomCode}` and creatable only by a verified participant (`authorUid == request.auth.uid`).
3. `/pvpRooms/{roomCode}/presence/{uid}`
   - Isolated per-player heartbeat subdocuments (`seenAt == request.time`), writable only by `request.auth.uid == uid` when verified as a participant of `/pvpRooms/{roomCode}`. Prevents heartbeat writes from contending with move transactions.
4. `/matchmakingQueue/{uid}`
   - One search ticket per user (`uid`), queryable only while `status == 'searching'`. Can only transition from `searching` to `matched` by the ticket owner or the matching opponent (`matchedWithUid == request.auth.uid`) alongside creation of `/pvpRooms/{matchedRoomCode}` (which verifies opponent's searching status).
5. `/users/{userId}` and `/usernames/{username}`
   - Unique username claim system and bounded Elo rating/statistics updates (`+/- 45` max delta per match, monotonic match count).

## Threat Model & Protections
- **Unauthenticated access**: Blocked. All reads and writes require verified Firebase Google Auth (`request.auth != null && request.auth.token.email_verified == true`).
- **Room enumeration / scraping**: `list` on `/pvpRooms` is disabled (`false`). Private rooms are only fetchable by exact 6-char room code (`get`). Queue listing on `/matchmakingQueue` is restricted strictly to `resource.data.status == 'searching'`.
- **Unauthorized room takeover**: `join` requires `existing().status == 'waiting'`, `existing().guestUid == ''`, `request.auth.uid != existing().hostUid`, and binds `guestUid == request.auth.uid` and `blackUid == request.auth.uid`.
- **Immutability**: `roomCode`, `hostUid`, `matchmaking`, `gameVariant`, `timeControlSeconds`, `incrementSeconds`, and `createdAt` can never be mutated after creation. Move log docs cannot be updated or deleted.
- **Move hijacking / spoofing**: Moves require participant membership, `status == 'active'`, `moveCount == existing().moveCount + 1`, and caller UID matching `whiteUid`/`blackUid` for `existing().turn`.
- **Action-based updates & Terminal state locking**: Every update must match one named action verified with `diff().affectedKeys().hasOnly(...)`. Once `status == 'ended'`, only `emote` and `rematch` actions are permitted.
- **Default deny**: Catch-all `match /{document=**} { allow read, write: if false; }` at top of ruleset.
