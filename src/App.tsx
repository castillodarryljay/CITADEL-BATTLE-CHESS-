import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Cpu,
  FastForward,
  Flag,
  Handshake,
  History,
  Home,
  Lightbulb,
  Loader2,
  LocateFixed,
  Palette,
  Pause,
  Play,
  RotateCcw,
  Settings,
  SkipBack,
  SkipForward,
  Smile,
  Sparkles,
  Swords,
  Trophy,
  Undo2,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { auth, googleProvider, reconnectFirestoreNetwork, testConnection } from './firebase';
import {
  findBestMove,
  findKingSquare,
  getBoardPieces,
  getLegalMovesForSquare,
  moveToPayload,
  needsPromotion,
} from './game/chessEngine';
import {
  generateChess960Fen,
  getVariantOutcome,
  VARIANT_LIST,
  VARIANT_META,
} from './game/chessVariants';
import {
  applyDamaMove,
  createInitialDamaState,
  damaStateToBoardPieces,
  deserializeDamaState,
  findBestDamaMove,
  getDamaOutcome,
  getLegalDamaMovesForSquare,
  hasMandatoryDamaCapture,
  serializeDamaState,
  type DamaState,
} from './game/damaEngine';
import {
  ensureUserProfileExists,
  getUserFullProfile,
  getUserProfile,
  savePuzzleStatsToFirestore,
  updateUserRatingOnMatchEnd,
  verifyAndSaveUsername,
} from './game/firebaseRoomService';
import {
  computeOpponentOfflineSeconds,
  computeSafeTurnElapsedMs,
  getInitialStateStrForVariant,
  parsePvpRoomOutcome,
  reconstructMovesFromLogs,
  resolvePvpRole,
  shouldClaimPvpTimeout,
} from './game/pvpEngine';
import {
  claimPvpDisconnect,
  claimPvpTimeout,
  createPrivatePvpRoom,
  deleteWaitingPvpRoom,
  enterMatchmakingQueue,
  fetchPvpMovesFromServer,
  fetchPvpRoomFromServer,
  heartbeatMatchmakingTicket,
  joinPrivatePvpRoom,
  leaveMatchmakingQueue,
  offerPvpDraw,
  requestPvpRematch,
  resignPvpMatch,
  respondPvpDraw,
  scanAndClaimQueueMatch,
  sendPvpEmote,
  sendPvpPresence,
  subscribeToMyQueueTicket,
  subscribeToPvpSession,
  submitPvpMove,
  timestampToMs,
} from './game/pvpService';
import { classifyOnlineError } from './game/networkRetry';
import { getEstimatedServerNowMs, hasServerClockCalibration } from './game/serverClock';
import {
  getMatchmakingStage,
  type QueueActivitySummary,
} from './game/matchmaking';
import { computeMaterialFromPieces } from './game/materialUtils';
import {
  buildPgn,
  buildReplayFrames,
  copyTextSafely,
  type ReplayFrame,
} from './game/pgnUtils';
import {
  loadPuzzleProgress,
  savePuzzleProgress,
  type PuzzleProgress,
} from './game/puzzles';
import { sanitizeNickname, validateUsername } from './game/usernameUtils';
import {
  getRankTier,
  getTodayIsoDate,
  loadLocalProfile,
  saveLocalProfile,
  updateDailyStreak,
  type MatchHistoryEntry,
  type UserProfileData,
} from './game/eloRating';
import { APP_CREATOR, APP_VERSION } from './game/appMeta';
import { DEFAULT_CUSTOMIZATION, getArmyPreset, getRingPalette } from './game/themes';
import {
  PRESET_EMOTES,
  type AIDifficulty,
  type CustomizationSettings,
  type GameMode,
  type GameOutcome,
  type GameSettings,
  type GameVariant,
  type MoveEventPayload,
  type PieceColor,
  type PieceType,
  type PvpMoveDoc,
  type PvpRoomDoc,
  type TimeControlSeconds,
  type TimeIncrementSeconds,
} from './game/types';
import { soundEngine } from './scene/audio';
import { ChessSceneController } from './scene/ChessSceneController';
import type { LoadProgressInfo } from './scene/modelLoader';
import { AboutLegalModal, type AboutLegalTab } from './components/AboutLegalModal';
import { ConfirmDialog, type ConfirmDialogProps } from './components/ConfirmDialog';
import { CustomizeModal } from './components/CustomizeModal';
import { CharacterInspectorModal } from './components/CharacterInspectorModal';
import { GameOverModal, PromotionModal, SettingsModal } from './components/GameModals';
import { LoadingOverlay } from './components/LoadingOverlay';
import { MultiplayerModal, type MatchedOpponentPreview } from './components/MultiplayerModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ProfileModal } from './components/ProfileModal';
import { PuzzlesModal } from './components/PuzzlesModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { RulesGuideModal } from './components/RulesGuideModal';
import { PieceGlyph, TitleEmblem } from './components/TitleEmblem';
import { UpdatePrompt } from './components/UpdatePrompt';

const SETTINGS_KEY = 'citadel_chess_settings_v1';
const CUSTOM_KEY = 'citadel_chess_custom_v1';
const NICKNAME_KEY = 'citadel_chess_nick_v1';

const DEFAULT_SETTINGS: GameSettings = {
  battlesEnabled: true,
  graphicsQuality: 'medium',
  muted: false,
  autoFlipCamera: true,
  showFloatingIcons: true,
};

function loadSavedSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadSavedCustomization(): CustomizationSettings {
  try {
    const raw = localStorage.getItem(CUSTOM_KEY);
    if (!raw) return { ...DEFAULT_CUSTOMIZATION };
    return { ...DEFAULT_CUSTOMIZATION, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_CUSTOMIZATION };
  }
}

function formatClock(seconds: number, unlimited: boolean): string {
  if (unlimited) return '∞';
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<ChessSceneController | null>(null);
  const chessRef = useRef<Chess>(new Chess());
  const damaRef = useRef<DamaState>(createInitialDamaState());
  const damaHistoryStackRef = useRef<DamaState[]>([]);
  const checksStackRef = useRef<Array<{ w: number; b: number }>>([]);
  const aiWorkerRef = useRef<Worker | null>(null);
  const aiRequestIdRef = useRef(0);
  const noticeTimerRef = useRef<number>(0);
  const emoteTimerRef = useRef<number>(0);
  const aiTimerRef = useRef<number>(0);
  const roomUnsubRef = useRef<(() => void) | null>(null);
  const queueUnsubRef = useRef<(() => void) | null>(null);
  const lastProcessedMatchSeqRef = useRef<number>(-1);
  const lastProcessedMoveCountRef = useRef<number>(-1);
  const lastProcessedEmoteNonceRef = useRef<number>(0);
  const timeoutClaimedRef = useRef<boolean>(false);
  const pendingRoomJoinRef = useRef<string | null>(null);
  const nicknameRef = useRef('Commander');

  const [screen, setScreen] = useState<'title' | 'playing'>('title');
  const [mode, setMode] = useState<GameMode>('local');
  const [gameVariant, setGameVariant] = useState<GameVariant>('standard');
  const [aiDifficulty, setAiDifficulty] = useState<AIDifficulty>('medium');
  const [settings, setSettings] = useState<GameSettings>(loadSavedSettings);
  const [customization, setCustomization] = useState<CustomizationSettings>(loadSavedCustomization);

  // Loading state
  const [modelsLoaded, setModelsLoaded] = useState(false);
  const [loadProgress, setLoadProgress] = useState<LoadProgressInfo>({
    loaded: 0,
    total: 9,
    percent: 0,
    currentLabel: 'Initializing courtyard...',
  });
  const [loadError, setLoadError] = useState<string | null>(null);

  // Game state mirrored for HUD
  const [fen, setFen] = useState(() => chessRef.current.fen());
  const [damaState, setDamaState] = useState<DamaState>(() => damaRef.current);
  const [whiteChecks, setWhiteChecks] = useState(0);
  const [blackChecks, setBlackChecks] = useState(0);
  const [history, setHistory] = useState<MoveEventPayload[]>([]);
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [animating, setAnimating] = useState(false);
  const [inBattle, setInBattle] = useState(false);
  const [aiThinking, setAiThinking] = useState(false);
  const [pendingPromo, setPendingPromo] = useState<{ from: string; to: string; color: PieceColor } | null>(null);
  const [outcome, setOutcome] = useState<GameOutcome | null>(null);

  // UI chrome state
  const [dockOpen, setDockOpen] = useState(true);
  const [showHistory, setShowHistory] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showCustomize, setShowCustomize] = useState(false);
  const [showInspector, setShowInspector] = useState(false);
  const [showEmotes, setShowEmotes] = useState(false);
  const [showMultiplayer, setShowMultiplayer] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [showPuzzles, setShowPuzzles] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [aboutLegalTab, setAboutLegalTab] = useState<AboutLegalTab | null>(null);
  const [confirmState, setConfirmState] = useState<Omit<ConfirmDialogProps, 'onCancel'> | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [hintSquares, setHintSquares] = useState<[string, string] | null>(null);
  const [premove, setPremove] = useState<{ from: string; to: string; promotion?: PieceType } | null>(null);
  const [puzzleProgress, setPuzzleProgress] = useState<PuzzleProgress>(loadPuzzleProgress);

  // Post-game 3D replay state
  const [replayFrames, setReplayFrames] = useState<ReplayFrame[] | null>(null);
  const [replayPly, setReplayPly] = useState(0);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replayMeta, setReplayMeta] = useState<{
    white: string;
    black: string;
    movesSan: string[];
    initialFen?: string;
    variant: GameVariant;
    outcome?: GameOutcome | null;
  } | null>(null);
  const matchInitialFenRef = useRef<string | undefined>(undefined);
  const lastClockTickSecRef = useRef<number>(-1);

  // Profile & Battle Points (Elo) state
  const [userProfile, setUserProfile] = useState<UserProfileData>(loadLocalProfile);
  const [lastRatingDelta, setLastRatingDelta] = useState<{ delta: number; newRating: number } | null>(null);

  // Firebase Auth & Online PvP state
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [nickname, setNickname] = useState(() => {
    try {
      return localStorage.getItem(NICKNAME_KEY) || 'Commander';
    } catch {
      return 'Commander';
    }
  });
  const [timeControl, setTimeControl] = useState<TimeControlSeconds>(300);
  const [incrementSeconds, setIncrementSeconds] = useState<TimeIncrementSeconds>(0);
  const [oppOfflineSeconds, setOppOfflineSeconds] = useState(0);
  const [onlineBusy, setOnlineBusy] = useState(false);
  const [onlineAction, setOnlineAction] = useState<'idle' | 'queue' | 'create' | 'join' | 'username'>('idle');
  const [quickMatchSearching, setQuickMatchSearching] = useState(false);
  const [searchSeconds, setSearchSeconds] = useState(0);
  const [searchWindow, setSearchWindow] = useState(100);
  const [searchBroadened, setSearchBroadened] = useState(false);
  const [queueActivity, setQueueActivity] = useState<QueueActivitySummary | null>(null);
  const [matchedPreview, setMatchedPreview] = useState<MatchedOpponentPreview | null>(null);
  const searchTimerRef = useRef<number | null>(null);
  const matchRevealTimerRef = useRef<number | null>(null);
  const matchPollBusyRef = useRef(false);
  const lastSearchScanRef = useRef(0);
  const lastHeartbeatRef = useRef(0);
  const queueEnteredLocalAtRef = useRef(0);
  const searchSecondsRef = useRef(0);
  const searchBroadenedRef = useRef(false);
  const roomActiveLocalAtRef = useRef(0);
  const lastOppPresenceSeenServerRef = useRef(0);
  const lastOppPresenceLocalAtRef = useRef(0);
  const moveInFlightRef = useRef(false);
  const [moveSubmitting, setMoveSubmitting] = useState(false);
  const [onlineReconnecting, setOnlineReconnecting] = useState(false);
  const onlineMovesSanRef = useRef<string[]>([]);
  const onlineMovesRef = useRef<PvpMoveDoc[]>([]);
  const activeRoomCodeRef = useRef<string | null>(null);
  const matchRevealPendingRef = useRef<boolean>(false);
  const processRoomSnapshotRef = useRef<(room: PvpRoomDoc, snapToState?: boolean) => void>(() => {});
  const roomReconnectTimerRef = useRef<number | null>(null);
  const roomReconnectAttemptsRef = useRef(0);
  const lastResumeSyncAtRef = useRef(0);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [onlineRoom, setOnlineRoom] = useState<PvpRoomDoc | null>(null);
  const [oppPresenceMap, setOppPresenceMap] = useState<Record<string, number>>({});
  const oppPresenceMapRef = useRef<Record<string, number>>({});
  const [liveClocks, setLiveClocks] = useState<{ w: number; b: number }>({ w: 300, b: 300 });
  const [emoteToast, setEmoteToast] = useState<{ text: string; glyph: string; from: string } | null>(null);

  const isDama = gameVariant === 'dama';
  const myOnlineColor: PieceColor = useMemo(() => {
    if (!onlineRoom || !authUser) return 'w';
    return onlineRoom.whiteUid === authUser.uid ? 'w' : 'b';
  }, [onlineRoom, authUser]);

  const stateRef = useRef({
    screen,
    mode,
    gameVariant,
    aiDifficulty,
    settings,
    selectedSquare,
    animating,
    aiThinking,
    pendingPromo,
    outcome,
    onlineRoom,
    authUser,
    myOnlineColor,
    whiteChecks,
    blackChecks,
    liveClocks,
    quickMatchSearching,
  });
  stateRef.current = {
    screen,
    mode,
    gameVariant,
    aiDifficulty,
    settings,
    selectedSquare,
    animating,
    aiThinking,
    pendingPromo,
    outcome,
    onlineRoom,
    authUser,
    myOnlineColor,
    whiteChecks,
    blackChecks,
    liveClocks,
    quickMatchSearching,
  };

  const chessSummary = useMemo(() => {
    const c = new Chess(fen);
    return { turn: c.turn() as PieceColor, inCheck: c.isCheck() };
  }, [fen]);
  const turn: PieceColor = isDama ? damaState.turn : chessSummary.turn;
  const inCheck: boolean = isDama ? false : chessSummary.inCheck;
  const damaMustCapture = isDama && !outcome && hasMandatoryDamaCapture(damaState);
  const liveMaterial = useMemo(() => {
    if (replayFrames && replayFrames[replayPly]) {
      return computeMaterialFromPieces(replayFrames[replayPly].pieces, false);
    }
    if (isDama) {
      return computeMaterialFromPieces(damaStateToBoardPieces(damaState), true);
    }
    return computeMaterialFromPieces(getBoardPieces(new Chess(fen)), false);
  }, [isDama, damaState, fen, replayFrames, replayPly]);
  const captured = useMemo(
    () => ({ byWhite: liveMaterial.capturedByWhite, byBlack: liveMaterial.capturedByBlack }),
    [liveMaterial],
  );
  const materialAdv = liveMaterial.advantage;
  const playerColor: PieceColor = mode === 'online' && onlineRoom ? myOnlineColor : 'w';
  const ringPalette = useMemo(() => getRingPalette(customization.ringPaletteId), [customization.ringPaletteId]);
  const armyPreset = useMemo(() => getArmyPreset(customization.armyPresetId), [customization.armyPresetId]);

  const flashNotice = useCallback((msg: string) => {
    setNotice(msg);
    clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice((curr) => (curr === msg ? null : curr));
    }, 2800);
  }, []);

  // Mirror game state to document.body.dataset.state
  useEffect(() => {
    if (screen === 'title') document.body.dataset.state = 'title';
    else if (outcome) document.body.dataset.state = 'gameover';
    else document.body.dataset.state = 'playing';
  }, [screen, outcome]);

  // Firebase Auth listener & startup connectivity check
  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      if (user) {
        try {
          const fullProf = await getUserFullProfile(user.uid);
          if (fullProf) {
            setUserProfile(fullProf);
            setNickname(fullProf.username);
            saveLocalProfile(fullProf);
            void ensureUserProfileExists(fullProf.username);
          } else {
            const savedName = await getUserProfile(user.uid);
            const initialName = sanitizeNickname(savedName || user.displayName || 'Commander');
            setNickname(initialName);
            setUserProfile((prev) => {
              const updated = {
                ...prev,
                uid: user.uid,
                username: initialName,
                email: user.email || '',
              };
              saveLocalProfile(updated);
              return updated;
            });
            void ensureUserProfileExists(initialName);
          }
        } catch {
          // Fallback to local profile on error
        }
      }
      if (user && pendingRoomJoinRef.current) {
        const code = pendingRoomJoinRef.current;
        pendingRoomJoinRef.current = null;
        void handleJoinOnlineRoom(code);
      }
    });
    return () => {
      unsub();
      roomUnsubRef.current?.();
      queueUnsubRef.current?.();
      clearTimeout(noticeTimerRef.current);
      clearTimeout(emoteTimerRef.current);
      clearTimeout(aiTimerRef.current);
      clearTimeout(matchRevealTimerRef.current ?? undefined);
      if (searchTimerRef.current) clearInterval(searchTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist settings, customization & nickname
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore
    }
    controllerRef.current?.updateSettings(settings);
  }, [settings]);

  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_KEY, JSON.stringify(customization));
    } catch {
      // ignore
    }
    controllerRef.current?.updateCustomization(customization);
  }, [customization]);

  useEffect(() => {
    nicknameRef.current = nickname;
    try {
      localStorage.setItem(NICKNAME_KEY, nickname);
    } catch {
      // ignore
    }
  }, [nickname]);

  useEffect(() => {
    controllerRef.current?.setGameVariant(gameVariant);
  }, [gameVariant]);

  // Sync board highlights to Three.js controller
  const syncHighlights = useCallback(
    (sel: string | null) => {
      const ctrl = controllerRef.current;
      if (!ctrl) return;
      if (replayFrames && replayFrames[replayPly]) {
        const rf = replayFrames[replayPly];
        const lastPair: [string, string] | null = rf.lastFrom && rf.lastTo ? [rf.lastFrom, rf.lastTo] : null;
        ctrl.setHighlights(null, [], lastPair, null, null, null);
        return;
      }
      const premovePair: [string, string] | null = premove ? [premove.from, premove.to] : null;
      if (stateRef.current.gameVariant === 'dama') {
        const ds = damaRef.current;
        const legal = sel
          ? getLegalDamaMovesForSquare(ds, sel).map((m) => ({
              square: m.to,
              isCapture: Boolean(m.capturedSquare),
            }))
          : [];
        const last = history.length > 0 ? history[history.length - 1] : null;
        const lastPair: [string, string] | null = last ? [last.from, last.to] : null;
        ctrl.setHighlights(sel, legal, lastPair, ds.chainSquare, premovePair, hintSquares);
        return;
      }
      const chess = chessRef.current;
      const legal = sel
        ? getLegalMovesForSquare(chess, sel).map((m) => ({
            square: m.to,
            isCapture: Boolean(m.captured),
          }))
        : [];
      const last = history.length > 0 ? history[history.length - 1] : null;
      const lastPair: [string, string] | null = last ? [last.from, last.to] : null;
      const checkSq = chess.isCheck() ? findKingSquare(chess, chess.turn() as PieceColor) : null;
      ctrl.setHighlights(sel, legal, lastPair, checkSq, premovePair, hintSquares);
    },
    [history, premove, hintSquares, replayFrames, replayPly],
  );

  useEffect(() => {
    syncHighlights(selectedSquare);
  }, [selectedSquare, fen, damaState, history, gameVariant, premove, hintSquares, replayFrames, replayPly, syncHighlights]);

  // Auto-advance 3D Replay playback
  useEffect(() => {
    if (!replayPlaying || !replayFrames) return;
    if (replayPly >= replayFrames.length - 1) {
      setReplayPlaying(false);
      return;
    }
    const id = window.setTimeout(() => {
      const next = replayPly + 1;
      setReplayPly(next);
      const frame = replayFrames[next];
      if (frame) {
        controllerRef.current?.syncBoardInstant(frame.pieces);
        soundEngine.playSelect();
      }
    }, 950);
    return () => clearTimeout(id);
  }, [replayPlaying, replayFrames, replayPly]);

  // Live local clock ticker + low-time warning tick + opponent disconnect monitor
  useEffect(() => {
    if (!onlineRoom || onlineRoom.status !== 'active') {
      setOppOfflineSeconds(0);
      lastClockTickSecRef.current = -1;
      if (onlineRoom) {
        setLiveClocks({
          w: onlineRoom.whiteClockMs / 1000,
          b: onlineRoom.blackClockMs / 1000,
        });
      }
      return;
    }

    const updateTick = () => {
      const localNowMs = Date.now();
      const serverNowMs = getEstimatedServerNowMs(localNowMs);
      const myUid = authUser?.uid ?? '';
      const oppUid = myUid ? (onlineRoom.whiteUid === myUid ? onlineRoom.blackUid : onlineRoom.whiteUid) : '';
      const oppSeenMs = oppUid ? oppPresenceMapRef.current[oppUid] : undefined;
      const offlineSec = computeOpponentOfflineSeconds({
        hasOpponent: Boolean(oppUid),
        roomActive: onlineRoom.status === 'active',
        localNowMs,
        roomActiveLocalAtMs: roomActiveLocalAtRef.current,
        oppPresenceLocalAtMs: lastOppPresenceLocalAtRef.current,
        oppPresenceServerMs: typeof oppSeenMs === 'number' ? oppSeenMs : null,
        lastTurnAtMs: timestampToMs(onlineRoom.lastTurnAt),
        serverNowMs,
        hasClockCalibration: hasServerClockCalibration(),
      });
      setOppOfflineSeconds(offlineSec);

      if (onlineRoom.timeControlSeconds <= 0) {
        return;
      }

      const calibrated = hasServerClockCalibration();
      const lastTurnAtMs = timestampToMs(onlineRoom.lastTurnAt);
      const elapsedMs = computeSafeTurnElapsedMs({
        hasClockCalibration: calibrated,
        serverNowMs,
        lastTurnAtMs,
        localNowMs,
        roomActiveLocalAtMs: roomActiveLocalAtRef.current,
      });
      const wMs = onlineRoom.turn === 'w' ? Math.max(0, onlineRoom.whiteClockMs - elapsedMs) : onlineRoom.whiteClockMs;
      const bMs = onlineRoom.turn === 'b' ? Math.max(0, onlineRoom.blackClockMs - elapsedMs) : onlineRoom.blackClockMs;
      setLiveClocks({ w: wMs / 1000, b: bMs / 1000 });

      const activeSec = Math.ceil((onlineRoom.turn === 'w' ? wMs : bMs) / 1000);
      if (activeSec > 0 && activeSec <= 10 && activeSec !== lastClockTickSecRef.current) {
        lastClockTickSecRef.current = activeSec;
        soundEngine.playClockTick();
      }

      if (
        !timeoutClaimedRef.current &&
        shouldClaimPvpTimeout({
          timeControlSeconds: onlineRoom.timeControlSeconds,
          status: onlineRoom.status,
          turn: onlineRoom.turn,
          whiteClockMs: onlineRoom.whiteClockMs,
          blackClockMs: onlineRoom.blackClockMs,
          lastTurnAtMs,
          serverNowMs,
          hasClockCalibration: calibrated,
          safetyBufferMs: 1500,
        })
      ) {
        timeoutClaimedRef.current = true;
        void claimPvpTimeout(onlineRoom.roomCode).catch(() => {
          timeoutClaimedRef.current = false;
        });
      }
    };

    updateTick();
    const id = window.setInterval(updateTick, 500);
    return () => clearInterval(id);
  }, [onlineRoom, authUser?.uid, oppPresenceMap]);

  // Isolated presence heartbeat every 10s (lives in /pvpRooms/{roomCode}/presence/{uid}, never contends with moves)
  useEffect(() => {
    if (!onlineRoom || onlineRoom.status !== 'active' || !authUser) return;
    const ping = () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      void sendPvpPresence(onlineRoom.roomCode, myOnlineColor);
    };
    ping();
    const id = window.setInterval(ping, 10000);
    return () => clearInterval(id);
  }, [onlineRoom?.roomCode, onlineRoom?.status, authUser, myOnlineColor]);

  // Sync ?room=XXXXXX in URL for active matches so mobile page reloads rejoin cleanly
  const syncRoomUrlParam = useCallback((roomCode: string | null) => {
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get('autostart') === '1') return;
      if (roomCode) {
        if (url.searchParams.get('room') === roomCode) return;
        url.searchParams.set('room', roomCode);
      } else {
        if (!url.searchParams.has('room')) return;
        url.searchParams.delete('room');
      }
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      // Ignore sandboxed history errors
    }
  }, []);

  // Sync active match when hotspot/mobile data returns or tab resumes from background (no disableNetwork churn!)
  useEffect(() => {
    const handleResume = (forceSync = false) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      const now = Date.now();
      if (!forceSync && now - lastResumeSyncAtRef.current < 1500) return;
      lastResumeSyncAtRef.current = now;

      void reconnectFirestoreNetwork(false).then(async () => {
        const code = activeRoomCodeRef.current;
        if (!code || !auth.currentUser) return;
        const [fresh, moves] = await Promise.all([
          fetchPvpRoomFromServer(code),
          fetchPvpMovesFromServer(code),
        ]);
        if (moves.length > 0) {
          onlineMovesRef.current = moves;
        }
        if (fresh) {
          setOnlineReconnecting(false);
          setOnlineError(null);
          processRoomSnapshotRef.current(fresh, true);
        }
      });
    };
    const onOnline = () => handleResume(true);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') handleResume(false);
    };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Detach active Firestore PvP session & matchmaking ticket
  const detachRoom = useCallback(
    (deleteIfWaiting = false, resetReconnectCount = true) => {
      const curr = stateRef.current.onlineRoom;
      roomUnsubRef.current?.();
      roomUnsubRef.current = null;
      queueUnsubRef.current?.();
      queueUnsubRef.current = null;
      if (roomReconnectTimerRef.current) {
        window.clearTimeout(roomReconnectTimerRef.current);
        roomReconnectTimerRef.current = null;
      }
      if (resetReconnectCount) {
        roomReconnectAttemptsRef.current = 0;
      }
      clearTimeout(matchRevealTimerRef.current ?? undefined);
      matchRevealTimerRef.current = null;
      matchRevealPendingRef.current = false;
      activeRoomCodeRef.current = null;
      onlineMovesSanRef.current = [];
      onlineMovesRef.current = [];
      oppPresenceMapRef.current = {};
      setOppPresenceMap({});
      roomActiveLocalAtRef.current = 0;
      lastOppPresenceSeenServerRef.current = 0;
      lastOppPresenceLocalAtRef.current = 0;
      moveInFlightRef.current = false;
      setMoveSubmitting(false);
      setOnlineReconnecting(false);
      lastProcessedMatchSeqRef.current = -1;
      lastProcessedMoveCountRef.current = -1;
      lastProcessedEmoteNonceRef.current = 0;
      timeoutClaimedRef.current = false;
      setQuickMatchSearching(false);
      syncRoomUrlParam(null);
      if (deleteIfWaiting) {
        void leaveMatchmakingQueue();
        if (curr && curr.status === 'waiting' && curr.hostUid === stateRef.current.authUser?.uid) {
          void deleteWaitingPvpRoom(curr.roomCode);
        }
      }
    },
    [syncRoomUrlParam],
  );

  const processRoomSnapshot = useCallback(
    (room: PvpRoomDoc, snapToState = false) => {
      setOnlineRoom(room);
      setOnlineError(null);
      setOnlineReconnecting(false);
      const uid = stateRef.current.authUser?.uid ?? '';
      const role = resolvePvpRole(room, uid);
      const myColor = role.myColor;

      // Handle incoming preset emotes
      if (
        room.lastEmoteId &&
        room.lastEmoteNonce &&
        room.lastEmoteNonce > lastProcessedEmoteNonceRef.current
      ) {
        lastProcessedEmoteNonceRef.current = room.lastEmoteNonce;
        const def = PRESET_EMOTES.find((e) => e.id === room.lastEmoteId);
        if (def) {
          const sender = room.lastEmoteFrom === room.hostUid ? room.hostName : room.guestName || 'Opponent';
          soundEngine.playEmote();
          setEmoteToast({ text: def.label, glyph: def.glyph, from: sender });
          clearTimeout(emoteTimerRef.current);
          emoteTimerRef.current = window.setTimeout(() => setEmoteToast(null), 2800);
        }
      }

      if (room.status === 'waiting') {
        setGameVariant(room.gameVariant);
        return;
      }

      syncRoomUrlParam(room.roomCode);

      // While the matchmaking reveal card is on screen, hold state transitions until the reveal ends
      if (matchRevealPendingRef.current && lastProcessedMoveCountRef.current !== -1) {
        return;
      }

      const isFirstSync = lastProcessedMatchSeqRef.current === -1 || lastProcessedMoveCountRef.current === -1;
      const isRematchReset = !isFirstSync && room.matchSeq !== lastProcessedMatchSeqRef.current;
      const hasNewMove = !isFirstSync && !isRematchReset && room.moveCount > lastProcessedMoveCountRef.current;

      if (room.status === 'active' && (isFirstSync || isRematchReset || roomActiveLocalAtRef.current === 0)) {
        roomActiveLocalAtRef.current = Date.now();
      }
      if (isRematchReset) {
        const oppUid = role.oppUid;
        lastOppPresenceSeenServerRef.current = oppUid ? (oppPresenceMapRef.current[oppUid] ?? 0) : 0;
        lastOppPresenceLocalAtRef.current = Date.now();
      }

      setMode('online');
      setGameVariant(room.gameVariant);
      setWhiteChecks(room.whiteChecks);
      setBlackChecks(room.blackChecks);
      timeoutClaimedRef.current = false;

      const applyOnlineRatingResult = (parsedOutcome: GameOutcome, targetRoom: PvpRoomDoc = room) => {
        if (!uid) return;
        const currentMovesSan = [...onlineMovesSanRef.current];
        void updateUserRatingOnMatchEnd(uid, targetRoom, {
          movesSan: currentMovesSan.length > 0 ? currentMovesSan : undefined,
          initialFen: matchInitialFenRef.current,
        }).then((res) => {
          if (!res) return;
          setLastRatingDelta({ delta: res.delta, newRating: res.newRating });
          if (res.alreadyProcessed) return;
          setUserProfile((prev) => {
            const updated: UserProfileData = {
              ...prev,
              rating: res.newRating,
              peakRating: Math.max(prev.peakRating, res.newRating),
              totalMatches: prev.totalMatches + 1,
              wins: prev.wins + (parsedOutcome.winner === myColor ? 1 : 0),
              losses: prev.losses + (parsedOutcome.winner !== 'draw' && parsedOutcome.winner !== myColor ? 1 : 0),
              draws: prev.draws + (parsedOutcome.winner === 'draw' ? 1 : 0),
              winStreak: res.winStreak ?? prev.winStreak,
              bestWinStreak: res.bestWinStreak ?? prev.bestWinStreak,
              dailyStreak: res.dailyStreak ?? prev.dailyStreak,
              variantRatings: res.variantRating
                ? { ...(prev.variantRatings ?? {}), [targetRoom.gameVariant]: res.variantRating }
                : prev.variantRatings,
              lastRatedRoomCode: targetRoom.roomCode,
            };
            saveLocalProfile(updated);
            return updated;
          });
        });
      };

      const enterRoomLive = (targetRoom: PvpRoomDoc = room) => {
        matchRevealPendingRef.current = false;
        setShowMultiplayer(false);
        setQuickMatchSearching(false);
        setSearchBroadened(false);
        setQueueActivity(null);
        setMatchedPreview(null);
        setScreen('playing');
        setSelectedSquare(null);
        setPendingPromo(null);
        setPremove(null);
        setHintSquares(null);
        setReplayFrames(null);
        setReplayMeta(null);
        setReplayPlaying(false);

        const loggedMoves = reconstructMovesFromLogs(
          onlineMovesRef.current,
          targetRoom.matchSeq,
          targetRoom.gameVariant,
        );
        setHistory(loggedMoves);
        onlineMovesSanRef.current = loggedMoves.map((m) => m.san);

        const initialOutcome = parsePvpRoomOutcome(targetRoom);
        setOutcome(initialOutcome);
        if (targetRoom.gameVariant !== 'dama') {
          matchInitialFenRef.current =
            targetRoom.initialStateStr ||
            (targetRoom.moveCount === 0
              ? targetRoom.stateStr
              : targetRoom.gameVariant !== 'chess960'
                ? getInitialStateStrForVariant(targetRoom.gameVariant)
                : undefined);
        } else {
          matchInitialFenRef.current = undefined;
        }
        lastProcessedMatchSeqRef.current = targetRoom.matchSeq;
        lastProcessedMoveCountRef.current = targetRoom.moveCount;

        const ctrl = controllerRef.current;
        ctrl?.setTitleMode(false);
        ctrl?.setGameVariant(targetRoom.gameVariant);
        ctrl?.clearTacticalMarks();

        if (targetRoom.gameVariant === 'dama') {
          const parsed = deserializeDamaState(targetRoom.stateStr);
          damaRef.current = parsed;
          setDamaState(parsed);
          ctrl?.syncBoardInstant(damaStateToBoardPieces(parsed));
          if (!initialOutcome && parsed.turn === myColor && parsed.chainSquare) {
            setSelectedSquare(parsed.chainSquare);
          }
        } else {
          chessRef.current.load(targetRoom.stateStr);
          setFen(targetRoom.stateStr);
          ctrl?.syncBoardInstant(getBoardPieces(chessRef.current));
        }
        ctrl?.focusCameraForColor(myColor, false);

        if (initialOutcome) {
          applyOnlineRatingResult(initialOutcome, targetRoom);
        }
      };

      if (isFirstSync || isRematchReset) {
        lastProcessedMatchSeqRef.current = room.matchSeq;
        lastProcessedMoveCountRef.current = room.moveCount;
        setLastRatingDelta(null);

        const showMatchReveal =
          isFirstSync &&
          room.matchmaking === true &&
          room.status === 'active' &&
          room.moveCount === 0 &&
          Boolean(room.guestUid);

        if (showMatchReveal) {
          matchRevealPendingRef.current = true;
          setQuickMatchSearching(false);
          setShowMultiplayer(true);
          setMatchedPreview({
            myName: role.myName,
            myRating: role.myRating,
            myColor,
            oppName: role.oppName,
            oppRating: role.oppRating,
            gameVariant: room.gameVariant,
            timeControlSeconds: room.timeControlSeconds,
          });
          clearTimeout(matchRevealTimerRef.current ?? undefined);
          matchRevealTimerRef.current = window.setTimeout(() => {
            matchRevealPendingRef.current = false;
            const latest = stateRef.current.onlineRoom;
            const target = latest && latest.roomCode === room.roomCode ? latest : room;
            enterRoomLive(target);
          }, 1250);
        } else {
          enterRoomLive(room);
        }
        return;
      }

      if (hasNewMove && room.lastFrom && room.lastTo) {
        const previousCount = lastProcessedMoveCountRef.current;
        lastProcessedMatchSeqRef.current = room.matchSeq;
        lastProcessedMoveCountRef.current = room.moveCount;
        setSelectedSquare(null);

        const parsedDama = room.gameVariant === 'dama' ? deserializeDamaState(room.stateStr) : null;
        // In Dama multi-jump chains, room.turn remains the mover's color, so derive mover color from the piece at lastTo
        const moverColor: PieceColor = parsedDama
          ? (parsedDama.board[room.lastTo]?.color ?? (room.turn === 'w' ? 'b' : 'w'))
          : (room.turn === 'w' ? 'b' : 'w');

        // A move from the opponent also proves live connection right now
        if (moverColor !== myColor) {
          lastOppPresenceLocalAtRef.current = Date.now();
        }

        const movePayload: MoveEventPayload = {
          from: room.lastFrom,
          to: room.lastTo,
          piece: (room.lastPiece || 'p') as PieceType,
          color: moverColor,
          san: room.lastSan || `${room.lastFrom}-${room.lastTo}`,
          flags: room.lastFlags || '',
          captured: room.lastCaptured ? (room.lastCaptured as PieceType) : undefined,
          capturedSquare: room.lastCapturedSquare || undefined,
          promotion: room.lastPromotion ? (room.lastPromotion as PieceType) : undefined,
          isCastleKingSide: Boolean(room.lastFlags?.includes('k')),
          isCastleQueenSide: Boolean(room.lastFlags?.includes('q')),
          isEnPassant: Boolean(room.lastFlags?.includes('e')),
          isDamaMove: room.gameVariant === 'dama',
          fenAfter: room.stateStr,
          moveNumber: room.moveCount,
        };
        setHistory((prev) => {
          if (prev.some((m) => m.moveNumber === movePayload.moveNumber)) return prev;
          const next = [...prev, movePayload];
          onlineMovesSanRef.current = next.map((m) => m.san);
          return next;
        });

        const parsedOutcome = parsePvpRoomOutcome(room);
        const ctrl = controllerRef.current;
        const shouldSnap = snapToState || room.moveCount - previousCount > 1;

        const onOnlineGameOver = () => {
          if (parsedOutcome) {
            setOutcome(parsedOutcome);
            ctrl?.playGameOverCelebration(parsedOutcome.winner);
            soundEngine.playVictory();
            applyOnlineRatingResult(parsedOutcome, room);
          }
        };

        if (parsedDama) {
          damaRef.current = parsedDama;
          setDamaState(parsedDama);
          const boardAfter = damaStateToBoardPieces(parsedDama);
          const afterAnim = () => {
            if (parsedOutcome) {
              onOnlineGameOver();
            } else if (parsedDama.turn === myColor && parsedDama.chainSquare) {
              setSelectedSquare(parsedDama.chainSquare);
              flashNotice('Chain capture! Jump again!');
            }
          };
          if (ctrl && !shouldSnap) {
            ctrl.animateMove(movePayload, boardAfter, afterAnim, undefined);
          } else {
            ctrl?.syncBoardInstant(boardAfter);
            afterAnim();
          }
        } else {
          chessRef.current.load(room.stateStr);
          setFen(room.stateStr);
          const boardAfter = getBoardPieces(chessRef.current);
          const afterAnim = () => {
            if (parsedOutcome) {
              onOnlineGameOver();
            } else if (chessRef.current.isCheck()) {
              soundEngine.playCheck();
            }
          };
          if (ctrl && !shouldSnap) {
            ctrl.animateMove(movePayload, boardAfter, afterAnim, undefined);
          } else {
            ctrl?.syncBoardInstant(boardAfter);
            afterAnim();
          }
        }
      } else if (room.status === 'ended') {
        const parsedOutcome = parsePvpRoomOutcome(room);
        setOutcome(parsedOutcome);
        if (parsedOutcome) {
          applyOnlineRatingResult(parsedOutcome, room);
        }
      } else if (snapToState) {
        setSelectedSquare(null);
        const ctrl = controllerRef.current;
        if (room.gameVariant === 'dama') {
          const parsed = deserializeDamaState(room.stateStr);
          damaRef.current = parsed;
          setDamaState(parsed);
          ctrl?.syncBoardInstant(damaStateToBoardPieces(parsed));
          if (parsed.turn === myColor && parsed.chainSquare) {
            setSelectedSquare(parsed.chainSquare);
          }
        } else {
          chessRef.current.load(room.stateStr);
          setFen(room.stateStr);
          ctrl?.syncBoardInstant(getBoardPieces(chessRef.current));
        }
      }
    },
    [flashNotice, syncRoomUrlParam],
  );
  processRoomSnapshotRef.current = processRoomSnapshot;

  // Subscribe to a Firestore PvP session (/pvpRooms + /moves + /presence)
  const attachToRoom = useCallback(
    (roomCode: string, isRetry = false) => {
      detachRoom(false, !isRetry);
      activeRoomCodeRef.current = roomCode;
      roomUnsubRef.current = subscribeToPvpSession(roomCode, {
        onRoom: (room) => {
          roomReconnectAttemptsRef.current = 0;
          processRoomSnapshotRef.current(room, false);
        },
        onRoomRemoved: () => {
          const neverLoaded = lastProcessedMatchSeqRef.current === -1;
          flashNotice('Room was closed.');
          if (neverLoaded) {
            setOnlineError('Match room was closed or no longer available.');
          }
          setOnlineRoom(null);
          detachRoom(false, true);
        },
        onMoves: (moves) => {
          onlineMovesRef.current = moves;
          const curr = stateRef.current.onlineRoom;
          if (
            curr &&
            curr.roomCode === roomCode &&
            lastProcessedMatchSeqRef.current === curr.matchSeq
          ) {
            const reconstructed = reconstructMovesFromLogs(moves, curr.matchSeq, curr.gameVariant);
            if (reconstructed.length > 0) {
              setHistory((prev) => {
                if (reconstructed.length < prev.length) return prev;
                onlineMovesSanRef.current = reconstructed.map((m) => m.san);
                return reconstructed;
              });
            }
          }
        },
        onPresence: (seenMap) => {
          oppPresenceMapRef.current = seenMap;
          setOppPresenceMap(seenMap);
          const currRoom = stateRef.current.onlineRoom;
          const myUid = stateRef.current.authUser?.uid ?? '';
          if (currRoom && myUid) {
            const oppUid = currRoom.whiteUid === myUid ? currRoom.blackUid : currRoom.whiteUid;
            const oppSeenMs = oppUid ? seenMap[oppUid] : undefined;
            if (typeof oppSeenMs === 'number' && oppSeenMs > lastOppPresenceSeenServerRef.current) {
              lastOppPresenceSeenServerRef.current = oppSeenMs;
              lastOppPresenceLocalAtRef.current = Date.now();
            }
          }
        },
        onError: (err) => {
          const info = classifyOnlineError(err);
          setOnlineError(info.userMessage);
          const canRetryStream =
            (info.kind === 'retryable' || info.kind === 'offline' || info.kind === 'auth') &&
            activeRoomCodeRef.current === roomCode &&
            roomReconnectAttemptsRef.current < 5;
          if (canRetryStream) {
            const attempt = ++roomReconnectAttemptsRef.current;
            const delayMs = Math.min(15_000, 2000 * Math.pow(2, attempt - 1));
            setOnlineReconnecting(true);
            flashNotice('Network signal dropped — reconnecting...');
            if (roomReconnectTimerRef.current) window.clearTimeout(roomReconnectTimerRef.current);
            roomReconnectTimerRef.current = window.setTimeout(() => {
              if (activeRoomCodeRef.current === roomCode) {
                void reconnectFirestoreNetwork(info.kind === 'auth').finally(() => {
                  if (activeRoomCodeRef.current === roomCode) {
                    attachToRoom(roomCode, true);
                  }
                });
              }
            }, delayMs);
          } else {
            setOnlineReconnecting(false);
            flashNotice(info.userMessage);
          }
        },
      });
    },
    [detachRoom, flashNotice],
  );

  // Firebase Auth actions
  const handleSignIn = async () => {
    setAuthBusy(true);
    setOnlineError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('popup-blocked')) {
        setOnlineError('Sign-in popup was blocked by your browser. Please allow popups and try again.');
      } else if (msg.includes('popup-closed-by-user') || msg.includes('cancelled-popup-request')) {
        setOnlineError('Google sign-in was closed before completion.');
      } else if (msg.includes('unauthorized-domain')) {
        setOnlineError('This domain is not authorized for Google Sign-In in Firebase Console.');
      } else if (msg.includes('network-request-failed')) {
        setOnlineError('Network error during Google sign-in. Check your data or Wi-Fi connection.');
      } else {
        setOnlineError(err instanceof Error ? err.message : 'Google sign-in cancelled or failed.');
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    detachRoom(true);
    setOnlineRoom(null);
    await signOut(auth);
  };

  const handleSaveUsername = async (customName?: string) => {
    const targetName = (customName ?? nickname).trim();
    if (!targetName) return;
    setOnlineError(null);
    setOnlineBusy(true);
    setOnlineAction('username');
    try {
      if (authUser) {
        const savedName = await verifyAndSaveUsername(targetName);
        setNickname(savedName);
        setUserProfile((prev) => {
          const updated = { ...prev, username: savedName };
          saveLocalProfile(updated);
          return updated;
        });
        flashNotice(`Username claimed and updated to "${savedName}"!`);
      } else {
        const check = validateUsername(targetName);
        if (!check.ok) {
          throw new Error(check.error);
        }
        setNickname(check.username);
        setUserProfile((prev) => {
          const updated = { ...prev, username: check.username };
          saveLocalProfile(updated);
          return updated;
        });
        flashNotice(`Commander name set to "${check.username}"!`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save username.';
      setOnlineError(msg);
      throw err;
    } finally {
      setOnlineBusy(false);
      setOnlineAction('idle');
    }
  };

  const handleCreateOnlineRoom = async () => {
    setOnlineBusy(true);
    setOnlineAction('create');
    setOnlineError(null);
    try {
      const code = await createPrivatePvpRoom(
        nickname,
        gameVariant,
        timeControl,
        userProfile.rating,
        timeControl > 0 ? incrementSeconds : 0,
      );
      attachToRoom(code);
    } catch (err) {
      setOnlineError(err instanceof Error ? err.message : 'Could not create room.');
    } finally {
      setOnlineBusy(false);
      setOnlineAction('idle');
    }
  };

  const handleJoinOnlineRoom = async (code: string) => {
    if (!auth.currentUser) {
      pendingRoomJoinRef.current = code;
      setShowMultiplayer(true);
      setOnlineError('Sign in with Google first to join this room.');
      return;
    }
    setOnlineBusy(true);
    setOnlineAction('join');
    setOnlineError(null);
    try {
      const room = await joinPrivatePvpRoom(code, nickname, userProfile.rating);
      attachToRoom(room.roomCode);
    } catch (err) {
      setOnlineError(err instanceof Error ? err.message : 'Could not join room.');
    } finally {
      setOnlineBusy(false);
      setOnlineAction('idle');
    }
  };

  const runExpandingMatchScan = useCallback(
    async (maxDiff: number, forceBroadened = false) => {
      if (!stateRef.current.quickMatchSearching || matchPollBusyRef.current) return;
      matchPollBusyRef.current = true;
      try {
        const res = await scanAndClaimQueueMatch({
          gameVariant,
          timeControlSeconds: timeControl,
          incrementSeconds: timeControl > 0 ? incrementSeconds : 0,
          userRating: userProfile.rating,
          maxRatingDiff: maxDiff,
          forceBroadened,
          localEnteredAtMs: queueEnteredLocalAtRef.current,
        });
        setQueueActivity(res.queueActivity);
        if (res.matchedRoomCode && !activeRoomCodeRef.current) {
          queueUnsubRef.current?.();
          queueUnsubRef.current = null;
          void leaveMatchmakingQueue();
          attachToRoom(res.matchedRoomCode);
        }
      } catch (err) {
        const info = classifyOnlineError(err);
        if (info.kind === 'permission' || info.kind === 'auth') {
          setOnlineError(info.userMessage);
          setQuickMatchSearching(false);
          stateRef.current.quickMatchSearching = false;
        } else {
          console.warn('Matchmaking scan retry:', info.kind, info.rawMessage);
        }
      } finally {
        matchPollBusyRef.current = false;
      }
    },
    [attachToRoom, gameVariant, incrementSeconds, timeControl, userProfile.rating],
  );

  const handleQuickMatch = async () => {
    const user = auth.currentUser;
    if (!user) {
      setShowMultiplayer(true);
      setOnlineError('Sign in with Google first to find an online battle.');
      return;
    }
    detachRoom(true);
    setOnlineBusy(true);
    setOnlineAction('queue');
    setOnlineError(null);
    searchSecondsRef.current = 0;
    searchBroadenedRef.current = false;
    setSearchSeconds(0);
    setSearchWindow(100);
    setSearchBroadened(false);
    setQueueActivity(null);
    setMatchedPreview(null);
    queueEnteredLocalAtRef.current = Date.now();
    lastSearchScanRef.current = Date.now();
    lastHeartbeatRef.current = Date.now();
    try {
      await enterMatchmakingQueue(
        nickname,
        userProfile.rating,
        gameVariant,
        timeControl,
        timeControl > 0 ? incrementSeconds : 0,
      );
      setQuickMatchSearching(true);
      stateRef.current.quickMatchSearching = true;
      queueUnsubRef.current = subscribeToMyQueueTicket(
        user.uid,
        (matchedCode) => {
          if (activeRoomCodeRef.current === matchedCode) return;
          queueUnsubRef.current?.();
          queueUnsubRef.current = null;
          attachToRoom(matchedCode);
        },
        (err) => {
          setOnlineError(classifyOnlineError(err).userMessage);
        },
      );
      void runExpandingMatchScan(100, false);
    } catch (err) {
      setOnlineError(err instanceof Error ? err.message : 'Battle matchmaking failed.');
      setQuickMatchSearching(false);
      stateRef.current.quickMatchSearching = false;
    } finally {
      setOnlineBusy(false);
      setOnlineAction('idle');
    }
  };

  const handleBroadenSearch = useCallback(() => {
    searchBroadenedRef.current = true;
    setSearchBroadened(true);
    setSearchWindow(4000);
    lastSearchScanRef.current = Date.now();
    void runExpandingMatchScan(4000, true);
  }, [runExpandingMatchScan]);

  // Active matchmaking expansion + re-scan + ticket heartbeat loop
  useEffect(() => {
    if (!quickMatchSearching) {
      if (searchTimerRef.current) {
        window.clearInterval(searchTimerRef.current);
        searchTimerRef.current = null;
      }
      searchSecondsRef.current = 0;
      searchBroadenedRef.current = false;
      setSearchSeconds(0);
      setSearchWindow(100);
      setSearchBroadened(false);
      return;
    }

    const interval = window.setInterval(() => {
      const next = searchSecondsRef.current + 1;
      searchSecondsRef.current = next;
      const isBroadened = searchBroadenedRef.current;
      const stage = getMatchmakingStage(next, isBroadened);

      setSearchSeconds(next);
      setSearchWindow(stage.maxDiff);

      const now = Date.now();
      if (now - lastSearchScanRef.current >= 3000) {
        lastSearchScanRef.current = now;
        void runExpandingMatchScan(stage.maxDiff, isBroadened || next >= 6);
      }
      if (now - lastHeartbeatRef.current >= 20000) {
        lastHeartbeatRef.current = now;
        if (!activeRoomCodeRef.current) {
          void heartbeatMatchmakingTicket();
        }
      }
    }, 1000);
    searchTimerRef.current = interval;

    return () => {
      window.clearInterval(interval);
      searchTimerRef.current = null;
    };
  }, [quickMatchSearching, runExpandingMatchScan]);

  // AI Web Worker initialization (for Chess variants)
  useEffect(() => {
    const worker = new Worker(new URL('./game/aiWorker.ts', import.meta.url), { type: 'module' });
    aiWorkerRef.current = worker;
    worker.onmessage = (event: MessageEvent<{ id: number; move: { from: string; to: string; promotion?: PieceType } | null }>) => {
      if (event.data.id !== aiRequestIdRef.current) return;
      setAiThinking(false);
      const aiMove = event.data.move;
      if (!aiMove || stateRef.current.mode !== 'ai' || stateRef.current.outcome || stateRef.current.gameVariant === 'dama') {
        return;
      }
      executeLocalChessMove(aiMove.from, aiMove.to, aiMove.promotion);
    };
    return () => {
      worker.terminate();
      aiWorkerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const triggerAiIfNeeded = useCallback(() => {
    const st = stateRef.current;
    if (st.mode !== 'ai' || st.outcome) return;

    if (st.gameVariant === 'dama') {
      const ds = damaRef.current;
      if (ds.turn !== 'b' || getDamaOutcome(ds)) return;
      setAiThinking(true);
      clearTimeout(aiTimerRef.current);
      aiTimerRef.current = window.setTimeout(() => {
        const best = findBestDamaMove(damaRef.current, stateRef.current.aiDifficulty);
        setAiThinking(false);
        if (best && stateRef.current.mode === 'ai' && !stateRef.current.outcome) {
          executeLocalDamaMove(best.from, best.to);
        }
      }, 360);
      return;
    }

    const chess = chessRef.current;
    if (chess.isGameOver() || chess.turn() !== 'b') return;
    if (!aiWorkerRef.current) return;
    setAiThinking(true);
    const reqId = ++aiRequestIdRef.current;
    clearTimeout(aiTimerRef.current);
    aiTimerRef.current = window.setTimeout(() => {
      aiWorkerRef.current?.postMessage({
        id: reqId,
        fen: chess.fen(),
        difficulty: stateRef.current.aiDifficulty,
      });
    }, 180);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const executeLocalDamaMove = useCallback(
    (from: string, to: string) => {
      const prev = damaRef.current;
      damaHistoryStackRef.current.push(prev);
      const result = applyDamaMove(prev, from, to);
      if (!result) {
        damaHistoryStackRef.current.pop();
        return;
      }

      const { nextState, move } = result;
      damaRef.current = nextState;
      setDamaState(nextState);
      setSelectedSquare(move.continuesChain ? to : null);

      const payload: MoveEventPayload = {
        from,
        to,
        piece: move.promotes ? 'k' : 'p',
        color: prev.turn,
        san: `${from}${move.capturedSquare ? '×' : '-'}${to}${move.promotes ? '♛' : ''}`,
        flags: move.capturedSquare ? 'c' : 'n',
        captured: move.capturedSquare ? 'p' : undefined,
        capturedSquare: move.capturedSquare,
        isDamaMove: true,
        isDamaPromotion: move.promotes,
        fenAfter: serializeDamaState(nextState),
        moveNumber: nextState.moveCount,
      };
      setHistory((h) => [...h, payload]);

      const gameOutcome = getDamaOutcome(nextState);
      const shouldFlip: PieceColor | undefined =
        stateRef.current.mode === 'local' && !move.continuesChain && nextState.turn !== prev.turn
          ? nextState.turn
          : undefined;
      const ctrl = controllerRef.current;
      const boardAfter = damaStateToBoardPieces(nextState);

      if (ctrl) {
        ctrl.animateMove(
          payload,
          boardAfter,
          () => {
            if (gameOutcome) {
              setOutcome(gameOutcome);
              ctrl.playGameOverCelebration(gameOutcome.winner);
              soundEngine.playVictory();
            } else if (move.promotes) {
              soundEngine.playCheck();
              flashNotice('DAMA! Promoted to Flying King!');
              triggerAiIfNeeded();
            } else if (move.continuesChain) {
              flashNotice('Chain capture! Jump again!');
              triggerAiIfNeeded();
            } else {
              triggerAiIfNeeded();
            }
          },
          shouldFlip,
        );
      } else if (gameOutcome) {
        setOutcome(gameOutcome);
      } else {
        triggerAiIfNeeded();
      }
    },
    [flashNotice, triggerAiIfNeeded],
  );

  const executeLocalChessMove = useCallback(
    (from: string, to: string, promotion?: PieceType) => {
      const chess = chessRef.current;
      let move;
      try {
        move = chess.move({ from, to, promotion });
      } catch {
        return;
      }
      if (!move) return;

      const mover = move.color as PieceColor;
      const gaveCheck = chess.isCheck();
      checksStackRef.current.push({
        w: stateRef.current.whiteChecks,
        b: stateRef.current.blackChecks,
      });
      const nextWhiteChecks = stateRef.current.whiteChecks + (gaveCheck && mover === 'w' ? 1 : 0);
      const nextBlackChecks = stateRef.current.blackChecks + (gaveCheck && mover === 'b' ? 1 : 0);
      setWhiteChecks(nextWhiteChecks);
      setBlackChecks(nextBlackChecks);

      const fenAfter = chess.fen();
      const payload = moveToPayload(move, fenAfter, chess.history().length);
      setFen(fenAfter);
      setHistory((prev) => [...prev, payload]);
      setSelectedSquare(null);

      const gameOutcome = getVariantOutcome(
        chess,
        stateRef.current.gameVariant,
        nextWhiteChecks,
        nextBlackChecks,
      );
      const nextColor = chess.turn() as PieceColor;
      const shouldFlip: PieceColor | undefined =
        stateRef.current.mode === 'local' ? nextColor : undefined;

      const ctrl = controllerRef.current;
      const boardAfter = getBoardPieces(chess);
      if (ctrl) {
        ctrl.animateMove(
          payload,
          boardAfter,
          () => {
            if (gameOutcome) {
              setOutcome(gameOutcome);
              ctrl.playGameOverCelebration(gameOutcome.winner);
              soundEngine.playVictory();
            } else if (gaveCheck) {
              soundEngine.playCheck();
              triggerAiIfNeeded();
            } else {
              triggerAiIfNeeded();
            }
          },
          shouldFlip,
        );
      } else if (gameOutcome) {
        setOutcome(gameOutcome);
      } else {
        triggerAiIfNeeded();
      }
    },
    [triggerAiIfNeeded],
  );

  const resyncRoomFromServer = useCallback(async (roomCode: string) => {
    const [fresh, moves] = await Promise.all([
      fetchPvpRoomFromServer(roomCode),
      fetchPvpMovesFromServer(roomCode),
    ]);
    if (moves.length > 0) {
      onlineMovesRef.current = moves;
    }
    if (!fresh) return;
    processRoomSnapshotRef.current(fresh, true);
  }, []);

  const commitOnlineMove = useCallback(
    async (from: string, to: string, promotion?: PieceType) => {
      const room = stateRef.current.onlineRoom;
      if (!room || room.status !== 'active') return;
      if (moveInFlightRef.current) return;

      setHintSquares(null);
      moveInFlightRef.current = true;
      setMoveSubmitting(true);
      try {
        const commitRes = await submitPvpMove(
          room.roomCode,
          room.moveCount,
          { from, to, promotion },
          (attempt, max) => {
            flashNotice(`Slow connection — retrying move (${attempt}/${max})...`);
          },
        );
        const expectedCount = commitRes.moveCount;
        window.setTimeout(() => {
          if (activeRoomCodeRef.current === room.roomCode && lastProcessedMoveCountRef.current < expectedCount) {
            void resyncRoomFromServer(room.roomCode);
          }
        }, 650);
      } catch (err) {
        const info = classifyOnlineError(err);
        console.warn('Online move error:', info.kind, info.rawMessage);
        flashNotice(info.userMessage);
        if (
          info.kind === 'stale_turn' ||
          info.kind === 'permission' ||
          info.kind === 'match_ended' ||
          info.kind === 'room_closed'
        ) {
          if (info.kind === 'permission') {
            void reconnectFirestoreNetwork(true);
          }
          void resyncRoomFromServer(room.roomCode);
        }
      } finally {
        moveInFlightRef.current = false;
        setMoveSubmitting(false);
      }
    },
    [flashNotice, resyncRoomFromServer],
  );

  const handleSquareClick = useCallback(
    (square: string) => {
      const st = stateRef.current;
      if (st.screen !== 'playing' || st.animating || st.aiThinking || st.outcome || st.pendingPromo || moveInFlightRef.current) {
        return;
      }

      if (st.gameVariant === 'dama') {
        const ds = damaRef.current;
        if (st.mode === 'ai' && ds.turn !== 'w') return;
        if (st.mode === 'online' && (!st.onlineRoom || st.onlineRoom.status !== 'active' || ds.turn !== st.myOnlineColor)) {
          return;
        }
        const piece = ds.board[square];
        if (st.selectedSquare) {
          if (st.selectedSquare === square && !ds.chainSquare) {
            setSelectedSquare(null);
            return;
          }
          const legal = getLegalDamaMovesForSquare(ds, st.selectedSquare);
          if (legal.some((m) => m.to === square)) {
            if (st.mode === 'online') {
              void commitOnlineMove(st.selectedSquare, square);
              setSelectedSquare(null);
            } else {
              executeLocalDamaMove(st.selectedSquare, square);
            }
            return;
          }
        }
        if (piece && piece.color === ds.turn) {
          const valid = getLegalDamaMovesForSquare(ds, square);
          if (valid.length === 0) {
            flashNotice(ds.chainSquare ? 'Must finish chain capture with the highlighted piece!' : 'Mandatory capture available!');
            return;
          }
          soundEngine.playSelect();
          setSelectedSquare(square);
        } else if (!ds.chainSquare) {
          setSelectedSquare(null);
        }
        return;
      }

      // Standard / Chess960 / KOTH / Three-Check
      if (replayFrames) return;
      const chess = chessRef.current;
      const currentTurn = chess.turn() as PieceColor;
      if (st.mode === 'ai' && currentTurn !== 'w') return;

      // Online premove queueing when it is opponent's turn
      if (st.mode === 'online') {
        if (!st.onlineRoom || st.onlineRoom.status !== 'active') return;
        if (currentTurn !== st.myOnlineColor) {
          const clickedPiece = chess.get(square as never);
          if (st.selectedSquare && st.selectedSquare !== square) {
            setPremove({ from: st.selectedSquare, to: square, promotion: 'q' });
            setSelectedSquare(null);
            soundEngine.playPremove();
            flashNotice(`Premove queued: ${st.selectedSquare} → ${square}`);
            return;
          }
          if (clickedPiece && clickedPiece.color === st.myOnlineColor) {
            setPremove(null);
            setSelectedSquare(square);
            soundEngine.playSelect();
          } else {
            setPremove(null);
            setSelectedSquare(null);
          }
          return;
        }
      }

      setHintSquares(null);
      const pieceOnSq = chess.get(square as never);

      if (st.selectedSquare) {
        if (st.selectedSquare === square) {
          setSelectedSquare(null);
          return;
        }
        const legal = getLegalMovesForSquare(chess, st.selectedSquare);
        const match = legal.find((m) => m.to === square);
        if (match) {
          if (needsPromotion(chess, st.selectedSquare, square)) {
            setPendingPromo({ from: st.selectedSquare, to: square, color: currentTurn });
            return;
          }
          if (st.mode === 'online') {
            void commitOnlineMove(st.selectedSquare, square);
            setSelectedSquare(null);
          } else {
            executeLocalChessMove(st.selectedSquare, square);
          }
          return;
        }
      }

      if (pieceOnSq && pieceOnSq.color === currentTurn) {
        soundEngine.playSelect();
        setSelectedSquare(square);
      } else {
        setSelectedSquare(null);
      }
    },
    [commitOnlineMove, executeLocalChessMove, executeLocalDamaMove, flashNotice, replayFrames],
  );

  // Execute queued premove automatically when opponent finishes their turn in online chess
  useEffect(() => {
    if (!premove || mode !== 'online' || !onlineRoom || onlineRoom.status !== 'active') return;
    if (isDama || onlineRoom.turn !== myOnlineColor || animating || outcome) return;
    const { from, to, promotion } = premove;
    setPremove(null);
    const chess = chessRef.current;
    const legal = getLegalMovesForSquare(chess, from);
    if (legal.some((m) => m.to === to)) {
      void commitOnlineMove(from, to, promotion);
    }
  }, [premove, mode, onlineRoom, isDama, myOnlineColor, animating, outcome, commitOnlineMove]);

  const handleRequestHint = useCallback(() => {
    if (mode === 'online' || outcome || animating || aiThinking || replayFrames) return;
    if (isDama) {
      const mv = findBestDamaMove(damaRef.current, 'hard');
      if (mv) {
        setHintSquares([mv.from, mv.to]);
        soundEngine.playHint();
        flashNotice(`Hint: Move ${mv.from} → ${mv.to}`);
      }
      return;
    }
    const curFen = chessRef.current.fen();
    const mv = findBestMove(curFen, 'medium');
    if (mv) {
      let label = `${mv.from} → ${mv.to}`;
      try {
        const temp = new Chess(curFen);
        const applied = temp.move(mv);
        if (applied?.san) label = `${applied.san} (${mv.from} → ${mv.to})`;
      } catch {
        // Fallback to coordinate notation
      }
      setHintSquares([mv.from, mv.to]);
      soundEngine.playHint();
      flashNotice(`Best move hint: ${label}`);
    }
  }, [mode, outcome, animating, aiThinking, replayFrames, isDama, flashNotice]);

  const handlePuzzleSolved = useCallback((puzzleId: string) => {
    setPuzzleProgress((prev) => {
      const already = prev.solvedIds.includes(puzzleId);
      const nextSolved = already ? prev.solvedIds : [...prev.solvedIds, puzzleId];
      const today = getTodayIsoDate();
      const { dailyStreak } = updateDailyStreak(prev.lastSolvedDate, prev.streak, today);
      const nextStreak = already ? prev.streak : prev.streak + 1;
      const next: PuzzleProgress = {
        solvedIds: nextSolved,
        streak: nextStreak,
        bestStreak: Math.max(prev.bestStreak, nextStreak),
        lastSolvedDate: today,
      };
      savePuzzleProgress(next);
      setUserProfile((p) => {
        const updated = {
          ...p,
          puzzlesSolved: nextSolved.length,
          puzzleStreak: nextStreak,
          dailyStreak: Math.max(p.dailyStreak ?? 0, dailyStreak),
          lastPlayedDate: today,
        };
        saveLocalProfile(updated);
        return updated;
      });
      void savePuzzleStatsToFirestore(nextSolved.length, nextStreak);
      return next;
    });
  }, []);

  const enterReplayFromMoves = useCallback(
    (meta: {
      white: string;
      black: string;
      movesSan: string[];
      initialFen?: string;
      variant: GameVariant;
      outcome?: GameOutcome | null;
    }) => {
      if (meta.variant === 'dama' || meta.movesSan.length === 0) {
        flashNotice('3D Replay is available for completed Chess matches with recorded moves.');
        return;
      }
      const frames = buildReplayFrames(meta.movesSan, meta.initialFen);
      setReplayMeta(meta);
      setReplayFrames(frames);
      setReplayPly(0);
      setReplayPlaying(false);
      setOutcome(null);
      setSelectedSquare(null);
      setHintSquares(null);
      setShowProfile(false);
      setScreen('playing');
      const ctrl = controllerRef.current;
      ctrl?.setTitleMode(false);
      ctrl?.setGameVariant(meta.variant);
      ctrl?.syncBoardInstant(frames[0].pieces);
      ctrl?.focusCameraForColor('w', false);
    },
    [flashNotice],
  );

  const stepReplay = useCallback(
    (targetPly: number) => {
      if (!replayFrames) return;
      const clamped = Math.max(0, Math.min(replayFrames.length - 1, targetPly));
      setReplayPlaying(false);
      setReplayPly(clamped);
      const frame = replayFrames[clamped];
      if (frame) {
        controllerRef.current?.syncBoardInstant(frame.pieces);
        soundEngine.playSelect();
      }
    },
    [replayFrames],
  );

  const exitReplay = useCallback(() => {
    setReplayPlaying(false);
    setReplayFrames(null);
    setReplayMeta(null);
    setReplayPly(0);
    setScreen('title');
    controllerRef.current?.setTitleMode(true);
  }, []);

  // Mount isolated Three.js canvas ONCE
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;
    const ctrl = new ChessSceneController(mount, settings, {
      onSquareClick: (sq) => handleSquareClick(sq),
      onAnimatingChange: (isAnim, isBat) => {
        setAnimating(isAnim);
        setInBattle(isBat);
      },
      onLoadProgress: (info) => setLoadProgress(info),
      onLoadComplete: () => {
        setModelsLoaded(true);
        setLoadError(null);
      },
      onLoadError: (msg) => setLoadError(msg),
    });
    controllerRef.current = ctrl;
    ctrl.updateCustomization(customization);
    ctrl.setGameVariant(gameVariant);
    ctrl.syncBoardInstant(getBoardPieces(chessRef.current));

    return () => {
      ctrl.dispose();
      controllerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startLocalGame = useCallback(
    (nextMode: 'local' | 'ai', difficulty?: AIDifficulty, fromGesture = true, variantOverride?: GameVariant) => {
      if (fromGesture) soundEngine.unlock();
      if (stateRef.current.mode === 'online' || stateRef.current.quickMatchSearching || stateRef.current.onlineRoom) {
        detachRoom(true);
      }
      const v = variantOverride ?? stateRef.current.gameVariant;
      setGameVariant(v);
      clearTimeout(aiTimerRef.current);
      aiRequestIdRef.current++;
      setAiThinking(false);
      setMode(nextMode);
      if (difficulty) setAiDifficulty(difficulty);
      setOnlineRoom(null);
      setShowMultiplayer(false);
      setOutcome(null);
      setPendingPromo(null);
      setSelectedSquare(null);
      setPremove(null);
      setHintSquares(null);
      setReplayFrames(null);
      setReplayMeta(null);
      setReplayPlaying(false);
      setHistory([]);
      checksStackRef.current = [];
      setWhiteChecks(0);
      setBlackChecks(0);
      setScreen('playing');
      document.body.dataset.state = 'playing';

      const ctrl = controllerRef.current;
      ctrl?.setTitleMode(false);
      ctrl?.setGameVariant(v);
      ctrl?.clearTacticalMarks();

      if (v === 'dama') {
        matchInitialFenRef.current = undefined;
        const init = createInitialDamaState();
        damaRef.current = init;
        damaHistoryStackRef.current = [];
        setDamaState(init);
        ctrl?.syncBoardInstant(damaStateToBoardPieces(init));
      } else {
        const startFen = v === 'chess960' ? generateChess960Fen() : getInitialStateStrForVariant(v);
        matchInitialFenRef.current = startFen;
        chessRef.current = new Chess(startFen);
        setFen(chessRef.current.fen());
        ctrl?.syncBoardInstant(getBoardPieces(chessRef.current));
      }
      ctrl?.focusCameraForColor('w', !fromGesture);
    },
    [detachRoom],
  );

  // URL params: ?autostart=1 skips title screen; ?variant=dama selects variant; ?room=XXXXXX opens join
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const vParam = params.get('variant') as GameVariant | null;
    const validVariant = vParam && vParam in VARIANT_META ? vParam : undefined;
    if (validVariant) {
      setGameVariant(validVariant);
      controllerRef.current?.setGameVariant(validVariant);
    }
    if (params.get('autostart') === '1') {
      startLocalGame('local', undefined, false, validVariant);
    }
    const roomParam = params.get('room');
    if (roomParam && /^[A-Za-z0-9]{6}$/.test(roomParam)) {
      const code = roomParam.toUpperCase();
      setShowMultiplayer(true);
      if (auth.currentUser) {
        void handleJoinOnlineRoom(code);
      } else {
        pendingRoomJoinRef.current = code;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if (screen === 'title' && !confirmState && !aboutLegalTab && !showMultiplayer && !showSettings && !showCustomize && !showPuzzles && !showRules && !showProfile) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          startLocalGame('local');
        }
      }
      if (e.key === 'm' || e.key === 'M') {
        setSettings((s) => ({ ...s, muted: !s.muted }));
      }
      if ((e.key === 'r' || e.key === 'R') && screen === 'playing' && !confirmState) {
        controllerRef.current?.resetCamera();
      }
      if (e.key === 'Escape') {
        if (confirmState) setConfirmState(null);
        else if (aboutLegalTab) setAboutLegalTab(null);
        else if (showPuzzles) setShowPuzzles(false);
        else if (showRules) setShowRules(false);
        else if (showProfile) setShowProfile(false);
        else if (showCustomize) setShowCustomize(false);
        else if (showInspector) setShowInspector(false);
        else if (showSettings) setShowSettings(false);
        else if (showMultiplayer) setShowMultiplayer(false);
        else if (showHistory) setShowHistory(false);
        else if (showEmotes) setShowEmotes(false);
        else if (selectedSquare) setSelectedSquare(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screen, confirmState, aboutLegalTab, showPuzzles, showRules, showProfile, showMultiplayer, showSettings, showCustomize, showInspector, showHistory, showEmotes, selectedSquare, startLocalGame]);

  const handleUndo = () => {
    if (mode === 'online' || animating || aiThinking) return;
    if (gameVariant === 'dama') {
      if (damaHistoryStackRef.current.length === 0) return;
      let steps = 0;
      let restored = damaRef.current;
      if (mode === 'ai') {
        // Pop back through any AI chain-capture jumps until it is the player's turn again
        while (damaHistoryStackRef.current.length > 0) {
          const prev = damaHistoryStackRef.current.pop();
          if (!prev) break;
          restored = prev;
          steps++;
          if (restored.turn === 'w' && !restored.chainSquare) break;
        }
      } else {
        const prev = damaHistoryStackRef.current.pop();
        if (prev) {
          restored = prev;
          steps = 1;
        }
      }
      damaRef.current = restored;
      setDamaState(restored);
      setHistory((h) => h.slice(0, Math.max(0, h.length - steps)));
      setOutcome(null);
      setSelectedSquare(restored.chainSquare);
      controllerRef.current?.syncBoardInstant(damaStateToBoardPieces(restored));
      if (mode === 'local' && settings.autoFlipCamera) {
        controllerRef.current?.focusCameraForColor(restored.turn, false);
      }
      return;
    }

    const chess = chessRef.current;
    if (mode === 'ai') {
      if (history.length >= 2) {
        chess.undo();
        chess.undo();
        checksStackRef.current.pop();
        const restoredChecks = checksStackRef.current.pop();
        if (restoredChecks) {
          setWhiteChecks(restoredChecks.w);
          setBlackChecks(restoredChecks.b);
        }
        setHistory((h) => h.slice(0, -2));
      } else if (history.length === 1) {
        chess.undo();
        const restoredChecks = checksStackRef.current.pop();
        if (restoredChecks) {
          setWhiteChecks(restoredChecks.w);
          setBlackChecks(restoredChecks.b);
        }
        setHistory([]);
      }
    } else {
      chess.undo();
      const restoredChecks = checksStackRef.current.pop();
      if (restoredChecks) {
        setWhiteChecks(restoredChecks.w);
        setBlackChecks(restoredChecks.b);
      }
      setHistory((h) => h.slice(0, -1));
    }
    setFen(chess.fen());
    setOutcome(null);
    setSelectedSquare(null);
    controllerRef.current?.syncBoardInstant(getBoardPieces(chess));
    if (mode === 'local' && settings.autoFlipCamera) {
      controllerRef.current?.focusCameraForColor(chess.turn() as PieceColor, false);
    }
  };

  const handleRestart = () => {
    if (mode === 'online') return;
    setLastRatingDelta(null);
    startLocalGame(mode === 'ai' ? 'ai' : 'local', aiDifficulty, true, gameVariant);
  };

  const requestRestart = () => {
    if (mode === 'online') return;
    if (history.length > 0 && !outcome) {
      setConfirmState({
        title: 'Restart Match?',
        message: 'Your current game progress and move history will be cleared and a fresh match will start.',
        confirmLabel: 'Restart Match',
        cancelLabel: 'Keep Playing',
        tone: 'gold',
        onConfirm: () => {
          setConfirmState(null);
          handleRestart();
        },
      });
      return;
    }
    handleRestart();
  };

  const handleReturnToTitle = () => {
    if (mode === 'online') detachRoom(true);
    clearTimeout(aiTimerRef.current);
    clearTimeout(matchRevealTimerRef.current ?? undefined);
    setMatchedPreview(null);
    aiRequestIdRef.current++;
    setAiThinking(false);
    setOnlineRoom(null);
    setOutcome(null);
    setLastRatingDelta(null);
    setSelectedSquare(null);
    setPremove(null);
    setHintSquares(null);
    setReplayFrames(null);
    setReplayMeta(null);
    setReplayPlaying(false);
    setShowHistory(false);
    setShowEmotes(false);
    setScreen('title');
    controllerRef.current?.clearTacticalMarks();
    controllerRef.current?.setTitleMode(true);
  };

  const requestExitToTitle = () => {
    if (replayFrames) {
      exitReplay();
      return;
    }
    if (mode === 'online' && onlineRoom?.status === 'active' && !outcome) {
      const roomSnapshot = onlineRoom;
      setConfirmState({
        title: 'Leave Online Match?',
        message: 'This ranked online battle is still in progress. Leaving now will forfeit the match to your opponent.',
        detail: 'Your Elo Battle Points will update as a resignation.',
        confirmLabel: 'Forfeit & Exit',
        cancelLabel: 'Stay in Match',
        tone: 'danger',
        onConfirm: () => {
          setConfirmState(null);
          void resignPvpMatch(roomSnapshot.roomCode).catch(() => {}).finally(() => {
            handleReturnToTitle();
          });
        },
      });
      return;
    }
    if (history.length > 0 && !outcome) {
      setConfirmState({
        title: 'Exit to Title Screen?',
        message: 'Your current match is still in progress. Exiting now will discard this game.',
        confirmLabel: 'Exit Match',
        cancelLabel: 'Keep Playing',
        tone: 'danger',
        onConfirm: () => {
          setConfirmState(null);
          handleReturnToTitle();
        },
      });
      return;
    }
    handleReturnToTitle();
  };

  const handlePromotionSelect = (piece: PieceType) => {
    if (!pendingPromo) return;
    const { from, to } = pendingPromo;
    setPendingPromo(null);
    if (mode === 'online') {
      void commitOnlineMove(from, to, piece);
    } else {
      executeLocalChessMove(from, to, piece);
    }
  };

  // Player & opponent display metadata for HUD perimeter strips
  const topColor: PieceColor = replayMeta ? 'b' : mode === 'online' ? (playerColor === 'w' ? 'b' : 'w') : 'b';
  const bottomColor: PieceColor = replayMeta ? 'w' : mode === 'online' ? playerColor : 'w';
  const onlineNameFor = (c: PieceColor) => {
    if (!onlineRoom) return 'Waiting...';
    if (onlineRoom.whiteUid === onlineRoom.hostUid) {
      return c === 'w' ? onlineRoom.hostName : onlineRoom.guestName || 'Waiting...';
    }
    return c === 'b' ? onlineRoom.hostName : onlineRoom.guestName || 'Waiting...';
  };
  const diffShort = aiDifficulty === 'medium' ? 'MED' : aiDifficulty === 'hard' ? 'HARD' : 'EASY';
  const topName = replayMeta
    ? replayMeta.black
    : mode === 'online'
      ? onlineNameFor(topColor)
      : mode === 'ai'
        ? isDama
          ? `AI · ${diffShort}`
          : `Skeletons · ${diffShort}`
        : isDama
          ? 'Player 2'
          : 'Skeletons';
  const bottomName = replayMeta
    ? replayMeta.white
    : mode === 'online'
      ? onlineNameFor(bottomColor)
      : mode === 'ai'
        ? isDama
          ? 'You'
          : 'Adventurers (You)'
        : isDama
          ? 'Player 1'
          : 'Adventurers';
  const topCaptured = topColor === 'w' ? captured.byWhite : captured.byBlack;
  const bottomCaptured = bottomColor === 'w' ? captured.byWhite : captured.byBlack;
  const topClock = onlineRoom ? (topColor === 'w' ? liveClocks.w : liveClocks.b) : 0;
  const bottomClock = onlineRoom ? (bottomColor === 'w' ? liveClocks.w : liveClocks.b) : 0;
  const topChecks = topColor === 'w' ? whiteChecks : blackChecks;
  const bottomChecks = bottomColor === 'w' ? whiteChecks : blackChecks;

  const rematchVotedColors: PieceColor[] = useMemo(() => {
    if (!onlineRoom) return [];
    const list: PieceColor[] = [];
    if (onlineRoom.rematchVotes?.includes(onlineRoom.whiteUid)) list.push('w');
    if (onlineRoom.rematchVotes?.includes(onlineRoom.blackUid)) list.push('b');
    return list;
  }, [onlineRoom]);

  const onlineRatingFor = (c: PieceColor) => {
    if (!onlineRoom) return null;
    return c === 'w'
      ? (typeof onlineRoom.whiteRating === 'number' ? onlineRoom.whiteRating : onlineRoom.hostRating ?? 1200)
      : (typeof onlineRoom.blackRating === 'number' ? onlineRoom.blackRating : onlineRoom.guestRating ?? 1200);
  };
  const topRating = mode === 'online' ? onlineRatingFor(topColor) : null;
  const bottomRating = mode === 'online' ? onlineRatingFor(bottomColor) : null;
  const topAccentCss = `#${ringPalette[topColor].ringHex.toString(16).padStart(6, '0')}`;
  const bottomAccentCss = `#${ringPalette[bottomColor].ringHex.toString(16).padStart(6, '0')}`;

  return (
    <div className="relative w-full h-[100dvh] overflow-hidden select-none">
      {/* Isolated full-viewport Three.js WebGL canvas mount */}
      <div
        ref={canvasMountRef}
        data-testid="chess-canvas-container"
        className="absolute inset-0 w-full h-full"
      />
      <OfflineIndicator />
      <UpdatePrompt />

      {/* Loading screen with real GLB progress + retryable error state */}
      {(!modelsLoaded || loadError) && (
        <LoadingOverlay
          progress={loadProgress}
          error={loadError}
          onRetry={() => {
            setLoadError(null);
            void controllerRef.current?.loadModels();
          }}
        />
      )}

      {/* TITLE SCREEN OVERLAY */}
      {screen === 'title' && modelsLoaded && !loadError && (
        <div className="fixed inset-0 z-20 safe-hud flex flex-col items-center justify-between pointer-events-none">
          <div className="flex flex-col items-center pt-1 sm:pt-3 gap-2">
            <TitleEmblem />
            <button
              type="button"
              onClick={() => setShowProfile(true)}
              className="panel-stone rounded-lg py-1.5 px-3.5 flex items-center gap-2.5 border border-amber-500/35 hover:border-amber-300/80 bg-stone-950/88 hover:bg-stone-900/95 transition-all pointer-events-auto cursor-pointer shadow-lg group"
              aria-label="Commander Profile & Elo Battle Points"
              title="View Commander Profile, Elo Points, Rank & Match History"
            >
              <span className="text-base leading-none group-hover:scale-110 transition-transform" aria-hidden="true">
                {getRankTier(userProfile.rating).badge}
              </span>
              <span className="font-display text-xs sm:text-[13px] font-bold text-amber-100 truncate max-w-[130px] tracking-wide">
                {userProfile.username}
              </span>
              <span className="text-stone-600" aria-hidden="true">·</span>
              <span className="text-[11px] font-bold text-amber-400 font-mono tabular-nums whitespace-nowrap">
                {userProfile.rating.toLocaleString()} PTS
              </span>
              <span className={`text-[10px] font-semibold hidden sm:inline whitespace-nowrap ${getRankTier(userProfile.rating).color}`}>
                · {getRankTier(userProfile.rating).name}
              </span>
            </button>
          </div>

          <div className="flex flex-col items-center gap-1.5 sm:gap-2 short-compact-gap w-full max-w-md pointer-events-auto">
            {!showMultiplayer && (quickMatchSearching || onlineRoom?.status === 'waiting') && (
              <div className="panel-stone w-full rounded-lg py-1.5 px-3 flex items-center justify-between gap-2 border border-amber-400/60 bg-amber-950/80 text-xs text-amber-100">
                <button
                  type="button"
                  onClick={() => setShowMultiplayer(true)}
                  className="inline-flex items-center gap-2 font-semibold text-left min-w-0 flex-1 cursor-pointer hover:text-white"
                >
                  <Loader2 className="w-3.5 h-3.5 text-amber-400 animate-spin shrink-0" />
                  <span className="truncate tabular-nums">
                    {quickMatchSearching
                      ? `Finding Battle · ${String(Math.floor(searchSeconds / 60)).padStart(2, '0')}:${String(searchSeconds % 60).padStart(2, '0')} · ${searchWindow >= 1500 ? 'Open' : `±${searchWindow} PTS`}`
                      : `Private Room ${onlineRoom?.roomCode} Waiting`}
                  </span>
                </button>
                <div className="flex items-center gap-2 shrink-0">
                  {quickMatchSearching && (
                    <button
                      type="button"
                      onClick={() => {
                        clearTimeout(matchRevealTimerRef.current ?? undefined);
                        setQuickMatchSearching(false);
                        setSearchBroadened(false);
                        setQueueActivity(null);
                        setMatchedPreview(null);
                        detachRoom(true);
                        setOnlineRoom(null);
                      }}
                      className="text-[11px] font-semibold text-stone-300 hover:text-rose-300 cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowMultiplayer(true)}
                    className="text-[11px] font-bold uppercase tracking-wider text-amber-300 hover:text-amber-100 cursor-pointer"
                  >
                    Open
                  </button>
                </div>
              </div>
            )}
            {/* Game Mode / Variant Selector */}
            <div className="panel-stone-subtle rounded-lg p-1 w-full grid grid-cols-5 gap-1">
              {VARIANT_LIST.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    setGameVariant(v.id);
                    controllerRef.current?.setGameVariant(v.id);
                    if (v.id === 'dama') {
                      controllerRef.current?.syncBoardInstant(damaStateToBoardPieces(createInitialDamaState()));
                    } else {
                      const previewFen = v.id === 'chess960' ? generateChess960Fen() : getInitialStateStrForVariant(v.id);
                      chessRef.current = new Chess(previewFen);
                      setFen(previewFen);
                      controllerRef.current?.syncBoardInstant(getBoardPieces(chessRef.current));
                    }
                  }}
                  className={`rounded-md py-1.5 short-compact-btn px-0.5 text-[9.5px] sm:text-[11px] font-bold tracking-tight sm:tracking-wide cursor-pointer truncate transition-colors ${
                    gameVariant === v.id
                      ? 'bg-amber-600 text-stone-950'
                      : 'text-stone-300 hover:text-amber-100 hover:bg-stone-800/70'
                  }`}
                >
                  {v.shortName}
                </button>
              ))}
            </div>

            <div className="flex flex-row gap-1.5 sm:gap-2 w-full">
              <button
                type="button"
                data-start="true"
                onClick={(e) => {
                  e.currentTarget.blur();
                  startLocalGame('local');
                }}
                className="btn-primary-gold flex-1 min-w-0 rounded-lg py-2.5 short-compact-btn px-2 sm:px-3 font-display text-[11px] sm:text-sm font-bold tracking-wider uppercase inline-flex items-center justify-center gap-1 sm:gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Users className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                2P Local
              </button>
              <button
                type="button"
                onClick={() => setShowMultiplayer(true)}
                className="btn-secondary-iron flex-1 min-w-0 rounded-lg py-2.5 short-compact-btn px-2 sm:px-3 font-display text-[11px] sm:text-sm font-bold tracking-wider uppercase inline-flex items-center justify-center gap-1 sm:gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Swords className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-400 shrink-0" />
                Online PvP
              </button>
              <button
                type="button"
                onClick={() => setShowCustomize(true)}
                aria-label="Customize board, sky and armies"
                className="btn-secondary-iron rounded-lg py-2.5 short-compact-btn px-2.5 sm:px-3 inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
              >
                <Palette className="w-4 h-4 text-amber-300" />
                <span className="hidden sm:inline font-display text-xs font-bold uppercase tracking-wider">Style</span>
              </button>
            </div>

            <div className="panel-stone-subtle rounded-lg p-1.5 w-full flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-amber-200 font-semibold pl-1 shrink-0">
                <Cpu className="w-3.5 h-3.5" />
                vs AI
              </span>
              <div className="grid grid-cols-3 gap-1.5 flex-1">
                {(['easy', 'medium', 'hard'] as AIDifficulty[]).map((diff) => (
                  <button
                    key={diff}
                    type="button"
                    onClick={() => startLocalGame('ai', diff)}
                    className="btn-secondary-iron rounded-md py-1.5 text-xs font-semibold capitalize cursor-pointer"
                  >
                    {diff}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 w-full">
              <button
                type="button"
                onClick={() => setShowPuzzles(true)}
                className="btn-secondary-iron flex-1 rounded-lg py-2 px-2.5 text-[11px] sm:text-xs font-semibold text-amber-200 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>Tactical Puzzles</span>
                {puzzleProgress.solvedIds.length > 0 && (
                  <span className="text-[10px] font-mono text-amber-300/90 tabular-nums">
                    {puzzleProgress.solvedIds.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setShowRules(true)}
                className="btn-secondary-iron flex-1 rounded-lg py-2 px-2.5 text-[11px] sm:text-xs font-semibold text-stone-200 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5 text-amber-300/90 shrink-0" />
                <span>How to Play</span>
              </button>
            </div>

            <PWAInstallButton variant="title" />

            <p className="short-hide text-[11px] tracking-wide text-stone-200/85 drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)] pt-0.5 text-center">
              {VARIANT_META[gameVariant].description}
            </p>

            <button
              type="button"
              onClick={() => setAboutLegalTab('about')}
              className="text-[10.5px] tracking-wide text-stone-300/85 hover:text-amber-200 transition-colors cursor-pointer drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)] inline-flex items-center gap-1.5"
            >
              <span className="font-mono text-amber-300/90">v{APP_VERSION}</span>
              <span aria-hidden="true">·</span>
              <span>
                Created by <strong className="text-amber-200 font-semibold">{APP_CREATOR}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span className="underline decoration-amber-400/40 underline-offset-2">Updates &amp; Terms</span>
            </button>
          </div>
        </div>
      )}

      {/* ACTIVE GAMEPLAY PERIMETER HUD */}
      {screen === 'playing' && (
        <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between safe-hud">
          {/* Top Perimeter Zone: Opponent plaque + utility buttons + compact status strip */}
          <div className="flex flex-col gap-1.5 w-full">
            <div className="flex items-start justify-between gap-2">
              <div className="panel-stone rounded-lg px-2 sm:px-3 py-1.5 sm:py-2 flex items-center gap-2 sm:gap-3 pointer-events-auto min-w-0 max-w-[calc(100vw-220px)] sm:max-w-[66vw]">
                <div className="w-2 h-6 sm:w-2.5 sm:h-7 rounded-sm shrink-0" style={{ background: topAccentCss }} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 sm:gap-2">
                    <span className="font-display text-xs sm:text-sm font-bold text-stone-100 truncate">
                      {topName}
                    </span>
                    {topRating !== null && (
                      <span className="hidden sm:inline font-mono text-[10px] font-bold text-amber-300 tabular-nums shrink-0">
                        {topRating.toLocaleString()}
                      </span>
                    )}
                    <span className="hidden sm:inline text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-stone-800/90 text-amber-200/85 border border-amber-500/25 font-semibold shrink-0">
                      {VARIANT_META[gameVariant].shortName}
                    </span>
                    {turn === topColor && !outcome && (
                      <span className="turn-pulse text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-500/25 text-amber-200 border border-amber-400/50 font-semibold shrink-0">
                        Turn
                      </span>
                    )}
                    {gameVariant === 'three_check' && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-950/80 border border-red-400/40 text-red-200 font-semibold tabular-nums">
                        {topChecks}/3
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-0.5 min-h-[15px] flex-wrap">
                    {isDama ? (
                      <span className="text-[10px] text-amber-200/90 tabular-nums">
                        Captured: {topColor === 'w' ? damaState.capturedByWhite : damaState.capturedByBlack}
                      </span>
                    ) : (
                      <>
                        {topCaptured.slice(0, 10).map((p, i) => (
                          <PieceGlyph
                            key={`${p}_${i}`}
                            type={p}
                            color={topColor === 'w' ? 'b' : 'w'}
                            className="text-xs leading-none"
                          />
                        ))}
                        {topColor === 'b' && materialAdv < 0 && (
                          <span className="text-[10px] text-amber-300 font-semibold ml-1 tabular-nums">
                            +{Math.abs(materialAdv)}
                          </span>
                        )}
                        {topColor === 'w' && materialAdv > 0 && (
                          <span className="text-[10px] text-amber-300 font-semibold ml-1 tabular-nums">
                            +{materialAdv}
                          </span>
                        )}
                      </>
                    )}
                  </div>
                </div>
                {mode === 'online' && onlineRoom && (
                  <div
                    className={`font-mono text-xs sm:text-base font-bold tabular-nums pl-1.5 sm:pl-2 border-l border-amber-500/20 shrink-0 ${
                      onlineRoom.timeControlSeconds > 0 && topClock <= 10 && turn === topColor && !outcome
                        ? 'text-red-400 animate-pulse'
                        : 'text-amber-100'
                    }`}
                  >
                    {formatClock(topClock, onlineRoom.timeControlSeconds === 0)}
                  </div>
                )}
              </div>

              {/* Right Utility Buttons */}
              <div className="flex items-center gap-1 sm:gap-1.5 pointer-events-auto shrink-0">
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    controllerRef.current?.resetCamera();
                  }}
                  aria-label="Reset camera view"
                  title="Reset Camera (R)"
                  className="panel-stone-subtle w-8 h-8 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center text-stone-200 hover:text-amber-200 cursor-pointer"
                >
                  <LocateFixed className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    setShowCustomize(true);
                  }}
                  aria-label="Customize arena"
                  className="panel-stone-subtle w-8 h-8 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center text-amber-200 hover:text-amber-100 cursor-pointer"
                >
                  <Palette className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    setSettings((s) => ({ ...s, muted: !s.muted }));
                  }}
                  aria-label={settings.muted ? 'Unmute audio' : 'Mute audio'}
                  className="panel-stone-subtle w-8 h-8 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center text-stone-200 hover:text-amber-200 cursor-pointer"
                >
                  {settings.muted ? <VolumeX className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    setShowProfile(true);
                  }}
                  aria-label="Commander profile & battle points"
                  title={`Commander Profile (${userProfile.rating} PTS)`}
                  className="panel-stone-subtle w-8 h-8 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center text-amber-300 hover:text-amber-100 cursor-pointer"
                >
                  <Trophy className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    setShowSettings(true);
                  }}
                  aria-label="Open settings"
                  className="panel-stone-subtle w-8 h-8 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center text-stone-200 hover:text-amber-200 cursor-pointer"
                >
                  <Settings className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    requestExitToTitle();
                  }}
                  aria-label="Return to title screen"
                  title="Exit to Title"
                  className="panel-stone-subtle w-8 h-8 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center text-stone-200 hover:text-amber-200 cursor-pointer"
                >
                  <Home className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                </button>
              </div>
            </div>

            {/* Compact top-edge status badges & notices (keeps middle of board completely clear!) */}
            {(inCheck || damaMustCapture || aiThinking || moveSubmitting || onlineReconnecting || notice || emoteToast || premove || (mode === 'online' && onlineRoom?.status === 'active' && oppOfflineSeconds >= 30)) && (
              <div className="flex flex-wrap items-center justify-center gap-1.5 pointer-events-none">
                {inCheck && !outcome && (
                  <div className="px-2.5 py-0.5 rounded-md bg-red-950/90 border border-red-400/60 font-display text-[11px] font-bold tracking-[0.16em] uppercase text-red-100">
                    Check
                  </div>
                )}
                {damaMustCapture && (
                  <div className="px-2.5 py-0.5 rounded-md bg-amber-950/90 border border-amber-400/60 font-display text-[10px] font-bold tracking-wider uppercase text-amber-100">
                    {damaState.chainSquare ? 'Chain Jump!' : 'Mandatory Capture!'}
                  </div>
                )}
                {aiThinking && (
                  <div className="panel-stone-subtle px-2.5 py-0.5 rounded-md text-[11px] text-amber-200 font-medium">
                    AI thinking...
                  </div>
                )}
                {moveSubmitting && (
                  <div className="panel-stone-subtle px-2.5 py-0.5 rounded-md text-[11px] text-sky-200 border border-sky-400/40 font-medium">
                    Syncing move...
                  </div>
                )}
                {onlineReconnecting && (
                  <div className="px-2.5 py-0.5 rounded-md bg-amber-950/92 border border-amber-400/60 text-[11px] text-amber-100 font-semibold animate-pulse">
                    Reconnecting to match...
                  </div>
                )}
                {premove && mode === 'online' && !outcome && (
                  <button
                    type="button"
                    onClick={() => setPremove(null)}
                    className="pointer-events-auto px-2.5 py-0.5 rounded-md bg-indigo-950/90 border border-indigo-400/60 text-[11px] font-semibold text-indigo-100 hover:bg-indigo-900 cursor-pointer"
                  >
                    Premove: {premove.from} → {premove.to} · Click to cancel
                  </button>
                )}
                {mode === 'online' && onlineRoom?.status === 'active' && oppOfflineSeconds >= 30 && (
                  <div className="pointer-events-auto flex items-center gap-2 px-3 py-1 rounded-md bg-red-950/92 border border-red-400/60 text-[11px] text-red-100 font-semibold">
                    <span>
                      {oppOfflineSeconds >= 47
                        ? 'Opponent disconnected (45s+ elapsed)'
                        : `Opponent offline · Forfeit in ${Math.max(1, 47 - oppOfflineSeconds)}s`}
                    </span>
                    {oppOfflineSeconds >= 47 && (
                      <button
                        type="button"
                        onClick={() =>
                          void claimPvpDisconnect(onlineRoom.roomCode)
                            .then((res) => {
                              if (!res.claimed && res.reason === 'opponent_online') {
                                lastOppPresenceLocalAtRef.current = Date.now();
                                setOppOfflineSeconds(0);
                                flashNotice('Opponent is still connected — continuing match.');
                              }
                            })
                            .catch((err) => flashNotice(classifyOnlineError(err).userMessage))
                        }
                        className="btn-primary-gold rounded px-2 py-0.5 text-[10px] font-bold cursor-pointer"
                      >
                        Claim Forfeit Win
                      </button>
                    )}
                  </div>
                )}
                {notice && (
                  <div className="panel-stone px-2.5 py-0.5 rounded-md text-[11px] text-amber-100 font-medium">
                    {notice}
                  </div>
                )}
                {emoteToast && (
                  <div className="panel-stone px-2.5 py-0.5 rounded-md text-xs font-semibold text-amber-100 flex items-center gap-1.5">
                    <span className="text-amber-300">{emoteToast.glyph}</span>
                    <span className="text-[11px] text-stone-400">{emoteToast.from}:</span>
                    <span>{emoteToast.text}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Bottom Perimeter Dock (draw offer & Skip Battle sit right here, never blocking center view!) */}
          <div className="flex flex-col items-center gap-1.5 w-full">
            {onlineRoom?.drawOfferFrom && onlineRoom.drawOfferFrom !== myOnlineColor && !outcome && (
              <div className="panel-stone rounded-lg px-3.5 py-1.5 flex items-center gap-2.5 pointer-events-auto">
                <span className="text-xs text-amber-100 font-semibold">Opponent offers a draw</span>
                <button
                  type="button"
                  onClick={() =>
                    void respondPvpDraw(onlineRoom.roomCode, true).catch((err) =>
                      flashNotice(classifyOnlineError(err).userMessage),
                    )
                  }
                  className="btn-primary-gold rounded px-2.5 py-1 text-xs font-bold cursor-pointer"
                >
                  Accept
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void respondPvpDraw(onlineRoom.roomCode, false).catch((err) =>
                      flashNotice(classifyOnlineError(err).userMessage),
                    )
                  }
                  className="btn-secondary-iron rounded px-2.5 py-1 text-xs font-semibold cursor-pointer"
                >
                  Decline
                </button>
              </div>
            )}
            {inBattle && (
              <button
                type="button"
                onClick={() => controllerRef.current?.skipCurrentAnimation()}
                className="btn-primary-gold rounded-lg px-4 py-1.5 text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5 pointer-events-auto cursor-pointer"
              >
                <FastForward className="w-3.5 h-3.5" />
                Skip Battle
              </button>
            )}
            {showHistory && (
              <div className="panel-stone short-history rounded-xl p-3 w-full max-w-md max-h-44 overflow-y-auto history-scroll pointer-events-auto">
                <div className="flex items-center justify-between mb-2">
                  <span className="font-display text-xs font-bold uppercase tracking-wider text-amber-200">
                    Move History
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowHistory(false)}
                    className="text-xs text-stone-400 hover:text-stone-100 cursor-pointer"
                  >
                    Close
                  </button>
                </div>
                {history.length === 0 ? (
                  <p className="text-xs text-stone-400">No moves played yet.</p>
                ) : (
                  <div className="grid grid-cols-[2.2rem_1fr_1fr] gap-y-1 text-xs tabular-nums">
                    {Array.from({ length: Math.ceil(history.length / 2) }).map((_, rowIdx) => {
                      const wMove = history[rowIdx * 2];
                      const bMove = history[rowIdx * 2 + 1];
                      return (
                        <div key={rowIdx} className="contents">
                          <span className="text-stone-500">{rowIdx + 1}.</span>
                          <span className="text-blue-200 font-medium">{wMove?.san ?? ''}</span>
                          <span className="text-red-200 font-medium">{bMove?.san ?? ''}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {showEmotes && mode === 'online' && onlineRoom && (
              <div className="panel-stone rounded-xl p-2 flex items-center gap-1.5 flex-wrap justify-center pointer-events-auto">
                {PRESET_EMOTES.map((em) => (
                  <button
                    key={em.id}
                    type="button"
                    onClick={() => {
                      void sendPvpEmote(onlineRoom, em.id);
                      setShowEmotes(false);
                    }}
                    className="btn-secondary-iron rounded-lg px-2.5 py-1.5 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span className="text-amber-300">{em.glyph}</span>
                    <span>{em.label}</span>
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => setDockOpen((v) => !v)}
              aria-label={dockOpen ? 'Hide controls' : 'Show controls'}
              className="panel-stone-subtle rounded-full px-3 py-0.5 text-[10px] uppercase tracking-wider text-amber-200/90 inline-flex items-center gap-1 pointer-events-auto cursor-pointer"
            >
              {dockOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
              {dockOpen ? 'Hide' : 'Controls'}
            </button>

            {dockOpen && replayFrames && replayMeta ? (
              <div className="panel-stone rounded-xl px-3 py-2 w-full max-w-[780px] flex flex-wrap items-center justify-between gap-2 pointer-events-auto">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[10px] uppercase tracking-wider font-bold text-amber-300 bg-amber-500/15 border border-amber-400/35 px-1.5 py-0.5 rounded shrink-0">
                    3D Replay
                  </span>
                  <span className="text-xs text-stone-200 font-mono tabular-nums shrink-0">
                    {replayPly} / {replayFrames.length - 1}
                  </span>
                  {replayFrames[replayPly]?.san && (
                    <span className="text-xs font-bold text-amber-200 truncate">
                      {replayFrames[replayPly].san}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => stepReplay(0)}
                    disabled={replayPly === 0}
                    aria-label="First move"
                    className="btn-secondary-iron rounded-lg p-1.5 cursor-pointer disabled:opacity-40"
                  >
                    <SkipBack className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => stepReplay(replayPly - 1)}
                    disabled={replayPly === 0}
                    aria-label="Previous move"
                    className="btn-secondary-iron rounded-lg p-1.5 cursor-pointer disabled:opacity-40"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setReplayPlaying((p) => !p)}
                    aria-label={replayPlaying ? 'Pause replay' : 'Play replay'}
                    className="btn-primary-gold rounded-lg px-2.5 py-1.5 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    {replayPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => stepReplay(replayPly + 1)}
                    disabled={replayPly >= replayFrames.length - 1}
                    aria-label="Next move"
                    className="btn-secondary-iron rounded-lg p-1.5 cursor-pointer disabled:opacity-40"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => stepReplay(replayFrames.length - 1)}
                    disabled={replayPly >= replayFrames.length - 1}
                    aria-label="Last move"
                    className="btn-secondary-iron rounded-lg p-1.5 cursor-pointer disabled:opacity-40"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      const pgn = buildPgn(replayMeta.movesSan, {
                        white: replayMeta.white,
                        black: replayMeta.black,
                        variant: replayMeta.variant,
                        outcome: replayMeta.outcome,
                        initialFen: replayMeta.initialFen,
                      });
                      const ok = await copyTextSafely(pgn);
                      flashNotice(ok ? 'PGN copied to clipboard!' : 'Could not copy PGN.');
                    }}
                    className="btn-secondary-iron rounded-lg px-2.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">PGN</span>
                  </button>
                  <button
                    type="button"
                    onClick={exitReplay}
                    className="btn-secondary-iron rounded-lg px-2.5 py-1.5 text-xs font-semibold cursor-pointer"
                  >
                    Exit
                  </button>
                </div>
              </div>
            ) : dockOpen && (
              <div className="panel-stone rounded-xl px-2.5 sm:px-3 py-1.5 sm:py-2 w-full max-w-[820px] flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 pointer-events-auto">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-2.5 h-7 rounded-sm shrink-0" style={{ background: bottomAccentCss }} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-display text-xs sm:text-sm font-bold text-stone-100 truncate">
                        {bottomName}
                      </span>
                      {bottomRating !== null && (
                        <span className="hidden sm:inline font-mono text-[10px] font-bold text-amber-300 tabular-nums shrink-0">
                          {bottomRating.toLocaleString()}
                        </span>
                      )}
                      {turn === bottomColor && !outcome && (
                        <span className="turn-pulse text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-500/25 text-amber-200 border border-amber-400/50 font-semibold shrink-0">
                          Your Turn
                        </span>
                      )}
                      {gameVariant === 'three_check' && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-950/80 border border-blue-400/40 text-blue-200 font-semibold tabular-nums">
                          {bottomChecks}/3
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-0.5 min-h-[15px] flex-wrap">
                      {isDama ? (
                        <span className="text-[10px] text-amber-200/90 tabular-nums">
                          Captured: {bottomColor === 'w' ? damaState.capturedByWhite : damaState.capturedByBlack}
                        </span>
                      ) : (
                        <>
                          {bottomCaptured.slice(0, 10).map((p, i) => (
                            <PieceGlyph
                              key={`${p}_${i}`}
                              type={p}
                              color={bottomColor === 'w' ? 'b' : 'w'}
                              className="text-xs leading-none"
                            />
                          ))}
                          {bottomColor === 'w' && materialAdv > 0 && (
                            <span className="text-[10px] text-amber-300 font-semibold ml-1 tabular-nums">
                              +{materialAdv}
                            </span>
                          )}
                          {bottomColor === 'b' && materialAdv < 0 && (
                            <span className="text-[10px] text-amber-300 font-semibold ml-1 tabular-nums">
                              +{Math.abs(materialAdv)}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                  {mode === 'online' && onlineRoom && (
                    <div
                      className={`font-mono text-sm sm:text-base font-bold tabular-nums pl-2 border-l border-amber-500/20 ${
                        onlineRoom.timeControlSeconds > 0 && bottomClock <= 10 && turn === bottomColor && !outcome
                          ? 'text-red-400 animate-pulse'
                          : 'text-amber-100'
                      }`}
                    >
                      {formatClock(bottomClock, onlineRoom.timeControlSeconds === 0)}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5 flex-wrap justify-end">
                  <button
                    type="button"
                    onClick={() => setShowHistory((v) => !v)}
                    className="btn-secondary-iron rounded-lg px-2.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <History className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">History</span>
                    <span className="tabular-nums text-amber-200">{history.length}</span>
                  </button>

                  {mode !== 'online' ? (
                    <>
                      <button
                        type="button"
                        onClick={handleRequestHint}
                        disabled={Boolean(outcome) || animating || aiThinking}
                        title="Highlight best move hint"
                        className="btn-secondary-iron rounded-lg px-2.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 text-sky-300 cursor-pointer disabled:opacity-40"
                      >
                        <Lightbulb className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Hint</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleUndo}
                        disabled={history.length === 0 || animating || aiThinking}
                        className="btn-secondary-iron rounded-lg px-2.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                      >
                        <Undo2 className="w-3.5 h-3.5" />
                        Undo
                      </button>
                      <button
                        type="button"
                        onClick={requestRestart}
                        disabled={animating}
                        className="btn-secondary-iron rounded-lg px-2.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Restart
                      </button>
                    </>
                  ) : onlineRoom ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowEmotes((v) => !v)}
                        className="btn-secondary-iron rounded-lg px-2.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Smile className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Emote</span>
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(outcome) || onlineRoom.drawOfferFrom !== ''}
                        onClick={() =>
                          void offerPvpDraw(onlineRoom.roomCode)
                            .then(() => flashNotice('Draw offer sent.'))
                            .catch((err) => flashNotice(classifyOnlineError(err).userMessage))
                        }
                        className="btn-secondary-iron rounded-lg px-2.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                      >
                        <Handshake className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Draw</span>
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(outcome)}
                        onClick={() => {
                          const roomSnapshot = onlineRoom;
                          setConfirmState({
                            title: 'Resign This Match?',
                            message: 'Are you sure you want to resign? Your opponent will be awarded the victory.',
                            detail: 'Your online Elo Battle Points will update immediately.',
                            confirmLabel: 'Resign Match',
                            cancelLabel: 'Keep Playing',
                            tone: 'danger',
                            onConfirm: () => {
                              setConfirmState(null);
                              void resignPvpMatch(roomSnapshot.roomCode).catch((err) =>
                                flashNotice(classifyOnlineError(err).userMessage),
                              );
                            },
                          });
                        }}
                        className="btn-secondary-iron rounded-lg px-2.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 text-red-300 cursor-pointer disabled:opacity-40"
                      >
                        <Flag className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Resign</span>
                      </button>
                    </>
                  ) : null}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODALS */}
      {pendingPromo && (
        <PromotionModal color={pendingPromo.color} onSelect={handlePromotionSelect} />
      )}

      {showSettings && (
        <SettingsModal
          settings={settings}
          onChange={setSettings}
          onOpenCustomize={() => setShowCustomize(true)}
          onResetDefaults={() => {
            setConfirmState({
              title: 'Reset Settings?',
              message: 'Restore all gameplay, audio, camera, and graphics settings to their default values?',
              confirmLabel: 'Reset Defaults',
              cancelLabel: 'Cancel',
              tone: 'gold',
              onConfirm: () => {
                setConfirmState(null);
                setSettings(DEFAULT_SETTINGS);
                flashNotice('Settings restored to default.');
              },
            });
          }}
          onOpenAboutLegal={(tab) => setAboutLegalTab(tab)}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showCustomize && (
        <CustomizeModal
          value={customization}
          userProfile={userProfile}
          puzzlesSolved={puzzleProgress.solvedIds.length}
          onChange={setCustomization}
          onOpenInspector={() => setShowInspector(true)}
          onRequestReset={() => {
            setConfirmState({
              title: 'Reset Customization?',
              message: 'Restore the default board material, sky arena, army colors, knight mount, and Dama piece style?',
              confirmLabel: 'Reset Style',
              cancelLabel: 'Keep Style',
              tone: 'gold',
              onConfirm: () => {
                setConfirmState(null);
                setCustomization({ ...DEFAULT_CUSTOMIZATION });
                flashNotice('Arena style reset to default.');
              },
            });
          }}
          onClose={() => setShowCustomize(false)}
        />
      )}

      {showInspector && (
        <CharacterInspectorModal
          customization={customization}
          onClose={() => setShowInspector(false)}
        />
      )}

      {showPuzzles && (
        <PuzzlesModal
          progress={puzzleProgress}
          onSolved={handlePuzzleSolved}
          onClose={() => setShowPuzzles(false)}
        />
      )}

      {showRules && <RulesGuideModal onClose={() => setShowRules(false)} />}

      {showMultiplayer && (
        <MultiplayerModal
          nickname={nickname}
          onNicknameChange={setNickname}
          userRating={userProfile.rating}
          onOpenProfile={() => {
            setShowMultiplayer(false);
            setShowProfile(true);
          }}
          gameVariant={gameVariant}
          onGameVariantChange={setGameVariant}
          timeControl={timeControl}
          onTimeControlChange={setTimeControl}
          incrementSeconds={incrementSeconds}
          onIncrementSecondsChange={setIncrementSeconds}
          onPlayBotFallback={() => {
            clearTimeout(matchRevealTimerRef.current ?? undefined);
            setQuickMatchSearching(false);
            setSearchBroadened(false);
            setQueueActivity(null);
            setMatchedPreview(null);
            detachRoom(true);
            setOnlineRoom(null);
            setShowMultiplayer(false);
            const botDiff: AIDifficulty =
              userProfile.rating >= 1500 ? 'hard' : userProfile.rating >= 1150 ? 'medium' : 'easy';
            startLocalGame('ai', botDiff, true, gameVariant);
          }}
          userEmail={authUser?.email ?? null}
          authBusy={authBusy}
          onSignIn={() => void handleSignIn()}
          onSignOut={() => {
            setConfirmState({
              title: 'Sign Out?',
              message: 'You will switch back to your local guest profile. Your online rating and match history stay safely saved to your account.',
              confirmLabel: 'Sign Out',
              cancelLabel: 'Stay Signed In',
              tone: 'gold',
              onConfirm: () => {
                setConfirmState(null);
                void handleSignOut();
              },
            });
          }}
          onSaveUsername={() => {
            void handleSaveUsername().catch(() => {
              // Error is already surfaced via onlineError in MultiplayerModal
            });
          }}
          waitingRoomCode={onlineRoom?.status === 'waiting' && !quickMatchSearching ? onlineRoom.roomCode : null}
          quickMatchSearching={quickMatchSearching}
          searchSeconds={searchSeconds}
          searchWindow={searchWindow}
          searchBroadened={searchBroadened}
          queueActivity={queueActivity}
          matchedPreview={matchedPreview}
          onBroadenSearch={handleBroadenSearch}
          busy={onlineBusy}
          activeAction={onlineAction}
          error={onlineError}
          onCreateRoom={() => void handleCreateOnlineRoom()}
          onJoinRoom={(code) => void handleJoinOnlineRoom(code)}
          onQuickMatch={() => void handleQuickMatch()}
          onCancelQuickMatch={() => {
            clearTimeout(matchRevealTimerRef.current ?? undefined);
            setQuickMatchSearching(false);
            setSearchBroadened(false);
            setQueueActivity(null);
            setMatchedPreview(null);
            detachRoom(true);
            setOnlineRoom(null);
          }}
          onLeaveWaitingRoom={() => {
            setConfirmState({
              title: 'Cancel Private Room?',
              message: 'Closing this room will invalidate the invite code so your friend will not be able to join.',
              confirmLabel: 'Cancel Room',
              cancelLabel: 'Keep Waiting',
              tone: 'danger',
              onConfirm: () => {
                setConfirmState(null);
                detachRoom(true);
                setOnlineRoom(null);
              },
            });
          }}
          onClose={() => setShowMultiplayer(false)}
        />
      )}

      {showProfile && (
        <ProfileModal
          userProfile={userProfile}
          userEmail={authUser?.email ?? null}
          puzzlesSolved={puzzleProgress.solvedIds.length}
          onReviewMatch={(entry) => {
            enterReplayFromMoves({
              white: entry.myColor === 'b' ? entry.opponentName : userProfile.username,
              black: entry.myColor === 'b' ? userProfile.username : entry.opponentName,
              movesSan: entry.movesSan ?? [],
              initialFen: entry.initialFen,
              variant: (entry.gameVariant as GameVariant) || 'standard',
            });
          }}
          onUpdateUsername={async (newName) => {
            await handleSaveUsername(newName);
          }}
          onSignIn={() => {
            setShowProfile(false);
            void handleSignIn();
          }}
          onClose={() => setShowProfile(false)}
        />
      )}

      {outcome && !replayFrames && (
        <GameOverModal
          outcome={outcome}
          mode={mode}
          playerColor={playerColor}
          moveCount={history.length}
          captureCount={history.filter((m) => Boolean(m.captured)).length}
          rematchVotes={rematchVotedColors}
          whiteLabel={isDama ? 'Player 1' : armyPreset.whiteLabel}
          blackLabel={isDama ? 'Player 2' : armyPreset.blackLabel}
          ratingDelta={lastRatingDelta?.delta}
          newRating={lastRatingDelta?.newRating}
          onOpenProfile={() => setShowProfile(true)}
          onReviewMatch={
            !isDama && history.length > 0
              ? () => {
                  enterReplayFromMoves({
                    white: bottomColor === 'w' ? bottomName : topName,
                    black: bottomColor === 'b' ? bottomName : topName,
                    movesSan: history.map((m) => m.san),
                    initialFen: matchInitialFenRef.current,
                    variant: gameVariant,
                    outcome,
                  });
                }
              : undefined
          }
          onCopyPgn={
            !isDama && history.length > 0
              ? async () => {
                  const pgn = buildPgn(
                    history.map((m) => m.san),
                    {
                      white: bottomColor === 'w' ? bottomName : topName,
                      black: bottomColor === 'b' ? bottomName : topName,
                      variant: gameVariant,
                      outcome,
                      initialFen: matchInitialFenRef.current,
                    },
                  );
                  const ok = await copyTextSafely(pgn);
                  flashNotice(ok ? 'PGN copied to clipboard!' : 'Could not copy PGN.');
                }
              : undefined
          }
          onRestart={handleRestart}
          onRematch={() => {
            if (onlineRoom) {
              void requestPvpRematch(onlineRoom.roomCode).catch((err) =>
                flashNotice(classifyOnlineError(err).userMessage),
              );
            }
          }}
          onTitle={handleReturnToTitle}
        />
      )}

      {aboutLegalTab && (
        <AboutLegalModal
          initialTab={aboutLegalTab}
          onClose={() => setAboutLegalTab(null)}
        />
      )}

      {confirmState && (
        <ConfirmDialog
          {...confirmState}
          onCancel={() => setConfirmState(null)}
        />
      )}
    </div>
  );
}
