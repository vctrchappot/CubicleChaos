import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkScript, createScript, launcherScript, powershell } from '../src/server/firewall.ts';

const program = "C:\\Program Files\\o'neil\\node.exe";

test('the rule is limited to the port, the subnet and the program', () => {
  const script = createScript(3001, program);
  assert.match(script, /-LocalPort 3001 -RemoteAddress LocalSubnet/);
  assert.ok(script.includes("-Program 'C:\\Program Files\\o''neil\\node.exe'"));
  assert.ok(script.includes('Cubicle Chaos (Port 3001)'));
  assert.ok(!script.includes('"'), 'would break the quoting of the launcher');
});

// A stand-in for the Windows firewall, so the check never looks at the real one.
test('only a rule that really covers port, program and network counts', { skip: process.platform !== 'win32' }, async () => {
  const good = { Name: 'passt', Enabled: true, Direction: 1, Action: 1, Protocol: 6, ServiceName: '', Profiles: 2147483647, RemoteAddresses: 'LocalSubnet', LocalPorts: '3000', ApplicationName: program };
  const literal = (v: string | number | boolean) => (typeof v === 'string' ? `'${v.replace(/'/g, "''")}'` : typeof v === 'boolean' ? `$${v}` : String(v));
  const found = async (change: Partial<typeof good>, active = 4): Promise<boolean> => {
    const rule = Object.entries({ ...good, ...change }).map(([k, v]) => `${k} = ${literal(v)}`).join('; ');
    const policy = `[pscustomobject]@{ CurrentProfileTypes = ${active}; Rules = @([pscustomobject]@{ ${rule} }) }`;
    const result = await powershell(checkScript(3000, program, policy));
    assert.equal(result.code, 0);
    return result.out.trim() === 'passt';
  };
  const cases = await Promise.all([
    found({}),
    found({ ApplicationName: '' }),
    found({ LocalPorts: '80,3000' }),
    found({ LocalPorts: '*', Protocol: 256, RemoteAddresses: '*' }),
    found({ Enabled: false }),
    found({ Action: 0 }),
    found({ LocalPorts: '3001' }),
    found({ LocalPorts: '*', ApplicationName: '' }),
    found({ ApplicationName: 'C:\\anderes.exe' }),
    found({ Profiles: 4 }, 1),
    found({ RemoteAddresses: '10.1.2.3/255.255.255.255' }),
  ]);
  assert.deepEqual(cases, [true, true, true, true, false, false, false, false, false, false, false]);
});

test('the launcher waits for the script it starts', { skip: process.platform !== 'win32' }, async () => {
  const before = Date.now();
  const result = await powershell(launcherScript('Start-Sleep -Milliseconds 1500', false));
  assert.equal(result.code, 0);
  assert.ok(Date.now() - before >= 1500);
});
