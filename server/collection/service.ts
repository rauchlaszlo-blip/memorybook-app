import {createHash,randomUUID} from 'node:crypto';
import type {Pool,PoolClient,QueryResultRow} from 'pg';
import {validateCollectionMedia} from './validation';
import {assertPersonalPageAccess} from './invitations';

export type Kind='photo'|'audio'|'video';
type Row=QueryResultRow;
type Db=Pool|PoolClient;
export type CollectionActor={token:string}|{ownerId:string;bookId:string};
export class CollectionError extends Error{constructor(public code:string,public status=400){super(code);}}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sha=(value:Buffer|string)=>createHash('sha256').update(value).digest('hex');
const chunkBytes=262144,leaseMs=180000;
const meta='id,page_id,book_id,kind,file_name,mime_hint,byte_length,sha256,actual_sha256,state,chunk_count,actual_mime,playback_mime,width,height,duration_seconds,captured_at,capture_time_source,error_code,lease_until,created_at,updated_at,original_bytes IS NOT NULL AS has_original,preview_bytes IS NOT NULL AS has_preview,playback_bytes IS NOT NULL AS has_playback';
export function collectionLimits(env:NodeJS.ProcessEnv=process.env){
  const n=(key:string,fallback:number,max:number)=>{const value=env[key]===undefined?fallback:Number(env[key]);if(!Number.isSafeInteger(value)||value<1||value>max)throw new Error('Invalid '+key);return value;};
  const duration=n('COLLECTION_MAX_DURATION_SECONDS',20,120);
  return{chunkBytes,photo:{maxBytes:n('COLLECTION_PHOTO_MAX_BYTES',25*1024*1024,100*1024*1024),maxCount:n('COLLECTION_PHOTO_MAX_COUNT',10,100)},
    audio:{maxBytes:n('COLLECTION_AUDIO_MAX_BYTES',20*1024*1024,100*1024*1024),maxCount:n('COLLECTION_AUDIO_MAX_COUNT',2,20),maxDurationSeconds:duration},
    video:{maxBytes:n('COLLECTION_VIDEO_MAX_BYTES',64*1024*1024,100*1024*1024),maxCount:n('COLLECTION_VIDEO_MAX_COUNT',2,20),maxDurationSeconds:duration},
    bookBytes:n('COLLECTION_BOOK_MAX_BYTES',200*1024*1024,600*1024*1024),totalBytes:n('COLLECTION_TOTAL_MAX_BYTES',600*1024*1024,650*1024*1024)};
}
export type CollectionLimits=ReturnType<typeof collectionLimits>;
export async function assertCollectionQuota(db:PoolClient,bookId:string,extra:number,limits:CollectionLimits){const q=(await db.query(`SELECT COALESCE(sum(size),0) AS total,COALESCE(sum(size) FILTER(WHERE book_id=$1),0) AS book,pg_database_size(current_database()) AS physical FROM (SELECT book_id,(CASE WHEN state='removed' AND original_bytes IS NULL THEN (SELECT COALESCE(sum(octet_length(c.bytes)),0) FROM collection_chunks c WHERE c.file_id=f.id) ELSE byte_length END)+COALESCE(octet_length(preview_bytes),0)+COALESCE(octet_length(playback_bytes),0) AS size FROM collection_files f UNION ALL SELECT book_id,stored_size FROM collection_groups) reserved`,[bookId])).rows[0];if(Number(q.book)+extra>limits.bookBytes||Number(q.total)+extra>limits.totalBytes||Number(q.physical)>700*1024*1024)throw new CollectionError('STORAGE_QUOTA',413);}
const strict=(input:unknown,keys:string[])=>{if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!keys.includes(k)))throw new CollectionError('INVALID_INPUT');return input as Record<string,unknown>;};
const text=(v:unknown,max:number)=>{if(typeof v!=='string'||!v.trim()||v.length>max||Array.from(v).some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127))throw new CollectionError('INVALID_INPUT');return v.trim();};
const id=(v:unknown)=>{if(typeof v!=='string'||!uuid.test(v))throw new CollectionError('INVALID_ID');return v.toLowerCase();};
function labels(value:unknown){if(!Array.isArray(value)||value.length>100)throw new CollectionError('INVALID_LABELS');const result=value.map((v,index)=>{const x=strict(v,['id','label','order']);if(x.order!==index)throw new CollectionError('INVALID_LABEL_ORDER');return{id:id(x.id),label:text(x.label,120),order:index};});if(new Set(result.map(x=>x.id)).size!==result.length)throw new CollectionError('DUPLICATE_LABEL');return result;}
function selected(value:unknown){if(!Array.isArray(value)||value.length>100)throw new CollectionError('INVALID_SELECTION');const result=value.map(id);if(new Set(result).size!==result.length)throw new CollectionError('INVALID_SELECTION');return result;}
const iso=(value:unknown)=>value?new Date(value as string).toISOString():null;
function fileState(row:Row){return row.state;}
function fileView(row:Row,actor:CollectionActor,received:number[]=[]){
  const prefix='token'in actor?`/api/collection/invites/${encodeURIComponent(actor.token)}/files/${row.id}`:`/api/my/books/${encodeURIComponent(row.book_id)}/collection/files/${row.id}`;
  const state=fileState(row),ready=row.state==='ready',owner='ownerId'in actor;
  return{id:row.id,kind:row.kind,fileName:row.file_name,mimeType:row.mime_hint,byteLength:row.byte_length,sha256:row.actual_sha256||row.sha256,expectedSha256:row.sha256,state,
    receivedChunks:received,chunkCount:row.chunk_count,chunkBytes,errorCode:state==='failed'?(row.error_code||'PROCESSING_INTERRUPTED'):null,retryAvailable:state==='failed'&&row.has_original,
    originalVerified:Boolean(row.has_original&&row.actual_sha256===row.sha256),processingStatus:state==='processing'&&(!row.lease_until||new Date(row.lease_until).getTime()<=Date.now())?'received':state,
    actualMimeType:row.actual_mime??null,width:row.width??null,height:row.height??null,durationSeconds:row.duration_seconds??null,captureTime:row.captured_at??null,captureTimeSource:row.capture_time_source??null,
    uploadedAt:iso(row.created_at),updatedAt:iso(row.updated_at),provenance:row.has_original&&row.actual_sha256===row.sha256?'original_bytes_verified':row.has_original?'original_bytes_unverified':'upload_incomplete',
    originalUrl:row.has_original&&(owner||ready)?prefix+'/original':null,previewUrl:ready&&row.has_preview?prefix+'/preview':null,playbackUrl:ready&&row.has_playback?prefix+'/playback':null};
}
export function createCollectionService(pool:Pool,limits=collectionLimits(),validate=validateCollectionMedia){
  async function transaction<T>(fn:(db:PoolClient)=>Promise<T>){const db=await pool.connect();try{await db.query('BEGIN');await db.query('SELECT pg_advisory_xact_lock(61126,2)');const result=await fn(db);await db.query('COMMIT');return result;}catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}}
  async function access(db:Db,actor:CollectionActor,write=false){
    if('ownerId'in actor){const book=(await db.query(`SELECT id,title,owner_user_id FROM books WHERE id=$1 AND owner_user_id=$2 AND book_type='event'${write?' FOR UPDATE':''}`,[actor.bookId,actor.ownerId])).rows[0];if(!book)throw new CollectionError('BOOK_NOT_FOUND',404);return{book,page:null};}
    if(typeof actor.token!=='string'||actor.token.length>200)throw new CollectionError('INVITE_NOT_FOUND',404);
    const found=(await db.query(`SELECT b.id,b.title,b.owner_user_id,b.event_is_open,b.event_opens_at,b.event_closes_at,p.id AS page_id FROM pages p JOIN books b ON b.id=p.book_id WHERE p.invite_token=$1 AND b.book_type='event'${write?' FOR UPDATE OF b':''}`,[actor.token])).rows[0];
    if(!found)throw new CollectionError('INVITE_NOT_FOUND',404);
    const page=(await db.query(`SELECT id,book_id,version,canvas_json,event_guest_data,event_device_id,invite_status,invite_created_at,submitted_at,updated_at FROM pages WHERE id=$1${write?' FOR UPDATE':''}`,[found.page_id])).rows[0];
    await assertPersonalPageAccess(db,page.id);
    if(write){if(page.invite_status==='submitted')throw new CollectionError('ALREADY_SUBMITTED',409);if(!found.event_is_open||found.event_opens_at&&new Date(found.event_opens_at).getTime()>Date.now()||found.event_closes_at&&new Date(found.event_closes_at).getTime()<=Date.now())throw new CollectionError('EVENT_CLOSED',410);if(page.invite_created_at&&new Date(page.invite_created_at).getTime()+14*86400000<=Date.now())throw new CollectionError('INVITE_EXPIRED',410);}
    return{book:found,page};
  }
  async function settings(db:Db,bookId:string){const row=(await db.query('SELECT revision,events,locations FROM collection_settings WHERE book_id=$1',[bookId])).rows[0];return row||{revision:0,events:[],locations:[]};}
  async function group(db:PoolClient,page:Row){await db.query('INSERT INTO collection_groups(page_id,book_id) VALUES($1,$2) ON CONFLICT(page_id) DO NOTHING',[page.id,page.book_id]);}
  async function file(db:Db,actor:CollectionActor,fileId:string,write=false){const context=await access(db,actor,write);const row=(await db.query(`SELECT ${meta} FROM collection_files WHERE id=$1 AND book_id=$2${context.page?' AND page_id=$3':''}${write?' FOR UPDATE':''}`,[id(fileId),context.book.id,...(context.page?[context.page.id]:[])])).rows[0];if(!row)throw new CollectionError('FILE_NOT_FOUND',404);return{...context,row};}
  const quota=(db:PoolClient,bookId:string,extra:number)=>assertCollectionQuota(db,bookId,extra,limits);
  async function view(db:Db,row:Row,actor:CollectionActor){const chunks=(await db.query('SELECT chunk_index FROM collection_chunks WHERE file_id=$1 ORDER BY chunk_index',[row.id])).rows.map(r=>r.chunk_index);return fileView(row,actor,row.has_original?Array.from({length:row.chunk_count},(_,i)=>i):chunks);}
  const receipt=(g:Row,replayed:boolean)=>({accepted:true,state:'committed',groupId:g.page_id,submissionId:g.submission_id,committedAt:iso(g.committed_at),replayed});
  async function bootstrap(actor:CollectionActor){const {book,page}=await access(pool,actor);if(!page)throw new CollectionError('INVITE_REQUIRED');const config=await settings(pool,book.id),g=(await pool.query('SELECT * FROM collection_groups WHERE page_id=$1',[page.id])).rows[0];const rows=(await pool.query(`SELECT ${meta} FROM collection_files WHERE page_id=$1 ORDER BY created_at,id`,[page.id])).rows;const files=[];for(const r of rows)files.push(await view(pool,r,actor));return{enabled:true,groupId:page.id,bookId:book.id,pageVersion:page.version,state:g?.state|| (page.invite_status==='submitted'?'submitted':'draft'),limits,...config,files,eventIds:(g?.event_labels||[]).map((r:Row)=>r.id),locationIds:(g?.location_labels||[]).map((r:Row)=>r.id),receipt:g?.state==='submitted'?receipt(g,true):null};}
  async function begin(actor:CollectionActor,input:unknown){const x=strict(input,['id','kind','fileName','mimeType','byteLength','sha256']),fileId=id(x.id),kind=x.kind as Kind;
    if(!['photo','audio','video'].includes(kind)||!Number.isSafeInteger(x.byteLength)||Number(x.byteLength)<1||Number(x.byteLength)>limits[kind].maxBytes||typeof x.sha256!=='string'||!/^[a-f0-9]{64}$/.test(x.sha256))throw new CollectionError('INVALID_FILE',413);
    text(x.fileName,255);const name=x.fileName as string,mime=text(x.mimeType,100);return transaction(async db=>{const {book,page}=await access(db,actor,true);if(!page)throw new CollectionError('INVITE_REQUIRED');await group(db,page);
      const prior=(await db.query(`SELECT ${meta} FROM collection_files WHERE id=$1`,[fileId])).rows[0];if(prior){if(prior.page_id!==page.id||prior.kind!==kind||prior.file_name!==name||prior.mime_hint!==mime||prior.byte_length!==x.byteLength||prior.sha256!==x.sha256)throw new CollectionError('IDEMPOTENCY_CONFLICT',409);return{file:await view(db,prior,actor),replayed:true};}
      const count=(await db.query(`SELECT count(*)::int n FROM collection_files f JOIN pages p ON p.id=f.page_id WHERE f.book_id=$1 AND f.kind=$2 AND f.state<>'removed' AND (p.id=$3 OR ($4::text IS NOT NULL AND p.event_device_id=$4))`,[book.id,kind,page.id,page.event_device_id])).rows[0].n;if(count>=limits[kind].maxCount)throw new CollectionError('FILE_COUNT_LIMIT',413);await quota(db,book.id,Number(x.byteLength));
      const row=(await db.query(`INSERT INTO collection_files(id,page_id,book_id,kind,file_name,mime_hint,byte_length,sha256,chunk_count) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${meta}`,[fileId,page.id,book.id,kind,name,mime,x.byteLength,x.sha256,Math.ceil(Number(x.byteLength)/chunkBytes)])).rows[0];return{file:await view(db,row,actor),replayed:false};});}
  async function status(actor:CollectionActor,fileId:string){const {row}=await file(pool,actor,fileId);return{file:await view(pool,row,actor)};}
  async function chunk(actor:CollectionActor,fileId:string,index:number,bytes:Buffer){return transaction(async db=>{const {row}=await file(db,actor,fileId,true);if(row.state!=='uploading')throw new CollectionError('FILE_NOT_UPLOADING',409);if(!Number.isSafeInteger(index)||index<0||index>=row.chunk_count||bytes.length!==Math.min(chunkBytes,row.byte_length-index*chunkBytes))throw new CollectionError('INVALID_CHUNK');
    const prior=(await db.query('SELECT sha256 FROM collection_chunks WHERE file_id=$1 AND chunk_index=$2',[row.id,index])).rows[0],hash=sha(bytes);if(prior&&prior.sha256!==hash)throw new CollectionError('CHUNK_CONFLICT',409);if(!prior)await db.query('INSERT INTO collection_chunks(file_id,chunk_index,bytes,sha256) VALUES($1,$2,$3,$4)',[row.id,index,bytes,hash]);await db.query('UPDATE collection_files SET updated_at=CURRENT_TIMESTAMP WHERE id=$1',[row.id]);return{file:await view(db,row,actor)};});}
  /** Receive AV originals durably; decoding is independent of the HTTP request.
   * Photos retain the existing immediate preview needed by the canvas editor. */
  async function receive(actor:CollectionActor,fileId:string){
    const current=await file(pool,actor,fileId);
    if(current.row.kind==='photo')return complete(actor,fileId);
    const result=await transaction(async db=>{
      const {row}=await file(db,actor,fileId,true);
      if(row.state==='removed')throw new CollectionError('FILE_REMOVED',409);
      if(row.state==='ready'||row.state==='processing'&&row.has_original&&row.actual_sha256===row.sha256)return{file:await view(db,row,actor)};
      let bytes:Buffer;
      if(row.has_original)bytes=(await db.query('SELECT original_bytes FROM collection_files WHERE id=$1',[row.id])).rows[0].original_bytes;
      else{
        const chunks=(await db.query('SELECT chunk_index,bytes FROM collection_chunks WHERE file_id=$1 ORDER BY chunk_index',[row.id])).rows;
        if(chunks.length!==row.chunk_count||chunks.some((r,i)=>r.chunk_index!==i))throw new CollectionError('UPLOAD_INCOMPLETE',409);
        bytes=Buffer.concat(chunks.map(r=>r.bytes));
      }
      const actual=sha(bytes),verified=actual===row.sha256;
      const updated=(await db.query(`UPDATE collection_files SET original_bytes=COALESCE(original_bytes,$2),actual_sha256=$3,state=$4,error_code=$5,lease_token=NULL,lease_until=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=$1 RETURNING ${meta}`,[row.id,bytes,actual,verified?'processing':'failed',verified?null:'HASH_MISMATCH'])).rows[0];
      await db.query('DELETE FROM collection_chunks WHERE file_id=$1',[row.id]);
      return{file:await view(db,updated,actor)};
    });
    if(!result.file.originalVerified)throw new CollectionError('HASH_MISMATCH',422);
    return result;
  }
  async function complete(actor:CollectionActor,fileId:string){
    const claimed=await transaction(async db=>{const {row}=await file(db,actor,fileId,true);if(row.state==='ready')return{ready:await view(db,row,actor),lease:null,bytes:null,row};if(row.state==='removed')throw new CollectionError('FILE_REMOVED',409);if(row.state==='processing'&&row.lease_until&&new Date(row.lease_until).getTime()>Date.now())throw new CollectionError('PROCESSING_BUSY',409);
      let bytes:Buffer;if(row.has_original)bytes=(await db.query('SELECT original_bytes FROM collection_files WHERE id=$1',[row.id])).rows[0].original_bytes;
      else{const chunks=(await db.query('SELECT chunk_index,bytes FROM collection_chunks WHERE file_id=$1 ORDER BY chunk_index',[row.id])).rows;if(chunks.length!==row.chunk_count||chunks.some((r,i)=>r.chunk_index!==i))throw new CollectionError('UPLOAD_INCOMPLETE',409);bytes=Buffer.concat(chunks.map(r=>r.bytes));}
      const lease=randomUUID();await db.query("UPDATE collection_files SET original_bytes=COALESCE(original_bytes,$2),actual_sha256=$3,state='processing',error_code=NULL,lease_token=$4,lease_until=CURRENT_TIMESTAMP+($5*interval '1 millisecond'),updated_at=CURRENT_TIMESTAMP WHERE id=$1",[row.id,bytes,sha(bytes),lease,leaseMs]);await db.query('DELETE FROM collection_chunks WHERE file_id=$1',[row.id]);return{ready:null,lease,bytes,row};});
    if(claimed.ready)return{file:claimed.ready};
    const heartbeat=setInterval(()=>{void pool.query("UPDATE collection_files SET lease_until=CURRENT_TIMESTAMP+($3*interval '1 millisecond') WHERE id=$1 AND lease_token=$2 AND state='processing' AND lease_until>CURRENT_TIMESTAMP",[fileId,claimed.lease,leaseMs]).catch(()=>undefined);},30000);heartbeat.unref();
    try{if(sha(claimed.bytes!)!==claimed.row.sha256)throw new CollectionError('HASH_MISMATCH',422);const kind=claimed.row.kind as Kind,decoded=await validate(claimed.bytes!,kind,{maxBytes:limits[kind].maxBytes,maxDurationSeconds:kind==='photo'?20:limits[kind].maxDurationSeconds,maxPixels:40_000_000});
      return await transaction(async db=>{const {row}=await file(db,actor,fileId,true);if(row.lease_until&&new Date(row.lease_until).getTime()<=Date.now())throw new CollectionError('PROCESSING_INTERRUPTED',409);const check=(await db.query('SELECT lease_token FROM collection_files WHERE id=$1',[row.id])).rows[0];if(check.lease_token!==claimed.lease||row.state==='removed')throw new CollectionError('PROCESSING_INTERRUPTED',409);await quota(db,row.book_id,(decoded.preview?.length||0)+(decoded.playback?.length||0));
        const updated=(await db.query(`UPDATE collection_files SET state='ready',actual_mime=$2,width=$3,height=$4,duration_seconds=$5,captured_at=$6,capture_time_source=$7,preview_bytes=$8,playback_bytes=$9,playback_mime=$10,error_code=NULL,lease_token=NULL,lease_until=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=$1 RETURNING ${meta}`,[row.id,decoded.mimeType,decoded.width,decoded.height,decoded.durationSeconds,decoded.capturedAt,decoded.captureTimeSource,decoded.preview,decoded.playback,decoded.playbackMimeType])).rows[0];return{file:await view(db,updated,actor)};});
    }catch(error){const candidate=error as {code?:unknown;message?:unknown};const errorCode=error instanceof CollectionError?error.code:typeof candidate.code==='string'&&/^[A-Z_]{3,60}$/.test(candidate.code)?candidate.code:typeof candidate.message==='string'&&/^[A-Z_]{3,60}$/.test(candidate.message)?candidate.message:'PROCESSING_FAILED';await pool.query("UPDATE collection_files SET state='failed',error_code=$3,lease_token=NULL,lease_until=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=$1 AND lease_token=$2 AND state<>'removed'",[fileId,claimed.lease,errorCode]).catch(()=>undefined);throw error instanceof CollectionError?error:new CollectionError(errorCode,422);}finally{clearInterval(heartbeat);}
  }
  async function remove(actor:CollectionActor,fileId:string){return transaction(async db=>{const {row}=await file(db,actor,fileId,true);await db.query("UPDATE collection_files SET state='removed',lease_token=NULL,lease_until=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=$1",[row.id]);return{file:await view(db,{...row,state:'removed'},actor)};});}
  async function commit(actor:CollectionActor,input:unknown){const x=strict(input,['key','expectedVersion','eventIds','locationIds','authorShareApproved','previewDataUrl']),key=id(x.key),eventIds=selected(x.eventIds),locationIds=selected(x.locationIds);if(!Number.isSafeInteger(x.expectedVersion)||Number(x.expectedVersion)<1||typeof x.authorShareApproved!=='boolean')throw new CollectionError('INVALID_COMMIT');
    let preview:Buffer|null=null;if(x.previewDataUrl!==undefined){if(typeof x.previewDataUrl!=='string'||x.previewDataUrl.length>3*1024*1024||!/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(x.previewDataUrl))throw new CollectionError('INVALID_PREVIEW');preview=Buffer.from(x.previewDataUrl.slice(23),'base64');const checked=await validate(preview,'photo',{maxBytes:2*1024*1024,maxDurationSeconds:20,maxPixels:40_000_000});if(checked.mimeType!=='image/jpeg')throw new CollectionError('INVALID_PREVIEW');}
    const hash=sha(JSON.stringify({key,expectedVersion:x.expectedVersion,eventIds,locationIds,authorShareApproved:x.authorShareApproved,previewHash:preview?sha(preview):null}));
    return transaction(async db=>{const context=await access(db,actor);if(!context.page)throw new CollectionError('INVITE_REQUIRED');const prior=(await db.query('SELECT * FROM collection_groups WHERE page_id=$1',[context.page.id])).rows[0];if(prior?.state==='submitted'){if(prior.commit_key!==key||prior.commit_hash!==hash)throw new CollectionError('IDEMPOTENCY_CONFLICT',409);return receipt(prior,true);}
      const {book,page}=await access(db,actor,true);await group(db,page!);if(page!.version!==x.expectedVersion)throw new CollectionError('PAGE_CONFLICT',409);
      const config=await settings(db,book.id),freeze=(ids:string[],items:Row[])=>{if(ids.some(v=>!items.some(item=>item.id===v)))throw new CollectionError('SELECTION_CHANGED',409);return items.filter(item=>ids.includes(item.id));};const events=freeze(eventIds,config.events),locations=freeze(locationIds,config.locations);
      const files=(await db.query('SELECT id,state,kind,original_bytes IS NOT NULL AND actual_sha256=sha256 AS verified FROM collection_files WHERE page_id=$1',[page!.id])).rows;if(files.some(f=>!['ready','removed'].includes(f.state)&&!(f.kind!=='photo'&&f.verified&&['processing','failed'].includes(f.state))))throw new CollectionError('COLLECTION_INCOMPLETE',409);
      const refs:string[]=[];const scan=(value:unknown)=>{if(!value||typeof value!=='object')return;if(Array.isArray(value)){value.forEach(scan);return;}for(const [k,v]of Object.entries(value)){if(k==='collectionAssetId'&&typeof v==='string')refs.push(v);else scan(v);}};scan(page!.canvas_json);if(refs.some(ref=>!files.some(f=>f.id===ref&&f.state==='ready'&&f.kind==='photo')))throw new CollectionError('CANVAS_ASSET_UNAVAILABLE',409);
      const finalPreview=preview??prior?.preview_bytes??null;
      const storedSize=Buffer.byteLength(JSON.stringify({canvas:page!.canvas_json,guest:page!.event_guest_data,events,locations}))+(finalPreview?.length||0);await quota(db,book.id,storedSize-Number(prior?.stored_size||0));
      const submissionId=randomUUID();const saved=(await db.query("UPDATE collection_groups SET state='submitted',submission_id=$2,commit_key=$3,commit_hash=$4,canvas_json=$5,guest_data=$6,event_labels=$7,location_labels=$8,author_share_approved=$9,page_version=$10,preview_bytes=$11,stored_size=$12,committed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE page_id=$1 RETURNING page_id,submission_id,committed_at",[page!.id,submissionId,key,hash,page!.canvas_json,page!.event_guest_data,JSON.stringify(events),JSON.stringify(locations),x.authorShareApproved,page!.version,finalPreview,storedSize])).rows[0];
      await db.query("UPDATE pages SET invite_status='submitted',owner_visibility='active',submitted_at=CURRENT_TIMESTAMP,author_share_approved=$2,owner_share_approved=FALSE,updated_at=CURRENT_TIMESTAMP WHERE id=$1",[page!.id,x.authorShareApproved]);return receipt(saved,false);});}
  async function getSettings(actor:CollectionActor){const {book}=await access(pool,actor);return settings(pool,book.id);}
  async function saveSettings(actor:CollectionActor,input:unknown){if(!('ownerId'in actor))throw new CollectionError('OWNER_REQUIRED',403);const x=strict(input,['expectedRevision','events','locations']);if(!Number.isSafeInteger(x.expectedRevision)||Number(x.expectedRevision)<0)throw new CollectionError('INVALID_REVISION');const events=labels(x.events),locations=labels(x.locations);return transaction(async db=>{const {book}=await access(db,actor,true),current=await settings(db,book.id);if(current.revision!==x.expectedRevision)throw new CollectionError('SETTINGS_CONFLICT',409);await db.query(`INSERT INTO collection_settings(book_id,revision,events,locations) VALUES($1,1,$2,$3) ON CONFLICT(book_id) DO UPDATE SET revision=collection_settings.revision+1,events=$2,locations=$3`,[book.id,JSON.stringify(events),JSON.stringify(locations)]);return settings(db,book.id);});}
  async function ownerList(actor:CollectionActor){if(!('ownerId'in actor))throw new CollectionError('OWNER_REQUIRED',403);const {book}=await access(pool,actor),config=await settings(pool,book.id);
    const groups=(await pool.query('SELECT g.page_id,g.state,g.submission_id,g.committed_at,g.created_at,g.updated_at,g.guest_data,g.event_labels,g.location_labels,g.canvas_json,g.preview_bytes IS NOT NULL AS has_preview,p.canvas_json AS live_canvas,p.event_guest_data AS live_guest FROM collection_groups g JOIN pages p ON p.id=g.page_id WHERE g.book_id=$1 ORDER BY g.created_at,g.page_id',[book.id])).rows;
    const files=(await pool.query(`SELECT ${meta} FROM collection_files WHERE book_id=$1 ORDER BY created_at,id`,[book.id])).rows;
    const sessions=groups.map(g=>{const guestData=g.guest_data||g.live_guest||{};return{groupId:g.page_id,state:g.state,submissionId:g.submission_id,committedAt:iso(g.committed_at),createdAt:iso(g.created_at),updatedAt:iso(g.updated_at),sender:guestData.name||'',guestData,events:g.event_labels||[],locations:g.location_labels||[],eventIds:(g.event_labels||[]).map((x:Row)=>x.id),locationIds:(g.location_labels||[]).map((x:Row)=>x.id),canvasData:g.canvas_json||g.live_canvas,previewUrl:g.has_preview?`/api/my/books/${encodeURIComponent(book.id)}/collection/groups/${encodeURIComponent(g.page_id)}/preview`:null,files:files.filter(f=>f.page_id===g.page_id).map(f=>fileView(f,actor))};});
    // Text/drawing autosaves precede any original upload. Expose their real draft state without creating collection rows on GET.
    const drafts=(await pool.query("SELECT p.id,p.canvas_json,p.event_guest_data,p.invite_created_at,p.updated_at FROM pages p WHERE p.book_id=$1 AND p.invite_status IN('invited','draft') AND NOT EXISTS(SELECT 1 FROM collection_groups g WHERE g.page_id=p.id) ORDER BY p.invite_created_at,p.id",[book.id])).rows;
    for(const p of drafts){const guestData=p.event_guest_data||{};sessions.push({groupId:p.id,state:'draft',submissionId:null,committedAt:null,createdAt:iso(p.invite_created_at),updatedAt:iso(p.updated_at),sender:guestData.name||'',guestData,events:[],locations:[],eventIds:[],locationIds:[],canvasData:p.canvas_json,previewUrl:null,files:[]});}
    sessions.sort((a,b)=>(b.committedAt||b.createdAt||'').localeCompare(a.committedAt||a.createdAt||'')||a.groupId.localeCompare(b.groupId));
    const legacyPages=(await pool.query(`SELECT p.id,p.page_number AS "pageNumber",p.invite_status AS state,p.canvas_json AS "canvasData",p.preview_image_url AS "previewUrl",p.submitted_at AS "createdAt",p.updated_at AS "updatedAt",p.event_guest_data AS "guestData",'legacy_canvas_only' AS provenance FROM pages p WHERE p.book_id=$1 AND p.invite_status='submitted' AND NOT EXISTS(SELECT 1 FROM collection_groups g WHERE g.page_id=p.id) ORDER BY p.page_number,p.id`,[book.id])).rows;
    const contributions=(await pool.query(`SELECT id,contributor_name AS "contributorName",memory_text AS "memoryText",photo_url AS "photoUrl",created_at AS "createdAt",'legacy_cloudinary_only' AS provenance FROM contributions WHERE book_id=$1 ORDER BY created_at,id`,[book.id])).rows;
    return{book:{id:book.id,title:book.title},settings:config,sessions,legacy:{pages:legacyPages,contributions}};
  }
  async function bytes(actor:CollectionActor,fileId:string,variant:'original'|'preview'|'playback'){
    const {row,page}=await file(pool,actor,fileId);if(page?.invite_created_at&&new Date(page.invite_created_at).getTime()+14*86400000<=Date.now())throw new CollectionError('INVITE_EXPIRED',410);
    if(!row.has_original||'token'in actor&&row.state!=='ready'||variant!=='original'&&row.state!=='ready')throw new CollectionError('FILE_UNAVAILABLE',404);
    const column={original:'original_bytes',preview:'preview_bytes',playback:'playback_bytes'}[variant];const value=(await pool.query(`SELECT ${column} AS bytes FROM collection_files WHERE id=$1`,[row.id])).rows[0]?.bytes;if(!value)throw new CollectionError('FILE_UNAVAILABLE',404);
    return{bytes:value as Buffer,mimeType:variant==='preview'?'image/jpeg':variant==='playback'?row.playback_mime:row.actual_mime||'application/octet-stream',file:row};
  }
  async function groupPreview(actor:CollectionActor,pageId?:string){const {book,page}=await access(pool,actor);if(page?.invite_created_at&&new Date(page.invite_created_at).getTime()+14*86400000<=Date.now())throw new CollectionError('INVITE_EXPIRED',410);const target=page?.id||pageId;if(!target)throw new CollectionError('PREVIEW_NOT_FOUND',404);const bytes=(await pool.query('SELECT preview_bytes FROM collection_groups WHERE page_id=$1 AND book_id=$2',[target,book.id])).rows[0]?.preview_bytes;if(!bytes)throw new CollectionError('PREVIEW_NOT_FOUND',404);return bytes as Buffer;}
  /** The lease is persisted before decode. Concurrent/restarted workers cannot
   * overwrite a newer lease, and only expired work is eligible for recovery. */
  async function processNext(){
    const next=(await pool.query(`SELECT f.id,f.book_id,b.owner_user_id FROM collection_files f JOIN books b ON b.id=f.book_id WHERE b.book_type='event' AND f.state='processing' AND f.original_bytes IS NOT NULL AND f.actual_sha256=f.sha256 AND (f.lease_until IS NULL OR f.lease_until<=CURRENT_TIMESTAMP) ORDER BY f.created_at,f.id LIMIT 1`)).rows[0];
    if(!next)return false;
    try{await complete({bookId:next.book_id,ownerId:next.owner_user_id},next.id);}
    catch(error){if(!(error instanceof CollectionError))throw error;if(['BOOK_NOT_FOUND','PROCESSING_BUSY'].includes(error.code))return false;/* terminal failure is recorded on the original */}
    return true;
  }
  return{bootstrap,begin,status,chunk,receive,complete,processNext,remove,commit,getSettings,saveSettings,ownerList,bytes,groupPreview,limits};
}
