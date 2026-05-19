import { WebSocketServer, WebSocket } from 'ws';
import { IncomingMessage, Server as HttpServer } from 'http';
import { createRoom, getRoom, getRoomByWs, closeRoom } from './rooms.js';

function send(ws: WebSocket, data: object) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
}

export function buildUrls(code: string) {
  const host = process.env.ROOTCHAT_HOST || 'localhost';
  const sshPort = process.env.SSH_PORT || '2222';
  const httpPort = process.env.PORT || '3000';
  const isLocal = host === 'localhost';

  const sshUrl = isLocal
    ? `ssh://${code}@${host}:${sshPort}`
    : `ssh://${code}@${host}`;
  const sshCmd = isLocal
    ? `ssh ${code}@${host} -p ${sshPort}`
    : `ssh ${code}@${host}`;
  const link = isLocal
    ? `http://${host}:${httpPort}/room/${code}`
    : `https://${host}/room/${code}`;

  return { sshUrl, sshCmd, link };
}

export function setupWsServer(httpServer: HttpServer) {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  wss.on('connection', (ws: WebSocket, _req: IncomingMessage) => {
    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try { msg = JSON.parse(raw.toString()) as Record<string, unknown>; }
      catch { return; }

      const { type } = msg;

      if (type === 'ROOM_CREATE') {
        const username = String(msg.username || 'host');
        const room = createRoom(ws, username);
        send(ws, { type: 'ROOM_CREATED', roomCode: room.code, ...buildUrls(room.code) });
        return;
      }

      const room = getRoomByWs(ws);
      if (!room) return;

      if (type === 'ROOM_ACCEPT' && room.onGuestDecision) {
        room.state = 'active';
        room.onGuestDecision(true);
        room.onGuestDecision = undefined;
      }

      if (type === 'ROOM_REJECT' && room.onGuestDecision) {
        room.onGuestDecision(false);
        room.onGuestDecision = undefined;
      }

      if (type === 'MSG' && room.state === 'active' && room.guest) {
        const content = String(msg.content || '').slice(0, 500);
        // strip ANSI to prevent injection
        const safe = content.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '');
        room.guest.printMessage(room.hostUsername, safe, Date.now());
      }

      if (type === 'ROOM_CLOSE') {
        room.guest?.close('host ended the session');
        closeRoom(room.code);
      }
    });

    ws.on('close', () => {
      const room = getRoomByWs(ws);
      if (room) {
        room.guest?.close('host disconnected');
        closeRoom(room.code);
      }
    });
  });
}
