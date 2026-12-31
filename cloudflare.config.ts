import { defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'powdercrawl-blog',
    workersDev: false,
    previewUrls: false,
    compatibilityDate: '2026-12-31',
    assets: { notFoundHandling: '404-page' },
    observability: {
      enabled: true,
      traces: { enabled: true },
      redactQueryString: true,
    },
  },
});
