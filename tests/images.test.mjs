import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareArticle } from '../src/lib/article.ts';
import { imageSources, socialImage } from '../src/lib/images.ts';

const image = 'https://images.microcms-assets.io/assets/example/snow.png';

test('アイキャッチの AVIF と WebP は同じ幅で配信し、src も縮小する', () => {
  const { src, srcset, avifSrcset } = imageSources(image, 3000, 'article');
  assert.equal(new URL(src).searchParams.get('fm'), 'webp');
  assert.equal(new URL(src).searchParams.get('w'), '720');
  function widths(candidates, format) {
    return candidates.split(', ').map(candidate => {
      const [url, descriptor] = candidate.split(' ');
      const params = new URL(url).searchParams;
      assert.equal(params.get('fm'), format);
      assert.equal(descriptor, params.get('w') + 'w');
      return Number(params.get('w'));
    });
  }
  const webp = widths(srcset, 'webp');
  assert.deepEqual(widths(avifSrcset, 'avif'), webp);
  assert.equal(Math.max(...webp), 1440);
  assert.equal(Math.max(...widths(imageSources(image, 3000, 'card').srcset, 'webp')), 1200);
  assert.deepEqual(widths(imageSources(image, 250, 'feature').srcset, 'webp'), [250]);
});

test('本文は元幅までの候補を生成し、既存クエリ、代替テキストと寸法を保つ', () => {
  const { html } = prepareArticle(
    `<img src="${image}?v=1&amp;fm=png" alt="雪山" width="816" height="389" ` +
    'srcset="https://example.com/a.png 2x" sizes="1px" onerror="alert(1)" loading="eager">',
  );
  assert.ok(html.includes(`src="${image}?v=1&amp;fm=webp&amp;w=720&amp;q=82"`));
  assert.match(html, /srcset="[^"]* 360w, [^"]* 816w"/);
  assert.match(html, /sizes="auto, /);
  assert.match(html, /alt="雪山" width="816" height="389"/);
  assert.match(html, /loading="lazy"/);
  assert.doesNotMatch(html, /example\.com|1px|onerror|eager|fm=png|&amp;amp;/);
});

test('エディタのサイズ指定を尊重し、幅不明の画像には幅記述子を付けない', () => {
  const limited = imageSources(image + '?w=450', 800, 'body');
  assert.equal(new URL(limited.src).searchParams.get('w'), '450');
  assert.match(limited.srcset, / 450w$/);
  const crop = imageSources(image + '?fit=crop&w=400&h=300', 800, 'body');
  assert.equal(crop.srcset, undefined);
  assert.match(crop.src, /fit=crop&w=400&h=300&fm=webp/);
  const { html } = prepareArticle(`<img src="${image}" alt="">`);
  assert.match(html, /fit=max&amp;w=1440&amp;fm=webp/);
  assert.doesNotMatch(html, /srcset|sizes|NaN/);
});

test('外部画像、SVG、GIF は変更せず、本文の入力由来の srcset と sizes は許可しない', () => {
  for (const src of [
    '/images/snow.webp', 'https://example.com/photo.png', 'https://images.microcms-assets.io.example.com/a.jpg',
    'https://user@images.microcms-assets.io/a.png', image + '.SVG?v=1', image + '.gif',
  ]) {
    assert.deepEqual(imageSources(src, 800, 'card'), { src });
    const { html } = prepareArticle(`<img src="${src}" srcset="https://example.org/x 2x" sizes="1px">`);
    assert.ok(html.includes(`src="${src}"`));
    assert.doesNotMatch(html, /srcset|sizes/);
  }
  const { html } = prepareArticle(`<img src="javascript:alert(1)" srcset="${image} 2x">`);
  assert.doesNotMatch(html, /src|alert/);
});

test('SNS 用 JPEG の寸法は元の縦横比を保ち、小さい画像は拡大しない', () => {
  const cover = socialImage({ url: image, width: 1536, height: 1024 });
  assert.equal(cover.width, 1200);
  assert.equal(cover.height, 800);
  assert.equal(new URL(cover.url).searchParams.get('fm'), 'jpg');
  assert.equal(new URL(cover.url).searchParams.get('w'), '1200');
  assert.equal(socialImage({ url: image, width: 480, height: 320 }).width, 480);
});
