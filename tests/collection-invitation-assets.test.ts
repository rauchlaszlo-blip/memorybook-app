import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import test from 'node:test';
import sharp from 'sharp';
import {INVITATION_BACKGROUND_IDS} from '../shared/invitation-design';

test('all 55 original prototype backgrounds remain available and all 15 raster bytes match provenance', async () => {
  const catalog = JSON.parse(await readFile(new URL('../src/collection/invitation-backgrounds.json', import.meta.url), 'utf8')) as Array<{id:string;group?:string;image?:string;svg?:string;raster?:boolean}>;
  const provenance = JSON.parse(await readFile(new URL('../docs/INVITATION_ASSETS_20261203.json', import.meta.url), 'utf8')) as {catalogIds:string[];assets:Array<{id:string;file:string;bytes:number;sha256:string}>};
  assert.equal(catalog.length, 55);
  assert.deepEqual(catalog.map(item => item.id).sort(), [...INVITATION_BACKGROUND_IDS].sort());
  assert.deepEqual(catalog.map(item => item.id), provenance.catalogIds);
  assert.equal(catalog.filter(item => item.raster).length, 15);
  assert.equal(provenance.assets.length, 15);
  for (const asset of provenance.assets) {
    assert.match(asset.file, /^invitation-backgrounds\/[a-z\d-]+\.(?:png|webp)$/);
    const bytes = await readFile(new URL('../public/' + asset.file, import.meta.url));
    assert.equal(bytes.length, asset.bytes);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), asset.sha256, asset.id);
    const metadata = await sharp(bytes).metadata();
    assert.ok(metadata.width && metadata.height, asset.id);
    assert.equal(catalog.find(item => item.id === asset.id)?.image, `url("/${asset.file}")`);
  }
  for (const background of catalog.filter(item => !item.raster)) {
    assert.doesNotMatch(background.svg || background.image || '', /<script|<foreignObject|\bon[a-z]+\s*=|\bhref\s*=|https?:\/\/(?!www\.w3\.org\/2000\/svg)/i);
    if (background.svg) assert.match(background.svg, /^<svg /);
    else assert.doesNotMatch(background.image || '', /url\s*\(/i);
  }
});
