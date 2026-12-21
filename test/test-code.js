// Testet die Code-Nodes ohne n8n: $input und $('Node') werden nachgebaut.
// Aufruf: node test/test-code.js
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const KATEGORIEN = ['E-Mail/Outlook', 'Teams', 'Konto/Passwort/MFA', 'Drucker', 'OneDrive/SharePoint', 'Netzwerk/WLAN', 'Hardware', 'Software', 'Sonstiges'];
const quelle = (d) => fs.readFileSync(path.join(__dirname, '..', 'src', 'code', d), 'utf8').replace(/__KATEGORIEN__/g, JSON.stringify(KATEGORIEN));

function lauf(datei, eingabe, knoten = {}) {
  const items = eingabe.map((json) => ({ json }));
  const $input = { all: () => items, first: () => items[0] };
  const $ = (name) => {
    if (!(name in knoten)) throw new Error(`Node „${name}“ im Test nicht vorhanden`);
    const its = knoten[name].map((json) => ({ json }));
    return { first: () => its[0], all: () => its, itemMatching: (i) => its[i] };
  };
  return new Function('$input', '$', quelle(datei))($input, $).map((i) => i.json);
}

let ok = 0;
const test = (name, fn) => {
  try {
    fn();
    ok++;
    console.log('✓', name);
  } catch (e) {
    console.log('✗', name, '\n   ', e.message);
    process.exitCode = 1;
  }
};

// ---------- Ticket vorbereiten ----------
const formular = (beschreibung, extra = {}) => ({
  name: ' Anna Muster ', email: 'Anna@Firma.de', firma: 'Muster GmbH', betreff: 'Outlook', beschreibung,
  betroffen: 'Nur ich', arbeitsfaehig: 'Ja', ...extra,
});

test('Passwort wird geschwärzt', () => {
  const [t] = lauf('01_ticket_vorbereiten.js', [formular('Mein Passwort ist Sommer2024! und geht nicht')]);
  assert.ok(!t.beschreibung.includes('Sommer2024'), t.beschreibung);
  assert.ok(t.beschreibung.includes('[ENTFERNT]'));
  assert.deepStrictEqual(t.geschwaerzt, ['Passwort']);
});
test('„Passwort ist abgelaufen“ bleibt lesbar', () => {
  const [t] = lauf('01_ticket_vorbereiten.js', [formular('Mein Passwort ist abgelaufen.')]);
  assert.strictEqual(t.beschreibung, 'Mein Passwort ist abgelaufen.');
  assert.deepStrictEqual(t.geschwaerzt, []);
});
test('IBAN, Kartennummer und E-Mail werden geschwärzt', () => {
  const [t] = lauf('01_ticket_vorbereiten.js', [formular('IBAN DE89 3704 0044 0532 0130 00, Karte 4111 1111 1111 1111, schreibt an chef@firma.de')]);
  assert.ok(!/3704|4111|chef@/.test(t.beschreibung), t.beschreibung);
  assert.deepStrictEqual(t.geschwaerzt, ['IBAN', 'Kartennummer', 'E-Mail-Adresse']);
});
test('Handynummer bleibt (12 Ziffern sind keine Kartennummer)', () => {
  const [t] = lauf('01_ticket_vorbereiten.js', [formular('Rückruf unter 0176 21967188')]);
  assert.ok(t.beschreibung.includes('0176 21967188'));
});
test('Prioritätsregel: alle betroffen → hoch, eingeschränkt → mittel', () => {
  assert.strictEqual(lauf('01_ticket_vorbereiten.js', [formular('x', { betroffen: 'Alle im Unternehmen' })])[0].regel_prioritaet, 'hoch');
  assert.strictEqual(lauf('01_ticket_vorbereiten.js', [formular('x', { arbeitsfaehig: 'Eingeschränkt' })])[0].regel_prioritaet, 'mittel');
  assert.strictEqual(lauf('01_ticket_vorbereiten.js', [formular('x')])[0].regel_prioritaet, 'niedrig');
});
test('Ticketnummer-Format und E-Mail klein', () => {
  const [t] = lauf('01_ticket_vorbereiten.js', [formular('x')]);
  assert.match(t.ticket_nr, /^T-\d{6}-\d{4}-[A-Z0-9]{3}$/);
  assert.strictEqual(t.email, 'anna@firma.de');
  assert.strictEqual(t.name, 'Anna Muster');
});

// ---------- KI-Kontext ----------
const ticket = lauf('01_ticket_vorbereiten.js', [formular('Outlook holt keine Mails, Passwort: geheim123')])[0];
const startwissen = require('../src/startwissen');

test('Kontext: nur freigegebene Artikel, keine Kundendaten im Prompt', () => {
  const wissen = [...startwissen, { artikel_id: 'KB-099', titel: 'Ungeprüft', freigegeben: false }];
  const [k] = lauf('02_ki_kontext.js', wissen, { 'Ticket vorbereiten': [ticket] });
  assert.strictEqual(k.artikel_ids.length, 8);
  assert.ok(!k.prompt.includes('KB-099'));
  assert.ok(!k.prompt.includes('Anna') && !k.prompt.includes('Muster GmbH') && !k.prompt.includes('geheim123'));
});
test('Kontext: leere Wissensdatenbank (leeres Item) bricht nicht ab', () => {
  const [k] = lauf('02_ki_kontext.js', [{}], { 'Ticket vorbereiten': [ticket] });
  assert.deepStrictEqual(k.artikel_ids, []);
  assert.ok(k.prompt.includes('leer'));
});

// ---------- KI-Antwort prüfen ----------
const kontext = { artikel_ids: startwissen.map((a) => a.artikel_id) };
const pruefe = (text, t = ticket) => lauf('03_ki_pruefen.js', [{ text }], { 'Ticket vorbereiten': [t], 'KI-Kontext bauen': [kontext] })[0];
const gut = { kategorie: 'E-Mail/Outlook', prioritaet: 'mittel', zusammenfassung: 'Outlook synchronisiert nicht.', artikel: ['KB-001'], sicherheit: 'hoch', antwort: '1. Outlook neu starten.' };

test('Gültige Antwort → Status entwurf', () => {
  const r = pruefe(JSON.stringify(gut));
  assert.strictEqual(r.status, 'entwurf');
  assert.strictEqual(r.ki_artikel, 'KB-001');
  assert.strictEqual(r.ki_sicherheit, 'hoch');
  assert.ok(r.ki_pruefung.includes('Datenschutz'));
});
test('JSON in ```-Block wird erkannt', () => {
  assert.strictEqual(pruefe('```json\n' + JSON.stringify(gut) + '\n```').status, 'entwurf');
});
test('Kein JSON → manuell', () => {
  const r = pruefe('Tut mir leid, das kann ich nicht.');
  assert.strictEqual(r.status, 'manuell');
  assert.ok(r.ki_pruefung.includes('kein gültiges JSON'));
});
test('KI ausgefallen (kein text) → manuell, Ticket bleibt erhalten', () => {
  const r = lauf('03_ki_pruefen.js', [{ error: 'quota exceeded' }], { 'Ticket vorbereiten': [ticket], 'KI-Kontext bauen': [kontext] })[0];
  assert.strictEqual(r.status, 'manuell');
  assert.strictEqual(r.ticket_nr, ticket.ticket_nr);
  assert.ok(r.ki_pruefung.includes('KI nicht erreichbar (quota exceeded)'), r.ki_pruefung);
});
test('Erfundener Artikel wird entfernt, Sicherheit sinkt', () => {
  const r = pruefe(JSON.stringify({ ...gut, artikel: ['KB-777'] }));
  assert.strictEqual(r.ki_artikel, '');
  assert.strictEqual(r.ki_sicherheit, 'niedrig');
  assert.ok(r.ki_pruefung.includes('KB-777'));
});
test('Priorität nie unter der Regel', () => {
  const hoch = { ...ticket, regel_prioritaet: 'hoch', betroffen: 'Alle im Unternehmen' };
  const r = pruefe(JSON.stringify({ ...gut, prioritaet: 'niedrig' }), hoch);
  assert.strictEqual(r.prioritaet, 'hoch');
  assert.ok(r.ki_pruefung.includes('angehoben'));
});
test('Unbekannte Kategorie → Sonstiges', () => {
  assert.strictEqual(pruefe(JSON.stringify({ ...gut, kategorie: 'Kaffeemaschine' })).kategorie, 'Sonstiges');
});
test('Entwurf fragt nach Passwort → Warnung (beide Satzstellungen)', () => {
  for (const antwort of ['Bitte senden Sie uns Ihr Passwort.', 'Teilen Sie uns Ihr Kennwort mit.', 'Ihr Passwort bitte per Mail schicken.']) {
    const r = pruefe(JSON.stringify({ ...gut, antwort }));
    assert.ok(r.ki_pruefung.includes('ACHTUNG'), antwort);
    assert.strictEqual(r.ki_sicherheit, 'niedrig');
  }
});
test('„Geben Sie das neue Passwort ein“ ist kein Alarm', () => {
  const r = pruefe(JSON.stringify({ ...gut, antwort: 'Geben Sie das neue Passwort auch in der Outlook-App ein.' }));
  assert.ok(!r.ki_pruefung.includes('ACHTUNG'), r.ki_pruefung);
});
test('Anrede und Grußformel der KI werden entfernt', () => {
  const antwort = 'Guten Tag,\n\n1. Outlook neu starten.\n2. Offline-Modus aus.\n\nMit freundlichen Grüßen\nIhr IT-Support-Team';
  const r = pruefe(JSON.stringify({ ...gut, antwort }));
  assert.strictEqual(r.ki_entwurf, '1. Outlook neu starten.\n2. Offline-Modus aus.');
  assert.ok(r.ki_pruefung.includes('Grußformel'));
});
test('Entwurf ohne Anrede bleibt unverändert', () => {
  const r = pruefe(JSON.stringify(gut));
  assert.strictEqual(r.ki_entwurf, gut.antwort);
  assert.ok(!r.ki_pruefung.includes('Grußformel'));
});
test('Ausgabe hat genau die Tabellenspalten', () => {
  const spalten = ['ticket_nr', 'eingang', 'name', 'email', 'firma', 'betreff', 'beschreibung', 'betroffen', 'arbeitsfaehig', 'kategorie', 'prioritaet', 'ki_zusammenfassung', 'ki_entwurf', 'ki_artikel', 'ki_sicherheit', 'ki_pruefung', 'status', 'finale_antwort', 'loesung_notiz', 'ki_bewertung', 'kb_erstellt'];
  assert.deepStrictEqual(Object.keys(pruefe(JSON.stringify(gut))).sort(), spalten.sort());
});

// ---------- Freigabe ----------
const gespeichert = { ...pruefe(JSON.stringify(gut)), betreff: '<script>alert(1)</script>' };
const anzeige = (ticket_nr, rows) => lauf('04_anzeige.js', rows, { 'Ticket öffnen': [{ ticket_nr }] })[0];

test('Ticket nicht gefunden', () => {
  const r = anzeige('T-000000-0000-AAA', [{}]);
  assert.strictEqual(r.weiter, false);
  assert.ok(r.meldung.includes('nicht gefunden'));
});
test('Bereits bearbeitetes Ticket wird nicht erneut geöffnet', () => {
  const r = anzeige(gespeichert.ticket_nr, [{ ...gespeichert, status: 'geloest' }]);
  assert.strictEqual(r.weiter, false);
});
test('Kundentext wird escaped (kein HTML-Einschleusen)', () => {
  const r = anzeige(gespeichert.ticket_nr.toLowerCase(), [gespeichert]);
  assert.strictEqual(r.weiter, true);
  assert.ok(!r.formular[0].html.includes('<script>'));
  assert.ok(r.formular[0].html.includes('&lt;script&gt;'));
  assert.strictEqual(r.formular[2].defaultValue, gut.antwort);
});

const entscheide = (f) => lauf('05_entscheidung.js', [f], { 'Anzeige vorbereiten': [{ row: gespeichert }] })[0];
test('Unverändert freigegeben + gelöst', () => {
  const r = entscheide({ entscheidung: 'Antwort freigeben – Problem gelöst', antwort: gut.antwort, loesung_notiz: 'Offline-Modus aus' });
  assert.strictEqual(r.update.status, 'geloest');
  assert.strictEqual(r.update.ki_bewertung, 'unverändert übernommen');
  assert.ok(r.nachricht.startsWith('Guten Tag Anna Muster'));
});
test('Korrigiert + offen', () => {
  const r = entscheide({ entscheidung: 'Antwort freigeben – Ticket bleibt offen', antwort: 'Bitte starten Sie den PC neu.' });
  assert.strictEqual(r.update.status, 'beantwortet');
  assert.strictEqual(r.update.ki_bewertung, 'korrigiert');
});
test('Verworfen → manuell, keine Mail', () => {
  const r = entscheide({ entscheidung: 'KI-Entwurf verwerfen – ich bearbeite selbst', antwort: '' });
  assert.strictEqual(r.update.status, 'manuell');
  assert.strictEqual(r.an, undefined);
});
test('Freigabe ohne Text wird abgelehnt', () => {
  assert.strictEqual(entscheide({ entscheidung: 'Antwort freigeben – Problem gelöst', antwort: '  ' }).ok, false);
});

// ---------- Wissensartikel ----------
const geloest = [
  { ...gespeichert, ticket_nr: 'T-261221-1000-AAA', status: 'geloest', finale_antwort: 'Offline-Modus ausschalten.', loesung_notiz: 'Offline arbeiten war an' },
  { ...gespeichert, ticket_nr: 'T-261221-1100-BBB', status: 'geloest', finale_antwort: 'Teams neu installiert.', loesung_notiz: 'Cache gelöscht' },
];
const prompts = lauf('06_artikel_prompts.js', geloest, { 'Wissen laden': startwissen });
test('Artikelnummern laufen weiter (KB-009, KB-010)', () => {
  assert.deepStrictEqual(prompts.map((p) => p.artikel_id), ['KB-009', 'KB-010']);
  assert.ok(prompts[0].prompt.includes('Offline arbeiten war an'));
  assert.ok(!prompts[0].prompt.includes('anna@firma.de'));
});
test('Artikel prüfen: neu, Duplikat, kaputt', () => {
  const ki = [
    { text: JSON.stringify({ titel: 'Teams-Cache löschen bei T-261221-1100-BBB', kategorie: 'Teams', symptome: 'Teams startet nicht, Mail an anna@firma.de', schritte: ['1. Teams beenden', 'Cache-Ordner leeren'], duplikat_von: '' }) },
    { text: JSON.stringify({ titel: 'Outlook offline', kategorie: 'E-Mail/Outlook', symptome: 'x', schritte: ['a'], duplikat_von: 'KB-001' }) },
    { text: 'kein json' },
  ];
  const r = lauf('07_artikel_pruefen.js', ki, { 'Wissen laden': startwissen, 'Artikel-Prompts bauen': [prompts[1], prompts[0], prompts[0]] });
  assert.strictEqual(r.length, 2);
  assert.strictEqual(r[0].art, 'neu');
  assert.strictEqual(r[0].artikel.artikel_id, 'KB-010');
  assert.strictEqual(r[0].artikel.freigegeben, false);
  assert.strictEqual(r[0].artikel.loesung, '1. Teams beenden\n2. Cache-Ordner leeren');
  assert.ok(!/T-261221|anna@/.test(r[0].artikel.titel + r[0].artikel.symptome));
  assert.strictEqual(r[1].art, 'duplikat');
  assert.strictEqual(r[1].duplikat_von, 'KB-001');
});

console.log(`\n${ok} Tests bestanden${process.exitCode ? ', es gab Fehler' : ''}.`);
