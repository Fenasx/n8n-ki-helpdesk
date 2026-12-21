// Entscheidung des Technikers auswerten und messen, wie gut die KI war.
const row = $('Anzeige vorbereiten').first().json.row;
const f = $input.first().json;
const norm = (s) => String(s ?? '').replace(/\r\n/g, '\n').trim();

const entscheidung = norm(f.entscheidung);
const antwort = norm(f.antwort);
const entwurf = norm(row.ki_entwurf);
const notiz = norm(f.loesung_notiz);

if (entscheidung.startsWith('KI-Entwurf verwerfen')) {
  return [
    {
      json: {
        ok: true,
        meldung: `Ticket ${row.ticket_nr} steht auf „manuell“. Der KI-Entwurf wurde verworfen.`,
        update: { ticket_nr: row.ticket_nr, status: 'manuell', ki_bewertung: 'verworfen', loesung_notiz: notiz },
      },
    },
  ];
}

if (!antwort) {
  return [{ json: { ok: false, meldung: 'Keine Antwort eingetragen – Ticket wurde nicht geändert.' } }];
}

const geloest = entscheidung.includes('gelöst');
const ki_bewertung = !entwurf ? 'ohne KI-Entwurf' : antwort === entwurf ? 'unverändert übernommen' : 'korrigiert';
const status = geloest ? 'geloest' : 'beantwortet';

// Anrede und Gruß ergänzt das System, nicht die KI
const nachricht = `Guten Tag ${row.name},\n\n${antwort}\n\nIhr Ticket: ${row.ticket_nr}\n\nViele Grüße\nIhr IT-Support`;

return [
  {
    json: {
      ok: true,
      meldung: `Ticket ${row.ticket_nr} gespeichert (Status: ${status}, KI-Entwurf: ${ki_bewertung}).`,
      an: row.email,
      betreff_mail: `[${row.ticket_nr}] ${row.betreff}`,
      nachricht,
      update: { ticket_nr: row.ticket_nr, status, finale_antwort: antwort, loesung_notiz: notiz, ki_bewertung },
    },
  },
];
