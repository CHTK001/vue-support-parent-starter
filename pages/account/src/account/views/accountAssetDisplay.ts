/**
 * 账号资产展示纯逻辑：种类/用途/归属筛选、关键词高亮、临时租期与凭据生命周期。
 *
 * <p>页面只负责响应式状态、接口编排与渲染；这里不依赖 Vue，
 * 语义与拆分前逐字一致。需要页面状态的判定（种类分类函数、到期时间读取、
 * 时间格式化）改由参数传入，不在模块内偷读全局状态。</p>
 *
 * @author CH
 * @since 4.0.0.42
 */
import type { SysAccount, SysAccountAppKey, SysAccountCookie } from "../api/account";

/** 生命周期徽标色调（与索引行 tagTone 同口径） */
export type LifecycleTone = "ok" | "warn" | "bad" | "idle";

/** 生命周期判定结果 */
export interface LifecycleInfo {
  tag: string;
  tone: LifecycleTone;
  hint: string;
}

/** 种类筛选命中（临时种类判定由页面传入的分类函数给出） */
export function matchKindOf(row: SysAccount, kindFilter: string, isTempMail: (row: SysAccount) => boolean, isTempPhone: (row: SysAccount) => boolean): boolean {
  if (kindFilter === "all") return true;
  if (kindFilter === "TEMP_MAIL") return isTempMail(row);
  if (kindFilter === "TEMP_PHONE") return isTempPhone(row);
  return row.kind === kindFilter;
}

/** 用途筛选命中（能力键读取由页面传入） */
export function matchUsageOf(row: SysAccount, usageFilter: string, readCapabilityKeys: (config: SysAccount["config"], kind: SysAccount["kind"]) => string[]): boolean {
  return usageFilter === "all" || readCapabilityKeys(row.config, row.kind).includes(usageFilter);
}

/** 归属筛选命中（shared 表示部署级共享，即 owner 为空） */
export function matchOwnerOf(row: SysAccount, ownerFilter: string): boolean {
  if (ownerFilter === "all") return true;
  if (ownerFilter === "shared") return !row.owner;
  return row.owner === ownerFilter;
}

/** HTML 转义：v-html 前先转义名称与关键词，防止注入 */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch);
}

/** 正则元字符转义：关键词里的 . * 等按字面匹配 */
export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 把索引行名称里的关键词命中部分包上 mark 高亮。
 *
 * <p>先转义再匹配：名称与关键词都按 HTML 实体对齐后替换，注入的只有
 * mark 标签本身，名称内容不会引入未转义的 HTML。</p>
 */
export function highlightNameOf(name: string, keyword: string): string {
  const escaped = escapeHtml(name || "");
  const kw = keyword.trim();
  if (!kw) return escaped;
  const pattern = escapeRegExp(escapeHtml(kw));
  return escaped.replace(new RegExp(pattern, "gi"), hit => `<mark class="idx-hit">${hit}</mark>`);
}

/**
 * 临时资源租期预警档位：已过期 → bad；不足 24 小时 → warn；其余 ok。
 *
 * <p>临时邮箱 / 手机号都是短租期资源，只有「过期」一个红色态时，
 * 「还剩 3 小时」和「还剩 5 天」看起来一样安全；24 小时内升级为警告色。</p>
 */
export function tempLeaseTone(expireAt: number): "ok" | "warn" | "bad" {
  if (!expireAt) return "ok";
  const left = expireAt - Date.now();
  if (left <= 0) return "bad";
  return left < 86_400_000 ? "warn" : "ok";
}

/** 不足 1 小时的剩余文案（分钟向上保底 1，避免显示「剩 0m」） */
export function remainMinutesText(left: number): string {
  return `剩 ${Math.max(1, Math.floor(left / 60000))}m`;
}

/** 剩余租期文案（到期时间由调用方读取后传入） */
export function remainTextOf(expireAt: number): string {
  if (!expireAt) return "—";
  const left = expireAt - Date.now();
  if (left <= 0) return "已过期";
  const hours = Math.floor(left / 3600000);
  if (hours >= 1) {
    const minutes = Math.floor((left % 3600000) / 60000);
    return minutes > 0 ? `剩 ${hours}h${minutes}m` : `剩 ${hours}h`;
  }
  return remainMinutesText(left);
}

/**
 * AppKey 生命周期徽标：启停 + 有效期 + 使用痕迹合成一个标签。
 *
 * <p>按 停用 → 已过期 → 即将到期 → 未使用 → 久未使用 → 启用 的优先级判定，
 * 索引行与详情页头共用同一套判定。短时间格式化由页面传入。</p>
 */
export function appKeyLifecycleOf(row: SysAccountAppKey, formatShort: (value?: number | null) => string): LifecycleInfo {
  if (row.status === 0) return { tag: "停用", tone: "idle", hint: "密钥已停用，调用会被拒绝" };
  const now = Date.now();
  if (row.expireAt && row.expireAt <= now) {
    return { tag: "已过期", tone: "bad", hint: `已于 ${formatShort(row.expireAt)} 过期` };
  }
  if (row.expireAt) {
    const days = Math.ceil((row.expireAt - now) / 86_400_000);
    if (days <= 7) {
      return { tag: days <= 1 ? "即将过期" : `${days}天后到期`, tone: "warn", hint: `${formatShort(row.expireAt)} 过期，记得轮换` };
    }
  }
  if (!row.lastUsedAt) return { tag: "未使用", tone: "warn", hint: "创建后从未被调用过" };
  const idleDays = Math.floor((now - row.lastUsedAt) / 86_400_000);
  if (idleDays >= 90) {
    return { tag: "久未使用", tone: "warn", hint: `最近使用在 ${formatShort(row.lastUsedAt)}，确认是否还需保留` };
  }
  return { tag: "启用", tone: "ok", hint: "使用中" };
}

/**
 * Cookie 生命周期徽标（与 AppKey 同一套优先级，字段口径按 Cookie 调整）。
 *
 * <p>Cookie 没有「最近使用时间」，以 updatedAt 近似活跃度：
 * 停用 → 已过期 → 即将到期（≤7 天）→ 久未更新（≥90 天）→ 启用。</p>
 */
export function cookieLifecycleOf(row: SysAccountCookie, formatShort: (value?: number | null) => string): LifecycleInfo {
  if (row.status === 0) return { tag: "停用", tone: "idle", hint: "Cookie 已停用" };
  const now = Date.now();
  if (row.expireAt && row.expireAt <= now) {
    return { tag: "已过期", tone: "bad", hint: `已于 ${formatShort(row.expireAt)} 过期，需要重新登录获取` };
  }
  if (row.expireAt) {
    const days = Math.ceil((row.expireAt - now) / 86_400_000);
    if (days <= 7) {
      return { tag: days <= 1 ? "即将过期" : `${days}天后到期`, tone: "warn", hint: `${formatShort(row.expireAt)} 过期，记得重新登录续期` };
    }
  }
  const idleDays = Math.floor((now - (row.updatedAt || 0)) / 86_400_000);
  if (row.updatedAt && idleDays >= 90) {
    return { tag: "久未更新", tone: "warn", hint: `最近更新在 ${formatShort(row.updatedAt)}，确认会话是否仍有效` };
  }
  return { tag: "启用", tone: "ok", hint: "使用中" };
}
