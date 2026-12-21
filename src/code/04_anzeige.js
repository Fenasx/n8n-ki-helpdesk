// Freigabe-Seite vorbereiten: Ticket + KI-Ergebnis als HTML anzeigen.
// Kundentext wird escaped, damit niemand über das Ticket HTML einschleusen kann.
const gesucht = String($('Ticket öffnen').first().json.ticket_nr ?? '').trim().toUpperCase();
const row = $input
  .all()
  .map((i) => i.json)
  .find((r) => r && r.ticket_nr === gesucht);

if (!row) {
  return [{ json: { weiter: false, meldung: `Ticket ${gesucht || '(leer)'} wurde nicht gefunden.` } }];
}
if (!['entwurf', 'manuell'].includes(row.status)) {
  return [{ json: { weiter: false, meldung: `Ticket ${row.ticket_nr} ist bereits bearbeitet (Status: ${row.status}).` } }];
}

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const absatz = (s) => esc(s).replace(/\n/g, '<br>');

const sicherheitText = { hoch: '🟢 hoch', mittel: '🟡 mittel', niedrig: '🔴 niedrig' }[row.ki_sicherheit] || esc(row.ki_sicherheit);
const pruefung = String(row.ki_pruefung || 'OK')
  .split(' | ')
  .map((h) => `<li>${esc(h)}</li>`)
  .join('');

const html = `
<h3>${esc(row.ticket_nr)} · ${esc(row.betreff)}</h3>
<p><b>Von:</b> ${esc(row.name)}, ${esc(row.firma)} (${esc(row.email)})<br>
<b>Betroffen:</b> ${esc(row.betroffen)} · <b>Kann weiterarbeiten:</b> ${esc(row.arbeitsfaehig)}</p>
<p><b>Beschreibung:</b><br>${absatz(row.beschreibung)}</p>
<h4>KI-Einordnung</h4>
<p><b>Kategorie:</b> ${esc(row.kategorie)} · <b>Priorität:</b> ${esc(row.prioritaet)}<br>
<b>Zusammenfassung:</b> ${esc(row.ki_zusammenfassung) || '–'}<br>
<b>Genutzte Artikel:</b> ${esc(row.ki_artikel) || 'keine'} · <b>Sicherheit:</b> ${sicherheitText}</p>
<p><b>Automatische Prüfung:</b></p><ul>${pruefung}</ul>`;

const formular = [
  { fieldType: 'html', elementName: 'ticket', html },
  {
    fieldLabel: 'Entscheidung',
    fieldName: 'entscheidung',
    fieldType: 'dropdown',
    requiredField: true,
    fieldOptions: {
      values: [
        { option: 'Antwort freigeben – Problem gelöst' },
        { option: 'Antwort freigeben – Ticket bleibt offen' },
        { option: 'KI-Entwurf verwerfen – ich bearbeite selbst' },
      ],
    },
  },
  {
    fieldLabel: 'Antwort an den Kunden (KI-Entwurf, bei Bedarf korrigieren)',
    fieldName: 'antwort',
    fieldType: 'textarea',
    defaultValue: row.ki_entwurf || '',
  },
  {
    fieldLabel: 'Was hat das Problem gelöst? (wird zum Wissensartikel)',
    fieldName: 'loesung_notiz',
    fieldType: 'textarea',
    placeholder: 'z. B. Offline-Modus war aktiv, ausgeschaltet → läuft wieder',
  },
];

return [{ json: { weiter: true, row, formular } }];
