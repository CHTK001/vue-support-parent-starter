/**
 * 在线用户账号级聚合（纯函数，无请求、无响应式状态）。
 *
 * <p>后端 `/v2/online/list` 按「在线会话」返回名单，同一账号有多条会话时每行
 * 都会带同一份 `loginDays`（`SysOnlineServiceImpl.enrichLoginActivity` 按
 * 用户名聚合后逐行回填）。统计若逐行求和，同一账号的登录记录会被会话数重复
 * 放大。这里按账号去重后只留一份登录记录再聚合，与表格行展示（逐行原文）
 * 分开：表格仍按会话行展示，统计只认账号。</p>
 *
 * <p>账号键与表格合成键同源：优先 `userId`，缺失时用 `username`（都为空的行
 * 不参与去重统计，单独计会话数）。登录类型文案与表格共用
 * {@link loginTypeLabel}，避免「网页 / WEB」两套写法并存。</p>
 */
import type { OnlineUser } from "../api/types";

/** 登录类型文案（与在线用户表格同一份映射；空值显示「未返回登录方式」） */
export function loginTypeLabel(v: unknown): string {
  const s = String(v ?? "").trim().toUpperCase();
  if (!s) return "未返回登录方式";
  const map: Record<string, string> = {
    WEB: "网页",
    APP: "应用",
    GITEE: "Gitee",
    SMS: "短信",
  };
  return map[s] ?? s;
}

/** 登录类型稳定键（与 {@link loginTypeLabel} 同源派生） */
export function loginTypeKey(v: unknown): string {
  const s = String(v ?? "").trim().toUpperCase();
  return s || "__UNKNOWN__";
}

/** 账号级稳定键：userId 优先，缺失时用 username；都为空返回空串 */
export function accountKeyOf(user: OnlineUser): string {
  const userId = String(user.userId ?? "").trim();
  if (userId) return `id:${userId}`;
  const username = String(user.username ?? "").trim();
  return username ? `name:${username}` : "";
}

/** 一天的登录口径计数（同账号同日多行取最大值，而非求和） */
export interface AccountDayStat {
  total: number;
  success: number;
  fail: number;
}

/** 去重后的账号记录：每账号一份登录日口径 + 其在线会话数 */
export interface OnlineAccountStat {
  /** 账号键（userId 优先） */
  key: string;
  /** 展示用账号文案（用户名优先，缺失回落 userId） */
  label: string;
  /** 该账号的在线会话数 */
  sessions: number;
  /** 登录类型稳定键（多会话不一致时取首行，下游分组以多数为准时由聚合方处理） */
  loginTypeKey: string;
  /** 登录类型文案 */
  loginTypeLabel: string;
  /** 日期 → 该账号当日登录口径（同日多行取最大值） */
  days: Map<string, AccountDayStat>;
}

/**
 * 按账号去重聚合（保序：首次出现的账号在前）。
 *
 * 同账号多行 `loginDays` 是同一份登录日志的回填副本，逐行求和会按会话数
 * 放大 N 倍；这里同账号同一天取最大值（副本应相等，取最大防后端逐行微差）。
 */
export function aggregateOnlineAccounts(users: OnlineUser[]): OnlineAccountStat[] {
  const byKey = new Map<string, OnlineAccountStat>();
  const order: string[] = [];
  for (const user of users) {
    const key = accountKeyOf(user);
    if (!key) continue;
    let stat = byKey.get(key);
    if (!stat) {
      stat = {
        key,
        label: String(user.username ?? "").trim() || String(user.userId ?? "").trim(),
        sessions: 0,
        loginTypeKey: loginTypeKey(user.loginType),
        loginTypeLabel: loginTypeLabel(user.loginType),
        days: new Map(),
      };
      byKey.set(key, stat);
      order.push(key);
    }
    stat.sessions += 1;
    for (const day of user.loginDays ?? []) {
      if (!day?.date) continue;
      const total = Number(day.total ?? 0);
      const success = Number(day.success ?? 0);
      const fail = Number(day.fail ?? 0);
      if (!Number.isFinite(total) || !Number.isFinite(success) || !Number.isFinite(fail)) {
        continue;
      }
      const prev = stat.days.get(day.date);
      if (!prev || total > prev.total) {
        stat.days.set(day.date, { total, success, fail });
      }
    }
  }
  return order.map((key) => byKey.get(key) as OnlineAccountStat);
}

/** 某天全体账号（已去重）的登录口径合计 */
export function sumAccountsOnDay(accounts: OnlineAccountStat[], dayKey: string): AccountDayStat {
  let total = 0;
  let success = 0;
  let fail = 0;
  for (const account of accounts) {
    const day = account.days.get(dayKey);
    if (!day) continue;
    total += day.total;
    success += day.success;
    fail += day.fail;
  }
  return { total, success, fail };
}
