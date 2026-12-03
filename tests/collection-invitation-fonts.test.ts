import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import test from 'node:test';

type Asset={file:string;sourceUrl:string;bytes:number;sha256:string};
type Font=Asset&{family:string;cssFamily:string;style:string;weightRange:string;subset:string;unicodeRange:string};
type Provenance={fontFileCount:number;totalFontBytes:number;files:Font[];licenses:(Asset&{family:string;officialSubsets:string[]})[]};
const root=new URL('../',import.meta.url);
const provenance=JSON.parse(await readFile(new URL('docs/INVITATION_FONTS_20261203.json',root),'utf8')) as Provenance;

test('self-hosted invitation font and OFL bytes match official source provenance',async()=>{
  assert.equal(provenance.files.length,10);
  assert.equal(provenance.fontFileCount,provenance.files.length);
  assert.equal(provenance.licenses.length,3);
  assert.deepEqual((await readdir(new URL('public/invitation-fonts/',root))).sort(),[...provenance.files,...provenance.licenses].map(asset=>asset.file.split('/').at(-1)!).sort());
  let total=0;
  for(const asset of [...provenance.files,...provenance.licenses]){
    assert.match(asset.file,/^public\/invitation-fonts\/[A-Za-z\d-]+\.(?:woff2|txt)$/);
    const bytes=await readFile(new URL(asset.file,root));
    assert.equal(bytes.length,asset.bytes,asset.file);
    assert.equal(createHash('sha256').update(bytes).digest('hex'),asset.sha256,asset.file);
    if(asset.file.endsWith('.woff2')){
      assert.equal(new URL(asset.sourceUrl).hostname,'fonts.gstatic.com');
      assert.equal(bytes.subarray(0,4).toString('ascii'),'wOF2',asset.file);
      assert.equal(bytes.readUInt32BE(8),bytes.length,asset.file);
      assert.ok(bytes.readUInt16BE(12)>0,asset.file);
      total+=bytes.length;
    }else{
      assert.match(asset.sourceUrl,/^https:\/\/raw\.githubusercontent\.com\/google\/fonts\/[a-f\d]{40}\/ofl\/[^/]+\/OFL\.txt$/);
      assert.match(bytes.toString('utf8'),/SIL OPEN FONT LICENSE Version 1\.1/);
    }
  }
  assert.equal(total,provenance.totalFontBytes);
  assert.ok(total<3*1024*1024);
});

test('font CSS uses only local variable faces with Hungarian accented ranges for every family and real style',async()=>{
  const css=await readFile(new URL('src/collection/invitation-fonts.css',root),'utf8');
  assert.doesNotMatch(css,/https?:\/\/|@import|\blocal\s*\(/i);
  const faces=[...css.matchAll(/@font-face\s*\{([^}]+)\}/g)].map(match=>Object.fromEntries([...match[1].matchAll(/([a-z-]+)\s*:\s*([^;]+);/g)].map(property=>[property[1],property[2].trim()])));
  assert.equal(faces.length,provenance.files.length);
  for(const file of provenance.files){
    const path='/'+file.file.slice('public/'.length),matches=faces.filter(face=>face.src===`url(${path}) format('woff2')`);
    assert.equal(matches.length,1,file.file);
    const face=matches[0];
    assert.equal(face['font-family'],`'${file.cssFamily}'`);
    assert.equal(face['font-style'],file.style);
    assert.equal(face['font-weight'],file.weightRange);
    assert.equal(face['font-display'],'swap');
    assert.equal(face['unicode-range'],file.unicodeRange);
    const [min,max]=file.weightRange.split(' ').map(Number);assert.ok(min<=400&&max>=700);
  }
  for(const family of ['Lora','Noto Sans','Caveat']){
    const license=provenance.licenses.find(item=>item.family===family);assert.ok(license);
    assert.ok(license.officialSubsets.includes('latin')&&license.officialSubsets.includes('latin-ext'));
    for(const style of family==='Caveat'?['normal']:['normal','italic']){
      const files=provenance.files.filter(file=>file.family===family&&file.style===style);
      assert.deepEqual(files.map(file=>file.subset).sort(),['latin','latin-ext']);
      const ranges=files.flatMap(file=>file.unicodeRange.split(',').map(part=>part.trim().replace(/^U\+/,'').split('-').map(value=>parseInt(value,16))));
      for(const character of 'ÁÉÍÓÖŐÚÜŰáéíóöőúüű'){
        const code=character.codePointAt(0)!;
        assert.ok(ranges.some(([min,max=min])=>code>=min&&code<=max),`${family} ${style}: ${character}`);
      }
    }
  }
});
