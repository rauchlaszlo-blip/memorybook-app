# Vizuális meghívószerkesztő — 2026. december 3.

A meglévő `codex/personal-invites-memory-library-20261203` ág folytatása.
Kiindulás: `cc87a85` dokumentáció, a piloton futó `c63092e` alkalmazáskód.
A helyi munkafa induláskor tiszta volt; a távoli fejlesztési ág és a main
azonosságát is ellenőriztük. A main kiinduló állapota
`5d2d4f5338a5ed891dd3b231cf131bed5b36a9ff`.

## Eredeti prototípus és átvett tartalom

Forrás: <https://memorybook-meghivo-proba-laci.rauchlaszlo.chatgpt.site/?edit=1&v=10>.
A Sites saját forrástárából letöltött tényleges commit:
`127347ed3ae1723115fc801e721402bf7e91e970`.
A lekérdezett Sites-verziószám 9; az URL `v=10` paramétere önmagában nem
forrásverzió-azonosító. Az eredeti prototípust nem módosítottuk és nem publikáltuk újra.

Mind az 55 eredeti háttér bekerült: 20 alapminta, 10 virágminta, 10 lugaskeret,
5 MemoryBook-kép és 10 akvarell. A 15 raszteres kép összesen 28 383 679 bájt;
mindegyik bájtra és SHA-256-ra egyezik az eredeti forrással. A CSS-minták és
SVG-rajzok is az eredeti katalógusból származnak. A képes hátterek színe változatlan;
a rajzolt minták alapszíne és mintaszíne külön állítható.

Ellenőrizhető leltár: `INVITATION_ASSETS_20261203.json`.
Az importáló segédprogram JSON-literálokat olvas, a prototípus JavaScriptjét
nem futtatja. A megőrzött eredeti forrás helye a notebookon:
`C:\Users\Laci\Documents\ChatGPT\memorybook 2\prototype-source-20261203\.sites-checkout`.

A betűtípusok a pilot saját, változatlan OFL-fontfájljaiból töltődnek: Lora,
Noto Sans és Caveat, magyar ékezetes karakterekkel. Így a platform saját
Georgia/Arial/kézírásos helyettesítése nem módosítja a szerkesztett szöveg tördelését.
A 10 WOFF2-fájl összesen 656 852 bájt; a három teljes licenc a fájlok mellett van.
Források és lenyomatok: `INVITATION_FONTS_20261203.json`. Külső fontkérés nincs.

## Integráció és használat

Tulajdonosi szerkesztő: `/my-books/:bookId/invitation`, az emléktár meglévő
vendéglista/meghívó részéből megnyitható. Két oldal, szöveg hozzáadása,
szerkesztése, betűtípus/méret/szín, elhelyezés, forgatás, törlés és visszavonás.
A vendég neve dinamikus mező: az aktuális személyes link meghívottját mutatja,
nem egy minta vagy előnézetben kiválasztott személy nevét menti közösen.

A vendég és a tulajdonos előnézete ugyanazt a rögzített koordinátájú megjelenítőt
használja. A prototípus vendégoldali átrendezése helyett az egész szerkesztett lap
arányosan méreteződik, az elhelyezés és forgatás megmarad. A navigációs és beküldő
gombok a vásznon kívül, legalább 52 px magasak. Hosszú vagy egymásra mozgatott
szövegnél a szerkesztő jelzi a lehetséges ütközést; a tényleges vendéggel is
ellenőrizhető az előnézet. A pár által szándékosan választott kis betű vagy
egymásra tett szöveg nem rendeződik át észrevétlenül.

A mentés központi PostgreSQL-mentés. A szerkesztőben még el nem mentett változat
nem kerül a vendégekhez. A meglévő beállítási revízió közös a szöveges adatokkal;
eltérő revízió esetén nincs csendes felülírás. A vendégnézethez nincs bejelentkezés,
a szerkesztéshez a könyv meglévő tulajdonosi jogosultsága szükséges.
Az `edit` URL-paraméter nem ad hozzáférést.

A meglévő vendéglista, tokenek, visszavonás és újragenerálás marad használatban.
Az **Emléket küldök** a meglévő névmegerősítés és személyes beküldés felé vezet.
A rendszermegosztás és linkmásolás mindig az adott vendég személyes linkjét használja.
Automatikus meghívóküldés nincs. A megosztási tesztek helyettesített böngésző-API-val
futnak; senkinek nem küldenek üzenetet.

## Tárolás, export és visszaállítás

Additív migráció: `20261203-invitation-design-v1`, egy nullable `design_json`
oszlop a meglévő `collection_invitation_settings` táblában. A `NULL` megtartja
a korábbi meghívómegjelenést. Régi kliens a design mező kihagyásával sem írja felül
a mentett designt. Csak verziózott, méretkorlátos szövegobjektumok és katalógus-ID-k
menthetők; tetszőleges HTML, CSS, SVG vagy külső URL nem.

A meghívóbeállítások és a design bekerültek az emléktár fájljegyzékébe és teljes
ZIP-exportjába. A háttérfájlok az alkalmazás verziózott statikus csomagjában vannak;
a teljes adatbázismentés mellett a Git-forrás is szükséges a teljes visszaállításhoz.
A korábbi emlékek, eredetik, kapcsolatok, könyvjelölések és exportfájlok megmaradnak.

Friss kiinduló mentés:
`C:\Users\Laci\Documents\ChatGPT\memorybook 2\private-backups\20261203\before-visual-invitation-20261203.dump`.
Méret: 3 466 112 bájt; SHA-256:
`6e030689ccc0d752020ae849f03a3fdb0f88d05d21817408141654e5cd01aa50`.
Külön üres helyi adatbázisba visszaállítva az adat-, szerkezet-, szekvencia- és
bináris egyezés PASS. A helyi szerepkör/ACL szándékosan különbözik.
A mentés második helyi másolatán a migráció kétszer futott: mind a 19 korábbi
tábla régi adatai és a 12 eredeti fájl változatlan. Az új oszlop minden régi soron
NULL, pontosan egy új migrációbejegyzés keletkezett.

A november 28-i és korábbi december 3-i mentéseket nem írtuk felül.
Hiba esetén először friss mentés kell a már érkezett új írásokkal együtt.
A korábbi `c63092e` kód az additív séma mellett visszatelepíthető a jelenlegi fizetős
adatbázis-kapcsolat megtartásával. Régi mentést nem állítunk vissza a működő
adatbázis fölé, a régi ingyenes forrásra nem kapcsolunk vissza.

## Ellenőrzések és kiadás

A kiadás előtti backend/media/adatbázis-visszaállítási tesztcsomag: 51/51 PASS,
0 kihagyott teszt. A helyi fontellenőrzés és a frissített próbahozzáférés
ellenőrzése további 8/8 PASS. A végleges böngészős csomag 12/12 PASS:
8 meglévő regresszió, Chromium és WebKit vizuális meghívó, eredeti háttérleltár,
valamint késleltetett újratöltés/elveszett mentési válasz/revízióütközés.
TypeScript, célzott ESLint, build és diff-ellenőrzés PASS.

A közvetlenül kiadás előtti `predeploy-visual-invitation.dump` 3 466 112 bájt,
SHA-256: `1f54cd6a33aa61716547f1fdddbf7a6254e411c67ac8a4aa9c06801df5f7067f`.
Külön üres helyi adatbázisba visszaállítása teljes adat-, szerkezet-, szekvencia-
és bináris egyezéssel PASS. A kiadás és az internetes/újraindítás utáni ellenőrzés
eredménye még függőben van.

Fizikai Samsung/Chrome és iPhone/Safari próba: **NINCS ELLENŐRIZVE**.
A számítógépes Chromium/WebKit futtatás nem tényleges készülékpróba.

## Rövid próbalépések

1. A notebook meglévő tulajdonosi belépésével nyisd meg az emléktárat, onnan
   a vendéglista **Meghívó szerkesztése** hivatkozását.
2. Válassz hátteret, módosíts egy szöveget mindkét oldalon, próbáld a méretet,
   színt, betűtípust és forgatást. Válassz valódi próba-vendéget az előnézetben.
3. Nyisd meg a **Vendégnézet** előnézetet 390 és 320 px szélességgel, majd
   ments. Újranyitáskor ugyanaz a szerveren mentett meghívó jelenjen meg.
4. A vendéglistából másold vagy oszd meg a személyes linket. Másik böngészőben,
   illetve telefonon bejelentkezés nélkül ellenőrizd a nevet, hátteret és szöveget.
5. Nyisd meg a **Részletek** oldalt, lépj vissza, majd válaszd az
   **Emléket küldök** gombot. A név megerősítése/javítása után a meglévő beküldő
   nyíljon meg; notebookon az emléktárban ellenőrizhető az összetartozás.
6. Külön tesztvendégen ellenőrizd a visszavonást és az új link létrehozását.
   Samsung/Chrome és iPhone/Safari eredményét külön, tényleges készülékkel rögzítsd.
