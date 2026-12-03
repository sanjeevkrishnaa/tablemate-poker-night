import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { assets } from './assets.mjs';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
const siteAssets = Object.fromEntries(await Promise.all(Object.entries(assets).map(async ([route, [file, type]]) =>
  [route, { body: await read(file), type }]
)));
const worker = 'const siteAssets = ' + JSON.stringify(siteAssets) + ';\n' +
  await read('server/api.mjs') + '\n' + await read('server/worker.mjs');

await mkdir(new URL('dist/server/', root), { recursive: true });
await mkdir(new URL('dist/.openai/', root), { recursive: true });
await writeFile(new URL('dist/server/index.js', root), worker);
await copyFile(new URL('.openai/hosting.json', root), new URL('dist/.openai/hosting.json', root));
