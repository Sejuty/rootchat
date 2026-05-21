// @ts-ignore — Wrangler bundles this as a text module via [[rules]] in wrangler.toml
import TEMPLATE from '../../web/index.html';
import { RoomDO } from './RoomDO.js';
export { RoomDO };

interface Env {
  ROOM_DO: DurableObjectNamespace;
}

const ROOM_CODE_RE = /^\/room\/([A-Fa-f0-9]{6})$/;

function getRoomStub(env: Env, code: string): DurableObjectStub {
  return env.ROOM_DO.get(env.ROOM_DO.idFromName(code.toUpperCase()));
}

function doRequest(stub: DurableObjectStub, method: string, body?: unknown): Promise<Response> {
  return stub.fetch(new Request('http://do/', {
    method,
    ...(body !== undefined ? {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    } : {}),
  }));
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { method, url } = request;
    const { pathname } = new URL(url);
    const codeMatch = pathname.match(ROOM_CODE_RE);

    // POST /room  — register a new room
    if (method === 'POST' && pathname === '/room') {
      const { code, tunnelHost, hostUsername } = await request.json() as Record<string, string>;
      if (!code || !tunnelHost || !hostUsername) {
        return new Response('Missing fields', { status: 400 });
      }
      const stub = getRoomStub(env, code);
      await doRequest(stub, 'PUT', { code: code.toUpperCase(), tunnelHost, hostUsername, createdAt: Date.now() });
      return Response.json({ ok: true });
    }

    // DELETE /room/:code  — cleanup on host exit
    if (method === 'DELETE' && codeMatch) {
      const stub = getRoomStub(env, codeMatch[1]);
      await doRequest(stub, 'DELETE');
      return new Response('ok');
    }

    // GET /room/:code  — landing page with substituted SSH details
    if (method === 'GET' && codeMatch) {
      const code = codeMatch[1].toUpperCase();
      const stub = getRoomStub(env, code);
      const res  = await doRequest(stub, 'GET');
      let html: string = TEMPLATE;

      if (res.status === 404) {
        html = applyTemplate(html, { code, hostUsername: 'Host', sshCmd: '', sshUrl: '#', active: false });
      } else {
        const data = await res.json() as { tunnelHost: string; hostUsername: string };
        const [host, port] = data.tunnelHost.includes(':') ? data.tunnelHost.split(':') : [data.tunnelHost, '22'];
        const portFlag = port === '22' ? '' : ` -p ${port}`;
        html = applyTemplate(html, {
          code,
          hostUsername: data.hostUsername,
          sshCmd: `ssh${portFlag} ${code}@${host}`,
          sshUrl: `ssh://${code}@${host}${port !== '22' ? `:${port}` : ''}`,
          active: true,
        });
      }

      return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }

    if (method === 'GET' && pathname === '/') {
      return new Response('RootChat', { headers: { 'Content-Type': 'text/plain' } });
    }

    return new Response('Not Found', { status: 404 });
  },
};

function applyTemplate(
  html: string,
  { code, hostUsername, sshCmd, sshUrl, active }: {
    code: string; hostUsername: string; sshCmd: string; sshUrl: string; active: boolean;
  },
): string {
  return html
    .replace(/__ROOM_CODE__/g,    code)
    .replace(/__HOST_NAME__/g,    hostUsername)
    .replace(/__SSH_CMD__/g,      sshCmd)
    .replace(/__SSH_URL__/g,      sshUrl)
    .replace(/__SESSION_ACTIVE__/g, String(active));
}
