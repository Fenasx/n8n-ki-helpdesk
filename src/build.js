// Baut die n8n-Workflows (workflows/*.json) aus den Code-Dateien in src/code.
// Aufruf: node src/build.js
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const KATEGORIEN = [
  'E-Mail/Outlook',
  'Teams',
  'Konto/Passwort/MFA',
  'Drucker',
  'OneDrive/SharePoint',
  'Netzwerk/WLAN',
  'Hardware',
  'Software',
  'Sonstiges',
];
const T_TICKETS = 'helpdesk_tickets';
const T_WISSEN = 'helpdesk_wissen';
const MODELL = process.env.GEMINI_MODELL || 'models/gemini-3.6-flash';
const MODELL_ERSATZ = process.env.GEMINI_MODELL_ERSATZ || 'models/gemini-3.5-flash-lite';

const code = (datei) =>
  fs
    .readFileSync(path.join(__dirname, 'code', datei), 'utf8')
    .replace(/__KATEGORIEN__/g, JSON.stringify(KATEGORIEN));

const uid = (s) => {
  const h = crypto.createHash('md5').update(s).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
};

// ---------- Bausteine ----------
const tabelle = (name) => ({ __rl: true, mode: 'name', value: name });
const autoMap = { mappingMode: 'autoMapInputData', value: {}, matchingColumns: [], schema: [], attemptToConvertTypes: false, convertFieldsToString: false };

function node(wf, name, type, typeVersion, parameters, extra = {}) {
  const n = { parameters, id: uid(`${wf.name}/${name}`), name, type, typeVersion, position: extra.position || [0, 0], ...extra };
  delete n.position_;
  wf.nodes.push(n);
  return n;
}
function verbinde(wf, von, nach, { ausgang = 0, art = 'main', zielIndex = 0 } = {}) {
  wf.connections[von] ??= {};
  wf.connections[von][art] ??= [];
  while (wf.connections[von][art].length <= ausgang) wf.connections[von][art].push([]);
  wf.connections[von][art][ausgang].push({ node: nach, type: art, index: zielIndex });
}
function notiz(wf, name, text, position, width = 420, height = 300, color = 7) {
  node(wf, name, 'n8n-nodes-base.stickyNote', 1, { content: text, width, height, color }, { position });
}
function codeNode(wf, name, datei, position, extra = {}) {
  return node(wf, name, 'n8n-nodes-base.code', 2, { jsCode: code(datei), ...(extra.params || {}) }, { position, ...(extra.node || {}) });
}
function wenn(wf, name, leftValue, operator, position, rightValue = '') {
  return node(
    wf,
    name,
    'n8n-nodes-base.if',
    2.2,
    {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
        conditions: [{ id: uid(name + leftValue), leftValue, rightValue, operator }],
        combinator: 'and',
      },
      options: {},
    },
    { position },
  );
}
function ki(wf, name, modellName, position) {
  node(
    wf,
    name,
    '@n8n/n8n-nodes-langchain.chainLlm',
    1.9,
    { promptType: 'define', text: '={{ $json.prompt }}', needsFallback: true, batching: {} },
    { position, retryOnFail: true, maxTries: 3, waitBetweenTries: 5000, onError: 'continueRegularOutput' },
  );
  node(
    wf,
    modellName,
    '@n8n/n8n-nodes-langchain.lmChatGoogleGemini',
    1.2,
    { modelName: MODELL, options: { temperature: 0.2, maxOutputTokens: 8192 } },
    { position: [position[0], position[1] + 220] },
  );
  verbinde(wf, modellName, name, { art: 'ai_languageModel' });
  // Ersatzmodell, falls das Hauptmodell überlastet ist (z. B. 503 „high demand“)
  const ersatz = `${modellName} (Ersatz)`;
  node(
    wf,
    ersatz,
    '@n8n/n8n-nodes-langchain.lmChatGoogleGemini',
    1.2,
    { modelName: MODELL_ERSATZ, options: { temperature: 0.2, maxOutputTokens: 8192 } },
    { position: [position[0] + 160, position[1] + 220] },
  );
  verbinde(wf, ersatz, name, { art: 'ai_languageModel', zielIndex: 1 });
}
const neuerWorkflow = (name) => ({ name, nodes: [], connections: {}, settings: { executionOrder: 'v1' }, pinData: {}, active: false, tags: [] });
const option = (o) => ({ option: o });
const schreiben = (datei, wf) => {
  fs.mkdirSync(path.join(ROOT, 'workflows'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'workflows', datei), JSON.stringify(wf, null, 2) + '\n');
  console.log('geschrieben:', datei, `(${wf.nodes.length} Nodes)`);
};

// ---------- 0: Einrichtung ----------
{
  const wf = neuerWorkflow('Helpdesk 0 – Einrichtung (einmal ausführen)');
  notiz(
    wf,
    'Info',
    '## Einrichtung\nEinmal auf **Execute workflow** klicken.\n\nLegt die Tabellen **helpdesk_tickets** und **helpdesk_wissen** an (Menü links: *Data tables*) und füllt die Wissensdatenbank mit 8 Beispiel-Artikeln.\n\nMehrfach ausführen ist ungefährlich: vorhandene Tabellen bleiben, Artikel werden nur aktualisiert.',
    [-60, -320],
    460,
    240,
  );
  node(wf, 'Start', 'n8n-nodes-base.manualTrigger', 1, {}, { position: [0, 0] });
  const spalten = (liste) => ({ column: liste.map(([name, type]) => ({ name, type })) });
  node(
    wf,
    'Tabelle Tickets anlegen',
    'n8n-nodes-base.dataTable',
    1.1,
    {
      resource: 'table',
      operation: 'create',
      tableName: T_TICKETS,
      columns: spalten([
        ['ticket_nr', 'string'], ['eingang', 'string'], ['name', 'string'], ['email', 'string'], ['firma', 'string'],
        ['betreff', 'string'], ['beschreibung', 'string'], ['betroffen', 'string'], ['arbeitsfaehig', 'string'],
        ['kategorie', 'string'], ['prioritaet', 'string'], ['ki_zusammenfassung', 'string'], ['ki_entwurf', 'string'],
        ['ki_artikel', 'string'], ['ki_sicherheit', 'string'], ['ki_pruefung', 'string'], ['status', 'string'],
        ['finale_antwort', 'string'], ['loesung_notiz', 'string'], ['ki_bewertung', 'string'], ['kb_erstellt', 'boolean'],
      ]),
      options: { createIfNotExists: true },
    },
    { position: [220, 0] },
  );
  node(
    wf,
    'Tabelle Wissen anlegen',
    'n8n-nodes-base.dataTable',
    1.1,
    {
      resource: 'table',
      operation: 'create',
      tableName: T_WISSEN,
      columns: spalten([
        ['artikel_id', 'string'], ['titel', 'string'], ['kategorie', 'string'], ['symptome', 'string'],
        ['loesung', 'string'], ['quelle', 'string'], ['freigegeben', 'boolean'],
      ]),
      options: { createIfNotExists: true },
    },
    { position: [440, 0] },
  );
  const startwissen = require('./startwissen');
  node(
    wf,
    'Startwissen',
    'n8n-nodes-base.code',
    2,
    { jsCode: `// Beispiel-Artikel (Testdaten). Vor echtem Einsatz fachlich prüfen.\nconst artikel = ${JSON.stringify(startwissen, null, 2)};\nreturn artikel.map((json) => ({ json }));\n` },
    { position: [660, 0] },
  );
  node(
    wf,
    'Artikel speichern',
    'n8n-nodes-base.dataTable',
    1.1,
    {
      resource: 'row',
      operation: 'upsert',
      dataTableId: tabelle(T_WISSEN),
      matchType: 'allConditions',
      filters: { conditions: [{ keyName: 'artikel_id', condition: 'eq', keyValue: '={{ $json.artikel_id }}' }] },
      columns: autoMap,
      options: {},
    },
    { position: [880, 0] },
  );
  verbinde(wf, 'Start', 'Tabelle Tickets anlegen');
  verbinde(wf, 'Tabelle Tickets anlegen', 'Tabelle Wissen anlegen');
  verbinde(wf, 'Tabelle Wissen anlegen', 'Startwissen');
  verbinde(wf, 'Startwissen', 'Artikel speichern');
  schreiben('00-einrichtung.json', wf);
}

// ---------- 1: Ticket-Eingang ----------
{
  const wf = neuerWorkflow('Helpdesk 1 – Ticket-Eingang mit KI');
  notiz(
    wf,
    'Info',
    '## Ticket-Eingang\n1. Kunde füllt das Formular aus\n2. **Datenschutz:** Passwörter, IBANs, Kartennummern und E-Mail-Adressen werden geschwärzt, Name/Firma gehen gar nicht an die KI\n3. KI ordnet ein und schreibt einen Entwurf – **nur** mit freigegebenen Wissensartikeln\n4. **KI-Prüfung im Code:** gültiges JSON? erlaubte Kategorie? Artikel existiert wirklich? Priorität nicht unter der festen Regel? fragt der Entwurf nach Passwörtern?\n5. Ticket wird gespeichert, nichts geht ohne Freigabe an den Kunden\n\nFällt die KI aus, landet das Ticket trotzdem in der Tabelle (Status *manuell*).',
    [-60, -420],
    620,
    340,
  );
  node(
    wf,
    'Support-Formular',
    'n8n-nodes-base.formTrigger',
    2.8,
    {
      formTitle: 'IT-Support-Anfrage',
      formDescription: 'Beschreiben Sie Ihr Problem. Bitte senden Sie niemals Passwörter.',
      formFields: {
        values: [
          { fieldLabel: 'Ihr Name', fieldName: 'name', requiredField: true },
          { fieldLabel: 'E-Mail', fieldName: 'email', fieldType: 'email', requiredField: true },
          { fieldLabel: 'Firma', fieldName: 'firma', requiredField: true },
          { fieldLabel: 'Betreff', fieldName: 'betreff', placeholder: 'z. B. Outlook zeigt keine neuen Mails', requiredField: true },
          { fieldLabel: 'Was ist passiert?', fieldName: 'beschreibung', fieldType: 'textarea', placeholder: 'Was haben Sie gemacht, was passiert, welche Fehlermeldung sehen Sie?', requiredField: true },
          { fieldLabel: 'Wer ist betroffen?', fieldName: 'betroffen', fieldType: 'dropdown', requiredField: true, fieldOptions: { values: ['Nur ich', 'Mehrere Kollegen', 'Alle im Unternehmen'].map(option) } },
          { fieldLabel: 'Können Sie weiterarbeiten?', fieldName: 'arbeitsfaehig', fieldType: 'dropdown', requiredField: true, fieldOptions: { values: ['Ja', 'Eingeschränkt', 'Nein, gar nicht'].map(option) } },
        ],
      },
      options: { appendAttribution: false, buttonLabel: 'Anfrage senden', path: 'support' },
    },
    { position: [0, 0], webhookId: uid('webhook-support') },
  );
  codeNode(wf, 'Ticket vorbereiten', '01_ticket_vorbereiten.js', [220, 0]);
  node(
    wf,
    'Wissen laden',
    'n8n-nodes-base.dataTable',
    1.1,
    { resource: 'row', operation: 'get', dataTableId: tabelle(T_WISSEN), returnAll: true },
    { position: [440, 0], alwaysOutputData: true },
  );
  codeNode(wf, 'KI-Kontext bauen', '02_ki_kontext.js', [660, 0]);
  ki(wf, 'KI: Ticket einordnen', 'Gemini', [880, 0]);
  codeNode(wf, 'KI-Antwort prüfen', '03_ki_pruefen.js', [1180, 0]);
  node(
    wf,
    'Ticket speichern',
    'n8n-nodes-base.dataTable',
    1.1,
    { resource: 'row', operation: 'insert', dataTableId: tabelle(T_TICKETS), columns: autoMap, options: {} },
    { position: [1400, 0] },
  );
  node(
    wf,
    'Push an Techniker (ntfy)',
    'n8n-nodes-base.httpRequest',
    4.2,
    {
      method: 'POST',
      url: 'https://ntfy.sh/DEIN-GEHEIMES-THEMA',
      sendHeaders: true,
      headerParameters: {
        parameters: [
          { name: 'Title', value: "={{ 'Neues Ticket ' + $json.ticket_nr }}" },
          { name: 'Priority', value: "={{ { hoch: 'high', mittel: 'default', niedrig: 'low' }[$json.prioritaet] || 'default' }}" },
          { name: 'Tags', value: 'computer' },
        ],
      },
      sendBody: true,
      contentType: 'raw',
      rawContentType: 'text/plain; charset=utf-8',
      body: '={{ $json.kategorie }} · Priorität {{ $json.prioritaet }} · KI-Sicherheit {{ $json.ki_sicherheit }}',
      options: {},
    },
    { position: [1620, 0], disabled: true, onError: 'continueRegularOutput', notesInFlow: true, notes: 'Aus: eigenes ntfy-Thema eintragen, dann aktivieren. Sendet keine Kundendaten.' },
  );
  node(
    wf,
    'Bestätigung',
    'n8n-nodes-base.form',
    2.6,
    {
      operation: 'completion',
      respondWith: 'text',
      completionTitle: 'Danke, Ihre Anfrage ist eingegangen',
      completionMessage:
        "=Ihre Ticketnummer: {{ $('KI-Antwort prüfen').first().json.ticket_nr }}\n\nWir melden uns so schnell wie möglich.{{ $('Ticket vorbereiten').first().json.geschwaerzt.length ? '\\n\\nHinweis: Wir haben sensible Daten (z. B. ein Passwort) aus Ihrer Nachricht entfernt. Bitte senden Sie solche Daten nie per Formular oder E-Mail.' : '' }}",
      options: { appendAttribution: false },
    },
    { position: [1840, 0] },
  );
  verbinde(wf, 'Support-Formular', 'Ticket vorbereiten');
  verbinde(wf, 'Ticket vorbereiten', 'Wissen laden');
  verbinde(wf, 'Wissen laden', 'KI-Kontext bauen');
  verbinde(wf, 'KI-Kontext bauen', 'KI: Ticket einordnen');
  verbinde(wf, 'KI: Ticket einordnen', 'KI-Antwort prüfen');
  verbinde(wf, 'KI-Antwort prüfen', 'Ticket speichern');
  verbinde(wf, 'Ticket speichern', 'Push an Techniker (ntfy)');
  verbinde(wf, 'Push an Techniker (ntfy)', 'Bestätigung');
  schreiben('01-ticket-eingang.json', wf);
}

// ---------- 2: Freigabe ----------
{
  const wf = neuerWorkflow('Helpdesk 2 – Freigabe durch Techniker');
  notiz(
    wf,
    'Info',
    '## Freigabe (Mensch entscheidet)\nNur für angemeldete n8n-Nutzer.\n\n1. Ticketnummer eingeben\n2. Ticket, KI-Einordnung und Prüf-Hinweise ansehen\n3. Entwurf freigeben, korrigieren oder verwerfen\n4. Gespeichert wird auch, **ob die KI gut war** (unverändert / korrigiert / verworfen) – so lässt sich die KI-Qualität messen\n\nDie E-Mail an den Kunden ist ausgeschaltet, bis ein SMTP-Zugang eingetragen ist.',
    [-60, -400],
    520,
    320,
  );
  node(
    wf,
    'Ticket öffnen',
    'n8n-nodes-base.formTrigger',
    2.8,
    {
      authentication: 'n8nUserAuth',
      formTitle: 'Ticket freigeben',
      formDescription: 'Ticketnummer eingeben, z. B. T-261221-1430-K7Q',
      formFields: { values: [{ fieldLabel: 'Ticketnummer', fieldName: 'ticket_nr', requiredField: true }] },
      options: { appendAttribution: false, buttonLabel: 'Öffnen', path: 'freigabe' },
    },
    { position: [0, 0], webhookId: uid('webhook-freigabe') },
  );
  node(
    wf,
    'Ticket laden',
    'n8n-nodes-base.dataTable',
    1.1,
    {
      resource: 'row',
      operation: 'get',
      dataTableId: tabelle(T_TICKETS),
      matchType: 'allConditions',
      filters: { conditions: [{ keyName: 'ticket_nr', condition: 'eq', keyValue: '={{ String($json.ticket_nr).trim().toUpperCase() }}' }] },
      returnAll: true,
    },
    { position: [220, 0], alwaysOutputData: true },
  );
  codeNode(wf, 'Anzeige vorbereiten', '04_anzeige.js', [440, 0]);
  wenn(wf, 'Ticket offen?', '={{ $json.weiter }}', { type: 'boolean', operation: 'true', singleValue: true }, [660, 0]);
  node(
    wf,
    'Freigabe-Seite',
    'n8n-nodes-base.form',
    2.6,
    {
      operation: 'page',
      defineForm: 'json',
      jsonOutput: '={{ JSON.stringify($json.formular) }}',
      options: { formTitle: '={{ $json.row.ticket_nr }}', buttonLabel: 'Speichern', customCss: ':root {\n\t--container-width: 680px;\n}' },
    },
    { position: [880, -100], webhookId: uid('webhook-freigabe-seite') },
  );
  codeNode(wf, 'Entscheidung auswerten', '05_entscheidung.js', [1100, -100]);
  wenn(wf, 'Eingaben ok?', '={{ $json.ok }}', { type: 'boolean', operation: 'true', singleValue: true }, [1320, -100]);
  node(wf, 'Nur Ticketfelder', 'n8n-nodes-base.code', 2, { jsCode: 'return [{ json: $input.first().json.update }];' }, { position: [1540, -200] });
  node(
    wf,
    'Ticket aktualisieren',
    'n8n-nodes-base.dataTable',
    1.1,
    {
      resource: 'row',
      operation: 'update',
      dataTableId: tabelle(T_TICKETS),
      matchType: 'allConditions',
      filters: { conditions: [{ keyName: 'ticket_nr', condition: 'eq', keyValue: '={{ $json.ticket_nr }}' }] },
      columns: autoMap,
      options: {},
    },
    { position: [1760, -200] },
  );
  wenn(wf, 'Antwort senden?', "={{ $('Entscheidung auswerten').first().json.an }}", { type: 'string', operation: 'notEmpty', singleValue: true }, [1980, -200]);
  node(
    wf,
    'E-Mail an Kunden',
    'n8n-nodes-base.emailSend',
    2.1,
    {
      fromEmail: 'support@deine-firma.de',
      toEmail: "={{ $('Entscheidung auswerten').first().json.an }}",
      subject: "={{ $('Entscheidung auswerten').first().json.betreff_mail }}",
      emailFormat: 'text',
      text: "={{ $('Entscheidung auswerten').first().json.nachricht }}",
      options: { appendAttribution: false },
    },
    { position: [2200, -300], disabled: true, webhookId: uid('webhook-mail'), notesInFlow: true, notes: 'Aus: SMTP-Zugang eintragen, dann aktivieren.' },
  );
  node(
    wf,
    'Gespeichert',
    'n8n-nodes-base.form',
    2.6,
    {
      operation: 'completion',
      respondWith: 'text',
      completionTitle: 'Gespeichert',
      completionMessage: "={{ $('Entscheidung auswerten').first().json.meldung }}{{ $('Entscheidung auswerten').first().json.nachricht ? '\\n\\nAntwort an den Kunden:\\n\\n' + $('Entscheidung auswerten').first().json.nachricht : '' }}",
      options: { appendAttribution: false },
    },
    { position: [2420, -200] },
  );
  node(
    wf,
    'Nicht möglich',
    'n8n-nodes-base.form',
    2.6,
    { operation: 'completion', respondWith: 'text', completionTitle: 'Nicht möglich', completionMessage: '={{ $json.meldung }}', options: { appendAttribution: false } },
    { position: [1540, 200] },
  );
  verbinde(wf, 'Ticket öffnen', 'Ticket laden');
  verbinde(wf, 'Ticket laden', 'Anzeige vorbereiten');
  verbinde(wf, 'Anzeige vorbereiten', 'Ticket offen?');
  verbinde(wf, 'Ticket offen?', 'Freigabe-Seite', { ausgang: 0 });
  verbinde(wf, 'Ticket offen?', 'Nicht möglich', { ausgang: 1 });
  verbinde(wf, 'Freigabe-Seite', 'Entscheidung auswerten');
  verbinde(wf, 'Entscheidung auswerten', 'Eingaben ok?');
  verbinde(wf, 'Eingaben ok?', 'Nur Ticketfelder', { ausgang: 0 });
  verbinde(wf, 'Eingaben ok?', 'Nicht möglich', { ausgang: 1 });
  verbinde(wf, 'Nur Ticketfelder', 'Ticket aktualisieren');
  verbinde(wf, 'Ticket aktualisieren', 'Antwort senden?');
  verbinde(wf, 'Antwort senden?', 'E-Mail an Kunden', { ausgang: 0 });
  verbinde(wf, 'Antwort senden?', 'Gespeichert', { ausgang: 1 });
  verbinde(wf, 'E-Mail an Kunden', 'Gespeichert');
  schreiben('02-freigabe.json', wf);
}

// ---------- 3: Wissensartikel ----------
{
  const wf = neuerWorkflow('Helpdesk 3 – Wissensartikel aus gelösten Tickets');
  notiz(
    wf,
    'Info',
    '## Wissen aufbauen\nLäuft täglich um 18 Uhr (oder per Klick).\n\n1. Holt gelöste Tickets ohne Artikel\n2. KI schreibt daraus einen Artikel – Grundlage ist die **vom Techniker bestätigte Lösung**\n3. Code prüft: gültiges JSON, Titel und Schritte vorhanden, keine E-Mail-Adressen, Duplikat?\n4. Neue Artikel starten mit **freigegeben = false**. Erst wenn ein Mensch sie in der Tabelle freigibt, nutzt die KI sie für neue Tickets.',
    [-60, -420],
    560,
    320,
  );
  node(wf, 'Täglich 18 Uhr', 'n8n-nodes-base.scheduleTrigger', 1.2, { rule: { interval: [{ field: 'days', triggerAtHour: 18 }] } }, { position: [0, -80] });
  node(wf, 'Jetzt ausführen', 'n8n-nodes-base.manualTrigger', 1, {}, { position: [0, 100] });
  node(
    wf,
    'Wissen laden',
    'n8n-nodes-base.dataTable',
    1.1,
    { resource: 'row', operation: 'get', dataTableId: tabelle(T_WISSEN), returnAll: true },
    { position: [220, 0], alwaysOutputData: true },
  );
  node(
    wf,
    'Gelöste Tickets ohne Artikel',
    'n8n-nodes-base.dataTable',
    1.1,
    {
      resource: 'row',
      operation: 'get',
      dataTableId: tabelle(T_TICKETS),
      matchType: 'allConditions',
      filters: {
        conditions: [
          { keyName: 'status', condition: 'eq', keyValue: 'geloest' },
          { keyName: 'kb_erstellt', condition: 'isFalse' },
        ],
      },
      returnAll: true,
    },
    { position: [440, 0], executeOnce: true },
  );
  codeNode(wf, 'Artikel-Prompts bauen', '06_artikel_prompts.js', [660, 0]);
  ki(wf, 'KI: Artikel schreiben', 'Gemini', [880, 0]);
  codeNode(wf, 'Artikel prüfen', '07_artikel_pruefen.js', [1180, 0]);
  wenn(wf, 'Neuer Artikel?', '={{ $json.art }}', { type: 'string', operation: 'equals' }, [1400, 0], 'neu');
  node(wf, 'Nur Artikelfelder', 'n8n-nodes-base.code', 2, { jsCode: 'return $input.all().map((i) => ({ json: i.json.artikel }));' }, { position: [1620, -100] });
  node(
    wf,
    'Artikel speichern',
    'n8n-nodes-base.dataTable',
    1.1,
    { resource: 'row', operation: 'insert', dataTableId: tabelle(T_WISSEN), columns: autoMap, options: {} },
    { position: [1840, -100] },
  );
  node(
    wf,
    'Ticket markieren',
    'n8n-nodes-base.code',
    2,
    { jsCode: '// gespeicherter Artikel → quelle = Ticketnummer; Duplikat → ticket_nr\nreturn $input.all().map((i) => ({ json: { ticket_nr: i.json.ticket_nr ?? i.json.quelle, kb_erstellt: true } }));' },
    { position: [2060, 60] },
  );
  node(
    wf,
    'Ticket aktualisieren',
    'n8n-nodes-base.dataTable',
    1.1,
    {
      resource: 'row',
      operation: 'update',
      dataTableId: tabelle(T_TICKETS),
      matchType: 'allConditions',
      filters: { conditions: [{ keyName: 'ticket_nr', condition: 'eq', keyValue: '={{ $json.ticket_nr }}' }] },
      columns: autoMap,
      options: {},
    },
    { position: [2280, 60] },
  );
  verbinde(wf, 'Täglich 18 Uhr', 'Wissen laden');
  verbinde(wf, 'Jetzt ausführen', 'Wissen laden');
  verbinde(wf, 'Wissen laden', 'Gelöste Tickets ohne Artikel');
  verbinde(wf, 'Gelöste Tickets ohne Artikel', 'Artikel-Prompts bauen');
  verbinde(wf, 'Artikel-Prompts bauen', 'KI: Artikel schreiben');
  verbinde(wf, 'KI: Artikel schreiben', 'Artikel prüfen');
  verbinde(wf, 'Artikel prüfen', 'Neuer Artikel?');
  verbinde(wf, 'Neuer Artikel?', 'Nur Artikelfelder', { ausgang: 0 });
  verbinde(wf, 'Neuer Artikel?', 'Ticket markieren', { ausgang: 1 });
  verbinde(wf, 'Nur Artikelfelder', 'Artikel speichern');
  verbinde(wf, 'Artikel speichern', 'Ticket markieren');
  verbinde(wf, 'Ticket markieren', 'Ticket aktualisieren');
  schreiben('03-wissensartikel.json', wf);
}
