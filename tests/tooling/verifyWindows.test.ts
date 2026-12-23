// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

// Every gate run puts fake executables first on PATH: uname, cmd.exe, wslpath,
// cygpath and csc.exe. The fake Windows drive is a directory in the workspace,
// so no compiler, audio device, model or network is used.
interface Host {
  /** Output of `uname -s`. */
  system: string;
  /** Whether cmd.exe answers, as with WSL2 interop enabled. */
  interop: boolean;
  /** Whether WINDIR and TEMP are exported, as Git for Windows does. */
  nativeEnv: boolean;
}

const WSL: Host = { system: 'Linux', interop: true, nativeEnv: false };
const GIT_FOR_WINDOWS: Host = {
  system: 'MINGW64_NT-10.0-19045',
  interop: false,
  nativeEnv: true,
};
const LINUX_WITHOUT_INTEROP: Host = {
  system: 'Linux',
  interop: false,
  nativeEnv: false,
};
const MACOS: Host = { system: 'Darwin', interop: false, nativeEnv: false };

const WINDIR = 'C:\\Windows';
const WIN_TEMP = 'C:\\Users\\Test User\\AppData\\Local\\Temp';
const OUT_ARG =
  /^\/out:C:\\Users\\Test User\\AppData\\Local\\Temp\\[^\\]+\\[^\\]+\.exe$/;
const PROBE_SOURCE =
  /^C:\\Users\\Test User\\AppData\\Local\\Temp\\[^\\]+\\Probe\.cs$/;

let workspace = '';
let project = '';
let logs = '';
let winRoot = '';

function winTemp(): string {
  return join(winRoot, 'Users', 'Test User', 'AppData', 'Local', 'Temp');
}

function git(...args: string[]): void {
  execFileSync(
    'git',
    [
      ...['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid'],
      ...['-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false'],
      ...args,
    ],
    { cwd: project, stdio: 'pipe' },
  );
}

function gitStatus(): string {
  return execFileSync(
    'git',
    ['status', '--porcelain', '--untracked-files=all'],
    { cwd: project, encoding: 'utf8' },
  );
}

function write(path: string, content: string): void {
  const target = join(project, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function executable(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  chmodSync(path, 0o755);
}

function readLines(name: string): string[] {
  return readFileSync(join(logs, name), 'utf8').trimEnd().split('\n');
}

function createWorkspace(): void {
  workspace = mkdtempSync(join(tmpdir(), 'verify-windows-'));
  project = join(workspace, 'project');
  logs = join(workspace, 'logs');
  winRoot = join(workspace, 'win');
  mkdirSync(project);
  mkdirSync(logs);
}

// A gate script that does not exist yet is not copied, so the run fails on its
// exit status instead of an error raised while preparing the project.
function copyScript(name: string): void {
  const source = resolve(name);
  if (!existsSync(source)) return;
  mkdirSync(join(project, dirname(name)), { recursive: true });
  copyFileSync(source, join(project, name));
}

function commitProject(): void {
  write('native/windows/Probe.cs', 'class Probe {}\n');
  write('native/windows/Measure.ps1', 'Write-Output 1\n');
  write('src/app.ts', 'export {};\n');
  git('init', '-q');
  git('add', '.');
  git('commit', '-q', '-m', 'base');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
}

// The Windows toolchain: csc.exe records its arguments, requires its sources
// and output directory to exist, and writes a probe that records its arguments.
// A failing csc.exe still leaves the probe behind, so a gate that runs it after
// a compilation error is caught by the selftest log.
function installWindowsTools({
  compileFails = false,
  selfTestFails = false,
} = {}): void {
  const probe = join(workspace, 'probe.sh');
  executable(
    probe,
    `#!/bin/sh
printf '%s\\n' "$@" >> '${join(logs, 'selftest.args')}'
${selfTestFails ? "echo 'probe fault' >&2\nexit 1" : "echo 'self-test: passed'"}
`,
  );
  executable(
    join(
      winRoot,
      'Windows',
      'Microsoft.NET',
      'Framework64',
      'v4.0.30319',
      'csc.exe',
    ),
    `#!/bin/sh
printf '%s\\n' "$@" > '${join(logs, 'csc.args')}'
out=
for arg in "$@"; do
  case "$arg" in
    /out:*) out=\${arg#/out:} ;;
    *.cs)
      src=$(printf '%s\\n' "$arg" | sed -e 's#\\\\#/#g' -e 's#^[A-Za-z]:#${winRoot}#')
      [ -f "$src" ] || { echo 'error CS2001: source file not found' >&2; exit 1; } ;;
  esac
done
dest=$(printf '%s\\n' "$out" | sed -e 's#\\\\#/#g' -e 's#^[A-Za-z]:#${winRoot}#')
[ -d "$(dirname "$dest")" ] || { echo 'error CS0016: output directory missing' >&2; exit 1; }
cp '${probe}' "$dest" && chmod +x "$dest"
${compileFails ? "echo 'error CS1002: ; expected' >&2\nexit 1" : ':'}
`,
  );
  mkdirSync(winTemp(), { recursive: true });
}

// Runs a gate script in the temporary project, as the host described by `host`.
function runGate(script: string, host: Host) {
  const bin = join(workspace, 'bin');
  // cmd.exe echoes each variable it is asked for, so a combined command gets both.
  const cmd = host.interop
    ? `#!/bin/sh
case "$*" in *WINDIR*) printf '%s\\r\\n' '${WINDIR}' ;; esac
case "$*" in *TEMP*) printf '%s\\r\\n' '${WIN_TEMP}' ;; esac
`
    : '#!/bin/sh\nexit 1\n';
  const translate = `#!/bin/sh
case "$1" in
  -u) printf '%s\\n' "$2" | sed -e 's#\\\\#/#g' -e 's#^[A-Za-z]:#${winRoot}#' ;;
  -w) printf '%s\\n' "$2" | sed -e 's#^${winRoot}#C:#' -e 's#/#\\\\#g' ;;
esac
`;
  executable(join(bin, 'uname'), `#!/bin/sh\necho '${host.system}'\n`);
  executable(join(bin, 'cmd.exe'), cmd);
  executable(join(bin, 'wslpath'), translate);
  executable(join(bin, 'cygpath'), translate);

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`,
  };
  delete env.WINDIR;
  delete env.TEMP;
  if (host.nativeEnv) {
    env.WINDIR = WINDIR;
    env.TEMP = WIN_TEMP;
  }
  return spawnSync('sh', [script], { cwd: project, encoding: 'utf8', env });
}

afterEach(() => {
  if (workspace) {
    rmSync(workspace, { recursive: true, force: true, maxRetries: 5 });
  }
  workspace = '';
});

describe('verify-windows gate', () => {
  beforeEach(() => {
    createWorkspace();
    copyScript('scripts/verify-windows.sh');
    commitProject();
    installWindowsTools();
  });

  it.each([
    ['WSL with interop', WSL],
    ['Git for Windows', GIT_FOR_WINDOWS],
  ])(
    'compiles copies of native/windows in a new directory under the Windows TEMP on %s',
    (_name, host) => {
      const result = runGate('scripts/verify-windows.sh', host);

      expect(result.status).toBe(0);
      expect(result.stdout).toContain('self-test: passed');
      const args = readLines('csc.args');
      expect(args).toEqual(
        expect.arrayContaining(['/nologo', '/warnaserror+', '/platform:x64']),
      );
      expect(args).toEqual(
        expect.arrayContaining([expect.stringMatching(OUT_ARG)]),
      );
      expect(args.filter((arg) => arg.endsWith('.cs'))).toEqual([
        expect.stringMatching(PROBE_SOURCE),
      ]);
      expect(args.join('\n')).not.toContain('Measure');
      expect(readdirSync(winTemp())).toEqual([]);
    },
  );

  it('runs only the generated probe with --self-test and leaves the project untouched', () => {
    const result = runGate('scripts/verify-windows.sh', WSL);

    expect(result.status).toBe(0);
    expect(readFileSync(join(logs, 'selftest.args'), 'utf8')).toBe(
      '--self-test\n',
    );
    expect(gitStatus()).toBe('');
  });

  it('refuses a compilation failure, skips the probe and removes the temporary directory', () => {
    installWindowsTools({ compileFails: true });
    const result = runGate('scripts/verify-windows.sh', WSL);

    expect(result.status).not.toBe(0);
    expect(result.stdout + result.stderr).toMatch(/compila/i);
    expect(existsSync(join(logs, 'selftest.args'))).toBe(false);
    expect(readdirSync(winTemp())).toEqual([]);
  });

  it('refuses a missing csc.exe, skips the probe and removes the temporary directory', () => {
    rmSync(join(winRoot, 'Windows', 'Microsoft.NET'), {
      recursive: true,
      force: true,
    });
    const result = runGate('scripts/verify-windows.sh', WSL);

    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toMatch(/csc|compil/i);
    expect(existsSync(join(logs, 'selftest.args'))).toBe(false);
    expect(readdirSync(winTemp())).toEqual([]);
  });

  it('refuses a failing probe and removes the temporary directory', () => {
    installWindowsTools({ selfTestFails: true });
    const result = runGate('scripts/verify-windows.sh', WSL);

    expect(result.status).not.toBe(0);
    expect(result.stdout + result.stderr).toMatch(/autoteste|self-test/i);
    expect(readdirSync(winTemp())).toEqual([]);
  });

  it('refuses without Windows access and compiles nothing', () => {
    const result = runGate('scripts/verify-windows.sh', LINUX_WITHOUT_INTEROP);

    expect(result.status).toBe(1);
    expect(existsSync(join(logs, 'csc.args'))).toBe(false);
  });
});

describe('verify-windows-task gate', () => {
  beforeEach(() => {
    createWorkspace();
    write('scripts/verify-windows.sh', 'echo full verification\nexit 7\n');
    copyScript('scripts/verify-windows-task.sh');
    commitProject();
  });

  it.each([
    ['Linux', LINUX_WITHOUT_INTEROP],
    ['Darwin', MACOS],
  ])(
    'exempts the task on %s when no Windows file changed and Windows is unreachable',
    (_name, host) => {
      write('src/app.ts', 'export const value = 1;\n');
      git('commit', '-q', '-am', 'typescript');
      const result = runGate('scripts/verify-windows-task.sh', host);

      expect(result.status).toBe(0);
      expect(result.stdout).toContain('DISPENSADO');
      expect(result.stdout).toMatch(/compilad/);
      expect(result.stdout).not.toContain('full verification');
    },
  );

  it.each([
    ['committed', 'native/windows/Probe.cs', true],
    ['uncommitted', 'native/windows/Probe.cs', false],
    ['untracked', 'native/windows/New.cs', false],
    ['verification script', 'scripts/verify-windows.sh', true],
  ])('refuses a %s Windows change', (_label, path, commit) => {
    write(path, 'changed\n');
    if (commit) git('commit', '-q', '-am', 'windows');
    const result = runGate(
      'scripts/verify-windows-task.sh',
      LINUX_WITHOUT_INTEROP,
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(path);
  });

  it('refuses a source moved out of native/windows', () => {
    git('mv', 'native/windows/Probe.cs', 'src/Probe.cs');
    git('commit', '-q', '-m', 'move');
    const result = runGate(
      'scripts/verify-windows-task.sh',
      LINUX_WITHOUT_INTEROP,
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('native/windows/Probe.cs');
  });

  it('refuses to guess without origin/main', () => {
    git('update-ref', '-d', 'refs/remotes/origin/main');
    const result = runGate(
      'scripts/verify-windows-task.sh',
      LINUX_WITHOUT_INTEROP,
    );

    expect(result.status).toBe(1);
  });

  it.each([
    ['WSL with interop', WSL],
    ['Git for Windows', GIT_FOR_WINDOWS],
  ])(
    'never exempts with Windows access on %s and propagates the full verification',
    (_name, host) => {
      const result = runGate('scripts/verify-windows-task.sh', host);

      expect(result.status).toBe(7);
      expect(result.stdout).toContain('full verification');
    },
  );
});

describe('verify-windows catalog', () => {
  it('runs the task gate in task and the full gate in feature and release, without profiles', () => {
    const catalog = JSON.parse(
      readFileSync(resolve('quality-gates/project.json'), 'utf8'),
    ) as { gates: Array<{ id: string }> };
    const find = (id: string) => catalog.gates.find((gate) => gate.id === id);

    expect(find('verify-windows-task')).toMatchObject({
      command: ['npm', 'run', 'verify:windows:task'],
      stages: ['task'],
      timeout: 1800,
    });
    expect(find('verify-windows-task')).not.toHaveProperty('profiles');
    expect(find('verify-windows')).toMatchObject({
      command: ['npm', 'run', 'verify:windows'],
      stages: ['feature', 'release'],
      timeout: 1800,
    });
    expect(find('verify-windows')).not.toHaveProperty('profiles');
  });

  it('defines the npm scripts that the catalog runs', () => {
    const pkg = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };

    expect(pkg.scripts['verify:windows:task']).toBe(
      'sh scripts/verify-windows-task.sh',
    );
    expect(pkg.scripts['verify:windows']).toBe('sh scripts/verify-windows.sh');
  });
});
