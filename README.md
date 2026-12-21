# KI-Helpdesk mit n8n

Ein kleiner 1st-Level-Helpdesk, gebaut mit n8n und einer KI (Google Gemini). Kunden melden Probleme über ein Formular, die KI ordnet ein und schreibt einen Antwortentwurf, ein Techniker prüft und gibt frei. Aus gelösten Tickets entstehen automatisch neue Wissensartikel.

**Der Grundsatz: Die KI schlägt vor, der Code prüft, der Mensch entscheidet.**

[![Demo-Video ansehen](docs/video-vorschau.png)](https://fenasx.github.io/n8n-ki-helpdesk/docs/demo.mp4)

*Demo-Video (54 s): echter Durchlauf in n8n mit Gemini. Sprecher: KI-Stimme (ElevenLabs).*

| Kunde | Techniker |
|---|---|
| ![Support-Formular](docs/formular.png) | ![Freigabe-Seite](docs/freigabe.png) |

*(Screenshots aus dem Testlauf mit Test-KI)*

## Ablauf

```
Kunde füllt Formular aus
  → Datenschutz: Passwörter, IBANs, Kartennummern, E-Mail-Adressen schwärzen
  → KI ordnet ein und schreibt einen Entwurf (nur mit freigegebenen Wissensartikeln)
  → Code prüft die KI-Antwort
  → Ticket wird gespeichert, optional Push-Nachricht an den Techniker
Techniker öffnet das Ticket
  → sieht Ticket, KI-Einordnung und alle Prüf-Hinweise
  → gibt frei, korrigiert oder verwirft
  → gespeichert wird auch, ob die KI gut war
Täglich um 18 Uhr
  → aus gelösten Tickets schreibt die KI Wissensartikel
  → neue Artikel werden erst genutzt, wenn ein Mensch sie freigibt
```

## Was der Code an der KI prüft

Die KI-Antwort wird nie blind übernommen. Jede Auffälligkeit landet sichtbar beim Techniker:

- **Format:** Ist die Antwort gültiges JSON? Wenn nicht, oder wenn die KI gar nicht erreichbar ist, wird das Ticket trotzdem gespeichert, mit Status *manuell*.
- **Erfundene Quellen:** Nennt die KI einen Wissensartikel, den es nicht gibt, wird er entfernt und die Sicherheit herabgestuft.
- **Priorität:** Feste Regeln gelten immer (z. B. „alle im Unternehmen betroffen“ = hoch). Die KI darf hochstufen, aber nie darunter gehen.
- **Kategorien:** Nur Werte aus einer festen Liste.
- **Gefährliche Entwürfe:** Fragt der Entwurf nach Passwort, MFA-Code oder TAN, gibt es eine deutliche Warnung.
- **Prompt-Injection:** Der Kundentext ist als Eingabe markiert, nicht als Anweisung. Auf der Freigabe-Seite wird er HTML-escaped.

## Datenschutz

- Name, E-Mail und Firma gehen **nicht** an die KI, nur Betreff und Beschreibung.
- Passwörter, IBANs, Kartennummern und E-Mail-Adressen werden vor der KI geschwärzt und gar nicht erst gespeichert. Der Kunde bekommt einen Hinweis.
- Die Freigabe-Seite ist nur für angemeldete n8n-Nutzer.
- Die Push-Nachricht enthält keine Kundendaten, nur Ticketnummer, Kategorie und Priorität.
- **Wichtig:** Im kostenlosen Gemini-Tarif nutzt Google die Eingaben zur Produktverbesserung. Damit nur Testdaten verwenden. Für echte Kundendaten: bezahlter API-Tarif oder ein lokales Modell (z. B. Ollama, in n8n nur ein anderer Modell-Node).

## KI-Qualität messen

Bei jeder Freigabe wird gespeichert, ob der KI-Entwurf **unverändert übernommen**, **korrigiert** oder **verworfen** wurde. In der Tabelle `helpdesk_tickets` sieht man so, wie oft die KI wirklich Arbeit spart.

## Einrichtung (ca. 15 Minuten)

1. **n8n starten** (braucht Node.js 24 oder neuer, prüfen mit `node -v`):
   ```
   npx n8n
   ```
   Dann http://localhost:5678 öffnen und ein Konto anlegen.
2. **Workflows importieren:** Die vier Dateien aus `workflows/` nacheinander importieren (Workflow öffnen → Menü „…“ → *Import from File*).
3. **Gemini-Schlüssel:** Kostenlos unter https://aistudio.google.com/apikey erstellen. In den Workflows 1 und 3 auf den Node **Gemini** klicken und den Schlüssel als neue Zugangsdaten anlegen.
4. **Einrichtung ausführen:** Workflow *Helpdesk 0* öffnen und *Execute workflow* klicken. Das legt die Tabellen an und füllt 8 Beispiel-Artikel ein.
5. **Workflows 1 bis 3 aktivieren** (*Publish*).
6. Fertig:
   - Kundenformular: http://localhost:5678/form/support
   - Freigabe (nur angemeldet): http://localhost:5678/form/freigabe
   - Tabellen: in n8n links unter *Data tables*. Neue Wissensartikel dort mit `freigegeben` = true freischalten.

**Optional:**
- **Push aufs Handy:** Im Node *Push an Techniker (ntfy)* ein eigenes, schwer zu erratendes Thema eintragen, Node aktivieren und das Thema in der ntfy-App abonnieren.
- **E-Mail an Kunden:** Im Node *E-Mail an Kunden* SMTP-Zugangsdaten eintragen und den Node aktivieren.

Beispiel-Tickets zum Ausprobieren: [testdaten/beispiel-tickets.md](testdaten/beispiel-tickets.md)

## Tests

Die Logik der Code-Nodes ist mit 29 Tests abgesichert (Schwärzen, KI-Prüfung, Freigabe, Wissensartikel):

```
npm test
```

Mit echtem Gemini lokal getestet. Zusätzlich lief ein automatischer Durchlauf in einer n8n-Instanz (Version 2.50; Modell gemini-3.6-flash, änderbar über GEMINI_MODELL beim Build) mit einer Test-KI: Einrichtung, Ticket per Formular, kaputte KI-Antwort, KI-Ausfall mit falschem Schlüssel, Freigabe, doppelte Freigabe, Wissensartikel, zweiter Lauf ohne Duplikate. `test/testvarianten.js` erzeugt dafür Varianten der Workflows ohne echten KI-Zugang.

## Aufbau des Projekts

```
workflows/   fertige n8n-Workflows zum Import
src/code/    Code der Code-Nodes (lesbar, testbar)
src/build.js baut aus src/ die Workflow-Dateien (npm run build)
test/        Tests
```

Änderungen am Code in `src/code/` machen, dann `npm run build`.

## Grenzen (ehrlich)

- Die Wissenssuche schickt alle freigegebenen Artikel mit an die KI. Das reicht für einige Dutzend Artikel, bei Hunderten bräuchte es eine Vektor-Suche.
- Tickets kommen nur über das Formular, nicht per E-Mail.
- Das Schwärzen arbeitet mit festen Mustern und findet nicht jedes Passwort, z. B. eines ohne „Passwort:“ davor.
- Die 8 Start-Artikel sind Beispieldaten und vor echtem Einsatz fachlich zu prüfen.

Entstanden mit KI-Unterstützung (Claude).
