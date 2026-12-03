import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium,expect,type Page} from '@playwright/test';
import {startCollectionBrowserFixture} from './collection-browser-fixture';
import {visualFixtureDesign,type VisualSettings} from '../scripts/verify-visual-invitation-https';

/** Real PostgreSQL writes; only transport timing and a lost acknowledgement
 * are intercepted. No external service or production record is used. */
test('invitation editor disables edits while reloading, reconciles lost save ACK and keeps true-conflict draft',{timeout:90_000},async()=>{
  const fixture=await startCollectionBrowserFixture(),browser=await chromium.launch({channel:'chrome',args:['--host-resolver-rules=MAP collection.localhost 127.0.0.1']});
  const settingsPath=`/api/my/books/${fixture.bookId}/collection/invitation`;
  const headers={'x-test-owner':fixture.ownerId,Origin:fixture.origin,'Content-Type':'application/json'};
  async function get(){const response=await fetch(fixture.loopbackOrigin+settingsPath,{headers});assert.equal(response.status,200);return response.json() as Promise<VisualSettings>;}
  async function put(body:unknown){const response=await fetch(fixture.loopbackOrigin+settingsPath,{method:'PUT',headers,body:JSON.stringify(body)});assert.equal(response.status,200);return response.json() as Promise<VisualSettings>;}
  async function selectNote(page:Page){await page.getByLabel('Kijelölt szöveg',{exact:true}).selectOption('visual-note');return page.getByLabel('Szöveg',{exact:true});}
  try{
    const initial=await get();const seeded=await put({expectedRevision:initial.revision,coupleNames:'Fiktív Anna és Bence',invitationText:'Kitalált ünnep.',eventDate:'2027-06-12T15:00',eventLocation:'Fiktív kert',design:visualFixtureDesign()});
    const context=await browser.newContext({viewport:{width:1366,height:900},locale:'hu-HU'});context.setDefaultTimeout(5000);await context.addCookies([fixture.ownerCookie]);const page=await context.newPage();page.on('dialog',dialog=>void dialog.accept());const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto(fixture.origin+`/my-books/${fixture.bookId}/invitation`);const input=await selectNote(page);await input.fill('Helyi, elvetendő szöveg');

    let releaseReload!:()=>void,signalReload!:()=>void;
    const reloadReleased=new Promise<void>(resolve=>{releaseReload=resolve;}),reloadStarted=new Promise<void>(resolve=>{signalReload=resolve;});
    await page.route('**'+settingsPath,async route=>{if(route.request().method()==='GET'){signalReload();await reloadReleased;}await route.continue();});
    await page.getByRole('button',{name:'Módosítások elvetése',exact:true}).click();await reloadStarted;
    await expect(input).toBeDisabled();await expect(page.getByRole('button',{name:'Mentés',exact:true})).toBeDisabled();await expect(page.getByLabel('Alapszín',{exact:true})).toBeDisabled();assert.equal(await page.locator('.invitation-canvas-text.is-editable').count(),0);
    releaseReload();await expect(page.getByLabel('Kijelölt szöveg',{exact:true})).toBeEnabled();await page.unroute('**'+settingsPath);await selectNote(page);await expect(input).toHaveValue('Fiktív vizuális meghívópróba');assert.equal((await get()).revision,seeded.revision);

    // Let PostgreSQL commit, then lose the HTTP response. The UI must discover
    // the exact saved document by GET, without issuing another PUT.
    await input.fill('Elveszett válasz mellett is egyszer mentve');let putCount=0,getCount=0;
    await page.route('**'+settingsPath,async route=>{
      if(route.request().method()==='PUT'){putCount++;const response=await route.fetch();assert.equal(response.status(),200);await route.abort('failed');return;}
      if(route.request().method()==='GET')getCount++;await route.continue();
    });
    await page.getByRole('button',{name:'Mentés',exact:true}).click();await expect(page.getByText('A meghívó elmentve. A személyes vendéglinkeken már ez a változat jelenik meg.',{exact:true})).toBeVisible();assert.equal(putCount,1);assert.equal(getCount,1);const afterLost=await get();assert.equal(afterLost.revision,seeded.revision+1);assert.equal(afterLost.design!.pages.front.find(item=>item.id==='visual-note')!.content.kind,'literal');await expect(input).toHaveValue('Elveszett válasz mellett is egyszer mentve');await expect(page.getByRole('button',{name:'Mentés',exact:true})).toBeDisabled();await page.unroute('**'+settingsPath);

    // A genuinely different concurrent revision must keep the user's local
    // text intact until they explicitly discard it.
    await input.fill('Konfliktusban megőrzendő saját szöveg');const concurrent=structuredClone(afterLost.design!);const note=concurrent.pages.front.find(item=>item.id==='visual-note')!;note.content={kind:'literal',text:'Másik ablakból mentett legfrissebb szöveg'};await put({expectedRevision:afterLost.revision,coupleNames:afterLost.coupleNames,invitationText:afterLost.invitationText,eventDate:afterLost.eventDate,eventLocation:afterLost.eventLocation,design:concurrent});
    await page.getByRole('button',{name:'Mentés',exact:true}).click();await expect(page.getByRole('alert')).toContainText('közben másik ablakban módosították');await expect(input).toHaveValue('Konfliktusban megőrzendő saját szöveg');await expect(page.getByText('Nem mentett módosítások',{exact:true})).toBeVisible();assert.equal((await get()).revision,afterLost.revision+1);
    await page.getByRole('button',{name:'Módosítások elvetése',exact:true}).click();await expect(page.getByLabel('Kijelölt szöveg',{exact:true})).toBeEnabled();await selectNote(page);await expect(input).toHaveValue('Másik ablakból mentett legfrissebb szöveg');await expect(page.getByRole('button',{name:'Mentés',exact:true})).toBeDisabled();assert.deepEqual(errors,[]);
  }finally{await browser.close();await fixture.close();}
});
