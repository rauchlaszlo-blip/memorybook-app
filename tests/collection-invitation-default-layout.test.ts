import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {chromium,webkit,expect,type BrowserContext,type Page} from '@playwright/test';
import {startCollectionBrowserFixture} from './collection-browser-fixture';
import {defaultInvitationDesign} from '../src/collection/invitation-default-design';
import {waitVisualReady,type VisualSettings} from '../scripts/verify-visual-invitation-https';

// Exact fictional metadata already used by the pilot. Its full text is kept;
// shortening it would hide the layout regression instead of fixing it.
const pilotMetadata={coupleNames:'Fiktív Anna és Bence',invitationText:'Ez a MemoryBook személyes meghívójának fiktív próbája. Küldj egy kedves tesztemléket, fotót, kézírást, hangot vagy videót, és nézd meg, hogyan jelenik meg a közös emléktárban.',eventDate:'2027-06-12T15:00',eventLocation:'Fiktív kert – teszthelyszín'};
const guestNames=['Fiktív Anna','Fiktív Bálint családja'];
async function localRoute(context:BrowserContext,origin:string,loopback:string){await context.route('**/*',async route=>{const url=new URL(route.request().url());if(url.origin!==origin){await route.abort();return;}url.hostname=new URL(loopback).hostname;const headers=await route.request().allHeaders();delete headers.host;await route.fulfill({response:await route.fetch({url:url.href,headers})});});}
async function assertLayout(page:Page,side:'front'|'details'){
  await waitVisualReady(page,side);
  const layout=await page.locator(`[data-invitation-page="${side}"]`).evaluate(root=>{
    const card=root.getBoundingClientRect(),scale=card.width/560;
    return{card:{left:card.left,top:card.top,right:card.right,bottom:card.bottom},items:[...root.querySelectorAll<HTMLElement>('[data-invitation-item]')].map(item=>{const rect=item.getBoundingClientRect();return{id:item.dataset.invitationItem!,text:item.innerText,left:rect.left,top:rect.top,right:rect.right,bottom:rect.bottom,screenFont:parseFloat(getComputedStyle(item).fontSize)*scale};})};
  });
  for(const item of layout.items){assert.ok(item.left>=layout.card.left-1&&item.top>=layout.card.top-1&&item.right<=layout.card.right+1&&item.bottom<=layout.card.bottom+1,`${item.id} must remain fully inside the card`);if(/message|guest|date|place/.test(item.id))assert.ok(item.screenFont>=16,`${item.id} body text must remain readable on the smallest tested phone (${item.screenFont}px)`);}
  for(let i=0;i<layout.items.length;i++)for(let j=i+1;j<layout.items.length;j++){const a=layout.items[i],b=layout.items[j];assert.ok(Math.min(a.right,b.right)-Math.max(a.left,b.left)<=1||Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)<=1,`${a.id} must not overlap ${b.id}`);}
  for(const button of await page.locator('.invitation-guest-controls button').all())assert.ok((await button.boundingBox())!.height>=52);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
}

for(const engine of ['chromium','webkit'] as const)test(`default invitation ${engine}: preserved pilot text and both guest names fit 320/390 px on both pages`,{timeout:120_000},async()=>{
  const fixture=await startCollectionBrowserFixture(),browser=await(engine==='chromium'?chromium.launch({channel:'chrome'}):webkit.launch());
  try{
    const api=`/api/my/books/${fixture.bookId}/collection`,headers={'x-test-owner':fixture.ownerId,Origin:fixture.origin,'Content-Type':'application/json'};
    const initial=await(await fetch(fixture.loopbackOrigin+api+'/invitation',{headers})).json() as VisualSettings,design=defaultInvitationDesign();design.background={id:'watercolor-5',baseColor:'#fcfaf5',patternColor:null};
    const saved=await fetch(fixture.loopbackOrigin+api+'/invitation',{method:'PUT',headers,body:JSON.stringify({...pilotMetadata,expectedRevision:initial.revision,design})});assert.equal(saved.status,200);
    const links:string[]=[];for(const displayName of guestNames){const created=await fetch(fixture.loopbackOrigin+api+'/guests',{method:'POST',headers,body:JSON.stringify({displayName,key:randomUUID()})});assert.equal(created.status,201);links.push((await created.json()).invitationPath);}
    await mkdir('test-results/invitation-default-layout',{recursive:true});
    for(const width of [320,390]){const context=await browser.newContext({viewport:{width,height:844},locale:'hu-HU',isMobile:true,hasTouch:true});await localRoute(context,fixture.origin,fixture.loopbackOrigin);const page=await context.newPage();
      for(const [index,path] of links.entries()){
        await page.goto(fixture.origin+path);await assertLayout(page,'front');await expect(page.locator('[data-invitation-content="invitationText"]')).toHaveText(pilotMetadata.invitationText);await expect(page.locator('[data-invitation-content="guestName"]')).toContainText(guestNames[index]);await expect(page.locator('[data-invitation-content="eventDate"],[data-invitation-content="eventLocation"]')).toHaveCount(0);await page.screenshot({path:`test-results/invitation-default-layout/${engine}-${width}-guest${index+1}-front.png`,fullPage:true});
        await page.getByRole('button',{name:'Részletek oldala',exact:true}).click();await assertLayout(page,'details');await expect(page.locator('[data-invitation-content="eventDate"]')).toHaveText('2027-06-12 · 15:00');await expect(page.locator('[data-invitation-content="eventLocation"]')).toHaveText(pilotMetadata.eventLocation);await page.screenshot({path:`test-results/invitation-default-layout/${engine}-${width}-guest${index+1}-details.png`,fullPage:true});
      }
      await context.close();
    }
    const final=await(await fetch(fixture.loopbackOrigin+api+'/invitation',{headers})).json() as VisualSettings;assert.deepEqual(final.design,design);assert.deepEqual({coupleNames:final.coupleNames,invitationText:final.invitationText,eventDate:final.eventDate,eventLocation:final.eventLocation},pilotMetadata);
  }finally{await browser.close();await fixture.close();}
});
