import { spawn } from 'node:child_process';

/*
 * Windows blocks incoming connections without a word. On start the server looks
 * (without admin rights) whether its port is already open. Only if not, a small
 * elevated PowerShell adds one rule, which then stays, so the question comes once.
 * The rule only lets the own subnet reach this program on this port. The server
 * never changes or takes away rules that exist.
 */

const quote = (value: string): string => `'${value.replace(/'/g, "''")}'`;

export const ruleName = (port: number): string => `Cubicle Chaos (Port ${port})`;

/**
 * Prints the name of a rule that already lets others reach `program` on `port`
 * in every currently active network profile, or nothing. Hand-made rules count too.
 */
export function checkScript(port: number, program: string, policy = 'New-Object -ComObject HNetCfg.FwPolicy2'): string {
  const ours = `($_.ApplicationName -and [Environment]::ExpandEnvironmentVariables($_.ApplicationName) -eq ${quote(program)})`;
  const conditions = [
    // Inbound, allowing, for TCP (6) or every protocol (256), not tied to a Windows service.
    '$_.Enabled -and $_.Direction -eq 1 -and $_.Action -eq 1 -and ($_.Protocol -eq 6 -or $_.Protocol -eq 256) -and -not $_.ServiceName',
    '($_.Profiles -band $now) -eq $now',
    "$_.RemoteAddresses -eq '*' -or $_.RemoteAddresses -eq 'LocalSubnet'",
    // Either this port (for any program or ours), or every port of exactly our program.
    `((($_.LocalPorts -split ',') -contains '${port}') -and (-not $_.ApplicationName -or ${ours})) -or ((-not $_.LocalPorts -or $_.LocalPorts -eq '*') -and ${ours})`,
  ];
  return [
    `$fw = ${policy}`,
    '$now = $fw.CurrentProfileTypes',
    `$rule = $fw.Rules | Where-Object { ${conditions.map((c) => `(${c})`).join(' -and ')} } | Select-Object -First 1`,
    'if ($rule) { $rule.Name }',
  ].join('; ');
}

export function createScript(port: number, program: string): string {
  return `New-NetFirewallRule -DisplayName ${quote(ruleName(port))} -Direction Inbound -Action Allow -Protocol TCP -LocalPort ${port} -RemoteAddress LocalSubnet -Profile Any -Program ${quote(program)} | Out-Null`;
}

/** Runs a script in its own window and waits for it; `elevate` shows the Windows admin prompt. */
export function launcherScript(script: string, elevate = true): string {
  // Start-Process joins its arguments with spaces, hence the double quotes around the script.
  const verb = elevate ? ' -Verb RunAs' : '';
  return `try { Start-Process powershell.exe${verb} -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-NonInteractive','-Command',${quote(`"${script}"`)} -ErrorAction Stop } catch { exit 1 }`;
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

/** Makes sure others can reach the port, and tells the host what happened. */
export async function openFirewall(port: number, report: (line: string) => void): Promise<void> {
  const covering = async (): Promise<string> => (await powershell(checkScript(port, process.execPath))).out.trim();
  const found = await covering();
  if (found) {
    report(`Firewall: Port ${port} ist schon freigegeben (Regel «${found}»).`);
    return;
  }
  report('Firewall: Port ist noch nicht freigegeben. Windows fragt einmalig nach Adminrechten.');
  const started = await powershell(launcherScript(createScript(port, process.execPath)));
  if (started.code !== 0) {
    report('Firewall: nicht freigegeben (Adminabfrage abgelehnt). Freunde kommen vielleicht nicht drauf.');
    return;
  }
  report(await covering()
    ? `Firewall: Port ${port} ist jetzt für das eigene Netz offen und bleibt es (Regel «${ruleName(port)}»).`
    : 'Firewall: Die Freigabe liess sich nicht bestätigen (eventuell zentral gesperrt).');
}
