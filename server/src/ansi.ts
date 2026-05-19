export const R  = '\x1b[0m';
export const B  = '\x1b[1m';
export const DIM = '\x1b[2m';
export const GRN = '\x1b[32m';
export const CYN = '\x1b[36m';
export const YLW = '\x1b[33m';
export const RED = '\x1b[31m';
export const GRY = '\x1b[90m';
export const WHT = '\x1b[97m';
export const MGN = '\x1b[35m';

export const CLEAR_LINE  = '\x1b[2K\r';
export const CLEAR_SCREEN = '\x1b[2J\x1b[H';

export function padTime(ts: number): string {
  const d = new Date(ts);
  const h = String(d.getHours()).padStart(2, '0');
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

export function formatMsg(from: string, content: string, ts: number): string {
  return `${GRY}[${padTime(ts)}]${R} ${CYN}${from.padEnd(10)}${R}  ${content}`;
}

export const BANNER = `\r
${GRY}╔════════════════════════════════════════╗${R}\r
${GRY}║${R}  ${B}${WHT}RootChat${R}                               ${GRY}║${R}\r
${GRY}╚════════════════════════════════════════╝${R}\r
`;
