import readline from 'readline';
import crypto from 'crypto';
import { createChatUI, BANNER } from './chat-ui.js';
import {
  createLocalSshServer,
  registerRoom,
  unregisterRoom,
  sendToGuest,
  closeGuestChannel,
} from './local-server.js';
import { startTunnel, stopTunnel } from './tunnel.js';
import { registerRoom as registerWithWorker, unregisterRoom as unregisterWithWorker } from './signaling.js';

const R   = '\x1b[0m';
const B   = '\x1b[1m';
const GRN = '\x1b[32m';
const CYN = '\x1b[36m';
const GRY = '\x1b[90m';
const RED = '\x1b[31m';
const YLW = '\x1b[33m';

const SSH_PORT = Number(process.env.SSH_PORT) || 2222;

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
  process.stdout.write('\x1b]0;RootChat\x07');
  console.log(BANNER);

  const username = await getUsername();
  const code     = crypto.randomBytes(3).toString('hex').toUpperCase();

  let ui: ReturnType<typeof createChatUI> | null = null;
  // Track whether a join is currently being decided so concurrent requests are queued
  let joinInProgress = false;

  // Register room in local Map BEFORE SSH server starts accepting connections
  registerRoom(code, {
    hostUsername: username,

    async onJoinRequest(guestName: string): Promise<boolean> {
      // Reject new guests while host is deciding on a previous one, or chat is active
      if (joinInProgress || ui) {
        return false;
      }
      joinInProgress = true;
      try {
        return await new Promise<boolean>((resolve) => {
          process.stdout.write(
            `\n  ${YLW}▶ ${guestName} wants to join.${R}  Accept? ${B}[Y/n]${R} `,
          );
          const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
          rl.once('line', (answer) => {
            rl.close();
            if (answer.toLowerCase() === 'n') {
              console.log(`\n  ${GRY}Rejected. Waiting for someone else...${R}\n`);
              resolve(false);
            } else {
              console.log(`\n  ${GRN}✓ ${guestName} joined.${R}\n`);
              ui = createChatUI(username);
              ui.onLine((content) => {
                const safe = content.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '');
                sendToGuest(code, username, safe, Date.now());
                ui!.printMessage(username, safe, Date.now());
              });
              resolve(true);
            }
          });
        });
      } finally {
        joinInProgress = false;
      }
    },

    onMessage(from: string, content: string, ts: number) {
      ui?.printMessage(from, content, ts);
    },

    onGuestLeft() {
      ui?.printSystem('Guest left the chat.');
      ui?.close();
      ui = null;
      void cleanup();
    },
  });

  console.log(`\n  ${GRY}Starting local SSH server on :${SSH_PORT}...${R}`);
  await createLocalSshServer(SSH_PORT);

  console.log(`  ${GRY}Starting tunnel (this may take a few seconds)...${R}`);
  let tunnelHost: string;
  try {
    tunnelHost = await startTunnel(SSH_PORT);
  } catch (err: any) {
    unregisterRoom(code);
    console.error(`\n  ${RED}Tunnel error: ${err.message}${R}\n`);
    process.exit(1);
  }

  const { link, sshCmd } = await registerWithWorker(code, tunnelHost!, username);

  console.log(`\n  ${GRY}Room   ${R}${B}${code}${R}`);
  console.log(`  ${GRY}Link   ${R}${CYN}${link}${R}`);
  console.log(`  ${GRY}SSH    ${R}${GRY}${sshCmd}${R}`);
  console.log(`\n  ${GRY}Waiting for someone to join...${R}\n`);

  let cleaned = false;
  async function cleanup() {
    if (cleaned) return;
    cleaned = true;
    closeGuestChannel(code, 'session ended');
    unregisterRoom(code);
    await unregisterWithWorker(code);
    stopTunnel();
    console.log(`\n  ${GRY}Session ended.${R}`);
  }

  process.on('SIGINT', async () => {
    await cleanup();
    process.exit(0);
  });
}

process.on('uncaughtException', (e) => { console.error('[UNCAUGHT]', e); });
process.on('unhandledRejection', (e) => { console.error('[UNHANDLED]', e); });

const cmd = process.argv[2];
if (cmd === 'create') {
  create().catch((err) => { console.error(RED + err.message + R); process.exit(1); });
} else {
  console.log(`${BANNER}\n  Usage: rootchat create\n`);
}
