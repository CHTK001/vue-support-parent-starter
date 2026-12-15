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
  const s = normalizeLoginType(v);
  if (!s || s === "UNKNOWN") return "未返回登录方式";
  const map: Record<string, string> = {
    WEB: "网页",
    APP: "应用",
    GITEE: "Gitee",
    GITHUB: "GitHub",
    SMS: "短信",
    EMAIL: "邮箱",
    WECHAT: "微信",
    WECHAT_ENTERPRISE: "企业微信",
    WX_MINI_APP: "微信小程序",
    THIRD_PARTY: "第三方",
    OAUTH2: "OAuth2",
    TENANT: "租户",
    TOKEN: "令牌",
    STUDENT: "学生",
    TEACHER: "教师",
    TEMPORARY: "临时",
    STATIC: "静态账号",
    SYSTEM: "系统",
  };
  return map[s] ?? `其他（${s}）`;
}

/** 登录类型归一：去空白、转大写、下划线化；空值归一为 UNKNOWN */
export function normalizeLoginType(v: unknown): string {
  const s = String(v ?? "")
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "_");
  return s || "UNKNOWN";
}

/** 登录类型稳定键（与 {@link loginTypeLabel} 同源派生） */
export function loginTypeKey(v: unknown): string {
  return normalizeLoginType(v);
}

/** 日维度按登录类型拆分的计数（同一天按类型分别计） */
export interface AccountDayTypeStat {
  total: number;
  success: number;
  fail: number;
}

/** 登录类型键（与稳定键同源，供热度图分组） */
export type LoginTypeKey = string;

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
  /** 该账号在线会话出现过的登录类型键集合 */
  loginTypeKeys: string[];
  /** 日期 → 该账号当日登录口径（同日多行取最大值） */
  days: Map<string, AccountDayStat>;
  /** 日期 → 登录类型键 → 该类型当日计数（热度图按真实类型拆分用） */
  daysByType: Map<string, Map<string, AccountDayTypeStat>>;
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
        loginTypeKeys: [loginTypeKey(user.loginType)],
        days: new Map(),
        daysByType: new Map(),
      };
      byKey.set(key, stat);
      order.push(key);
    }
    stat.sessions += 1;
    const typeKey = loginTypeKey(user.loginType);
    if (!stat.loginTypeKeys.includes(typeKey)) {
      stat.loginTypeKeys.push(typeKey);
    }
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
      // 按类型拆分：同一天同一类型多行取最大值（与总量口径一致，避免会话副本放大）
      // 旧后端未带 loginType 时回落到本会话登录类型，保证热度图仍可按在线类型归组
      const rawDayType = (day as { loginType?: unknown }).loginType;
      const dayType =
        rawDayType != null && String(rawDayType).trim() !== ""
          ? normalizeLoginType(rawDayType)
          : typeKey;
      let typeMap = stat.daysByType.get(day.date);
      if (!typeMap) {
        typeMap = new Map();
        stat.daysByType.set(day.date, typeMap);
      }
      const prevType = typeMap.get(dayType);
      if (!prevType || total > prevType.total) {
        typeMap.set(dayType, { total, success, fail });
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

/** 某天、某登录类型下全体账号（已去重）的登录口径合计 */
export function sumAccountsOnDayByType(
  accounts: OnlineAccountStat[],
  dayKey: string,
  typeKey: string,
): AccountDayStat {
  let total = 0;
  let success = 0;
  let fail = 0;
  const wanted = normalizeLoginType(typeKey);
  for (const account of accounts) {
    const day = account.daysByType.get(dayKey)?.get(wanted);
    if (!day) continue;
    total += day.total;
    success += day.success;
    fail += day.fail;
  }
  return { total, success, fail };
}
