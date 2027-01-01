import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import {
  DISCONNECT_GRACE_MS,
  RoomManager,
  type RoomState,
  type SocketIdentity,
} from './server/roomManager';
import type { ClientWsMessage, PieceColor, ServerWsMessage } from './src/game/types';

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

interface ClientConn {
  id: string;
  ws: WebSocket;
  identity: SocketIdentity | null;
  msgTimestamps: number[];
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  const roomManager = new RoomManager();
  const clients = new Map<string, ClientConn>();
  let nextClientId = 1;

  function send(ws: WebSocket | undefined, payload: ServerWsMessage) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // ignore closed socket race
    }
  }

  function findClientByToken(roomCode: string, color: PieceColor, token: string): ClientConn | undefined {
    for (const client of clients.values()) {
      if (
        client.identity &&
        client.identity.roomCode === roomCode &&
        client.identity.color === color &&
        client.identity.token === token
      ) {
        return client;
      }
    }
    return undefined;
  }

  function broadcastRoomState(room: RoomState, includeTokens = false) {
    for (const c of ['w', 'b'] as const) {
      const slot = room.players[c];
      if (!slot) continue;
      const client = findClientByToken(room.roomCode, c, slot.token);
      if (client) {
        send(client.ws, {
          type: 'room_state',
          room: roomManager.snapshotFor(room, c, includeTokens),
        });
      }
    }
  }

  function broadcastToRoom(room: RoomState, builder: (color: PieceColor) => ServerWsMessage) {
    for (const c of ['w', 'b'] as const) {
      const slot = room.players[c];
      if (!slot) continue;
      const client = findClientByToken(room.roomCode, c, slot.token);
      if (client) {
        send(client.ws, builder(c));
      }
    }
  }

  function detachPreviousIdentity(conn: ClientConn, sendLeave = false) {
    if (!conn.identity) return;
    const prev = conn.identity;
    conn.identity = null;
    if (sendLeave) {
      const result = roomManager.leaveRoom(prev);
      if (result && !result.closed) {
        broadcastRoomState(result.room);
      }
    } else {
      const room = roomManager.markDisconnected(prev);
      if (room && room.status === 'active') {
        const oppColor: PieceColor = prev.color === 'w' ? 'b' : 'w';
        const opp = room.players[oppColor];
        if (opp) {
          const oppClient = findClientByToken(room.roomCode, oppColor, opp.token);
          if (oppClient) {
            send(oppClient.ws, {
              type: 'opponent_disconnected',
              color: prev.color,
              graceSeconds: Math.round(DISCONNECT_GRACE_MS / 1000),
            });
          }
        }
        broadcastRoomState(room);
      }
    }
  }

  function isRateLimited(conn: ClientConn): boolean {
    const now = Date.now();
    conn.msgTimestamps = conn.msgTimestamps.filter((t) => now - t < 1000);
    if (conn.msgTimestamps.length >= 25) return true;
    conn.msgTimestamps.push(now);
    return false;
  }

  const allowedOrigin = process.env.ALLOWED_ORIGIN?.trim() || '*';
  app.use('/api', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: roomManager.getRoomCount() });
  });

  app.get('/api/room/:code', (req, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) {
      res.status(400).json({ exists: false, error: 'Invalid room code.' });
      return;
    }
    const room = roomManager.getRoom(code);
    if (!room) {
      res.status(404).json({ exists: false });
      return;
    }
    res.json({
      exists: true,
      joinable: roomManager.hasJoinableRoom(code),
      timeControlSeconds: room.timeControlSeconds,
      status: room.status,
    });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });

  server.on('upgrade', (req, socket, head) => {
    try {
      const pathname = new URL(req.url || '/', 'http://localhost').pathname;
      if (pathname === '/ws') {
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit('connection', ws, req);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws) => {
    const conn: ClientConn = {
      id: `c_${nextClientId++}`,
      ws,
      identity: null,
      msgTimestamps: [],
    };
    clients.set(conn.id, conn);

    ws.on('message', (raw) => {
      if (isRateLimited(conn)) {
        send(ws, { type: 'error', message: 'Too many requests. Please slow down.' });
        return;
      }
      let msg: ClientWsMessage;
      try {
        msg = JSON.parse(raw.toString('utf8')) as ClientWsMessage;
      } catch {
        send(ws, { type: 'error', message: 'Invalid message payload.' });
        return;
      }
      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
        send(ws, { type: 'error', message: 'Malformed message.' });
        return;
      }

      switch (msg.type) {
        case 'ping': {
          send(ws, { type: 'pong', serverTime: Date.now() });
          break;
        }
        case 'create_room': {
          roomManager.removeFromQuickMatch(conn.id);
          detachPreviousIdentity(conn, true);
          const { room, identity } = roomManager.createRoom(conn.id, msg.nickname, msg.timeControl);
          conn.identity = identity;
          send(ws, {
            type: 'room_state',
            room: roomManager.snapshotFor(room, identity.color, true),
          });
          break;
        }
        case 'join_room': {
          roomManager.removeFromQuickMatch(conn.id);
          const joined = roomManager.joinRoom(conn.id, msg.roomCode, msg.nickname, msg.token);
          if (!joined.ok) {
            send(ws, { type: 'error', message: joined.error });
            break;
          }
          if (conn.identity && conn.identity.roomCode !== joined.identity.roomCode) {
            detachPreviousIdentity(conn, true);
          }
          conn.identity = joined.identity;
          if (joined.reconnected) {
            const oppColor: PieceColor = joined.identity.color === 'w' ? 'b' : 'w';
            const opp = joined.room.players[oppColor];
            if (opp) {
              const oppClient = findClientByToken(joined.room.roomCode, oppColor, opp.token);
              if (oppClient) {
                send(oppClient.ws, {
                  type: 'opponent_reconnected',
                  color: joined.identity.color,
                });
              }
            }
          }
          send(ws, {
            type: 'room_state',
            room: roomManager.snapshotFor(joined.room, joined.identity.color, true),
          });
          broadcastRoomState(joined.room, false);
          break;
        }
        case 'quick_match': {
          detachPreviousIdentity(conn, true);
          const result = roomManager.enqueueQuickMatch(conn.id, msg.nickname, msg.timeControl);
          if (!result.matched) {
            send(ws, { type: 'quick_match_waiting', timeControl: result.timeControl });
          } else {
            const firstClient = clients.get(result.first.socketId);
            const secondClient = clients.get(result.second.socketId);
            if (firstClient) {
              firstClient.identity = result.first.identity;
              send(firstClient.ws, {
                type: 'room_state',
                room: roomManager.snapshotFor(result.room, result.first.identity.color, true),
              });
            }
            if (secondClient) {
              secondClient.identity = result.second.identity;
              send(secondClient.ws, {
                type: 'room_state',
                room: roomManager.snapshotFor(result.room, result.second.identity.color, true),
              });
            }
          }
          break;
        }
        case 'cancel_quick_match': {
          roomManager.removeFromQuickMatch(conn.id);
          send(ws, { type: 'quick_match_cancelled' });
          break;
        }
        case 'make_move': {
          if (!conn.identity) {
            send(ws, { type: 'error', message: 'Not currently in a room.' });
            break;
          }
          const res = roomManager.applyMove(conn.identity, msg.from, msg.to, msg.promotion);
          if (!res.ok) {
            send(ws, { type: 'move_rejected', reason: res.error, fen: res.fen });
            const room = roomManager.getRoom(conn.identity.roomCode);
            if (room && room.status === 'ended') {
              broadcastRoomState(room);
            }
            break;
          }
          broadcastToRoom(res.room, (color) => ({
            type: 'move_applied',
            move: res.move,
            room: roomManager.snapshotFor(res.room, color, false),
          }));
          break;
        }
        case 'resign': {
          if (!conn.identity) break;
          const room = roomManager.resign(conn.identity);
          if (room) broadcastRoomState(room);
          break;
        }
        case 'offer_draw': {
          if (!conn.identity) break;
          const room = roomManager.offerDraw(conn.identity);
          if (room) broadcastRoomState(room);
          break;
        }
        case 'respond_draw': {
          if (!conn.identity) break;
          const room = roomManager.respondDraw(conn.identity, Boolean(msg.accept));
          if (room) broadcastRoomState(room);
          break;
        }
        case 'request_rematch': {
          if (!conn.identity) break;
          const result = roomManager.requestRematch(conn.identity);
          if (!result) break;
          if (result.restarted) {
            // Update socket identity colors after side swap!
            for (const c of ['w', 'b'] as const) {
              const slot = result.room.players[c];
              if (!slot) continue;
              const match = clients.get(slot.id);
              if (match) {
                match.identity = {
                  roomCode: result.room.roomCode,
                  color: c,
                  token: slot.token,
                };
              }
            }
          }
          broadcastRoomState(result.room, result.restarted);
          break;
        }
        case 'emote': {
          if (!conn.identity) break;
          const valid = roomManager.validateEmote(conn.identity, msg.emoteId);
          if (!valid) break;
          broadcastToRoom(valid.room, () => ({
            type: 'emote',
            fromColor: conn.identity!.color,
            nickname: valid.nickname,
            emoteId: valid.emoteId,
          }));
          break;
        }
        case 'leave_room': {
          roomManager.removeFromQuickMatch(conn.id);
          detachPreviousIdentity(conn, true);
          break;
        }
      }
    });

    ws.on('close', () => {
      roomManager.removeFromQuickMatch(conn.id);
      clients.delete(conn.id);
      // Do NOT immediately forfeit on close — start 60s reconnect grace period!
      detachPreviousIdentity(conn, false);
    });
  });

  // Authoritative 1Hz clock tick & disconnect-grace sweep
  const tickTimer = setInterval(() => {
    const { updatedRooms, endedRooms } = roomManager.tick();
    for (const room of updatedRooms) {
      broadcastToRoom(room, () => ({
        type: 'clocks',
        clocks: {
          w: Math.max(0, Math.ceil(room.clocksMs.w / 1000)),
          b: Math.max(0, Math.ceil(room.clocksMs.b / 1000)),
        },
        turn: room.chess.turn() as PieceColor,
        serverTime: Date.now(),
      }));
    }
    for (const room of endedRooms) {
      broadcastRoomState(room);
    }
  }, 500);

  if (!isProd) {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: { server },
        allowedHosts: true,
        hmr: !hmrDisabled,
        ws: { server, path: '/__vite_hmr' },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('sw.js')) {
            res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
            res.setHeader('Service-Worker-Allowed', '/');
          } else if (filePath.endsWith('manifest.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json');
            res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
          }
        },
      }),
    );
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(503).send('Build output missing. Run npm run build first.');
      }
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Citadel Battle Chess server listening on http://localhost:${PORT}`);
  });

  const shutdown = () => {
    clearInterval(tickTimer);
    wss.close();
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
