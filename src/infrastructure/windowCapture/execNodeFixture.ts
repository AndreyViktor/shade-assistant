import type {
  ExecFileException,
  ExecFileOptionsWithBufferEncoding,
  execFile,
} from 'node:child_process';

/** Test-only adapter: run the supplied helper path as a Node script, not a shell script. */
export function execNodeFixture(exec: typeof execFile) {
  return (
    executable: string,
    args: string[],
    options: ExecFileOptionsWithBufferEncoding,
    callback: (
      error: ExecFileException | null,
      stdout: Buffer,
      stderr: Buffer,
    ) => void,
  ) => exec(process.execPath, [executable, ...args], options, callback);
}

export function fixtureAssertions(args: string[]): string {
  return `
    const assert = require('node:assert/strict');
    const { realpathSync } = require('node:fs');
    assert.deepEqual(process.argv.slice(2), ${JSON.stringify(args)});
    assert.equal(realpathSync(process.cwd()), realpathSync(__dirname));
  `;
}
