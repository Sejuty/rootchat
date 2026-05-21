import { spawn, ChildProcess } from 'child_process';

let proc: ChildProcess | null = null;

// Set ROOTCHAT_TUNNEL_HOST=host:port to skip auto-tunnelling (e.g. named cloudflared tunnel).
export async function startTunnel(port: number): Promise<string> {
  if (process.env.ROOTCHAT_TUNNEL_HOST) {
    return process.env.ROOTCHAT_TUNNEL_HOST;
  }
  return spawnBore(port);
}

function spawnBore(port: number): Promise<string> {
  return new Promise((resolve, reject) => {
    proc = spawn('bore', ['local', String(port), '--to', 'bore.pub'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const deadline = setTimeout(() => {
      reject(new Error('bore did not report a hostname within 30s'));
    }, 30_000);

    const onChunk = (chunk: Buffer) => {
      const text = chunk.toString();
      // bore prints: "... Listening at bore.pub:PORT"
      const m = text.match(/bore\.pub:(\d+)/);
      if (m) {
        clearTimeout(deadline);
        resolve(`bore.pub:${m[1]}`);
      }
    };

    proc.stdout?.on('data', onChunk);
    proc.stderr?.on('data', onChunk);

    proc.on('error', (err: NodeJS.ErrnoException) => {
      clearTimeout(deadline);
      if (err.code === 'ENOENT') {
        reject(new Error(
          'bore not found.\n\n' +
          '  Install:  brew install bore-cli\n\n' +
          '  Or set ROOTCHAT_TUNNEL_HOST=host:port to use a pre-configured tunnel.',
        ));
      } else {
        reject(err);
      }
    });

    proc.on('exit', (code) => {
      if (code !== 0 && code !== null) {
        clearTimeout(deadline);
        reject(new Error(`bore exited with code ${code}`));
      }
    });
  });
}

export function stopTunnel(): void {
  proc?.kill();
  proc = null;
}
