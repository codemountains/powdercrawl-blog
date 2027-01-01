export const bcLog = { ja: 'BC ログ', en: 'Backcountry logs' } as const;
export const previousBcLog = { ja: 'スキーレポート', en: 'Ski reports' } as const;

// microCMS の既存の選択肢と旧リンクを、表示や絞り込みの前に新しい名前に揃える。
export function normalizeCategory(name: string) {
  return name === previousBcLog.ja ? bcLog.ja : name;
}
