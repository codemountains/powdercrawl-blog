import type { APIRoute } from 'astro';
import { sampleMode } from '../lib/posts';

export const GET: APIRoute = ({ site }) => new Response(
  sampleMode ? 'User-agent: *\nDisallow: /\n'
    : `User-agent: *\nContent-Signal: search=yes, ai-input=yes, ai-train=yes\nAllow: /\nSitemap: ${new URL('/sitemap-index.xml', site)}\n`,
  { headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
);
