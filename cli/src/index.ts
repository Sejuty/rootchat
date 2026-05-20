import WebSocket from 'ws';
import readline from 'readline';
import { createChatUI, BANNER, formatMsg } from './chat-ui.js';

const R   = '\x1b[0m';
const B   = '\x1b[1m';
const GRN = '\x1b[32m';
const CYN = '\x1b[36m';
const GRY = '\x1b[90m';
const RED = '\x1b[31m';
const YLW = '\x1b[33m';

const SERVER = process.env.ROOTCHAT_SERVER || 'ws://localhost:3000/ws';

function getUsername(): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(`${GRY}your name:${R} `, (name) => {
      rl.close();
      resolve((name.trim() || 'anonymous').slice(0, 20));
    });
  });
}

async function create() {
  process.stdout.write('\x1b]0;RootChat\x07'); // set terminal tab title
  console.log(BANNER);

  const username = await getUsername();
  const ws = new WebSocket(SERVER);

  await new Promise<void>((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });

  // Keep connection alive through Railway's 60s idle timeout
  const heartbeat = setInterval(() => {
    if (ws.readyState === WebSocket.OPEN) ws.ping();
  }, 30_000);

  ws.send(JSON.stringify({ type: 'ROOM_CREATE', username }));

  // Wait for ROOM_CREATED
  const roomInfo = await new Promise<{ roomCode: string; link: string; sshCmd: string; sshUrl: string }>(
    (resolve, reject) => {
      ws.once('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'ROOM_CREATED') resolve(msg);
        else reject(new Error('Unexpected server response'));
      });
    },
  );

  const { roomCode, link, sshCmd } = roomInfo;

  console.log(`  ${GRY}Room   ${R}${B}${roomCode}${R}`);
  console.log(`  ${GRY}Link   ${R}${CYN}${link}${R}`);
  console.log(`  ${GRY}SSH    ${R}${GRY}${sshCmd}${R}`);
  console.log(`\n  ${GRY}Waiting for someone to join...${R}\n`);

  let ui: ReturnType<typeof createChatUI> | null = null;

  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());

    if (msg.type === 'JOIN_REQUEST') {
      const { username: guestName } = msg;

      if (ui) {
        // Already in chat — reject silently
        ws.send(JSON.stringify({ type: 'ROOM_REJECT' }));
        return;
      }

      // Show accept/reject prompt
      process.stdout.write(
        `\n  ${YLW}▶ ${guestName} wants to join.${R}  Accept? ${B}[Y/n]${R} `,
      );

      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      rl.once('line', (answer) => {
        rl.close();
        if (answer.toLowerCase() === 'n') {
          ws.send(JSON.stringify({ type: 'ROOM_REJECT' }));
          console.log(`\n  ${GRY}Rejected. Waiting for someone else...${R}\n`);
        } else {
          ws.send(JSON.stringify({ type: 'ROOM_ACCEPT' }));

          // Enter chat mode
          console.log(`\n  ${GRN}✓ ${guestName} joined.${R}\n`);
          ui = createChatUI(username);

          ui.onLine((content) => {
            const safe = content.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '');
            ws.send(JSON.stringify({ type: 'MSG', content: safe }));
            // Echo own message
            ui!.printMessage(username, safe, Date.now());
          });
        }
      });
    }

    if (msg.type === 'MSG' && ui) {
      ui.printMessage(msg.from, msg.content, msg.ts);
    }

    if (msg.type === 'GUEST_JOINED' && ui) {
      // already handled above
    }

    if (msg.type === 'GUEST_LEFT' && ui) {
      ui.printSystem(`${msg.username} left the chat.`);
      ui.close();
      ui = null;
      ws.send(JSON.stringify({ type: 'ROOM_CLOSE' }));
      console.log(`\n  ${GRY}Session ended.${R}`);
      ws.close();
      process.exit(0);
    }
  });

  ws.on('close', () => {
    clearInterval(heartbeat);
    console.log(`\n${GRY}[disconnected from server]${R}`);
    process.exit(0);
  });

  // Ctrl-C → clean close
  process.on('SIGINT', () => {
    clearInterval(heartbeat);
    ws.send(JSON.stringify({ type: 'ROOM_CLOSE' }));
    ws.close();
    console.log('\n');
    process.exit(0);
  });
}

const cmd = process.argv[2];
if (cmd === 'create') {
  create().catch((err) => { console.error(RED + err.message + R); process.exit(1); });
} else {
  console.log(`${BANNER}\n  Usage: rootchat create\n`);
}
