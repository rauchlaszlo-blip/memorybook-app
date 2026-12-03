import type {InvitationDesign,InvitationTextObject} from '../shared/invitation-design';

export function invitationDesignFixture():InvitationDesign{
  const text=(id:string,content:InvitationTextObject['content'],y:number):InvitationTextObject=>({id,type:'text',x:60,y,width:440,rotation:0,content,fontId:'georgia',fontSize:28,fontWeight:400,fontStyle:'normal',align:'center',color:'#473e36',lineHeight:1.3,letterSpacing:0});
  return{version:1,catalogVersion:1,width:560,height:780,background:{id:'pattern-1',baseColor:'#fff9f0',patternColor:'#c7a77b'},pages:{front:[text('salutation',{kind:'field',field:'guestName',prefix:'Kedves ',suffix:'!'},120),text('names',{kind:'field',field:'coupleNames'},220)],details:[{...text('details',{kind:'literal',text:'Fiktív első sor\nFiktív második sor'},100),rotation:12,fontId:'arial',fontSize:22,fontWeight:700,fontStyle:'italic',align:'left',letterSpacing:1.5},text('location',{kind:'field',field:'eventLocation'},350)]}};
}
