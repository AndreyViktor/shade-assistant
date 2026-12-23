// @vitest-environment node
import type * as FileSystem from 'node:fs/promises';
import {
  chmod,
  mkdir,
  mkdtemp,
  realpath,
  rmdir,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  NativeTranscriberUnavailableError,
  resolveNativeTranscriberExecutable,
} from './resolveNativeTranscriberExecutable';

const fixtureModes = vi.hoisted(() => new Map<string, number>());

vi.mock('node:fs/promises', async (importOriginal) => {
  const fs = await importOriginal<typeof FileSystem>();
  return {
    ...fs,
    lstat: async (...args: Parameters<typeof fs.lstat>) => {
      const [path] = args;
      const metadata = await fs.lstat(...args);
      const mode =
        typeof path === 'string' ? fixtureModes.get(path) : undefined;
      if (mode !== undefined && typeof metadata.mode === 'number') {
        metadata.mode = (metadata.mode & ~0o111) | (mode & 0o111);
      }
      return metadata;
    },
  };
});

const temporaryDirectories: string[] = [];

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'meeting-copilot-helper-'));
  temporaryDirectories.push(directory);
  return directory;
}

async function setFixtureMode(path: string, mode: number): Promise<void> {
  if (process.platform === 'win32') {
    // Windows does not expose POSIX executable bits. Preserve the real file
    // type and exercise the resolver with only those bits synthesized.
    fixtureModes.set(path, mode);
  } else {
    await chmod(path, mode);
  }
}

afterEach(async () => {
  fixtureModes.clear();
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('resolveNativeTranscriberExecutable', () => {
  it('selects the fixed release binary in development and requires executable file', async () => {
    const root = await temporaryDirectory();
    const path = join(
      root,
      'native/macos/.build/MeetingCopilotTranscriber.app/Contents/MacOS/MeetingCopilotTranscriber',
    );
    await mkdir(join(path, '..'), { recursive: true });
    await writeFile(path, 'test executable');
    const environment = {
      platform: 'darwin' as const,
      isPackaged: false,
      appPath: root,
      resourcesPath: join(root, 'resources'),
    };
    await setFixtureMode(path, 0o600);
    await expect(
      resolveNativeTranscriberExecutable(environment),
    ).rejects.toBeInstanceOf(NativeTranscriberUnavailableError);
    await setFixtureMode(path, 0o700);
    await expect(resolveNativeTranscriberExecutable(environment)).resolves.toBe(
      await realpath(path),
    );
  });

  it('resolves the packaged helper from app resources without accepting another path', async () => {
    const resources = await temporaryDirectory();
    const path = join(
      resources,
      'native/MeetingCopilotTranscriber.app/Contents/MacOS/MeetingCopilotTranscriber',
    );
    await mkdir(join(path, '..'), { recursive: true });
    await writeFile(path, 'test executable');
    await setFixtureMode(path, 0o700);

    await expect(
      resolveNativeTranscriberExecutable({
        platform: 'darwin',
        isPackaged: true,
        appPath: '/untrusted/renderer/path',
        resourcesPath: resources,
      }),
    ).resolves.toBe(await realpath(path));
  });

  it('rejects other platforms, missing files and symlinked binaries safely', async () => {
    const root = await temporaryDirectory();
    const path = join(
      root,
      'native/macos/.build/MeetingCopilotTranscriber.app/Contents/MacOS/MeetingCopilotTranscriber',
    );
    const release = join(path, '..');
    await mkdir(release, { recursive: true });
    const environment = {
      platform: 'darwin' as const,
      isPackaged: false,
      appPath: root,
      resourcesPath: root,
    };
    await expect(
      resolveNativeTranscriberExecutable({ ...environment, platform: 'win32' }),
    ).rejects.toBeInstanceOf(NativeTranscriberUnavailableError);
    await expect(
      resolveNativeTranscriberExecutable(environment),
    ).rejects.toBeInstanceOf(NativeTranscriberUnavailableError);

    const target = join(root, 'other-helper');
    if (process.platform === 'win32') {
      await mkdir(target);
      await symlink(target, path, 'junction');
      await setFixtureMode(path, 0o700);
    } else {
      await writeFile(target, 'test executable', { mode: 0o700 });
      await symlink(target, path);
    }
    await expect(
      resolveNativeTranscriberExecutable(environment),
    ).rejects.toBeInstanceOf(NativeTranscriberUnavailableError);
    await rm(path);
    await rmdir(release);
    const outside = await temporaryDirectory();
    await writeFile(
      join(outside, 'MeetingCopilotTranscriber'),
      'test executable',
    );
    await symlink(
      outside,
      release,
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    await setFixtureMode(path, 0o700);
    await expect(
      resolveNativeTranscriberExecutable(environment),
    ).rejects.toBeInstanceOf(NativeTranscriberUnavailableError);
  });
});
