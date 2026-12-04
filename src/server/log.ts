/*
 * What the server tells its terminal about who comes and goes. Everything a client
 * sends along (browser string, address bar) is reduced to harmless words first, so
 * nobody can write control characters or fake lines into the log.
 */

export type Log = (line: string) => void;

export const consoleLog: Log = (line) => console.log(`  ${new Date().toLocaleTimeString('de-CH')}  ${line}`);

/** One line with the subject in a column of its own. */
export const entry = (mark: '+' | '-' | '!' | ' ', who: string, what: string): string => `${mark} ${who.padEnd(18)} ${what}`;

/** "Edge 142 auf Windows", from the browser's user agent. */
export function describeClient(userAgent = ''): string {
  const browsers: [RegExp, string][] = [
    [/Edg(?:e|A|iOS)?\/(\d+)/, 'Edge'], [/OPR\/(\d+)/, 'Opera'], [/(?:Firefox|FxiOS)\/(\d+)/, 'Firefox'],
    [/(?:Chrome|CriOS)\/(\d+)/, 'Chrome'], [/Version\/(\d+)[^)]*Safari/, 'Safari'],
  ];
  const systems: [RegExp, string][] = [
    [/iPad/, 'iPad'], [/iPhone/, 'iPhone'], [/Android/, 'Android'], [/Windows/, 'Windows'],
    [/CrOS/, 'ChromeOS'], [/Mac OS X/, 'macOS'], [/Linux/, 'Linux'],
  ];
  let browser = 'unbekannter Browser';
  for (const [pattern, name] of browsers) {
    const found = pattern.exec(userAgent);
    if (found) {
      browser = `${name} ${found[1]}`;
      break;
    }
  }
  const system = systems.find(([pattern]) => pattern.test(userAgent))?.[1];
  return system ? `${browser} auf ${system}` : browser;
}

/** The address a visitor typed, without anything that does not belong in one. */
export const cleanHost = (host = ''): string => host.replace(/[^a-z0-9.:[\]-]/gi, '').slice(0, 60);

/** Why a socket closed, in words. */
export function describeClose(code: number, timedOut: boolean): string {
  if (timedOut) return 'keine Antwort mehr (Netz weg oder Rechner im Ruhezustand?)';
  if (code === 1001) return 'Seite geschlossen oder neu geladen';
  if (code === 1000 || code === 1005) return 'selbst verlassen';
  return `Verbindung abgebrochen (Code ${code})`;
}

export function duration(seconds: number): string {
  return seconds < 90 ? `${Math.round(seconds)} s` : `${Math.round(seconds / 60)} min`;
}
