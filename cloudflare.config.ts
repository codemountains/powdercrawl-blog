import { bindings, defineConfig } from 'cf/config';

export default defineConfig(({ mode }) => ({
  worker: {
    ...(mode === 'staging' ? {
      name: 'powdercrawl-blog-staging',
      workersDev: true,
      compatibilityFlags: ['nodejs_compat'],
      env: {
        MICROCMS_SERVICE_DOMAIN: bindings.secret(),
        MICROCMS_API_KEY: bindings.secret(),
      },
    } : {
      name: 'powdercrawl-blog',
      workersDev: false,
      entrypoint: 'worker.js',
      env: { ASSETS: bindings.assets() },
      assets: {
        notFoundHandling: '404-page',
        runWorkerFirst: [
          '/', '/posts/*', '/page/*', '/category/*',
          '/en/', '/en/posts/*', '/en/page/*', '/en/category/*',
        ],
      },
    }),
    previewUrls: false,
    compatibilityDate: '2026-12-31',
    observability: {
      enabled: true,
      traces: { enabled: true },
      redactQueryString: true,
    },
  },
}));
