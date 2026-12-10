import { createRequire } from 'node:module';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path, { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, exnode, expect, it } from 'expect-node';
import { Store } from '../src/store/index.ts';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

type StoredModule = {
  usage?: string;
  namespace?: string;
  resolved?: string;
};

describe('Store', async () => {
  let store: Store;

  beforeEach(async () => {
    store = new Store({} as any);
  });

  describe('#add() / #get()', async () => {
    let modulePath: string;
    let module: StoredModule;

    beforeEach(async () => {
      modulePath = path.join(__dirname, 'fixtures/generator-mocha');
      module = require(modulePath) as StoredModule;
    });

    describe('storing as module', async () => {
      let outcome: StoredModule;

      beforeEach(async () => {
        store.add({ namespace: 'foo:module', resolved: '/foo/path' }, module);
        outcome = (await store.get('foo:module')) as StoredModule;
      });

      it('has no requireModule', async () => {
        expect(store.getMeta('foo:module')!.requireModule).toBeUndefined();
      });

      it('store and return the module', async () => {
        expect(outcome).toBe(module);
      });

      it('assign meta data to the module', async () => {
        expect(outcome.namespace).toEqual('foo:module');
        expect(outcome.resolved).toEqual(join('/foo/path/index.js'));
      });
    });

    describe('storing as module path', async () => {
      let outcome: StoredModule;

      beforeEach(async () => {
        store.add({ namespace: 'foo:path', resolved: modulePath });
        outcome = (await store.get('foo:path')) as StoredModule;
      });

      it('store and returns the required module', async () => {
        expect(outcome).not.toBe(modulePath);
        expect(outcome.usage).toEqual('Usage can be used to customize the help output');
      });

      it('assign meta data to the module', async () => {
        expect(outcome.resolved).toEqual(join(modulePath, 'index.js'));
        expect(outcome.namespace).toEqual('foo:path');
      });

      it('requireModule returns the module synchronously', async () => {
        expect(store.getMeta('foo:path')!.requireModule!()).toBe(module);
      });
    });
  });

  describe('#getPackageJson()', () => {
    it('reads the package.json from packagePath', () => {
      const meta = store.add(
        { namespace: 'foo:module', resolved: '/foo/path', packagePath: path.join(__dirname, 'fixtures/generator-mocha') },
        {},
      );
      const packageJson = meta?.getPackageJson?.();
      expect(packageJson).toMatchObject({ name: 'generator-mocha', version: '0.0.0' });
    });

    it('caches the package.json', () => {
      const meta = store.add(
        { namespace: 'foo:module', resolved: '/foo/path', packagePath: path.join(__dirname, 'fixtures/generator-mocha') },
        {},
      );
      expect(meta?.getPackageJson?.()).toBe(meta?.getPackageJson?.());
    });

    it('shares the cache between metas with the same packagePath', () => {
      const packagePath = path.join(__dirname, 'fixtures/generator-mocha');
      const meta1 = store.add({ namespace: 'foo:module', resolved: '/foo/path', packagePath }, {});
      const meta2 = store.add({ namespace: 'foo:other', resolved: '/foo/other', packagePath }, {});
      expect(meta1?.getPackageJson?.()).toBe(meta2?.getPackageJson?.());
    });

    it('shares the cache with the clones of the store', () => {
      const packagePath = path.join(__dirname, 'fixtures/generator-mocha');
      const packageJson = store.add({ namespace: 'mocha:app', resolved: '/foo/path', packagePath }, {}).getPackageJson?.();
      const clone = store.clone();
      expect(clone.getMeta('mocha:app')!.getPackageJson?.()).toBe(packageJson);
      expect(clone.getPackageMeta('mocha')!.getPackageJson()).toBe(packageJson);
    });

    it('returns undefined if packagePath is not set', () => {
      const meta = store.add({ namespace: 'foo:module', resolved: '/foo/path' }, {});
      expect(meta?.getPackageJson?.()).toBeUndefined();
    });

    it('returns undefined if package.json does not exist', () => {
      const meta = store.add({ namespace: 'foo:module', resolved: '/foo/path', packagePath: '/foo/path' }, {});
      expect(meta?.getPackageJson?.()).toBeUndefined();
    });
  });

  describe('#getPackageVersion()', () => {
    let packagePath: string;

    beforeEach(() => {
      packagePath = mkdtempSync(join(tmpdir(), 'yeoman-environment-package-version-'));
    });

    afterEach(() => {
      rmSync(packagePath, { recursive: true, force: true });
    });

    it('reads the version of the package when it is called', () => {
      const meta = store.add({ namespace: 'foo:app', resolved: join(packagePath, 'app/index.js'), packagePath }, {});
      writeFileSync(join(packagePath, 'package.json'), JSON.stringify({ name: 'generator-foo', version: '1.2.3' }));
      expect(meta.getPackageVersion?.()).toBe('1.2.3');
    });

    it('reads yeoman.meta.packageVersion over the version of the package', () => {
      writeFileSync(
        join(packagePath, 'package.json'),
        JSON.stringify({ name: 'generator-foo', version: '0.0.14', yeoman: { meta: { packageVersion: '9.5.0-next.0' } } }),
      );
      const meta = store.add({ namespace: 'foo:app', resolved: join(packagePath, 'app/index.js'), packagePath }, {});
      expect(meta.getPackageVersion?.()).toBe('9.5.0-next.0');
    });

    it('returns undefined without a package.json', () => {
      expect(store.add({ namespace: 'foo:app', resolved: '/foo/path' }, {}).getPackageVersion?.()).toBeUndefined();
    });
  });

  describe('#getPackageMeta()', () => {
    const packagePath = path.join(__dirname, 'fixtures/generator-mocha');

    it('gives the meta of the package of a package or a generator namespace', () => {
      store.add({ namespace: 'mocha:app', resolved: '/foo/path', packagePath }, {});
      for (const namespace of ['mocha', 'mocha:app']) {
        const packageMeta = store.getPackageMeta(namespace)!;
        expect(packageMeta).toMatchObject({ packageNamespace: 'mocha', packagePath });
        expect(packageMeta.getPackageJson()).toMatchObject({ name: 'generator-mocha', version: '0.0.0' });
        expect(packageMeta.getPackageVersion()).toBe('0.0.0');
      }

      expect(store.getPackageMeta('mocha')!.getPackageJson()).toBe(store.getMeta('mocha:app')!.getPackageJson!());
    });

    it('keeps the package of a generator replaced by one without packagePath', () => {
      store.add({ namespace: 'mocha:app', resolved: '/foo/path', packagePath }, {});
      store.add({ namespace: 'mocha:app' }, {});
      expect(store.getPackageMeta('mocha:app')).toBeUndefined();
      expect(store.getPackageMeta('mocha')).toMatchObject({ packageNamespace: 'mocha', packagePath });
    });

    it('is undefined for a namespace not added', () => {
      expect(store.getPackageMeta('unknown')).toBeUndefined();
      expect(store.getPackageMeta('unknown:app')).toBeUndefined();
    });
  });

  describe('#namespaces()', async () => {
    beforeEach(async () => {
      store.add({ namespace: 'foo' }, {});
      store.add({ namespace: 'lab' }, {});
    });

    it('return stored module namespaces', async () => {
      expect(store.namespaces()).toEqual(['foo', 'lab']);
    });
  });

  describe('without an environment', async () => {
    const esmPackage = path.join(__dirname, 'fixtures/generator-esm');

    beforeEach(async () => {
      store = new Store();
    });

    it('#lookupSync() registers the generators found', async () => {
      const generators = store.lookupSync({ packagePaths: [esmPackage] });
      expect(generators.every(generator => generator.registered)).toBe(true);
      expect(store.namespaces()).toEqual(expect.arrayContaining(['esm:app', 'esm:create']));
      expect(store.getMeta('esm:app')?.packagePath).toBe(esmPackage);
    });

    it('#lookupSync() logs the generators it cannot register through the adapter of the environment of the lookup', () => {
      const error = exnode.fn();
      const generators = store.lookupSync({
        packagePaths: [esmPackage],
        env: { adapter: { log: { error } } } as any,
        filter() {
          throw new Error('a filter error');
        },
      });
      expect(generators.some(generator => generator.registered)).toBe(false);
      expect(error).toHaveBeenCalledWith(
        'Unable to register %s (Error: %s)',
        expect.any(String),
        expect.objectContaining({ message: 'a filter error' }),
      );
    });

    it('#lookupSync() logs the generators it cannot register to the console without an environment', () => {
      const consoleError = exnode.spyOn(console, 'error').mockImplementation(() => {});
      try {
        store.lookupSync({
          packagePaths: [esmPackage],
          filter() {
            throw new Error('a filter error');
          },
        });
        expect(consoleError).toHaveBeenCalledWith(
          'Unable to register %s (Error: %s)',
          expect.any(String),
          expect.objectContaining({ message: 'a filter error' }),
        );
      } finally {
        consoleError.mockRestore();
      }
    });

    it('#lookupSync() uses the lookup options shared by the store, the options of the lookup taking precedence', () => {
      const sharedStore = new Store(undefined, {
        customizeNamespace: ns => ns?.replace('esm:', 'shared:'),
        filter: ({ namespace }) => namespace.endsWith(':app'),
      });
      sharedStore.lookupSync({ packagePaths: [esmPackage] });
      sharedStore.lookupSync({ packagePaths: [esmPackage], customizeNamespace: ns => ns?.replace('esm:', 'own:') });
      expect(sharedStore.namespaces()).toEqual(['shared:app', 'own:app']);
    });

    it('#lookupSync() derives the namespace from the package.json name with usePackageName', () => {
      const packagePath = path.join(__dirname, 'fixtures/generator-module-root');
      expect(store.lookupSync({ packagePaths: [packagePath] }).map(({ namespace }) => namespace)).toEqual(['module-root:app']);
      expect(store.lookupSync({ packagePaths: [packagePath], usePackageName: true }).map(({ namespace }) => namespace)).toEqual([
        'module:app',
      ]);
      expect(
        new Store(undefined, { usePackageName: true }).lookupSync({ packagePaths: [packagePath] }).map(({ namespace }) => namespace),
      ).toEqual(['module:app']);
    });

    it('#lookupSync() derives the namespace of a package inside node_modules from its folder with usePackageName', () => {
      // generator-module installed under aliases, like generator-alias@npm:generator-module.
      const temporaryDirectory = mkdtempSync(join(tmpdir(), 'yeoman-environment-'));
      try {
        const aliasPath = join(temporaryDirectory, 'node_modules/generator-alias');
        const scopedAliasPath = join(temporaryDirectory, 'node_modules/@alias/generator-scoped');
        cpSync(path.join(__dirname, 'fixtures/generator-module-root'), aliasPath, { recursive: true });
        cpSync(path.join(__dirname, 'fixtures/generator-module-root'), scopedAliasPath, { recursive: true });
        expect(
          store
            .lookupSync({ packagePaths: [aliasPath, scopedAliasPath], usePackageName: true })
            .map(({ namespace }) => namespace)
            .toSorted(),
        ).toEqual(['@alias/scoped:app', 'alias:app']);
      } finally {
        rmSync(temporaryDirectory, { recursive: true, force: true });
      }
    });

    it('#lookupSync() derives the namespace of a package from its name with usePackageName, like namespaceFromPackageName', () => {
      // A checkout of @scope/generator-scoped-generator-module in a folder of another name: only the leading generator- goes.
      const packagePath = path.join(__dirname, 'fixtures/scoped-checkout');
      expect(
        store
          .lookupSync({ packagePaths: [packagePath], usePackageName: true })
          .map(({ namespace }) => namespace)
          .toSorted(),
      ).toEqual(['@scope/scoped-generator-module:app', '@scope/scoped-generator-module:server']);
    });

    it('#lookupSync() derives the namespace of a nested generator from the package name with usePackageName', () => {
      const packagePath = path.join(__dirname, 'fixtures/scoped-checkout');
      expect(
        store
          .lookupSync({ packagePaths: [packagePath], usePackageName: true, nestedGenerators: true })
          .map(({ namespace }) => namespace)
          .toSorted(),
      ).toEqual(['@scope/scoped-generator-module:app', '@scope/scoped-generator-module:app:sub', '@scope/scoped-generator-module:server']);
    });

    it('#lookupSync() uses a package name that is not of a generator package as it is with usePackageName', () => {
      const packagePath = path.join(__dirname, 'fixtures/plain-checkout');
      expect(store.lookupSync({ packagePaths: [packagePath], usePackageName: true }).map(({ namespace }) => namespace)).toEqual([
        'plain-package:app',
      ]);
    });

    it('#lookupSync() does not register the generators of a scoped package that is not a generator- one, and goes on', () => {
      const generators = store.lookupSync({
        packagePaths: [path.join(__dirname, 'fixtures/scoped-plain-checkout'), path.join(__dirname, 'fixtures/plain-checkout')],
        usePackageName: true,
      });
      expect(generators.find(({ registered }) => !registered)?.filePath).toContain('scoped-plain-checkout');
      expect(generators.filter(({ registered }) => registered)).toHaveLength(1);
      expect(store.namespaces()).toEqual(['plain-package:app']);
    });

    it('#lookupSync() derives the namespace from the package folder with usePackageName when the package.json has no name', () => {
      const packagePath = path.join(__dirname, 'fixtures/noname-checkout');
      expect(store.lookupSync({ packagePaths: [packagePath], usePackageName: true }).map(({ namespace }) => namespace)).toEqual([
        'noname-checkout:app',
      ]);
    });

    it('#namespace() uses the lookups of the store, or the default ones', () => {
      const filePath = 'generator-foo/custom/app/index.js';
      expect(store.namespace(filePath)).toBe('foo:custom:app');
      expect(store.namespace(filePath, ['custom'])).toBe('foo:app');
      expect(new Store(undefined, { lookups: ['custom'] }).namespace(filePath)).toBe('foo:app');
    });

    it('#lookupSync() looks up the nested generators with nestedGenerators', () => {
      const nestedPackage = path.join(__dirname, 'fixtures/generator-nested');
      expect(store.lookupSync({ packagePaths: [nestedPackage] }).map(({ namespace }) => namespace)).toEqual(['nested:app']);

      const nested = ['nested:app', 'nested:app:sub', 'nested:server:cache'];
      const generators = store.lookupSync({ packagePaths: [nestedPackage], nestedGenerators: true });
      expect(generators.map(({ namespace }) => namespace).toSorted()).toEqual(nested);
      expect(path.normalize(generators.find(({ namespace }) => namespace === 'nested:app:sub')!.filePath)).toBe(
        path.join(nestedPackage, 'generators/app/generators/sub/index.js'),
      );

      const sharingStore = new Store(undefined, { nestedGenerators: true });
      expect(
        sharingStore
          .lookupSync({ packagePaths: [nestedPackage] })
          .map(({ namespace }) => namespace)
          .toSorted(),
      ).toEqual(nested);
    });

    it('#namespace() removes the folder of the nested generators with nestedGenerators', () => {
      const filePath = 'generator-foo/app/generators/sub/index.js';
      expect(new Store(undefined, { lookups: ['.'] }).namespace(filePath)).toBe('foo:app:generators:sub');
      expect(new Store(undefined, { lookups: ['.'], nestedGenerators: true }).namespace(filePath)).toBe('foo:app:sub');
    });

    it('#lookupSync() customizes the namespace and registers to a scope', async () => {
      store.lookupSync({
        packagePaths: [esmPackage],
        customizeNamespace: ns => ns?.replace('esm:', 'custom:'),
        registerToScope: 'scope',
      });
      expect(store.namespaces()).toEqual(expect.arrayContaining(['@scope/custom:app']));
    });

    it('#lookupSync() keeps only the generators passing the filter, with the path they were found at', () => {
      const generators = store.lookupSync({ packagePaths: [esmPackage], filter: ({ namespace }) => namespace === 'esm:app' });
      expect(generators.map(({ namespace }) => namespace)).toEqual(['esm:app']);
      expect(store.namespaces()).toEqual(['esm:app']);
      // The path as globby found it, with forward slashes on Windows.
      expect(path.normalize(generators[0].filePath)).toBe(path.join(esmPackage, 'generators/app/index.js'));
      expect(generators[0].packagePath).toBe(esmPackage);
    });

    it('#lookupSync() stops at the first generator kept with singleResult', () => {
      const generators = store.lookupSync({
        packagePaths: [esmPackage],
        singleResult: true,
        filter: ({ namespace }) => namespace === 'esm:create',
      });
      expect(generators.map(({ namespace }) => namespace)).toEqual(['esm:create']);
      expect(store.namespaces()).toEqual(['esm:create']);
    });

    it('imports a generator exported as a class, the same for every environment', async () => {
      store.lookupSync({ packagePaths: [esmPackage] });
      const meta = store.getMeta('esm:app')!;
      expect(await meta.importGenerator()).toBe(await meta.importGenerator({ env: {} as any }));
    });

    it('requires the environment to create a generator from a factory, and keeps the result by environment', async () => {
      const created: unknown[] = [];
      store.add(
        { namespace: 'factory:app', resolved: '/factory/path' },
        {
          createGenerator(environment: unknown) {
            created.push(environment);
            return class {};
          },
        },
      );
      const meta = store.getMeta('factory:app')!;
      await expect(async () => meta.importGenerator()).rejects.toThrow(/An environment is required to create the generator factory:app/);

      const environmentA = {} as any;
      const environmentB = {} as any;
      const generatorA = await meta.importGenerator({ env: environmentA });
      expect(await meta.importGenerator({ env: environmentA })).toBe(generatorA);
      expect(await meta.importGenerator({ env: environmentB })).not.toBe(generatorA);
      expect(created).toEqual([environmentA, environmentB]);
    });

    it('#instantiate() uses the environment it is given', async () => {
      store.add({ namespace: 'foo:app', resolved: '/foo/path' }, class {});
      const meta = store.getMeta('foo:app')!;
      await expect(meta.instantiate()).rejects.toThrow(/An environment is required to instantiate the generator foo:app/);

      const instantiated: unknown[] = [];
      const environment = { instantiate: async (generator: unknown, options: unknown) => instantiated.push([generator, options]) } as any;
      await meta.instantiate(['arg'], { option: true }, { env: environment });
      expect(instantiated).toEqual([
        [await meta.importGenerator(), { generatorArgs: ['arg'], generatorOptions: { option: true }, meta: store.getMeta('foo:app') }],
      ]);
    });

    describe('with { env }', () => {
      const createEnvironment = () => {
        const instantiated: unknown[] = [];
        const environment = { instantiated, instantiate: async (generator: unknown) => instantiated.push(generator) } as any;
        return environment;
      };

      it('#getMeta() binds the meta to the environment, once, delegating to the meta of the store', async () => {
        store.add({ namespace: 'foo:app', resolved: '/foo/path' }, class {});
        const environment = createEnvironment();
        const bound = store.getMeta('foo:app', { env: environment })!;
        expect(store.getMeta('foo:app', { env: environment })).toBe(bound);
        expect(store.getMeta('foo:app')).not.toBe(bound);
        expect(bound.namespace).toBe('foo:app');

        await bound.instantiate();
        await bound.instantiateHelp();
        expect(environment.instantiated).toHaveLength(2);

        const other = createEnvironment();
        await bound.instantiate([], {}, { env: other });
        expect(other.instantiated).toHaveLength(1);
      });

      it('#add() returns the meta bound to the environment', async () => {
        const environment = createEnvironment();
        const meta = store.add({ namespace: 'foo:app', resolved: '/foo/path' }, class {}, { env: environment });
        expect(meta).toBe(store.getMeta('foo:app', { env: environment }));
        await meta.instantiate();
        expect(environment.instantiated).toHaveLength(1);
      });

      it('#get() imports the generator in the environment', async () => {
        store.add({ namespace: 'factory:app', resolved: '/factory/path' }, { createGenerator: () => class {} });
        await expect(store.get('factory:app')).rejects.toThrow(/An environment is required/);
        expect(await store.get('factory:app', { env: createEnvironment() })).toBeDefined();
      });

      it('#lookupSync() returns the generators bound to the environment', async () => {
        const environment = createEnvironment();
        const generators = store.lookupSync({ packagePaths: [esmPackage], env: environment });
        await (generators.find(({ namespace }) => namespace === 'esm:app') as any).instantiate();
        expect(environment.instantiated).toHaveLength(1);
      });

      it('#getGeneratorsMeta() is a view of the store bound to the environment', async () => {
        store.add({ namespace: 'foo:app', resolved: '/foo/path' }, class {});
        const environment = createEnvironment();
        const generatorsMeta = store.getGeneratorsMeta({ env: environment });
        expect(generatorsMeta['foo:app']).toBe(store.getMeta('foo:app', { env: environment }));
        expect(store.getGeneratorsMeta()).not.toBe(generatorsMeta);
      });

      it('#clone() copies the store, binding its metas to the environment given', async () => {
        const environmentA = createEnvironment();
        const environmentB = createEnvironment();
        const ownStore = new Store(environmentA, { localOnly: true });
        ownStore.add({ namespace: 'foo:app', resolved: '/foo/path', packagePath: '/foo' }, class {});
        const meta = ownStore.getMeta('foo:app')!;

        const clone = ownStore.clone(environmentB);
        expect(clone.environment).toBe(environmentB);
        expect(clone.lookupOptions).toEqual({ localOnly: true });
        expect(ownStore.clone(environmentB, { lookups: ['custom'] }).lookupOptions).toEqual({ localOnly: true, lookups: ['custom'] });
        expect(clone.namespaces()).toEqual(['foo:app']);
        expect(clone.getPackagesNS()).toEqual(['foo']);
        expect(clone.getPackagesPaths()).toEqual(ownStore.getPackagesPaths());

        const clonedMeta = clone.getMeta('foo:app')!;
        expect(clonedMeta).not.toBe(meta);
        expect(clonedMeta.namespace).toBe('foo:app');
        expect(await clonedMeta.importGenerator()).toBe(await meta.importGenerator());
        await clonedMeta.instantiate();
        await clonedMeta.instantiateHelp();
        await meta.instantiate();
        expect(environmentA.instantiated).toHaveLength(1);
        expect(environmentB.instantiated).toHaveLength(2);
        await clone.getMeta('foo:app', { env: environmentA })!.instantiate();
        expect(environmentA.instantiated).toHaveLength(2);

        clone.add({ namespace: 'bar:app', resolved: '/bar/path' }, class {});
        expect(ownStore.namespaces()).toEqual(['foo:app']);
        expect(ownStore.clone().environment).toBe(environmentA);
      });

      it('#clone() shares no data with the store: what is added to one is not seen by the other', () => {
        const ownStore = new Store(createEnvironment(), { lookups: ['custom'] });
        ownStore.add({ namespace: 'foo:app', resolved: '/foo/path', packagePath: '/foo' }, class {});
        const clone = ownStore.clone(createEnvironment());

        ownStore.add({ namespace: 'original:app', resolved: '/original/path', packagePath: '/original' }, class {});
        ownStore.addPackage('foo', '/foo-original');
        clone.add({ namespace: 'cloned:app', resolved: '/cloned/path', packagePath: '/cloned' }, class {});
        clone.addPackage('foo', '/foo-cloned');

        expect(ownStore.namespaces()).toEqual(['foo:app', 'original:app']);
        expect(clone.namespaces()).toEqual(['foo:app', 'cloned:app']);
        expect(ownStore.getPackagesNS()).toEqual(['foo', 'original']);
        expect(clone.getPackagesNS()).toEqual(['foo', 'cloned']);
        // The package path of a generator added is normalized.
        expect(ownStore.getPackagesPaths()).toEqual({ foo: ['/foo-original', path.join('/foo')], original: [path.join('/original')] });
        expect(clone.getPackagesPaths()).toEqual({ foo: ['/foo-cloned', path.join('/foo')], cloned: [path.join('/cloned')] });

        // Replacing a generator in one does not replace it in the other.
        const { resolved } = clone.getMeta('foo:app')!;
        ownStore.add({ namespace: 'foo:app', resolved: '/foo/replaced' }, class {});
        expect(ownStore.getMeta('foo:app')!.resolved).not.toBe(resolved);
        expect(clone.getMeta('foo:app')!.resolved).toBe(resolved);
        expect(ownStore.lookupOptions).not.toBe(clone.lookupOptions);
      });

      it('returns the meta itself for the environment of the store', () => {
        const environment = createEnvironment();
        const ownStore = new Store(environment);
        ownStore.add({ namespace: 'foo:app', resolved: '/foo/path' }, class {});
        expect(ownStore.getMeta('foo:app', { env: environment })).toBe(ownStore.getMeta('foo:app'));
        expect(ownStore.getGeneratorsMeta({ env: environment })).toBe(ownStore.getGeneratorsMeta());
      });
    });
  });
});

describe('Store sibling modules', () => {
  const siblingPackage = path.join(__dirname, 'fixtures/generator-sibling');

  beforeEach(() => {
    delete (globalThis as any).siblingGeneratorLoaded;
  });

  it('requires a module next to the generator module, without loading the generator', () => {
    const store = new Store();
    store.lookupSync({ packagePaths: [siblingPackage] });
    const command = store.getMeta('sibling:app')!.requireSibling!('command') as any;
    expect(command.default).toEqual({ options: { foo: { type: Boolean } } });
    expect((globalThis as any).siblingGeneratorLoaded).toBeUndefined();
  });

  it('gives undefined for a module that is not next to the generator module, without loading the generator', async () => {
    const store = new Store();
    store.lookupSync({ packagePaths: [siblingPackage] });
    expect(store.getMeta('sibling:other')!.requireSibling!('command')).toBeUndefined();
    expect(await store.getMeta('sibling:other')!.importSibling!('command')).toBeUndefined();
    expect(store.getMeta('sibling:app')!.requireSibling!('missing')).toBeUndefined();
  });

  it('imports a module that can not be required', async () => {
    const store = new Store();
    store.lookupSync({ packagePaths: [siblingPackage] });
    const meta = store.getMeta('sibling:async')!;
    expect(() => meta.requireSibling!('command')).toThrow();
    expect(((await meta.importSibling!('command')) as any).default).toEqual({ options: { async: { type: Boolean } } });
  });

  it('uses the extension of the generator module only', () => {
    const store = new Store();
    store.lookupSync({ packagePaths: [siblingPackage] });
    // other/command.mjs is next to other/index.js.
    expect(store.getMeta('sibling:other')!.requireSibling!('command')).toBeUndefined();
  });

  it('gives no sibling function to a meta without a resolved file path', () => {
    const store = new Store();
    store.add({ namespace: 'stub:app' }, class {});
    expect(store.getMeta('stub:app')!.requireSibling).toBeUndefined();
    expect(store.getMeta('stub:app')!.importSibling).toBeUndefined();
  });

  it('keeps the functions in a clone and a bound meta', () => {
    const store = new Store();
    store.lookupSync({ packagePaths: [siblingPackage] });
    const environment = {} as any;
    expect((store.clone().getMeta('sibling:app')!.requireSibling!('command') as any).default).toBeDefined();
    expect((store.getMeta('sibling:app', { env: environment })!.requireSibling!('command') as any).default).toBeDefined();
  });

  it('gives the functions to the generators found by a lookup', () => {
    const store = new Store();
    const generators = store.lookupSync({ packagePaths: [siblingPackage] });
    const app = generators.find(({ namespace }) => namespace === 'sibling:app') as any;
    expect(app.requireSibling('command').default).toBeDefined();
  });
});

describe('store export', () => {
  it('exports the store alone, as its default and as Store', async () => {
    const storeExport = await import('../src/store/public.ts');
    expect(storeExport.Store).toBe(Store);
    expect(storeExport.default).toBe(Store);
  });
});
