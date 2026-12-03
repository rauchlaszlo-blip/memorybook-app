# Személyes meghívó és szűrhető emléktár — 2026. december 3.

Fejlesztési ág: `codex/personal-invites-memory-library-20261203`.
Kiindulás: `e14c1e39d9b39a43931065c04788042132b40e90` a korábbi
`codex/wedding-collection-20261126` ágon. A távoli állapotot is ellenőriztük.
A repositoryban és a szülőkönyvtárakban nem volt `AGENTS.md`.

## Működés és újrahasznált részek

- A tulajdonosi **Vendéglista és személyes meghívók** részben névvel vehető fel
  személy vagy család; e-mail és telefonszám nem szükséges. A pár neve,
  meghívószövege, időpontja és helyszíne közös beállítás. A személyes link
  másolható, visszavonható és újragenerálható. Automatikus kiküldés nincs.
- A mobilon használható `/invitation/:token` oldal a meglévő `/p/:token`
  szerkesztőbe vezet. A vendég megerősítheti vagy javíthatja a nevét. A vendéglista
  eredeti neve, stabil vendégazonosítója és a beküldött név külön marad.
  Azonos nevű vendégeket nem vonunk össze; a link nem igazolt személyazonosság.
- A korábbi darabos feltöltés, SHA-256 ellenőrzés, eredetivédő adatbázis-trigger,
  Fabric szöveg/rajz, QR- és általános meghívó, tulajdonosi jogosultság,
  egyedi letöltés és ZIP megmaradt.
- A fotó az eddigi gyors előnézetet használja, mert arra a szerkesztőnek szüksége
  van. Hang és videó esetén a teljes, hash-ellenőrzött eredeti tartós mentése után
  a kérés visszatér; a vendég beküldhet a konvertálás befejezése előtt.
- A meglévő webfolyamatban egy háttérfeldolgozó dolgozik a PostgreSQL-ben tárolt
  soron. Nincs új szolgáltatás, Redis, worker-előfizetés vagy tárhely.
  Tartós foglalás, lejárat, heartbeat és tokenellenőrzés védi a párhuzamos vagy
  újraindult feldolgozást. A lejárt munka újra felvehető. A hibás eredeti
  megmarad, és a tulajdonos újrapróbálhatja a feldolgozást.
- A felület megkülönbözteti a beérkezett/feldolgozás alatti, kész és hibás állapotot.
  A szerveroldali beérkezési/beküldési idő külön van a média valódi metaadatából
  olvasott készítési időtől. Hiányzó idő vagy helyszín nem kerül kitalálásra.
- Az emléktárban kombinálható a típus, a meghívott, a névkeresés, a könyvjelölés,
  az időszak, az esemény, a helyszín és az állapot. Alapértelmezés a legújabb
  beküldés elöl, azonos időpontnál stabil azonosítósorrenddel.
- A fotó, gépelt emlék és kézírás külön jelölhető és visszavonható. A jelölés
  külön táblában, stabil elemazonosítóval és az eredeti forráshivatkozással tárolódik;
  a későbbi könyvszerkesztő ezt felhasználhatja. Az összetartozó elemek csoportja
  megmarad. Hang és videó külön nézetben játszható le és tölthető le.
- A teljes ZIP a szűrőktől és a könyvjelölésektől függetlenül tartalmazza a
  gyűjtő által megőrzött eredetiket, előnézeteket, pillanatképeket és fájljegyzéket.
  A régi külső médiák hivatkozásként szerepelnek a jegyzékben, ahogy korábban;
  ezeket nem nevezzük utólag megőrzött eredetinek.

## Elkülönítés és adatvédelem

A migráció új `collection_*` táblákat hoz létre egy tranzakcióban; a korábbi
tartalmakat nem írja át. Az eredetik és a végleges beküldések meglévő védelme
megmarad. A személyes token a meglévő `BETTER_AUTH_SECRET` titokkal képzett HMAC.
Az elkülönített, általános bejelentkezést nem használó pilotban kizárólag az
érvényes tulajdonosi próbakonfiguráció saját könyvéhez használható a meglévő,
nagy entrópiájú privát tokenhashből, külön kontextussal képzett aláírókulcs.
Ez nem kapcsolja be az általános hitelesítést, és más könyvhöz nem használható.
A vendégtáblában hash és véletlen nonce tárolódik. A nyers token nem kerül
az exportjegyzékbe. A titok cseréjét ennél a funkciónál külön linkmegújítással
kell megtervezni; a mostani kiadás nem cserél titkot.

A visszavonás/újragenerálás a régi személyes linkből megnyitott szerkesztőt is
letiltja. A megőrzött emlékek továbbra is hozzáférhetők a tulajdonosnak.
A tulajdonosi próbasüti kizárólag a saját fiktív könyv új útvonalaira bővült;
más könyv, fizetés, általános tulajdonosi API továbbra sem használható vele.

Fizetős AI-, modell-API- vagy MCP-modellhívás nincs. Hangátirat, automatikus
válogatás/törlés, PDF/könyvoldal-összeállítás, fizetés és automatikus küldés nincs.
A main és a két korábbi alkalmazás kódját/kapcsolatát nem módosítjuk.

## Mentés és visszaállási terv

A kiadás előtti teljes mentés új helye:
`C:\Users\Laci\Documents\ChatGPT\memorybook 2\private-backups\20261203\`.
A november 28-i mentések és kapcsolatfájlok változatlanul megmaradtak.

- `before-personal-invites.dump`: 3 021 364 bájt, 15 tábla, teljes adatbázis,
  konzisztens pillanatkép.
- SHA-256: `baa0f720661c4d67a483b0deac15b830a6e08820a87ff4cbc24f08554ab81cdb`.
- `before-personal-invites-restored.local-restore.json`: valódi, új helyi
  PostgreSQL-adatbázisba visszaállítva. Adat-, szerkezet-, szekvencia- és bináris
  egyezés PASS. A helyi tulajdonos/ACL szándékosan eltér.
- Közvetlenül a kiadás előtti új mentés: `predeploy-personal-invites.dump`,
  3 021 364 bájt; SHA-256
  `5492c777b156a8ed5095dcdf8420d4ce703c5b2acf5df2efa77078f175143a1c`.
  Ennek külön helyi visszaállítása is teljes egyezéssel PASS.
- A mentés további, külön helyi másolatán a migráció kétszeri futtatása PASS:
  a 14 korábbi adattábla tartalma és mind a 6 eredeti fájl változatlan.
  Csak az új táblák és az egy új migrációbejegyzés keletkeztek.
- A tényleges távoli cél ellenőrizve: `memorybook_collection_pilot`,
  `memorybook_collection_app`, `collection_pilot_20261127`, a meglévő fizetős
  `dpg-daatfdjtqb8s73b5qk20-a` példányon. A lejáró ingyenes forrás nincs használva.

Hiba esetén először a **jelenlegi** gyűjtő teljes mentése szükséges, az időközben
érkezett új emlékekkel együtt. Az előző alkalmazáskód visszatelepíthető a fizetős
célkapcsolat megtartásával, mert az új séma additív. A háttérben váró új munkák
a javított változat visszatéréséig megmaradnak. Régi dumpot meglévő adatbázisra
nem játszunk vissza; szükség esetén új, üres, elkülönített célon kell ellenőrizni
és összeegyeztetni az új írásokat. A lejáró ingyenes adatbázis nem visszaállási cél.

## Ellenőrzés és kiadás

Helyi végleges ellenőrzés: **42/42 backend/média/adatbázis/indulás teszt PASS**,
**8/8 böngészős teszt PASS**, nincs kihagyott teszt. A produkciós TypeScript,
Vite build, gyűjtési TypeScript és az érintett gyűjtési fájlok ESLintje PASS.
A build a meglévő közös JavaScript-csomag méretére figyelmeztet (270 kB gzip).
Bizonyíték: `test-results/personal-backend-final.log`,
`test-results/personal-browser-final.log`, `test-results/collection-invitation/`.

A böngészős sor két teljes valódi helyi API/PostgreSQL-folyamatot és a korábbi
felületi szerződésteszteket tartalmazza. A tényleges fő szerver és a Better Auth
süti külön indulási tesztben ellenőrzött. Feldolgozási hibát, újrapróbálást,
lejárt foglalást, két feldolgozó versenyét, ismétlést, valódi dump/restore-t,
eredetivédelmet és keresztkönyves tiltást is ellenőriztünk.

Az első internetes próba feltárta, hogy az elkülönített pilot szándékosan nem
használ Better Auth titkot. A könyvre korlátozott aláírókulcs-kezelés javítása után
**13/13 célzott meghívó-, próbahozzáférési és szerverindítási teszt PASS**, köztük a tényleges
pilothoz hasonló, Better Auth nélküli konfigurációval. Nincs új titok, általános
bejelentkezés-aktiválás vagy adatbázismódosítás ebben a javításban.

A korábbi tulajdonosi vészmentő/export ellenőrző tesztje külön **1/1 PASS**.

## Frissített internetes pilot

Elérhetőség: <https://memorybook-collection-pilot-20261127.onrender.com>.
Tulajdonosi emléktár (a meglévő próbabelépéssel):
<https://memorybook-collection-pilot-20261127.onrender.com/my-books/collection-wedding-pilot-20261127/materials>.

- Futó kód: `c63092eec9b788946e1775fd7ddfb1ec3b435e70`; alapmegvalósítás:
  `e2a43af03cbc64591393872117b3004494d9a202`.
- Render: `srv-dc4qhtrl550s73abg4v0`, sikeres kiadás:
  `dep-dc8smurrjlhs73drgeq0`, LIVE 2026-12-03 21:06:38 magyar idő.
- A szolgáltatás forrásága az új fejlesztési ág. Automatikus telepítés OFF,
  csomag változatlanul free, egy példány; új fizetős erőforrás nincs.
- Tényleges újraindítás: `server_restarted` esemény 21:09:58 magyar idő,
  az új szerverfolyamat indulása 21:10:21-kor naplózott. Ugyanazon mentett
  próbaazonosítókkal az ismételt teljes HTTPS-próba is **PASS**.
- A távoli `main` változatlan: `5d2d4f5338a5ed891dd3b231cf131bed5b36a9ff`.
  A hagyományos és a régi esküvői adatbázis előtte/utána adat-, szerkezet-,
  szekvencia-, bináris- és beállításegyezése PASS.

A két aktív fiktív meghívott: **Fiktív Anna** és **Fiktív Bálint családja**.
Mindkét beküldés tartalmaz fotót, gépelt emléket, kézírást, hangot és videót.
Anna beküldőneve külön „Fiktív Anna és családja”; a vendéglista eredeti neve
megmaradt. Egy harmadik, külön tesztlink visszavonva marad.
A másolható próbalinkek az átadásban és a helyi, figyelmen kívül hagyott
`test-results/personal-invites-live/active-invitation-links.local.json` fájlban
vannak; hozzáférési tokeneket nem teszünk a repositoryba.

HTTPS-ellenőrzés: két egyedi link; névjavítás; öt részből álló vegyes beküldések;
háttérben készülő AV; ismételhető indítás/feltöltés/véglegesítés; külön fotó- és
írottemlék-jelölés és visszavonás; újranyitás utáni állapot; visszavont és cserélt
link tiltása; más vendég/könyv és anonim tulajdonosi elérés tiltása; régi linkek;
kombinált típus/beküldőszűrés; tényleges hang- és videólejátszás mind PASS.

Az egyedi letöltések és a ZIP mind a **12 eredetit** tartalmazzák, a fájlméretek
és SHA-256 lenyomatok egyeznek. A ZIP 18 bejegyzése és CRC-ellenőrzése PASS.
A korábbi **2 beküldés és 6 eredeti** változatlan; az ismételt próba nem hozott
létre új beküldést vagy új fájlt. Az export időbélyege miatt két ZIP teljes
lenyomata eltérhet, miközben az eredeti fájlok bájtjai változatlanok.

Bizonyíték: `test-results/personal-invites-live/verification.json` és az időbélyeges
jelentések; `owner-mobile-mixed.png`, `owner-mobile-media.png`,
`invitation-mobile-1.png`, `invitation-mobile-2.png`. A 390×844 px nézetet
ellenőriztük, vízszintes túllógás nincs. Fizikai készülékpróbának nem minősül.

Záró teljes mentés: `after-personal-invites.dump`, 3 466 112 bájt, 19 tábla;
SHA-256: `22ed41ae6753695447c2833bccf64a5b15283324bdde7234e3f3680d1a9ae35d`.
Új, üres helyi adatbázisba visszaállítva: teljes adat-, szerkezet-, szekvencia-
és bináris egyezés PASS. A mentés a fent megadott december 3-i könyvtárban van.

## Nyitott átvétel és korlátok

A próbált folyamatban nincs ismert blokkoló hiba. A korábbi fájlformátum- és
méretkorlátok érvényesek; HEIC/HEIF és MP3 támogatást ez a munkacsomag nem ad.
Hosszú nevek a mobilválasztó összecsukott mezőjében rövidülhetnek, azonosítójuk
és külön választásuk ettől megmarad. A felhasználói teljes ZIP-kibontás és a
fizikai telefonok átvétele nyitott.

A helyi automatizált Chromium és a mobilméret nem fizikai Samsung/iPhone próba.
Fizikai Samsung/Chrome: NYITOTT. Fizikai iPhone/Safari: NYITOTT.

## Rövid próbaútmutató

1. A meglévő tulajdonosi próbalinkkel nyisd meg az emléktárat. A belépési kulcs
   nem része ennek a repositorynak vagy jelentésnek.
2. Nyisd le a vendéglista/meghívó részt. Ellenőrizd a pár nevét, a szöveget,
   az időpontot és a helyszínt. Adj hozzá egy fiktív vendéget vagy családot,
   majd másold ki a személyes linkjét.
3. Nyisd meg a személyes meghívót külön böngészőben vagy telefonon. Ellenőrizd
   a felajánlott nevet, javítsd, ha szükséges, és válaszd az **Emléket küldök** gombot.
4. A megszokott szerkesztőben adj hozzá fotót, gépelt szöveget és kézírást;
   mellé hangot és videót. Erősítsd meg a beküldő nevét, majd küldd be.
   A hang/videó beérkezési jelzése után nem kell megvárni a háttérfeldolgozást.
5. Tulajdonosként szűrj egyszerre beküldőre és típusra. Ellenőrizd az
   összetartozó emlékeket; jelölj könyvbe egy fotót és egy írott elemet,
   az egyik jelölést vond vissza. Frissítés után ellenőrizd az állapotokat.
6. A hang/videó nézetben próbáld ki a lejátszást és az egyedi letöltést.
   Töltsd le a teljes ZIP-et, és nyisd meg notebookon: a szűrésen kívüli anyagok
   is legyenek benne, a `manifest.json` és `snapshots.json` mellett.
7. Egy külön tesztvendég linkjét vond vissza. A régi linket és a vele már megnyitott
   szerkesztőt frissítve a beküldés legyen tiltott. Újragenerálás után csak az új
   link működjön. A korábbi beküldés a tulajdonosnál maradjon meg.
8. A 3–7. lépést külön Samsung/Chrome és iPhone/Safari készüléken, lehetőleg
   mobilinterneten is végezd el. Készülék, böngésző és eredmény külön rögzítendő.
