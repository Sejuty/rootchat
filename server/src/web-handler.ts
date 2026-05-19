import express, { Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { getRoom } from './rooms.js';
import { buildUrls } from './ws-handler.js';

export function setupWebServer() {
  const app = express();

  app.get('/room/:code', (req: Request, res: Response) => {
    const code = req.params.code.toUpperCase();
    const room = getRoom(code);

    const templatePath = path.join(process.cwd(), '..', 'web', 'index.html');
    let html = fs.readFileSync(templatePath, 'utf8');

    if (room && room.state === 'waiting') {
      const { sshUrl, sshCmd } = buildUrls(code);
      html = html
        .replace(/__SSH_URL__/g, sshUrl)
        .replace(/__SSH_CMD__/g, sshCmd)
        .replace(/__HOST_NAME__/g, room.hostUsername)
        .replace(/__ROOM_CODE__/g, code)
        .replace(/__SESSION_ACTIVE__/g, 'true');
    } else {
      html = html
        .replace(/__SSH_URL__/g, '#')
        .replace(/__SSH_CMD__/g, '')
        .replace(/__HOST_NAME__/g, 'someone')
        .replace(/__ROOM_CODE__/g, code)
        .replace(/__SESSION_ACTIVE__/g, 'false');
    }

    res.send(html);
  });

  app.get('/', (_req: Request, res: Response) => {
    res.send(`
      <!DOCTYPE html><html><body style="background:#0d1117;color:#e6edf3;font-family:monospace;padding:40px">
      <h2>RootChat</h2><p>Share a room link to start chatting.</p>
      </body></html>
    `);
  });

  return app;
}
