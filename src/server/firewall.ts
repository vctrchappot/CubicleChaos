import { spawn } from 'node:child_process';

/*
 * Windows blocks incoming connections without a word. While the server runs, a
 * small elevated PowerShell keeps one firewall rule open and removes it as soon
 * as the server process is gone, however it ended (Ctrl+C, closed window, crash).
 * The rule only lets the own subnet reach this program on this port.
 */

const quote = (value: string): string => `'${value.replace(/'/g, "''")}'`;

export const ruleName = (port: number): string => `Cubicle Chaos (Port ${port})`;

/** Opens the port, waits for the server to end, closes the port again. */
export function watchdogScript(port: number, pid: number, program: string): string {
  const name = quote(ruleName(port));
  // Also clears a leftover from a machine that was switched off mid-game.
  const remove = `Get-NetFirewallRule -DisplayName ${name} -ErrorAction SilentlyContinue | Remove-NetFirewallRule`;
  return [
    remove,
    `New-NetFirewallRule -DisplayName ${name} -Direction Inbound -Action Allow -Protocol TCP -LocalPort ${port} -RemoteAddress LocalSubnet -Profile Any -Program ${quote(program)} | Out-Null`,
    `Wait-Process -Id ${pid} -ErrorAction SilentlyContinue`,
    remove,
  ].join('; ');
}

/** Starts the watchdog in its own window; `elevate` shows the Windows admin prompt. */
export function launcherScript(watchdog: string, elevate = true): string {
  // Start-Process joins its arguments with spaces, hence the double quotes around the script.
  const verb = elevate ? ' -Verb RunAs' : '';
  return `try { Start-Process powershell.exe${verb} -WindowStyle Hidden -ArgumentList '-NoProfile','-NonInteractive','-Command',${quote(`"${watchdog}"`)} -ErrorAction Stop } catch { exit 1 }`;
}

/** Runs a PowerShell command and returns its exit code and output. */
export function powershell(script: string): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true,
    });
    let out = '';
    child.stdout.on('data', (data) => (out += data));
    child.on('error', () => resolve({ code: 1, out }));
    child.on('close', (code) => resolve({ code: code ?? 1, out }));
  });
}

const exists = async (name: string): Promise<boolean> =>
  (await powershell(`if (Get-NetFirewallRule -DisplayName ${quote(name)} -ErrorAction SilentlyContinue) { 'yes' }`)).out.includes('yes');

/** Opens the port for as long as this process lives. Returns what to tell the host. */
export async function openFirewall(port: number): Promise<string[]> {
  const started = await powershell(launcherScript(watchdogScript(port, process.pid, process.execPath)));
  if (started.code !== 0) {
    return ['Firewall: nicht freigegeben (Adminabfrage abgelehnt). Freunde kommen vielleicht nicht drauf.'];
  }
  const lines: string[] = [];
  let open = false;
  for (let attempt = 0; attempt < 5 && !open; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    open = await exists(ruleName(port));
  }
  lines.push(open
    ? `Firewall: Port ${port} ist für das eigene Netz offen und wird beim Beenden wieder geschlossen.`
    : 'Firewall: Die Freigabe liess sich nicht bestätigen (eventuell zentral gesperrt).');
  // The rule from the README stays open for good and is not ours to delete.
  if (await exists('Cubicle Chaos')) {
    lines.push('Hinweis: Deine alte Dauerfreigabe «Cubicle Chaos» besteht noch. Entfernen (als Admin):');
    lines.push('Remove-NetFirewallRule -DisplayName "Cubicle Chaos"');
  }
  return lines;
}
