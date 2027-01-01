import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';

const categories = [
  { ja: 'アップデート情報', en: 'Updates', background: 'updates.svg' },
  { ja: '活用方法', en: 'Guides', background: 'updates.svg' },
  { ja: '開発ノート', en: 'Dev notes', background: 'background.svg' },
  { ja: 'BC ログ', en: 'Backcountry logs', background: 'ski-reports.svg' },
];

const { id, title, category: inputCategory, lang, showCategory = true, brand = true } = JSON.parse(readFileSync(0, 'utf8'));
if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error('記事IDが不正です。');
if (title !== null && (typeof title !== 'string' || !title.trim())) {
  throw new Error('タイトルを指定してください。省略する場合は null を使います。');
}
if (lang !== undefined && lang !== 'ja' && lang !== 'en') throw new Error('lang は ja または en を指定してください。');
if (typeof showCategory !== 'boolean') throw new Error('showCategory には真偽値を指定してください。');
if (typeof brand !== 'boolean') throw new Error('brand には真偽値を指定してください。');

// microCMS の選択肢が旧名でも画像には新しいラベルを表示する。
const category = inputCategory === 'スキーレポート' ? 'BC ログ'
  : inputCategory === 'Ski reports' ? 'Backcountry logs' : inputCategory;
// 以前の入力形式（英語のカテゴリー名を直接指定）も同じ背景に対応させる。
const theme = categories.find(({ ja, en }) => category === ja || category === en);
if (!theme && (category != null || (title !== null && showCategory))) {
  throw new Error(`カテゴリーを指定してください（${categories.map(c => c.ja).join('、')}）。`);
}
const categoryLabel = showCategory && theme ? (lang ? theme[lang] : category) : null;

// macOS のサンドボックスでも Fontconfig がキャッシュを作れるようにする。
if (process.platform === 'darwin') {
  process.env.XDG_CACHE_HOME ??= tmpdir();
  const fonts = '/opt/homebrew/etc/fonts/fonts.conf';
  if (existsSync(fonts)) process.env.FONTCONFIG_FILE ??= fonts;
}
const { default: sharp } = await import('sharp');

const assets = resolve(import.meta.dirname, '../assets');
const background = theme
  ? sharp(resolve(assets, theme.background))
  : sharp({ create: { width: 1536, height: 1024, channels: 3, background: 'white' } });
const { width } = await background.metadata();
const layers = [];

// 上下を切り抜く記事カードでも、タイトル・カテゴリー・ロゴをすべて表示する。
function place(input, { width: w, height: h }, centerY) {
  layers.push({ input, left: Math.round((width - w) / 2), top: Math.round(centerY - h / 2) });
}

const family = process.platform === 'darwin' ? 'Hiragino Sans' : 'Noto Sans CJK JP';
const badgeHeight = 76;
const gap = 62;

function label(value, size, color, options = {}) {
  const safe = value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return sharp({
    text: {
      text: `<span foreground="${color}" lang="ja" font_features="palt=1" weight="700">${safe}</span>`,
      font: `Helvetica Neue, ${family} ${size}`, rgba: true, ...options,
    },
  });
}

async function typeset(title) {
  // 明示した改行は保持。単一行で渡された長い見出しは自動折り返し。
  const wrap = title.includes('\n') ? 'none' : 'word';
  const maxWidth = 1152;
  for (let size = 94; size >= 44; size -= 2) {
    const text = label(title, size, '#0b3a4a', {
      width: maxWidth, align: 'center', wrap, spacing: Math.round(size * 0.31),
    });
    const info = await text.metadata();
    if (info.width <= maxWidth && info.height <= 340) {
      const centerY = 435 + (categoryLabel ? (badgeHeight + gap) / 2 : 0);
      if (categoryLabel) await addCategory(centerY - (info.height + badgeHeight) / 2 - gap);
      place(await text.png().toBuffer(), info, centerY);
      return;
    }
  }
  throw new Error('タイトルが収まりません。文言を変えずに改行位置を調整してください。');
}

async function addCategory(y) {
  const { data, info } = await label(categoryLabel, 35, '#ffffff').png().toBuffer({ resolveWithObject: true });
  const w = info.width + 100;
  if (w > width * 0.8) throw new Error('カテゴリー名が長すぎます。');
  const badge = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${badgeHeight}">
    <rect width="100%" height="100%" rx="${badgeHeight / 2}" fill="#096d86"/></svg>`);
  place(badge, { width: w, height: badgeHeight }, y);
  place(data, info, y);
}

async function addBrand() {
  // 下部中央に、公式の雪の結晶とワードマークを元の配色で配置する。
  const { data, info } = await sharp(resolve(assets, 'powdercrawl-og.png'))
    .trim({ threshold: 1 }).resize(360).png().toBuffer({ resolveWithObject: true });
  place(data, info, 813);
}

if (title !== null) await typeset(title);
if (brand) await addBrand();

const png = await background.composite(layers).png().toBuffer();
const output = resolve('output/eyecatch');
await mkdir(output, { recursive: true });
for (let version = 1; ; version++) {
  const suffix = version === 1 ? '' : `-v${version}`;
  const path = resolve(output, id + suffix + '.png');
  try {
    await writeFile(path, png, { flag: 'wx' });
    console.log(path);
    break;
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
}
