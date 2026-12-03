export function personalInvitationUrl(path:string){
  if(!/^\/invitation\/[a-zA-Z0-9_-]+$/.test(path))throw new Error('INVALID_PERSONAL_INVITATION');
  return new URL(path,window.location.origin).href;
}

/** A sharing capability is always the selected guest's personal path. */
export async function sharePersonalInvitation(path:string,title:string):Promise<'shared'|'copied'|'cancelled'|'manual'>{
  const url=personalInvitationUrl(path);
  if(typeof navigator.share==='function'){
    try{await navigator.share({title,url});return 'shared';}
    catch(error){if(error instanceof DOMException&&error.name==='AbortError'||error instanceof Error&&error.name==='AbortError')return 'cancelled';}
  }
  return copyPersonalInvitation(path);
}

export async function copyPersonalInvitation(path:string):Promise<'copied'|'manual'>{
  const url=personalInvitationUrl(path);
  try{await navigator.clipboard.writeText(url);return 'copied';}catch{return 'manual';}
}
