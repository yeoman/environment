import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { realpathSync, statSync } from 'node:fs';
import process from 'node:process';
import untildify from 'untildify';
import { locatePathSync } from 'locate-path';
import { defaultExtensions } from '../store/index.ts';

/**
 * Resolve a module path
 * @param  specifier - Filepath or module name
 * @param  resolvedOrigin - The path a specifier starting with `.` is relative to the parent folder of
 * @param  cwd       - The folder a relative path is relative to, the cwd of the process by default
 * @return           - The resolved path leading to the module, relative if the specifier is
 */
export function resolveModulePath(specifier: string, resolvedOrigin?: string, cwd = process.cwd()) {
  let maybeResolved = specifier;
  if (maybeResolved.startsWith('.')) {
    if (resolvedOrigin) {
      maybeResolved = resolve(dirname(resolvedOrigin), '..', maybeResolved);
    } else {
      throw new Error(`Specifier ${maybeResolved} could not be calculated`);
    }
  }

  maybeResolved = untildify(maybeResolved);
  maybeResolved = normalize(maybeResolved);

  if (extname(maybeResolved) === '') {
    maybeResolved += sep;
  }

  try {
    let specStat = statSync(resolve(cwd, maybeResolved));
    if (specStat.isSymbolicLink()) {
      specStat = statSync(realpathSync(resolve(cwd, maybeResolved)));
    }

    if (specStat.isFile()) {
      return maybeResolved;
    }

    if (specStat.isDirectory()) {
      return locatePathSync(
        defaultExtensions.map(extension => `index${extension}`).map(file => join(maybeResolved, file)),
        { cwd },
      );
    }
  } catch {
    // ignore error
  }

  throw new Error(`Error resolving ${specifier}`);
}
