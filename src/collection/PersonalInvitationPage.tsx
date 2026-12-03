import {useEffect,useRef,useState} from 'react';
import {detectBrowserAppLanguage,normalizeAppLanguage} from '../i18n';
import {invitationText} from './invitation-copy';
import type {InvitationSettings} from './InvitationManager';
import {InvitationCanvas} from './InvitationCanvas';
import {invitationValues} from './invitation-rendering';
import type {InvitationPageId} from '../../shared/invitation-design';
import {copyPersonalInvitation,personalInvitationUrl,sharePersonalInvitation} from './share-personal-invitation';
import type {InvitationCopyKey} from './invitation-copy';
import './invitation.css';

const API_BASE=['localhost','127.0.0.1'].includes(window.location.hostname)?`http://${window.location.hostname}:3001`:'';
type Invitation={guest:{id:string;displayName:string};invitation:InvitationSettings;book:{id:string;title:string}};
function storedIdentity(key:string){try{const saved=sessionStorage.getItem(key);if(saved&&/^[\da-f-]{36}$/i.test(saved))return saved;}catch{/* Storage is optional. */}const id=crypto.randomUUID();try{sessionStorage.setItem(key,id);}catch{/* Retry remains stable in memory. */}return id;}

export function PersonalInvitationPage({token}:{token:string}){
  const [language]=useState(()=>{try{return normalizeAppLanguage(localStorage.getItem('memorybook.appLanguage'))||detectBrowserAppLanguage();}catch{return detectBrowserAppLanguage();}});
  const t=(key:Parameters<typeof invitationText>[1],values?:Record<string,string>)=>invitationText(language,key,values);
  const [data,setData]=useState<Invitation|null>(null),[name,setName]=useState(''),[loading,setLoading]=useState(true),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [page,setPage]=useState<InvitationPageId>('front'),[confirming,setConfirming]=useState(false),[shareNotice,setShareNotice]=useState<InvitationCopyKey|null>(null);
  const nameInput=useRef<HTMLInputElement|null>(null);
  const requestId=useRef<string|null>(null),deviceId=useRef<string|null>(null),pendingName=useRef<string|null>(null);
  useEffect(()=>{const controller=new AbortController();fetch(`${API_BASE}/api/collection/personal-invites/${encodeURIComponent(token)}`,{signal:controller.signal,credentials:'same-origin',referrerPolicy:'no-referrer'}).then(async response=>{if(!response.ok)throw new Error('unavailable');const result=await response.json() as Invitation;setData(result);setName(result.guest.displayName);}).catch(()=>{if(!controller.signal.aborted)setError('unavailable');}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});return()=>controller.abort();},[token]);
  async function start(){
    if(busy||!name.trim())return;setBusy(true);setError('');
    requestId.current??=storedIdentity(`memorybook.invitation.start.${token}`);deviceId.current??=storedIdentity('memorybook.invitation.device');pendingName.current??=name.trim();
    try{
      const response=await fetch(`${API_BASE}/api/collection/personal-invites/${encodeURIComponent(token)}/start`,{method:'POST',credentials:'same-origin',referrerPolicy:'no-referrer',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:requestId.current,name:pendingName.current,deviceId:deviceId.current})});
      const result=await response.json();if(!response.ok){if(response.status<500)pendingName.current=null;throw new Error(response.status===403||response.status===404||response.status===410?'unavailable':'error');}
      if(typeof result.invitePath!=='string'||!/^\/p\/[a-zA-Z0-9_-]+$/.test(result.invitePath))throw new Error('error');
      try{sessionStorage.removeItem(`memorybook.invitation.start.${token}`);}catch{/* The confirmed result is enough to continue. */}
      window.location.assign(result.invitePath);
    }catch(cause){setError(cause instanceof Error?cause.message:'error');setBusy(false);}
  }
  const confirmation=data&&<form className="invitation-confirm" onSubmit={event=>{event.preventDefault();void start();}}><h2>{t('confirmName',{name:data.guest.displayName})}</h2><p>{t('nameHint')}</p><label>{t('name')}<input ref={nameInput} name="senderName" autoComplete="name" required maxLength={120} value={name} disabled={busy} onChange={event=>setName(event.target.value)}/></label><button className="invitation-submit" type="submit" disabled={busy||!name.trim()}>{t(busy?'sending':'send')}</button></form>;
  if(data?.invitation.design){
    const values=invitationValues(data.invitation,data.guest.displayName);
    const path=`/invitation/${encodeURIComponent(token)}`;
    const share=async(native:boolean)=>{const result=native?await sharePersonalInvitation(path,data.invitation.coupleNames||data.book.title):await copyPersonalInvitation(path);if(result!=='cancelled')setShareNotice(result==='manual'?'manualCopy':result==='shared'?'shared':'copied');};
    return <main className="visual-personal-invitation" lang={language}><div className="visual-invitation-shell"><div className="invitation-brand">MEMORYBOOK</div><h1 className="visual-invitation-screen-title">{data.invitation.coupleNames||data.book.title}</h1><InvitationCanvas design={data.invitation.design} page={page} values={values}/><div className="invitation-guest-controls"><button data-invitation-page-tab={page==='front'?'details':'front'} aria-label={page==='front'?'Részletek oldala':'Meghívó első oldala'} onClick={()=>{setPage(value=>value==='front'?'details':'front');window.scrollTo({top:0,behavior:'smooth'});}}>{page==='front'?(language==='hu'?'Részletek':language==='en'?'Details':'Details'):(language==='hu'?'Vissza a meghívóhoz':language==='en'?'Back to invitation':'Zurück zur Einladung')}</button>{!confirming&&<button className="designer-primary" onClick={()=>{setConfirming(true);window.setTimeout(()=>{nameInput.current?.scrollIntoView({behavior:'smooth',block:'center'});nameInput.current?.focus({preventScroll:true});},0);}}>{t('send')}</button>}</div>{confirming&&confirmation}{error&&<p role="alert" className="invitation-error">{t(error==='unavailable'?'unavailable':'error')}</p>}<section className="visual-invitation-share"><div className="designer-actions"><button onClick={()=>void share(true)}>{t('shareInvitation')}</button><button onClick={()=>void share(false)}>{t('copy')}</button></div>{shareNotice&&<p role="status">{t(shareNotice)}</p>}{shareNotice==='manualCopy'&&<input aria-label={t('link')} readOnly value={personalInvitationUrl(path)} onFocus={event=>event.target.select()}/>}</section></div></main>;
  }
  return <main className="personal-invitation" lang={language}><div className="invitation-brand">MEMORYBOOK</div><article className="invitation-paper">
    {loading?<p role="status">{t('loading')}</p>:!data?<p role="alert">{t('unavailable')}</p>:<>
      <div className="invitation-flourish" aria-hidden="true">❦</div><p className="invitation-eyebrow">{t('welcome')}</p><h1>{data.invitation.coupleNames||data.book.title}</h1>
      <p className="invitation-for">{data.guest.displayName}</p><p className="invitation-message">{data.invitation.invitationText}</p>
      <dl className="invitation-details"><div><dt>{t('date')}</dt><dd>{data.invitation.eventDate?.replace('T',' · ')||t('dateMissing')}</dd></div><div><dt>{t('place')}</dt><dd>{data.invitation.eventLocation||t('placeMissing')}</dd></div></dl>
      {confirmation}
      {error&&<p role="alert" className="invitation-error">{t(error==='unavailable'?'unavailable':'error')}</p>}
    </>}
  </article></main>;
}
