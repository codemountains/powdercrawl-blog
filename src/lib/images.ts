import type { Post } from './microcms';

// .frame と各グリッドの列幅。遅延読み込みでは実際の表示幅を優先する。
const sizes = {
  feature: '(max-width: 49.99rem) min(91vw, 100vw - 2.5rem), (max-width: 61.99rem) 44.6vw, min(49.14vw, 37.5rem)',
  card: '(max-width: 38rem) min(91vw, 100vw - 2.5rem), (max-width: 56rem) calc(45.5vw - 0.625rem), min(29vw, 22rem)',
  article: '(max-width: 61.99rem) min(44rem, 91vw, 100vw - 2.5rem), min(45rem, 86vw - 13rem)',
};
export type CoverKind = keyof typeof sizes;

export function imageSizes(kind: CoverKind, lazy: boolean) {
  return lazy ? `auto, ${sizes[kind]}` : sizes[kind];
}

const articleMaxWidth = 1440;
const candidateWidths = [360, 480, 600, 720, 840, 960, 1080, 1200];

export function imageWidths(width: number, kind: CoverKind | 'body') {
  const max = Math.min(width, kind === 'card' ? 1200 : articleMaxWidth);
  return [...candidateWidths.filter(w => w < max), max];
}

function microCMSUrl(src: string) {
  const url = URL.parse(src);
  // SVG は画像 API 非対応。アニメーション GIF も原本を維持する。
  if (!url || url.protocol !== 'https:' || url.host !== 'images.microcms-assets.io' || url.username || url.password ||
      !/\.(?:jpe?g|png|webp|avif|heic|heif)$/i.test(url.pathname)) return;
  return url;
}

function hasCustomSize(url: URL) {
  return ['h', 'fit', 'dpr', 'rect'].some(key => url.searchParams.has(key));
}

const quality = { avif: 65, webp: 82, jpg: 80 };

function imageUrl(url: URL, format: keyof typeof quality, width?: number) {
  const output = new URL(url);
  if (width) output.searchParams.set('w', String(width));
  output.searchParams.set('fm', format);
  output.searchParams.set('q', String(quality[format]));
  return output.href;
}

type Sources = { src: string; srcset?: string; avifSrcset?: string };

export function imageSources(src: string, width: number, kind: CoverKind | 'body'): Sources {
  const url = microCMSUrl(src);
  if (!url) return { src };

  // エディタで指定された高さや切り抜き、倍率を変えない。幅指定は候補の上限にする。
  if (hasCustomSize(url)) return { src: imageUrl(url, 'webp') };
  if (!Number.isSafeInteger(width) || width <= 0) {
    // 元幅が不明な本文画像は拡大せず、実寸を保証できない幅記述子を付けない。
    if (url.searchParams.has('w')) return { src: imageUrl(url, 'webp') };
    url.searchParams.set('fit', 'max');
    return { src: imageUrl(url, 'webp', articleMaxWidth) };
  }

  const limit = Number(url.searchParams.get('w'));
  const max = Number.isSafeInteger(limit) && limit > 0 ? Math.min(width, limit) : width;
  const widths = imageWidths(max, kind);
  const srcset = (format: 'webp' | 'avif') =>
    widths.map(w => `${imageUrl(url, format, w)} ${w}w`).join(', ');
  return {
    src: imageUrl(url, 'webp', Math.min(max, kind === 'card' ? 600 : 720)),
    srcset: srcset('webp'),
    avifSrcset: kind === 'body' ? undefined : srcset('avif'),
  };
}

export function socialImage(image: Post['eyecatch']) {
  const url = microCMSUrl(image.url);
  if (!url || url.searchParams.has('w') || hasCustomSize(url)) return image;
  const width = Math.min(image.width, 1200);
  const height = Math.round(image.height * width / image.width);
  return { url: imageUrl(url, 'jpg', width), width, height };
}
