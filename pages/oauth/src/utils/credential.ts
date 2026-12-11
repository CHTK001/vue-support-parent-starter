/**
 * 凭据状态机（唯一推导源）。
 *
 * <p>所有视图（列表行 / 健康环 / 到期窗口 / 轨道 / 时间轴 / 检视）一律消费
 * {@link badgeOf} 的结论，禁止各视图自算一套「到期 / 可用 / 额度」判断——
 * 同一凭据在不同视图必须显示同一个状态。</p>
 *
 * <p>状态优先级（原因不同必须分开表达）：</p>
 * <ol>
 *   <li>停用（人为关停，最高优先）</li>
 *   <li>已过期（时间失效）</li>
 *   <li>额度用尽（用量失效；时间失效优先于用量失效）</li>
 *   <li>即将到期（默认 14 天窗口）</li>
 *   <li>有效</li>
 * </ol>
 *
 * @author CH
 * @since 4.0.0.52
 */

import type { CredentialRow } from "../api/oauthApi";

/** 凭据状态（quota 为第五态） */
export type CredentialState = "ok" | "soon" | "expired" | "quota" | "off";

/** 即将到期的窗口（毫秒，14 天） */
export const EXPIRY_SOON_MS = 14 * 24 * 60 * 60 * 1000;

/** 建议轮换阈值（毫秒，90 天未变更） */
export const ROTATE_HINT_DAYS = 90;

export interface CredentialBadge {
  state: CredentialState;
  /** 状态文案 */
  text: string;
  /** 调用上限（0 = 不限制） */
  callLimit: number;
  callCount: number;
  /** 额度消耗比例（0~1；无上限时恒 0） */
  quotaRatio: number;
  /** 额度是否已用尽 */
  quotaExhausted: boolean;
  /** 额度预警（未用尽但已消耗 ≥90%，提醒尽快续期） */
  quotaWarn: boolean;
  /** 额度文案（无上限 = 空串） */
  quotaText: string;
}

/** 状态文案表（列表 / 检视 / 筛选共用） */
export const STATE_TEXT: Record<CredentialState, string> = {
  ok: "有效",
  soon: "即将到期",
  expired: "已过期",
  quota: "额度用尽",
  off: "已停用",
};

/** 状态机优先级排序（停用 > 过期 > 额度用尽 > 即将到期 > 有效） */
const STATE_ORDER: Record<CredentialState, number> = {
  off: 4,
  expired: 3,
  quota: 2,
  soon: 1,
  ok: 0,
};

/**
 * 单条凭据的状态徽标。
 *
 * <p>额度判定必须用「库内真实值」：{@code callLimit > 0 && callCount >= callLimit} 才算用尽；
 * {@code callLimit = 0} 恒不限次。</p>
 */
export function badgeOf(row: CredentialRow): CredentialBadge {
  const limit = Number(row.callLimit ?? 0);
  const used = Number(row.callCount ?? 0);
  const rawRatio = limit > 0 ? used / limit : 0;
  const quotaRatio = Math.max(0, Math.min(1, Number.isFinite(rawRatio) ? rawRatio : 0));
  const quotaExhausted = limit > 0 && used >= limit;
  const quotaWarn = limit > 0 && !quotaExhausted && quotaRatio >= 0.9;
  const quotaText = limit > 0 ? `额度 ${used}/${limit}` : "";

  const now = Date.now();
  let state: CredentialState = "ok";
  if (row.status === 0) state = "off";
  else if (row.expireAt !== null && row.expireAt > 0 && row.expireAt <= now) state = "expired";
  else if (quotaExhausted) state = "quota";
  else if (row.expireAt !== null && row.expireAt > 0 && row.expireAt - now <= EXPIRY_SOON_MS) state = "soon";

  return {
    state,
    text: STATE_TEXT[state],
    callLimit: limit,
    callCount: used,
    quotaRatio,
    quotaExhausted,
    quotaWarn,
    quotaText,
  };
}

/** 数字带汇总（所有视图的计数同源） */
export interface CredentialSummary {
  total: number;
  ok: number;
  soon: number;
  expired: number;
  quota: number;
  off: number;
  /** 健康凭据数（有效 + 即将到期；额度用尽不算健康） */
  healthy: number;
}

export function summarize(rows: CredentialRow[]): CredentialSummary {
  const s: CredentialSummary = { total: rows.length, ok: 0, soon: 0, expired: 0, quota: 0, off: 0, healthy: 0 };
  for (const row of rows) {
    const b = badgeOf(row);
    s[b.state] += 1;
    if (b.state === "ok" || b.state === "soon") s.healthy += 1;
  }
  return s;
}

/** 状态机优先级数值（排序用；越大越紧迫） */
export const stateOrder = (s: CredentialState): number => STATE_ORDER[s];

/**
 * 建议轮换提示：{@code updatedAt ?? createdAt} 超过 90 天且状态为有效 / 即将到期时提示。
 *
 * <p>后端无独立轮换字段，口径是「长期未变更」而非精确轮换时间。</p>
 */
export function rotationHint(row: CredentialRow): boolean {
  const last = row.updatedAt ?? row.createdAt ?? 0;
  if (!last) return false;
  const b = badgeOf(row);
  if (b.state !== "ok" && b.state !== "soon") return false;
  return Date.now() - last > ROTATE_HINT_DAYS * 24 * 60 * 60 * 1000;
}

/** 相对时间文案（数字带「更新于」与检视共用） */
export function relativeTime(ts: number | null): string {
  if (!ts) return "—";
  const diff = Date.now() - ts;
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  if (diff < 30 * 86_400_000) return `${Math.floor(diff / 86_400_000)} 天前`;
  return `${Math.floor(diff / (30 * 86_400_000))} 个月前`;
}

/** 绝对时间（YYYY-MM-DD HH:mm；空值占位） */
export function absoluteTime(ts: number | null): string {
  if (!ts) return "—";
  const d = new Date(ts);
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 剩余有效期文案（无到期 / 已过期 / 剩 N 天） */
export function remainText(row: CredentialRow): string {
  if (row.expireAt === null || row.expireAt <= 0) return "长期";
  const diff = row.expireAt - Date.now();
  if (diff <= 0) return "已过期";
  if (diff < 86_400_000) return "剩不足 1 天";
  return `剩 ${Math.floor(diff / 86_400_000)} 天`;
}
