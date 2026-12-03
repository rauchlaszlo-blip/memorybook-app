import type {InvitationDesign,InvitationFieldId,InvitationTextObject} from '../../shared/invitation-design';

export function newInvitationText(id:string,text='Új szöveg'):InvitationTextObject{return{id,type:'text',x:60,y:340,width:440,rotation:0,content:{kind:'literal',text},fontId:'georgia',fontSize:28,fontWeight:400,fontStyle:'normal',align:'center',color:'#284e40',lineHeight:1.28,letterSpacing:0};}
const literal=(id:string,text:string,y:number,fontSize=28,extra:Partial<InvitationTextObject>={}):InvitationTextObject=>({...newInvitationText(id,text),y,fontSize,...extra});
const field=(id:string,value:InvitationFieldId,y:number,fontSize=28,extra:Partial<InvitationTextObject>={}):InvitationTextObject=>({...literal(id,'',y,fontSize,extra),content:{kind:'field',field:value,...(value==='guestName'?{prefix:'Kedves ',suffix:'!'}:{})}});

/** Templates bind to book settings and each actual guest, never sample identities. */
export function defaultInvitationDesign():InvitationDesign{return{
  version:1,catalogVersion:1,width:560,height:780,background:{id:null,baseColor:'#fcfaf5',patternColor:null},
  pages:{front:[
    literal('front-welcome','ÖRÖMMEL MEGHÍVUNK',54,24,{fontId:'arial',letterSpacing:1.5,color:'#6b785e'}),
    field('front-couple','coupleNames',128,52,{x:40,width:480}),
    field('front-guest','guestName',260,30,{x:45,width:470}),
    field('front-message','invitationText',410,30),
    field('front-date','eventDate',586,30,{fontId:'arial'}),
    field('front-place','eventLocation',644,30),
  ],details:[
    literal('details-heading','AZ ÜNNEP RÉSZLETEI',54,24,{fontId:'arial',letterSpacing:1.5,color:'#6b785e'}),
    literal('details-welcome','Veletek lesz teljes',140,40),
    field('details-date','eventDate',260,30),
    field('details-place','eventLocation',350,30),
    literal('details-message','Őrizzük meg együtt ezt a napot!\nKüldd el a közös fotókat, történeteket és jókívánságokat.',488,30),
  ]},
};}
