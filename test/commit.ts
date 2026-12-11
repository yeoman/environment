import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'expect-node';
import { TestAdapter } from '@yeoman/adapter/testing';
import { create as createMemFs } from 'mem-fs';
import type { MemFsEditorFile } from 'mem-fs-editor';
import { commitSharedFsTask } from '../src/environment/commit.ts';

describe('commitSharedFsTask()', () => {
  let project: string;
  let sharedFs: ReturnType<typeof createMemFs<MemFsEditorFile>>;

  beforeEach(() => {
    project = mkdtempSync(join(tmpdir(), 'yeoman-environment-commit-'));
    writeFileSync(join(project, '.yo-resolve'), 'generated.txt skip\n');
    sharedFs = createMemFs<MemFsEditorFile>();
    const file = sharedFs.get(join(project, 'generated.txt'));
    file.contents = Buffer.from('generated');
    file.state = 'modified';
    sharedFs.add(file);
  });

  afterEach(() => {
    rmSync(project, { recursive: true, force: true });
  });

  it('skips the files the .yo-resolve file skips', async () => {
    await commitSharedFsTask({ adapter: new TestAdapter(), conflicterOptions: { cwd: project }, sharedFs });
    expect(existsSync(join(project, 'generated.txt'))).toBe(false);
  });

  it('writes them with skipYoResolve', async () => {
    await commitSharedFsTask({ adapter: new TestAdapter(), conflicterOptions: { cwd: project, skipYoResolve: true }, sharedFs });
    expect(existsSync(join(project, 'generated.txt'))).toBe(true);
  });
  it('reads the .yo-resolve file with its name', async () => {
    writeFileSync(join(project, '.yo-resolve-custom'), 'generated.txt force\n');
    await commitSharedFsTask({
      adapter: new TestAdapter(),
      conflicterOptions: { cwd: project, yoResolveFileName: '.yo-resolve-custom' },
      sharedFs,
    });
    expect(existsSync(join(project, 'generated.txt'))).toBe(true);
  });
});
