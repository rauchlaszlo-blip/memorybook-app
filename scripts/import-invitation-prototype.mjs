// Import the exact user's Sites prototype. Reads JSON literals, never executes its JS.
import {readFileSync, writeFileSync, mkdirSync, copyFileSync} from 'node:fs';
import {resolve, join, basename} from 'node:path';
import {createHash} from 'node:crypto';

const [sourceDirectory, sourceCommit] = process.argv.slice(2);
if (!sourceDirectory || !/^[a-f0-9]{40}$/.test(sourceCommit || '')) throw new Error('Provide prototype dist directory and verified source commit');
const source = readFileSync(join(sourceDirectory, 'editor.js'), 'utf8');
const arrays = [...source.matchAll(/(?:const backgrounds=|backgrounds\.push\(\.\.\.)(\[[^\r\n]*\])\)?;/g)].map(match => JSON.parse(match[1]));
const catalog = arrays.flat();
if (catalog.length !== 55 || new Set(catalog.map(item => item.id)).size !== 55) throw new Error('Expected exactly 55 distinct original backgrounds');
const expected = {patterns: 20, flowers: 10, arches: 10, original: 5, watercolor: 10};
for (const [group, count] of Object.entries(expected)) if (catalog.filter(item => (item.group || 'patterns') === group).length !== count) throw new Error('Unexpected catalog group: ' + group);
const digest = value => createHash('sha256').update(value).digest('hex');
const destination = resolve('public/invitation-backgrounds');
mkdirSync(destination, {recursive: true});
const assets = [];
for (const item of catalog) {
  if (!item.raster) continue;
  const match = /^url\("\/cover-backgrounds\/([a-z0-9-]+\.(?:png|webp))"\)$/.exec(item.image);
  if (!match) throw new Error('Unexpected raster reference');
  const name = basename(match[1]);
  const bytes = readFileSync(join(sourceDirectory, 'cover-backgrounds', name));
  copyFileSync(join(sourceDirectory, 'cover-backgrounds', name), join(destination, name));
  assets.push({id: item.id, file: `invitation-backgrounds/${name}`, bytes: bytes.length, sha256: digest(bytes)});
  item.image = `url("/invitation-backgrounds/${name}")`;
}
if (assets.length !== 15) throw new Error('Expected 15 raster originals');
writeFileSync('src/collection/invitation-backgrounds.json', JSON.stringify(catalog, null, 2) + '\n');
writeFileSync('docs/INVITATION_ASSETS_20261203.json', JSON.stringify({
  source: 'https://memorybook-meghivo-proba-laci.rauchlaszlo.chatgpt.site/?edit=1&v=10',
  sourceProjectId: 'appgprj_6b11c74c356c819180c121f960a921cb', sourceCommit,
  sourceEditorSha256: digest(readFileSync(join(sourceDirectory, 'editor.js'))),
  catalogVersion: 1, groups: expected, catalogIds: catalog.map(item => item.id),
  notes: 'Original raster bytes copied unchanged. Original CSS gradients and SVG drawings retained; only raster URL prefix changed to the pilot asset directory.', assets,
}, null, 2) + '\n');
console.log(JSON.stringify({backgrounds: catalog.length, assets: assets.length, bytes: assets.reduce((total, item) => total + item.bytes, 0), sourceCommit}));
