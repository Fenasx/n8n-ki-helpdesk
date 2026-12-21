// Ticket vorbereiten: Ticket-Nummer vergeben, Eingaben säubern und
// sensible Daten schwärzen, BEVOR irgendetwas an die KI geht.
const f = $input.first().json;

const sauber = (v) => String(v ?? '').replace(/\r\n/g, '\n').trim();

// Ticket-Nummer, z. B. T-261221-1430-K7Q
const jetzt = new Date();
const zwei = (n) => String(n).padStart(2, '0');
const zufall = Math.random().toString(36).slice(2, 5).toUpperCase().padEnd(3, 'X');
const ticket_nr =
  `T-${String(jetzt.getFullYear()).slice(2)}${zwei(jetzt.getMonth() + 1)}${zwei(jetzt.getDate())}` +
  `-${zwei(jetzt.getHours())}${zwei(jetzt.getMinutes())}-${zufall}`;

// Datenschutz: Passwörter, IBANs, Kartennummern und E-Mail-Adressen schwärzen.
// Wörter, die nach „Passwort ist …“ kein Passwort sind, bleiben stehen.
const KEIN_PASSWORT = new Set([
  'abgelaufen', 'falsch', 'gesperrt', 'richtig', 'korrekt', 'vergessen', 'nicht', 'neu', 'alt',
  'weg', 'ungültig', 'ungueltig', 'zu', 'leer', 'geändert', 'geaendert', 'das', 'dasselbe', 'gleich',
]);

function schwaerzen(text) {
  const treffer = [];
  let t = text;

  t = t.replace(
    /\b(passwort|kennwort|password|passwd|pw|pin)(\s*(?:ist|lautet|war|=|:)\s*)(["„“']?)(\S{3,})/gi,
    (ganz, wort, trenner, anf, wert) => {
      const roh = wert.replace(/["“”'.,;!?]+$/, '');
      if (KEIN_PASSWORT.has(roh.toLowerCase())) return ganz;
      treffer.push('Passwort');
      return `${wort}${trenner}[ENTFERNT]`;
    },
  );

  t = t.replace(/\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,7}(?:[ ]?[A-Z0-9]{1,3})?\b/g, () => {
    treffer.push('IBAN');
    return '[IBAN ENTFERNT]';
  });

  t = t.replace(/\b(?:\d[ -]?){12,18}\d\b/g, () => {
    treffer.push('Kartennummer');
    return '[NUMMER ENTFERNT]';
  });

  t = t.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, () => {
    treffer.push('E-Mail-Adresse');
    return '[E-MAIL]';
  });

  return { text: t, treffer };
}

const betreff = schwaerzen(sauber(f.betreff));
const beschreibung = schwaerzen(sauber(f.beschreibung));
const geschwaerzt = [...betreff.treffer, ...beschreibung.treffer];

// Feste Regeln für die Priorität (die KI darf erhöhen, aber nie unter diese Regel gehen)
const betroffen = sauber(f.betroffen) || 'Nur ich';
const arbeitsfaehig = sauber(f.arbeitsfaehig) || 'Ja';
let regel_prioritaet = 'niedrig';
if (betroffen === 'Mehrere Kollegen' || arbeitsfaehig === 'Eingeschränkt') regel_prioritaet = 'mittel';
if (betroffen === 'Alle im Unternehmen' || arbeitsfaehig === 'Nein, gar nicht') regel_prioritaet = 'hoch';

return [
  {
    json: {
      ticket_nr,
      eingang: jetzt.toISOString(),
      name: sauber(f.name),
      email: sauber(f.email).toLowerCase(),
      firma: sauber(f.firma),
      betreff: betreff.text,
      beschreibung: beschreibung.text,
      betroffen,
      arbeitsfaehig,
      regel_prioritaet,
      geschwaerzt,
    },
  },
];
