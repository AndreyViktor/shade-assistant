import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

export async function assertPrivateFiles(...paths: string[]): Promise<void> {
  if (process.platform !== 'win32') {
    for (const path of paths) {
      if (((await stat(path)).mode & 0o777) !== 0o600)
        throw new Error('Expected private file mode 0600');
    }
    return;
  }

  const systemRoot = process.env.SystemRoot;
  if (!systemRoot) throw new Error('Missing Windows system root');
  // NTFS uses a discretionary ACL; Node's POSIX mode bits do not represent it.
  const verifyAcl = `
    $ErrorActionPreference = 'Stop'
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $allowed = @($identity, 'S-1-5-18', 'S-1-5-32-544')
    foreach ($path in (ConvertFrom-Json $env:MEETING_COPILOT_TEST_FILES)) {
      $acl = Get-Acl -LiteralPath $path
      $descriptor = [Security.AccessControl.RawSecurityDescriptor]::new(
        $acl.GetSecurityDescriptorBinaryForm(), 0)
      if ($null -eq $descriptor.DiscretionaryAcl -or $descriptor.Owner.Value -ne $identity) {
        throw 'Expected owned file with an explicit access list'
      }
      $readWrite = 0
      foreach ($entry in $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])) {
        if ($entry.AccessControlType -ne 'Allow') { continue }
        if ($entry.IdentityReference.Value -notin $allowed) {
          throw 'File grants access to another principal'
        }
        if ($entry.IdentityReference.Value -eq $identity) {
          $readWrite = $readWrite -bor ([int] $entry.FileSystemRights)
        }
      }
      if (($readWrite -band 3) -ne 3) { throw 'Expected owner read and write access' }
    }
  `;
  await run(
    join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', verifyAcl],
    {
      env: {
        ...process.env,
        MEETING_COPILOT_TEST_FILES: JSON.stringify(paths),
      },
      windowsHide: true,
      timeout: 10_000,
    },
  );
}
