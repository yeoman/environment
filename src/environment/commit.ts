import type { InputOutputAdapter } from '@yeoman/types';
import type { ConflicterTransformsOptions } from '@yeoman/conflicter';
import createdLogger from 'debug';
import type { Store } from 'mem-fs';
import type { MemFsEditorFile } from 'mem-fs-editor';
import { createCommitTransform } from 'mem-fs-editor/transform';

const debug = createdLogger('yeoman:environment:commit');

/**
 * Commits the MemFs to the disc.
 */
export const commitSharedFsTask = async ({
  adapter,
  conflicterOptions,
  sharedFs,
}: {
  adapter: InputOutputAdapter;
  /** With `skipYoResolve`, the `.yo-resolve` files are ignored. */
  conflicterOptions?: ConflicterTransformsOptions;
  sharedFs: Store<MemFsEditorFile>;
}) => {
  debug('Running commitSharedFsTask');
  // The conflicter is loaded by the commit only.
  const { createConflicterFilter, createConflicterTransforms } = await import('@yeoman/conflicter');
  await sharedFs.pipeline(
    { filter: createConflicterFilter(conflicterOptions) },
    ...createConflicterTransforms(adapter, conflicterOptions),
    createCommitTransform(),
  );
};
