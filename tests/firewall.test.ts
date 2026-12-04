import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { launcherScript, powershell, watchdogScript } from '../src/server/firewall.ts';

test('the rule is limited to the port, the subnet and the program', () => {
  const script = watchdogScript(3001, 42, "C:\\Program Files\\o'neil\\node.exe");
  assert.match(script, /-LocalPort 3001 -RemoteAddress LocalSubnet/);
  assert.ok(script.includes("-Program 'C:\\Program Files\\o''neil\\node.exe'"));
  assert.match(script, /Wait-Process -Id 42/);
  assert.ok(!script.includes('"'), 'would break the quoting of the launcher');
});

// The real cmdlets are replaced by stand-ins, so nothing touches the firewall.
test('the watchdog opens, waits for the server and closes again', { skip: process.platform !== 'win32' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cubicle-fw-'));
  const log = join(dir, 'log.txt');
  const read = (): string => {
    for (let attempt = 0; ; attempt++) {
      try {
        return existsSync(log) ? readFileSync(log, 'utf8') : '';
      } catch (error) {
        // PowerShell holds the file for a moment while it appends.
        if (attempt >= 100) throw error;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
      }
    }
  };
  const until = async (done: () => boolean) => {
    for (let i = 0; i < 300 && !done(); i++) await new Promise((resolve) => setTimeout(resolve, 100));
  };
  const server = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)']);
  const target = `'${log.replace(/'/g, "''")}'`;
  const stubs = [
    "function Get-NetFirewallRule { 'rule' }",
    `function Remove-NetFirewallRule { Add-Content -LiteralPath ${target} -Value 'remove' }`,
    `function New-NetFirewallRule { Add-Content -LiteralPath ${target} -Value ($args -join ' ') }`,
  ].join('; ');
  try {
    const program = "C:\\Program Files\\o'neil\\node.exe";
    const started = await powershell(launcherScript(`${stubs}; ${watchdogScript(3002, server.pid!, program)}`, false));
    assert.equal(started.code, 0);
    await until(() => read().includes('-LocalPort'));
    assert.ok(read().includes(program), read());
    assert.ok(read().includes('Cubicle Chaos (Port 3002)'), read());
    const removals = () => read().split('remove').length - 1;
    assert.equal(removals(), 1, 'still open while the server runs');
    server.kill();
    await until(() => removals() === 2);
    assert.equal(removals(), 2, 'closed after the server ended');
  } finally {
    server.kill();
    rmSync(dir, { recursive: true, force: true });
  }
});
