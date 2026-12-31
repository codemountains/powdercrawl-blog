import { copyFile, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  cleanBuildOutputDir, getWorkerBundleDir, writeAssets, writeRootConfig, writeWorkerConfig,
} from '@cloudflare/build-output-utils';
import config from '../cloudflare.config.ts';

// cf deploy ./dist は静的ファイル専用。依存のない Worker と Astro の出力を一緒に配布する。
const root = resolve(import.meta.dirname, '..');
const buildContext = { isPreview: false, mode: 'production' };
const { worker } = config(buildContext);
const mainModule = worker.entrypoint;
const bundle = getWorkerBundleDir(root);

await cleanBuildOutputDir(root);
await mkdir(bundle, { recursive: true });
await copyFile(join(root, mainModule), join(bundle, mainModule));
await writeAssets({ root, sourceDirectory: join(root, 'dist') });
await writeWorkerConfig({
  root,
  config: worker,
  manifest: { type: 'complete', mainModule, modules: { [mainModule]: { type: 'esm' } } },
});
await writeRootConfig({ root, buildContext });
