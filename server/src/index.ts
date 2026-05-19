import http from 'http';
import { setupWebServer } from './web-handler.js';
import { setupWsServer } from './ws-handler.js';
import { setupSshServer } from './ssh-handler.js';

const HTTP_PORT = parseInt(process.env.PORT  || '3000', 10);
const SSH_PORT  = parseInt(process.env.SSH_PORT || '2222', 10);

const app        = setupWebServer();
const httpServer = http.createServer(app);

setupWsServer(httpServer);

const sshServer = setupSshServer();

httpServer.listen(HTTP_PORT, () =>
  console.log(`HTTP + WS  → http://localhost:${HTTP_PORT}`),
);

sshServer.listen(SSH_PORT, () =>
  console.log(`SSH server → localhost:${SSH_PORT}`),
);

process.on('SIGTERM', () => {
  httpServer.close();
  sshServer.close();
});
