// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let workspace = '';
let project = '';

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

function write(path: string, content: string): void {
  const target = join(project, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function verify(system = 'Linux') {
  const bin = join(workspace, 'bin');
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, 'uname'), `#!/bin/sh\necho ${system}\n`);
  chmodSync(join(bin, 'uname'), 0o755);
  return spawnSync('sh', ['scripts/verify-swift-task.sh'], {
    cwd: project,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` },
  });
}

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), 'verify-swift-task-'));
  project = join(workspace, 'project');
  write('native/macos/Sources/App.swift', 'let value = 1\n');
  write('scripts/verify-swift.sh', 'echo full verification\nexit 7\n');
  write('src/app.ts', 'export {};\n');
  copyFileSync(
    resolve('scripts/verify-swift-task.sh'),
    join(project, 'scripts/verify-swift-task.sh'),
  );
  git('init', '-q');
  git('add', '.');
  git('commit', '-q', '-m', 'base');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true, maxRetries: 5 });
});

describe('task stage Swift gate', () => {
  it('always runs the full verification on macOS', () => {
    const result = verify('Darwin');
    expect(result.status).toBe(7);
    expect(result.stdout).toContain('full verification');
  });

  it('reports the exemption when only other files changed', () => {
    write('src/app.ts', 'export const value = 1;\n');
    git('commit', '-q', '-am', 'typescript');
    const result = verify();
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Nenhum teste Swift foi executado');
  });

  it.each([
    ['committed', 'native/macos/Sources/App.swift', true],
    ['uncommitted', 'native/macos/Sources/App.swift', false],
    ['untracked', 'native/macos/Tests/New.swift', false],
    ['verification script', 'scripts/verify-swift.sh', true],
  ])('refuses a %s Swift change', (_, path, commit) => {
    write(path, 'changed\n');
    if (commit) git('commit', '-q', '-am', 'swift');
    const result = verify();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(path);
  });

  it('refuses a source moved out of the Swift package', () => {
    git('mv', 'native/macos/Sources/App.swift', 'src/App.swift');
    git('commit', '-q', '-m', 'move');
    expect(verify().status).toBe(1);
  });

  it('refuses to guess without origin/main', () => {
    git('update-ref', '-d', 'refs/remotes/origin/main');
    expect(verify().status).toBe(1);
  });
});
