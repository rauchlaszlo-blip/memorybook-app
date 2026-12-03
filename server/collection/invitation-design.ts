import {INVITATION_BACKGROUND_IDS,INVITATION_FIELD_IDS,INVITATION_FONT_IDS,INVITATION_HEIGHT,INVITATION_WIDTH} from '../../shared/invitation-design';
import type {InvitationDesign,InvitationTextObject} from '../../shared/invitation-design';
import {CollectionError} from './service';

const designBytes=48*1024,objectsPerPage=30;
const invalid=()=>new CollectionError('INVALID_INVITATION_DESIGN',400);
function record(input:unknown,keys:string[],optional:string[]=[]):Record<string,unknown>{
  if(!input||typeof input!=='object'||Array.isArray(input)||![Object.prototype,null].includes(Object.getPrototypeOf(input)))throw invalid();
  const row=input as Record<string,unknown>;
  if(Object.keys(row).some(key=>!keys.includes(key))||keys.some(key=>!optional.includes(key)&&!Object.hasOwn(row,key)))throw invalid();
  return row;
}
function number(value:unknown,min:number,max:number){if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max)throw invalid();return value;}
function text(value:unknown,max:number){if(typeof value!=='string'||value.length>max||Array.from(value).some(character=>{const code=character.charCodeAt(0);return code===127||code<32&&![9,10,13].includes(code);}))throw invalid();return value;}
function choice<T extends string|number>(value:unknown,values:readonly T[]):T{if(!values.includes(value as T))throw invalid();return value as T;}
function color(value:unknown){if(typeof value!=='string'||!/^#[a-f\d]{6}$/i.test(value))throw invalid();return value.toLowerCase();}
function content(input:unknown):InvitationTextObject['content']{
  if(input&&typeof input==='object'&&'kind'in input&&input.kind==='literal'){const row=record(input,['kind','text']);return{kind:'literal',text:text(row.text,4000)};}
  const row=record(input,['kind','field','prefix','suffix'],['prefix','suffix']);if(row.kind!=='field')throw invalid();
  return{kind:'field',field:choice(row.field,INVITATION_FIELD_IDS),...(Object.hasOwn(row,'prefix')?{prefix:text(row.prefix,200)}:{}),...(Object.hasOwn(row,'suffix')?{suffix:text(row.suffix,200)}:{})};
}
function object(input:unknown,ids:Set<string>):InvitationTextObject{
  const row=record(input,['id','type','x','y','width','rotation','content','fontId','fontSize','fontWeight','fontStyle','align','color','lineHeight','letterSpacing']);
  if(typeof row.id!=='string'||!/^[a-z\d_-]{1,80}$/i.test(row.id)||ids.has(row.id)||row.type!=='text')throw invalid();ids.add(row.id);
  return{id:row.id,type:'text',x:number(row.x,-INVITATION_WIDTH,INVITATION_WIDTH*2),y:number(row.y,-INVITATION_HEIGHT,INVITATION_HEIGHT*2),width:number(row.width,1,INVITATION_WIDTH*2),rotation:number(row.rotation,-360,360),content:content(row.content),fontId:choice(row.fontId,INVITATION_FONT_IDS),fontSize:number(row.fontSize,6,160),fontWeight:choice(row.fontWeight,[400,700] as const),fontStyle:choice(row.fontStyle,['normal','italic'] as const),align:choice(row.align,['left','center','right'] as const),color:color(row.color),lineHeight:number(row.lineHeight,.5,4),letterSpacing:number(row.letterSpacing,-10,30)};
}

/** Rebuild a bounded data-only document; never forward client CSS/HTML/URLs. */
export function parseInvitationDesign(input:unknown):InvitationDesign|null{
  if(input===null)return null;
  const row=record(input,['version','catalogVersion','width','height','background','pages']);
  let serialized:string;try{serialized=JSON.stringify(input);}catch{throw invalid();}if(Buffer.byteLength(serialized)>designBytes)throw new CollectionError('INVITATION_DESIGN_TOO_LARGE',413);
  if(row.version!==1||row.catalogVersion!==1||row.width!==INVITATION_WIDTH||row.height!==INVITATION_HEIGHT)throw invalid();
  const background=record(row.background,['id','baseColor','patternColor']),pages=record(row.pages,['front','details']),ids=new Set<string>();
  const page=(input:unknown)=>{if(!Array.isArray(input)||input.length>objectsPerPage)throw invalid();return input.map(item=>object(item,ids));};
  return{version:1,catalogVersion:1,width:INVITATION_WIDTH,height:INVITATION_HEIGHT,background:{id:background.id===null?null:choice(background.id,INVITATION_BACKGROUND_IDS),baseColor:color(background.baseColor),patternColor:background.patternColor===null?null:color(background.patternColor)},pages:{front:page(pages.front),details:page(pages.details)}};
}

/** Unknown/corrupt saved formats fall back visually; this never rewrites storage. */
export function readStoredInvitationDesign(input:unknown):InvitationDesign|null{try{return parseInvitationDesign(input);}catch{return null;}}
