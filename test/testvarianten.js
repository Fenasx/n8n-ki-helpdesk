// Baut Testvarianten der Workflows für den End-to-End-Test ohne echten KI-Zugang:
// - KI-Nodes werden durch eine feste Test-Antwort ersetzt (Mock)
// - manuelle Trigger werden zu Webhooks, damit der Test sie aufrufen kann
// - Freigabe-Formular ohne Login (nur im Test!)
// Aufruf: node test/testvarianten.js <zielordner>
const fs = require('fs');
const path = require('path');
const ziel = process.argv[2];
fs.mkdirSync(ziel, { recursive: true });

const MOCK_TICKET = `
const p = $input.first().json.prompt;
if (p.includes('KAPUTT')) return [{ json: { text: 'Entschuldigung, das kann ich nicht.' } }];
const antwort = {
  kategorie: 'E-Mail/Outlook', prioritaet: 'niedrig', zusammenfassung: 'Outlook empfängt keine neuen E-Mails.',
  artikel: ['KB-001', 'KB-999'], sicherheit: 'hoch',
  antwort: '1. Prüfen Sie in Outlook im Web, ob die E-Mails ankommen.\\n2. Schalten Sie unter „Senden/Empfangen“ den Offline-Modus aus.'
};
return [{ json: { text: '\`\`\`json\\n' + JSON.stringify(antwort) + '\\n\`\`\`' } }];`;

const MOCK_ARTIKEL = `
return $input.all().map((i) => ({ json: { text: JSON.stringify({
  titel: 'Outlook arbeitet offline – keine neuen E-Mails', kategorie: 'E-Mail/Outlook',
  symptome: 'Outlook zeigt keine neuen E-Mails, Statusleiste „Offline“.',
  schritte: ['Senden/Empfangen öffnen', 'Offline arbeiten ausschalten', 'Outlook neu starten'], duplikat_von: '' }) } }));`;

for (const datei of fs.readdirSync(path.join(__dirname, '..', 'workflows'))) {
  const wf = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'workflows', datei), 'utf8'));
  wf.name = 'TEST ' + wf.name;
  const geloescht = new Set();
  for (const n of wf.nodes) {
    if (n.type === '@n8n/n8n-nodes-langchain.lmChatGoogleGemini') geloescht.add(n.name);
    if (n.type === '@n8n/n8n-nodes-langchain.chainLlm') {
      n.type = 'n8n-nodes-base.code';
      n.typeVersion = 2;
      n.parameters = { jsCode: datei.startsWith('01') ? MOCK_TICKET : MOCK_ARTIKEL };
    }
    if (n.type === 'n8n-nodes-base.manualTrigger') {
      n.type = 'n8n-nodes-base.webhook';
      n.typeVersion = 2;
      n.parameters = { path: 'test-' + datei.slice(0, 2), responseMode: 'lastNode', options: {} };
      n.webhookId = 'test-' + datei.slice(0, 2);
    }
    if (n.type === 'n8n-nodes-base.formTrigger') {
      n.parameters.authentication = 'none';
      n.parameters.options.path = 'test-' + n.parameters.options.path;
    }
  }
  wf.nodes = wf.nodes.filter((n) => !geloescht.has(n.name));
  for (const g of geloescht) delete wf.connections[g];
  fs.writeFileSync(path.join(ziel, datei), JSON.stringify(wf, null, 2));
  console.log('Testvariante:', datei);
}
