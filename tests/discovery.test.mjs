import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { GET, getStaticPaths } from '../src/pages/.well-known/[...resource].ts';

const site = new URL('https://blog.powdercrawl.com/');
const documents = new Map(getStaticPaths().map(({ params }) => [
  new URL('/.well-known/' + params.resource, site).href, GET({ params, site }),
]));

test('ブログの利用ガイドをカタログとスキル一覧から取得でき、配信バイトのハッシュが一致する', async () => {
  const index = await documents.get(site + '.well-known/agent-skills/index.json').json();
  assert.equal(index.$schema, 'https://schemas.agentskills.io/discovery/0.2.0/schema.json');
  const [skill] = index.skills;
  assert.equal(skill.type, 'skill-md');
  const bytes = await documents.get(skill.url).bytes();
  assert.equal(skill.digest, 'sha256:' + createHash('sha256').update(bytes).digest('hex'));
  const guide = new TextDecoder().decode(bytes);
  assert.ok(guide.startsWith(`---\nname: ${skill.name}\ndescription: ${skill.description}\n---\n`));
  assert.match(guide, /Accept: text\/markdown/);

  const catalog = await documents.get(site + '.well-known/ai-catalog.json').json();
  const [blog, weather] = catalog.entries;
  assert.equal(blog.url, skill.url);
  assert.equal(weather.type, 'application/mcp-server-card+json');
  assert.equal(weather.url, 'https://powdercrawl.com/mcp/server-card');
});

test('API カタログは Powdercrawl 本体のカタログにリンクする', async () => {
  const url = site + '.well-known/api-catalog';
  const { linkset: [entry] } = await documents.get(url).json();
  assert.equal(entry.anchor, url);
  assert.equal(entry['api-catalog'][0].href, 'https://powdercrawl.com/.well-known/api-catalog');
});
