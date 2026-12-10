import { delimiter } from 'node:path';
import process from 'node:process';
import { after, afterEach, describe, exnode, expect, it } from 'expect-node';

const { execaOutput } = await exnode.mock<typeof import('../src/util/exec.ts')>('../src/util/exec.ts', undefined, { reimport: true });
const { getNpmPaths } = await import('../src/store/module-lookup.ts');

after(() => {
  exnode.resetModules();
});

describe('getNpmPaths()', () => {
  afterEach(() => {
    exnode.resetAllMocks();
  });

  it('runs yarn and npm once for the global paths of the same environment', () => {
    const paths = getNpmPaths();
    expect(getNpmPaths()).toEqual(paths);
    expect(execaOutput).toHaveBeenCalledTimes(2);
    expect(execaOutput).toHaveBeenCalledWith('yarn', ['global', 'dir']);
    expect(execaOutput).toHaveBeenCalledWith('npm', ['root', '-g']);
  });

  it('runs them again for another PATH', () => {
    getNpmPaths();
    exnode.resetAllMocks();
    const { PATH } = process.env;
    try {
      process.env.PATH = `${PATH}${delimiter}/another/bin`;
      getNpmPaths();
    } finally {
      process.env.PATH = PATH;
    }

    expect(execaOutput).toHaveBeenCalledTimes(2);
  });
});
