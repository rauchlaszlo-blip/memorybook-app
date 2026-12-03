import type {AppLanguage} from '../i18n';

const copy = {
  title: ['Személyes meghívók', 'Personal invitations', 'Persönliche Einladungen'],
  intro: ['Írd meg a meghívót, vedd fel a vendégeket, majd másold és oszd meg a személyes linkjüket.', 'Write your invitation, add guests, then copy and share their personal links.', 'Schreibt eure Einladung, fügt Gäste hinzu und teilt ihre persönlichen Links.'],
  couple: ['A pár neve', 'Couple’s names', 'Namen des Paares'],
  text: ['Meghívószöveg', 'Invitation message', 'Einladungstext'],
  date: ['Esemény időpontja', 'Event date and time', 'Datum und Uhrzeit'],
  place: ['Esemény helyszíne', 'Event location', 'Veranstaltungsort'],
  save: ['Meghívó mentése', 'Save invitation', 'Einladung speichern'],
  saved: ['A meghívót elmentettük.', 'Invitation saved.', 'Einladung gespeichert.'],
  guest: ['Vendég vagy család neve', 'Guest or family name', 'Name des Gastes oder der Familie'],
  add: ['Vendég felvétele', 'Add guest', 'Gast hinzufügen'],
  copy: ['Link másolása', 'Copy link', 'Link kopieren'],
  share: ['Megosztás', 'Share', 'Teilen'],
  shareInvitation: ['Meghívó megosztása', 'Share invitation', 'Einladung teilen'],
  shared: ['A meghívó megosztási ablaka megnyílt.', 'The invitation sharing dialog opened.', 'Der Dialog zum Teilen der Einladung wurde geöffnet.'],
  manualCopy: ['A link az alábbi mezőből másolható.', 'Copy the link from the field below.', 'Kopiere den Link aus dem Feld unten.'],
  designer: ['Vizuális meghívószerkesztő', 'Visual invitation editor', 'Visueller Einladungseditor'],
  designerHint: ['Kétoldalas meghívó hátterekkel és szabadon elhelyezhető szövegekkel. A mentett változat minden vendégnek a saját nevével jelenik meg.', 'A two-page invitation with backgrounds and freely placed text. The saved design displays each guest’s own name.', 'Eine zweiseitige Einladung mit Hintergründen und frei platzierten Texten. Das gespeicherte Design zeigt den Namen des jeweiligen Gastes.'],
  copied: ['A linket a vágólapra másoltuk.', 'Link copied to clipboard.', 'Link in die Zwischenablage kopiert.'],
  link: ['Személyes meghívólink', 'Personal invitation link', 'Persönlicher Einladungslink'],
  revoke: ['Link visszavonása', 'Revoke link', 'Link widerrufen'],
  regenerate: ['Új link létrehozása', 'Create new link', 'Neuen Link erstellen'],
  revoked: ['Visszavont link', 'Revoked link', 'Widerrufener Link'],
  confirmRevoke: ['Visszavonod ezt a meghívólinket? A már beérkezett emlékek megmaradnak.', 'Revoke this invitation link? Received memories will be kept.', 'Diesen Einladungslink widerrufen? Eingegangene Erinnerungen bleiben erhalten.'],
  confirmNew: ['Új linket hozol létre? A régi link ezután nem használható.', 'Create a new link? The old link will stop working.', 'Neuen Link erstellen? Der bisherige Link ist danach ungültig.'],
  privacy: ['A link a meghívás eredetét jelzi. A vendég javíthatja a beküldő nevét; a vendéglista neve megmarad. Meghívót automatikusan nem küldünk.', 'The link records the invitation’s origin. Guests can correct their submission name; the guest list stays unchanged. Invitations are not sent automatically.', 'Der Link kennzeichnet den Ursprung der Einladung. Gäste können ihren Absendernamen korrigieren; die Gästeliste bleibt unverändert. Einladungen werden nicht automatisch versendet.'],
  empty: ['Még nincs vendég a listán.', 'No guests yet.', 'Noch keine Gäste.'],
  loading: ['Betöltés…', 'Loading…', 'Wird geladen…'],
  error: ['Nem sikerült. A megadott adatokat megtartottuk; próbáld újra.', 'This did not work. Your entries are preserved; please retry.', 'Das hat nicht geklappt. Deine Eingaben bleiben erhalten; bitte erneut versuchen.'],
  conflict: ['A meghívót közben másik ablakban módosították. Újratöltés előtt másold ki a saját szövegedet.', 'The invitation changed in another window. Copy your text before reloading.', 'Die Einladung wurde in einem anderen Fenster geändert. Kopiere deinen Text vor dem Neuladen.'],
  welcome: ['Szeretettel meghívunk', 'You are warmly invited', 'Wir laden euch herzlich ein'],
  send: ['Emléket küldök', 'Send a memory', 'Erinnerung senden'],
  sending: ['Megnyitás…', 'Opening…', 'Wird geöffnet…'],
  name: ['Beküldő neve', 'Sender name', 'Absendername'],
  confirmName: ['{name} nevében küldesz?', 'Are you sending on behalf of {name}?', 'Sendest du im Namen von {name}?'],
  nameHint: ['A nevet megerősítheted vagy javíthatod. Így fog megjelenni az emlék mellett.', 'Confirm or correct the name. It will appear with your memory.', 'Bestätige oder korrigiere den Namen. Er wird bei deiner Erinnerung angezeigt.'],
  confirm: ['Név megerősítése', 'Confirm name', 'Namen bestätigen'],
  confirmed: ['Név megerősítve', 'Name confirmed', 'Name bestätigt'],
  unavailable: ['Ez a meghívó már nem érhető el. Kérj új linket a meghívódtól.', 'This invitation is no longer available. Ask your host for a new link.', 'Diese Einladung ist nicht mehr verfügbar. Bitte den Gastgeber um einen neuen Link.'],
  dateMissing: ['Az időpontot hamarosan megadjuk.', 'The date will be announced soon.', 'Das Datum wird bald bekannt gegeben.'],
  placeMissing: ['A helyszínt hamarosan megadjuk.', 'The location will be announced soon.', 'Der Ort wird bald bekannt gegeben.'],
} as const;
export type InvitationCopyKey=keyof typeof copy;
export function invitationText(language:AppLanguage,key:InvitationCopyKey,values:Record<string,string>={}){
  let value:string=copy[key][language==='hu'?0:language==='en'?1:2];
  for(const [name,replacement] of Object.entries(values))value=value.replaceAll(`{${name}}`,replacement);
  return value;
}
