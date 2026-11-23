import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { stripTypeScriptTypes } from 'node:module';
import { attachMultiplayer } from './multiplayer.mjs';

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/local', ['index.html', 'text/html; charset=utf-8']],
  ['/materials', ['materials.html', 'text/html; charset=utf-8']],
  ['/ui/material-editor.css', ['ui/material-editor.css', 'text/css; charset=utf-8']],
  ['/ui/material-editor.ts', ['ui/material-editor.ts', 'text/javascript; charset=utf-8']],
  ['/ui/topsy-material.ts', ['ui/topsy-material.ts', 'text/javascript; charset=utf-8']],
  ['/ui/pawn-bubbles.ts', ['ui/pawn-bubbles.ts', 'text/javascript; charset=utf-8']],
  ['/ui/styles.css', ['ui/styles.css', 'text/css; charset=utf-8']],
  ['/ui/app.ts', ['ui/app.ts', 'text/javascript; charset=utf-8']],
  ['/ui/lobby.ts', ['ui/lobby.ts', 'text/javascript; charset=utf-8']],
  ['/ui/board-drag.ts', ['ui/board-drag.ts', 'text/javascript; charset=utf-8']],
  ['/ui/board-scene.ts', ['ui/board-scene.ts', 'text/javascript; charset=utf-8']],
  ['/ui/board-meshes.ts', ['ui/board-meshes.ts', 'text/javascript; charset=utf-8']],
  ['/ui/king-shatter.ts', ['ui/king-shatter.ts', 'text/javascript; charset=utf-8']],
]);

export function createGameServer() {
  const server = createServer(serveAsset);
  attachMultiplayer(server);
  return server;
}

function serveAsset(request, response) {
  const path = request.url?.split('?')[0] ?? '';
  const engineModule = /^\/src\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.ts$/.test(path);
  const asset = engineModule ? [path.slice(1), 'text/javascript; charset=utf-8'] : assets.get(path);
  if (!asset || !['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(404).end();
    return;
  }
  try {
    const [filename, contentType] = asset;
    const source = readFileSync(new URL(filename, import.meta.url), 'utf8');
    const body = filename.endsWith('.ts') ? stripTypeScriptTypes(source) : source;
    response.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'no-store' });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch (error) {
    if (error.code === 'ENOENT') {
      response.writeHead(404).end();
      return;
    }
    console.error(error);
    response.writeHead(500).end('Unable to load the local preview.');
  }
}

if (import.meta.main) {
  const server = createGameServer();
  const host = process.env.HOST ?? '127.0.0.1';
  server.listen(Number(process.env.PORT ?? 4173), host, () => {
    console.log('Random Chess is listening on ' + host + ':' + server.address().port);
  });
}
