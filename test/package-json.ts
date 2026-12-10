import { createRequire } from 'node:module';
import { describe, expect, it } from 'expect-node';

const require = createRequire(import.meta.url);
const { exports: packageExports, main, types } = require('../package.json');

describe('package.json', () => {
  it('declares the types of each module next to it', () => {
    expect(types).toBe(main.replace(/\.js$/, '.d.ts'));
    for (const entry of Object.values<string | { types: string; default: string }>(packageExports)) {
      if (typeof entry === 'object') {
        expect(entry.types).toBe(entry.default.replace(/\.js$/, '.d.ts'));
      }
    }
  });
});
