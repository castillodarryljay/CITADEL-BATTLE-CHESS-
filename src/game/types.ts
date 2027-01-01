export type PieceColor = 'w' | 'b';
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type GameMode = 'local' | 'ai' | 'online';
export type GameVariant = 'standard' | 'chess960' | 'koth' | 'three_check' | 'dama';
export type AIDifficulty = 'easy' | 'medium' | 'hard';
export type GraphicsQuality = 'low' | 'medium' | 'high';
export type TimeControlSeconds = 0 | 180 | 300 | 600 | 900;
export type TimeIncrementSeconds = 0 | 2 | 3;

export type BoardThemeId = 'stone' | 'marble' | 'emerald' | 'obsidian' | 'narra';
export type ArenaThemeId = 'sunset' | 'moonlit' | 'emerald' | 'volcanic' | 'celestial';
export type ArmyPresetId = 'classic' | 'swapped' | 'knights' | 'arcane' | 'raiders';
export type RingPaletteId = 'cobalt_crimson' | 'gold_violet' | 'jade_amber' | 'cyan_rose' | 'ivory_ebony';
export type KnightMountStyle = 'auto' | 'warhorse' | 'skeletal';
export type DamaPieceStyle = 'characters' | 'discs';

export interface CustomizationSettings {
  boardThemeId: BoardThemeId;
  arenaThemeId: ArenaThemeId;
  armyPresetId: ArmyPresetId;
  ringPaletteId: RingPaletteId;
  knightMountStyle: KnightMountStyle;
  damaPieceStyle: DamaPieceStyle;
}

export interface GameSettings {
  battlesEnabled: boolean;
  graphicsQuality: GraphicsQuality;
  muted: boolean;
  autoFlipCamera: boolean;
  showFloatingIcons: boolean;
}

export interface MoveEventPayload {
  from: string;
  to: string;
  piece: PieceType;
  color: PieceColor;
  san: string;
  flags: string;
  captured?: PieceType;
  capturedSquare?: string;
  promotion?: PieceType;
  isCastleKingSide?: boolean;
  isCastleQueenSide?: boolean;
  isEnPassant?: boolean;
  fenAfter: string;
  moveNumber: number;
  isDamaMove?: boolean;
  isDamaPromotion?: boolean;
}

export interface PieceOnSquare {
  square: string;
  type: PieceType;
  color: PieceColor;
  isDamaPiece?: boolean;
  isDamaKing?: boolean;
}

export interface GameOutcome {
  winner: PieceColor | 'draw';
  reason:
    | 'checkmate'
    | 'stalemate'
    | 'insufficient'
    | 'threefold'
    | 'fifty-move'
    | 'timeout'
    | 'resign'
    | 'agreement'
    | 'disconnect'
    | 'king-of-hill'
    | 'three-check'
    | 'dama-capture'
    | 'dama-blocked';
}

export interface PresetEmote {
  id: string;
  label: string;
  glyph: string;
}

export const PRESET_EMOTES: PresetEmote[] = [
  { id: 'salute', label: 'Good luck!', glyph: '⚔' },
  { id: 'nice', label: 'Nice move', glyph: '★' },
  { id: 'oops', label: 'Whoa!', glyph: '!' },
  { id: 'hurry', label: 'Your turn', glyph: '⧗' },
  { id: 'gg', label: 'Well played', glyph: '♛' },
];

export interface OnlinePlayerInfo {
  nickname: string;
  color: PieceColor;
  connected: boolean;
  disconnectedAt: number | null;
}

export interface PvpRoomDoc {
  roomCode: string;
  matchSeq: number;
  hostUid: string;
  hostName: string;
  hostRating: number;
  guestUid: string;
  guestName: string;
  guestRating: number;
  whiteUid: string;
  blackUid: string;
  whiteRating: number;
  blackRating: number;
  matchmaking: boolean;
  gameVariant: GameVariant;
  timeControlSeconds: TimeControlSeconds;
  incrementSeconds: TimeIncrementSeconds;
  status: 'waiting' | 'active' | 'ended';
  initialStateStr: string;
  stateStr: string;
  turn: PieceColor;
  whiteClockMs: number;
  blackClockMs: number;
  whiteChecks: number;
  blackChecks: number;
  moveCount: number;
  lastFrom: string;
  lastTo: string;
  lastSan: string;
  lastPiece: string;
  lastCaptured: string;
  lastCapturedSquare: string;
  lastFlags: string;
  lastPromotion: string;
  winner: '' | PieceColor | 'draw';
  endReason: string;
  drawOfferFrom: '' | PieceColor;
  rematchVotes: string[];
  lastEmoteFrom: string;
  lastEmoteId: string;
  lastEmoteNonce: number;
  createdAt?: unknown;
  updatedAt?: unknown;
  lastTurnAt?: unknown;
}

export interface PvpMoveDoc {
  roomCode: string;
  matchSeq: number;
  moveNumber: number;
  authorUid: string;
  color: PieceColor;
  from: string;
  to: string;
  piece: string;
  san: string;
  flags: string;
  captured: string;
  capturedSquare: string;
  promotion: string;
  stateStrAfter: string;
  turnAfter: PieceColor;
  whiteChecks: number;
  blackChecks: number;
  whiteClockMs: number;
  blackClockMs: number;
  createdAt?: unknown;
}

export interface PvpPresenceDoc {
  uid: string;
  roomCode: string;
  color: PieceColor;
  seenAt?: unknown;
}

export interface MatchmakingTicketDoc {
  uid: string;
  username: string;
  rating: number;
  gameVariant: GameVariant;
  timeControlSeconds: TimeControlSeconds;
  incrementSeconds: TimeIncrementSeconds;
  status: 'searching' | 'matched';
  matchedRoomCode: string;
  matchedWithUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type FirebaseRoomDoc = PvpRoomDoc;

export interface OnlineRoomSnapshot {
  roomCode: string;
  status: 'waiting' | 'active' | 'ended';
  fen: string;
  turn: PieceColor;
  timeControlSeconds: TimeControlSeconds;
  clocks: { w: number; b: number };
  lastTickAt: number;
  players: { w: OnlinePlayerInfo | null; b: OnlinePlayerInfo | null };
  history: MoveEventPayload[];
  outcome: GameOutcome | null;
  drawOfferFrom: PieceColor | null;
  rematchVotes: PieceColor[];
  serverTime: number;
  yourColor: PieceColor;
  yourToken?: string;
}

export type ClientWsMessage =
  | { type: 'create_room'; nickname: string; timeControl: TimeControlSeconds }
  | { type: 'join_room'; roomCode: string; nickname: string; token?: string }
  | { type: 'quick_match'; nickname: string; timeControl: TimeControlSeconds }
  | { type: 'cancel_quick_match' }
  | { type: 'make_move'; from: string; to: string; promotion?: PieceType }
  | { type: 'resign' }
  | { type: 'offer_draw' }
  | { type: 'respond_draw'; accept: boolean }
  | { type: 'request_rematch' }
  | { type: 'emote'; emoteId: string }
  | { type: 'leave_room' }
  | { type: 'ping' };

export type ServerWsMessage =
  | { type: 'room_state'; room: OnlineRoomSnapshot }
  | { type: 'move_applied'; move: MoveEventPayload; room: OnlineRoomSnapshot }
  | { type: 'move_rejected'; reason: string; fen: string }
  | { type: 'quick_match_waiting'; timeControl: TimeControlSeconds }
  | { type: 'quick_match_cancelled' }
  | { type: 'clocks'; clocks: { w: number; b: number }; turn: PieceColor; serverTime: number }
  | { type: 'emote'; fromColor: PieceColor; nickname: string; emoteId: string }
  | { type: 'error'; message: string }
  | { type: 'opponent_disconnected'; color: PieceColor; graceSeconds: number }
  | { type: 'opponent_reconnected'; color: PieceColor }
  | { type: 'room_closed'; reason: string }
  | { type: 'pong'; serverTime: number };
