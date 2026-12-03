// Explicit opt-in fictional acceptance against the existing collection pilot.
// Default --prepare-only creates local fixtures; it makes no HTTP requests.
import {createHash,randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import sharp from 'sharp';
import ffmpeg from 'ffmpeg-static';
import {chromium,expect,request,type APIRequestContext,type APIResponse,type Browser} from '@playwright/test';
import {collectionPilotOrigin,parseStoredZip,validateCollectionHttpsConfig} from './verify-collection-https';
import {validateCollectionMedia} from '../server/collection/validation';

type Kind='photo'|'audio'|'video';
type Asset={id:string;kind:Kind;fileName:string;mimeType:string;bytes:Buffer;sha256:string};
type File={id:string;kind:Kind;sha256:string;byteLength:number;state:string;receivedChunks:number[];chunkCount:number;chunkBytes:number;originalVerified:boolean;originalUrl:string|null;previewUrl:string|null;playbackUrl:string|null};
type Element={id:string;kind:string;writtenKind?:string;fileId?:string;selectedForBook:boolean;selectionAvailable:boolean};
type Session={groupId:string;state:string;submissionId:string|null;guestId:string|null;sender:string;invitedName:string|null;canvasData:unknown;files:File[];elements:Element[]};
type Listing={book:{id:string;title:string};sessions:Session[];settings:unknown;legacy:unknown};
type Commit={key:string;expectedVersion:number;eventIds:string[];locationIds:string[];authorShareApproved:false;previewDataUrl:string};
type GuestCheckpoint={createKey:string;startKey:string;deviceId:string;commitKey:string;displayName:string;senderName:string;fileIds:Record<Kind,string>;guestId?:string;invitationPath?:string;pageToken?:string;pageId?:string;canvasHash?:string;commit?:Commit;submissionId?:string;rotationDone?:boolean;priorInvitationPath?:string;revocationComplete?:boolean};
type Checkpoint={version:1;origin:string;bookId:string;guests:GuestCheckpoint[];revoked:GuestCheckpoint;fixtureHashes?:Record<Kind,string>;preexisting?:Session[];preexistingOriginals?:{groupId:string;fileId:string;sha256:string;byteLength:number}[]};
type Report={status:string;stage:string;at:string;checks:Record<string,unknown>;physicalPhones:'NOT_TESTED';paidCalls:0;errorCode?:string};
const sha=(value:Buffer|string)=>createHash('sha256').update(value).digest('hex');
const canonical=(value:unknown):unknown=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,canonical(item)])):value;
const fingerprint=(value:unknown)=>sha(JSON.stringify(canonical(value)));
function ensure(value:unknown,code:string):asserts value{if(!value)throw new Error(code);}
const uuid=/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
async function optional<T>(path:string):Promise<T|null>{try{return JSON.parse(await readFile(path,'utf8')) as T;}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return null;throw error;}}
function newGuest(displayName:string,senderName=displayName):GuestCheckpoint{return{displayName,senderName,createKey:randomUUID(),startKey:randomUUID(),deviceId:randomUUID(),commitKey:randomUUID(),fileIds:{photo:randomUUID(),audio:randomUUID(),video:randomUUID()}};}
async function fixtures(dir:string){
  await mkdir(dir,{recursive:true});
  const definitions=[['photo','fiktiv-foto.jpg','image/jpeg'],['audio','fiktiv-hang.wav','audio/wav'],['video','fiktiv-video.mp4','video/mp4']] as const;
  const result:Omit<Asset,'id'>[]=[];
  for(const[kind,fileName,mimeType]of definitions){const path=resolve(dir,fileName);let bytes:Buffer;
    try{bytes=await readFile(path);}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;
      if(kind==='photo')bytes=await sharp({create:{width:640,height:420,channels:3,background:'#bfd2be'}}).composite([{input:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420"><text x="50" y="220" font-family="sans-serif" font-size="36" fill="#23402c">Fiktív MemoryBook próba</text></svg>')}]).jpeg({quality:90}).toBuffer();
      else{ensure(typeof ffmpeg==='string','FFMPEG_REQUIRED');const input=kind==='audio'?['-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','1','-af','volume=0.03','-ac','2','-c:a','pcm_s16le']:['-f','lavfi','-i','testsrc2=size=320x240:rate=15','-t','1','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-movflags','+faststart'];await promisify(execFile)(ffmpeg,['-hide_banner','-loglevel','error','-nostdin',...input,'-threads','1',path],{windowsHide:true,timeout:30000});bytes=await readFile(path);}
      if(kind==='photo')await writeFile(path,bytes,{flag:'wx',mode:0o600});
    }
    ensure(bytes.length>100&&bytes.length<1024*1024,'FIXTURE_SIZE_INVALID');await validateCollectionMedia(bytes,kind,{maxBytes:1024*1024,maxDurationSeconds:20});result.push({kind,fileName,mimeType,bytes,sha256:sha(bytes)});
  }
  return result;
}
async function main(){
  const args=process.argv.slice(2),configArg=args.find(value=>value.endsWith('.local.json'));
  ensure(configArg&&args.filter(value=>value.endsWith('.local.json')).length===1,'PRIVATE_CONFIG_REQUIRED');
  ensure(args.every(value=>value===configArg||['--run','--prepare-only','--skip-browser'].includes(value)),'UNKNOWN_ARGUMENT');
  ensure(args.includes('--run')!==args.includes('--prepare-only'),'EXPLICIT_RUN_OR_PREPARE_REQUIRED');
  const config=validateCollectionHttpsConfig(JSON.parse(await readFile(resolve(configArg),'utf8'))),dir=resolve('test-results/personal-invites-live');await mkdir(dir,{recursive:true});
  const checkpointPath=resolve(dir,'checkpoint.local.json'),reportPath=resolve(dir,'verification.json');
  const checkpoint=await optional<Checkpoint>(checkpointPath)||{version:1,origin:collectionPilotOrigin,bookId:config.bookId,guests:[newGuest('Fiktív Anna','Fiktív Anna és családja'),newGuest('Fiktív Bálint családja')],revoked:newGuest('Fiktív visszavonási próba')};
  ensure(checkpoint.version===1&&checkpoint.origin===config.baseUrl&&checkpoint.bookId===config.bookId&&checkpoint.guests.length===2,'CHECKPOINT_SCOPE_MISMATCH');
  for(const item of [...checkpoint.guests,checkpoint.revoked])ensure([item.createKey,item.startKey,item.deviceId,item.commitKey,...Object.values(item.fileIds)].every(value=>uuid.test(value)),'CHECKPOINT_IDS_INVALID');
  const save=async()=>{const pending=checkpointPath+'.pending';await writeFile(pending,JSON.stringify(checkpoint,null,2),{mode:0o600});await rename(pending,checkpointPath);};
  const report:Report={status:'PREPARED',stage:'fixtures',at:new Date().toISOString(),checks:{},physicalPhones:'NOT_TESTED',paidCalls:0};
  const contexts:APIRequestContext[]=[];let browser:Browser|undefined;
  const stage=(name:string)=>{report.stage=name;console.log(JSON.stringify({stage:name}));};
  async function json<T>(response:APIResponse,allowed=[200]):Promise<T>{try{if(!allowed.includes(response.status())){const body=await response.json().catch(()=>null);throw new Error(`HTTP_${response.status()}_${typeof body?.error==='string'&&/^[A-Z_]{1,60}$/.test(body.error)?body.error:'REJECTED'}`);}return await response.json() as T;}finally{await response.dispose();}}
  async function binary(response:APIResponse,status=200){try{ensure(response.status()===status,'BINARY_STATUS_'+response.status());return await response.body();}finally{await response.dispose();}}
  async function denied(response:APIResponse,allowed=[401,403,404,410]){try{ensure(allowed.includes(response.status()),'UNAUTHORIZED_REQUEST_SUCCEEDED');}finally{await response.dispose();}}
  try{
    const local=await fixtures(resolve(dir,'fixtures')),hashes=Object.fromEntries(local.map(a=>[a.kind,a.sha256])) as Record<Kind,string>;
    ensure(!checkpoint.fixtureHashes||fingerprint(checkpoint.fixtureHashes)===fingerprint(hashes),'FIXTURE_HASH_CHANGED');checkpoint.fixtureHashes=hashes;await save();
    report.checks.fixtures=local.map(({kind,bytes,sha256})=>({kind,bytes:bytes.length,sha256}));
    if(!args.includes('--run'))return;
    report.status='RUNNING';stage('scope');
    for(let i=0;i<3;i++)contexts.push(await request.newContext({baseURL:config.baseUrl,timeout:90000,extraHTTPHeaders:{Origin:config.baseUrl}}));
    const [guest,owner,anonymous]=contexts,ownerRoot=`/api/my/books/${config.bookId}/collection`;
    const common=await json<{bookId:string;bookType:string;title:string}>(await guest.get('/api/invites/'+config.guestToken,{maxRedirects:0}));ensure(common.bookId===config.bookId&&common.bookType==='event'&&/fiktív/i.test(common.title),'FICTIONAL_BOOK_SCOPE_REQUIRED');
    const redeemed=await json<{bookId:string;success:boolean}>(await owner.post('/api/pilot/collection-trial/redeem',{data:{key:config.ownerTrialKey},maxRedirects:0}));ensure(redeemed.success&&redeemed.bookId===config.bookId,'OWNER_SCOPE_MISMATCH');
    const list=()=>owner.get(ownerRoot,{maxRedirects:0}).then(response=>json<Listing>(response));
    const ownPageIds=()=>new Set([...checkpoint.guests,checkpoint.revoked].map(item=>item.pageId).filter(Boolean));
    async function originals(data:Listing){const result=[];for(const session of data.sessions)if(!ownPageIds().has(session.groupId))for(const file of session.files){if(!file.originalUrl)continue;ensure(file.originalUrl===`${ownerRoot}/files/${file.id}/original`&&uuid.test(file.id),'ORIGINAL_SCOPE_MISMATCH');const bytes=await binary(await owner.get(file.originalUrl,{maxRedirects:0}));ensure(sha(bytes)===file.sha256&&bytes.length===file.byteLength,'PREEXISTING_ORIGINAL_HASH_MISMATCH');result.push({groupId:session.groupId,fileId:file.id,sha256:file.sha256,byteLength:bytes.length});}return result.sort((a,b)=>a.fileId.localeCompare(b.fileId));}
    const before=await list();ensure(before.book.id===config.bookId,'OWNER_BOOK_MISMATCH');
    if(!checkpoint.preexisting||!checkpoint.preexistingOriginals){
      ensure(!checkpoint.guests.some(entry=>entry.guestId||entry.pageId)&&!checkpoint.revoked.guestId,'COMPLETE_BASELINE_REQUIRED');
      const sessions=before.sessions.filter(s=>!ownPageIds().has(s.groupId)),digests=await originals(before);
      checkpoint.preexisting=sessions;checkpoint.preexistingOriginals=digests;await save();
    }
    // Refuse to mutate even fictional data when a resumed run's retained data
    // no longer matches the original baseline. The baseline is never reset.
    for(const previous of checkpoint.preexisting){ensure(fingerprint(before.sessions.find(session=>session.groupId===previous.groupId))===fingerprint(previous),'PREEXISTING_SUBMISSION_CHANGED');}
    ensure(fingerprint(await originals(before))===fingerprint(checkpoint.preexistingOriginals),'PREEXISTING_ORIGINALS_CHANGED');
    stage('personal_guests');
    for(const entry of checkpoint.guests){
      const created=await json<{guest:{id:string;displayName:string};invitationPath:string;replayed:boolean}>(await owner.post(ownerRoot+'/guests',{data:{displayName:entry.displayName,key:entry.createKey},maxRedirects:0}),[200,201]);
      ensure(created.guest.displayName===entry.displayName&&/^\/invitation\/[A-Za-z\d_-]{43}$/.test(created.invitationPath)&&(!entry.guestId||entry.guestId===created.guest.id),'GUEST_IDENTITY_CHANGED');entry.guestId=created.guest.id;entry.invitationPath=created.invitationPath;await save();
      const personal='/api/collection/personal-invites/'+entry.invitationPath.split('/').pop();
      const invitation=await json<{guest:{id:string;displayName:string};book:{id:string}}>(await guest.get(personal,{maxRedirects:0}));ensure(invitation.guest.id===entry.guestId&&invitation.guest.displayName===entry.displayName&&invitation.book.id===config.bookId,'NAME_SUGGESTION_MISMATCH');
      const startBody={key:entry.startKey,name:entry.displayName,deviceId:entry.deviceId};
      const started=await json<{pageId:string;inviteToken:string}>(await guest.post(personal+'/start',{data:startBody,maxRedirects:0}),[200,201]);ensure(!entry.pageId||entry.pageId===started.pageId,'PAGE_REPLAY_CHANGED');entry.pageId=started.pageId;entry.pageToken=started.inviteToken;await save();
      const repeated=await json<{pageId:string;inviteToken:string;replayed:boolean}>(await guest.post(personal+'/start',{data:startBody,maxRedirects:0}));ensure(repeated.replayed&&repeated.pageId===entry.pageId&&repeated.inviteToken===entry.pageToken,'PERSONAL_START_DUPLICATED');
      const root='/api/collection/invites/'+entry.pageToken;
      let bootstrap=await json<{state:string;pageVersion:number;groupId:string;bookId:string;sender:{name:string;guestId:string};events:{id:string}[];locations:{id:string}[]}>(await guest.get(root,{maxRedirects:0}));
      ensure(bootstrap.groupId===entry.pageId&&bootstrap.bookId===config.bookId&&bootstrap.sender.guestId===entry.guestId,'GUEST_ASSOCIATION_MISMATCH');
      const assets=local.map(asset=>({...asset,id:entry.fileIds[asset.kind]}));
      if(bootstrap.state!=='submitted'){
        const sender=await json<{name:string;guestId:string;invitedName:string}>(await guest.put(root+'/sender',{data:{name:entry.senderName},maxRedirects:0}));ensure(sender.name===entry.senderName&&sender.guestId===entry.guestId&&sender.invitedName===entry.displayName,'SENDER_CORRECTION_CHANGED_INVITATION');
        stage('upload_'+(entry===checkpoint.guests[0]?'first':'second'));
        for(const asset of assets){const input={id:asset.id,kind:asset.kind,fileName:asset.fileName,mimeType:asset.mimeType,byteLength:asset.bytes.length,sha256:asset.sha256};let file=(await json<{file:File}>(await guest.post(root+'/files',{data:input,maxRedirects:0}),[200,201])).file;
          ensure(file.id===asset.id&&file.sha256===asset.sha256&&file.chunkBytes>0&&file.chunkBytes<=1048576,'UPLOAD_CONTRACT_MISMATCH');
          const beginReplay=await json<{replayed:boolean}>(await guest.post(root+'/files',{data:input,maxRedirects:0}));ensure(beginReplay.replayed,'FILE_BEGIN_DUPLICATED');
          if(file.state==='uploading')for(let index=0;index<file.chunkCount;index++){if(file.receivedChunks.includes(index))continue;const bytes=asset.bytes.subarray(index*file.chunkBytes,(index+1)*file.chunkBytes);file=(await json<{file:File}>(await guest.put(`${root}/files/${asset.id}/chunks/${index}`,{data:bytes,headers:{'Content-Type':'application/octet-stream'},maxRedirects:0}))).file;if(index===0){const replay=await json<{file:File}>(await guest.put(`${root}/files/${asset.id}/chunks/${index}`,{data:bytes,headers:{'Content-Type':'application/octet-stream'},maxRedirects:0}));ensure(replay.file.receivedChunks.filter(value=>value===0).length===1,'CHUNK_REPLAY_DUPLICATED');}}
          if(file.state!=='ready'&&file.state!=='processing')file=(await json<{file:File}>(await guest.post(`${root}/files/${asset.id}/complete`,{data:{},maxRedirects:0}))).file;
          ensure(file.originalVerified&&file.sha256===asset.sha256&&(asset.kind==='photo'?file.state==='ready':['processing','ready'].includes(file.state)),'RECEIVED_ORIGINAL_NOT_VERIFIED');
        }
        const page=await json<{id:string;bookId:string;version:number;canvasData:{objects?:unknown[]}}>(await guest.get('/api/page-invites/'+entry.pageToken,{maxRedirects:0}));ensure(page.id===entry.pageId&&page.bookId===config.bookId,'CANVAS_SCOPE_MISMATCH');
        const photo=assets.find(asset=>asset.kind==='photo')!,small=await sharp(photo.bytes).resize(320,210).jpeg().toBuffer(),src='data:image/jpeg;base64,'+small.toString('base64');
        const preview=await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#fffaf2"/><text x="35" y="60" font-family="sans-serif" font-size="28" fill="#23402c">Fiktív személyes emlék</text><text x="35" y="105" font-family="sans-serif" font-size="22" fill="#23402c">${entry.senderName}</text><path d="M40 145 Q120 205 200 145 Q280 85 360 145" stroke="#2f7d62" stroke-width="6" fill="none"/><image href="${src}" x="45" y="220" width="320" height="210"/></svg>`)).jpeg().toBuffer(),previewDataUrl='data:image/jpeg;base64,'+preview.toString('base64');
        const canvas={version:'7.4.0',background:'#fffaf2',objects:[{type:'Textbox',version:'7.4.0',originX:'left',originY:'top',left:35,top:25,width:520,fontSize:28,fill:'#23402c',text:'Fiktív személyes emlék\n'+entry.senderName},{type:'Path',version:'7.4.0',originX:'left',originY:'top',left:40,top:115,stroke:'#2f7d62',strokeWidth:6,fill:null,path:[['M',0,0],['Q',80,60,160,0],['Q',240,-60,320,0]]},{type:'Image',version:'7.4.0',originX:'left',originY:'top',left:45,top:220,width:320,height:210,src,collectionAssetId:photo.id}]};
        const wanted=fingerprint(canvas);ensure(!entry.canvasHash||entry.canvasHash===wanted,'CANVAS_FIXTURE_CHANGED');
        if(fingerprint(page.canvasData)!==wanted){ensure(!page.canvasData.objects?.length,'EXISTING_CANVAS_OVERWRITE_DENIED');const saved=await json<{success:boolean;newVersion:number}>(await guest.put('/api/page-invites/'+entry.pageToken,{data:{canvasData:canvas,previewDataUrl,expectedVersion:page.version},maxRedirects:0}));ensure(saved.success&&saved.newVersion===page.version+1,'CANVAS_SAVE_FAILED');page.version=saved.newVersion;}
        entry.canvasHash=wanted;entry.commit??={key:entry.commitKey,expectedVersion:page.version,eventIds:bootstrap.events.slice(0,1).map(item=>item.id),locationIds:bootstrap.locations.slice(0,1).map(item=>item.id),authorShareApproved:false,previewDataUrl};await save();
      }
      ensure(entry.commit&&entry.canvasHash,'COMMIT_CHECKPOINT_REQUIRED');
      const receipt=await json<{accepted:boolean;submissionId:string;groupId:string}>(await guest.post(root+'/commit',{data:entry.commit,maxRedirects:0}));ensure(receipt.accepted&&receipt.groupId===entry.pageId&&uuid.test(receipt.submissionId),'COMMIT_NOT_ACKNOWLEDGED');ensure(!entry.submissionId||entry.submissionId===receipt.submissionId,'SUBMISSION_CHANGED');entry.submissionId=receipt.submissionId;await save();
      const replay=await json<{submissionId:string;replayed:boolean}>(await guest.post(root+'/commit',{data:entry.commit,maxRedirects:0}));ensure(replay.replayed&&replay.submissionId===entry.submissionId,'COMMIT_DUPLICATED');
      bootstrap=await json<typeof bootstrap>(await guest.get(root,{maxRedirects:0}));ensure(bootstrap.state==='submitted'&&bootstrap.sender.name===entry.senderName,'SUBMISSION_NOT_DURABLE');
    }
    ensure(checkpoint.guests[0].invitationPath!==checkpoint.guests[1].invitationPath&&checkpoint.guests[0].guestId!==checkpoint.guests[1].guestId,'PERSONAL_LINKS_MERGED');
    stage('background_and_selections');
    let listing=await list();for(let attempt=0;attempt<120;attempt++){const ready=checkpoint.guests.every(entry=>listing.sessions.find(s=>s.groupId===entry.pageId)?.files.every(file=>file.state==='ready'));if(ready)break;ensure(!checkpoint.guests.some(entry=>listing.sessions.find(s=>s.groupId===entry.pageId)?.files.some(file=>file.state==='failed')),'BACKGROUND_DECODE_FAILED');await new Promise(r=>setTimeout(r,1000));listing=await list();}
    for(const entry of checkpoint.guests){const session=listing.sessions.find(s=>s.groupId===entry.pageId);ensure(session?.files.length===3&&session.files.every(file=>file.state==='ready')&&session.guestId===entry.guestId&&session.sender===entry.senderName&&session.invitedName===entry.displayName&&fingerprint(session.canvasData)===entry.canvasHash,'OWNER_GROUP_MISMATCH');ensure(session.elements.filter(e=>e.kind==='written').length===2,'WRITTEN_ELEMENTS_MISSING');
      const eligible=session.elements.filter(e=>e.selectionAvailable);ensure(eligible.length===3&&!session.elements.filter(e=>['audio','video'].includes(e.kind)).some(e=>e.selectionAvailable),'SELECTION_SCOPE_INVALID');
      for(const element of eligible){const path=`${ownerRoot}/groups/${entry.pageId}/elements/${element.id}`;await json(await owner.put(path,{data:{selectedForBook:true},maxRedirects:0}));}
      const first=eligible[0];await json(await owner.put(`${ownerRoot}/groups/${entry.pageId}/elements/${first.id}`,{data:{selectedForBook:false},maxRedirects:0}));
      const reopened=(await list()).sessions.find(s=>s.groupId===entry.pageId)!;ensure(reopened.elements.find(e=>e.id===first.id)?.selectedForBook===false&&reopened.elements.filter(e=>e.selectedForBook).length===2,'SELECTION_REOPEN_FAILED');
      const av=session.elements.find(e=>e.kind==='video')!;await denied(await owner.put(`${ownerRoot}/groups/${entry.pageId}/elements/${av.id}`,{data:{selectedForBook:true},maxRedirects:0}),[409]);
    }
    report.checks.flow={personalGuests:2,uniqueLinks:true,nameCorrection:true,separateGuestIdentity:true,mixedSubmissionParts:5,queuedAv:true,idempotentStartUploadCommit:true,selectionPersisted:true,unselectionPersisted:true,audioVideoExcludedFromBook:true};
    stage('revocation_and_authorization');
    const revoked=checkpoint.revoked;
    if(!revoked.guestId){const created=await json<{guest:{id:string};invitationPath:string}>(await owner.post(ownerRoot+'/guests',{data:{displayName:revoked.displayName,key:revoked.createKey},maxRedirects:0}),[200,201]);revoked.guestId=created.guest.id;revoked.invitationPath=created.invitationPath;await save();}
    // Rotation is deliberate only for this marked fictional throwaway invitation.
    if(!revoked.rotationDone){revoked.priorInvitationPath=revoked.invitationPath;const rotated=await json<{invitationPath:string}>(await owner.post(`${ownerRoot}/guests/${revoked.guestId}/regenerate`,{data:{},maxRedirects:0}));revoked.invitationPath=rotated.invitationPath;revoked.rotationDone=true;await save();}
    if(revoked.priorInvitationPath)await denied(await guest.get('/api/collection/personal-invites/'+revoked.priorInvitationPath.split('/').pop(),{maxRedirects:0}));
    const revokedRoot='/api/collection/personal-invites/'+revoked.invitationPath!.split('/').pop();
    if(!revoked.pageId){const started=await json<{pageId:string;inviteToken:string}>(await guest.post(revokedRoot+'/start',{data:{key:revoked.startKey,name:revoked.displayName,deviceId:revoked.deviceId},maxRedirects:0}),[200,201]);revoked.pageId=started.pageId;revoked.pageToken=started.inviteToken;await save();}
    if(!revoked.revocationComplete){await json(await owner.post(`${ownerRoot}/guests/${revoked.guestId}/revoke`,{data:{},maxRedirects:0}));revoked.revocationComplete=true;await save();}
    for(const path of [revokedRoot,'/api/collection/invites/'+revoked.pageToken,'/api/page-invites/'+revoked.pageToken])await denied(await guest.get(path,{maxRedirects:0}),[404,410]);
    await denied(await guest.post(revokedRoot+'/start',{data:{key:randomUUID(),name:revoked.displayName,deviceId:revoked.deviceId},maxRedirects:0}),[404,410]);
    await denied(await anonymous.get(ownerRoot,{maxRedirects:0}));await denied(await owner.get('/api/my/books/outside-fictional-book/collection',{maxRedirects:0}));
    const [a,b]=checkpoint.guests;
    await denied(await guest.get(`/api/collection/invites/${a.pageToken}/files/${b.fileIds.photo}/original`,{maxRedirects:0}),[404]);
    await denied(await guest.get(`/api/collection/invites/${a.invitationPath!.split('/').pop()}/files/${a.fileIds.photo}/original`,{maxRedirects:0}),[404]);
    report.checks.authorization={revokedInvitation:true,revokedStartedPage:true,rotationInvalidatedOldLink:true,anonymousOwnerDenied:true,crossBookDenied:true,crossGuestOriginalDenied:true};
    stage('originals_zip_manifest');
    listing=await list();const manifest=await json<Listing>(await owner.get(ownerRoot+'/manifest.json',{maxRedirects:0}));
    const zip=await binary(await owner.get(ownerRoot+'/archive.zip',{maxRedirects:0})),archive=parseStoredZip(zip);ensure(archive.has('manifest.json')&&archive.has('snapshots.json'),'ZIP_MANIFEST_MISSING');
    let downloads=0;for(const entry of checkpoint.guests){ensure(manifest.sessions.some(session=>session.submissionId===entry.submissionId),'MANIFEST_SUBMISSION_MISSING');const session=listing.sessions.find(s=>s.groupId===entry.pageId)!;
      for(const asset of local){const file=session.files.find(f=>f.id===entry.fileIds[asset.kind])!;ensure(file.originalUrl===`${ownerRoot}/files/${file.id}/original`,'DOWNLOAD_SCOPE_MISMATCH');ensure(sha(await binary(await owner.get(file.originalUrl!,{maxRedirects:0})))===asset.sha256,'ORIGINAL_HASH_MISMATCH');
        const found=[...archive.entries()].find(([path])=>path.startsWith(`originals/${sha(entry.pageId!).slice(0,24)}/${file.id}.`));ensure(found&&sha(found[1])===asset.sha256,'ZIP_ORIGINAL_HASH_MISMATCH');downloads++;
        if(file.kind!=='photo'){ensure(file.playbackUrl===`${ownerRoot}/files/${file.id}/playback`,'PLAYBACK_SCOPE_MISMATCH');ensure((await binary(await owner.get(file.playbackUrl!,{headers:{Range:'bytes=0-63'},maxRedirects:0}),206)).length===64,'PLAYBACK_RANGE_FAILED');}
      }
    }
    const exported=JSON.stringify(manifest);for(const token of [config.guestToken,config.ownerTrialKey,...checkpoint.guests.map(entry=>entry.pageToken!),...checkpoint.guests.map(entry=>entry.invitationPath!.split('/').pop()!)])ensure(!exported.includes(token)&&!zip.includes(Buffer.from(token)),'EXPORT_CAPABILITY_LEAK');
    const expectedOriginals=listing.sessions.flatMap(session=>session.files.filter(file=>file.state!=='removed'&&file.originalUrl));ensure([...archive.keys()].filter(path=>path.startsWith('originals/')).length===expectedOriginals.length,'ZIP_NOT_COMPLETE');
    report.checks.downloads={newOriginals:downloads,allOriginals:expectedOriginals.length,zipEntries:archive.size,zipSha256:sha(zip),crcChecked:true,originalHashesMatch:true,manifestLinksPreserved:true};
    if(!args.includes('--skip-browser')){
      stage('automated_mobile_browser');browser=await chromium.launch({channel:'chrome'});const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'hu-HU',storageState:await owner.storageState()});await context.addInitScript(()=>localStorage.setItem('memorybook.appLanguage','hu'));
      let errors=0,unexpected=0;await context.route('**/*',async route=>{const r=route.request(),u=new URL(r.url());if(u.origin!==config.baseUrl||!['GET','HEAD','OPTIONS'].includes(r.method())){unexpected++;await route.abort();return;}await route.continue();});
      const page=await context.newPage();page.on('pageerror',()=>errors++);await page.goto(config.baseUrl+`/my-books/${config.bookId}/materials`,{waitUntil:'domcontentloaded'});await expect(page.getByRole('heading',{name:'Beérkezett anyagok',exact:true})).toBeVisible();
      for(const entry of checkpoint.guests){await page.getByLabel('Meghívott vendég / család',{exact:true}).selectOption(entry.guestId!);for(const kind of ['photo','written','audio','video']){await page.getByLabel('Emlék típusa',{exact:true}).selectOption(kind);await expect(page.locator('[data-collection-session]')).toHaveCount(1);const card=page.locator(`[data-collection-session="${entry.pageId}"]`);await expect(card).toBeVisible();if(kind==='written')await expect(card.getByRole('heading',{name:'Kézírásos emlék',exact:true})).toBeVisible();}}
      await page.getByRole('button',{name:'Szűrők törlése',exact:true}).click();await page.getByRole('button',{name:'Hangok és videók',exact:true}).click();await page.getByLabel('Meghívott vendég / család',{exact:true}).selectOption(checkpoint.guests[0].guestId!);
      for(const kind of ['audio','video']){const media=page.locator(`[data-collection-session="${checkpoint.guests[0].pageId}"] ${kind}`);await expect(media).toHaveCount(1);await media.evaluate(async node=>{const player=node as HTMLMediaElement;player.muted=true;await player.play();await new Promise(r=>setTimeout(r,300));if(player.currentTime<=0||player.error)throw new Error('PLAYBACK_FAILED');player.pause();});}
      ensure(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'MOBILE_OVERFLOW');await page.screenshot({path:resolve(dir,'owner-mobile-media.png'),fullPage:true});
      await page.getByRole('button',{name:'Szűrők törlése',exact:true}).click();await page.getByLabel('Meghívott vendég / család',{exact:true}).selectOption(checkpoint.guests[0].guestId!);await page.screenshot({path:resolve(dir,'owner-mobile-mixed.png'),fullPage:true});
      const guestContext=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'hu-HU'});for(let index=0;index<checkpoint.guests.length;index++){const invitation=await guestContext.newPage();await invitation.goto(config.baseUrl+checkpoint.guests[index].invitationPath,{waitUntil:'domcontentloaded'});await expect(invitation.getByRole('button',{name:'Emléket küldök',exact:true})).toBeVisible();ensure(await invitation.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'INVITATION_MOBILE_OVERFLOW');await invitation.screenshot({path:resolve(dir,`invitation-mobile-${index+1}.png`),fullPage:true});}
      ensure(errors===0&&unexpected===0,'BROWSER_UNEXPECTED_ACTIVITY');report.checks.browser={viewport:'390x844',combinedGuestTypeFilters:true,mixedHandwriting:true,audioVideoPlayback:true,noOverflow:true,physicalDevice:false};
    }
    stage('preservation');const final=await list();for(const previous of checkpoint.preexisting!){const found=final.sessions.find(session=>session.groupId===previous.groupId);ensure(fingerprint(found)===fingerprint(previous),'PREEXISTING_SUBMISSION_CHANGED');}ensure(fingerprint(await originals(final))===fingerprint(checkpoint.preexistingOriginals),'PREEXISTING_ORIGINALS_CHANGED');
    for(const entry of checkpoint.guests)ensure(final.sessions.filter(session=>session.groupId===entry.pageId&&session.submissionId===entry.submissionId).length===1,'DUPLICATE_SUBMISSION');
    const guests=await json<{guests:{id:string;displayName:string}[]}>(await owner.get(ownerRoot+'/guests',{maxRedirects:0}));for(const entry of checkpoint.guests)ensure(guests.guests.find(g=>g.id===entry.guestId)?.displayName===entry.displayName,'INVITED_NAME_OVERWRITTEN');
    const retainedGeneral=await json<{bookId:string}>(await guest.get('/api/invites/'+config.guestToken,{maxRedirects:0}));ensure(retainedGeneral.bookId===config.bookId,'GENERAL_LINK_CHANGED');
    report.checks.preservation={existingSubmissions:checkpoint.preexisting!.length,existingOriginals:checkpoint.preexistingOriginals!.length,unchanged:true,generalLinkStillWorks:true};
    await writeFile(resolve(dir,'active-invitation-links.local.json'),JSON.stringify(checkpoint.guests.map(entry=>({name:entry.displayName,url:config.baseUrl+entry.invitationPath,guestId:entry.guestId,pageId:entry.pageId})),null,2),{mode:0o600});
    report.status='PASS';report.stage='complete';
  }catch(error){report.status='INCOMPLETE';report.errorCode=error instanceof Error&&/^[A-Z][A-Z0-9_]{1,100}$/.test(error.message)?error.message:'PERSONAL_HTTPS_INCOMPLETE';}
  finally{await browser?.close();for(const context of contexts)await context.dispose();await save();await writeFile(reportPath,JSON.stringify(report,null,2));await writeFile(resolve(dir,'verification-'+report.at.replace(/[^\d]/g,'')+'.json'),JSON.stringify(report,null,2),{flag:'wx'});console.log(JSON.stringify(report));if(report.status==='INCOMPLETE')process.exitCode=1;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)await main().catch(error=>{console.error(JSON.stringify({status:'INCOMPLETE',errorCode:error instanceof Error&&/^[A-Z][A-Z0-9_]{1,100}$/.test(error.message)?error.message:'PERSONAL_HTTPS_INPUT_ERROR'}));process.exitCode=1;});
