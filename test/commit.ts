import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, exnode, expect, it } from 'expect-node';
import { TestAdapter } from '@yeoman/adapter/testing';
import { create as createMemFs } from 'mem-fs';
import { type MemFsEditorFile, create as createEditor } from 'mem-fs-editor';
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

  it('gives the conflicter a file written with the contents it has on disk, reported as identical', async () => {
    const identical = join(project, 'identical.txt');
    writeFileSync(identical, 'identical');
    // Loaded from the disk and written back as it is, as a generator writing again what it generated.
    const editor = createEditor(sharedFs);
    editor.write(identical, editor.read(identical)!);
    const adapter = new TestAdapter();
    const logIdentical = exnode.spyOn(adapter.log, 'identical');

    await commitSharedFsTask({ adapter, conflicterOptions: { cwd: project, skipYoResolve: true }, sharedFs });

    expect(logIdentical).toHaveBeenCalledTimes(1);
    expect(logIdentical).toHaveBeenCalledWith('identical.txt');
    // Not written: the file is cleared without a commit.
    const file = sharedFs.get(identical);
    expect(file.state).toBeUndefined();
    expect(file.committed).toBeUndefined();
  });
});
