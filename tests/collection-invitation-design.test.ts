import {after,before,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import express from 'express';
import type {Server} from 'node:http';
import {createCollectionInvitations} from '../server/collection/invitations';
import {createCollectionRouter} from '../server/collection/router';
import {parseInvitationDesign,readStoredInvitationDesign} from '../server/collection/invitation-design';
import {migrateCollection} from '../server/collection/schema';
import {initializeCollectionFixture,seedCollectionPage} from './collection-fixture';
import {invitationDesignFixture} from './collection-invitation-design-fixture';
import {INVITATION_BACKGROUND_IDS} from '../shared/invitation-design';
import {parseStoredZip} from '../scripts/verify-collection-https';

const connectionString=process.env.DATABASE_URL||'postgresql://memorybook_test@127.0.0.1:5432/memorybook_wedding_test',url=new URL(connectionString);
if(!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||!url.pathname.endsWith('_test')||process.env.WEDDING_LOCAL_DATABASE_ACK!=='yes')throw Error('Local acknowledged test database required');
const schema='invitation_design_'+randomUUID().replaceAll('-',''),admin=new Pool({connectionString}),pool=new Pool({connectionString,options:`-c search_path=${schema}`});
const env={NODE_ENV:'test',BETTER_AUTH_SECRET:'fictional-design-signing-secret-123456789'},service=createCollectionInvitations(pool,env);
let server:Server,base:string;
before(async()=>{await admin.query(`CREATE SCHEMA ${schema}`);await initializeCollectionFixture(pool);const app=express();app.use(createCollectionRouter({pool,env,getSession:async req=>req.get('x-test-owner')?{user:{id:req.get('x-test-owner')!}}:null}));server=app.listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',r));const address=server.address();assert.ok(address&&typeof address!=='string');base='http://127.0.0.1:'+address.port;});
after(async()=>{if(server)await new Promise<void>(r=>server.close(()=>r()));await pool.end();await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);await admin.end();});
const owner=(bookId:string,ownerId='owner-a')=>({bookId,ownerId});
const settings=(expectedRevision:number)=>({expectedRevision,coupleNames:'Fiktív Anna és Bence',invitationText:'Fiktív közös meghívó',eventDate:'2027-06-12T15:00',eventLocation:'Fiktív kert'});
async function call(path:string,body?:unknown,ownerId?:string,method?:string,origin?:string){return fetch(base+path,{method:method||(body===undefined?'GET':'PUT'),headers:{...(ownerId?{'x-test-owner':ownerId}:{}),...(body===undefined?{}:{'Content-Type':'application/json',Origin:origin||base})},body:body===undefined?undefined:JSON.stringify(body)});}

test('design validator accepts the exact versioned catalog and preserves editable two-page geometry',()=>{
 const design=invitationDesignFixture(),parsed=parseInvitationDesign(design);assert.deepEqual(parsed,design);assert.notEqual(parsed,design);assert.notEqual(parsed!.pages.front[0],design.pages.front[0]);assert.equal(parseInvitationDesign(null),null);
 assert.equal(INVITATION_BACKGROUND_IDS.length,55);for(const id of INVITATION_BACKGROUND_IDS)assert.equal(parseInvitationDesign({...design,background:{...design.background,id}})!.background.id,id);
 const uppercase={...design,background:{...design.background,baseColor:'#FFFFFF'}};assert.equal(parseInvitationDesign(uppercase)!.background.baseColor,'#ffffff');assert.equal(readStoredInvitationDesign({version:999}),null);
});

test('design validator rejects active content, arbitrary catalog paths, impossible geometry and oversized documents',()=>{
 const design=invitationDesignFixture(),object=design.pages.front[0],badObjects=[{...object,type:'image',src:'https://example.invalid/x'}, {...object,fontId:'url(https://example.invalid/font)'},{...object,color:'red; background:url(x)'},{...object,rotation:Infinity},{...object,x:NaN},{...object,width:-1},{...object,fontWeight:500},{...object,style:{backgroundImage:'url(x)'}},{...object,content:{kind:'html',text:'<script>bad()</script>'}},{...object,content:{kind:'field',field:'ownerSecret'}},{...object,content:{kind:'field',field:'guestName',suffix:'\u0000'}}];
 for(const item of badObjects)assert.throws(()=>parseInvitationDesign({...design,pages:{...design.pages,front:[item]}}),{code:'INVALID_INVITATION_DESIGN'});
 for(const invalid of [{...design,width:561},{...design,catalogVersion:2},{...design,pages:{...design.pages,third:[]}},{...design,background:{...design.background,id:'../../private'}},{...design,background:{...design.background,id:'https://example.invalid/x'}},{...design,pages:{front:[object],details:[object]}},{...design,script:'x'},{...design,pages:{front:Array.from({length:31},(_,i)=>({...object,id:'item-'+i})),details:[]}}])assert.throws(()=>parseInvitationDesign(invalid),{code:'INVALID_INVITATION_DESIGN'});
 assert.throws(()=>parseInvitationDesign({...design,pages:{front:Array.from({length:20},(_,i)=>({...object,id:'large-'+i,content:{kind:'literal',text:'á'.repeat(3900)}})),details:[]}}),{code:'INVITATION_DESIGN_TOO_LARGE'});
});

test('saved design survives reopen and old clients; public personalized view uses only stored design without rewriting source',async()=>{
 const b=await seedCollectionPage(pool),actor=owner(b.bookId),original=(await pool.query('SELECT * FROM pages WHERE id=$1',[b.pageId])).rows[0];assert.equal((await service.getSettings(actor)).design,null);assert.equal((await pool.query('SELECT count(*)::int n FROM collection_invitation_settings WHERE book_id=$1',[b.bookId])).rows[0].n,0);
 const first=await service.saveSettings(actor,settings(0));assert.equal(first.revision,1);assert.equal(first.design,null);const design=invitationDesignFixture(),saved=await service.saveSettings(actor,{...settings(1),design});assert.equal(saved.revision,2);assert.deepEqual(await createCollectionInvitations(pool,env).getSettings(actor),saved);
 const people=[];for(const name of ['Fiktív első vendég','Fiktív második család']){const result=await service.create(actor,{displayName:name,key:randomUUID()});people.push({name,token:result.invitationPath!.split('/').at(-1)!});}
 for(const person of people){const response=await call('/api/collection/personal-invites/'+person.token+'?edit=true&design=untrusted');assert.equal(response.status,200);const visible=await response.json();assert.equal(visible.guest.displayName,person.name);assert.deepEqual(visible.invitation.design,design);assert.equal(JSON.stringify(visible.invitation.design).includes(person.name),false);}
 const legacy=await service.saveSettings(actor,{...settings(2),eventLocation:'Fiktív javított hely'});assert.equal(legacy.revision,3);assert.deepEqual(legacy.design,design);await migrateCollection(pool);assert.deepEqual((await service.getSettings(actor)).design,design);assert.deepEqual((await pool.query('SELECT * FROM pages WHERE id=$1',[b.pageId])).rows[0],original);
 const reset=await service.saveSettings(actor,{...settings(3),design:null});assert.equal(reset.revision,4);assert.equal(reset.design,null);assert.equal((await service.publicInvite(people[0].token)).invitation.design,null);
});

test('one revision serializes design and text edits; guest and cross-book callers cannot save with edit query flags',async()=>{
 const b=await seedCollectionPage(pool),root=`/api/my/books/${b.bookId}/collection/invitation`,design=invitationDesignFixture(),other={...design,background:{...design.background,id:'flower-1'}};
 const [a,z]=await Promise.all([call(root,{...settings(0),design},'owner-a'),call(root,{...settings(0),design:other},'owner-a')]);assert.deepEqual([a.status,z.status].sort(),[200,409]);const stored=await service.getSettings(owner(b.bookId));assert.equal(stored.revision,1);assert.deepEqual(stored.design,(a.status===200?design:other));
 assert.equal((await call(root+'?edit=true',{...settings(1),design})).status,401);assert.equal((await call(root,{...settings(1),design},'owner-b')).status,404);assert.equal((await call(root,{...settings(1),design},'owner-a','PUT','https://foreign.invalid')).status,403);assert.equal((await call(root,{...settings(1),design:{...design,width:12}},'owner-a')).status,400);
 const guest=await service.create(owner(b.bookId),{displayName:'Fiktív visszavont vendég',key:randomUUID()}),token=guest.invitationPath!.split('/').at(-1)!;assert.equal((await call('/api/collection/personal-invites/'+token,{...settings(1),design},undefined,'PUT')).status,404);await service.change(owner(b.bookId),guest.guest.id,false);assert.equal((await call('/api/collection/personal-invites/'+token)).status,410);assert.deepEqual((await service.getSettings(owner(b.bookId))),stored);
});

test('owner list, manifest and full archive include the saved design without capability secrets',async()=>{
 const b=await seedCollectionPage(pool),actor=owner(b.bookId),design=invitationDesignFixture();await service.saveSettings(actor,{...settings(0),design});const made=await service.create(actor,{displayName:'Fiktív exportvendég',key:randomUUID()}),token=made.invitationPath!.split('/').at(-1)!,root=`/api/my/books/${b.bookId}/collection`;
 const list=await(await call(root,undefined,'owner-a')).json(),manifest=await(await call(root+'/manifest.json',undefined,'owner-a')).json();assert.deepEqual(list.invitation.design,design);assert.deepEqual(manifest.invitation,list.invitation);const response=await call(root+'/archive.zip',undefined,'owner-a');assert.equal(response.status,200);const bytes=Buffer.from(await response.arrayBuffer()),archive=parseStoredZip(bytes),snapshot=JSON.parse(archive.get('manifest.json')!.toString('utf8'));assert.deepEqual(snapshot.invitation,list.invitation);assert.ok(archive.has('snapshots.json'));assert.equal(bytes.includes(Buffer.from(token)),false);assert.equal(bytes.includes(Buffer.from(env.BETTER_AUTH_SECRET)),false);
});

test('unknown stored design fails safe on read and old client saves preserve its original JSON',async()=>{
 const b=await seedCollectionPage(pool),actor=owner(b.bookId);await service.saveSettings(actor,settings(0));const unknown={version:99,privateUnknownProperty:'retained future data'};await pool.query('UPDATE collection_invitation_settings SET design_json=$2 WHERE book_id=$1',[b.bookId,unknown]);assert.equal((await service.getSettings(actor)).design,null);await service.saveSettings(actor,settings(1));assert.deepEqual((await pool.query('SELECT design_json FROM collection_invitation_settings WHERE book_id=$1',[b.bookId])).rows[0].design_json,unknown);
});
