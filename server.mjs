import { readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { stripTypeScriptTypes } from 'node:module';
import { gzipSync } from 'node:zlib';
import { attachMultiplayer } from './multiplayer.mjs';

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/local', ['index.html', 'text/html; charset=utf-8']],
  ['/materials', ['materials.html', 'text/html; charset=utf-8']],
  ['/models', ['models.html', 'text/html; charset=utf-8']],
  ['/ui/model-inspector.ts', ['ui/model-inspector.ts', 'text/javascript; charset=utf-8']],
  ['/ui/material-editor.css', ['ui/material-editor.css', 'text/css; charset=utf-8']],
  ['/ui/material-editor.ts', ['ui/material-editor.ts', 'text/javascript; charset=utf-8']],
  ['/ui/topsy-material.ts', ['ui/topsy-material.ts', 'text/javascript; charset=utf-8']],
  ['/ui/pawn-bubbles.ts', ['ui/pawn-bubbles.ts', 'text/javascript; charset=utf-8']],
  ['/ui/styles.css', ['ui/styles.css', 'text/css; charset=utf-8']],
  ['/ui/app.ts', ['ui/app.ts', 'text/javascript; charset=utf-8']],
  ['/ui/illustrations.ts', ['ui/illustrations.ts', 'text/javascript; charset=utf-8']],
  ['/ui/piece-names.ts', ['ui/piece-names.ts', 'text/javascript; charset=utf-8']],
  ['/ui/piece-profile.ts', ['ui/piece-profile.ts', 'text/javascript; charset=utf-8']],
  ['/ui/chessdle.ts', ['ui/chessdle.ts', 'text/javascript; charset=utf-8']],
  ['/ui/lobby.ts', ['ui/lobby.ts', 'text/javascript; charset=utf-8']],
  ['/ui/board-drag.ts', ['ui/board-drag.ts', 'text/javascript; charset=utf-8']],
  ['/ui/board-scene.ts', ['ui/board-scene.ts', 'text/javascript; charset=utf-8']],
  ['/ui/board-meshes.ts', ['ui/board-meshes.ts', 'text/javascript; charset=utf-8']],
  ['/ui/king-shatter.ts', ['ui/king-shatter.ts', 'text/javascript; charset=utf-8']],
  ['/ui/knight-motion.ts', ['ui/knight-motion.ts', 'text/javascript; charset=utf-8']],
  ['/ui/ultimatum-motion.ts', ['ui/ultimatum-motion.ts', 'text/javascript; charset=utf-8']],
  ['/ui/trenchcoat-motion.ts', ['ui/trenchcoat-motion.ts', 'text/javascript; charset=utf-8']],
  ['/ui/stars-motion.ts', ['ui/stars-motion.ts', 'text/javascript; charset=utf-8']],
  ['/ui/wrap-motion.ts', ['ui/wrap-motion.ts', 'text/javascript; charset=utf-8']],
]);

export function createGameServer({ basePath = '' } = {}) {
  const prefix = basePath.replace(/\/$/, '');
  if (!/^(?:\/[a-zA-Z0-9_-]+)*$/.test(prefix)) {
    throw new Error('BASE_PATH must be empty or a path such as /random-chess');
  }
  const server = createServer((request, response) => {
    const url = request.url ?? '';
    const [path] = url.split('?', 1);
    if (!['GET', 'HEAD'].includes(request.method)) {
      response.writeHead(404).end();
    } else if (prefix && path === prefix) {
      const query = url.slice(path.length);
      response.writeHead(308, { Location: prefix + '/' + query }).end();
    } else if (path.startsWith(prefix + '/')) {
      serveAsset(request, response, path.slice(prefix.length));
    } else {
      response.writeHead(404).end();
    }
  });
  attachMultiplayer(server, prefix);
  return server;
}

const modelPath = '/src/models/chess-models.ts';
let cachedModels;

function serveModels(request, response, contentType) {
  const file = new URL('.' + modelPath, import.meta.url);
  const { mtimeMs, size } = statSync(file);
  if (cachedModels?.mtimeMs !== mtimeMs || cachedModels?.size !== size) {
    const source = Buffer.from(stripTypeScriptTypes(readFileSync(file, 'utf8')));
    cachedModels = { mtimeMs, size, source, gzip: gzipSync(source) };
  }
  const accepted = request.headers['accept-encoding'] ?? '';
  const gzip = accepted.split(',').some(value => {
    const [name, ...parameters] = value.trim().toLowerCase().split(';');
    return name.trim() === 'gzip' && !parameters.some(part => /^\s*q\s*=\s*0(?:\.0*)?\s*$/.test(part));
  });
  const body = gzip ? cachedModels.gzip : cachedModels.source;
  response.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    Vary: 'Accept-Encoding',
    ...(gzip && { 'Content-Encoding': 'gzip' }),
  });
  response.end(request.method === 'HEAD' ? undefined : body);
}

function serveAsset(request, response, path) {
  const engineModule = /^\/src\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.ts$/.test(path);
  const asset = engineModule ? [path.slice(1), 'text/javascript; charset=utf-8'] : assets.get(path);
  if (!asset) {
    response.writeHead(404).end();
    return;
  }
  try {
    const [filename, contentType] = asset;
    if (path === modelPath) return serveModels(request, response, contentType);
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
  const server = createGameServer({ basePath: process.env.BASE_PATH });
  const host = process.env.HOST ?? '127.0.0.1';
  server.listen(Number(process.env.PORT ?? 4173), host, () => {
    console.log('Random Chess is listening on ' + host + ':' + server.address().port);
  });
}
