import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import type {FormEvent} from 'react';
import {setAppLanguage,SUPPORTED_APP_LANGUAGES} from '../i18n';
import type {AppLanguage} from '../i18n';
import {ownerLocale,useOwnerUiLanguage} from '../ownerUiI18n';
import {ownerCollectionText} from './owner-copy';
import type {OwnerCollectionKey} from './owner-copy';
import './owner-collection.css';
import {useCollectionTrial} from './trial-access';
import {CollectionTrialBanner} from './CollectionTrialBanner';
import {InvitationManager} from './InvitationManager';

const API_BASE=['localhost','127.0.0.1'].includes(window.location.hostname)?`http://${window.location.hostname}:3001`:'';
type Choice={id:string;label:string;order:number};
type Settings={revision:number;events:Choice[];locations:Choice[]};
type FileState='uploading'|'processing'|'ready'|'failed'|'removed';
type CollectedFile={id:string;kind:'photo'|'video'|'audio';fileName:string;byteLength:number;sha256?:string|null;state:FileState;actualMimeType?:string|null;width?:number|null;height?:number|null;durationSeconds?:number|null;captureTime?:string|null;captureTimeSource?:string|null;uploadedAt?:string|null;errorCode?:string|null;retryAvailable?:boolean;provenance?:string;originalUrl?:string|null;previewUrl?:string|null;playbackUrl?:string|null};
type MemoryElement={id:string;kind:'photo'|'written'|'audio'|'video';writtenKind?:'typed'|'handwriting';text?:string;fileId?:string;selectedForBook:boolean;selectionAvailable:boolean};
type Session={groupId:string;state:'draft'|'submitted';submissionId?:string;committedAt?:string|null;createdAt:string;updatedAt:string;sender:string;guestId?:string|null;invitedName?:string|null;elements?:MemoryElement[];guestData:Record<string,unknown>;eventIds:string[];locationIds:string[];events:Choice[];locations:Choice[];canvasData:unknown;previewUrl?:string|null;files:CollectedFile[]};
type LegacyPage={id:string;pageNumber:number;state:string;canvasData:unknown;previewUrl?:string|null;updatedAt?:string|null;createdAt?:string|null;guestData?:Record<string,unknown>;provenance:string;elements?:MemoryElement[]};
type LegacyContribution={id:string;contributorName:string;memoryText:string;photoUrl?:string|null;createdAt?:string|null;provenance:string;elements?:MemoryElement[]};
type Collection={book:{id:string;title:string};settings:Settings;sessions:Session[];legacy:{pages:LegacyPage[];contributions:LegacyContribution[]}};
type Filter={sender:string;guest:string;type:string;selected:string;view:'all'|'book'|'media';from:string;to:string;event:string;location:string;state:string};
const emptyFilter:Filter={sender:'',guest:'',type:'',selected:'',view:'all',from:'',to:'',event:'',location:'',state:''};
type Copy=(key:OwnerCollectionKey,values?:Record<string,string|number>)=>string;

// Collection media must come through this book's authenticated API. Never
// follow canvas/legacy URLs to remote hosts or present them as verified originals.
function protectedUrl(value:string|null|undefined,bookId:string){
  if(!value)return undefined;
  try{const base=new URL(API_BASE||window.location.origin),url=new URL(value,base);
    return url.origin===base.origin&&url.pathname.startsWith(`/api/my/books/${encodeURIComponent(bookId)}/collection/`)&&!url.username&&!url.password?url.href:undefined;
  }catch{return undefined;}
}
function canvasText(value:unknown,depth=0):string{
  if(depth>5||!value||typeof value!=='object')return '';
  const item=value as {text?:unknown;objects?:unknown[]};
  return [typeof item.text==='string'?item.text:'',...(Array.isArray(item.objects)?item.objects.slice(0,1000).map(child=>canvasText(child,depth+1)):[])].filter(Boolean).join('\n\n');
}
function folded(value:string){return value.normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase();}
function elementsOf(session:Session):MemoryElement[]{
  if(session.elements)return session.elements;
  // Old API fixtures and pre-extension data stay visible, without inventing
  // editable selection identifiers for the server.
  const elements:MemoryElement[]=session.files.filter(file=>file.state!=='removed').map(file=>({id:file.id,fileId:file.id,kind:file.kind,selectedForBook:false,selectionAvailable:false}));
  const text=canvasText(session.canvasData);if(text)elements.push({id:'legacy-text',kind:'written',writtenKind:'typed',text,selectedForBook:false,selectionAvailable:false});
  return elements;
}
function matchesElement(element:MemoryElement,filters:Filter){return(!filters.type||element.kind===filters.type)&&(!filters.selected||(filters.selected==='yes'?element.selectedForBook:!element.selectedForBook))&&(filters.view==='all'||(filters.view==='book'?['photo','written'].includes(element.kind):['audio','video'].includes(element.kind)));}
function dateKey(value:string|null|undefined){const date=new Date(value||'');if(!Number.isFinite(date.getTime()))return '';return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;}
function formatDate(value:string|null|undefined,language:AppLanguage){const date=new Date(value||'');return Number.isFinite(date.getTime())?new Intl.DateTimeFormat(ownerLocale(language),{dateStyle:'medium',timeStyle:'short'}).format(date):'—';}
function captureLabel(file:CollectedFile,language:AppLanguage,t:Copy){
  if(!file.captureTime)return t('noCaptureTime');
  // EXIF local wall-clock values have no known offset. UTC here only preserves
  // their literal components for locale formatting; it does not assign a zone.
  if(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(file.captureTime)){
    const date=new Date(`${file.captureTime}Z`);
    return `${Number.isFinite(date.getTime())?new Intl.DateTimeFormat(ownerLocale(language),{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'}).format(date):file.captureTime} · ${t('timezoneUnknown')}`;
  }
  return `${formatDate(file.captureTime,language)}${file.captureTimeSource?.endsWith('.local-timezone-unknown')?` · ${t('timezoneUnknown')}`:''}`;
}
function bytesLabel(bytes:number,language:AppLanguage){return new Intl.NumberFormat(ownerLocale(language),{maximumFractionDigits:1}).format(bytes>=1048576?bytes/1048576:bytes/1024)+(bytes>=1048576?' MB':' KB');}
function uniqueChoices(configured:Choice[],collected:Choice[]){const all=new Map<string,Choice>();for(const choice of [...configured,...collected])if(!all.has(choice.id))all.set(choice.id,choice);return [...all.values()];}
async function readResponse<T>(response:Response):Promise<T>{if(response.status===401)throw new Error('AUTH_REQUIRED');if(response.status===403||response.status===404)throw new Error('BOOK_UNAVAILABLE');if(response.status===409)throw new Error('CONFLICT');const data=await response.json().catch(()=>null);if(!response.ok||!data)throw new Error(data?.error==='MEDIA_BUSY'?'MEDIA_BUSY':'REQUEST_FAILED');return data as T;}

function ChoiceEditor({kind,choices,onChange,disabled,t}:{kind:'events'|'locations';choices:Choice[];onChange:(next:Choice[])=>void;disabled:boolean;t:Copy}){
  const reorder=(index:number,direction:number)=>{const next=[...choices];[next[index],next[index+direction]]=[next[index+direction],next[index]];onChange(next.map((item,order)=>({...item,order})));};
  return <section aria-label={t(kind)}><h3>{t(kind)}</h3><ol className="collection-config-list">{choices.map((choice,index)=><li className="collection-config-row" key={choice.id}>
    <label>{t(kind==='events'?'eventLabel':'locationLabel')} {index+1}<input maxLength={120} required value={choice.label} disabled={disabled} onChange={event=>onChange(choices.map(item=>item.id===choice.id?{...item,label:event.target.value}:item))}/></label>
    <div className="collection-config-buttons"><button type="button" disabled={disabled||index===0} aria-label={`${t('up')}: ${choice.label}`} onClick={()=>reorder(index,-1)}>↑ {t('up')}</button><button type="button" disabled={disabled||index===choices.length-1} aria-label={`${t('down')}: ${choice.label}`} onClick={()=>reorder(index,1)}>↓ {t('down')}</button><button type="button" disabled={disabled} aria-label={`${t('remove')}: ${choice.label}`} onClick={()=>onChange(choices.filter(item=>item.id!==choice.id).map((item,order)=>({...item,order})))}>{t('remove')}</button></div>
  </li>)}</ol><button type="button" disabled={disabled} onClick={()=>onChange([...choices,{id:crypto.randomUUID(),label:'',order:choices.length}])}>{t(kind==='events'?'addEvent':'addLocation')}</button></section>;
}

function MaterialFile({file,bookId,language,t,onRetry,busy,selection}:{file:CollectedFile;bookId:string;language:AppLanguage;t:Copy;onRetry:(id:string)=>void;busy:boolean;selection?:React.ReactNode}){
  const preview=protectedUrl(file.previewUrl,bookId),playback=protectedUrl(file.playbackUrl,bookId),original=protectedUrl(file.originalUrl,bookId);
  const state:OwnerCollectionKey=['uploading','processing','ready','failed','removed'].includes(file.state)?file.state:'unknown';
  return <section className="collection-file" aria-label={`${t(file.kind||'file')}: ${file.fileName}`}>
    <div className="collection-file-title"><span className="collection-file-name">{file.fileName||t(file.kind||'file')}</span><span className={`collection-status collection-status-${state}`}>{t(state)}</span></div>
    {file.kind==='photo'&&preview&&<img src={preview} alt={file.fileName||t('photo')} loading="lazy"/>}
    {file.kind==='video'&&playback&&<video controls preload="none" playsInline poster={preview} src={playback} aria-label={`${t('video')}: ${file.fileName}`}/>}
    {file.kind==='audio'&&playback&&<audio controls preload="none" src={playback} aria-label={`${t('audio')}: ${file.fileName}`}/>}
    {!preview&&!playback&&file.state!=='removed'&&<p className="collection-muted">{t('filesPending')}</p>}
    <dl><dt>{t(file.kind||'file')}</dt><dd>{bytesLabel(file.byteLength||0,language)}{file.durationSeconds!=null?` · ${new Intl.NumberFormat(ownerLocale(language),{maximumFractionDigits:2}).format(file.durationSeconds)} s`:''}{file.width&&file.height?` · ${file.width} × ${file.height}`:''}</dd>
      <dt>{t('receivedAt')}</dt><dd>{formatDate(file.uploadedAt,language)}</dd><dt>{t('captureTime')}</dt><dd>{captureLabel(file,language,t)}</dd></dl>
    {file.errorCode&&<p className="collection-muted">{t('errorCode')}: <code>{/^[A-Z0-9_]{1,80}$/.test(file.errorCode)?file.errorCode:'UNKNOWN'}</code></p>}
    <div className="collection-actions">{original&&<a className="collection-button" href={original} download>{t(file.provenance==='original_bytes_verified'?'original':'downloadStored')}</a>}{file.retryAvailable&&<button disabled={busy} onClick={()=>onRetry(file.id)}>{t(busy?'retrying':'retry')}</button>}</div>
    {selection}
  </section>;
}

export function OwnerCollectionPage({bookId}:{bookId:string}){
  const trialAccess=useCollectionTrial();
  const language=useOwnerUiLanguage(),t:Copy=(key,values)=>ownerCollectionText(language,key,values);
  const api=`${API_BASE}/api/my/books/${encodeURIComponent(bookId)}`;
  const [data,setData]=useState<Collection|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState<OwnerCollectionKey|null>(null),[notice,setNotice]=useState<OwnerCollectionKey|null>(null);
  const [filters,setFilters]=useState<Filter>(emptyFilter),[settings,setSettings]=useState<Settings|null>(null),[savedSettings,setSavedSettings]=useState<Settings|null>(null),[settingsSaving,setSettingsSaving]=useState(false),[settingsMessage,setSettingsMessage]=useState<OwnerCollectionKey|null>(null),[settingsError,setSettingsError]=useState<OwnerCollectionKey|null>(null),[retrying,setRetrying]=useState<string|null>(null);
  const [selecting,setSelecting]=useState<string|null>(null);
  const refreshing=useRef<{signal?:AbortSignal}|null>(null);
  const load=useCallback((signal?:AbortSignal)=>{if(refreshing.current&&!refreshing.current.signal?.aborted)return Promise.resolve();const request={signal};refreshing.current=request;return fetch(`${api}/collection`,{credentials:'include',signal})
    .then(response=>readResponse<Collection>(response))
    .then(result=>{if(signal?.aborted||refreshing.current!==request)return;setData(result);setError(current=>current==='loadError'?null:current);setSettings(current=>current??structuredClone(result.settings));setSavedSettings(current=>current??structuredClone(result.settings));})
    .catch((cause:unknown)=>{if(signal?.aborted||refreshing.current!==request)return;if(cause instanceof Error&&['AUTH_REQUIRED','BOOK_UNAVAILABLE'].includes(cause.message))setData(null);setError(cause instanceof Error&&cause.message==='AUTH_REQUIRED'?'login':cause instanceof Error&&cause.message==='BOOK_UNAVAILABLE'?'unavailable':'loadError');})
    .finally(()=>{if(refreshing.current===request){refreshing.current=null;if(!signal?.aborted)setLoading(false);}});},[api]);
  useEffect(()=>{const controller=new AbortController();void load(controller.signal);return()=>controller.abort();},[load]);
  const hasProcessing=!!data?.sessions.some(session=>session.files.some(file=>file.state==='uploading'||file.state==='processing'));
  useEffect(()=>{
    const controller=new AbortController(),refresh=()=>{if(!document.hidden)void load(controller.signal);};
    const timer=hasProcessing?window.setInterval(refresh,5000):undefined;
    window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',refresh);
    return()=>{controller.abort();if(timer!==undefined)window.clearInterval(timer);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh);};
  },[hasProcessing,load]);
  const events=useMemo(()=>uniqueChoices(data?.settings.events||[],data?.sessions.flatMap(session=>session.events||[])||[]),[data]);
  const locations=useMemo(()=>uniqueChoices(data?.settings.locations||[],data?.sessions.flatMap(session=>session.locations||[])||[]),[data]);
  const guests=useMemo(()=>{const found=new Map<string,string>();for(const session of data?.sessions||[])if(session.guestId)found.set(session.guestId,session.invitedName||session.sender);return [...found].map(([id,name],index)=>({id,label:`${name} · #${index+1}`}));},[data]);
  const visible=useMemo(()=>(data?.sessions||[]).filter(session=>{
    const date=dateKey(session.committedAt||session.createdAt||session.updatedAt);
    const matchesType=(!filters.type&&!filters.selected&&filters.view==='all')||elementsOf(session).some(element=>matchesElement(element,filters));
    return matchesType&&(!filters.guest||(filters.guest==='unlinked'?!session.guestId:session.guestId===filters.guest))&&(!filters.sender||folded(`${session.sender||''} ${session.invitedName||''}`).includes(folded(filters.sender)))&&(!filters.from||!!date&&date>=filters.from)&&(!filters.to||!!date&&date<=filters.to)&&(!filters.event||(session.eventIds||[]).includes(filters.event))&&(!filters.location||(session.locationIds||[]).includes(filters.location))&&(!filters.state||(filters.state==='draft'||filters.state==='submitted'?session.state===filters.state:session.files.some(file=>filters.state==='processing'?['uploading','processing'].includes(file.state):file.state==='failed')));
  }).sort((a,b)=>{const aTime=new Date(a.committedAt||a.createdAt).getTime()||0,bTime=new Date(b.committedAt||b.createdAt).getTime()||0;return bTime-aTime||a.groupId.localeCompare(b.groupId);}),[data,filters]);
  const changeFilter=<K extends keyof Filter>(key:K,value:Filter[K])=>setFilters(current=>({...current,[key]:value}));
  const legacyMatches=(name:string,date:string|null|undefined,kinds:string[])=>{
    const day=dateKey(date);return(!filters.sender||folded(name).includes(folded(filters.sender)))&&(!filters.guest||filters.guest==='unlinked')&&(!filters.type||kinds.includes(filters.type))&&filters.view!=='media'&&!filters.event&&!filters.location&&(!filters.from||!!day&&day>=filters.from)&&(!filters.to||!!day&&day<=filters.to)&&(!filters.state||filters.state==='submitted');
  };
  const legacyPages=(data?.legacy.pages||[]).filter(page=>legacyMatches(String(page.guestData?.name||''),page.createdAt||page.updatedAt,page.elements?.map(element=>element.kind)||['written','photo'])&&(!filters.selected&&!filters.type||page.elements?.some(element=>matchesElement(element,filters))||!page.elements&&filters.selected!=='yes'));
  const legacyContributions=(data?.legacy.contributions||[]).filter(item=>legacyMatches(item.contributorName||'',item.createdAt,item.elements?.map(element=>element.kind)||[...(item.memoryText?['written']:[]),...(item.photoUrl?['photo']:[])])&&(!filters.selected&&!filters.type||item.elements?.some(element=>matchesElement(element,filters))||!item.elements&&filters.selected!=='yes'));
  const settingsDirty=JSON.stringify(settings)!==JSON.stringify(savedSettings);
  const saveSettings=async(event:FormEvent)=>{
    event.preventDefault();if(!settings||settingsSaving)return;
    const events=settings.events.map((item,order)=>({...item,label:item.label.trim(),order})),locations=settings.locations.map((item,order)=>({...item,label:item.label.trim(),order}));
    if([...events,...locations].some(item=>!item.label)){setSettingsError('labelsRequired');return;}
    setSettingsSaving(true);setSettingsError(null);setSettingsMessage(null);
    try{const result=await readResponse<Settings>(await fetch(`${api}/collection-settings`,{method:'PUT',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({expectedRevision:settings.revision,events,locations})}));setSettings(structuredClone(result));setSavedSettings(structuredClone(result));setData(current=>current?{...current,settings:result}:current);setSettingsMessage('saved');}
    catch(cause){if(cause instanceof Error&&cause.message==='AUTH_REQUIRED'){setData(null);setError('login');}else setSettingsError(cause instanceof Error&&cause.message==='CONFLICT'?'settingsConflict':'settingsError');}
    finally{setSettingsSaving(false);}
  };
  const reloadSettings=async()=>{
    if(settingsDirty&&!window.confirm(t('discardSettings')))return;
    setSettingsSaving(true);setSettingsError(null);setSettingsMessage(null);
    try{const result=await readResponse<Settings>(await fetch(`${api}/collection-settings`,{credentials:'include'}));setSettings(structuredClone(result));setSavedSettings(structuredClone(result));setData(current=>current?{...current,settings:result}:current);}
    catch(cause){if(cause instanceof Error&&cause.message==='AUTH_REQUIRED'){setData(null);setError('login');}else setSettingsError('settingsError');}finally{setSettingsSaving(false);}
  };
  const retryFile=async(id:string)=>{
    if(retrying)return;setRetrying(id);setError(null);setNotice(null);
    try{const result=await readResponse<{file:CollectedFile}>(await fetch(`${api}/collection/files/${encodeURIComponent(id)}/retry`,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:'{}'}));setData(current=>current?{...current,sessions:current.sessions.map(session=>({...session,files:session.files.map(file=>file.id===id?result.file:file)}))}:current);setNotice('retryDone');}
    catch(cause){if(cause instanceof Error&&cause.message==='AUTH_REQUIRED')setData(null);setError(cause instanceof Error&&cause.message==='MEDIA_BUSY'?'busy':cause instanceof Error&&cause.message==='AUTH_REQUIRED'?'login':'retryError');}finally{setRetrying(null);}
  };
  const selectElement=async(session:{groupId:string},element:MemoryElement,value:boolean)=>{
    if(selecting)return;setSelecting(element.id);setError(null);
    try{await readResponse(await fetch(`${api}/collection/groups/${encodeURIComponent(session.groupId)}/elements/${encodeURIComponent(element.id)}`,{method:'PUT',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({selectedForBook:value})}));const update=(entries:MemoryElement[]|undefined)=>entries?.map(entry=>entry.id===element.id?{...entry,selectedForBook:value}:entry);setData(current=>current?{...current,sessions:current.sessions.map(item=>item.groupId===session.groupId?{...item,elements:update(item.elements)}:item),legacy:{...current.legacy,pages:current.legacy.pages.map(page=>page.id===session.groupId?{...page,elements:update(page.elements)}:page)}}:current);}
    catch(cause){if(cause instanceof Error&&cause.message==='AUTH_REQUIRED'){setData(null);setError('login');}else setError('selectionError');}finally{setSelecting(null);}
  };
  const selectionControl=(session:{groupId:string},element:MemoryElement)=>['photo','written'].includes(element.kind)&&element.selectionAvailable?<label className="collection-book-toggle"><input type="checkbox" checked={element.selectedForBook} disabled={selecting!==null} onChange={event=>void selectElement(session,element,event.target.checked)}/>{t('selectForBook')}</label>:null;
  const selectContribution=async(item:LegacyContribution,element:MemoryElement,value:boolean)=>{
    if(selecting)return;setSelecting(element.id);setError(null);
    try{await readResponse(await fetch(`${api}/collection/contributions/${encodeURIComponent(item.id)}/elements/${encodeURIComponent(element.id)}`,{method:'PUT',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({selectedForBook:value})}));setData(current=>current?{...current,legacy:{...current.legacy,contributions:current.legacy.contributions.map(row=>row.id===item.id?{...row,elements:row.elements?.map(entry=>entry.id===element.id?{...entry,selectedForBook:value}:entry)}:row)}}:current);}
    catch(cause){if(cause instanceof Error&&cause.message==='AUTH_REQUIRED'){setData(null);setError('login');}else setError('selectionError');}finally{setSelecting(null);}
  };
  return <main className="collection-owner">
    <CollectionTrialBanner language={language} trial={trialAccess.trial} denied={trialAccess.denied}/>
    <div className="collection-topline">{trialAccess.loaded&&!trialAccess.trial&&!trialAccess.denied&&<a href={`/my-books/${encodeURIComponent(bookId)}`}>← {t('back')}</a>}<label>{t('language')}<select aria-label={t('language')} value={language} onChange={event=>setAppLanguage(event.target.value as AppLanguage)}>{SUPPORTED_APP_LANGUAGES.map(item=><option key={item.code} value={item.code}>{item.label}</option>)}</select></label></div>
    <h1>{t('materials')}</h1>{data&&<h2>{data.book.title}</h2>}<p className="collection-subtitle">{t('intro')}</p>
    {error&&!trialAccess.denied&&<div className="collection-error" role="alert">{t(error)}{error==='login'&&!trialAccess.trial&&<> <a href="/login">{t('signIn')}</a></>}</div>}{notice&&<div className="collection-success" role="status">{t(notice)}</div>}
    <div className="collection-actions"><button onClick={()=>{setLoading(true);setError(null);void load();}} disabled={loading}>{t(loading?'loading':'refresh')}</button>{data&&!trialAccess.denied&&<><a className="collection-button collection-primary" href={`${api}/collection/archive.zip`} download>{t('archive')}</a><a className="collection-button" href={`${api}/collection/manifest.json`} download>{t('manifest')}</a></>}</div>
    {data&&!trialAccess.denied&&<><p className="collection-muted">{t('archiveHint')}</p>
      <InvitationManager api={api} language={language} bookId={bookId}/>
      <div className="collection-kind-tabs" role="group" aria-label={t('materials')}>{(['all','book','media'] as const).map(view=><button key={view} aria-pressed={filters.view===view} onClick={()=>setFilters(current=>({...current,view,type:'',selected:view==='media'?'':current.selected}))}>{t(view==='all'?'allMaterials':view==='book'?'photoWritten':'audioVideo')}</button>)}</div>
      <p className="collection-muted">{t(filters.view==='media'?'mediaHint':'selectionHint')}</p><p className="collection-muted">{t('receivedOrder')}</p>
      <section className="collection-panel" aria-label={t('materials')}><div className="collection-filters">
        <label>{t('type')}<select aria-label={t('type')} value={filters.type} onChange={event=>changeFilter('type',event.target.value)}><option value="">{t('all')}</option>{(['photo','written','audio','video'] as const).filter(kind=>filters.view==='all'||(filters.view==='book'?['photo','written'].includes(kind):['audio','video'].includes(kind))).map(kind=><option key={kind} value={kind}>{t(kind)}</option>)}</select></label>
        <label>{t('guestFilter')}<select aria-label={t('guestFilter')} value={filters.guest} onChange={event=>changeFilter('guest',event.target.value)}><option value="">{t('all')}</option><option value="unlinked">{t('unlinked')}</option>{guests.map(guest=><option key={guest.id} value={guest.id}>{guest.label}</option>)}</select></label>
        {filters.view!=='media'&&<label>{t('bookSelection')}<select aria-label={t('bookSelection')} value={filters.selected} onChange={event=>changeFilter('selected',event.target.value)}><option value="">{t('all')}</option><option value="yes">{t('selected')}</option><option value="no">{t('unselected')}</option></select></label>}
        <label>{t('sender')}<input type="search" value={filters.sender} onChange={event=>changeFilter('sender',event.target.value)}/></label>
        <label>{t('event')}<select aria-label={t('event')} value={filters.event} onChange={event=>changeFilter('event',event.target.value)}><option value="">{t('all')}</option>{events.map(item=><option value={item.id} key={item.id}>{item.label}</option>)}</select></label>
        <label>{t('location')}<select aria-label={t('location')} value={filters.location} onChange={event=>changeFilter('location',event.target.value)}><option value="">{t('all')}</option>{locations.map(item=><option value={item.id} key={item.id}>{item.label}</option>)}</select></label>
        <label>{t('dateFrom')}<input type="date" value={filters.from} onChange={event=>changeFilter('from',event.target.value)}/></label><label>{t('dateTo')}<input type="date" value={filters.to} onChange={event=>changeFilter('to',event.target.value)}/></label>
        <label>{t('state')}<select aria-label={t('state')} value={filters.state} onChange={event=>changeFilter('state',event.target.value)}><option value="">{t('all')}</option>{(['submitted','draft','processing','failed'] as const).map(state=><option key={state} value={state}>{t(state)}</option>)}</select></label>
      </div><div className="collection-filter-footer"><span className="collection-count" role="status">{t('showing',{visible:visible.length,total:data.sessions.length})}</span><button onClick={()=>setFilters(emptyFilter)}>{t('clear')}</button></div></section>
      <section aria-label={t('materials')} aria-busy={loading}>{!visible.length&&<p className="collection-panel">{t(data.sessions.length?'noMatch':'empty')}</p>}{visible.map(session=>{
        const preview=protectedUrl(session.previewUrl,bookId),elements=elementsOf(session),shown=elements.filter(element=>matchesElement(element,filters));
        return <article className="collection-card" key={session.groupId} data-collection-session={session.groupId}>
          <div className="collection-card-heading"><h2>{session.sender||t('anonymous')}</h2><span className={`collection-status collection-status-${session.state}`}>{t(session.state)}</span></div>
          <p className="collection-submission-time">{t(session.state==='submitted'?'submittedAt':'receivedAt')}: {formatDate(session.committedAt||session.createdAt||session.updatedAt,language)}</p>
          {session.invitedName&&<p className="collection-muted">{t('invitedAs',{name:session.invitedName})}</p>}
          {elements.length>1&&<p className="collection-group-link">{t('related',{count:elements.length})}</p>}
          {session.state==='draft'&&<p className="collection-draft-note">{t('draftNotice')}</p>}
          <div className="collection-tags">{session.events?.map(item=><span className="collection-tag" key={item.id}>{t('event')}: {item.label}</span>)}{session.locations?.map(item=><span className="collection-tag" key={item.id}>{t('location')}: {item.label}</span>)}</div>
          <div className="collection-files">{shown.map(element=>{const file=session.files.find(item=>item.id===element.fileId);return file?<MaterialFile key={element.id} file={file} bookId={bookId} language={language} t={t} onRetry={id=>void retryFile(id)} busy={retrying!==null} selection={selectionControl(session,element)}/>:<section className="collection-element" key={element.id} data-memory-element={element.id} aria-label={t(element.kind==='photo'?'photo':element.writtenKind==='handwriting'?'handwriting':'typed')}><h3>{t(element.kind==='photo'?'photo':element.writtenKind==='handwriting'?'handwriting':'typed')}</h3>{element.text&&<p className="collection-text">{element.text}</p>}{(element.kind==='photo'||element.writtenKind==='handwriting')&&preview&&<img className="collection-preview" src={preview} alt={t(element.kind==='photo'?'photo':'handwriting')} loading="lazy"/>}{selectionControl(session,element)}</section>;})}</div>
          {shown.length<elements.length&&<button className="collection-related" onClick={()=>setFilters(current=>({...current,type:'',selected:'',view:'all'}))}>{t('showAllRelated')}</button>}
          {preview&&<details className="collection-related"><summary>{t('fullSnapshot')}</summary><img className="collection-preview" src={preview} alt={t('canvas')} loading="lazy"/></details>}
        </article>;
      })}</section>
      {settings&&<details className="collection-panel collection-settings"><summary>{t('settings')}</summary><p className="collection-muted">{t('settingsHint')}</p><form onSubmit={event=>void saveSettings(event)}>
        <div className="collection-settings-grid"><ChoiceEditor kind="events" choices={settings.events} disabled={settingsSaving} t={t} onChange={events=>{setSettings(current=>current?{...current,events}:current);setSettingsMessage(null);}}/><ChoiceEditor kind="locations" choices={settings.locations} disabled={settingsSaving} t={t} onChange={locations=>{setSettings(current=>current?{...current,locations}:current);setSettingsMessage(null);}}/></div>
        {settingsError&&<p role="alert" className="collection-error">{t(settingsError)}{settingsError==='login'&&<> <a href="/login">{t('signIn')}</a></>}</p>}{settingsMessage&&<p role="status" className="collection-success">{t(settingsMessage)}</p>}
        <div className="collection-actions"><button className="collection-primary" type="submit" disabled={settingsSaving||!settingsDirty}>{t(settingsSaving?'saving':'saveSettings')}</button><button type="button" disabled={settingsSaving} onClick={()=>void reloadSettings()}>{t('reloadSettings')}</button></div>
      </form></details>}
      {!!(legacyPages.length||legacyContributions.length)&&<section className="collection-panel" aria-label={t('legacy')}><h2>{t('legacy')}</h2><p className="collection-muted">{t('legacyHint')}</p><div className="collection-legacy-list">
        {legacyPages.map(page=><article className="collection-legacy-item" key={page.id}><h3>{String(page.guestData?.name||'')||`${t('legacyPage')} ${page.pageNumber}`}</h3><p className="collection-muted">{formatDate(page.createdAt||page.updatedAt,language)} · {t('originalUnverified')}</p>{protectedUrl(page.previewUrl,bookId)&&<img src={protectedUrl(page.previewUrl,bookId)} alt={t('legacyPage')} loading="lazy"/>}{page.elements?<div className="collection-files">{page.elements.filter(element=>matchesElement(element,filters)).map(element=><section className="collection-element" key={element.id}><h4>{t(element.kind==='photo'?'photo':element.writtenKind==='handwriting'?'handwriting':'typed')}</h4>{element.text&&<p className="collection-text">{element.text}</p>}{selectionControl({groupId:page.id},element)}</section>)}</div>:<p className="collection-text">{canvasText(page.canvasData)}</p>}{!trialAccess.trial&&!trialAccess.denied&&<a href={`/my-books/${encodeURIComponent(bookId)}?page=${encodeURIComponent(page.id)}`}>{t('openLegacy')}</a>}</article>)}
        {legacyContributions.map(item=><article className="collection-legacy-item" key={item.id}><h3>{item.contributorName||t('legacyContribution')}</h3><p className="collection-muted">{formatDate(item.createdAt,language)} · {t('originalUnverified')}</p>{item.elements?<div className="collection-files">{item.elements.filter(element=>matchesElement(element,filters)).map(element=><section className="collection-element" key={element.id}><h4>{t(element.kind==='photo'?'photo':'typed')}</h4>{element.text&&<p className="collection-text">{element.text}</p>}{element.kind==='photo'&&protectedUrl(item.photoUrl,bookId)&&<img src={protectedUrl(item.photoUrl,bookId)} alt={t('legacyContribution')} loading="lazy"/>}{element.selectionAvailable&&<label className="collection-book-toggle"><input type="checkbox" checked={element.selectedForBook} disabled={selecting!==null} onChange={event=>void selectContribution(item,element,event.target.checked)}/>{t('selectForBook')}</label>}</section>)}</div>:<><p className="collection-text">{item.memoryText}</p>{protectedUrl(item.photoUrl,bookId)&&<img src={protectedUrl(item.photoUrl,bookId)} alt={t('legacyContribution')} loading="lazy"/>}</>}</article>)}
      </div></section>}
    </>}
  </main>;
}
