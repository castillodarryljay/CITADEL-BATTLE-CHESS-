import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  ChevronDown,
  ChevronUp,
  Cpu,
  FastForward,
  Flag,
  Handshake,
  History,
  Home,
  RotateCcw,
  Settings,
  Smile,
  Swords,
  Undo2,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  findKingSquare,
  getBoardPieces,
  getCapturedPieces,
  getGameOutcome,
  getLegalMovesForSquare,
  getMaterialAdvantage,
  moveToPayload,
  needsPromotion,
} from './game/chessEngine';
import {
  PRESET_EMOTES,
  type AIDifficulty,
  type ClientWsMessage,
  type GameMode,
  type GameOutcome,
  type GameSettings,
  type MoveEventPayload,
  type OnlineRoomSnapshot,
  type PieceColor,
  type PieceType,
  type ServerWsMessage,
  type TimeControlSeconds,
} from './game/types';
import { soundEngine } from './scene/audio';
import { ChessSceneController } from './scene/ChessSceneController';
import type { LoadProgressInfo } from './scene/modelLoader';
import { GameOverModal, PromotionModal, SettingsModal } from './components/GameModals';
import { LoadingOverlay } from './components/LoadingOverlay';
import { MultiplayerModal } from './components/MultiplayerModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { PieceGlyph, TitleEmblem } from './components/TitleEmblem';

const SETTINGS_KEY = 'citadel_chess_settings_v1';
const RECONNECT_KEY = 'citadel_chess_reconnect_v1';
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
  const aiWorkerRef = useRef<Worker | null>(null);
  const aiRequestIdRef = useRef(0);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number>(0);
  const noticeTimerRef = useRef<number>(0);
  const emoteTimerRef = useRef<number>(0);
  const aiTimerRef = useRef<number>(0);
  const wsRetriesRef = useRef(0);
  const connectWsRef = useRef<(() => void) | null>(null);
  const pendingRoomJoinRef = useRef<string | null>(null);
  const nicknameRef = useRef('Commander');

  const [screen, setScreen] = useState<'title' | 'playing'>('title');
  const [mode, setMode] = useState<GameMode>('local');
  const [aiDifficulty, setAiDifficulty] = useState<AIDifficulty>('medium');
  const [settings, setSettings] = useState<GameSettings>(loadSavedSettings);

  // Loading state
  const [modelsLoaded, setModelsLoaded] = useState(false);
  const [loadProgress, setLoadProgress] = useState<LoadProgressInfo>({
    loaded: 0,
    total: 9,
    percent: 0,
    currentLabel: 'Initializing courtyard...',
  });
  const [loadError, setLoadError] = useState<string | null>(null);

  // Chess state mirrored for HUD
  const [fen, setFen] = useState(() => chessRef.current.fen());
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
  const [showEmotes, setShowEmotes] = useState(false);
  const [showMultiplayer, setShowMultiplayer] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Online PvP state
  const [nickname, setNickname] = useState(() => {
    try {
      return localStorage.getItem(NICKNAME_KEY) || 'Commander';
    } catch {
      return 'Commander';
    }
  });
  const [timeControl, setTimeControl] = useState<TimeControlSeconds>(600);
  const [wsConnected, setWsConnected] = useState(false);
  const [onlineUnavailable, setOnlineUnavailable] = useState(false);
  const [quickMatchSearching, setQuickMatchSearching] = useState(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [onlineRoom, setOnlineRoom] = useState<OnlineRoomSnapshot | null>(null);
  const [disconnectCountdown, setDisconnectCountdown] = useState<number | null>(null);
  const [emoteToast, setEmoteToast] = useState<{ text: string; glyph: string; from: string } | null>(null);

  // Mutable refs so isolated WebGL callbacks never capture stale React closures
  const stateRef = useRef({
    screen,
    mode,
    aiDifficulty,
    settings,
    selectedSquare,
    animating,
    aiThinking,
    pendingPromo,
    outcome,
    onlineRoom,
  });
  stateRef.current = {
    screen,
    mode,
    aiDifficulty,
    settings,
    selectedSquare,
    animating,
    aiThinking,
    pendingPromo,
    outcome,
    onlineRoom,
  };

  const turn: PieceColor = useMemo(() => new Chess(fen).turn() as PieceColor, [fen]);
  const inCheck: boolean = useMemo(() => new Chess(fen).isCheck(), [fen]);
  const captured = useMemo(() => getCapturedPieces(history), [history]);
  const materialAdv = useMemo(() => getMaterialAdvantage(captured), [captured]);
  const playerColor: PieceColor = mode === 'online' && onlineRoom ? onlineRoom.yourColor : 'w';

  const flashNotice = useCallback((msg: string) => {
    setNotice(msg);
    clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice((curr) => (curr === msg ? null : curr));
    }, 2600);
  }, []);

  // Mirror game state to document.body.dataset.state
  useEffect(() => {
    if (screen === 'title') {
      document.body.dataset.state = 'title';
    } else if (outcome) {
      document.body.dataset.state = 'gameover';
    } else {
      document.body.dataset.state = 'playing';
    }
  }, [screen, outcome]);

  // Persist settings & nickname
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore storage quota errors
    }
    controllerRef.current?.updateSettings(settings);
  }, [settings]);

  useEffect(() => {
    nicknameRef.current = nickname;
    try {
      localStorage.setItem(NICKNAME_KEY, nickname);
    } catch {
      // ignore
    }
  }, [nickname]);

  // Sync board highlights to Three.js controller
  const syncHighlights = useCallback((sel: string | null) => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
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
    ctrl.setHighlights(sel, legal, lastPair, checkSq);
  }, [history]);

  useEffect(() => {
    syncHighlights(selectedSquare);
  }, [selectedSquare, fen, history, syncHighlights]);

  const sendWs = useCallback((msg: ClientWsMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  // Apply authoritative online move or snapshot update
  const applyOnlineMoveToBoard = useCallback((move: MoveEventPayload, room: OnlineRoomSnapshot) => {
    chessRef.current.load(move.fenAfter);
    setFen(move.fenAfter);
    setHistory(room.history);
    setSelectedSquare(null);
    setOnlineRoom(room);

    const ctrl = controllerRef.current;
    const boardAfter = getBoardPieces(chessRef.current);
    if (ctrl) {
      ctrl.animateMove(
        move,
        boardAfter,
        () => {
          if (room.outcome) {
            setOutcome(room.outcome);
            soundEngine.playVictory();
          } else if (chessRef.current.isCheck()) {
            soundEngine.playCheck();
          }
        },
        // Online mode ALWAYS keeps camera facing player's own army!
        room.yourColor,
      );
    } else if (room.outcome) {
      setOutcome(room.outcome);
    }
  }, []);

  // WebSocket setup with VITE_WS_URL support, offline pause, and bounded retries
  useEffect(() => {
    let closedByEffect = false;
    const MAX_RETRIES = 3;
    const envWsUrl = (import.meta.env.VITE_WS_URL as string | undefined)?.trim();

    const getWsUrl = () => {
      if (envWsUrl) return envWsUrl;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${protocol}//${window.location.host}/ws`;
    };

    const connect = () => {
      if (closedByEffect) return;
      clearTimeout(reconnectTimerRef.current);
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setWsConnected(false);
        setOnlineUnavailable(true);
        return;
      }
      if (wsRef.current && (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)) {
        return;
      }

      let ws: WebSocket;
      try {
        ws = new WebSocket(getWsUrl());
      } catch {
        setWsConnected(false);
        setOnlineUnavailable(true);
        return;
      }
      wsRef.current = ws;

      ws.onopen = () => {
        if (closedByEffect) return;
        wsRetriesRef.current = 0;
        setWsConnected(true);
        setOnlineUnavailable(false);

        if (pendingRoomJoinRef.current) {
          const code = pendingRoomJoinRef.current;
          pendingRoomJoinRef.current = null;
          ws.send(
            JSON.stringify({
              type: 'join_room',
              roomCode: code,
              nickname: nicknameRef.current,
            } satisfies ClientWsMessage),
          );
          return;
        }

        // Attempt auto-reconnect if we hold a room session token
        try {
          const savedRaw = sessionStorage.getItem(RECONNECT_KEY);
          if (savedRaw) {
            const saved = JSON.parse(savedRaw) as { roomCode: string; token: string; nickname: string };
            if (saved.roomCode && saved.token && stateRef.current.mode === 'online') {
              ws.send(
                JSON.stringify({
                  type: 'join_room',
                  roomCode: saved.roomCode,
                  nickname: saved.nickname,
                  token: saved.token,
                } satisfies ClientWsMessage),
              );
            }
          }
        } catch {
          // ignore
        }
      };

      ws.onmessage = (ev) => {
        if (closedByEffect) return;
        let msg: ServerWsMessage;
        try {
          msg = JSON.parse(ev.data) as ServerWsMessage;
        } catch {
          return;
        }

        if (msg.type === 'room_state') {
          const room = msg.room;
          setOnlineRoom(room);
          setOnlineError(null);
          setQuickMatchSearching(false);
          if (room.yourToken) {
            try {
              sessionStorage.setItem(
                RECONNECT_KEY,
                JSON.stringify({
                  roomCode: room.roomCode,
                  token: room.yourToken,
                  nickname: nicknameRef.current,
                }),
              );
            } catch {
              // ignore
            }
          }

          if (room.status === 'active') {
            setMode('online');
            setScreen('playing');
            setShowMultiplayer(false);
            setDisconnectCountdown(null);
            controllerRef.current?.setTitleMode(false);
            chessRef.current.load(room.fen);
            setFen(room.fen);
            setHistory(room.history);
            setOutcome(room.outcome);
            setSelectedSquare(null);
            controllerRef.current?.syncBoardInstant(getBoardPieces(chessRef.current));
            controllerRef.current?.focusCameraForColor(room.yourColor, false);
          } else if (room.status === 'ended') {
            setOutcome(room.outcome);
            setDisconnectCountdown(null);
          }
        } else if (msg.type === 'move_applied') {
          applyOnlineMoveToBoard(msg.move, msg.room);
        } else if (msg.type === 'move_rejected') {
          flashNotice(msg.reason);
          chessRef.current.load(msg.fen);
          setFen(msg.fen);
          controllerRef.current?.syncBoardInstant(getBoardPieces(chessRef.current));
        } else if (msg.type === 'quick_match_waiting') {
          setQuickMatchSearching(true);
          setOnlineError(null);
        } else if (msg.type === 'quick_match_cancelled') {
          setQuickMatchSearching(false);
        } else if (msg.type === 'clocks') {
          setOnlineRoom((prev) =>
            prev ? { ...prev, clocks: msg.clocks, turn: msg.turn, lastTickAt: msg.serverTime } : prev,
          );
        } else if (msg.type === 'emote') {
          const def = PRESET_EMOTES.find((e) => e.id === msg.emoteId);
          if (def) {
            soundEngine.playEmote();
            setEmoteToast({ text: def.label, glyph: def.glyph, from: msg.nickname });
            clearTimeout(emoteTimerRef.current);
            emoteTimerRef.current = window.setTimeout(() => setEmoteToast(null), 2800);
          }
        } else if (msg.type === 'opponent_disconnected') {
          setDisconnectCountdown(msg.graceSeconds);
          flashNotice(`Opponent disconnected — ${msg.graceSeconds}s to reconnect`);
        } else if (msg.type === 'opponent_reconnected') {
          setDisconnectCountdown(null);
          flashNotice('Opponent reconnected!');
        } else if (msg.type === 'error') {
          setOnlineError(msg.message);
          flashNotice(msg.message);
        }
      };

      ws.onclose = () => {
        if (closedByEffect) return;
        wsRef.current = null;
        setWsConnected(false);
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setOnlineUnavailable(true);
          return;
        }
        if (wsRetriesRef.current < MAX_RETRIES) {
          wsRetriesRef.current += 1;
          const delay = 1500 * wsRetriesRef.current;
          reconnectTimerRef.current = window.setTimeout(connect, delay);
        } else {
          setOnlineUnavailable(true);
        }
      };
    };

    connectWsRef.current = () => {
      wsRetriesRef.current = 0;
      setOnlineUnavailable(false);
      connect();
    };

    const handleOnline = () => {
      wsRetriesRef.current = 0;
      setOnlineUnavailable(false);
      connect();
    };
    const handleOffline = () => {
      clearTimeout(reconnectTimerRef.current);
      setWsConnected(false);
      setOnlineUnavailable(true);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    connect();

    return () => {
      closedByEffect = true;
      connectWsRef.current = null;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      clearTimeout(reconnectTimerRef.current);
      clearTimeout(noticeTimerRef.current);
      clearTimeout(emoteTimerRef.current);
      clearTimeout(aiTimerRef.current);
      wsRef.current?.close();
    };
  }, [applyOnlineMoveToBoard, flashNotice]);

  // Local 1s countdown ticker for opponent disconnect banner
  useEffect(() => {
    if (disconnectCountdown === null || disconnectCountdown <= 0) return;
    const t = window.setTimeout(() => setDisconnectCountdown((c) => (c !== null ? c - 1 : null)), 1000);
    return () => clearTimeout(t);
  }, [disconnectCountdown]);

  // AI Web Worker initialization
  useEffect(() => {
    const worker = new Worker(new URL('./game/aiWorker.ts', import.meta.url), { type: 'module' });
    aiWorkerRef.current = worker;
    worker.onmessage = (event: MessageEvent<{ id: number; move: { from: string; to: string; promotion?: PieceType } | null }>) => {
      if (event.data.id !== aiRequestIdRef.current) return;
      setAiThinking(false);
      const aiMove = event.data.move;
      if (!aiMove || stateRef.current.mode !== 'ai' || stateRef.current.outcome) return;
      executeLocalMove(aiMove.from, aiMove.to, aiMove.promotion);
    };
    return () => {
      worker.terminate();
      aiWorkerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const triggerAiIfNeeded = useCallback(() => {
    const chess = chessRef.current;
    if (stateRef.current.mode !== 'ai') return;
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
  }, []);

  const executeLocalMove = useCallback(
    (from: string, to: string, promotion?: PieceType) => {
      const chess = chessRef.current;
      let move;
      try {
        move = chess.move({ from, to, promotion });
      } catch {
        return;
      }
      if (!move) return;

      const fenAfter = chess.fen();
      const payload = moveToPayload(move, fenAfter, chess.history().length);
      setFen(fenAfter);
      setHistory((prev) => [...prev, payload]);
      setSelectedSquare(null);

      const gameOutcome = getGameOutcome(chess);
      const nextColor = chess.turn() as PieceColor;
      const shouldFlip = stateRef.current.mode === 'local' ? nextColor : 'w';

      const ctrl = controllerRef.current;
      const boardAfter = getBoardPieces(chess);
      if (ctrl) {
        ctrl.animateMove(
          payload,
          boardAfter,
          () => {
            if (gameOutcome) {
              setOutcome(gameOutcome);
              soundEngine.playVictory();
            } else if (chess.isCheck()) {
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

  const handleSquareClick = useCallback(
    (square: string) => {
      const st = stateRef.current;
      if (st.screen !== 'playing' || st.animating || st.aiThinking || st.outcome || st.pendingPromo) {
        return;
      }
      const chess = chessRef.current;
      const currentTurn = chess.turn() as PieceColor;

      // Enforce whose army can be moved
      if (st.mode === 'ai' && currentTurn !== 'w') return;
      if (st.mode === 'online') {
        if (!st.onlineRoom || st.onlineRoom.status !== 'active') return;
        if (currentTurn !== st.onlineRoom.yourColor) return;
      }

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
            sendWs({ type: 'make_move', from: st.selectedSquare, to: square });
            setSelectedSquare(null);
          } else {
            executeLocalMove(st.selectedSquare, square);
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
    [executeLocalMove, sendWs],
  );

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
    ctrl.syncBoardInstant(getBoardPieces(chessRef.current));

    return () => {
      ctrl.dispose();
      controllerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startLocalGame = useCallback((nextMode: 'local' | 'ai', difficulty?: AIDifficulty, fromGesture = true) => {
    if (fromGesture) soundEngine.unlock();
    if (stateRef.current.mode === 'online') {
      sendWs({ type: 'leave_room' });
      try {
        sessionStorage.removeItem(RECONNECT_KEY);
      } catch {
        // ignore
      }
    }
    clearTimeout(aiTimerRef.current);
    aiRequestIdRef.current++;
    setAiThinking(false);
    setMode(nextMode);
    if (difficulty) setAiDifficulty(difficulty);
    setOnlineRoom(null);
    setShowMultiplayer(false);
    setDisconnectCountdown(null);
    setOutcome(null);
    setPendingPromo(null);
    setSelectedSquare(null);
    setHistory([]);
    chessRef.current = new Chess();
    setFen(chessRef.current.fen());
    setScreen('playing');
    document.body.dataset.state = 'playing';
    const ctrl = controllerRef.current;
    if (ctrl) {
      ctrl.setTitleMode(false);
      ctrl.syncBoardInstant(getBoardPieces(chessRef.current));
      ctrl.focusCameraForColor('w', !fromGesture);
    }
  }, [sendWs]);

  // URL params: ?autostart=1 skips title screen; ?room=XXXXXX opens multiplayer join
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      startLocalGame('local', undefined, false);
    }
    const roomParam = params.get('room');
    if (roomParam && /^[A-Za-z0-9]{6}$/.test(roomParam)) {
      const code = roomParam.toUpperCase();
      setShowMultiplayer(true);
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        sendWs({ type: 'join_room', roomCode: code, nickname: nicknameRef.current });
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

      if (screen === 'title' && !showMultiplayer && !showSettings) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          startLocalGame('local');
        }
      }
      if (e.key === 'm' || e.key === 'M') {
        setSettings((s) => ({ ...s, muted: !s.muted }));
      }
      if (e.key === 'Escape') {
        if (showSettings) setShowSettings(false);
        else if (showMultiplayer) setShowMultiplayer(false);
        else if (showHistory) setShowHistory(false);
        else if (showEmotes) setShowEmotes(false);
        else if (selectedSquare) setSelectedSquare(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screen, showMultiplayer, showSettings, showHistory, showEmotes, selectedSquare, startLocalGame]);

  const handleUndo = () => {
    if (mode === 'online' || animating || aiThinking) return;
    const chess = chessRef.current;
    if (mode === 'ai') {
      if (history.length >= 2) {
        chess.undo();
        chess.undo();
        setHistory((h) => h.slice(0, -2));
      } else if (history.length === 1) {
        chess.undo();
        setHistory([]);
      }
    } else {
      chess.undo();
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
    startLocalGame(mode === 'ai' ? 'ai' : 'local', aiDifficulty);
  };

  const handleReturnToTitle = () => {
    if (mode === 'online') {
      sendWs({ type: 'leave_room' });
      try {
        sessionStorage.removeItem(RECONNECT_KEY);
      } catch {
        // ignore
      }
    }
    clearTimeout(aiTimerRef.current);
    aiRequestIdRef.current++;
    setAiThinking(false);
    setOnlineRoom(null);
    setOutcome(null);
    setSelectedSquare(null);
    setShowHistory(false);
    setShowEmotes(false);
    setScreen('title');
    controllerRef.current?.setTitleMode(true);
  };

  const handlePromotionSelect = (piece: PieceType) => {
    if (!pendingPromo) return;
    const { from, to } = pendingPromo;
    setPendingPromo(null);
    if (mode === 'online') {
      sendWs({ type: 'make_move', from, to, promotion: piece });
    } else {
      executeLocalMove(from, to, piece);
    }
  };

  // Player & opponent display metadata for HUD perimeter strips
  const topColor: PieceColor = mode === 'online' ? (playerColor === 'w' ? 'b' : 'w') : 'b';
  const bottomColor: PieceColor = mode === 'online' ? playerColor : 'w';
  const topName =
    mode === 'online'
      ? onlineRoom?.players[topColor]?.nickname ?? 'Waiting...'
      : mode === 'ai'
        ? `Skeletons (${aiDifficulty.toUpperCase()})`
        : 'Skeletons';
  const bottomName =
    mode === 'online'
      ? onlineRoom?.players[bottomColor]?.nickname ?? nickname
      : mode === 'ai'
        ? 'Adventurers (You)'
        : 'Adventurers';
  const topCaptured = topColor === 'w' ? captured.byWhite : captured.byBlack;
  const bottomCaptured = bottomColor === 'w' ? captured.byWhite : captured.byBlack;
  const topClock = onlineRoom ? onlineRoom.clocks[topColor] : 0;
  const bottomClock = onlineRoom ? onlineRoom.clocks[bottomColor] : 0;

  return (
    <div className="relative w-full h-[100dvh] overflow-hidden select-none">
      {/* Isolated full-viewport Three.js WebGL canvas mount */}
      <div
        ref={canvasMountRef}
        data-testid="chess-canvas-container"
        className="absolute inset-0 w-full h-full"
      />
      <OfflineIndicator />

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
          <div className="flex flex-col items-center pt-2 sm:pt-4">
            <TitleEmblem />
          </div>

          <div className="flex flex-col items-center gap-2 sm:gap-2.5 w-full max-w-md pointer-events-auto">
            <div className="flex flex-row gap-2 w-full">
              <button
                type="button"
                data-start="true"
                onClick={(e) => {
                  e.currentTarget.blur();
                  startLocalGame('local');
                }}
                className="btn-primary-gold flex-1 rounded-lg py-2.5 sm:py-3 px-3 sm:px-5 font-display text-xs sm:text-sm font-bold tracking-wider uppercase inline-flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer whitespace-nowrap"
              >
                <Users className="w-4 h-4 shrink-0" />
                2P Local
              </button>
              <button
                type="button"
                onClick={() => setShowMultiplayer(true)}
                className="btn-secondary-iron flex-1 rounded-lg py-2.5 sm:py-3 px-3 sm:px-5 font-display text-xs sm:text-sm font-bold tracking-wider uppercase inline-flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer whitespace-nowrap"
              >
                <Swords className="w-4 h-4 text-amber-400 shrink-0" />
                Online PvP
              </button>
            </div>

            <div className="panel-stone-subtle rounded-lg p-1.5 sm:p-2 w-full flex items-center gap-2">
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

            <PWAInstallButton variant="title" />

            <p className="short-hide text-[11px] tracking-wide text-stone-200/85 drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)] pt-0.5 text-center">
              Tap Piece to Select · Drag to Orbit · Pinch to Zoom · Enter to Start
            </p>
          </div>
        </div>
      )}

      {/* ACTIVE GAMEPLAY PERIMETER HUD */}
      {screen === 'playing' && (
        <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between safe-hud">
          {/* Top Perimeter Row: Opponent plaque + Utility buttons */}
          <div className="flex items-start justify-between gap-2">
            {/* Opponent Compact Plaque */}
            <div className="panel-stone rounded-lg px-2.5 sm:px-3 py-1.5 sm:py-2 flex items-center gap-2 sm:gap-3 pointer-events-auto max-w-[66vw]">
              <div
                className="w-2.5 h-7 rounded-sm shrink-0"
                style={{ background: topColor === 'w' ? '#3b82f6' : '#dc2626' }}
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-display text-xs sm:text-sm font-bold text-stone-100 truncate">
                    {topName}
                  </span>
                  {turn === topColor && !outcome && (
                    <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-500/25 text-amber-200 border border-amber-400/40 font-semibold">
                      Turn
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-0.5 min-h-[16px] flex-wrap">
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
                </div>
              </div>
              {mode === 'online' && onlineRoom && (
                <div className="font-mono text-sm sm:text-base font-bold text-amber-100 tabular-nums pl-2 border-l border-amber-500/20">
                  {formatClock(topClock, onlineRoom.timeControlSeconds === 0)}
                </div>
              )}
            </div>

            {/* Compact Right Utility Buttons */}
            <div className="flex items-center gap-1.5 pointer-events-auto">
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  setSettings((s) => ({ ...s, muted: !s.muted }));
                }}
                aria-label={settings.muted ? 'Unmute audio' : 'Mute audio'}
                className="panel-stone-subtle w-9 h-9 rounded-lg flex items-center justify-center text-stone-200 hover:text-amber-200 cursor-pointer"
              >
                {settings.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  setShowSettings(true);
                }}
                aria-label="Open settings"
                className="panel-stone-subtle w-9 h-9 rounded-lg flex items-center justify-center text-stone-200 hover:text-amber-200 cursor-pointer"
              >
                <Settings className="w-4 h-4" />
              </button>
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  handleReturnToTitle();
                }}
                aria-label="Return to title screen"
                className="panel-stone-subtle w-9 h-9 rounded-lg flex items-center justify-center text-stone-200 hover:text-amber-200 cursor-pointer"
              >
                <Home className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Centered Status Callouts (Check / Disconnect / Draw Offer / Emote Toast / Skip Battle) */}
          <div className="flex flex-col items-center gap-2 pointer-events-none">
            {inCheck && !outcome && (
              <div className="px-3.5 py-1 rounded-md bg-red-950/90 border border-red-400/60 font-display text-xs font-bold tracking-[0.2em] uppercase text-red-100">
                Check
              </div>
            )}
            {aiThinking && (
              <div className="panel-stone-subtle px-3 py-1 rounded-md text-xs text-amber-200 font-medium">
                AI is thinking...
              </div>
            )}
            {disconnectCountdown !== null && disconnectCountdown > 0 && (
              <div className="px-3.5 py-1.5 rounded-md bg-amber-950/90 border border-amber-400/60 text-xs text-amber-100 font-semibold tabular-nums">
                Opponent disconnected · {disconnectCountdown}s to reconnect
              </div>
            )}
            {notice && (
              <div className="panel-stone px-3.5 py-1.5 rounded-md text-xs text-amber-100 font-medium">
                {notice}
              </div>
            )}
            {emoteToast && (
              <div className="panel-stone px-3.5 py-1.5 rounded-lg text-sm font-semibold text-amber-100 flex items-center gap-2">
                <span className="text-amber-300">{emoteToast.glyph}</span>
                <span className="text-xs text-stone-400">{emoteToast.from}:</span>
                <span>{emoteToast.text}</span>
              </div>
            )}
            {onlineRoom?.drawOfferFrom && onlineRoom.drawOfferFrom !== onlineRoom.yourColor && !outcome && (
              <div className="panel-stone rounded-lg px-4 py-2 flex items-center gap-3 pointer-events-auto">
                <span className="text-xs text-amber-100 font-semibold">Opponent offers a draw</span>
                <button
                  type="button"
                  onClick={() => sendWs({ type: 'respond_draw', accept: true })}
                  className="btn-primary-gold rounded px-2.5 py-1 text-xs font-bold cursor-pointer"
                >
                  Accept
                </button>
                <button
                  type="button"
                  onClick={() => sendWs({ type: 'respond_draw', accept: false })}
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
                className="btn-primary-gold rounded-lg px-4 py-2 text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5 pointer-events-auto cursor-pointer"
              >
                <FastForward className="w-3.5 h-3.5" />
                Skip Battle
              </button>
            )}
          </div>

          {/* Bottom Perimeter Dock: Player plaque + Collapsible action strip */}
          <div className="flex flex-col items-center gap-1.5 w-full">
            {/* History Drawer (popover above bottom dock when open) */}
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

            {/* Emotes Picker (Online mode only) */}
            {showEmotes && mode === 'online' && (
              <div className="panel-stone rounded-xl p-2 flex items-center gap-1.5 flex-wrap justify-center pointer-events-auto">
                {PRESET_EMOTES.map((em) => (
                  <button
                    key={em.id}
                    type="button"
                    onClick={() => {
                      sendWs({ type: 'emote', emoteId: em.id });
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

            {/* Collapse Toggle Handle */}
            <button
              type="button"
              onClick={() => setDockOpen((v) => !v)}
              aria-label={dockOpen ? 'Hide controls' : 'Show controls'}
              className="panel-stone-subtle rounded-full px-3 py-0.5 text-[10px] uppercase tracking-wider text-amber-200/90 inline-flex items-center gap-1 pointer-events-auto cursor-pointer"
            >
              {dockOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
              {dockOpen ? 'Hide' : 'Controls'}
            </button>

            {dockOpen && (
              <div className="panel-stone rounded-xl px-2.5 sm:px-3 py-1.5 sm:py-2 w-full max-w-[820px] flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 pointer-events-auto">
                {/* Active Player Info */}
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="w-2.5 h-7 rounded-sm shrink-0"
                    style={{ background: bottomColor === 'w' ? '#3b82f6' : '#dc2626' }}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-display text-xs sm:text-sm font-bold text-stone-100 truncate">
                        {bottomName}
                      </span>
                      {turn === bottomColor && !outcome && (
                        <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-500/25 text-amber-200 border border-amber-400/40 font-semibold">
                          Your Turn
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-0.5 min-h-[15px] flex-wrap">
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
                    </div>
                  </div>
                  {mode === 'online' && onlineRoom && (
                    <div className="font-mono text-sm sm:text-base font-bold text-amber-100 tabular-nums pl-2 border-l border-amber-500/20">
                      {formatClock(bottomClock, onlineRoom.timeControlSeconds === 0)}
                    </div>
                  )}
                </div>

                {/* Action Buttons */}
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
                        onClick={handleUndo}
                        disabled={history.length === 0 || animating || aiThinking}
                        className="btn-secondary-iron rounded-lg px-2.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                      >
                        <Undo2 className="w-3.5 h-3.5" />
                        Undo
                      </button>
                      <button
                        type="button"
                        onClick={handleRestart}
                        disabled={animating}
                        className="btn-secondary-iron rounded-lg px-2.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Restart
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowEmotes((v) => !v)}
                        className="btn-secondary-iron rounded-lg px-2.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Smile className="w-3.5 h-3.5 text-amber-300" />
                        Emote
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(onlineRoom?.drawOfferFrom) || Boolean(outcome)}
                        onClick={() => {
                          sendWs({ type: 'offer_draw' });
                          flashNotice('Draw offer sent');
                        }}
                        className="btn-secondary-iron rounded-lg px-2.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                      >
                        <Handshake className="w-3.5 h-3.5" />
                        Draw
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(outcome)}
                        onClick={() => sendWs({ type: 'resign' })}
                        className="btn-secondary-iron rounded-lg px-2.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 text-red-300 hover:border-red-400/50 cursor-pointer disabled:opacity-40"
                      >
                        <Flag className="w-3.5 h-3.5" />
                        Resign
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODALS */}
      {showMultiplayer && (
        <MultiplayerModal
          nickname={nickname}
          onNicknameChange={setNickname}
          timeControl={timeControl}
          onTimeControlChange={setTimeControl}
          connected={wsConnected}
          onlineUnavailable={onlineUnavailable}
          waitingRoomCode={onlineRoom?.status === 'waiting' ? onlineRoom.roomCode : null}
          quickMatchSearching={quickMatchSearching}
          error={onlineError}
          onRetryConnect={() => connectWsRef.current?.()}
          onCreateRoom={() => {
            setOnlineError(null);
            sendWs({ type: 'create_room', nickname, timeControl });
          }}
          onJoinRoom={(code) => {
            setOnlineError(null);
            sendWs({ type: 'join_room', roomCode: code, nickname });
          }}
          onQuickMatch={() => {
            setOnlineError(null);
            sendWs({ type: 'quick_match', nickname, timeControl });
          }}
          onCancelQuickMatch={() => sendWs({ type: 'cancel_quick_match' })}
          onLeaveWaitingRoom={() => {
            sendWs({ type: 'leave_room' });
            setOnlineRoom(null);
            try {
              sessionStorage.removeItem(RECONNECT_KEY);
            } catch {
              // ignore
            }
          }}
          onClose={() => setShowMultiplayer(false)}
        />
      )}

      {showSettings && (
        <SettingsModal
          settings={settings}
          onChange={setSettings}
          onClose={() => setShowSettings(false)}
        />
      )}

      {pendingPromo && (
        <PromotionModal color={pendingPromo.color} onSelect={handlePromotionSelect} />
      )}

      {outcome && (
        <GameOverModal
          outcome={outcome}
          mode={mode}
          playerColor={playerColor}
          moveCount={history.length}
          rematchVotes={onlineRoom?.rematchVotes ?? []}
          onRestart={handleRestart}
          onRematch={() => sendWs({ type: 'request_rematch' })}
          onTitle={handleReturnToTitle}
        />
      )}
    </div>
  );
}
