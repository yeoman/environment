# Changelog

## [8.12.1](https://github.com/yeoman/environment/compare/v8.12.0...v8.12.1) (2026-12-18)


### Bug Fixes

* rename the --whitespace option to --ignore-whitespace, the option of the conflicter ([#928](https://github.com/yeoman/environment/issues/928)) ([a758a09](https://github.com/yeoman/environment/commit/a758a091f85b32a7ec61d5c3950e914723fbd2ef))

## [8.12.0](https://github.com/yeoman/environment/compare/v8.11.0...v8.12.0) (2026-12-14)


### Features

* pass the record option on to the conflicter ([#925](https://github.com/yeoman/environment/issues/925)) ([c6d2f3f](https://github.com/yeoman/environment/commit/c6d2f3ffd8482d2c1425cae88678068644bc2fc3))

## [8.11.0](https://github.com/yeoman/environment/compare/v8.10.1...v8.11.0) (2026-12-14)


### Features

* commit with the commit transform of @yeoman/conflicter ([#923](https://github.com/yeoman/environment/issues/923)) ([2b9f078](https://github.com/yeoman/environment/commit/2b9f078558761a2fe82422798810142c8ea4c505))

## [8.10.1](https://github.com/yeoman/environment/compare/v8.10.0...v8.10.1) (2026-12-11)


### Bug Fixes

* commit through the transforms and the filter of the conflicter ([#918](https://github.com/yeoman/environment/issues/918)) ([986b800](https://github.com/yeoman/environment/commit/986b800118ec1f73cb75cd140c9f3473f8acc86e))
* honor skipYoResolve in the commit ([#909](https://github.com/yeoman/environment/issues/909)) ([c4a98c1](https://github.com/yeoman/environment/commit/c4a98c18e9ee9bda0b453c8622491c8b975f36c0))
* look up local generators and resolve relative paths from the cwd of the environment ([#906](https://github.com/yeoman/environment/issues/906)) ([f63adb5](https://github.com/yeoman/environment/commit/f63adb53a3780194381b6447c644e2508ce5042f))
* notify the generators of the run and the end through one listener each ([#910](https://github.com/yeoman/environment/issues/910)) ([98b1f70](https://github.com/yeoman/environment/commit/98b1f70baa7ba62d767c2bb25d46f7e7a131c2da))
* pass the arguments and options of the legacy composeWith signatures ([#911](https://github.com/yeoman/environment/issues/911)) ([01be5f4](https://github.com/yeoman/environment/commit/01be5f4e34e3ff9e328a65bc92e1a36797ba052d))
* point the types of the package at index.d.ts ([#913](https://github.com/yeoman/environment/issues/913)) ([3a773ef](https://github.com/yeoman/environment/commit/3a773ef70c2b32a6741c71b83fdcd20cc9931f15))
* release the listeners of a run on the adapter and the mem-fs once it settles ([#905](https://github.com/yeoman/environment/issues/905)) ([7f49237](https://github.com/yeoman/environment/commit/7f4923701d8f296af9125434f05a3cf7b21fdc8a))
* settle the run when the adapter has no signal or cannot abort ([#908](https://github.com/yeoman/environment/issues/908)) ([28d9371](https://github.com/yeoman/environment/commit/28d937172d7c65ad096a996fee9dc238655552ac))
* **store:** log the generators a lookup cannot register through the adapter ([#914](https://github.com/yeoman/environment/issues/914)) ([564408a](https://github.com/yeoman/environment/commit/564408a2c01c88aa2ed469359360fce3bf7bcbd5))


### Performance Improvements

* find a generator unique by its namespace before creating it again ([#916](https://github.com/yeoman/environment/issues/916)) ([bdb5c2b](https://github.com/yeoman/environment/commit/bdb5c2b2322cb0867802ccff072b7447b197228e))
* **store:** find the global npm paths once per process for the same environment ([#907](https://github.com/yeoman/environment/issues/907)) ([06f3fb5](https://github.com/yeoman/environment/commit/06f3fb54fa681db92667633196ef0c036d1cb00c))
* **store:** share the package.json cache of a store with its clones ([#912](https://github.com/yeoman/environment/issues/912)) ([bff2203](https://github.com/yeoman/environment/commit/bff2203b1498ad4feedc0e7e45bebd231cd2c3a6))

## [8.10.0](https://github.com/yeoman/environment/compare/v8.9.1...v8.10.0) (2026-12-07)


### Features

* accept @yeoman/adapter 6 ([#902](https://github.com/yeoman/environment/issues/902)) ([eae2193](https://github.com/yeoman/environment/commit/eae219328e9fadee1a0840e450a5e66f31b91a2b))

## [8.9.1](https://github.com/yeoman/environment/compare/v8.9.0...v8.9.1) (2026-12-03)


### Bug Fixes

* report a local generator that does not exist ([#898](https://github.com/yeoman/environment/issues/898)) ([78a1593](https://github.com/yeoman/environment/commit/78a1593cd0e208b68cd9a41684226a00a3e7706b))
* report no generator found for a string that is not a namespace ([#900](https://github.com/yeoman/environment/issues/900)) ([37c135a](https://github.com/yeoman/environment/commit/37c135a806de30cb4c4647597108083b947fe316))

## [8.9.0](https://github.com/yeoman/environment/compare/v8.8.0...v8.9.0) (2026-11-20)


### Features

* **store:** add getPackageMeta, the meta of the package of a namespace ([#892](https://github.com/yeoman/environment/issues/892)) ([a001964](https://github.com/yeoman/environment/commit/a001964257e0182618b797a2f03f206bb15aa098))

## [8.8.0](https://github.com/yeoman/environment/compare/v8.7.0...v8.8.0) (2026-11-20)


### Features

* **store:** add getPackageVersion to the meta of the generators ([#890](https://github.com/yeoman/environment/issues/890)) ([e13752a](https://github.com/yeoman/environment/commit/e13752af5f7e1d0191cf8244b1e25d473172ea9c))

## [8.7.0](https://github.com/yeoman/environment/compare/v8.6.0...v8.7.0) (2026-11-19)

### Features

- **deps:** bump @yeoman/transform to v3 and @yeoman/conflicter to v4.3 ([#887](https://github.com/yeoman/environment/issues/887)) ([9bdf938](https://github.com/yeoman/environment/commit/9bdf93881e549de7761bfaa758681c9a4027889a))

## [8.6.0](https://github.com/yeoman/environment/compare/v8.5.1...v8.6.0) (2026-11-16)

### Features

- **deps:** bump undici from 8.11.2 to 8.12.3 ([#881](https://github.com/yeoman/environment/issues/881)) ([e04d8c3](https://github.com/yeoman/environment/commit/e04d8c3fcb0745668cddc5eba297b0e5c72e9a2a))

### Bug Fixes

- instantiate a generator from the meta it was found by ([#883](https://github.com/yeoman/environment/issues/883)) ([0771601](https://github.com/yeoman/environment/commit/07716011767640959aadcae8a872dce42bb92f99))

## [8.5.1](https://github.com/yeoman/environment/compare/v8.5.0...v8.5.1) (2026-10-28)

### Bug Fixes

- **store:** name a package inside node_modules after its folder with usePackageName ([#879](https://github.com/yeoman/environment/issues/879)) ([d7020b2](https://github.com/yeoman/environment/commit/d7020b217a673f1be56a94b418f2b51bacaf2b3c))

## [8.5.0](https://github.com/yeoman/environment/compare/v8.4.0...v8.5.0) (2026-10-21)

### Features

- export the store alone as yeoman-environment/store, without execa ([#871](https://github.com/yeoman/environment/issues/871)) ([503fa16](https://github.com/yeoman/environment/commit/503fa164949e804311dc94903f0d6761e48c58d9))

### Performance Improvements

- import the types only by import type, and load the conflicter, execa and which-package-manager when used ([#875](https://github.com/yeoman/environment/issues/875)) ([37e7a80](https://github.com/yeoman/environment/commit/37e7a80e9aca61ff1f914ccdc10f6454b4f0a54e))

## [8.4.0](https://github.com/yeoman/environment/compare/v8.3.0...v8.4.0) (2026-10-21)

### Features

- **store:** give the metas requireSibling and importSibling, loading the modules next to a generator ([#867](https://github.com/yeoman/environment/issues/867)) ([e827cc6](https://github.com/yeoman/environment/commit/e827cc682159857aa84d2193ecf705cacda46222))

## [8.3.0](https://github.com/yeoman/environment/compare/v8.2.0...v8.3.0) (2026-10-20)

### Features

- pass the namespace with its instance id to the generator as namespaceId ([#863](https://github.com/yeoman/environment/issues/863)) ([68089d9](https://github.com/yeoman/environment/commit/68089d9a09c590ab9fb5bb719740cc4606e72deb))

### Performance Improvements

- drop lodash-es ([#865](https://github.com/yeoman/environment/issues/865)) ([f7774f1](https://github.com/yeoman/environment/commit/f7774f10e7c6ff116a19679d521f66a37191c621))

## [8.2.0](https://github.com/yeoman/environment/compare/v8.1.0...v8.2.0) (2026-10-08)

### Features

- add nestedGenerators lookup option ([#857](https://github.com/yeoman/environment/issues/857)) ([8387994](https://github.com/yeoman/environment/commit/83879947b8bb57929fe4ec0caa34b32626e83d5b))

### Bug Fixes

- keep a generator- inside a package or generator name in the namespace ([#860](https://github.com/yeoman/environment/issues/860)) ([931e742](https://github.com/yeoman/environment/commit/931e7428dacb0b907bbf00e2404044e216eccebf))
- **store:** the namespace of usePackageName as namespaceFromPackageName gives it ([#858](https://github.com/yeoman/environment/issues/858)) ([6a93890](https://github.com/yeoman/environment/commit/6a93890ab03bfaa3ccf502e6592886d861e61db7))

## [8.1.0](https://github.com/yeoman/environment/compare/v8.0.0...v8.1.0) (2026-10-08)

### Features

- **store:** add shared lookup options and clone ([#853](https://github.com/yeoman/environment/issues/853)) ([27abd96](https://github.com/yeoman/environment/commit/27abd96b16c705ae4acb320827b47cd4c0cf8814))
- **store:** add usePackageName lookup option ([#855](https://github.com/yeoman/environment/issues/855)) ([9326398](https://github.com/yeoman/environment/commit/932639891f2f1354825564844e6b62f33f483398))
- **store:** move namespace to the store and clone the store passed to the environment ([#856](https://github.com/yeoman/environment/issues/856)) ([2164b5a](https://github.com/yeoman/environment/commit/2164b5acc6af31c36a39b2c2b0d4b51b4f1e5cb0))

## [8.0.0](https://github.com/yeoman/environment/compare/v7.2.0...v8.0.0) (2026-10-07)

### ⚠ BREAKING CHANGES

- the engines become the ones of fly-import 2 and @npmcli/arborist 10, ^22.22.2 || ^24.15.0 || >=26.0.0: every LTS line is still supported, its releases before 22.22.2 and 24.15.0 are not, nor is Node.js 25.

### Features

- **deps:** bump ip-address from 10.7.0 to 10.7.2 ([#847](https://github.com/yeoman/environment/issues/847)) ([2bced4f](https://github.com/yeoman/environment/commit/2bced4f4a02ba0996d392347e9ff38b75c88c57c))
- fly-import 2, which imports arborist at its first install ([#852](https://github.com/yeoman/environment/issues/852)) ([bc97b40](https://github.com/yeoman/environment/commit/bc97b409ab1975dd11ef5f8d9b1755a8b94fa6ca))

## [7.2.0](https://github.com/yeoman/environment/compare/v7.1.0...v7.2.0) (2026-09-22)

### Features

- **store:** add requireModule to the generator meta ([#841](https://github.com/yeoman/environment/issues/841)) ([70df40f](https://github.com/yeoman/environment/commit/70df40f66e1597fcfedf8eae06c8d33edb9e44f3))

## [7.1.0](https://github.com/yeoman/environment/compare/v7.0.0...v7.1.0) (2026-09-21)

### Features

- **deps:** bump the codeql-action group with 4 updates ([#835](https://github.com/yeoman/environment/issues/835)) ([ab54586](https://github.com/yeoman/environment/commit/ab54586831e6bc8c314c8efe560186c2189630d8))
- **store:** make the generators store independent of an environment ([#839](https://github.com/yeoman/environment/issues/839)) ([79ec1fb](https://github.com/yeoman/environment/commit/79ec1fb8aab7996c544bd9c574f8bc3ab5c424a9))

## [7.0.0](https://github.com/yeoman/environment/compare/v6.3.0...v7.0.0) (2026-09-06)

### ⚠ BREAKING CHANGES

- drop node 20 support ([#825](https://github.com/yeoman/environment/issues/825))

### Features

- **deps:** bump @yeoman/adapter from 4.0.2 to 5.0.0 ([#818](https://github.com/yeoman/environment/issues/818)) ([5ba2faf](https://github.com/yeoman/environment/commit/5ba2fafcc640e98795de4e6615174fb82bd67cb4))
- **deps:** bump chalk from 5.6.2 to 6.0.0 ([#800](https://github.com/yeoman/environment/issues/800)) ([8022351](https://github.com/yeoman/environment/commit/80223510a329815fafaaf8f8c384b12ef6dd0e21))
- **deps:** bump commander from 14.0.3 to 15.0.0 ([#787](https://github.com/yeoman/environment/issues/787)) ([c9a78be](https://github.com/yeoman/environment/commit/c9a78bea54f3bb932057bfb2be7130d7595c50a0))
- **deps:** bump execa from 9.6.1 to 10.0.1 ([#803](https://github.com/yeoman/environment/issues/803)) ([8de893f](https://github.com/yeoman/environment/commit/8de893fde548fafd9ec24017b435a5c9690666a6))
- **deps:** bump mem-fs to v6.0.0 ([#830](https://github.com/yeoman/environment/issues/830)) ([7879627](https://github.com/yeoman/environment/commit/78796278f84b7022872a8f566bc209210834b30f))
- drop node 20 support ([#825](https://github.com/yeoman/environment/issues/825)) ([b93b7b3](https://github.com/yeoman/environment/commit/b93b7b3ca29d2871de6c77312fea6c00ae57b4af))
- update dependencies ([#828](https://github.com/yeoman/environment/issues/828)) ([4100c87](https://github.com/yeoman/environment/commit/4100c8721b20d63ce81ce9d01b722830c1ab4b74))

### Bug Fixes

- bump yeoman-test to v11.8.0 ([#833](https://github.com/yeoman/environment/issues/833)) ([3cd69c7](https://github.com/yeoman/environment/commit/3cd69c74971f4846ec51575b36b8ee6dfd1a0073))

## [6.3.0](https://github.com/yeoman/environment/compare/v6.2.0...v6.3.0) (2026-09-02)

### Features

- accept @yeoman/adapter v5 and mem-fs v6 ([#819](https://github.com/yeoman/environment/issues/819)) ([f8dfc6c](https://github.com/yeoman/environment/commit/f8dfc6c3b955bd5b23936adb0ad06b457ef3e26f))

## [6.2.0](https://github.com/yeoman/environment/compare/v6.1.0...v6.2.0) (2026-08-24)

### Features

- add getPackageJson to meta ([#811](https://github.com/yeoman/environment/issues/811)) ([4d73086](https://github.com/yeoman/environment/commit/4d73086cda03588d4dff65edb1fef8cf9ecfd5d8))
- pass \_meta to generator options ([#810](https://github.com/yeoman/environment/issues/810)) ([838a699](https://github.com/yeoman/environment/commit/838a6997c518d619e03e3a2ad38b5c520745f4f4))

### Bug Fixes

- convert getPackageJson to sync ([#813](https://github.com/yeoman/environment/issues/813)) ([4a0951c](https://github.com/yeoman/environment/commit/4a0951c695779f34c3797cb2d48e04d976074c67))

## [6.1.0](https://github.com/yeoman/environment/compare/v6.0.1...v6.1.0) (2026-04-29)

### Features

- add support to ask customInstallTask ([#770](https://github.com/yeoman/environment/issues/770)) ([136e4f4](https://github.com/yeoman/environment/commit/136e4f49b2593bf3a45296c4a47dd9a282be4deb))
- **deps:** bump @yeoman/namespace from 1.0.1 to 2.1.0 ([#766](https://github.com/yeoman/environment/issues/766)) ([4a3ae84](https://github.com/yeoman/environment/commit/4a3ae84caaa70ae41cf8630d4907f144e3cec7a3))
- extract getFeaturesFromGenerator ([#769](https://github.com/yeoman/environment/issues/769)) ([d244f0c](https://github.com/yeoman/environment/commit/d244f0ca18f1f83ed18320a2eabdcc0f70cec780))
