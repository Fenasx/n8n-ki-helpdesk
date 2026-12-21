// KI-Antwort prüfen: Die KI-Ausgabe wird nicht blind übernommen.
// Jede Abweichung landet als Hinweis im Feld ki_pruefung, das der Techniker sieht.
const t = $('Ticket vorbereiten').first().json;
const bekannteArtikel = $('KI-Kontext bauen').first().json.artikel_ids || [];
const KATEGORIEN = __KATEGORIEN__;
const STUFEN = ['niedrig', 'mittel', 'hoch'];

const roh = String($input.first().json.text ?? '');
const kiFehler = $input.first().json.error;
const hinweise = [];

if (t.geschwaerzt.length) {
  hinweise.push(`Datenschutz: vor der KI geschwärzt: ${[...new Set(t.geschwaerzt)].join(', ')}`);
}

// 1. JSON aus der Antwort holen (auch wenn die KI ```json-Blöcke oder Text drumherum schreibt)
let ki = null;
if (kiFehler) {
  hinweise.push(`KI nicht erreichbar (${String(kiFehler.message ?? kiFehler).slice(0, 120)}) – bitte manuell bearbeiten`);
} else try {
  const start = roh.indexOf('{');
  const ende = roh.lastIndexOf('}');
  if (start === -1 || ende <= start) throw new Error('kein JSON gefunden');
  ki = JSON.parse(roh.slice(start, ende + 1));
  if (typeof ki !== 'object' || Array.isArray(ki)) throw new Error('kein Objekt');
} catch (e) {
  ki = null;
  hinweise.push(`KI-Antwort war kein gültiges JSON (${e.message}) – bitte manuell bearbeiten`);
}

let kategorie = 'Sonstiges';
let prioritaet = t.regel_prioritaet;
let zusammenfassung = '';
let artikel = [];
let sicherheit = 'niedrig';
let entwurf = '';
let status = 'manuell';

if (ki) {
  // 2. Kategorie nur aus der erlaubten Liste
  if (KATEGORIEN.includes(ki.kategorie)) kategorie = ki.kategorie;
  else hinweise.push(`Unbekannte Kategorie „${ki.kategorie}“ → „Sonstiges“`);

  // 3. Priorität: KI darf erhöhen, aber nie unter die feste Regel gehen
  const kiPrio = STUFEN.includes(ki.prioritaet) ? ki.prioritaet : null;
  if (!kiPrio) hinweise.push(`Ungültige Priorität „${ki.prioritaet}“ → Regelwert`);
  if (kiPrio && STUFEN.indexOf(kiPrio) >= STUFEN.indexOf(t.regel_prioritaet)) {
    prioritaet = kiPrio;
  } else if (kiPrio) {
    hinweise.push(`Priorität von „${kiPrio}“ auf „${t.regel_prioritaet}“ angehoben (Regel: ${t.betroffen} / weiterarbeiten: ${t.arbeitsfaehig})`);
  }

  // 4. Nur Artikel zulassen, die es wirklich gibt
  const genannt = Array.isArray(ki.artikel) ? ki.artikel.map(String) : [];
  artikel = genannt.filter((id) => bekannteArtikel.includes(id));
  const erfunden = genannt.filter((id) => !bekannteArtikel.includes(id));
  if (erfunden.length) hinweise.push(`KI nannte Artikel, die es nicht gibt: ${erfunden.join(', ')} – entfernt`);

  // 5. Sicherheit: ohne echten Artikel höchstens „niedrig“
  sicherheit = STUFEN.includes(ki.sicherheit) ? ki.sicherheit : 'niedrig';
  if (!artikel.length && sicherheit !== 'niedrig') {
    hinweise.push(`Sicherheit „${sicherheit}“ ohne passenden Artikel → „niedrig“`);
    sicherheit = 'niedrig';
  }

  zusammenfassung = String(ki.zusammenfassung ?? '').trim().slice(0, 300);
  entwurf = String(ki.antwort ?? '').replace(/\r\n/g, '\n').trim();

  // Anrede und Grußformel ergänzt das System – hält sich die KI nicht daran, wird hier gekürzt
  const vorher = entwurf;
  entwurf = entwurf
    .replace(/^(guten (tag|morgen|abend)|hallo|sehr geehrte[rs]?|liebe[rs]?)\b[^\n]*\n+/i, '')
    .replace(/\n+(mit freundlichen grüßen|freundliche grüße|viele grüße|beste grüße|mfg)\b[\s\S]*$/i, '')
    .trim();
  if (entwurf !== vorher) hinweise.push('Anrede/Grußformel der KI entfernt (ergänzt das System)');

  // 6. Inhalt des Entwurfs prüfen
  if (!entwurf) {
    hinweise.push('KI hat keinen Antwortentwurf geliefert');
  } else {
    const GEHEIM = '\\b(passwort|kennwort|password|mfa-code|bestätigungscode|einmalcode|tan)\\b';
    const SCHICKEN = '\\b(senden|schicken|zuschicken|zusenden|mitteilen|teilen|nennen sie uns)\\b';
    const fragtNachGeheimnis =
      new RegExp(`${GEHEIM}[^.\\n]{0,60}${SCHICKEN}`, 'i').test(entwurf) ||
      new RegExp(`${SCHICKEN}[^.\\n]{0,60}${GEHEIM}`, 'i').test(entwurf);
    if (fragtNachGeheimnis) {
      hinweise.push('ACHTUNG: Entwurf fragt scheinbar nach Passwort oder Code – unbedingt prüfen');
      sicherheit = 'niedrig';
    }
    if (/\[(ENTFERNT|IBAN ENTFERNT|NUMMER ENTFERNT|E-MAIL)\]/.test(entwurf)) {
      hinweise.push('Entwurf enthält geschwärzten Text – prüfen');
    }
    if (entwurf.length > 2500) hinweise.push('Entwurf ist sehr lang – kürzen');
    status = 'entwurf';
  }
}

return [
  {
    json: {
      ticket_nr: t.ticket_nr,
      eingang: t.eingang,
      name: t.name,
      email: t.email,
      firma: t.firma,
      betreff: t.betreff,
      beschreibung: t.beschreibung,
      betroffen: t.betroffen,
      arbeitsfaehig: t.arbeitsfaehig,
      kategorie,
      prioritaet,
      ki_zusammenfassung: zusammenfassung,
      ki_entwurf: entwurf,
      ki_artikel: artikel.join(', '),
      ki_sicherheit: sicherheit,
      ki_pruefung: hinweise.length ? hinweise.join(' | ') : 'OK',
      status,
      finale_antwort: '',
      loesung_notiz: '',
      ki_bewertung: '',
      kb_erstellt: false,
    },
  },
];
