const WORKER = process.env.ROOTCHAT_WORKER ?? 'https://rootchat.workers.dev';

export interface RoomLinks {
  link: string;
  sshCmd: string;
  sshUrl: string;
}

export async function registerRoom(
  code: string,
  tunnelHost: string,
  hostUsername: string,
): Promise<RoomLinks> {
  const res = await fetch(`${WORKER}/room`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, tunnelHost, hostUsername }),
  });
  if (!res.ok) throw new Error(`Worker rejected room registration: HTTP ${res.status}`);

  // tunnelHost may be "host:port" (ngrok) or plain "host" (named tunnel, port 22)
  const [host, port] = tunnelHost.includes(':') ? tunnelHost.split(':') : [tunnelHost, '22'];
  const portFlag = port === '22' ? '' : ` -p ${port}`;
  return {
    link:   `${WORKER}/room/${code}`,
    sshCmd: `ssh${portFlag} ${code}@${host}`,
    sshUrl: `ssh://${code}@${host}${port !== '22' ? `:${port}` : ''}`,
  };
}

export async function unregisterRoom(code: string): Promise<void> {
  try {
    await fetch(`${WORKER}/room/${code}`, { method: 'DELETE' });
  } catch {
    // best-effort cleanup
  }
}
