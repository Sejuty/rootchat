import readline from 'readline';

const R   = '\x1b[0m';
const B   = '\x1b[1m';
const GRN = '\x1b[32m';
const CYN = '\x1b[36m';
const GRY = '\x1b[90m';
const RED = '\x1b[31m';
const WHT = '\x1b[97m';

export const BANNER = `
${GRY}╔════════════════════════════════════════╗${R}
${GRY}║${R}  ${B}${WHT}RootChat${R}                               ${GRY}║${R}
${GRY}╚════════════════════════════════════════╝${R}
`;

function padTime(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
}

export function formatMsg(from: string, content: string, ts: number): string {
  return `${GRY}[${padTime(ts)}]${R} ${CYN}${from.padEnd(10)}${R}  ${content}`;
}

export interface ChatUI {
  printMessage(from: string, content: string, ts: number): void;
  printSystem(text: string): void;
  onLine(handler: (line: string) => void): void;
  question(prompt: string): Promise<string>;
  close(): void;
}

export function createChatUI(username: string): ChatUI {
  const prompt = `${GRY}${username}${R} ${GRY}▶${R} `;

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt,
    terminal: true,
  });

  rl.prompt();

  const printMessage = (from: string, content: string, ts: number) => {
    process.stdout.write('\r\x1b[K'); // clear current line
    console.log(formatMsg(from, content, ts));
    rl.prompt(true);
  };

  const printSystem = (text: string) => {
    process.stdout.write('\r\x1b[K');
    console.log(`${GRY}${text}${R}`);
    rl.prompt(true);
  };

  const onLine = (handler: (line: string) => void) => {
    rl.on('line', (input) => {
      const content = input.trim();
      if (content) handler(content);
      rl.prompt();
    });
  };

  const question = (text: string): Promise<string> =>
    new Promise((resolve) => rl.question(text, resolve));

  const close = () => rl.close();

  return { printMessage, printSystem, onLine, question, close };
}
