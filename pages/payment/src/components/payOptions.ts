import { fetchMerchantPage, fetchUserOptions } from "../api/paymentApi";

let cached: Array<{ label: string; value: string }> | null = null;

/** 商户下拉选项（名称 · 编号），复用真实商户台账。 */
export async function loadMerchantSelectOptions(
  _params: Record<string, unknown> = {},
): Promise<Array<{ label: string; value: string }>> {
  if (cached) return cached;
  const collected: Array<{ label: string; value: string }> = [];
  for (let page = 1; page <= 20; page += 1) {
    const result = await fetchMerchantPage({ page, size: 200 });
    const rows = result.data ?? [];
    for (const row of rows) {
      const name = (row.merchantName ?? "").trim() || "商户信息不可用";
      collected.push({ label: `${name} · ${row.merchantNo ?? ""}`.trim(), value: String(row.id) });
    }
    if (rows.length < 200 || collected.length >= (result.total ?? 0)) break;
  }
  cached = collected;
  return collected;
}

/** 强制刷新商户选项缓存。 */
export function clearMerchantSelectOptions(): void {
  cached = null;
}

/** 用户下拉选项（姓名 / 账号），券发放等场景使用。 */
export async function loadUserSelectOptions(params: Record<string, unknown> = {}): Promise<Array<{ label: string; value: string }>> {
  const keyword = String(params.keyword ?? "").trim();
  try {
    const users = await fetchUserOptions({ keyword, limit: 50 });
    return users.map((user) => ({ label: user.nickname || user.username, value: String(user.userId) }));
  } catch { return []; }
}
