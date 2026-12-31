import cloudflare from '@astrojs/cloudflare';
import { defineConfig } from 'astro/config';
import blog from './astro.config.mjs';

// プレビュー専用のルートだけを Worker に含める。
export default defineConfig({
  site: blog.site,
  devToolbar: blog.devToolbar,
  srcDir: './staging',
  outDir: './dist-staging',
  output: 'server',
  session: false,
  adapter: cloudflare({ imageService: 'passthrough', prerenderEnvironment: 'node' }),
});
