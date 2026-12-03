import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {Pool} from 'pg';
import {createCollectionService,collectionLimits} from '../server/collection/service';
import {initializeCollectionFixture,seedCollectionPage} from './collection-fixture';

const connectionString=process.env.DATABASE_URL||'postgresql://memorybook_test@127.0.0.1:5432/memorybook_wedding_test',url=new URL(connectionString);
if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||!url.pathname.endsWith('_test')||process.env.WEDDING_LOCAL_DATABASE_ACK!=='yes')throw new Error('Local acknowledged test database required');
const schema='processing_'+randomUUID().replaceAll('-',''),admin=new Pool({connectionString}),pool=new Pool({connectionString,options:`-c search_path=${schema}`});
const limits=collectionLimits(),original=Buffer.from('fictional-media-original'),hash=createHash('sha256').update(original).digest('hex');
const decoded={mimeType:'video/mp4',width:160,height:120,durationSeconds:0.6,capturedAt:null,captureTimeSource:null,preview:Buffer.from('fictional-poster'),playback:Buffer.from('fictional-playback'),playbackMimeType:'video/mp4'};
const service=createCollectionService(pool,limits,async()=>decoded);
before(async()=>{await admin.query(`CREATE SCHEMA ${schema}`);await initializeCollectionFixture(pool);});
after(async()=>{await pool.end();await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);await admin.end();});
async function upload(expectedHash=hash){const page=await seedCollectionPage(pool),actor={token:page.token},fileId=randomUUID();await service.begin(actor,{id:fileId,kind:'video',fileName:'Fiktív videó.mp4',mimeType:'video/mp4',byteLength:original.length,sha256:expectedHash});await service.chunk(actor,fileId,0,original);return{...page,actor,fileId,owner:{bookId:page.bookId,ownerId:page.ownerId}};}
const commitInput=()=>({key:randomUUID(),expectedVersion:1,eventIds:[],locationIds:[],authorShareApproved:false});

test('AV receipt returns before decoding, repeated requests reuse durable job and pending originals can be submitted',async()=>{
  const fixture=await upload();let calls=0;
  const receiver=createCollectionService(pool,limits,async()=>{calls++;return decoded;});
  const accepted=await receiver.receive(fixture.actor,fixture.fileId);
  assert.equal(calls,0);assert.equal(accepted.file.state,'processing');assert.equal(accepted.file.processingStatus,'received');assert.equal(accepted.file.originalVerified,true);
  assert.equal((await receiver.receive(fixture.actor,fixture.fileId)).file.state,'processing');assert.equal(calls,0);
  const payload=commitInput(),receipt=await receiver.commit(fixture.actor,payload);assert.equal(receipt.accepted,true);
  const frozen=(await pool.query('SELECT canvas_json,guest_data,committed_at FROM collection_groups WHERE page_id=$1',[fixture.pageId])).rows[0];
  const restarted=createCollectionService(pool,limits,async()=>{calls++;return decoded;});
  assert.equal(await restarted.processNext(),true);assert.equal(await restarted.processNext(),false);assert.equal(calls,1);
  const done=(await restarted.status(fixture.actor,fixture.fileId)).file;assert.equal(done.state,'ready');assert.equal(done.captureTime,null);assert.equal(done.captureTimeSource,null);
  assert.deepEqual((await restarted.bytes(fixture.owner,fixture.fileId,'original')).bytes,original);
  assert.deepEqual((await pool.query('SELECT canvas_json,guest_data,committed_at FROM collection_groups WHERE page_id=$1',[fixture.pageId])).rows[0],frozen);
  assert.equal((await restarted.commit(fixture.actor,payload)).submissionId,receipt.submissionId);
  assert.equal((await pool.query('SELECT count(*)::int n FROM collection_files WHERE page_id=$1',[fixture.pageId])).rows[0].n,1);
});

test('concurrent workers claim once; persisted expired lease recovers after restart',async()=>{
  const fixture=await upload();await service.receive(fixture.actor,fixture.fileId);
  let release!:()=>void,entered!:()=>void,calls=0;
  const gate=new Promise<void>(resolve=>{release=resolve;}),started=new Promise<void>(resolve=>{entered=resolve;});
  const first=createCollectionService(pool,limits,async()=>{calls++;entered();await gate;return decoded;});
  const second=createCollectionService(pool,limits,async()=>{calls++;return decoded;});
  const pending=first.processNext();await started;assert.equal(await second.processNext(),false);assert.equal(calls,1);release();await pending;
  const interrupted=await upload();await service.receive(interrupted.actor,interrupted.fileId);
  await pool.query("UPDATE collection_files SET lease_token=$2,lease_until=CURRENT_TIMESTAMP-interval '1 second' WHERE id=$1",[interrupted.fileId,randomUUID()]);
  const reloaded=createCollectionService(pool,limits,async()=>decoded);
  assert.equal((await reloaded.status(interrupted.actor,interrupted.fileId)).file.processingStatus,'received');
  assert.equal(await reloaded.processNext(),true);assert.equal((await reloaded.status(interrupted.actor,interrupted.fileId)).file.state,'ready');
});

test('decoder failure preserves submitted originals and owner retry completes without a second submission',async()=>{
  const fixture=await upload();await service.receive(fixture.actor,fixture.fileId);
  const broken=createCollectionService(pool,limits,async()=>{throw new Error('DECODER_UNAVAILABLE');});
  assert.equal(await broken.processNext(),true);assert.equal(await broken.processNext(),false);
  const failed=(await broken.status(fixture.actor,fixture.fileId)).file;assert.equal(failed.state,'failed');assert.equal(failed.originalVerified,true);assert.equal(failed.retryAvailable,true);
  const payload=commitInput(),receipt=await broken.commit(fixture.actor,payload);
  assert.deepEqual((await service.bytes(fixture.owner,fixture.fileId,'original')).bytes,original);
  assert.equal((await service.receive(fixture.owner,fixture.fileId)).file.state,'processing');await service.processNext();
  assert.equal((await service.status(fixture.actor,fixture.fileId)).file.state,'ready');assert.equal((await service.commit(fixture.actor,payload)).submissionId,receipt.submissionId);
  await assert.rejects(pool.query('UPDATE collection_files SET original_bytes=$2 WHERE id=$1',[fixture.fileId,Buffer.alloc(original.length)]),/immutable/);
});

test('wrong hash is retained for owner recovery but cannot enter the queue or committed memories',async()=>{
  const fixture=await upload('0'.repeat(64));await assert.rejects(service.receive(fixture.actor,fixture.fileId),{code:'HASH_MISMATCH'});
  const failed=(await service.status(fixture.actor,fixture.fileId)).file;assert.equal(failed.state,'failed');assert.equal(failed.originalVerified,false);
  assert.equal(await service.processNext(),false);await assert.rejects(service.commit(fixture.actor,commitInput()),{code:'COLLECTION_INCOMPLETE'});
  assert.deepEqual((await service.bytes(fixture.owner,fixture.fileId,'original')).bytes,original);
  assert.equal((await pool.query('SELECT count(*)::int n FROM collection_chunks WHERE file_id=$1',[fixture.fileId])).rows[0].n,0);
});

test('a book moved outside the event collection scope cannot make the queue spin',async()=>{
  const fixture=await upload();await service.receive(fixture.actor,fixture.fileId);
  await pool.query("UPDATE books SET book_type='standard' WHERE id=$1",[fixture.bookId]);
  assert.equal(await service.processNext(),false);
  const retained=(await pool.query('SELECT state,original_bytes FROM collection_files WHERE id=$1',[fixture.fileId])).rows[0];assert.equal(retained.state,'processing');assert.deepEqual(retained.original_bytes,original);
  await pool.query("UPDATE books SET book_type='event' WHERE id=$1",[fixture.bookId]);
  assert.equal(await service.processNext(),true);assert.equal((await service.status(fixture.actor,fixture.fileId)).file.state,'ready');
});
