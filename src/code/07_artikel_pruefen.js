// KI-Artikel prüfen. Fehlerhafte Antworten werden übersprungen (nächster Lauf versucht es erneut).
// Neue Artikel starten mit freigegeben = false: Ein Mensch gibt sie in der Tabelle frei,
// erst dann nutzt der Ticket-Workflow sie.
const KATEGORIEN = __KATEGORIEN__;
const wissenIds = $('Wissen laden').all().map((i) => i.json.artikel_id).filter(Boolean);
const ergebnis = [];

$input.all().forEach((item, index) => {
  const quelle = $('Artikel-Prompts bauen').itemMatching(index).json;
  const roh = String(item.json.text ?? '');
  let ki;
  try {
    ki = JSON.parse(roh.slice(roh.indexOf('{'), roh.lastIndexOf('}') + 1));
  } catch (e) {
    return; // ungültig → überspringen
  }

  const titel = String(ki.titel ?? '').trim().slice(0, 120);
  const schritte = (Array.isArray(ki.schritte) ? ki.schritte : [])
    .map((s) => String(s).replace(/^\s*\d+[.)]\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 8);
  if (!titel || !schritte.length) return;

  const duplikat = wissenIds.includes(ki.duplikat_von) ? ki.duplikat_von : '';
  if (duplikat) {
    ergebnis.push({ json: { art: 'duplikat', ticket_nr: quelle.ticket_nr, duplikat_von: duplikat } });
    return;
  }

  // Personenbezogene Reste rausfiltern, falls die KI sie doch übernimmt
  const ohneDaten = (s) => String(s).replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[E-MAIL]').replace(/\bT-\d{6}-\d{4}-\w{3}\b/g, '');

  ergebnis.push({
    json: {
      art: 'neu',
      ticket_nr: quelle.ticket_nr,
      artikel: {
        artikel_id: quelle.artikel_id,
        titel: ohneDaten(titel),
        kategorie: KATEGORIEN.includes(ki.kategorie) ? ki.kategorie : 'Sonstiges',
        symptome: ohneDaten(String(ki.symptome ?? '').trim().slice(0, 400)),
        loesung: schritte.map((s, i) => `${i + 1}. ${ohneDaten(s)}`).join('\n'),
        quelle: quelle.ticket_nr,
        freigegeben: false,
      },
    },
  });
});

return ergebnis;
