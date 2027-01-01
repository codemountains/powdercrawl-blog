import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { categoryLabels } from '../src/lib/microcms.ts';

const script = resolve('.agents/skills/powdercrawl-eyecatch/scripts/render.mjs');

function renderer(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'powdercrawl-eyecatch-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  return options => {
    const input = JSON.stringify({ id: 'example', title: 'Powder', ...options });
    const path = execFileSync(process.execPath, [script], { cwd, input, encoding: 'utf8', stdio: 'pipe' });
    return readFileSync(path.trim());
  };
}

test('日英で同じ背景を使い、アップデート情報と活用方法だけが雪の結晶を共有する', t => {
  const render = renderer(t);
  const options = { title: null, brand: false };
  const backgrounds = new Map();
  for (const [i, category] of categoryLabels.ja.entries()) {
    const ja = render({ ...options, id: 'article-ja', category, lang: 'ja' });
    const en = render({ ...options, id: 'article-en', category: categoryLabels.en[i] });
    assert.ok(ja.equals(en), category);
    backgrounds.set(category, ja);
  }
  assert.ok(backgrounds.get('アップデート情報').equals(backgrounds.get('活用方法')));
  // 雪の結晶・雪山・シュプール・カテゴリー未指定の4種類。
  const images = [render(options), ...backgrounds.values()];
  assert.equal(new Set(images.map(image => image.toString('base64'))).size, 4);
});

test('旧名で指定したアイキャッチも BC ログのラベルと背景になる', t => {
  const render = renderer(t);
  for (const [oldName, name] of [['スキーレポート', 'BC ログ'], ['Ski reports', 'Backcountry logs']]) {
    assert.ok(render({ category: oldName }).equals(render({ category: name })));
  }
});

test('言語に合わせたカテゴリーラベルを既定で表示し、明示的に省略できる', t => {
  const render = renderer(t);
  const category = '活用方法';
  const ja = render({ category, lang: 'ja' });
  const en = render({ category, lang: 'en' });
  const hidden = render({ category, showCategory: false });
  assert.ok(!ja.equals(render({ category: 'アップデート情報', lang: 'ja' })));
  assert.ok(!en.equals(render({ category: 'アップデート情報', lang: 'en' })));
  assert.ok(en.equals(render({ category: 'Guides' })));
  assert.ok(!ja.equals(en));
  assert.ok(!hidden.equals(ja) && !hidden.equals(en));
  assert.ok(!hidden.equals(render({ showCategory: false })));
  assert.throws(() => render({}), /カテゴリー/);
  assert.throws(() => render({ category: '未登録' }), /カテゴリー/);
});
