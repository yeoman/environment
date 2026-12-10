import { pathToFileURL } from 'node:url';
import { basename, dirname, extname, join, relative } from 'node:path';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { namespaceFromPackageName, toNamespace } from '@yeoman/namespace';
import type {
  BaseEnvironment,
  BaseGenerator,
  BaseGeneratorConstructorMeta,
  BaseGeneratorMeta,
  GeneratorMeta,
  GetGeneratorConstructor,
  InstantiateOptions,
} from '@yeoman/types';
import createDebug from 'debug';
import { type LookupOptions, lookupGeneratorsSync } from './lookup.ts';
import { asNamespace, defaultLookups } from './namespace.ts';

const debug = createDebug('yeoman:environment:store');
const require = createRequire(import.meta.url);

const isInNodeModules = (packagePath: string): boolean => packagePath.split(/[/\\]/).includes('node_modules');

type FoundGenerator = {
  namespace: string;
  /** Path of the generator as it was found, `resolved` is its real path. */
  filePath: string;
  packagePath: string;
};

/** The environment to import or instantiate a generator in. */
export type StoreEnvironmentOptions = {
  env?: BaseEnvironment;
};

export type StoreLookupOptions = LookupOptions &
  StoreEnvironmentOptions & {
    registerToScope?: string;
    customizeNamespace?: (ns?: string) => string | undefined;
    /**
     * Derive the namespace from the name in the package.json instead of the package directory, for a package outside
     * `node_modules` (a checkout). A package inside `node_modules` is named after its folder, the name it was installed
     * as, which may be an alias.
     */
    usePackageName?: boolean;
    /** Generators to keep, the others are neither registered nor returned. */
    filter?: (generator: FoundGenerator) => boolean;
  };

/**
 * Lookup options shared by every lookup of a store, the options passed to a lookup take precedence.
 * What to look up (paths, package patterns and `singleResult`) is given by each lookup.
 */
export type StoreSharedLookupOptions = Pick<
  StoreLookupOptions,
  'lookups' | 'localOnly' | 'filterPaths' | 'customizeNamespace' | 'filter' | 'usePackageName' | 'nestedGenerators'
>;

/** A generator found by a lookup, `registered` tells if it was added to the store. */
export type StoreLookupGeneratorMeta = FoundGenerator &
  ((StoreGeneratorMeta & { registered: true }) | (Required<BaseGeneratorMeta> & { registered: false }));

/**
 * Generator meta as the store keeps it. `importGenerator`, `instantiate` and `instantiateHelp` take the environment
 * to use as `{ env }`, falling back to the one the meta is bound to: the environment the store was created with, if
 * any, or the one passed to the store method that returned the meta.
 */
export type StoreGeneratorMeta = Omit<GeneratorMeta, 'importGenerator' | 'instantiate' | 'instantiateHelp'> & {
  /** Require the module `require(meta.resolved)`, throws if the module cannot be required synchronously. */
  requireModule?: () => unknown;
  /** Require the sibling module of the name, like `command.ts` next to `index.ts`, `undefined` if missing. */
  requireSibling?: (name: string) => unknown;
  /** Import the sibling module of the name, like `requireSibling` for a module that can not be required. */
  importSibling?: (name: string) => Promise<unknown>;
  importGenerator: <G extends BaseGenerator = BaseGenerator>(
    options?: StoreEnvironmentOptions,
  ) => Promise<GetGeneratorConstructor<G> & BaseGeneratorConstructorMeta> | (GetGeneratorConstructor<G> & BaseGeneratorConstructorMeta);
  instantiate: <G extends BaseGenerator = BaseGenerator>(
    arguments_?: string[],
    options?: any,
    environmentOptions?: StoreEnvironmentOptions,
  ) => Promise<G>;
  instantiateHelp: <G extends BaseGenerator = BaseGenerator>(options?: StoreEnvironmentOptions) => Promise<G>;
  /**
   * The version of the package: `yeoman.meta.packageVersion` of its package.json, or its `version`, like a package
   * published under another name telling the version it is of.
   */
  getPackageVersion?: () => string | undefined;
};

/** The meta of a generator package, shared by its generators. */
export type StorePackageMeta = {
  packageNamespace: string;
  packagePath: string;
  /** The package.json of the package, read once and cached by the store. */
  getPackageJson: <T = Record<string, any>>() => T | undefined;
  /** `yeoman.meta.packageVersion` of the package.json, or its `version`. */
  getPackageVersion: () => string | undefined;
};

// The operations of a meta, kept on the meta itself: the meta of a clone has the operations of the meta it was cloned from.
const operationsKey = Symbol('operations');

const setOperations = <M extends StoreGeneratorMeta>(meta: M, operations: MetaOperations): M =>
  Object.defineProperty(meta, operationsKey, { value: operations });

const getOperations = (meta: StoreGeneratorMeta): MetaOperations => (meta as any)[operationsKey];

/** The functions loading the modules next to a generator module, with its extension. */
const createSiblingFunctions = (resolved?: string): Pick<StoreGeneratorMeta, 'requireSibling' | 'importSibling'> => {
  if (typeof resolved !== 'string' || !extname(resolved)) {
    return {};
  }

  const folder = dirname(resolved);
  const extension = extname(resolved);
  const siblingPath = (name: string): string | undefined => {
    const filePath = join(folder, `${name}${extension}`);
    return existsSync(filePath) ? filePath : undefined;
  };

  const requireSibling = (name: string): unknown => {
    const filePath = siblingPath(name);
    return filePath ? require(filePath) : undefined;
  };

  const importSibling = async (name: string): Promise<unknown> => {
    const filePath = siblingPath(name);
    if (!filePath) {
      return undefined;
    }

    try {
      return require(filePath);
    } catch (error: any) {
      if (error.code === 'ERR_REQUIRE_ESM' || error.code === 'ERR_REQUIRE_ASYNC_MODULE') {
        return import(pathToFileURL(filePath).href);
      }

      throw error;
    }
  };

  return { requireSibling, importSibling };
};

type BoundFunctions = Pick<StoreGeneratorMeta, 'importGenerator' | 'instantiate' | 'instantiateHelp'>;

/** The operations of a meta, taking the environment to use. */
type MetaOperations = {
  importGenerator: (environment?: BaseEnvironment) => ReturnType<StoreGeneratorMeta['importGenerator']>;
  instantiate: (arguments_: string[] | undefined, options: any, environment?: BaseEnvironment) => Promise<any>;
};

/** The namespace of a generator package, like `@scope/foo` for `@scope/generator-foo`, undefined for another name. */
const namespaceOfPackage = (packageName: string): string | undefined => {
  try {
    return namespaceFromPackageName(packageName).namespace;
  } catch {
    return undefined;
  }
};

/**
 * The Generator store
 * This is used to store generator (npm packages) reference and instantiate them when
 * requested.
 *
 * A store does not need an environment: generators are looked up and registered on their own, and the environment
 * that imports or instantiates one is passed at that time. The same store can then serve several environments: the
 * methods returning metas take `{ env }` and return metas bound to it.
 *
 * @experimental The Store API is not stable yet and may change in a minor release.
 */
export default class Store {
  private readonly _meta: Record<string, StoreGeneratorMeta> = {};
  // Cache parsed package.json by packagePath, shared with the clones
  private _packagesJson = new Map<string, unknown>();
  // Store packages paths by ns
  private readonly _packagesPaths: Record<string, string[]> = {};
  // Store packages ns
  private readonly _packagesNS: string[] = [];
  // Metas bound to an environment, by the meta of the store.
  private readonly _boundMetas = new WeakMap<StoreGeneratorMeta, WeakMap<BaseEnvironment, StoreGeneratorMeta>>();

  /** The environment used when none is passed to `importGenerator` or `instantiate`. */
  readonly environment?: BaseEnvironment;

  /** Options passed to every lookup, so consecutive lookups share the same configuration. */
  readonly lookupOptions: StoreSharedLookupOptions;

  constructor(environment?: BaseEnvironment, lookupOptions: StoreSharedLookupOptions = {}) {
    this.environment = environment;
    this.lookupOptions = lookupOptions;
  }

  /** The lookups shared by the store, or the default ones. */
  get lookups(): string[] {
    return this.lookupOptions.lookups ?? defaultLookups;
  }

  /**
   * Given a String `filepath`, tries to figure out the relative namespace.
   *
   * ### Examples:
   *
   *     store.namespace('backbone/all/index.js');
   *     // => backbone:all
   *
   *     store.namespace('generator-backbone/model');
   *     // => backbone:model
   *
   *     store.namespace('backbone.js');
   *     // => backbone
   *
   *     store.namespace('generator-mocha/backbone/model/index.js');
   *     // => mocha:backbone:model
   *
   * @param filepath
   * @param lookups - The lookups of the store if omitted
   */
  namespace(filepath: string, lookups: string[] = this.lookups): string {
    return asNamespace(filepath, { lookups, nestedGenerators: this.lookupOptions.nestedGenerators });
  }

  /**
   * A copy of the store with the same generators, packages and lookup options, whose metas default to the given
   * environment. The generators already imported and the package.json files read are shared, what is added after cloning
   * goes only to its store.
   * @param environment - The environment of the clone, the environment of the store if omitted
   * @param options - Lookup options of the clone, merged over the ones of the store
   */
  clone(environment: BaseEnvironment | undefined = this.environment, options?: StoreSharedLookupOptions): Store {
    const store = new Store(environment, { ...this.lookupOptions, ...options });
    store._packagesJson = this._packagesJson;
    for (const [namespace, meta] of Object.entries(this._meta)) {
      const operations = getOperations(meta);
      store._meta[namespace] = setOperations(
        {
          ...meta,
          ...store.createMetaFunctions(operations, () => store.environment),
          getPackageJson: <T = Record<string, any>>() => store.getPackageJson<T>(meta.packagePath),
        },
        operations,
      );
    }

    for (const [packageNamespace, packagePaths] of Object.entries(this._packagesPaths)) {
      store._packagesPaths[packageNamespace] = [...packagePaths];
    }

    store._packagesNS.push(...this._packagesNS);
    return store;
  }

  /**
   * Store a module under the namespace key
   * @param meta
   * @param generator - A generator module or a module path
   * @param options.env - The environment to bind the returned meta to
   */
  add<M extends BaseGeneratorMeta>(meta: M, Generator?: unknown, { env }: StoreEnvironmentOptions = {}): StoreGeneratorMeta & M {
    if (typeof meta.resolved === 'string') {
      if (extname(meta.resolved)) {
        meta.resolved = join(meta.resolved);
      } else {
        try {
          // Resolve if meta.resolved is a package path.
          meta.resolved = require.resolve(meta.resolved);
        } catch {
          // Import must be a file, append index.js to directories
          meta.resolved = join(meta.resolved, 'index.js');
        }
      }
    }

    if (meta.packagePath) {
      meta.packagePath = join(meta.packagePath);
    }

    let requireModule: (() => unknown) | undefined;
    let importModule: (() => Promise<unknown>) | undefined;
    if (!Generator) {
      if (!meta.resolved) {
        throw new Error(`Generator Stub or resolved path is required for ${meta.namespace}`);
      }

      requireModule = () => require(meta.resolved!);
      importModule = () => {
        try {
          return requireModule!() as Promise<unknown>;
        } catch (error: any) {
          if (error.code === 'ERR_REQUIRE_ESM' || error.code === 'ERR_REQUIRE_ASYNC_MODULE') {
            return import(pathToFileURL(meta.resolved!).href);
          }
          throw error;
        }
      };
    }

    let moduleImport: Promise<void> | undefined;
    const importGeneratorModule = (): Promise<void> | undefined => {
      if (!importModule || Generator) {
        return undefined;
      }

      if (moduleImport) {
        return moduleImport;
      }

      const maybeModule = importModule();
      if ((maybeModule as any).then) {
        moduleImport = maybeModule
          .then((module_: any) => {
            Generator = module_;
          })
          .finally(() => {
            moduleImport = undefined;
          });
        return moduleImport;
      }

      Generator = maybeModule;
      return undefined;
    };

    type GeneratorConstructor = GetGeneratorConstructor<any> & BaseGeneratorConstructorMeta;
    // eslint-disable-next-line prefer-const
    let generatorMeta: (StoreGeneratorMeta & M) | undefined;
    // A generator exported as a class is the same for every environment.
    let generatorConstructor: GeneratorConstructor | undefined;
    // A `createGenerator(environment)` factory builds the generator for an environment, so its result is kept by environment.
    const createdGenerators = new WeakMap<BaseEnvironment, GeneratorConstructor | Promise<GeneratorConstructor>>();

    const getGenerator = (environment?: BaseEnvironment): GeneratorConstructor | Promise<GeneratorConstructor> => {
      if (generatorConstructor) {
        return generatorConstructor;
      }

      const factory = this.getFactory(Generator);
      if (typeof factory !== 'function') {
        generatorConstructor = this._getGenerator(Generator, meta, generatorMeta);
        return generatorConstructor;
      }

      if (!environment) {
        throw new Error(`An environment is required to create the generator ${meta.namespace}`);
      }

      const created = createdGenerators.get(environment);
      if (created) {
        return created;
      }

      const creating = Promise.resolve(factory(environment)).then((module_: any) => {
        const generator = this._getGenerator(module_, meta, generatorMeta);
        createdGenerators.set(environment, generator);
        return generator;
      });
      createdGenerators.set(environment, creating);
      return creating;
    };

    const importGenerator = (environment?: BaseEnvironment) => {
      const importing = importGeneratorModule();
      return importing ? importing.then(() => getGenerator(environment)) : getGenerator(environment);
    };

    const instantiate = async (arguments_: string[] = [], options: any = {}, environment?: BaseEnvironment) => {
      if (!environment) {
        throw new Error(`An environment is required to instantiate the generator ${meta.namespace}`);
      }

      return environment.instantiate(await importGenerator(environment), {
        generatorArgs: arguments_,
        generatorOptions: options,
        meta: generatorMeta,
      } as InstantiateOptions);
    };

    const operations: MetaOperations = { importGenerator, instantiate };

    const getPackageJson: GeneratorMeta['getPackageJson'] = <T = Record<string, any>>(): T | undefined =>
      this.getPackageJson<T>(meta.packagePath);

    const getPackageVersion = (): string | undefined => this.getPackageVersion(meta.packagePath);

    const { packageNamespace } = toNamespace(meta.namespace) ?? {};

    generatorMeta = {
      ...meta,
      ...this.createMetaFunctions(operations, () => this.environment),
      ...createSiblingFunctions(meta.resolved),
      requireModule,
      importModule,
      getPackageJson,
      getPackageVersion,
      packageNamespace,
    };
    setOperations(generatorMeta, operations);
    this._meta[meta.namespace] = generatorMeta;

    if (packageNamespace) {
      this.addPackageNamespace(packageNamespace);
      if (meta.packagePath) {
        this.addPackage(packageNamespace, meta.packagePath);
      }
    }

    return this.bindMeta(generatorMeta, { env });
  }

  /**
   * The meta bound to an environment: its functions default to it. The meta of the environment the store was created
   * with is the meta itself, as it already defaults to it. A meta is bound once by environment, and delegates to the
   * meta of the store instead of copying it, so it keeps showing what the store has.
   * The meta of the store a clone was created from, as the one a generator class keeps, is the meta of the clone.
   */
  bindMeta<M extends StoreGeneratorMeta>(meta: M, options?: StoreEnvironmentOptions): M;
  bindMeta<M extends StoreGeneratorMeta>(meta: M | undefined, options?: StoreEnvironmentOptions): M | undefined;
  bindMeta<M extends StoreGeneratorMeta>(meta: M | undefined, { env }: StoreEnvironmentOptions = {}): M | undefined {
    meta = this.ownMeta(meta);
    if (!meta || !env || env === this.environment) {
      return meta;
    }

    let boundMetas = this._boundMetas.get(meta);
    if (!boundMetas) {
      boundMetas = new WeakMap();
      this._boundMetas.set(meta, boundMetas);
    }

    let boundMeta = boundMetas.get(env);
    if (!boundMeta) {
      boundMeta = Object.assign(Object.create(meta) as StoreGeneratorMeta, this.bindMetaFunctions(meta, env));
      boundMetas.set(env, boundMeta);
    }

    return boundMeta as M;
  }

  /**
   * Search for generators and their sub generators, and add them to the store.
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
   *
   * The options are merged over the lookup options the store was created with.
   */
  lookupSync(options?: StoreLookupOptions): StoreLookupGeneratorMeta[] {
    const {
      registerToScope,
      customizeNamespace = (ns?: string) => ns,
      usePackageName,
      filter,
      env,
      lookups = this.lookups,
      ...remainingOptions
    } = { ...this.lookupOptions, ...options };
    const lookupOptions: LookupOptions = { ...remainingOptions, lookups };

    const generators: StoreLookupGeneratorMeta[] = [];
    const { nestedGenerators } = lookupOptions;
    lookupGeneratorsSync(lookupOptions, ({ packagePath, filePath, lookups }) => {
      let namespace: string | undefined;
      try {
        const packageName =
          usePackageName && !isInNodeModules(packagePath) ? this.getPackageJson<{ name?: string }>(packagePath)?.name : undefined;
        const packageNamespace = packageName ? namespaceOfPackage(packageName) : undefined;
        let foundNamespace: string;
        if (packageNamespace) {
          // The namespace of the package, then the generator from its path in the package.
          const generatorPath = join('generator-package', relative(packagePath, filePath));
          foundNamespace = `${packageNamespace}${asNamespace(generatorPath, { lookups, nestedGenerators }).slice('package'.length)}`;
        } else if (packageName) {
          foundNamespace = asNamespace(join(packageName, relative(packagePath, filePath)), { lookups, nestedGenerators });
        } else {
          let repositoryPath = join(packagePath, '..');
          if (basename(repositoryPath).startsWith('@')) {
            // Scoped package
            repositoryPath = join(repositoryPath, '..');
          }

          foundNamespace = asNamespace(relative(repositoryPath, filePath), { lookups, nestedGenerators });
        }

        namespace = customizeNamespace(foundNamespace);
        const resolved = realpathSync(filePath);
        if (!namespace) {
          namespace = customizeNamespace(asNamespace(resolved, { lookups, nestedGenerators }));
        }

        namespace = namespace!;
        if (registerToScope && !namespace.startsWith('@')) {
          namespace = `@${registerToScope}/${namespace}`;
        }

        if (filter && !filter({ namespace, filePath, packagePath })) {
          return false;
        }

        const meta = this.add({ namespace, packagePath, resolved });
        if (meta) {
          const boundFunctions = env && env !== this.environment ? this.bindMetaFunctions(meta, env) : {};
          generators.push({ ...meta, ...boundFunctions, filePath, packagePath, registered: true });
          return Boolean(lookupOptions.singleResult);
        }
      } catch (error) {
        // Through the adapter of the environment, if any.
        const log = (env ?? this.environment)?.adapter?.log;
        if (log) {
          log.error('Unable to register %s (Error: %s)', filePath, error);
        } else {
          console.error('Unable to register %s (Error: %s)', filePath, error);
        }
      }

      generators.push({ resolved: filePath, namespace: namespace!, filePath, packagePath, registered: false });
      return false;
    });

    return generators;
  }

  /**
   * Get the module registered under the given namespace
   * @param  {String} namespace
   * @param  options.env - The environment to import the generator in
   * @return {Module}
   */
  async get(namespace: string, options?: StoreEnvironmentOptions): Promise<GetGeneratorConstructor | undefined> {
    return this.getMeta(namespace)?.importGenerator(options);
  }

  /**
   * Get the meta registered under the given namespace
   * @param  {String} namespace
   * @param  options.env - The environment to bind the meta to
   */
  getMeta(namespace: string, options?: StoreEnvironmentOptions): StoreGeneratorMeta | undefined {
    return this.bindMeta(this._meta[namespace], options);
  }

  /**
   * Returns the list of registered namespace.
   * @return {Array} Namespaces array
   */
  namespaces() {
    return Object.keys(this._meta);
  }

  /**
   * Get the stored generators meta data
   * @param  options.env - The environment to bind the metas to
   * @return {Object} Generators metadata
   */
  getGeneratorsMeta(options?: StoreEnvironmentOptions): Record<string, StoreGeneratorMeta> {
    const env = options?.env;
    if (!env || env === this.environment) {
      return this._meta;
    }

    // Bound as they are read. It is a view of the record of the store, as the record itself is what is returned
    // otherwise: what is set goes to the store.
    return new Proxy(this._meta, {
      get: (target, property, receiver) => {
        const meta = Reflect.get(target, property, receiver);
        return typeof property === 'string' && meta ? this.bindMeta(meta, { env }) : meta;
      },
    });
  }

  /**
   * Store a package under the namespace key
   * @param {String}     packageNS - The key under which the generator can be retrieved
   * @param {String}   packagePath - The package path
   */
  addPackage(packageNS: string, packagePath: string) {
    if (this._packagesPaths[packageNS]) {
      // Yo environment allows overriding, so the last added has preference.
      if (this._packagesPaths[packageNS][0] !== packagePath) {
        const packagePaths = this._packagesPaths[packageNS];
        debug(
          'Overriding a package with namespace %s and path %s, with path %s',
          packageNS,
          this._packagesPaths[packageNS][0],
          packagePath,
        );
        // Remove old packagePath
        const index = packagePaths.indexOf(packagePath);
        if (index !== -1) {
          packagePaths.splice(index, 1);
        }

        packagePaths.splice(0, 0, packagePath);
      }
    } else {
      this._packagesPaths[packageNS] = [packagePath];
    }
  }

  /**
   * Get the stored packages namespaces with paths.
   * @return {Object} Stored packages namespaces with paths.
   */
  getPackagesPaths() {
    return this._packagesPaths;
  }

  /**
   * Store a package ns
   * @param {String} packageNS - The key under which the generator can be retrieved
   */
  addPackageNamespace(packageNS: string) {
    if (!this._packagesNS.includes(packageNS)) {
      this._packagesNS.push(packageNS);
    }
  }

  /**
   * Get the stored packages namespaces.
   * @return {Array} Stored packages namespaces.
   */

  getPackagesNS(): string[] {
    return this._packagesNS;
  }

  /**
   * The meta of the package of a namespace: of a package, at its last added path (see `addPackage`), or of a
   * generator, at its packagePath. A package keeps its paths when its generators are replaced, like by mocked ones.
   * @param namespace - namespace of a package or of a generator
   */
  getPackageMeta(namespace: string): StorePackageMeta | undefined {
    let packageNamespace: string | undefined;
    let packagePath: string | undefined;
    if (namespace.includes(':')) {
      ({ packageNamespace, packagePath } = this._meta[namespace] ?? {});
    } else {
      packageNamespace = namespace;
      packagePath = this._packagesPaths[namespace]?.[0];
    }

    if (!packageNamespace || !packagePath) {
      return undefined;
    }

    return {
      packageNamespace,
      packagePath,
      getPackageJson: <T = Record<string, any>>() => this.getPackageJson<T>(packagePath),
      getPackageVersion: () => this.getPackageVersion(packagePath),
    };
  }

  /**
   * `yeoman.meta.packageVersion` of the package.json of packagePath, or its `version`.
   */
  private getPackageVersion(packagePath?: string): string | undefined {
    const packageJson = this.getPackageJson<{ version?: string; yeoman?: { meta?: { packageVersion?: string } } }>(packagePath);
    return packageJson?.yeoman?.meta?.packageVersion ?? packageJson?.version;
  }

  /**
   * Read a package.json from packagePath. Parsed results are cached by packagePath.
   */
  private getPackageJson<T = Record<string, any>>(packagePath?: string): T | undefined {
    if (!packagePath) {
      return undefined;
    }

    if (!this._packagesJson.has(packagePath)) {
      let packageJson: unknown;
      try {
        packageJson = JSON.parse(readFileSync(join(packagePath, 'package.json'), 'utf8'));
      } catch {
        packageJson = undefined;
      }

      this._packagesJson.set(packagePath, packageJson);
    }

    return this._packagesJson.get(packagePath) as T | undefined;
  }

  /**
   * The meta of the store sharing its operations with the given meta, coming from the store it was cloned from or from
   * one of its clones, or the given meta.
   */
  private ownMeta<M extends StoreGeneratorMeta>(meta: M | undefined): M | undefined {
    if (!meta) {
      return meta;
    }

    const own = this._meta[meta.namespace];
    return own && own !== meta && getOperations(own) === getOperations(meta) ? (own as M) : meta;
  }

  /**
   * The functions of a meta that need an environment, defaulting to the given one.
   */
  private bindMetaFunctions(meta: StoreGeneratorMeta, env: BaseEnvironment): BoundFunctions {
    return this.createMetaFunctions(getOperations(meta), () => env);
  }

  /**
   * The functions of a meta, running its operations in the environment passed as `{ env }`, or the default one.
   */
  private createMetaFunctions(operations: MetaOperations, getEnvironment: () => BaseEnvironment | undefined): BoundFunctions {
    return {
      importGenerator: (({ env = getEnvironment() }: StoreEnvironmentOptions = {}) =>
        operations.importGenerator(env)) as BoundFunctions['importGenerator'],
      instantiate: async (arguments_, options, { env = getEnvironment() } = {}) => operations.instantiate(arguments_, options, env),
      instantiateHelp: async ({ env = getEnvironment() } = {}) => operations.instantiate([], { help: true }, env),
    };
  }

  private getFactory(module: any) {
    // CJS is imported in default, for backward compatibility we support a Generator exported as `module.exports = { default }`
    return module.createGenerator ?? module.default?.createGenerator ?? module.default?.default?.createGenerator;
  }

  private _getGenerator<G extends BaseGenerator>(
    module: any,
    meta: BaseGeneratorMeta,
    generatorMeta: BaseGeneratorMeta | undefined,
  ): GetGeneratorConstructor<G> & BaseGeneratorConstructorMeta {
    const Generator = module.default?.default ?? module.default ?? module;
    if (typeof Generator !== 'function') {
      throw new TypeError("The generator doesn't provide a constructor.");
    }

    // Kept for compatibility, the environment instantiates from the meta: the class is shared by the metas of its module.
    Object.assign(Generator, meta);
    Generator._meta = generatorMeta;
    return Generator;
  }
}
