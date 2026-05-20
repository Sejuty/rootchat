import { Server as SshServer, Connection, Session, ServerChannel } from 'ssh2';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getRoom, closeRoom, GuestChannel } from './rooms.js';
import { R, B, GRN, CYN, GRY, RED, YLW, CLEAR_LINE, BANNER, formatMsg } from './ansi.js';

function getHostKey(): string {
  // In production (Fly.io), set SSH_HOST_KEY secret so the key survives restarts.
  if (process.env.SSH_HOST_KEY) return process.env.SSH_HOST_KEY;

  const keyPath = path.join(process.cwd(), '.ssh_host_key');
  if (fs.existsSync(keyPath)) return fs.readFileSync(keyPath, 'utf8');

  const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
    publicKeyEncoding:  { type: 'pkcs1', format: 'pem' },
  });
  fs.writeFileSync(keyPath, privateKey as string, { mode: 0o600 });
  console.log('Generated SSH host key → set as fly secret: fly secrets set SSH_HOST_KEY="$(cat .ssh_host_key)"');
  return privateKey as string;
}

// Read one line from the SSH stream, echoing printable chars back.
function readLine(stream: ServerChannel, promptText: string): Promise<string> {
  return new Promise((resolve) => {
    let buf = '';
    stream.write(promptText);

    const onData = (data: Buffer) => {
      for (let i = 0; i < data.length; i++) {
        const b = data[i];
        if (b === 0x03) { // Ctrl-C
          stream.write('\r\n');
          stream.exit(0);
          stream.close();
          stream.removeListener('data', onData);
          resolve('');
          return;
        } else if (b === 0x0d || b === 0x0a) { // Enter
          stream.write('\r\n');
          stream.removeListener('data', onData);
          resolve(buf.trim());
          return;
        } else if (b === 0x7f || b === 0x08) { // Backspace
          if (buf.length > 0) { buf = buf.slice(0, -1); stream.write('\b \b'); }
        } else if (b >= 0x20 && b < 0x7f) { // Printable ASCII
          const ch = String.fromCharCode(b);
          buf += ch;
          stream.write(ch);
        }
      }
    };

    stream.on('data', onData);
  });
}

async function runChatSession(
  stream: ServerChannel,
  roomCode: string,
  guestName: string,
): Promise<void> {
  const room = getRoom(roomCode);
  if (!room) {
    stream.write(`\r\n${RED}Room ${roomCode} not found or already closed.${R}\r\n`);
    stream.exit(1);
    stream.close();
    return;
  }

  if (room.state !== 'waiting') {
    stream.write(`\r\n${RED}Room is already occupied.${R}\r\n`);
    stream.exit(1);
    stream.close();
    return;
  }

  room.state = 'pending';
  room.guestUsername = guestName;

  // Tell host someone wants to join
  const hostWs = room.hostWs;
  hostWs.send(JSON.stringify({ type: 'JOIN_REQUEST', username: guestName }));

  stream.write(`\r\n${GRY}Waiting for ${room.hostUsername} to accept...${R}\r\n`);

  // Wait for host decision
  const accepted = await new Promise<boolean>((resolve) => {
    room.onGuestDecision = resolve;

    // If host disconnects while waiting, reject
    hostWs.once('close', () => {
      if (room.onGuestDecision) {
        room.onGuestDecision = undefined;
        resolve(false);
      }
    });

    // Timeout after 2 minutes
    setTimeout(() => {
      if (room.onGuestDecision) {
        room.onGuestDecision = undefined;
        resolve(false);
      }
    }, 120_000);
  });

  if (!accepted) {
    stream.write(`\r\n${RED}${room.hostUsername} declined.${R}\r\n`);
    stream.exit(0);
    stream.close();
    if (room.state === 'pending') room.state = 'waiting';
    return;
  }

  // ── Accepted: enter live chat ──────────────────────────────────────────────
  const prompt = `${GRY}${guestName}${R} ${GRY}▶${R} `;
  let inputBuf = '';

  const printMessage: GuestChannel['printMessage'] = (from, content, ts) => {
    stream.write(CLEAR_LINE);
    stream.write(formatMsg(from, content, ts) + '\r\n');
    stream.write(prompt + inputBuf);
  };

  const close: GuestChannel['close'] = (reason) => {
    stream.write(`\r\n${GRY}[${reason}]${R}\r\n`);
    stream.exit(0);
    stream.close();
  };

  room.guest = { printMessage, close };

  // Notify host
  hostWs.send(JSON.stringify({ type: 'GUEST_JOINED', username: guestName }));

  // Draw welcome
  stream.write(BANNER);
  stream.write(`${GRN}✓ ${room.hostUsername} accepted.${R}\r\n\r\n`);
  stream.write(prompt);

  // Handle keypresses from guest
  stream.on('data', (data: Buffer) => {
    if (room.state === 'closed') return;

    for (let i = 0; i < data.length; i++) {
      const b = data[i];

      if (b === 0x03) { // Ctrl-C
        hostWs.send(JSON.stringify({ type: 'GUEST_LEFT', username: guestName }));
        room.guest = undefined;
        closeRoom(roomCode);
        stream.write('\r\n');
        stream.exit(0);
        stream.close();
        return;
      } else if (b === 0x0d || b === 0x0a) { // Enter
        const content = inputBuf.trim();
        inputBuf = '';
        stream.write(CLEAR_LINE);
        if (content) {
          // Strip ANSI from user input
          const safe = content.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '');
          // Echo own message back
          stream.write(formatMsg(guestName, safe, Date.now()) + '\r\n');
          // Send to host
          if (hostWs.readyState === 1 /* OPEN */) {
            hostWs.send(JSON.stringify({ type: 'MSG', from: guestName, content: safe, ts: Date.now() }));
          }
        }
        stream.write(prompt);
      } else if (b === 0x7f || b === 0x08) { // Backspace
        if (inputBuf.length > 0) {
          inputBuf = inputBuf.slice(0, -1);
          stream.write('\b \b');
        }
      } else if (b >= 0x20 && b < 0x7f) { // Printable
        inputBuf += String.fromCharCode(b);
        stream.write(String.fromCharCode(b));
      }
    }
  });

  stream.on('close', () => {
    if (room.state !== 'closed') {
      hostWs.send(JSON.stringify({ type: 'GUEST_LEFT', username: guestName }));
      room.guest = undefined;
      room.state = 'waiting';
    }
  });
}

export function setupSshServer(): SshServer {
  const hostKey = getHostKey();

  const server = new SshServer({ hostKeys: [hostKey] }, (client: Connection) => {
    let roomCode = '';

    client.on('authentication', (ctx) => {
      roomCode = ctx.username.toUpperCase();
      ctx.accept();
    });

    client.on('ready', () => {
      client.on('session', (accept) => {
        const session: Session = accept();

        // Reject exec / sftp — chat only
        session.on('exec',      (_a, reject) => reject?.());
        session.on('subsystem', (_a, reject) => reject?.());

        session.on('pty', (accept) => accept());

        session.on('shell', (accept) => {
          const stream: ServerChannel = accept();

          stream.write(BANNER);

          const room = getRoom(roomCode);
          if (!room) {
            stream.write(`${RED}Room "${roomCode}" not found or has ended.${R}\r\n`);
            stream.write(`${GRY}Ask the host to start a new session.${R}\r\n`);
            stream.exit(1);
            stream.close();
            return;
          }

          readLine(stream, `${GRY}your name:${R} `)
            .then((name) => {
              const guestName = (name || 'guest').slice(0, 20);
              return runChatSession(stream, roomCode, guestName);
            })
            .catch(() => {
              stream.exit(1);
              stream.close();
            });
        });
      });
    });

    client.on('error', () => { /* suppress noisy disconnect errors */ });
  });

  return server;
}
