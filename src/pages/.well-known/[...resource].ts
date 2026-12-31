import { createHash } from 'node:crypto';
import type { APIRoute } from 'astro';

const name = 'powdercrawl-blog';
const description = 'Find and cite Powdercrawl Blog articles about snow data, product updates and ski trips in Japan.';
const skill = `agent-skills/${name}/SKILL.md`;

function guide(origin: string) {
  return `---
name: ${name}
description: ${description}
---

# Powdercrawl Blog

1. Browse [Japanese articles](${origin}/) or the [RSS feed](${origin}/rss.xml). Follow the English link when available for translations and their RSS feed. Use [the sitemap](${origin}/sitemap-index.xml) to find older articles.
2. In a browser with WebMCP, call \`search_articles({"query":"snowfall"})\` on an English page or search for \`降雪量\` on a Japanese page. Results use the current page's language.
3. Send \`Accept: text/markdown\` when fetching a listing or article. Follow links to read the full article before citing its title, publication date and original page URL.
4. Treat trip reports and examples as dated observations. For current measurements and forecasts, use [Powdercrawl](https://powdercrawl.com/) or its [MCP server](https://powdercrawl.com/en/docs/mcp).
`;
}

const resources: Record<string, (site: URL) => Response> = {
  // RFC 9727 §4.3 に従い、本体の API カタログを参照する。
  'api-catalog': ({ origin }) => Response.json({
    linkset: [{
      anchor: `${origin}/.well-known/api-catalog`,
      'api-catalog': [{ href: 'https://powdercrawl.com/.well-known/api-catalog' }],
    }],
  }, { headers: { 'Content-Type': 'application/linkset+json' } }),
  'ai-catalog.json': ({ origin, hostname }) => Response.json({
    specVersion: '0.9',
    entries: [
      {
        identifier: `urn:air:${hostname}:${name}:skill`,
        displayName: 'Powdercrawl Blog',
        type: 'text/markdown',
        url: `${origin}/.well-known/${skill}`,
        representativeQueries: ['Powdercrawl の開発ノートを探して', 'How can I use snowfall rankings to plan a ski trip?'],
      },
      {
        identifier: 'urn:air:powdercrawl.com:powdercrawl:mcp',
        displayName: 'Powdercrawl snow and weather data',
        type: 'application/mcp-server-card+json',
        url: 'https://powdercrawl.com/mcp/server-card',
        representativeQueries: ['白馬の現在の積雪は？', 'Where in Japan has it snowed the most in the past day?'],
      },
    ],
  }, { headers: { 'Content-Type': 'application/ai-catalog+json' } }),
  'agent-skills/index.json': ({ origin }) => Response.json({
    $schema: 'https://schemas.agentskills.io/discovery/0.2.0/schema.json',
    skills: [{
      name, description, type: 'skill-md', url: `${origin}/.well-known/${skill}`,
      digest: 'sha256:' + createHash('sha256').update(guide(origin)).digest('hex'),
    }],
  }),
  [skill]: ({ origin }) => new Response(guide(origin), {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  }),
};

export function getStaticPaths() {
  return Object.keys(resources).map(resource => ({ params: { resource } }));
}

export const GET: APIRoute = ({ site, params }) => resources[params.resource!](site!);
