import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { unlink, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import publishedModels from '../../src/models/chess-models.ts';
import { pieceHeadCut, pieceMeshes } from '../../ui/board-meshes.ts';

const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, 'chess-models.blend');
const generated = join(here, '../../src/models/chess-models.ts');
const [action = 'check', ...models] = process.argv.slice(2);
if (!['init', 'open', 'check', 'render', 'publish'].includes(action)) {
  throw new Error('Use init, open, check, render, or publish.');
}
if (['init', 'open'].includes(action) && models.length) throw new Error('This command takes no model names.');
if (action === 'init' && existsSync(source)) throw new Error('The Blender source already exists.');
if (action !== 'init' && !existsSync(source)) throw new Error('Run init to create chess-models.blend.');
const localBlender = join(homedir(), 'Documents/blender/blender.exe');
const blender = process.env.BLENDER_EXE || (existsSync(localBlender) ? localBlender : 'blender');

let seed;
try {
  if (action === 'init') {
    seed = join(tmpdir(), 'random-chess-blender-' + randomUUID() + '.json');
    const meshes = pieceMeshes();
    const { bishopRecess, ...pieces } = meshes;
    const data = Object.fromEntries(Object.entries(pieces).map(([name, vertices]) => [
      name, Object.hasOwn(publishedModels, name) ? publishedModels[name] : {
        vertices, headCut: pieceHeadCut(name), ...(name === 'bishop' && { recess: bishopRecess }),
      },
    ]));
    await writeFile(seed, JSON.stringify(data), { flag: 'wx' });
  }
  const args = action === 'open' ? [source] : [
    '--background', '--factory-startup', '--python-exit-code', '1',
    '--python', join(here, 'pipeline.py'), '--', action, source, generated, ...(seed ? [seed] : models),
  ];
  const child = spawn(blender, args, { stdio: 'inherit', windowsHide: action !== 'open' });
  await new Promise((resolve, reject) => {
    child.on('error', error => reject(new Error('Could not start Blender. Set BLENDER_EXE to its executable path.', { cause: error })));
    child.on('exit', (code, signal) => code === 0 ? resolve() : reject(new Error('Blender exited with ' + (signal ?? code))));
  });
} finally {
  if (seed) await unlink(seed).catch(error => { if (error.code !== 'ENOENT') throw error; });
}
