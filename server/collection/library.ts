import {createHash} from 'node:crypto';
import type {Pool} from 'pg';
import {CollectionError,type CollectionActor,type createCollectionService} from './service';

type Service=ReturnType<typeof createCollectionService>;
type Listing=Awaited<ReturnType<Service['ownerList']>>;
type Source={fileId?:string;objectPaths?:number[][];contributionId?:string;field?:'photoUrl'|'memoryText';value?:string};
export type LibraryElement={id:string;kind:'photo'|'written'|'audio'|'video';writtenKind?:'typed'|'handwriting';text?:string;fileId?:string;selectedForBook:boolean;selectionAvailable:boolean;source:Source};
const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** Stable identities address the frozen submission, not its mutable screen order. */
export function collectionElements(groupId:string,canvas:unknown,files:Listing['sessions'][number]['files'],submitted:boolean):LibraryElement[]{
  const result:LibraryElement[]=files.filter(f=>f.state!=='removed').map(f=>({id:digest([groupId,'file',f.id]),kind:f.kind as 'photo'|'audio'|'video',fileId:f.id,selectedForBook:false,selectionAvailable:submitted&&f.kind==='photo'&&f.state==='ready',source:{fileId:f.id}}));
  const handwritten:number[][]=[],strokes:unknown[]=[];
  function walk(value:unknown,path:number[]=[]){if(!value||typeof value!=='object'||Array.isArray(value))return;const object=value as Record<string,unknown>,type=String(object.type||'').toLowerCase();if(typeof object.text==='string'&&object.text.trim()){result.push({id:digest([groupId,'typed',path,object]),kind:'written',writtenKind:'typed',text:object.text,selectedForBook:false,selectionAvailable:submitted,source:{objectPaths:[path]}});}else if(type==='path'&&Array.isArray(object.path)){handwritten.push(path);strokes.push(object);}else if(type==='image'&&!object.collectionAssetId){result.push({id:digest([groupId,'canvas-photo',path,object]),kind:'photo',selectedForBook:false,selectionAvailable:submitted,source:{objectPaths:[path]}});}if(Array.isArray(object.objects))object.objects.forEach((v,i)=>walk(v,[...path,i]));}
  walk(canvas);
  if(handwritten.length)result.push({id:digest([groupId,'handwriting',handwritten,strokes]),kind:'written',writtenKind:'handwriting',selectedForBook:false,selectionAvailable:submitted,source:{objectPaths:handwritten}});
  return result;
}

export function createCollectionLibrary(pool:Pool,service:Service){
  async function enrich(data:Listing){
    const links=(await pool.query('SELECT page_id,guest_id,invited_name FROM collection_guest_pages WHERE book_id=$1',[data.book.id])).rows;
    const selections=(await pool.query('SELECT element_id,selected_for_book FROM collection_book_selections WHERE book_id=$1',[data.book.id])).rows;
    const selected=new Map(selections.map(r=>[r.element_id,r.selected_for_book===true]));
    const mark=(elements:LibraryElement[])=>elements.map(e=>({...e,selectedForBook:selected.get(e.id)||false}));
    const sessions=data.sessions.map(session=>{const link=links.find(l=>l.page_id===session.groupId);return{...session,guestId:link?.guest_id||null,invitedName:link?.invited_name||null,elements:mark(collectionElements(session.groupId,session.canvasData,session.files,session.state==='submitted'))};});
    sessions.sort((a,b)=>(b.committedAt||b.createdAt||'').localeCompare(a.committedAt||a.createdAt||'')||a.groupId.localeCompare(b.groupId));
    const contributions=data.legacy.contributions.map(c=>{const elements:LibraryElement[]=[];for(const field of ['memoryText','photoUrl'] as const){const value=c[field];if(typeof value!=='string'||!value.trim())continue;elements.push({id:digest(['contribution',c.id,field,value]),kind:field==='photoUrl'?'photo':'written',...(field==='memoryText'?{writtenKind:'typed' as const,text:value}:{}),selectedForBook:false,selectionAvailable:true,source:{contributionId:c.id,field,value}});}return{...c,elements:mark(elements)};});
    return{...data,sessions,legacy:{...data.legacy,pages:data.legacy.pages.map(p=>({...p,elements:mark(collectionElements(p.id,p.canvasData,[],true))})),contributions}};
  }
  async function list(actor:CollectionActor){return enrich(await service.ownerList(actor));}
  async function selectSource(actor:CollectionActor,sourceId:string,elementId:string,input:unknown,contribution=false){
    if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==1||typeof(input as {selectedForBook?:unknown}).selectedForBook!=='boolean'||!/^[a-f\d]{64}$/.test(elementId))throw new CollectionError('INVALID_SELECTION');
    const data=await list(actor),session=data.sessions.find(s=>s.groupId===sourceId),legacy=data.legacy.pages.find(p=>p.id===sourceId),oldContribution=data.legacy.contributions.find(c=>c.id===sourceId),element=(contribution?(oldContribution?.elements||[]):(session?.elements||legacy?.elements||[])).find((e:LibraryElement)=>e.id===elementId);
    if(!element)throw new CollectionError('ELEMENT_NOT_FOUND',404);if(!element.selectionAvailable||!['photo','written'].includes(element.kind))throw new CollectionError('ELEMENT_NOT_SELECTABLE',409);
    const chosen=(input as {selectedForBook:boolean}).selectedForBook;
    await pool.query(`INSERT INTO collection_book_selections(book_id,page_id,contribution_id,element_id,element_kind,source,selected_for_book) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(book_id,element_id) DO UPDATE SET selected_for_book=$7,updated_at=CURRENT_TIMESTAMP`,[data.book.id,contribution?null:sourceId,contribution?sourceId:null,elementId,element.kind,element.source,chosen]);
    return{element:{...element,selectedForBook:chosen}};
  }
  return{list,select:(actor:CollectionActor,pageId:string,elementId:string,input:unknown)=>selectSource(actor,pageId,elementId,input),selectContribution:(actor:CollectionActor,contributionId:string,elementId:string,input:unknown)=>selectSource(actor,contributionId,elementId,input,true)};
}
