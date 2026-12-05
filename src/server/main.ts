import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_BALANCE, mergeBalance } from '../shared/balance.ts';
import type { Balance } from '../shared/balance.ts';
import { openFirewall } from './firewall.ts';
import { consoleLog } from './log.ts';
import { startServer } from './server.ts';

const here = dirname(fileURLToPath(import.meta.url));

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

/** config/balance.json can be edited without rebuilding; restart to apply. */
function loadBalance(): Balance {
  const candidates = [argument('--balance'), join(here, '..', 'config', 'balance.json'), join(here, 'balance.json')];
  for (const candidate of candidates) {
    if (!candidate || !existsSync(candidate)) continue;
    try {
      const warnings: string[] = [];
      const balance = mergeBalance(JSON.parse(readFileSync(candidate, 'utf8')), warnings);
      for (const warning of warnings) console.warn(`Balance-Konfiguration: ${warning}`);
      return balance;
    } catch (error) {
      console.warn(`Balance-Datei ${candidate} ist ungültig, Standardwerte werden benutzt:`, (error as Error).message);
    }
  }
  return DEFAULT_BALANCE;
}

function openBrowser(url: string): void {
  const [command, args] = process.platform === 'win32'
    ? ['cmd', ['/c', 'start', '', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try {
    const child = spawn(command as string, args as string[], { stdio: 'ignore', detached: true });
    child.on('error', () => {});
    child.unref();
  } catch {
    // Opening the browser is a convenience only.
  }
}

const requested = Number(argument('--port') ?? process.env.PORT ?? 3000);
const clientDir = resolve(here, 'client');
if (!existsSync(join(clientDir, 'index.html'))) {
  console.error('Client wurde noch nicht gebaut. Bitte zuerst "npm run build" ausführen.');
  process.exit(1);
}

const server = await startServer({
  port: Number.isInteger(requested) && requested >= 0 && requested < 65536 ? requested : 3000,
  clientDir,
  balance: loadBalance(),
  // For trying things out alone with several windows.
  allowDuplicates: process.argv.includes('--allow-duplicates'),
  log: consoleLog,
});

// Twelve people in the middle of a match matter more than a clean exit: report it and carry on.
// Only from here on, so that a failed start still ends the program.
process.on('uncaughtException', (error) => console.error('Unerwarteter Fehler, der Server läuft weiter:', error));

const local = `http://localhost:${server.port}`;
const lines = [
  '',
  '  CUBICLE CHAOS läuft.',
  '',
  `  Du (Host):   ${local}`,
  ...(server.urls.length
    ? server.urls.map((url, i) => `  ${i === 0 ? 'Freunde:    ' : '  oder:     '} ${url}`)
    : ['  Keine Netzwerkadresse gefunden: Bist du mit einem LAN/WLAN verbunden?']),
  '',
  '  Kommen die anderen nicht drauf? Siehe «Wenn die anderen nicht draufkommen» im README.',
  '  Beenden mit Ctrl+C.',
  '',
  '  Wer kommt und geht, steht ab hier im Protokoll:',
  '',
];
console.log(lines.join('\n'));
// Only for a person at a terminal: scripts and tests must not trigger admin prompts.
if (process.platform === 'win32' && process.stdout.isTTY && !process.argv.includes('--no-firewall')) {
  void openFirewall(server.port, (line) => console.log(`  ${line}`));
}
if (!process.argv.includes('--no-open')) openBrowser(local);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void server.close().then(() => process.exit(0));
    setTimeout(() => process.exit(0), 800).unref();
  });
}
