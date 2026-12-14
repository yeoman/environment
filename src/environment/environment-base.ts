import EventEmitter from 'node:events';
import { createRequire } from 'node:module';
import { isAbsolute, join, relative, resolve } from 'node:path';
import process from 'node:process';
import { QueuedAdapter, type TerminalAdapterOptions } from '@yeoman/adapter';
import type {
  ApplyTransformsOptions,
  BaseEnvironment,
  BaseEnvironmentOptions,
  BaseGenerator,
  BaseGeneratorConstructorMeta,
  BaseGeneratorMeta,
  ComposeOptions,
  GeneratorMeta,
  GetGeneratorConstructor,
  GetGeneratorOptions,
  InputOutputAdapter,
  InstantiateOptions,
  LookupGeneratorMeta,
} from '@yeoman/types';
import { type Store as MemFs, create as createMemFs } from 'mem-fs';
import type { MemFsEditorFile } from 'mem-fs-editor';
import { FlyRepository } from 'fly-import';
import createdLogger from 'debug';
import GroupedQueue from 'grouped-queue';
import { isFilePending } from 'mem-fs-editor/state';
import { type FilePipelineTransform, filePipeline, transform } from '@yeoman/transform';
import { type YeomanNamespace, toNamespace } from '@yeoman/namespace';
import chalk from 'chalk';
import type { ConflicterOptions, ConflicterTransformsOptions } from '@yeoman/conflicter';
import { ComposedStore } from './composed-store.ts';
import { type LookupOptions, Store, type StoreGeneratorMeta, type StoreSharedLookupOptions } from '../store/index.ts';
import type YeomanCommand from '../cli/command.ts';
import { UNKNOWN_NAMESPACE, UNKNOWN_RESOLVED, defaultQueues } from '../constants.ts';
import { resolveModulePath } from './resolve.ts';
import { commitSharedFsTask } from './commit.ts';
import { type InstallTask, packageManagerInstallTask } from './package-manager.ts';
import { splitArgsFromString as splitArgumentsFromString } from '../util/args.ts';
import { defaults, pick } from '../util/object.ts';

const require = createRequire(import.meta.url);

const ENVIRONMENT_VERSION = require('../../package.json').version;

const debug = createdLogger('yeoman:environment');

export type EnvironmentLookupOptions = LookupOptions & {
  /** Add a scope to the namespace if there is no scope */
  registerToScope?: string;
  /** Customize the namespace to be registered */
  customizeNamespace?: (ns?: string) => string | undefined;
};

export type EnvironmentOptions = ConflicterOptions &
  BaseEnvironmentOptions &
  Omit<TerminalAdapterOptions, 'promptModule'> & {
    adapter?: InputOutputAdapter;
    logCwd?: string;
    command?: YeomanCommand;
    yeomanRepository?: string;
    arboristRegistry?: string;
    nodePackageManager?: string;
    /**
     * @deprecated Use `storeOptions`.
     */
    generatorLookupOptions?: Pick<EnvironmentLookupOptions, 'customizeNamespace' | 'lookups'>;
    /**
     * Lookup options of the store of the environment, shared by every lookup. When a `store` is passed, the
     * environment works on a clone of it with these options merged over its own.
     *
     * @experimental
     */
    storeOptions?: StoreSharedLookupOptions;
    /**
     * Generators store to start from instead of an empty one, to reuse the generators already looked up and registered
     * in it. The environment works on a clone of it (see `Store#clone`), with `storeOptions` merged over its options:
     * the generators the environment looks up or registers are added to its clone only, they are neither added to the
     * store passed nor seen by the other environments created with it. The generators already imported are shared.
     *
     * @experimental
     */
    store?: Store;
  };

/** The options to instantiate a generator with, and the namespace it was asked with. */
type EnvironmentInstantiateOptions<G extends BaseGenerator = BaseGenerator> = InstantiateOptions<G> & {
  /**
   * The namespace the generator is created for, complete with its version, instance id, methods and flags
   * (`namespace@semver@#id+method?`), passed to the generator as the `namespaceId` option. The `namespace` option
   * stays the one of the generator, without them.
   */
  namespaceId?: string;
  /**
   * The meta the generator was found by: its namespace, its path and its meta are given to the generator, instead of
   * the ones the class keeps, which are of the last meta of its module imported.
   */
  meta?: StoreGeneratorMeta;
  /** The namespace of a generator class that is not registered, instead of the one the class keeps. */
  namespace?: string;
  /** The path of a generator class that is not registered, instead of the one the class keeps. */
  resolved?: string;
};

const getInstantiateOptions = (firstArg?: any, generatorOptions?: any): InstantiateOptions => {
  // First argument can be an array of string, a string, a ComposeOptions, a GeneratorOptions, old variant of ComposeOptions.
  if (Array.isArray(firstArg) || typeof firstArg === 'string') {
    return { generatorArgs: splitArgumentsFromString(firstArg), generatorOptions };
  }

  if (firstArg !== undefined) {
    if ('generatorOptions' in firstArg || 'generatorArgs' in firstArg) {
      return firstArg;
    }

    if ('options' in firstArg || 'arguments' in firstArg || 'args' in firstArg) {
      // Backward compatibility
      const {
        args: insideArguments,
        arguments: generatorArguments = insideArguments,
        options: generatorOptions,
        ...remainingOptions
      } = firstArg;
      return { generatorArgs: splitArgumentsFromString(generatorArguments), generatorOptions: generatorOptions ?? remainingOptions };
    }
  }

  return { generatorOptions };
};

const getComposeOptions = (...varargs: any[]): ComposeOptions => {
  if (varargs.filter(Boolean).length === 0) return {};

  const [arguments_, options, composeOptions] = varargs;
  if (typeof arguments_ === 'boolean') {
    return { schedule: arguments_ };
  }

  let generatorArguments;
  let generatorOptions;
  if (arguments_ !== undefined) {
    if (Array.isArray(arguments_)) {
      generatorArguments = arguments_;
    } else if (typeof arguments_ === 'string') {
      generatorArguments = splitArgumentsFromString(String(arguments_));
    } else if (typeof arguments_ === 'object') {
      if ('generatorOptions' in arguments_ || 'generatorArgs' in arguments_ || 'schedule' in arguments_) {
        return arguments_;
      }

      generatorOptions = arguments_;
    }
  }

  if (typeof options === 'boolean') {
    return { generatorArgs: generatorArguments, generatorOptions, schedule: options };
  }

  generatorOptions = generatorOptions ?? options;

  if (typeof composeOptions === 'boolean') {
    return { generatorArgs: generatorArguments, generatorOptions, schedule: composeOptions };
  }

  return { generatorArgs: generatorArguments, generatorOptions };
};

/**
 * Copy and remove null and undefined values
 * @param object
 * @returns
 */

export function removePropertiesWithNullishValues(object: Record<string, any>): Record<string, any> {
  return Object.fromEntries(Object.entries(object).filter(([_key, value]) => value !== undefined && value !== null));
}

// eslint-disable-next-line unicorn/prefer-event-target
export default class EnvironmentBase extends EventEmitter implements BaseEnvironment {
  cwd: string;
  logCwd: string;
  adapter: QueuedAdapter;
  sharedFs: MemFs<MemFsEditorFile>;
  conflicterOptions?: ConflicterTransformsOptions;

  readonly sharedOptions: Record<string, any>;
  readonly options: EnvironmentOptions;

  protected readonly aliases: Array<{ match: RegExp; value: string }> = [];
  protected store: Store;
  protected command?: YeomanCommand;
  protected runLoop: GroupedQueue;
  protected composedStore: ComposedStore;
  protected repository: FlyRepository;
  protected experimental: boolean;
  protected _rootGenerator?: BaseGenerator;
  protected compatibilityMode?: false | 'v4';

  private contextStore: Map<string, Map<string, any>> = new Map();
  /** Aborts the run when the adapter has no signal to abort: `signal` and `abort` are optional members of an adapter. */
  private readonly runAbortController = new AbortController();
  /** The generators notified of the next run, and of the next end, of the environment. */
  private readonly generatorsToNotify = { run: new Set<BaseGenerator>(), end: new Set<BaseGenerator>() };

  /** The listeners of the environment on its mem-fs, removed once its run settles. */
  private readonly sharedFsListeners = new Set<(filePath: string) => void>();

  constructor(options: EnvironmentOptions = {}) {
    super();

    this.setMaxListeners(100);
    // One listener for all the generators.
    for (const [event, generators] of Object.entries(this.generatorsToNotify)) {
      this.on(event, () => {
        const notified = [...generators];
        generators.clear();
        for (const generator of notified) {
          generator.emit(event);
        }
      });
    }

    const {
      cwd = process.cwd(),
      logCwd = cwd,
      sharedFs = createMemFs<MemFsEditorFile>(),
      command,
      yeomanRepository,
      arboristRegistry,
      sharedOptions = {},
      experimental,
      console: adapterConsole,
      stdin,
      stderr,
      stdout,
      adapter = new QueuedAdapter({ console: adapterConsole, stdin, stdout, stderr }),
      store,
      storeOptions,
      ...remainingOptions
    } = options;

    this.options = remainingOptions;
    this.adapter = adapter as QueuedAdapter;
    this.cwd = resolve(cwd);
    this.logCwd = logCwd;
    const lookupOptions = { ...remainingOptions.generatorLookupOptions, ...storeOptions };
    // A store passed is cloned: what this environment looks up or registers does not change it.
    this.store = store ? store.clone(this as BaseEnvironment, lookupOptions) : new Store(this as BaseEnvironment, lookupOptions);
    this.command = command;

    this.runLoop = new GroupedQueue(defaultQueues, false);
    this.composedStore = new ComposedStore({ log: this.adapter.log });
    this.sharedFs = sharedFs as MemFs<MemFsEditorFile>;

    // Each composed generator might set listeners on these shared resources. Let's make sure
    // Node won't complain about event listeners leaks.
    this.runLoop.setMaxListeners(0);
    this.sharedFs.setMaxListeners(0);

    this.sharedOptions = sharedOptions;

    // Create a default sharedData.
    this.sharedOptions.sharedData = this.sharedOptions.sharedData ?? {};

    // Pass forwardErrorToEnvironment to generators.
    this.sharedOptions.forwardErrorToEnvironment = false;

    this.repository = new FlyRepository({
      repositoryPath: yeomanRepository ?? `${this.cwd}/.yo-repository`,
      arboristConfig: {
        registry: arboristRegistry,
      },
    });

    this.experimental = experimental || process.argv.includes('--experimental');

    this.alias(/^([^:]+)$/, '$1:app');
  }

  findFeature(featureName: string): Array<{ generatorId: string; feature: any }> {
    return this.composedStore.findFeature(featureName);
  }

  async applyTransforms(transformStreams: FilePipelineTransform[], options: ApplyTransformsOptions = {}): Promise<void> {
    const {
      streamOptions = { filter: file => isFilePending(file) },
      stream = this.sharedFs.stream(streamOptions),
      name = 'Transforming',
    } = options;

    if (!Array.isArray(transformStreams)) {
      transformStreams = [transformStreams];
    }

    await this.adapter.progress(
      async ({ step }) => {
        await filePipeline(stream, [
          ...(transformStreams as any),
          transform(file => {
            step('Completed', relative(this.logCwd, file.path));
            // eslint-disable-next-line unicorn/no-useless-undefined
            return undefined;
          }),
        ]);
      },
      { name, disabled: !(options?.log ?? true) },
    );
  }

  /**
   * The meta of a generator of the store for this environment.
   */
  protected bindMeta<M extends StoreGeneratorMeta>(meta: M): M & GeneratorMeta;
  protected bindMeta<M extends StoreGeneratorMeta>(meta: M | undefined): (M & GeneratorMeta) | undefined;
  protected bindMeta<M extends StoreGeneratorMeta>(meta: M | undefined): (M & GeneratorMeta) | undefined {
    return this.store.bindMeta(meta, { env: this.asEnvironment() }) as (M & GeneratorMeta) | undefined;
  }

  private getStoreMeta(namespace: string): GeneratorMeta | undefined {
    return this.store.getMeta(namespace, { env: this.asEnvironment() }) as GeneratorMeta | undefined;
  }

  protected asEnvironment(): BaseEnvironment {
    return this as unknown as BaseEnvironment;
  }

  /**
   * @param   namespaceOrPath
   * @return the generator meta registered under the namespace
   */
  findMeta(namespaceOrPath: string | YeomanNamespace): GeneratorMeta | undefined {
    // Stop the recursive search if nothing is left
    if (!namespaceOrPath) {
      return;
    }

    const parsed = toNamespace(namespaceOrPath);
    if (typeof namespaceOrPath !== 'string' || parsed) {
      const ns = parsed!.namespace;
      return this.getStoreMeta(ns) ?? this.getStoreMeta(this.alias(ns));
    }

    const maybeMeta = this.getStoreMeta(namespaceOrPath) ?? this.getStoreMeta(this.alias(namespaceOrPath));
    if (maybeMeta) {
      return maybeMeta;
    }

    try {
      // A relative path is relative to the environment, and gives the namespace.
      const resolved = resolveModulePath(namespaceOrPath, undefined, this.cwd);
      if (resolved) {
        return this.store.add({ resolved: resolve(this.cwd, resolved), namespace: this.namespace(resolved) }, undefined, {
          env: this.asEnvironment(),
        }) as GeneratorMeta;
      }
    } catch {
      // ignore error
    }

    return undefined;
  }

  /**
   * Get a single generator from the registered list of generators. The lookup is
   * based on generator's namespace, "walking up" the namespaces until a matching
   * is found. Eg. if an `angular:common` namespace is registered, and we try to
   * get `angular:common:all` then we get `angular:common` as a fallback (unless
   * an `angular:common:all` generator is registered).
   *
   * @param   namespaceOrPath
   * @return the generator registered under the namespace
   */
  get<G extends BaseGenerator = BaseGenerator>(
    namespaceOrPath: string | YeomanNamespace,
  ):
    | Promise<(GetGeneratorConstructor<G> & BaseGeneratorConstructorMeta) | undefined>
    | ((GetGeneratorConstructor<G> & BaseGeneratorConstructorMeta) | undefined) {
    return this.findMeta(namespaceOrPath)?.importGenerator();
  }

  /**
   * Create is the Generator factory. It takes a namespace to lookup and optional
   * hash of options, that lets you define `arguments` and `options` to
   * instantiate the generator with.
   *
   * An error is raised on invalid namespace.
   *
   * @param namespaceOrPath
   * @param instantiateOptions
   * @return The instantiated generator
   */
  async create<G extends BaseGenerator = BaseGenerator>(
    namespaceOrPath: string | (GetGeneratorConstructor<G> & Partial<BaseGeneratorConstructorMeta>),
    instantiateOptions?: InstantiateOptions<G>,
  ): Promise<G>;
  create<G extends BaseGenerator = BaseGenerator>(
    namespaceOrPath: string | (GetGeneratorConstructor<G> & Partial<BaseGeneratorConstructorMeta>),
    ...arguments_: any[]
  ): Promise<G> | G {
    const namespace = typeof namespaceOrPath === 'string' ? toNamespace(namespaceOrPath) : undefined;

    const meta = typeof namespaceOrPath === 'string' ? this.findMeta(namespaceOrPath) : undefined;
    const checkGenerator = <const T extends Partial<BaseGeneratorConstructorMeta>>(Generator?: T): T => {
      const generatorNamespace = meta?.namespace ?? Generator?.namespace;
      if (namespace && generatorNamespace && generatorNamespace !== namespace.namespace && generatorNamespace !== UNKNOWN_NAMESPACE) {
        // Update namespace object in case of aliased namespace.
        try {
          namespace.namespace = generatorNamespace;
        } catch {
          // Invalid namespace can be aliased to a valid one.
        }
      }

      if (typeof Generator !== 'function') {
        if (typeof namespaceOrPath === 'string' && !namespace && !meta) {
          // Not a namespace, and not resolved as the path of a generator.
          throw new Error(`No generator found at "${namespaceOrPath}": it is not a namespace, nor the path of a generator.`);
        }

        throw new TypeError(
          `${chalk.red(`You don't seem to have a generator with the name “${namespace?.generatorHint}” installed.`)}\n` +
            `But help is on the way:\n\n` +
            `You can see available generators via ${chalk.yellow('npm search yeoman-generator')} or via ${chalk.yellow(
              'http://yeoman.io/generators/',
            )}. \n` +
            `Install them with ${chalk.yellow(`npm install ${namespace?.generatorHint}`)}.\n\n` +
            `To see all your installed generators run ${chalk.yellow('yo --generators')}. ` +
            `Adding the ${chalk.yellow('--help')} option will also show subgenerators. \n\n` +
            `If ${chalk.yellow('yo')} cannot find the generator, run ${chalk.yellow('yo doctor')} to troubleshoot your system.`,
        );
      }

      return Generator;
    };

    const instantiate = (Generator?: GetGeneratorConstructor<G> & Partial<BaseGeneratorConstructorMeta>): Promise<G> | G => {
      const checked = checkGenerator(Generator);
      if (!namespace) {
        return meta
          ? this.instantiate(checked, { ...getInstantiateOptions(...arguments_), meta } as EnvironmentInstantiateOptions<G>)
          : this.instantiate(checked, ...arguments_);
      }

      // Read after checkGenerator, which updates the namespace to the one of an aliased generator.
      return this.instantiate(checked, {
        ...getInstantiateOptions(...arguments_),
        namespaceId: namespace.complete,
        ...(meta && { meta }),
      } as EnvironmentInstantiateOptions<G>);
    };

    if (typeof namespaceOrPath === 'string') {
      const constructor = meta?.importGenerator();
      if (namespace && !constructor) {
        // Await this.lookupLocalNamespaces(namespace);
        // constructor = await this.get(namespace);
      }

      if (constructor && 'then' in constructor) {
        return constructor.then(g => instantiate(g as GetGeneratorConstructor<G>));
      }
      return instantiate(constructor as GetGeneratorConstructor<G> | undefined);
    } else {
      return instantiate(namespaceOrPath);
    }
  }

  /**
   * Instantiate a Generator with metadatas
   *
   * @param  generator   Generator class
   * @param instantiateOptions
   * @return The instantiated generator
   */
  instantiate<G extends BaseGenerator = BaseGenerator>(
    generator: GetGeneratorConstructor<G>,
    instantiateOptions?: EnvironmentInstantiateOptions<G>,
  ): Promise<G>;
  instantiate<G extends BaseGenerator = BaseGenerator>(
    constructor: GetGeneratorConstructor<G> & Partial<BaseGeneratorConstructorMeta>,
    ...arguments_: any[]
  ): Promise<G> | G {
    const composeOptions = arguments_.length > 0 ? (getInstantiateOptions(...arguments_) as EnvironmentInstantiateOptions<G>) : {};
    const { meta: foundMeta, namespaceId } = composeOptions;
    const namespace = foundMeta?.namespace ?? composeOptions.namespace ?? constructor.namespace ?? UNKNOWN_NAMESPACE;
    const resolved = foundMeta?.resolved ?? composeOptions.resolved ?? constructor.resolved ?? UNKNOWN_RESOLVED;
    // The meta of the store may be shared: the generator gets the one bound to this environment.
    const _meta = this.bindMeta(foundMeta ?? (constructor._meta as StoreGeneratorMeta | undefined));
    const environmentOptions = { env: this, resolved, namespace, _meta, ...(namespaceId && { namespaceId }) };
    const generator = new constructor(composeOptions.generatorArgs ?? [], {
      ...this.sharedOptions,
      ...composeOptions.generatorOptions,
      ...environmentOptions,
    } as unknown as GetGeneratorOptions<G>);

    (generator as any)._meta ??= _meta;
    (generator as any)._environmentOptions = {
      ...this.options,
      ...this.sharedOptions,
      ...environmentOptions,
    };

    if (!composeOptions.generatorOptions?.help && generator._postConstruct) {
      return Promise.resolve(generator._postConstruct()).then(() => generator as unknown as G);
    }

    return generator as unknown as G;
  }

  /**
   * @protected
   * Compose with the generator.
   *
   * @param {String} namespaceOrPath
   * @return {Generator} The instantiated generator or the singleton instance.
   */
  async composeWith<G extends BaseGenerator = BaseGenerator>(
    generator: string | GetGeneratorConstructor<G>,
    composeOptions?: ComposeOptions<G>,
  ): Promise<G>;
  async composeWith<G extends BaseGenerator = BaseGenerator>(
    generator: string | GetGeneratorConstructor<G>,
    ...arguments_: any[]
  ): Promise<G> {
    const options = getComposeOptions(...arguments_) as ComposeOptions<G>;
    const { schedule: passedSchedule = true, ...instantiateOptions } = options;

    // A generator unique by its namespace, composed again, is found in the composed store before another one is created.
    const generatorOptions: Record<string, any> = { ...this.sharedOptions, ...instantiateOptions.generatorOptions };
    const namespace =
      typeof generator === 'string' && toNamespace(generator) && !generatorOptions.help ? this.findMeta(generator)?.namespace : undefined;
    if (namespace) {
      const root = resolve(generatorOptions.destinationRoot ?? this.cwd);
      const composed = this.composedStore.findUniqueGenerator(namespace, root);
      // Another generator may be unique by this namespace: only a generator of this namespace is returned.
      if (composed?.options.namespace === namespace) {
        debug(`Using existing generator for namespace ${namespace}`);
        return composed as G;
      }
    }

    const generatorInstance = await this.create(generator, instantiateOptions);
    // Convert to function to keep type compatibility with old @yeoman/types where schedule is boolean only
    const schedule: (gen: G) => boolean = typeof passedSchedule === 'function' ? passedSchedule : () => passedSchedule;
    return this.queueGenerator(generatorInstance, { schedule: schedule(generatorInstance) });
  }

  /**
   * Given a String `filepath`, tries to figure out the relative namespace.
   *
   * ### Examples:
   *
   *     this.namespace('backbone/all/index.js');
   *     // => backbone:all
   *
   *     this.namespace('generator-backbone/model');
   *     // => backbone:model
   *
   *     this.namespace('backbone.js');
   *     // => backbone
   *
   *     this.namespace('generator-mocha/backbone/model/index.js');
   *     // => mocha:backbone:model
   *
   * @param {String} filepath
   * @param {Array} lookups paths
   */
  namespace(filepath: string, lookups?: string[]) {
    return this.store.namespace(filepath, lookups);
  }

  /**
   * @deprecated Use the lookups of the store.
   */
  protected get lookups(): string[] {
    return this.store.lookups;
  }

  /**
   * Returns the environment or dependency version.
   * @param  {String} packageName - Module to get version.
   * @return {String} Environment version.
   */
  getVersion(): string;
  getVersion(dependency: string): string | undefined;
  getVersion(packageName?: string): string | undefined {
    if (packageName && packageName !== 'yeoman-environment') {
      try {
        return require(`${packageName}/package.json`).version;
      } catch {
        return undefined;
      }
    }

    return ENVIRONMENT_VERSION;
  }

  /**
   * Queue generator run (queue itself tasks).
   *
   * @param {Generator} generator Generator instance
   * @param {boolean} [schedule=false] Whether to schedule the generator run.
   * @return {Generator} The generator or singleton instance.
   */
  async queueGenerator<G extends BaseGenerator = BaseGenerator>(generator: G, queueOptions?: { schedule?: boolean }): Promise<G> {
    const schedule = typeof queueOptions === 'boolean' ? queueOptions : (queueOptions?.schedule ?? false);
    const { added, identifier, generator: composedGenerator } = this.composedStore.addGenerator(generator);
    if (!added) {
      debug(`Using existing generator for namespace ${identifier}`);
      return composedGenerator as G;
    }

    this.emit('compose', identifier, generator);
    this.emit(`compose:${identifier}`, generator);

    const runGenerator = async () => {
      if (generator.queueTasks) {
        // Generator > 5
        this.generatorsToNotify.run.add(generator);
        this.generatorsToNotify.end.add(generator);
        await generator.queueTasks();
        return;
      }

      // Backward compatibility
      const oldGenerator: any = generator;
      if (!oldGenerator.options.forwardErrorToEnvironment) {
        oldGenerator.on('error', (error: any) => this.abortRun(error));
      }

      oldGenerator.promise = oldGenerator.run();
    };

    if (schedule) {
      this.queueTask('environment:run', async () => runGenerator());
    } else {
      await runGenerator();
    }

    return generator;
  }

  /**
   * Get the first generator that was queued to run in this environment.
   *
   * @return {Generator} generator queued to run in this environment.
   */
  rootGenerator<G extends BaseGenerator = BaseGenerator>(): G {
    return this._rootGenerator as G;
  }

  async runGenerator(generator: BaseGenerator): Promise<void> {
    generator = await this.queueGenerator(generator);

    this.compatibilityMode = generator.queueTasks ? false : 'v4';
    this._rootGenerator = this._rootGenerator ?? generator;

    return this.start(generator.options);
  }

  /**
   * Registers a specific `generator` to this environment. This generator is stored under
   * provided namespace, or a default namespace format if none if available.
   *
   * @param  name      - Filepath to the a generator or a npm package name
   * @param  namespace - Namespace under which register the generator (optional)
   * @param  packagePath - PackagePath to the generator npm package (optional)
   * @return environment - This environment
   */
  register(filePath: string, meta?: Partial<BaseGeneratorMeta> | undefined): GeneratorMeta;
  register(generator: unknown, meta: BaseGeneratorMeta): GeneratorMeta;
  register(pathOrStub: unknown, meta?: Partial<BaseGeneratorMeta> | BaseGeneratorMeta, ...arguments_: any[]): GeneratorMeta {
    if (typeof pathOrStub === 'string') {
      if (typeof meta === 'object') {
        return this.registerGeneratorPath(pathOrStub, meta.namespace, meta.packagePath);
      }

      // Backward compatibility
      return this.registerGeneratorPath(pathOrStub, meta, ...arguments_);
    }

    if (pathOrStub) {
      if (typeof meta === 'object') {
        return this.registerStub(pathOrStub, meta.namespace!, meta.resolved, meta.packagePath);
      }

      // Backward compatibility
      return this.registerStub(pathOrStub, meta as unknown as string, ...arguments_);
    }

    throw new TypeError('You must provide a generator name to register.');
  }

  /**
   * Queue tasks
   * @param {string} priority
   * @param {(...args: any[]) => void | Promise<void>} task
   * @param {{ once?: string, startQueue?: boolean }} [options]
   */
  queueTask(
    priority: string,
    task: () => void | Promise<void>,
    options?: { once?: string | undefined; startQueue?: boolean | undefined } | undefined,
  ): void {
    this.runLoop.add(
      priority,
      async (done, stop) => {
        try {
          await task();
          done();
        } catch (error) {
          stop(error as Error);
        }
      },
      {
        once: options?.once,
        run: options?.startQueue ?? false,
      },
    );
  }

  /**
   * Add priority
   * @param {string} priority
   * @param {string} [before]
   */
  addPriority(priority: string, before?: string | undefined): void {
    if (this.runLoop.queueNames.includes(priority)) {
      return;
    }

    this.runLoop.addSubQueue(priority, before);
  }

  /**
   * Search for generators and their sub generators.
   *
   * A generator is a `:lookup/:name/index.js` file placed inside an npm package.
   *
   * Defaults lookups are:
   *   - ./
   *   - generators/
   *   - lib/generators/
   *
   * So this index file `node_modules/generator-dummy/lib/generators/yo/index.js` would be
   * registered as `dummy:yo` generator.
   */
  async lookup(options?: EnvironmentLookupOptions): Promise<LookupGeneratorMeta[]> {
    return this.store.lookupSync({ cwd: this.cwd, ...options, env: this.asEnvironment() }) as LookupGeneratorMeta[];
  }

  /**
   * Verify if a package namespace already have been registered.
   *
   * @param  packageNS - namespace of the package.
   * @return true if any generator of the package has been registered
   */
  isPackageRegistered(packageNamespace: string): boolean {
    const registeredPackages = this.getRegisteredPackages();
    return registeredPackages.includes(packageNamespace) || registeredPackages.includes(this.alias(packageNamespace).split(':', 2)[0]);
  }

  /**
   * Get all registered packages namespaces.
   *
   * @return array of namespaces.
   */
  getRegisteredPackages(): string[] {
    return this.store.getPackagesNS();
  }

  /**
   * Returns stored generators meta
   * @param namespace
   */
  getGeneratorMeta(namespace: string): GeneratorMeta | undefined {
    const meta = this.store.getMeta(namespace) ?? this.store.getMeta(this.alias(namespace));
    if (!meta) {
      return;
    }

    // A copy with the functions bound to this environment, the bound meta itself delegates to the meta of the store.
    const boundMeta = this.bindMeta(meta);
    return {
      ...meta,
      importGenerator: boundMeta.importGenerator,
      instantiate: boundMeta.instantiate,
      instantiateHelp: boundMeta.instantiateHelp,
    } as GeneratorMeta;
  }

  /**
   * Get or create an alias.
   *
   * Alias allows the `get()` and `lookup()` methods to search in alternate
   * filepath for a given namespaces. It's used for example to map `generator-*`
   * npm package to their namespace equivalent (without the generator- prefix),
   * or to default a single namespace like `angular` to `angular:app` or
   * `angular:all`.
   *
   * Given a single argument, this method acts as a getter. When both name and
   * value are provided, acts as a setter and registers that new alias.
   *
   * If multiple alias are defined, then the replacement is recursive, replacing
   * each alias in reverse order.
   *
   * An alias can be a single String or a Regular Expression. The finding is done
   * based on .match().
   *
   * @param {String|RegExp} match
   * @param {String} value
   *
   * @example
   *
   *     env.alias(/^([a-zA-Z0-9:\*]+)$/, 'generator-$1');
   *     env.alias(/^([^:]+)$/, '$1:app');
   *     env.alias(/^([^:]+)$/, '$1:all');
   *     env.alias('foo');
   *     // => generator-foo:all
   */
  alias(match: string | RegExp, value: string): this;
  alias(value: string): string;
  alias(match: string | RegExp, value?: string): string | this {
    if (match && value) {
      this.aliases.push({
        match: match instanceof RegExp ? match : new RegExp(`^${match}$`),
        value,
      });
      return this;
    }

    if (typeof match !== 'string') {
      throw new TypeError('string is required');
    }

    const aliases = [...this.aliases].toReversed();

    return aliases.reduce<string>((resolved, alias) => {
      if (!alias.match.test(resolved)) {
        return resolved;
      }

      return resolved.replace(alias.match, alias.value);
    }, match);
  }

  /**
   * Watch for package.json and queue package manager install task.
   */
  public watchForPackageManagerInstall({
    cwd,
    queueTask,
    installTask,
  }: {
    cwd?: string;
    queueTask?: boolean;
    installTask?: InstallTask;
  } = {}) {
    if (cwd && !installTask) {
      throw new Error(`installTask is required when using a custom cwd`);
    }

    const npmCwd = cwd ?? this.cwd;

    const queueInstallTask = () => {
      this.queueTask(
        'install',
        async () => {
          if (this.compatibilityMode === 'v4') {
            debug('Running in generator < 5 compatibility. Package manager install is done by the generator.');
            return;
          }

          const { adapter, sharedFs: memFs } = this;
          const { skipInstall, nodePackageManager } = this.options;
          await packageManagerInstallTask({
            adapter,
            memFs,
            packageJsonLocation: npmCwd,
            skipInstall,
            nodePackageManager,
            customInstallTask: installTask ?? this.composedStore.customInstallTask,
          });
        },
        { once: `package manager install ${npmCwd}` },
      );
    };

    this.onSharedFsChange(file => {
      if (file === join(npmCwd, 'package.json')) {
        queueInstallTask();
      }
    });

    if (queueTask) {
      queueInstallTask();
    }
  }

  /**
   * Listens to the changes of the mem-fs until the run settles: a mem-fs shared with other environments does not keep
   * this one once it has ended.
   */
  private onSharedFsChange(listener: (filePath: string) => void) {
    this.sharedFsListeners.add(listener);
    this.sharedFs.on('change', listener);
  }

  private offSharedFsChange(listener: (filePath: string) => void) {
    this.sharedFsListeners.delete(listener);
    this.sharedFs.removeListener('change', listener);
  }

  /**
   * Aborts the run through the signal of the adapter, or through the one of the environment if the adapter has no signal
   * to abort.
   */
  private abortRun(error: unknown) {
    this.adapter.abort?.(error);
    if (!this.adapter.abort || !this.adapter.signal) {
      this.runAbortController.abort(error);
    }
  }

  /**
   * Start Environment queue
   * @param {Object} options - Conflicter options.
   */
  protected async start(options: any) {
    // The adapter and the mem-fs may outlive the environment: the listeners of the run on them are removed once it settles.
    const abortListeners = new Map<AbortSignal, () => Promise<void>>();
    return new Promise<void>((resolve, reject) => {
      const signals = [this.adapter.signal, this.runAbortController.signal].filter(signal => signal !== undefined);
      const abortedSignal = signals.find(signal => signal.aborted);
      if (abortedSignal) {
        return reject(abortedSignal.reason);
      }

      Object.assign(this.options, removePropertiesWithNullishValues(pick(options, ['skipInstall', 'nodePackageManager'])));
      this.logCwd = options.logCwd ?? this.logCwd;
      const conflicterOptionsProperties = ['force', 'bail', 'ignoreWhitespace', 'dryRun', 'skipYoResolve', 'record'];
      this.conflicterOptions = defaults({}, pick(this.options, conflicterOptionsProperties), pick(options, conflicterOptionsProperties));
      this.conflicterOptions.cwd = this.logCwd;

      this.queueCommit();
      this.queueTask('install', () => {
        // Postpone watchForPackageManagerInstall to install priority since env's cwd can be changed by generators
        this.watchForPackageManagerInstall({ queueTask: true });
      });

      /*
       * Listen to errors and reject if emmited.
       * Some cases the generator relied at the behavior that the running process
       * would be killed if an error is thrown to environment.
       * Make sure to not rely on that behavior.
       */
      let errorEmitted = false;
      this.on('error', error => {
        errorEmitted = true;
        this.abortRun(error);
      });

      this.once('end', async () => {
        await this.adapter.onIdle?.();
        resolve();
      });

      /*
       * For backward compatibility
       */
      this.on('generator:reject', error => this.abortRun(error));

      /*
       * For backward compatibility
       */
      this.on('generator:resolve', () => {
        this.emit('end');
      });

      this.runLoop.on('error', (error: any) => this.abortRun(error));

      this.runLoop.on('paused', () => {
        this.emit('paused');
      });

      /* If runLoop has ended, the environment has ended too. */
      this.runLoop.once('end', () => {
        this.emit('end');
      });

      for (const signal of signals) {
        const onAbort = async () => {
          const { reason } = signal;
          if (!errorEmitted) {
            this.emit('error', reason);
          }
          this.runLoop.pause();
          await this.adapter.onIdle?.();
          reject(reason);
        };
        abortListeners.set(signal, onAbort);
        signal.addEventListener('abort', onAbort);
      }

      this.emit('run');
      this.runLoop.start();
    }).finally(() => {
      for (const [signal, onAbort] of abortListeners) {
        signal.removeEventListener('abort', onAbort);
      }
      for (const listener of this.sharedFsListeners) {
        this.offSharedFsChange(listener);
      }
    });
  }

  /**
   * Queue environment's commit task.
   */
  protected queueCommit() {
    const queueCommit = () => {
      debug('Queueing conflicts task');
      this.queueTask(
        'environment:conflicts',
        async () => {
          debug('Adding queueCommit listener');
          // Conflicter can change files add listener before commit task.
          const changedFileHandler = (filePath: string) => {
            const file = this.sharedFs.get(filePath);
            if (isFilePending(file)) {
              queueCommit();
              this.offSharedFsChange(changedFileHandler);
            }
          };

          this.onSharedFsChange(changedFileHandler);

          debug('Running conflicts');
          const { customCommitTask = async () => commitSharedFsTask(this) } = this.composedStore;
          if (typeof customCommitTask === 'function') {
            await customCommitTask();
          } else {
            debug('Ignoring commit, custom commit was provided');
          }
        },
        {
          once: 'write memory fs to disk',
        },
      );
    };

    queueCommit();
  }

  /**
   * Registers a specific `generator` to this environment. This generator is stored under
   * provided namespace, or a default namespace format if none if available.
   *
   * @param   name      - Filepath to the a generator or a npm package name
   * @param   namespace - Namespace under which register the generator (optional)
   * @param   packagePath - PackagePath to the generator npm package (optional)
   * @return  environment - This environment
   */
  protected registerGeneratorPath(generatorPath: string, namespace?: string, packagePath?: string): GeneratorMeta {
    if (typeof generatorPath !== 'string') {
      throw new TypeError('You must provide a generator name to register.');
    }

    if (!isAbsolute(generatorPath)) {
      throw new Error(`An absolute path is required to register`);
    }

    namespace = namespace ?? this.namespace(generatorPath);

    if (!namespace) {
      throw new Error('Unable to determine namespace.');
    }

    // Generator is already registered and matches the current namespace.
    const generatorMeta = this.store.getMeta(namespace);
    if (generatorMeta && generatorMeta.resolved === generatorPath) {
      return this.bindMeta(generatorMeta);
    }

    const meta = this.store.add({ namespace, resolved: generatorPath, packagePath }, undefined, { env: this.asEnvironment() });

    debug('Registered %s (%s) on package %s (%s)', namespace, generatorPath, meta.packageNamespace, packagePath);
    return meta as GeneratorMeta;
  }

  /**
   * Register a stubbed generator to this environment. This method allow to register raw
   * functions under the provided namespace. `registerStub` will enforce the function passed
   * to extend the Base generator automatically.
   *
   * @param  Generator  - A Generator constructor or a simple function
   * @param  namespace  - Namespace under which register the generator
   * @param  resolved - The file path to the generator
   * @param  packagePath - The generator's package path
   */
  protected registerStub(Generator: any, namespace: string, resolved = UNKNOWN_RESOLVED, packagePath?: string): GeneratorMeta {
    if (typeof Generator !== 'function' && typeof Generator.createGenerator !== 'function') {
      throw new TypeError('You must provide a stub function to register.');
    }

    if (typeof namespace !== 'string') {
      throw new TypeError('You must provide a namespace to register.');
    }

    const meta = this.store.add({ namespace, resolved, packagePath }, Generator, { env: this.asEnvironment() });

    debug('Registered %s (%s) on package (%s)', namespace, resolved, packagePath);
    return meta as GeneratorMeta;
  }

  /**
   * @experimental
   * Get a map to store shared data, usually a generator root path to share a map by path.
   */
  getContextMap(key: string, factory = () => new Map<string, any>()): Map<string, any> {
    if (this.contextStore.has(key)) {
      return this.contextStore.get(key)!;
    }

    const context = factory();
    this.contextStore.set(key, context);
    return context;
  }
}
