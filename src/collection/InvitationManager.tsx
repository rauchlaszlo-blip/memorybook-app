import {useRef,useState} from 'react';
import type {AppLanguage} from '../i18n';
import {invitationText} from './invitation-copy';
import type {InvitationCopyKey} from './invitation-copy';
import {copyPersonalInvitation,sharePersonalInvitation} from './share-personal-invitation';
import './invitation.css';
import type {InvitationDesign} from '../../shared/invitation-design';

export type InvitationSettings={revision:number;coupleNames:string;invitationText:string;eventDate:string;eventLocation:string;design?:InvitationDesign|null};
type Guest={id:string;displayName:string;revoked:boolean;createdAt:string;invitationPath?:string|null};
export function InvitationManager({api,language,bookId}:{api:string;language:AppLanguage;bookId:string}){
  const t=(key:InvitationCopyKey)=>invitationText(language,key);
  const [settings,setSettings]=useState<InvitationSettings|null>(null),[guests,setGuests]=useState<Guest[]>([]),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false),[name,setName]=useState(''),[message,setMessage]=useState<InvitationCopyKey|null>(null),[error,setError]=useState<InvitationCopyKey|null>(null);
  const adding=useRef<{key:string;displayName:string}|null>(null),loading=useRef(false);
  async function request<T>(path:string,method='GET',body?:unknown):Promise<T>{const response=await fetch(`${api}/collection/${path}`,{method,credentials:'include',...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});const result=await response.json().catch(()=>null);if(!response.ok)throw new Error(response.status===409?'conflict':'error');return result as T;}
  async function load(){if(loaded||loading.current)return;loading.current=true;setError(null);try{const [invitation,list]=await Promise.all([request<InvitationSettings>('invitation'),request<{guests:Guest[]}>('guests')]);setSettings(invitation);setGuests(list.guests);setLoaded(true);}catch{setError('error');}finally{loading.current=false;}}
  async function action(run:()=>Promise<void>){if(busy)return;setBusy(true);setError(null);setMessage(null);try{await run();}catch(cause){setError(cause instanceof Error&&cause.message==='conflict'?'conflict':'error');}finally{setBusy(false);}}
  function link(guest:Guest){if(!guest.invitationPath||!/^\/invitation\/[a-zA-Z0-9_-]+$/.test(guest.invitationPath))return '';return new URL(guest.invitationPath,window.location.origin).href;}
  return <details className="collection-panel collection-settings invitation-manager" onToggle={event=>{if(event.currentTarget.open)void load();}}><summary>{t('title')}</summary><p>{t('intro')}</p>
    <p>{t('designerHint')}</p><a className="collection-button collection-primary" href={`/my-books/${encodeURIComponent(bookId)}/invitation`}>{t('designer')}</a>
    {!loaded&&!error&&<p role="status">{t('loading')}</p>}{error&&<p role="alert" className="collection-error">{t(error)}{!loaded&&<button type="button" onClick={()=>void load()}>{t('loading')}</button>}</p>}{message&&<p role="status" className="collection-success">{t(message)}</p>}
    {settings&&<form onSubmit={event=>{event.preventDefault();void action(async()=>{const {revision,...values}=settings;setSettings(await request<InvitationSettings>('invitation','PUT',{...values,expectedRevision:revision}));setMessage('saved');});}}><div className="invitation-settings-fields">
      <label>{t('couple')}<input required maxLength={160} value={settings.coupleNames} disabled={busy} onChange={event=>setSettings({...settings,coupleNames:event.target.value})}/></label>
      <label className="invitation-wide">{t('text')}<textarea aria-label={t('text')} rows={4} maxLength={4000} value={settings.invitationText} disabled={busy} onChange={event=>setSettings({...settings,invitationText:event.target.value})}/></label>
      <label>{t('date')}<input type="datetime-local" value={settings.eventDate||''} disabled={busy} onChange={event=>setSettings({...settings,eventDate:event.target.value})}/></label>
      <label>{t('place')}<input maxLength={500} value={settings.eventLocation} disabled={busy} onChange={event=>setSettings({...settings,eventLocation:event.target.value})}/></label>
    </div><button className="collection-primary" type="submit" disabled={busy}>{t('save')}</button></form>}
    {loaded&&<><form className="invitation-add" onSubmit={event=>{event.preventDefault();if(!name.trim())return;void action(async()=>{adding.current??={key:crypto.randomUUID(),displayName:name.trim()};const result=await request<{guest:Guest;invitationPath:string}>('guests','POST',adding.current);setGuests(current=>[...current.filter(guest=>guest.id!==result.guest.id),{...result.guest,invitationPath:result.invitationPath}]);adding.current=null;setName('');});}}><label>{t('guest')}<input required maxLength={120} value={name} disabled={busy} onChange={event=>{setName(event.target.value);adding.current=null;}}/></label><button type="submit" disabled={busy||!name.trim()}>{t('add')}</button></form>
      {!guests.length&&<p>{t('empty')}</p>}<ul className="invitation-guest-list">{guests.map((guest,index)=><li key={guest.id} data-guest-id={guest.id}><div className="invitation-guest-title"><strong>{guest.displayName}</strong><span>#{index+1}{guest.revoked?` · ${t('revoked')}`:''}</span></div>
        {!guest.revoked&&link(guest)&&<label>{t('link')}<input aria-label={`${t('link')}: ${guest.displayName} #${index+1}`} readOnly value={link(guest)} onFocus={event=>event.target.select()}/></label>}
        <div className="collection-actions">{!guest.revoked&&link(guest)&&<><button disabled={busy} onClick={()=>void action(async()=>{const result=await sharePersonalInvitation(guest.invitationPath!,settings?.coupleNames||'MemoryBook');if(result!=='cancelled')setMessage(result==='manual'?'manualCopy':result==='shared'?'shared':'copied');})}>{t('share')}</button><button disabled={busy} onClick={()=>void action(async()=>{const result=await copyPersonalInvitation(guest.invitationPath!);setMessage(result==='copied'?'copied':'manualCopy');})}>{t('copy')}</button></>}
          {!guest.revoked&&<button disabled={busy} onClick={()=>{if(window.confirm(t('confirmRevoke')))void action(async()=>{await request(`guests/${guest.id}/revoke`,'POST',{});setGuests(current=>current.map(item=>item.id===guest.id?{...item,revoked:true,invitationPath:null}:item));});}}>{t('revoke')}</button>}
          <button disabled={busy} onClick={()=>{if(guest.revoked||window.confirm(t('confirmNew')))void action(async()=>{const result=await request<{guest:Guest;invitationPath:string}>(`guests/${guest.id}/regenerate`,'POST',{});setGuests(current=>current.map(item=>item.id===guest.id?{...result.guest,invitationPath:result.invitationPath}:item));});}}>{t('regenerate')}</button></div>
      </li>)}</ul><p className="collection-muted">{t('privacy')}</p></>}
  </details>;
}
