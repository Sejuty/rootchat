import { Server as SshServer, Connection, Session, ServerChannel } from 'ssh2';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

const R          = '\x1b[0m';
const B          = '\x1b[1m';
const GRN        = '\x1b[32m';
const CYN        = '\x1b[36m';
const GRY        = '\x1b[90m';
const RED        = '\x1b[31m';
const WHT        = '\x1b[97m';
const CLEAR_LINE = '\x1b[2K\r';

const BANNER = `\r
${GRY}╔════════════════════════════════════════╗${R}\r
${GRY}║${R}  ${B}${WHT}RootChat${R}                               ${GRY}║${R}\r
${GRY}╚════════════════════════════════════════╝${R}\r
`;

function padTime(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function formatMsg(from: string, content: string, ts: number): string {
  return `${GRY}[${padTime(ts)}]${R} ${CYN}${from.padEnd(10)}${R}  ${content}`;
}

function getHostKey(): string {
  const dir = path.join(os.homedir(), '.rootchat');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { mode: 0o700 });
  const keyPath = path.join(dir, 'ssh_host_key');
  if (fs.existsSync(keyPath)) return fs.readFileSync(keyPath, 'utf8');
  const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
    publicKeyEncoding:  { type: 'pkcs1', format: 'pem' },
  });
  fs.writeFileSync(keyPath, privateKey as string, { mode: 0o600 });
  return privateKey as string;
}

function readLine(stream: ServerChannel, promptText: string): Promise<string> {
  return new Promise((resolve) => {
    let buf = '';
    stream.write(promptText);
    const onData = (data: Buffer) => {
      for (let i = 0; i < data.length; i++) {
        const b = data[i];
        if (b === 0x03) {
          stream.write('\r\n'); stream.exit(0); stream.close();
          stream.removeListener('data', onData); resolve(''); return;
        } else if (b === 0x0d || b === 0x0a) {
          stream.write('\r\n'); stream.removeListener('data', onData);
          resolve(buf.trim()); return;
        } else if (b === 0x7f || b === 0x08) {
          if (buf.length > 0) { buf = buf.slice(0, -1); stream.write('\b \b'); }
        } else if (b >= 0x20 && b < 0x7f) {
          const ch = String.fromCharCode(b); buf += ch; stream.write(ch);
        }
      }
    };
    stream.on('data', onData);
  });
}

export interface RoomCallbacks {
  hostUsername: string;
  onJoinRequest(guestName: string): Promise<boolean>;
  onMessage(from: string, content: string, ts: number): void;
  onGuestLeft(): void;
}

const rooms = new Map<string, RoomCallbacks>();
(rooms as any).__id = Math.random().toString(36).slice(2, 8);
console.log(`[ROOMS] module loaded pid=${process.pid} mapId=${(rooms as any).__id}`);
const guestChannels = new Map<string, {
  print(from: string, content: string, ts: number): void;
  close(reason: string): void;
}>();

export function registerRoom(code: string, callbacks: RoomCallbacks): void {
  const key = code.toUpperCase();
  rooms.set(key, callbacks);
  console.log(`[REGISTER] key="${key}" size=${rooms.size} mapId=${(rooms as any).__id} keys=[${[...rooms.keys()].join(',')}]`);
}

export function unregisterRoom(code: string): void {
  rooms.delete(code.toUpperCase());
  guestChannels.delete(code.toUpperCase());
}

export function sendToGuest(code: string, from: string, content: string, ts: number): void {
  guestChannels.get(code.toUpperCase())?.print(from, content, ts);
}

export function closeGuestChannel(code: string, reason: string): void {
  guestChannels.get(code.toUpperCase())?.close(reason);
  guestChannels.delete(code.toUpperCase());
}

async function runChatSession(
  stream: ServerChannel,
  roomCode: string,
  guestName: string,
): Promise<void> {
  const cb = rooms.get(roomCode);
  if (!cb) {
    stream.write(`\r\n${RED}Room ${roomCode} not found or already closed.${R}\r\n`);
    stream.exit(1); stream.close(); return;
  }

  stream.write(`\r\n${GRY}Waiting for ${cb.hostUsername} to accept...${R}\r\n`);

  const accepted = await cb.onJoinRequest(guestName);

  if (!accepted) {
    stream.write(`\r\n${RED}${cb.hostUsername} declined.${R}\r\n`);
    stream.exit(0); stream.close(); return;
  }

  const prompt = `${GRY}${guestName}${R} ${GRY}▶${R} `;
  let inputBuf = '';

  guestChannels.set(roomCode, {
    print: (from, content, ts) => {
      stream.write(CLEAR_LINE);
      stream.write(formatMsg(from, content, ts) + '\r\n');
      stream.write(prompt + inputBuf);
    },
    close: (reason) => {
      stream.write(`\r\n${GRY}[${reason}]${R}\r\n`);
      stream.exit(0); stream.close();
    },
  });

  stream.write(BANNER);
  stream.write(`${GRN}✓ ${cb.hostUsername} accepted.${R}\r\n\r\n`);
  stream.write(prompt);

  stream.on('data', (data: Buffer) => {
    for (let i = 0; i < data.length; i++) {
      const b = data[i];
      if (b === 0x03) {
        guestChannels.delete(roomCode);
        cb.onGuestLeft();
        stream.write('\r\n'); stream.exit(0); stream.close(); return;
      } else if (b === 0x0d || b === 0x0a) {
        const content = inputBuf.trim(); inputBuf = '';
        stream.write(CLEAR_LINE);
        if (content) {
          const safe = content.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '');
          stream.write(formatMsg(guestName, safe, Date.now()) + '\r\n');
          cb.onMessage(guestName, safe, Date.now());
        }
        stream.write(prompt);
      } else if (b === 0x7f || b === 0x08) {
        if (inputBuf.length > 0) { inputBuf = inputBuf.slice(0, -1); stream.write('\b \b'); }
      } else if (b >= 0x20 && b < 0x7f) {
        inputBuf += String.fromCharCode(b); stream.write(String.fromCharCode(b));
      }
    }
  });

  stream.on('close', () => {
    if (guestChannels.has(roomCode)) {
      guestChannels.delete(roomCode);
      cb.onGuestLeft();
    }
  });
}

export function createLocalSshServer(port: number): Promise<void> {
  const hostKey = getHostKey();

  const server = new SshServer({ hostKeys: [hostKey] }, (client: Connection) => {
    let roomCode = '';

    client.on('authentication', (ctx) => {
      roomCode = ctx.username.toUpperCase();
      console.log(`[AUTH] method=${ctx.method} rawUsername="${ctx.username}" roomCode="${roomCode}"`);
      ctx.accept();
    });

    client.on('ready', () => {
      client.on('session', (accept) => {
        const session: Session = accept();
        session.on('exec',      (_a, reject) => reject?.());
        session.on('subsystem', (_a, reject) => reject?.());
        session.on('pty', (accept) => accept());
        session.on('shell', (accept) => {
          const stream: ServerChannel = accept();
          console.log(`[SHELL] roomCode="${roomCode}" lookup=${rooms.has(roomCode) ? 'HIT' : 'MISS'} size=${rooms.size} mapId=${(rooms as any).__id} keys=[${[...rooms.keys()].join(',')}]`);
          stream.write(BANNER);
          const cb = rooms.get(roomCode);
          if (!cb) {
            stream.write(`${RED}Room "${roomCode}" not found or has ended.${R}\r\n`);
            stream.write(`${GRY}Ask the host to start a new session.${R}\r\n`);
            stream.exit(1); stream.close(); return;
          }
          readLine(stream, `${GRY}your name:${R} `)
            .then((name) => runChatSession(stream, roomCode, (name || 'guest').slice(0, 20)))
            .catch(() => { stream.exit(1); stream.close(); });
        });
      });
    });

    client.on('error', () => {});
  });

  return new Promise((resolve, reject) => {
    server.listen(port, '127.0.0.1', () => resolve());
    server.on('error', reject);
  });
}
