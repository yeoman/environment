/* eslint-disable unicorn/no-await-expression-member */
import events from 'node:events';
import fs from 'node:fs';
import path, { dirname, join } from 'node:path';
import process from 'node:process';
import util from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { after, afterEach, before, beforeEach, describe, exnode, expect, it } from 'expect-node';
import { QueuedAdapter } from '@yeoman/adapter';
import { TestAdapter } from '@yeoman/adapter/testing';
import { create as createMemFs } from 'mem-fs';
import type { BaseGeneratorConstructor, GeneratorFeatures, GeneratorOptions } from '@yeoman/types';
import type YeomanGenerator from '@yeoman-environment/generator-tests/generator-v8';
import Environment, { createEnv as createEnvironment } from '../src/index.ts';
import helpers from './helpers.ts';
import { resolveModulePath } from '../src/environment/resolve.ts';
import { allVersions, generator4, importGenerator, isGreaterThan6, isLegacyVersion } from './generators/generator-versions.ts';

const require = createRequire(import.meta.url);

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const ENVIRONMENT_VERSION = require('../package.json').version;
const GROUPED_QUEUE_VERSION = require('grouped-queue/package.json').version;

for (const generatorVersion of allVersions) {
  const Generator = await importGenerator(generatorVersion);
  type GeneratorMockStub = ReturnType<typeof exnode.fn>;

  describe(`Environment with ${generatorVersion}`, () => {
    let mockedDefault: GeneratorMockStub;
    let MockedGenerator: BaseGeneratorConstructor;
    let env: Environment;
    let expected: string;
    let registeredGenerator: BaseGeneratorConstructor;
    let stubGenerator: BaseGeneratorConstructor;
    let writingStubGenerator: BaseGeneratorConstructor;
    let promiseFailingStubGenerator: BaseGeneratorConstructor;
    let eventFailingStubGenerator: BaseGeneratorConstructor;
    let runMethod: ReturnType<typeof exnode.spyOn>;
    let postConstruct: ReturnType<typeof exnode.spyOn>;
    let capturedArgs: [string[] | string, Record<string, unknown>] | undefined;
    let simplePath: string;
    let extendPath: string;
    let simpleDummy: ReturnType<typeof exnode.fn>;
    let resolvedDummy: ReturnType<typeof exnode.fn>;
    let completeDummy: BaseGeneratorConstructor;
    let generatorPath: string;
    let generator: unknown;

    beforeEach(async function () {
      env = new Environment({
        skipInstall: true,
        sharedOptions: { sharedConstructorData: {} } as any,
      });

      MockedGenerator = class MockedGenerator extends Generator {};
      mockedDefault = exnode.fn();
      MockedGenerator.prototype.mockedDefault = mockedDefault;
    });

    afterEach(function () {
      env.removeAllListeners();
    });

    it('is an instance of EventEmitter', () => {
      expect(new Environment() instanceof events.EventEmitter).toBeTruthy();
    });

    describe('constructor', () => {
      it('take options parameter', () => {
        const options = { foo: 'bar' } as any;
        expect(new Environment(options).options).toMatchObject(options);
      });

      it('instantiates a QueuedAdapter if none provided', async function () {
        expect(env.adapter instanceof QueuedAdapter).toBeTruthy();
      });

      it('uses the provided object as adapter if any', () => {
        const dummyAdapter = {} as TestAdapter;
        const environment = new Environment({ adapter: dummyAdapter });
        expect(environment.adapter).toEqual(dummyAdapter);
      });

      it('instantiates a mem-fs instance', async function () {
        expect(env.sharedFs).toBeTruthy();
      });
    });

    describe('#getVersion()', () => {
      it('output the version number', async function () {
        const version = env.getVersion();
        expect(version).toBeTruthy();
        expect(version).toEqual(ENVIRONMENT_VERSION);
      });

      it('output the grouped-queue version number', async function () {
        const version = env.getVersion('grouped-queue');
        expect(version).toBeTruthy();
        expect(version).toEqual(GROUPED_QUEUE_VERSION);
      });
    });

    describe('#help()', () => {
      beforeEach(async function () {
        await env.register(path.join(__dirname, 'fixtures/generator-simple'));
        await env.register(path.join(__dirname, 'fixtures/generator-extend/support'));

        expected = fs.readFileSync(path.join(__dirname, 'fixtures/help.txt'), 'utf8').trim();

        // Lazy "update the help fixtures because something changed" statement
        // fs.writeFileSync(path.join(__dirname, 'fixtures/help.txt'), env.help().trim());
      });

      it('output the general help', async function () {
        expect(env.help().trim().replaceAll('\r\n', '\n')).toEqual(expected.replaceAll('\r\n', '\n'));
      });

      it('output the help with a custom bin name', async function () {
        expected = expected.replace('Usage: init', 'Usage: gg');
        expect(env.help('gg').trim().replaceAll('\r\n', '\n')).toEqual(expected.replaceAll('\r\n', '\n'));
      });
    });

    describe('#create()', () => {
      beforeEach(async function () {
        class NewGenerator extends Generator {}
        registeredGenerator = NewGenerator;
        env.register(registeredGenerator, { namespace: 'stub' });
        env.register(registeredGenerator, { namespace: 'stub:foo:bar' });
        env.register(registeredGenerator, { namespace: '@scope/stub' });
      });

      it('instantiate a generator', async function () {
        this.timeout(10_000);
        expect((await env.create('stub')) instanceof registeredGenerator).toBeTruthy();
      });

      it('instantiate a scoped generator', async function () {
        expect((await env.create('@scope/stub')) instanceof registeredGenerator).toBeTruthy();
      });

      describe('metas of one module', () => {
        class SharedGenerator {
          options: any;
          constructor(_arguments: string[], options: any) {
            this.options = options;
          }
        }

        beforeEach(async () => {
          env.register(SharedGenerator as any, { namespace: 'first:app', resolved: 'first/app/index.js', packagePath: 'first' });
          env.register(SharedGenerator as any, { namespace: 'second:app', resolved: 'second/app/index.js', packagePath: 'second' });
          // The class keeps the last meta imported.
          await env.get('first:app');
          await env.get('second:app');
        });

        it('instantiates each generator with the meta it was found by', async () => {
          const first = (await env.create('first:app')) as any;
          expect(first.options.namespace).toBe('first:app');
          expect(first.options.resolved).toBe(path.normalize('first/app/index.js'));
          expect(first.options._meta.packagePath).toBe('first');
          const second = (await env.create('second:app')) as any;
          expect(second.options.namespace).toBe('second:app');
          expect(second.options._meta.packagePath).toBe('second');
        });

        it('instantiates each generator with its meta by the meta instantiate', async () => {
          const first = (await env.getGeneratorMeta('first:app')!.instantiate()) as any;
          expect(first.options.namespace).toBe('first:app');
          expect(first.options._meta.packagePath).toBe('first');
        });

        it('instantiates the generator an alias resolves to with its meta', async () => {
          env.alias(/^alias:(.*)$/, 'first:$1');
          const generator = (await env.create('alias:app')) as any;
          expect(generator.options.namespace).toBe('first:app');
          expect(generator.options.namespaceId).toBe('first:app');
          expect(generator.options._meta.packagePath).toBe('first');
        });

        it('instantiates a class that is not registered with the namespace and the path of the options', async () => {
          const generator = (await env.instantiate(
            SharedGenerator as any,
            {
              generatorOptions: {},
              namespace: 'other:app',
              resolved: 'other/app/index.js',
            } as any,
          )) as any;
          expect(generator.options.namespace).toBe('other:app');
          expect(generator.options.resolved).toBe('other/app/index.js');
        });
      });

      describe('namespaceId option', () => {
        class OptionsGenerator {
          options: any;
          constructor(_arguments: string[], options: any) {
            this.options = options;
          }
        }

        beforeEach(() => {
          env.register(OptionsGenerator as any, { namespace: 'dummy:namespace' });
        });

        it('passes the namespace with the instance id as namespaceId, the namespace option keeps the one of the generator', async () => {
          const one = (await env.create('dummy:namespace#one')) as any;
          const two = (await env.create('dummy:namespace#two', { generatorOptions: { foo: 'bar' } as any })) as any;
          expect(one.options.namespaceId).toBe('dummy:namespace#one');
          expect(one.options.namespace).toBe('dummy:namespace');
          expect(two.options.namespaceId).toBe('dummy:namespace#two');
          expect(two.options.foo).toBe('bar');
          expect(two._environmentOptions.namespaceId).toBe('dummy:namespace#two');
        });

        it('passes the methods and flags of the namespace in namespaceId', async () => {
          const generator = (await env.create('dummy:namespace#one+writing+end?')) as any;
          expect(generator.options.namespaceId).toBe('dummy:namespace#one+writing+end?');
          expect(generator.options.namespace).toBe('dummy:namespace');
        });

        it('passes the namespace as namespaceId without an instance id', async () => {
          expect(((await env.create('dummy:namespace')) as any).options.namespaceId).toBe('dummy:namespace');
        });

        it('passes the namespace of the generator with the instance id for an alias', async () => {
          env.alias(/^aliased:(.*)$/, 'dummy:$1');
          expect(((await env.create('aliased:namespace#one')) as any).options.namespaceId).toBe('dummy:namespace#one');
          expect(((await env.create('aliased:namespace#one+writing?')) as any).options.namespaceId).toBe('dummy:namespace#one+writing?');
        });

        it('keeps the arguments and options given in the legacy forms', async () => {
          // @ts-expect-error legacy behavior
          const generator = (await env.create('dummy:namespace#one', ['arg'], { foo: 'bar' })) as any;
          expect(generator.options).toMatchObject({ namespaceId: 'dummy:namespace#one', foo: 'bar' });
        });

        it('does not pass namespaceId for a generator class', async () => {
          expect(((await env.create(OptionsGenerator as any)) as any).options).not.toHaveProperty('namespaceId');
        });
      });

      it('pass args parameter', async function () {
        const arguments_ = ['foo', 'bar'];
        // @ts-expect-error legacy behavior
        const generator = await env.create<YeomanGenerator>('stub', arguments_);
        expect(generator.arguments).toEqual(arguments_);
      });

      it('pass options parameter', async function () {
        const arguments_: string[] = [];
        const options = { foo: 'bar' };
        // @ts-expect-error legacy behavior
        const generator = await env.create<YeomanGenerator>('stub', arguments_, options);
        // @ts-expect-error test options parameter
        expect(generator.options.foo).toEqual('bar');
      });

      it('pass options.arguments', async function () {
        const arguments_ = ['foo', 'bar'];
        // @ts-expect-error legacy behavior
        const generator = await env.create<YeomanGenerator>('stub', { arguments: arguments_ });
        expect(generator.arguments).toEqual(arguments_);
      });

      it('pass options.arguments as string', async function () {
        const arguments_ = 'foo bar';
        // @ts-expect-error legacy behavior
        const generator = await env.create<YeomanGenerator>('stub', { arguments: arguments_ });
        expect(generator.arguments).toEqual(arguments_.split(' '));
      });

      it('pass options.args (as `arguments` alias)', async function () {
        const arguments_ = ['foo', 'bar'];
        // @ts-expect-error legacy behavior
        const generator = await env.create<YeomanGenerator>('stub', { args: arguments_ });
        expect(generator.arguments).toEqual(arguments_);
      });

      it('prefer options.arguments over options.args', async function () {
        const arguments1 = ['yo', 'unicorn'];
        const arguments_ = ['foo', 'bar'];
        // @ts-expect-error legacy behavior
        const generator = await env.create<YeomanGenerator>('stub', { arguments: arguments1, args: arguments_ });
        expect(generator.arguments).toEqual(arguments1);
      });

      // Outdated test.
      it.skip('default arguments to `env.arguments`', async function () {
        const arguments_ = ['foo', 'bar'];
        // @ts-expect-error legacy behavior
        env.arguments = arguments_;
        const generator = await env.create<YeomanGenerator>('stub');
        expect(generator.arguments).not.toBe(arguments_);
      });

      it('pass options.options', async function () {
        const options = { foo: 'bar' };
        // @ts-expect-error legacy behavior
        const generator = await env.create<YeomanGenerator>('stub', { options });
        // @ts-expect-error untyped
        expect(generator.options.foo).toEqual('bar');
      });

      it('spread sharedOptions', async function () {
        const options = { foo: 'bar' };
        // @ts-expect-error legacy behavior
        const generator = await env.create<YeomanGenerator>('stub', { options });
        const generator2 = await env.create<YeomanGenerator>('stub');
        // @ts-expect-error untyped
        expect(generator.options.foo).toEqual('bar');
        // @ts-expect-error untyped
        expect(generator.options.sharedData).toEqual(generator2.options.sharedData);

        // @ts-expect-error untyped
        generator.options.sharedData.foo = 'bar';
        // @ts-expect-error untyped
        expect(generator2.options.sharedData.foo).toEqual('bar');

        // @ts-expect-error untyped
        expect(generator.options.sharedConstructorData).toEqual(generator2.options.sharedConstructorData);
        // @ts-expect-error untyped
        generator.options.sharedConstructorData.bar = 'foo';
        // @ts-expect-error untyped
        expect(generator2.options.sharedConstructorData.bar).toEqual('foo');
      });

      it('throws if Generator is not registered', async function () {
        expect(() => env.create('i:do:not:exist')).toThrow();
      });

      for (const generatorPath of [
        './does/not/exist.js',
        '../does/not/exist.js',
        'does/not/exist.js',
        path.resolve('does/not/exist.js'),
        'C:\\does\\not\\exist.js',
      ]) {
        it(`throws that no generator is found at ${generatorPath}`, async function () {
          expect(() => env.create(generatorPath)).toThrow(
            `No generator found at "${generatorPath}": it is not a namespace, nor the path of a generator.`,
          );
        });
      }

      it('throws that no generator is found at a path that exists without a generator', async function () {
        const result = await helpers.prepareTemporaryDir().withFiles({ 'README.md': 'Not a generator' }).commitFiles().run();
        try {
          expect(() => env.create(result.cwd)).toThrow(`No generator found at "${result.cwd}"`);
        } finally {
          result.cleanup();
        }
      });

      for (const invalid of ['MyGen', 'foo bar']) {
        it(`throws that no generator is found at ${invalid}`, async function () {
          expect(() => env.create(invalid)).toThrow(`No generator found at "${invalid}"`);
        });
      }

      it('add the env as property on the generator', async function () {
        expect((await env.create('stub')).env).toEqual(env);
      });

      it('add the Generator resolved path on the options', async function () {
        expect((await env.create('stub')).options.resolved).toEqual((await env.get('stub'))!.resolved);
      });

      it('adds the namespace on the options', async function () {
        expect((await env.create('stub')).options.namespace).toEqual('stub');
      });

      it('adds the namespace as called on the options', async function () {
        expect((await env.create('stub:foo:bar')).options.namespace).toEqual('stub:foo:bar');
      });

      it('adds the namespace from a module generator on the options', async function () {
        await env.register(path.join(__dirname, './fixtures/generator-module/generators/app'), { namespace: 'fixtures:generator-module' });
        expect((await env.create('fixtures:generator-module')).options.namespace).toEqual('fixtures:generator-module');
      });

      it('adds the Generator resolved path from a module generator on the options', async function () {
        await env.register(path.join(__dirname, './fixtures/generator-module/generators/app'), { namespace: 'fixtures:generator-module' });
        expect((await env.create('fixtures:generator-module')).options.resolved).toEqual(
          (await env.get('fixtures:generator-module'))!.resolved,
        );
      });
    });

    describe('#composeWith()', () => {
      beforeEach(async function () {
        class NewGenerator extends Generator {
          constructor(arguments_?: string[], options?: GeneratorOptions, features?: GeneratorFeatures) {
            super(arguments_, options, { uniqueBy: options?.namespace, ...features });
          }

          aTask() {}
        }
        registeredGenerator = NewGenerator;
        env.register(registeredGenerator, { namespace: 'stub' });
        env.register(registeredGenerator, { namespace: 'stub:foo:bar' });
        env.register(registeredGenerator, { namespace: '@scope/stub' });
      });

      it('should instantiate a generator', async function () {
        expect((await env.composeWith('stub')) instanceof registeredGenerator).toBeTruthy();
      });

      it('should instantiate a genarator and set _meta', async function () {
        expect((await env.composeWith('stub'))._meta).toBeTruthy();
      });

      it('should pass _meta as option', async function () {
        const generator = await env.composeWith('stub');
        expect(generator.options._meta).toBe(generator._meta);
        expect(generator.options._meta!.namespace).toBe('stub');
      });

      it('should not override _meta set by the generator from options', async function () {
        class MetaGenerator extends Generator {
          _meta: any;

          constructor(arguments_?: string[], options?: GeneratorOptions, features?: GeneratorFeatures) {
            super(arguments_, options, features);
            this._meta = { ...options!._meta, fromConstructor: true };
          }
        }
        env.register(MetaGenerator, { namespace: 'stub:meta' });
        const generator = await env.composeWith<MetaGenerator>('stub:meta');
        expect(generator._meta.fromConstructor).toBe(true);
        expect(generator._meta.namespace).toBe('stub:meta');
      });

      it('should schedule generator queue', async function () {
        env.queueTask = exnode.fn();
        await env.composeWith('stub');
        expect(env.queueTask).toHaveBeenCalledTimes(1);
        expect((env.queueTask as any).mock.calls[0][0]).toBe('environment:run');
      });

      describe('passing false schedule parameter', () => {
        it('should not schedule generator', async function () {
          env.queueTask = exnode.fn();
          await env.composeWith('stub', { generatorArgs: [], schedule: false });
          if (isGreaterThan6(generatorVersion)) {
            expect(env.queueTask).toHaveBeenCalledTimes(1);
            expect((env.queueTask as any).mock.calls[0][0]).not.toBe('environment:run');
          } else {
            expect(env.queueTask).not.toHaveBeenCalled();
          }
        });
      });
      describe('passing function schedule parameter', () => {
        it('returning false should not schedule generator', async function () {
          env.queueTask = exnode.fn();
          await env.composeWith('stub', { generatorArgs: [], schedule: () => false });
          if (isGreaterThan6(generatorVersion)) {
            expect(env.queueTask).toHaveBeenCalledTimes(1);
            expect((env.queueTask as any).mock.calls[0][0]).not.toBe('environment:run');
          } else {
            expect(env.queueTask).not.toHaveBeenCalled();
          }
        });
      });

      describe('with the legacy signatures', () => {
        let captured: [string[], Record<string, unknown>] | undefined;

        beforeEach(function () {
          captured = undefined;
          env.register(
            class extends Generator {
              constructor(arguments_?: string[], options?: GeneratorOptions) {
                super(arguments_, options);
                captured = [arguments_!, options!];
              }

              aTask() {}
            },
            { namespace: 'legacy:compose' },
          );
        });

        it('should pass the options', async function () {
          // @ts-expect-error legacy signature
          await env.composeWith('legacy:compose', { foo: 'bar' });
          expect(captured?.[1].foo).toBe('bar');
        });

        it('should pass the arguments', async function () {
          // @ts-expect-error legacy signature
          await env.composeWith('legacy:compose', ['an-argument']);
          expect(captured?.[0]).toEqual(['an-argument']);
        });

        it('should pass the arguments and the options', async function () {
          // @ts-expect-error legacy signature
          await env.composeWith('legacy:compose', ['an-argument'], { foo: 'bar' });
          expect(captured?.[0]).toEqual(['an-argument']);
          expect(captured?.[1].foo).toBe('bar');
        });
      });

      it('should emit a compose event', function (done) {
        env.once('compose', (namespace, generator) => {
          expect(namespace === 'stub').toBeTruthy();
          expect(generator instanceof registeredGenerator).toBeTruthy();
          done();
        });
        env.composeWith('stub');
      });

      it('should emit a compose namespace event with scoped generators', function (done) {
        env.once('compose:@scope/stub', generator => {
          expect(generator instanceof registeredGenerator).toBeTruthy();
          done();
        });
        env.composeWith('@scope/stub');
      });

      it('should emit a compose namespace event', function (done) {
        env.once('compose:stub', generator => {
          expect(generator instanceof registeredGenerator).toBeTruthy();
          done();
        });
        env.composeWith('stub');
      });

      describe('when the generator should be a singleton and is already composed', () => {
        let composed: unknown;
        beforeEach(function (done) {
          if (isLegacyVersion(generatorVersion)) {
            this.skip();
            return;
          }

          env.once('compose', (namespace, generator) => {
            expect(namespace === 'stub').toBeTruthy();
            expect(generator instanceof registeredGenerator).toBeTruthy();
            composed = generator;
            done();
          });
          env.composeWith('stub');
        });

        it('should not emit events', async function () {
          env.once('compose', () => {
            throw new Error('should not happen');
          });
          env.once('compose:stub', () => {
            throw new Error('should not happen');
          });
          await env.composeWith('stub');
        });

        it('should return already composed instance', async function () {
          expect(composed).toBe(await env.composeWith('stub'));
        });
      });

      describe('when a generator unique by its namespace is composed again', () => {
        // An existing folder: the generator creates its root.
        const otherRoot = path.join(__dirname, 'fixtures');
        const composeOptionsAt = (destinationRoot: string) => ({ generatorOptions: { destinationRoot } }) as any;
        let constructed: number;

        beforeEach(function () {
          if (isLegacyVersion(generatorVersion)) {
            this.skip();
            return;
          }

          constructed = 0;
          const createCountedGenerator = (features?: GeneratorFeatures, movedTo?: string) =>
            class extends Generator {
              constructor(arguments_?: string[], options?: GeneratorOptions) {
                // A generator may move to another root in its constructor.
                super(arguments_, movedTo ? { ...options!, destinationRoot: movedTo } : options, {
                  uniqueBy: options?.namespace,
                  ...features,
                });
                constructed++;
              }

              aTask() {}
            };
          env.register(createCountedGenerator(), { namespace: 'counted' });
          env.register(createCountedGenerator({ uniqueGlobally: true }), { namespace: 'counted:global' });
          env.register(createCountedGenerator({}, otherRoot), { namespace: 'counted:moved' });
          // Unique by the namespace of another generator, which is not unique.
          env.register(createCountedGenerator({ uniqueBy: 'counted:target' }), { namespace: 'counted:impostor' });
          env.register(createCountedGenerator({ uniqueBy: undefined }), { namespace: 'counted:target' });
        });

        it('should not create it again for the same root', async function () {
          const composed = await env.composeWith('counted');
          expect(await env.composeWith('counted', composeOptionsAt(env.cwd))).toBe(composed);
          expect(constructed).toBe(1);
        });

        it('should create it once for each root', async function () {
          const composed = await env.composeWith('counted');
          const composedInOtherRoot = await env.composeWith('counted', composeOptionsAt(otherRoot));
          expect(composedInOtherRoot).not.toBe(composed);
          expect(await env.composeWith('counted', composeOptionsAt(otherRoot))).toBe(composedInOtherRoot);
          expect(constructed).toBe(2);
        });

        it('should not create it again for another root when it is unique globally', async function () {
          const composed = await env.composeWith('counted:global');
          expect(await env.composeWith('counted:global', composeOptionsAt(otherRoot))).toBe(composed);
          expect(constructed).toBe(1);
        });

        it('should find it at the root its constructor moved it to', async function () {
          const composed = await env.composeWith('counted:moved');
          expect(composed.destinationRoot()).toBe(otherRoot);
          expect(await env.composeWith('counted:moved', composeOptionsAt(otherRoot))).toBe(composed);
          expect(constructed).toBe(1);
        });

        it('should not return a generator of another namespace unique by this one', async function () {
          const impostor = await env.composeWith('counted:impostor');
          const composed = await env.composeWith('counted:target');
          expect(composed).not.toBe(impostor);
          expect(composed.options.namespace).toBe('counted:target');
          expect(constructed).toBe(2);
        });

        it('should create it again for the help', async function () {
          await env.composeWith('counted');
          await env.composeWith('counted', { generatorOptions: { help: true } });
          expect(constructed).toBe(2);
        });
      });
    });

    describe('#run()', () => {
      beforeEach(async function () {
        capturedArgs = undefined;

        stubGenerator = class extends Generator {
          constructor(arguments_?: string[], options?: GeneratorOptions) {
            super(arguments_, options);
            capturedArgs = [arguments_!, options!];
          }

          exec() {}
        };

        writingStubGenerator = class extends Generator {
          constructor(arguments_?: string[], options?: GeneratorOptions) {
            super(arguments_, options);
            capturedArgs = [arguments_!, options!];
          }

          writing() {
            this.fs.write('foo.js', 'foo');
          }
        };

        promiseFailingStubGenerator = class extends Generator {
          install() {
            return Promise.reject(new Error('some error'));
          }
        };

        eventFailingStubGenerator = class extends Generator {
          install() {
            return this.emit('error', new Error('some error'));
          }
        };

        const runName = isLegacyVersion(generatorVersion) ? 'run' : 'queueTasks';
        runMethod = exnode.spyOn(Generator.prototype as any, runName as any);
        env.register(stubGenerator, { namespace: 'stub:run' });
        env.register(writingStubGenerator, { namespace: 'writingstub:run' });
        env.register(promiseFailingStubGenerator, { namespace: 'promisefailingstub:run' });
        env.register(eventFailingStubGenerator, { namespace: 'eventfailingstub:run' });
        await env.register(path.join(__dirname, './fixtures', 'generator-no-constructor', 'generators', 'app'));
      });

      afterEach(function () {
        runMethod.mockRestore();
      });

      it('runs a registered generator', async function () {
        return env.run(['stub:run']).then(() => {
          expect(runMethod).toHaveBeenCalledTimes(1);
        });
      });

      describe('using relative paths', () => {
        let oldCwd: string;
        before(() => {
          oldCwd = process.cwd();
          process.chdir(__dirname);
        });
        after(() => {
          process.chdir(oldCwd);
        });
        it('runs a generator', async function () {
          return env.run(['./fixtures/generator-esm/generators/app/index.js']);
        });
      });

      it('runs a registered writing generator with bail option', async function () {
        if (isLegacyVersion(generatorVersion)) {
          this.skip();
        }

        return env
          .run(['writingstub:run'], { bail: true })
          .then(() => {
            throw new Error('should not happen');
          })
          .catch(error => {
            expect(error.message).toEqual('Process aborted by conflict: foo.js');
          });
      });

      it('pass args and options to the runned generator', async function () {
        const arguments_ = ['stub:run', 'module'];
        const options = { skipInstall: true };
        return env.run(arguments_, options).then(() => {
          expect(runMethod).toHaveBeenCalledTimes(1);
          expect(capturedArgs![0]).toEqual(['module']);
          expect(capturedArgs![1].skipInstall).toEqual(true);
        });
      });

      it('passes the record option on to the conflicter', async function () {
        await env.run(['stub:run'], { record: { contents: true } });
        expect(env.conflicterOptions?.record).toEqual({ contents: true });
      });

      it('passes the record option of the environment on to the conflicter', async function () {
        env.options.record = true;
        await env.run(['stub:run']);
        expect(env.conflicterOptions?.record).toBe(true);
      });

      it('can take string as args', async function () {
        const arguments_ = 'stub:run module';
        return env.run(arguments_).then(() => {
          expect(runMethod).toHaveBeenCalledTimes(1);
          expect(capturedArgs![0]).toEqual(['module']);
        });
      });

      it('cannot take no arguments', async function () {
        return env.run().then(
          () => {
            throw new Error('not supposed to happen');
          },
          error => {
            expect(runMethod).not.toHaveBeenCalled();
            expect(error.message.includes('Must provide at least one argument, the generator namespace to invoke.')).toBeTruthy();
          },
        );
      });

      it('launch error if generator is not found', async function () {
        return env.run('some:unknown:generator').then(
          () => {
            throw new Error('Assertion failed');
          },
          error => {
            expect(error.message).toMatch('“generator-some”');
          },
        );
      });

      it("launch error if generator doesn't have a constructor", async function () {
        return env.run('no-constructor:app').then(
          () => {
            throw new Error('Should throw');
          },
          error => {
            expect(error.message).toMatch('provide a constructor');
          },
        );
      });

      it('generator error event emits error event when no callback passed', function (done) {
        env.on('error', error => {
          expect(runMethod).toHaveBeenCalledTimes(1);
          expect(error instanceof Error).toBeTruthy();
          expect(error.message).toEqual('some error');
          done();
        });
        const generator = env.create<YeomanGenerator>('eventfailingstub:run') as unknown as YeomanGenerator;
        expect(generator.listenerCount('error')).toEqual(0);
        env.runGenerator(generator).catch(() => {});
      });

      // yeoman-generator 4 leaves the rejection of a failing task unhandled after the environment emits the error, which
      // node:test reports as an unhandled rejection of the test file.
      it.skipIf(generatorVersion === generator4)('generator failing task emits error', function (done) {
        env.on('error', error => {
          expect(runMethod).toHaveBeenCalledTimes(1);
          expect(error instanceof Error).toBeTruthy();
          expect(error.message).toEqual('some error');
          done();
        });
        const generator = env.create<YeomanGenerator>('promisefailingstub:run') as unknown as YeomanGenerator;
        expect(generator.listenerCount('error')).toEqual(0);
        env.runGenerator(generator).catch(() => {});
      });

      it('returns the generator', async function () {
        const runReturnValue = env.run('stub:run');
        expect(runReturnValue instanceof Promise).toBeTruthy();
      });

      it('rejects with the resolved path of a relative path without a generator', async function () {
        await expect(env.run('./does/not/exist.js')).rejects.toThrow(`No generator found at "${path.resolve('does/not/exist.js')}"`);
      });

      it('resolves a relative path from the cwd of the environment', async function () {
        const environment = new Environment({ cwd: path.join(__dirname, 'fixtures') });
        await expect(environment.run('./does/not/exist.js')).rejects.toThrow(
          `No generator found at "${path.join(__dirname, 'fixtures/does/not/exist.js')}"`,
        );
      });

      it('correctly rejects promise on generator not found error', function (done) {
        env.run('@dummyscope/package').catch(() => {
          done();
        });
      });

      it('correctly rejects promise on missing args error', function (done) {
        env.run().catch(() => {
          done();
        });
      });

      it('correctly append scope in generator hint', async function () {
        return env.run('@dummyscope/package').then(
          () => {
            throw new Error('Should throw');
          },
          error => {
            expect(error.message.includes('@dummyscope/generator-package')).toBeTruthy();
          },
        );
      });

      it('runs a module generator', async function () {
        await env.register(path.join(__dirname, './fixtures/generator-module/generators/app'), { namespace: 'fixtures:generator-module' });
        return env.run('fixtures:generator-module');
      });
    });

    describe('#getGeneratorMeta{}', () => {
      it('importGenerator should return a class', async function () {
        env.register(path.join(__dirname, './fixtures/generator-module/generators/app'), { namespace: 'fixtures:generator-module' });
        const meta = env.getGeneratorMeta('fixtures:generator-module')!;
        expect(typeof (await meta.importGenerator())).toEqual('function');
      });
      it('importModule should return the generator module', async function () {
        env.register(path.join(__dirname, './fixtures/generator-module/generators/app'), { namespace: 'fixtures:generator-module' });
        const meta = env.getGeneratorMeta('fixtures:generator-module')!;
        const Generator = await meta.importGenerator();
        const module = (await meta.importModule!()) as any;
        expect(Generator).toBe(module.default);
      });
      it('intantiate should return an instance', async function () {
        env.register(path.join(__dirname, './fixtures/generator-module/generators/app'), { namespace: 'fixtures:generator-module' });
        const meta = env.getGeneratorMeta('fixtures:generator-module')!;
        const Generator = await meta.importGenerator();
        const generator = await meta.instantiate();
        expect(generator instanceof Generator).toBeTruthy();
      });
      it('intantiateHelp should return an instance with help option', async function () {
        env.register(path.join(__dirname, './fixtures/generator-module/generators/app'), { namespace: 'fixtures:generator-module' });
        const meta = env.getGeneratorMeta('fixtures:generator-module')!;
        const generator = await meta.instantiateHelp();
        expect(generator.options.help).toBe(true);
      });
    });

    describe('#run() a ts generator', () => {
      beforeEach(async function () {
        await env.register(path.join(__dirname, './fixtures/generator-ts/generators/app/index.ts'), { namespace: 'ts:app' });
        runMethod = exnode.spyOn((await env.get('ts:app'))!.prototype as any, 'exec' as any);
      });

      afterEach(function () {
        runMethod.mockRestore();
      });

      it('runs a registered generator', async function () {
        return env.run(['ts:app']).then(() => {
          expect(runMethod).toHaveBeenCalledTimes(1);
        });
      });
    });

    describe('#run() a cjs generator', () => {
      beforeEach(async function () {
        await env.register(path.join(__dirname, './fixtures/generator-common-js/generators/cjs/index.cjs'), { namespace: 'common-js:cjs' });
        const Generator = (await env.get('common-js:cjs'))!;
        runMethod = exnode.spyOn(Generator.prototype as any, 'default' as any);
        postConstruct = exnode.spyOn(Generator.prototype as any, '_postConstruct' as any);
      });

      afterEach(function () {
        runMethod.mockRestore();
        postConstruct.mockRestore();
      });

      it('runs a registered generator', async function () {
        await env.run(['common-js:cjs']);
        expect(runMethod).toHaveBeenCalledTimes(1);
      });
      it('calls generator _postConstruct method', async function () {
        return env.run(['common-js:cjs']).then(() => {
          expect(postConstruct).toHaveBeenCalledTimes(1);
        });
      });
      it('should not call generator _postConstruct method with help option', async function () {
        return env.run(['common-js:cjs'], { help: true }).then(() => {
          expect(postConstruct).not.toHaveBeenCalled();
        });
      });
    });

    describe('#run() an esm generator', () => {
      describe('with js extension', () => {
        beforeEach(async function () {
          await env.register(path.join(__dirname, './fixtures/generator-esm/generators/app/index.js'), { namespace: 'esm:app' });
          const esmClass = (await env.get('esm:app'))!;
          runMethod = exnode.spyOn(esmClass.prototype as any, 'default' as any);
          postConstruct = exnode.spyOn(esmClass.prototype as any, '_postConstruct' as any);
        });

        afterEach(function () {
          runMethod.mockRestore();
          postConstruct.mockRestore();
        });

        it('runs a registered generator', async function () {
          return env.run(['esm:app']).then(() => {
            expect(runMethod).toHaveBeenCalledTimes(1);
          });
        });
        it('calls generator _postConstruct method', async function () {
          return env.run(['esm:app']).then(() => {
            expect(postConstruct).toHaveBeenCalledTimes(1);
          });
        });
        it('should not call generator _postConstruct method with help option', async function () {
          return env.run(['esm:app'], { help: true }).then(() => {
            expect(postConstruct).not.toHaveBeenCalled();
          });
        });
      });
      describe('with mjs extension', () => {
        beforeEach(async function () {
          await env.register(path.join(__dirname, './fixtures/generator-esm/generators/mjs/index.mjs'), { namespace: 'esm:mjs' });
          const esmClass = (await env.get('esm:mjs'))!;
          runMethod = exnode.spyOn(esmClass.prototype as any, 'default' as any);
        });

        afterEach(function () {
          runMethod.mockRestore();
        });

        it('runs a registered generator', async function () {
          return env.run(['esm:mjs']).then(() => {
            expect(runMethod).toHaveBeenCalledTimes(1);
          });
        });
      });
      describe('with createGenerator', () => {
        beforeEach(async function () {
          env.register(MockedGenerator, { namespace: 'mocked-generator' });
          await env.register(path.join(__dirname, './fixtures/generator-esm/generators/create/index.js'), { namespace: 'esm:create' });
        });

        it('runs a registered generator', async function () {
          return env.run(['esm:create']).then(() => {
            expect(mockedDefault).toHaveBeenCalledTimes(1);
          });
        });
      });
      describe('with inherited createGenerator', () => {
        beforeEach(async function () {
          env.register(MockedGenerator, { namespace: 'mocked-generator' });
          await env.register(path.join(__dirname, './fixtures/generator-esm/generators/create/index.js'), { namespace: 'esm:create' });
          await env.register(path.join(__dirname, './fixtures/generator-esm/generators/create-inherited/index.js'), {
            namespace: 'esm:create-inherited',
          });
        });

        it('runs a registered generator', async function () {
          return env.run(['esm:create-inherited']).then(() => {
            expect(mockedDefault).toHaveBeenCalledTimes(1);
          });
        });
      });
    });

    describe('#resolveModulePath()', async () => {
      it('resolves to a directory if no file type specified', async function () {
        const modulePath = path.join(__dirname, 'fixtures/generator-scoped/package');
        const specifiedJS = path.join(__dirname, 'fixtures/generator-scoped/package/index.js');
        const specifiedJSON = path.join(__dirname, 'fixtures/generator-scoped/package.json');
        const specifiedNode = path.join(__dirname, 'fixtures/generator-scoped/package/nodefile.node');

        expect(specifiedJS).toEqual(await resolveModulePath(modulePath));
        expect(specifiedJS).toEqual(await resolveModulePath(specifiedJS));
        expect(specifiedJSON).toEqual(await resolveModulePath(specifiedJSON));
        expect(specifiedNode).toEqual(await resolveModulePath(specifiedNode));

        const aModulePath = path.join(__dirname, 'fixtures/generator-scoped/app');
        const aSpecifiedJS = path.join(__dirname, 'fixtures/generator-scoped/app/index.js');
        expect(aSpecifiedJS).toEqual(await resolveModulePath(aModulePath));
      });
    });

    describe('#register()', () => {
      beforeEach(async function () {
        simplePath = path.join(__dirname, 'fixtures/generator-simple');
        extendPath = path.join(__dirname, './fixtures/generator-extend/support');
        expect(env.namespaces().length).toEqual(0);
        env.register(simplePath, { namespace: 'fixtures:generator-simple', packagePath: simplePath });
        env.register(extendPath, { namespace: 'scaffold' });
      });

      it('store registered generators', async function () {
        expect(env.namespaces().length).toEqual(2);
      });

      it('determine registered Generator namespace and resolved path', async function () {
        const simple = (await env.get('fixtures:generator-simple'))!;
        expect(typeof simple).toEqual('function');
        expect(simple.namespace).toBeTruthy();
        expect(simple.resolved).toBeTruthy();
        expect(simple.packagePath).toBeTruthy();

        const extend = (await env.get('scaffold'))!;
        expect(typeof extend).toEqual('function');
        expect(extend.namespace).toBeTruthy();
        expect(extend.resolved).toBeTruthy();
      });

      it('throw when String is not passed as first parameter', () => {
        // @ts-expect-error testing invalid input
        expect(() => env.register(() => {}, 'blop')).not.toThrow();
        // @ts-expect-error testing invalid input
        expect(() => env.register([], 'blop')).toThrow();
        // @ts-expect-error testing invalid input
        expect(() => env.register(false, 'blop')).toThrow();
      });
    });

    describe('#getPackagePath and #getPackagePaths()', () => {
      beforeEach(async function () {
        env.alias(/^prefix-(.*)$/, '$1');
        simpleDummy = exnode.fn();
        simplePath = path.join(__dirname, 'fixtures/generator-simple');
        expect(env.namespaces().length).toEqual(0);
        await env.register(simplePath, { namespace: 'fixtures:generator-simple', packagePath: simplePath });
        await env.register(simplePath, { namespace: 'fixtures2', packagePath: simplePath });
        env.register(simpleDummy, { namespace: 'fixtures:dummy-simple', resolved: 'dummy/path', packagePath: 'dummy/packagePath' });
        await env.register(simplePath, { namespace: 'fixtures:generator-simple2', packagePath: 'new-path' });
      });

      it('determine registered Generator namespace and resolved path', async function () {
        expect(await env.getPackagePath('fixtures:generator-simple')).toEqual(simplePath);
        expect(await env.getPackagePath('fixtures')).toEqual('new-path');
        expect(await env.getPackagePaths('fixtures')).toEqual(['new-path', join('dummy/packagePath'), simplePath]);

        // With alias
        expect(await env.getPackagePath('prefix-fixtures:generator-simple')).toEqual(await env.getPackagePath('fixtures:generator-simple'));
        expect(await env.getPackagePath('prefix-fixtures')).toEqual(await env.getPackagePath('fixtures'));
        expect(await env.getPackagePaths('prefix-fixtures')).toEqual(await env.getPackagePaths('fixtures'));
      });
    });

    describe('#register()', () => {
      beforeEach(async function () {
        simpleDummy = exnode.fn();
        resolvedDummy = exnode.fn();
        completeDummy = function () {} as unknown as BaseGeneratorConstructor;
        util.inherits(completeDummy, Generator);
        env.register(simpleDummy, { namespace: 'dummy:simple' });
        env.register(completeDummy, { namespace: 'dummy:complete' });
        env.register(resolvedDummy, { namespace: 'dummy:resolved', resolved: 'dummy/path', packagePath: 'dummy/packagePath' });
      });

      it('register a function under a namespace', async function () {
        expect(completeDummy).toEqual(await env.get('dummy:complete'));
      });

      it('registers the resolved path and package path', async function () {
        expect(join('dummy/path/index.js')).toEqual((await env.get('dummy:resolved'))!.resolved);
        expect(join('dummy/packagePath')).toEqual((await env.get('dummy:resolved'))!.packagePath);
      });

      it('throws if invalid generator', async function () {
        expect(env.register.bind(env, [], { namespace: 'dummy' })).toThrow(/stub\sfunction/);
      });

      it('throws if invalid namespace', async function () {
        // @ts-expect-error testing invalid input
        expect(env.register.bind(env, simpleDummy, {})).toThrow(/namespace/);
      });
    });

    describe('#namespaces()', () => {
      beforeEach(async function () {
        await env.register(path.join(__dirname, './fixtures/generator-simple'));
        await env.register(path.join(__dirname, './fixtures/generator-extend/support'));
        await env.register(path.join(__dirname, './fixtures/generator-extend/support'), { namespace: 'support:scaffold' });
      });

      it('get the list of namespaces', async function () {
        expect(env.namespaces()).toEqual(['simple', 'extend:support', 'support:scaffold']);
      });
    });

    describe('#getGeneratorsMeta()', () => {
      beforeEach(async function () {
        generatorPath = path.join(__dirname, './fixtures/generator-simple');
        await env.register(generatorPath);
      });

      it('get the registered Generators metadatas', async function () {
        const meta = env.getGeneratorsMeta().simple;
        expect(meta.resolved).toEqual(require.resolve(generatorPath));
        expect(meta.namespace).toEqual('simple');
      });
    });

    describe('#getGeneratorNames', () => {
      beforeEach(async function () {
        generatorPath = path.join(__dirname, './fixtures/generator-simple');
        await env.register(generatorPath);
      });

      it('get the registered generators names', async function () {
        expect(env.getGeneratorNames()).toEqual(['simple']);
      });
    });

    describe('#namespace()', () => {
      it('create namespace from path', async function () {
        expect(env.namespace('backbone/all/index.js')).toEqual('backbone:all');
        expect(env.namespace('backbone/all/main.js')).toEqual('backbone:all');
        expect(env.namespace('backbone/all')).toEqual('backbone:all');
        expect(env.namespace('backbone/all.js')).toEqual('backbone:all');
        expect(env.namespace('backbone/app/index.js')).toEqual('backbone:app');
        expect(env.namespace('backbone.js')).toEqual('backbone');

        expect(env.namespace('generator-backbone/all.js')).toEqual('backbone:all');
        expect(env.namespace('generator-mocha/backbone/model/index.js')).toEqual('mocha:backbone:model');
        expect(env.namespace('generator-mocha/backbone/model.js')).toEqual('mocha:backbone:model');
        expect(env.namespace('node_modules/generator-mocha/backbone/model.js')).toEqual('mocha:backbone:model');
        expect(env.namespace('../node_modules/generator-mocha/backbone/model.js')).toEqual('mocha:backbone:model');
        expect(env.namespace('../generator-mocha/backbone/model.js')).toEqual('mocha:backbone:model');
      });

      it('create namespace from scoped path', async function () {
        expect(env.namespace('@dummyscope/generator-backbone/all.js')).toEqual('@dummyscope/backbone:all');
        expect(env.namespace('@dummyscope/generator-mocha/backbone/model/index.js')).toEqual('@dummyscope/mocha:backbone:model');
        expect(env.namespace('@dummyscope/generator-mocha/backbone/model.js')).toEqual('@dummyscope/mocha:backbone:model');
        expect(env.namespace('/node_modules/@dummyscope/generator-mocha/backbone/model.js')).toEqual('@dummyscope/mocha:backbone:model');
      });

      it('keeps a generator- inside the name of the package or of a generator', async function () {
        expect(env.namespace('generator-foo-generator-bar/generators/app/index.js')).toEqual('foo-generator-bar:app');
        expect(env.namespace('@scope/generator-foo-generator-bar/generators/app/index.js')).toEqual('@scope/foo-generator-bar:app');
        expect(env.namespace('generator-foo/generators/my-generator-thing/index.js')).toEqual('foo:my-generator-thing');
        expect(env.namespace('/projects/generator-old/node_modules/generator-foo/generators/app-generator-x/index.js')).toEqual(
          'foo:app-generator-x',
        );
      });

      it('throws for a scoped path of a package that is not a generator- one', async function () {
        expect(() => env.namespace('@scope/plain-package/generators/app/index.js')).toThrow(/is not a generator- package/);
        expect(() => env.namespace('/node_modules/@scope/plain/generators/app/index.js')).toThrow(/is not a generator- package/);
        expect(() => env.namespace('c:\\projects\\@scope\\plain\\generators\\app\\index.js')).toThrow(/is not a generator- package/);
      });

      it('handle relative paths', async function () {
        expect(env.namespace('../local/stuff')).toEqual('local:stuff');
        expect(env.namespace('./local/stuff')).toEqual('local:stuff');
        expect(env.namespace('././local/stuff')).toEqual('local:stuff');
        expect(env.namespace('../../local/stuff')).toEqual('local:stuff');
      });

      it('handles weird paths', async function () {
        expect(env.namespace('////gen/all')).toEqual('gen:all');
        expect(env.namespace('generator-backbone///all.js')).toEqual('backbone:all');
        expect(env.namespace('generator-backbone/././all.js')).toEqual('backbone:all');
        expect(env.namespace('generator-backbone/generator-backbone/all.js')).toEqual('backbone:all');
      });

      it("works with Windows' paths", async function () {
        expect(env.namespace('backbone\\all\\main.js')).toEqual('backbone:all');
        expect(env.namespace('backbone\\all')).toEqual('backbone:all');
        expect(env.namespace('backbone\\all.js')).toEqual('backbone:all');
      });

      it('remove lookups from namespace', async function () {
        expect(env.namespace('backbone/generators/all/index.js')).toEqual('backbone:all');
        expect(env.namespace('backbone/lib/generators/all/index.js')).toEqual('backbone:all');
        expect(env.namespace('some-lib/generators/all/index.js')).toEqual('some-lib:all');
        expect(env.namespace('my.thing/generators/app/index.js')).toEqual('my.thing:app');
        expect(env.namespace('meta/generators/generators-thing/index.js')).toEqual('meta:generators-thing');
      });

      it('remove path before the generator name', async function () {
        expect(env.namespace('/Users/yeoman/.nvm/v0.10.22/lib/node_modules/generator-backbone/all/index.js')).toEqual('backbone:all');
        expect(env.namespace('/Users/yeoman with space and ./.nvm/v0.10.22/lib/node_modules/generator-backbone/all/index.js')).toEqual(
          'backbone:all',
        );
        expect(env.namespace('/usr/lib/node_modules/generator-backbone/all/index.js')).toEqual('backbone:all');
        expect(env.namespace('c:\\projects\\m. projects\\generators\\generator-example\\generators\\app\\index.js')).toEqual('example:app');
      });

      it('Handles non generator-* packages inside node_modules', async function () {
        expect(env.namespace('/Users/yeoman with space and ./.nvm/v0.10.22/lib/node_modules/example/all/index.js')).toEqual('example:all');
        expect(env.namespace('c:\\projects\\node_modules\\example\\generators\\app\\index.js')).toEqual('example:app');
      });

      it('handle paths when multiples lookups are in it', async function () {
        expect(env.namespace('c:\\projects\\yeoman\\generators\\generator-example\\generators\\app\\index.js')).toEqual('example:app');
      });

      it('handles namespaces', async function () {
        expect(env.namespace('backbone:app')).toEqual('backbone:app');
        expect(env.namespace('foo')).toEqual('foo');
      });
    });

    describe('#get()', () => {
      beforeEach(async function () {
        generator = require('./fixtures/generator-mocha/index.js');
        await env.register(path.join(__dirname, './fixtures/generator-mocha'), { namespace: 'fixtures:generator-mocha' });
        await env.register(path.join(__dirname, './fixtures/generator-mocha'), { namespace: 'mocha:generator' });
      });

      it('get a specific generator', async function () {
        expect(await env.get('mocha:generator')).toEqual(generator);
        expect(await env.get('fixtures:generator-mocha')).toEqual(generator);
      });

      it('fallback to requiring generator from a file path', async function () {
        expect(await env.get(path.join(__dirname, './fixtures/generator-mocha'))).toEqual(generator);
      });

      it('resolves a relative file path from the cwd of the environment', async function () {
        const environment = new Environment({ cwd: path.join(__dirname, 'fixtures') });
        const meta = environment.findMeta('generator-mocha/index.js');
        expect({ namespace: meta?.namespace, resolved: meta?.resolved }).toEqual({
          namespace: 'mocha',
          resolved: path.join(__dirname, 'fixtures/generator-mocha/index.js'),
        });
        expect(await environment.get('generator-mocha/index.js')).toEqual(generator);
      });

      it('returns undefined if namespace is not found', async function () {
        expect(await env.get('not:there')).toEqual(undefined);
        // @ts-expect-error testing invalid input
        expect(await env.get()).toEqual(undefined);
      });

      it('works with modules', async function () {
        const generator = require('./fixtures/generator-module/generators/app/index.js');
        await env.register(path.join(__dirname, './fixtures/generator-module/generators/app'), { namespace: 'fixtures:generator-module' });
        expect(await env.get('fixtures:generator-module')).toEqual(generator.default);
      });
    });

    describe('#alias()', () => {
      it('apply regex and replace with alternative value', async function () {
        env.alias(/^([^:]+)$/, '$1:app');
        expect(env.alias('foo')).toEqual('foo:app');
      });

      it('apply multiple regex', async function () {
        env.alias(/^([\d*:A-Za-z]+)$/, 'generator-$1');
        env.alias(/^([^:]+)$/, '$1:app');
        expect(env.alias('foo')).toEqual('generator-foo:app');
      });

      it('apply latest aliases first', async function () {
        env.alias(/^([^:]+)$/, '$1:all');
        env.alias(/^([^:]+)$/, '$1:app');
        expect(env.alias('foo')).toEqual('foo:app');
      });

      it('alias empty namespace to `:app` by default', async function () {
        expect(env.alias('foo')).toEqual('foo:app');
      });

      it('alias removing prefix- from namespaces', async function () {
        env.alias(/^(@.*\/)?prefix-(.*)$/, '$1$2');
        expect(env.alias('prefix-foo')).toEqual('foo:app');
        expect(env.alias('prefix-mocha:generator')).toEqual('mocha:generator');
        expect(env.alias('prefix-fixtures:generator-mocha')).toEqual('fixtures:generator-mocha');
        expect(env.alias('@scoped/prefix-fixtures:generator-mocha')).toEqual('@scoped/fixtures:generator-mocha');
      });
    });

    describe('#get() with #alias()', () => {
      beforeEach(async function () {
        generator = require('./fixtures/generator-mocha/index.js');
        env.alias(/^prefix-(.*)$/, '$1');
        await env.register(path.join(__dirname, './fixtures/generator-mocha'), { namespace: 'fixtures:generator-mocha' });
        await env.register(path.join(__dirname, './fixtures/generator-mocha'), { namespace: 'mocha:generator' });
      });

      it('get a specific generator', async function () {
        expect(await env.get('prefix-mocha:generator')).toEqual(generator);
        expect(await env.get('mocha:generator')).toEqual(generator);
        expect(await env.get('prefix-fixtures:generator-mocha')).toEqual(generator);
        expect(await env.get('fixtures:generator-mocha')).toEqual(generator);
      });
    });

    describe('.createEnv()', () => {
      it('create an environment', () => {
        const environment = createEnvironment();
        expect(environment).toBeTruthy();
      });
    });

    describe('getContextMap', () => {
      it('creates an context', () => {
        expect(env.getContextMap('foo') instanceof Map).toBeTruthy();
      });

      it('returns an existing context', () => {
        expect(env.getContextMap('foo')).toEqual(env.getContextMap('foo'));
      });

      it('supports factory', () => {
        const map = new Map();
        expect(env.getContextMap('foo', () => map)).toEqual(map);
      });
    });
  });
}

describe('Environment with an adapter and a mem-fs that outlive the run', () => {
  // A generator that leaves no listener of its own on the mem-fs: the ones left are of the environment.
  const createPlainGenerator = (task: () => void) =>
    class extends events.EventEmitter {
      options: any;
      env: any;

      constructor(_arguments: string[], options: any) {
        super();
        this.options = options;
        this.env = options.env;
      }

      destinationRoot() {
        return this.env.cwd;
      }

      async queueTasks() {
        this.env.queueTask('default', task);
      }
    };

  let adapter: TestAdapter;
  let sharedFs: ReturnType<typeof createMemFs>;
  let env: Environment;

  beforeEach(() => {
    adapter = new TestAdapter();
    sharedFs = createMemFs();
    env = new Environment({ adapter, sharedFs: sharedFs as any, skipInstall: true });
    env.register(createPlainGenerator(() => {}) as any, { namespace: 'plain:run' });
    env.register(
      createPlainGenerator(() => {
        throw new Error('some error');
      }) as any,
      { namespace: 'failing:run' },
    );
  });

  const listenersLeft = () => ({
    abort: events.getEventListeners(adapter.signal!, 'abort').length,
    change: sharedFs.listenerCount('change'),
  });

  it('removes its listeners from them once the run ends', async function () {
    await env.run('plain:run');
    expect(listenersLeft()).toEqual({ abort: 0, change: 0 });
  });

  it('removes its listeners from them once the run fails', async function () {
    await expect(env.run('failing:run')).rejects.toThrow('some error');
    expect(listenersLeft()).toEqual({ abort: 0, change: 0 });
  });
});

describe('Environment with an adapter without signal or abort', () => {
  // A generator whose task fails.
  const FailingGenerator = class extends events.EventEmitter {
    options: any;
    env: any;

    constructor(_arguments: string[], options: any) {
      super();
      this.options = options;
      this.env = options.env;
    }

    destinationRoot() {
      return this.env.cwd;
    }

    async queueTasks() {
      this.env.queueTask('default', () => {
        throw new Error('some error');
      });
    }
  };

  // The members of the adapter type: `signal` and `abort` are optional.
  const createAdapter = (members: { abort?: () => void } = {}) => ({
    log: new TestAdapter().log,
    prompt: async () => ({}),
    close() {},
    ...members,
  });

  // What a run gives within a second.
  const settleWithin = async (run: Promise<unknown>) => {
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        run.then(
          () => 'resolved',
          (error: Error) => `rejected: ${error.message}`,
        ),
        new Promise(resolve => {
          timer = setTimeout(() => resolve('pending'), 1000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  };

  it('rejects the run with the error of a task when the adapter has no signal', async function () {
    const abort = exnode.fn();
    const env = new Environment({ adapter: createAdapter({ abort }) as any, skipInstall: true });
    env.register(FailingGenerator as any, { namespace: 'failing:run' });
    expect(await settleWithin(env.run('failing:run'))).toBe('rejected: some error');
    expect(abort).toHaveBeenCalledWith(expect.objectContaining({ message: 'some error' }));
  });

  it('rejects the run with the error of a task when the adapter has neither', async function () {
    const env = new Environment({ adapter: createAdapter() as any, skipInstall: true });
    env.register(FailingGenerator as any, { namespace: 'failing:run' });
    expect(await settleWithin(env.run('failing:run'))).toBe('rejected: some error');
  });
});

describe('Environment notifying its generators of its run and end', () => {
  // More generators than the listeners an emitter takes without a warning.
  const count = 120;
  let received: Map<string, string[]>;
  let listeners: { run: number; end: number } | undefined;
  let env: Environment;

  const createGenerator = (queueTasks?: (env: Environment) => Promise<void>) =>
    class extends events.EventEmitter {
      options: any;
      env: any;

      constructor(_arguments: string[], options: any) {
        super();
        this.options = options;
        this.env = options.env;
        received.set(options.namespace, []);
        for (const event of ['run', 'end']) {
          this.on(event, () => received.get(options.namespace)!.push(event));
        }
      }

      destinationRoot() {
        return this.env.cwd;
      }

      async queueTasks() {
        await queueTasks?.(this.env);
      }
    };

  beforeEach(() => {
    received = new Map();
    listeners = undefined;
    env = new Environment({ adapter: new TestAdapter(), skipInstall: true });
    env.register(
      createGenerator(async env => {
        // Queued before the run starts, and during it.
        for (let index = 0; index < count; index++) {
          await env.composeWith(`queued:generator${index}`, { schedule: false });
          await env.composeWith(`scheduled:generator${index}`);
        }

        listeners = { run: env.listenerCount('run'), end: env.listenerCount('end') };
      }) as any,
      { namespace: 'root:app' },
    );
    for (let index = 0; index < count; index++) {
      env.register(createGenerator() as any, { namespace: `queued:generator${index}` });
      env.register(createGenerator() as any, { namespace: `scheduled:generator${index}` });
    }
  });

  it('notifies the generators queued before the run of its run and end', async () => {
    await env.run('root:app');
    expect(received.get('root:app')).toEqual(['run', 'end']);
    expect(received.get(`queued:generator${count - 1}`)).toEqual(['run', 'end']);
    expect(received.get(`scheduled:generator${count - 1}`)).toContain('end');
  });

  it('listens to them once for all its generators', async () => {
    await env.run('root:app');
    expect(listeners).toEqual({ run: 1, end: 1 });
  });
});
