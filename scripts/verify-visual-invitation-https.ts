// Explicit visual-design acceptance for the existing fictional collection pilot.
// --verify-only never sends an application write; authentication only sets a cookie.
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium,webkit,expect,request,type APIRequestContext,type APIResponse,type BrowserContext,type Page} from '@playwright/test';
import type {InvitationDesign,InvitationTextObject} from '../shared/invitation-design';
import {INVITATION_BACKGROUND_IDS} from '../shared/invitation-design';
import {defaultInvitationDesign} from '../src/collection/invitation-default-design';
import {collectionPilotOrigin,validateCollectionHttpsConfig} from './verify-collection-https';

export type VisualSettings={revision:number;coupleNames:string;invitationText:string;eventDate:string;eventLocation:string;design:InvitationDesign|null};
type Asset={id:string;file:string;bytes:number;sha256:string};
type FontAsset={file:string;bytes:number;sha256:string};
type Link={name:string;url:string;guestId:string;pageId:string};
type File={id:string;sha256:string;byteLength:number;originalUrl:string|null};
type Listing={book:{id:string};sessions:{groupId:string;files:File[]}[];invitation?:unknown};
type LayoutRepair={requestedAt:string;previousSettings:VisualSettings;previousDesign:InvitationDesign;nextDesign:InvitationDesign;appliedSettings?:VisualSettings};
type Checkpoint={version:1;origin:string;bookId:string;design:InvitationDesign;beforeSettings?:VisualSettings;expectedSettings?:VisualSettings;listingHash?:string;guestsHash?:string;originals?:{id:string;sha256:string;bytes:number}[];assets?:Asset[];fonts?:FontAsset[];catalogSha256?:string;activeLinkHashes?:string[];layoutRepairs?:LayoutRepair[]};
const sha=(value:Buffer|string)=>createHash('sha256').update(value).digest('hex');
const canonical=(value:unknown):unknown=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,canonical(item)])):value;
export const visualFingerprint=(value:unknown)=>sha(JSON.stringify(canonical(value)));
function listingFingerprint(value:Listing){const preserved={...value};delete preserved.invitation;return visualFingerprint(preserved);}
function metadataFingerprint({coupleNames,invitationText,eventDate,eventLocation}:VisualSettings){return visualFingerprint({coupleNames,invitationText,eventDate,eventLocation});}
function pilotDesign(){const design=defaultInvitationDesign();design.background={id:'watercolor-5',baseColor:'#fcfaf5',patternColor:null};return design;}
function ensure(value:unknown,code:string):asserts value{if(!value)throw new Error(code);}

export function visualFixtureDesign():InvitationDesign{
  const text=(id:string,y:number,content:InvitationTextObject['content'],size=24):InvitationTextObject=>({id,type:'text',x:70,y,width:420,rotation:0,content,fontId:'georgia',fontSize:size,fontWeight:400,fontStyle:'normal',align:'center',color:'#263d31',lineHeight:1.3,letterSpacing:0});
  return{version:1,catalogVersion:1,width:560,height:780,background:{id:'original-botanical-sage',baseColor:'#f6f7ee',patternColor:null},pages:{front:[text('visual-couple',120,{kind:'field',field:'coupleNames'},40),text('visual-message',260,{kind:'field',field:'invitationText'},22),text('visual-guest',390,{kind:'field',field:'guestName'},28),{...text('visual-note',570,{kind:'literal',text:'Fiktív vizuális meghívópróba'},20),rotation:-3,fontStyle:'italic'}],details:[text('visual-details-title',110,{kind:'literal',text:'Ünnepeljünk együtt!'},34),text('visual-date',260,{kind:'field',field:'eventDate',prefix:'Időpont: '},24),text('visual-location',380,{kind:'field',field:'eventLocation',prefix:'Helyszín: '},24)]}};
}

/** OS sharing and clipboard are mocked: these tests never actually send a link. */
function visualShareMock({native}:{native:boolean}){
    const probe:{shared:{title?:string;url?:string}[];copied:string[]}={shared:[],copied:[]};
    Object.defineProperty(window,'__visualShareProbe',{value:probe,configurable:true});
    Object.defineProperty(navigator,'share',{configurable:true,value:native?async(data:{title?:string;url?:string})=>{probe.shared.push(data);}:undefined});
    const clipboard={async writeText(value:string){probe.copied.push(value);}};Object.defineProperty(navigator,'clipboard',{configurable:true,get(){return clipboard;}});
    return navigator.clipboard===clipboard;
}
export async function installVisualShareMock(context:BrowserContext,native:boolean){await context.addInitScript(visualShareMock,{native});}
/** Verify the mock in the loaded document before triggering share controls.
 * Method syntax avoids TSX's closure-local __name helper in serialized scripts. */
export async function armVisualShareMock(page:Page,native:boolean){ensure(await page.evaluate(visualShareMock,{native}),'SHARE_MOCK_NOT_INSTALLED');}
export async function visualShareProbe(page:Page){return page.evaluate(()=>(window as unknown as {__visualShareProbe:{shared:{title?:string;url?:string}[];copied:string[]}}).__visualShareProbe);}
export async function waitVisualReady(page:Page,pageId:'front'|'details'='front'){
  await expect(page.locator(`[data-invitation-page="${pageId}"]`).first()).toBeVisible();
  await page.locator(`[data-invitation-page="${pageId}"]`).first().evaluate(async root=>{await document.fonts.ready;await Promise.all([...document.images].map(image=>image.complete?Promise.resolve():image.decode()));for(const match of getComputedStyle(root).backgroundImage.matchAll(/url\((?:"([^"]*)"|'([^']*)'|([^)]*))\)/g)){const image=new Image();image.src=match[1]||match[2]||match[3];await image.decode();}});
}
export async function visualRendererSnapshot(page:Page,pageId:'front'|'details'){
  await waitVisualReady(page,pageId);
  return page.locator(`[data-invitation-page="${pageId}"]`).first().evaluate(root=>({
    backgroundColor:getComputedStyle(root).backgroundColor,backgroundImage:getComputedStyle(root).backgroundImage,
    items:[...root.querySelectorAll<HTMLElement>('[data-invitation-item]')].map(item=>{const style=getComputedStyle(item);return{id:item.dataset.invitationItem,text:item.innerText,fontFamily:style.fontFamily,fontSize:style.fontSize,fontWeight:style.fontWeight,fontStyle:style.fontStyle,color:style.color,textAlign:style.textAlign,lineHeight:style.lineHeight,letterSpacing:style.letterSpacing,left:style.left,top:style.top,width:style.width,transform:style.transform};}),
  }));
}
async function optional<T>(path:string):Promise<T|null>{try{return JSON.parse(await readFile(path,'utf8')) as T;}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return null;throw error;}}
async function json<T>(response:APIResponse,allowed=[200]):Promise<T>{try{ensure(allowed.includes(response.status()),'HTTP_STATUS_'+response.status());return await response.json() as T;}finally{await response.dispose();}}
async function bytes(response:APIResponse){try{ensure(response.status()===200,'ASSET_HTTP_STATUS_'+response.status());return await response.body();}finally{await response.dispose();}}

async function main(){
  const args=process.argv.slice(2),configArg=args.find(value=>value.endsWith('.local.json')),modes=['--prepare-only','--run','--verify-only','--repair-default-layout'].filter(mode=>args.includes(mode));
  ensure(configArg&&modes.length===1&&args.every(value=>value===configArg||modes.includes(value)||value==='--chromium-only'),'EXPLICIT_CONFIG_AND_MODE_REQUIRED');
  const config=validateCollectionHttpsConfig(JSON.parse(await readFile(resolve(configArg),'utf8'))),dir=resolve('test-results/visual-invitation-live');await mkdir(dir,{recursive:true});
  const path=resolve(dir,'checkpoint.local.json'),checkpoint=await optional<Checkpoint>(path)||{version:1,origin:collectionPilotOrigin,bookId:config.bookId,design:pilotDesign()};
  ensure(checkpoint.version===1&&checkpoint.origin===config.baseUrl&&checkpoint.bookId===config.bookId,'CHECKPOINT_SCOPE_MISMATCH');
  // Preparation may refresh an unexecuted plan. Once a baseline exists, never
  // silently replace the saved plan or another person's actual design.
  if(!checkpoint.beforeSettings)checkpoint.design=pilotDesign();
  const save=async()=>{await writeFile(path+'.pending',JSON.stringify(checkpoint,null,2),{mode:0o600});await rename(path+'.pending',path);};
  const report:{status:string;stage:string;at:string;checks:Record<string,unknown>;applicationWrites:number;physicalPhones:string;errorCode?:string}={status:'PREPARED',stage:'local_assets',at:new Date().toISOString(),checks:{},applicationWrites:0,physicalPhones:'NOT_TESTED'};
  const contexts:APIRequestContext[]=[];
  try{
    const evidence=JSON.parse(await readFile('docs/INVITATION_ASSETS_20261203.json','utf8')) as {catalogIds:string[];assets:Asset[]};
    ensure(evidence.catalogIds.length===55&&new Set(evidence.catalogIds).size===55&&visualFingerprint([...evidence.catalogIds].sort())===visualFingerprint([...INVITATION_BACKGROUND_IDS].sort()),'CATALOG_IDS_INVALID');
    for(const asset of evidence.assets){ensure(/^invitation-backgrounds\/[a-z\d-]+\.(?:png|webp)$/.test(asset.file),'ASSET_PATH_INVALID');const data=await readFile(resolve('public',asset.file));ensure(data.length===asset.bytes&&sha(data)===asset.sha256,'LOCAL_ASSET_HASH_MISMATCH');}
    const fontEvidence=JSON.parse(await readFile('docs/INVITATION_FONTS_20261203.json','utf8')) as {files:FontAsset[]},fonts=fontEvidence.files.map(({file,bytes,sha256})=>({file,bytes,sha256}));ensure(fonts.length===10,'FONT_ASSETS_REQUIRED');for(const font of fonts){ensure(/^public\/invitation-fonts\/[a-z-]+\.woff2$/.test(font.file),'FONT_PATH_INVALID');const data=await readFile(font.file);ensure(data.length===font.bytes&&sha(data)===font.sha256,'LOCAL_FONT_HASH_MISMATCH');}ensure(!checkpoint.fonts||visualFingerprint(checkpoint.fonts)===visualFingerprint(fonts),'CHECKPOINT_FONTS_CHANGED');checkpoint.fonts=fonts;report.checks.fonts={files:fonts.length,sha256:visualFingerprint(fonts),localBytesVerified:true};
    const catalogSha256=sha(await readFile('src/collection/invitation-backgrounds.json'));
    ensure(!checkpoint.catalogSha256||checkpoint.catalogSha256===catalogSha256,'CHECKPOINT_CATALOG_CHANGED');checkpoint.catalogSha256=catalogSha256;
    ensure(!checkpoint.assets||visualFingerprint(checkpoint.assets)===visualFingerprint(evidence.assets),'CHECKPOINT_ASSETS_CHANGED');checkpoint.assets=evidence.assets;await save();report.checks.catalog={backgrounds:55,rasters:evidence.assets.length,sha256:visualFingerprint(evidence.assets),catalogSha256,localBytesVerified:true};
    if(modes[0]==='--prepare-only')return;
    ensure(!['--verify-only','--repair-default-layout'].includes(modes[0])||checkpoint.expectedSettings&&checkpoint.listingHash&&checkpoint.guestsHash&&checkpoint.originals,'SAVED_RUN_REQUIRED');
    const links=JSON.parse(await readFile('test-results/personal-invites-live/active-invitation-links.local.json','utf8')) as Link[];
    ensure(links.length===2&&links.every(link=>{const u=new URL(link.url);return u.origin===config.baseUrl&&/^\/invitation\/[A-Za-z\d_-]{43}$/.test(u.pathname)&&!u.search&&!u.hash;}),'EXACT_ORIGINAL_PERSONAL_LINKS_REQUIRED');
    const linkHashes=links.map(link=>sha(link.url));ensure(!checkpoint.activeLinkHashes||visualFingerprint(checkpoint.activeLinkHashes)===visualFingerprint(linkHashes),'ORIGINAL_PERSONAL_LINK_CHANGED');checkpoint.activeLinkHashes=linkHashes;await save();
    report.status='RUNNING';report.stage='baseline';
    for(let i=0;i<2;i++)contexts.push(await request.newContext({baseURL:config.baseUrl,timeout:90000,extraHTTPHeaders:{Origin:config.baseUrl}}));const [owner,guest]=contexts;
    const redeemed=await json<{success:boolean;bookId:string}>(await owner.post('/api/pilot/collection-trial/redeem',{data:{key:config.ownerTrialKey},maxRedirects:0}));ensure(redeemed.success&&redeemed.bookId===config.bookId,'OWNER_SCOPE_MISMATCH');
    const root=`/api/my/books/${config.bookId}/collection`,settingsPath=root+'/invitation',listing=()=>owner.get(root,{maxRedirects:0}).then(response=>json<Listing>(response)),guests=()=>owner.get(root+'/guests',{maxRedirects:0}).then(response=>json<unknown>(response));
    async function originals(data:Listing){const result=[];for(const session of data.sessions)for(const file of session.files){if(!file.originalUrl)continue;ensure(file.originalUrl===`${root}/files/${file.id}/original`,'ORIGINAL_PATH_MISMATCH');const data=await bytes(await owner.get(file.originalUrl,{maxRedirects:0}));ensure(data.length===file.byteLength&&sha(data)===file.sha256,'ORIGINAL_HASH_MISMATCH');result.push({id:file.id,bytes:data.length,sha256:file.sha256});}return result.sort((a,b)=>a.id.localeCompare(b.id));}
    const before=await json<VisualSettings>(await owner.get(settingsPath,{maxRedirects:0})),beforeListing=await listing(),beforeGuests=await guests(),originalDigests=await originals(beforeListing);
    if(!checkpoint.beforeSettings){ensure(modes[0]==='--run','BASELINE_REQUIRED');checkpoint.beforeSettings=before;if(before.design)checkpoint.design=before.design;checkpoint.listingHash=listingFingerprint(beforeListing);checkpoint.guestsHash=visualFingerprint(beforeGuests);checkpoint.originals=originalDigests;await save();}
    ensure(listingFingerprint(beforeListing)===checkpoint.listingHash&&visualFingerprint(beforeGuests)===checkpoint.guestsHash&&visualFingerprint(originalDigests)===visualFingerprint(checkpoint.originals),'PREEXISTING_RECORDS_CHANGED');
    report.stage='saved_design';
    if(modes[0]==='--repair-default-layout'){
      ensure(checkpoint.beforeSettings?.design===null&&checkpoint.expectedSettings,'DEFAULT_LAYOUT_REPAIR_NOT_OWNED');
      const desiredDesign=pilotDesign();let repair=checkpoint.layoutRepairs?.at(-1);
      if(!repair){ensure(visualFingerprint(before)===visualFingerprint(checkpoint.expectedSettings),'REPAIR_CURRENT_SETTINGS_CHANGED');ensure(visualFingerprint(desiredDesign)!==visualFingerprint(checkpoint.design),'REPAIR_HAS_NO_LAYOUT_CHANGE');repair={requestedAt:new Date().toISOString(),previousSettings:checkpoint.expectedSettings,previousDesign:checkpoint.design,nextDesign:desiredDesign};checkpoint.layoutRepairs=[repair];await save();}
      ensure(visualFingerprint(repair.nextDesign)===visualFingerprint(desiredDesign),'REPAIR_PLAN_CHANGED');
      const wanted={...repair.previousSettings,revision:repair.previousSettings.revision+1,design:repair.nextDesign};
      if(!repair.appliedSettings){
        if(visualFingerprint(before)===visualFingerprint(wanted))repair.appliedSettings=before;
        else{ensure(visualFingerprint(before)===visualFingerprint(repair.previousSettings),'REPAIR_CURRENT_SETTINGS_CHANGED');const {revision,...values}=repair.previousSettings,applied=await json<VisualSettings>(await owner.put(settingsPath,{data:{...values,design:repair.nextDesign,expectedRevision:revision},maxRedirects:0}));report.applicationWrites++;ensure(visualFingerprint(applied)===visualFingerprint(wanted),'REPAIR_RESPONSE_MISMATCH');repair.appliedSettings=applied;}
        checkpoint.design=repair.nextDesign;checkpoint.expectedSettings=repair.appliedSettings;await save();
      }else ensure(visualFingerprint(before)===visualFingerprint(repair.appliedSettings),'REPAIRED_SETTINGS_CHANGED');
      report.checks.layoutRepair={retainedPreviousSettings:true,retainedOriginalBaseline:true,previousRevision:repair.previousSettings.revision,currentRevision:repair.appliedSettings.revision,replayed:report.applicationWrites===0};
    }
    if(modes[0]==='--run'){
      const desired={...checkpoint.beforeSettings!,design:checkpoint.design};
      if(visualFingerprint({...before,revision:0})!==visualFingerprint({...desired,revision:0})){
        ensure(!checkpoint.expectedSettings&&visualFingerprint(before)===visualFingerprint(checkpoint.beforeSettings),'EXTERNAL_DESIGN_CHANGED');
        const {revision,...values}=desired;checkpoint.expectedSettings=await json<VisualSettings>(await owner.put(settingsPath,{data:{...values,expectedRevision:revision},maxRedirects:0}));report.applicationWrites++;await save();
      }else if(!checkpoint.expectedSettings){checkpoint.expectedSettings=before;await save();}
    }
    const saved=await json<VisualSettings>(await owner.get(settingsPath,{maxRedirects:0}));ensure(visualFingerprint(saved)===visualFingerprint(checkpoint.expectedSettings),'SAVED_DESIGN_CHANGED');ensure(visualFingerprint(saved.design)===visualFingerprint(checkpoint.design),'SAVED_DESIGN_MISMATCH');ensure(metadataFingerprint(saved)===metadataFingerprint(checkpoint.beforeSettings!),'INVITATION_METADATA_CHANGED');
    for(const asset of evidence.assets){const data=await bytes(await guest.get('/'+asset.file,{maxRedirects:0}));ensure(data.length===asset.bytes&&sha(data)===asset.sha256,'REMOTE_ASSET_HASH_MISMATCH');}
    for(const font of fonts){const data=await bytes(await guest.get('/'+font.file.slice('public/'.length),{maxRedirects:0}));ensure(data.length===font.bytes&&sha(data)===font.sha256,'REMOTE_FONT_HASH_MISMATCH');}
    for(const link of links){const personal=await json<{guest:{id:string};invitation:VisualSettings}>(await guest.get('/api/collection/personal-invites/'+new URL(link.url).pathname.split('/').pop(),{maxRedirects:0}));ensure(personal.guest.id===link.guestId&&visualFingerprint(personal.invitation)===visualFingerprint(saved),'PUBLIC_DESIGN_OR_GUEST_CHANGED');}
    // GET checks only in verify mode. Mutation denial probes belong to --run.
    if(modes[0]==='--run'){const response=await guest.put(settingsPath+'?edit=1',{data:{...saved,expectedRevision:saved.revision},maxRedirects:0});ensure([401,403,404].includes(response.status()),'PUBLIC_EDIT_ALLOWED');await response.dispose();}
    const engines=args.includes('--chromium-only')?['chromium'] as const:['chromium','webkit'] as const,results=[];
    for(const engine of engines){report.stage='browser_'+engine;console.log(JSON.stringify({stage:report.stage}));const browser=await(engine==='chromium'?chromium.launch({channel:'chrome'}):webkit.launch());try{
      const ownerContext=await browser.newContext({viewport:{width:1366,height:900},locale:'hu-HU',storageState:await owner.storageState()}),guestContext=await browser.newContext({viewport:{width:390,height:844},locale:'hu-HU',isMobile:true,hasTouch:true});await installVisualShareMock(guestContext,true);
      let unexpectedWrites=0,errors=0;const activity:{kind:string;detail:string}[]=[];
      const readOnly=async(context:BrowserContext)=>{await context.addInitScript(origin=>{try{if(location.origin===origin)localStorage.setItem('memorybook.appLanguage','hu');}catch{/* Locale is optional in opaque browser documents. */}},config.baseUrl);context.on('page',page=>page.on('pageerror',error=>{errors++;activity.push({kind:'runtime',detail:error.message.replace(/[A-Za-z\d_-]{30,}/g,'[redacted]').slice(0,400)});}));await context.route('**/*',async route=>{const r=route.request(),u=new URL(r.url());if(u.origin!==config.baseUrl||!['GET','HEAD','OPTIONS'].includes(r.method())){unexpectedWrites++;activity.push({kind:'blocked_request',detail:r.method()+' '+u.origin});await route.abort();return;}await route.continue();});};
      for(const context of [ownerContext,guestContext])await readOnly(context);
      const editor=await ownerContext.newPage();await editor.goto(config.baseUrl+`/my-books/${config.bookId}/invitation`,{waitUntil:'domcontentloaded'});await waitVisualReady(editor);await editor.getByLabel('Előnézeti vendég',{exact:true}).selectOption(links[0].guestId);
      const editorFront=await visualRendererSnapshot(editor,'front'),publicPage=await guestContext.newPage();await publicPage.goto(links[0].url+'?edit=1',{waitUntil:'domcontentloaded'});await waitVisualReady(publicPage);
      ensure(visualFingerprint(await visualRendererSnapshot(publicPage,'front'))===visualFingerprint(editorFront),'PUBLIC_RENDERER_DIFFERS_FROM_EDITOR');await expect(publicPage.getByRole('button',{name:'Mentés',exact:true})).toHaveCount(0);await expect(publicPage.getByLabel('Kijelölt szöveg',{exact:true})).toHaveCount(0);
      await editor.getByRole('button',{name:'Részletek oldala',exact:true}).click();await publicPage.getByRole('button',{name:'Részletek oldala',exact:true}).click();ensure(visualFingerprint(await visualRendererSnapshot(publicPage,'details'))===visualFingerprint(await visualRendererSnapshot(editor,'details')),'PUBLIC_DETAILS_DIFFERS_FROM_EDITOR');await publicPage.getByRole('button',{name:'Meghívó első oldala',exact:true}).click();
      await armVisualShareMock(publicPage,true);await publicPage.getByRole('button',{name:'Meghívó megosztása',exact:true}).click();await expect.poll(async()=>(await visualShareProbe(publicPage)).shared.length).toBe(1);const shared=await visualShareProbe(publicPage);ensure(shared.shared[0].url===links[0].url&&shared.copied.length===0,'NATIVE_SHARE_URL_MISMATCH');
      ensure(await publicPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'MOBILE_OVERFLOW');await publicPage.screenshot({path:resolve(dir,`invitation-${engine}-mobile.png`),fullPage:true});
      const fallback=await browser.newContext({viewport:{width:320,height:740},locale:'hu-HU',isMobile:true,hasTouch:true});await readOnly(fallback);await installVisualShareMock(fallback,false);const fallbackPage=await fallback.newPage();await fallbackPage.goto(links[1].url,{waitUntil:'domcontentloaded'});await waitVisualReady(fallbackPage);await armVisualShareMock(fallbackPage,false);await fallbackPage.getByRole('button',{name:'Meghívó megosztása',exact:true}).click();await expect.poll(async()=>(await visualShareProbe(fallbackPage)).copied.length).toBe(1);const copied=await visualShareProbe(fallbackPage);ensure(copied.copied[0]===links[1].url&&copied.shared.length===0,'CLIPBOARD_FALLBACK_URL_MISMATCH');ensure(await fallbackPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'NARROW_MOBILE_OVERFLOW');
      report.checks[engine+'Activity']={blockedRequests:unexpectedWrites,runtimeErrors:errors,details:activity};ensure(!unexpectedWrites&&!errors,'UNEXPECTED_BROWSER_ACTIVITY');results.push({engine,ownerGuestRendererMatches:{front:true,details:true},nativeShareExactPersonalUrl:true,clipboardFallbackExactPersonalUrl:true,queryDoesNotAuthorizeEdit:true,viewports:['390x844','320x740'],physicalDevice:false});
    }finally{await browser.close();}}
    report.checks.browsers=results;report.stage='preservation';ensure(listingFingerprint(await listing())===checkpoint.listingHash&&visualFingerprint(await guests())===checkpoint.guestsHash&&visualFingerprint(await originals(await listing()))===visualFingerprint(checkpoint.originals),'POSTCHECK_PRESERVATION_CHANGED');
    ensure(visualFingerprint(await json<VisualSettings>(await owner.get(settingsPath,{maxRedirects:0})))===visualFingerprint(checkpoint.expectedSettings),'POSTCHECK_DESIGN_CHANGED');report.checks.persistence={designSha256:visualFingerprint(saved.design),assetsSha256:visualFingerprint(evidence.assets),fontsSha256:visualFingerprint(fonts),originals:checkpoint.originals!.length,guestsAndTokensUnchanged:true,existingRecordsUnchanged:true,mode:modes[0],applicationWrites:report.applicationWrites};report.status='PASS';report.stage='complete';
  }catch(error){report.status='INCOMPLETE';report.errorCode=error instanceof Error&&/^[A-Z][A-Z0-9_]{1,100}$/.test(error.message)?error.message:'VISUAL_HTTPS_INCOMPLETE';}
  finally{for(const context of contexts)await context.dispose();await save();await writeFile(resolve(dir,'verification.json'),JSON.stringify(report,null,2));await writeFile(resolve(dir,'verification-'+report.at.replace(/[^\d]/g,'')+'.json'),JSON.stringify(report,null,2),{flag:'wx'});console.log(JSON.stringify(report));if(report.status==='INCOMPLETE')process.exitCode=1;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)await main().catch(error=>{console.error(JSON.stringify({status:'INCOMPLETE',errorCode:error instanceof Error&&/^[A-Z][A-Z0-9_]{1,100}$/.test(error.message)?error.message:'VISUAL_HTTPS_INPUT_ERROR'}));process.exitCode=1;});
