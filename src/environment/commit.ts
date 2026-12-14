import type { InputOutputAdapter } from '@yeoman/types';
import type { ConflicterTransformsOptions } from '@yeoman/conflicter';
import createdLogger from 'debug';
import type { Store } from 'mem-fs';
import type { MemFsEditorFile } from 'mem-fs-editor';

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
  const [{ createConflicterTransforms }, { createCommitTransform }] = await Promise.all([
    import('@yeoman/conflicter'),
    import('@yeoman/conflicter/commit'),
  ]);
  // The transforms check only the pending files, and forward the others to the commit.
  await sharedFs.pipeline(...createConflicterTransforms(adapter, conflicterOptions), createCommitTransform());
};
