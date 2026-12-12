/**
 * 供应商余额展示纯逻辑：金额/占比格式化、资源池与订阅/Copilot/Coarena 视图归一。
 *
 * <p>页面只负责响应式状态、接口编排与渲染；这里不依赖 Vue，
 * 语义与拆分前逐字一致。秒级时钟改由参数传入，模块不自启定时器。</p>
 *
 * @author CH
 * @since 4.0.0.42
 */

/** 单条 Key 读数（后端 creditOfKey 的行结构） */
export interface CreditRow {
  index: number;
  mask: string;
  ok: boolean;
  source?: string;
  remain?: number | string | null;
  used?: number | string | null;
  total?: number | string | null;
  currency?: string | null;
  parts?: Array<{ label?: string; amount?: number | string | null; currency?: string | null }>;
  error?: string;
  /** 供应商专属结构化数据（按 source 区分形态） */
  extra?: Record<string, unknown> & {
    plan?: Record<string, unknown> | string;
    pools?: Array<Record<string, unknown>>;
    pools_title?: string;
    unit?: string;
    [key: string]: unknown;
  };
}

/** 金额：不写千分位、不带货币符号，货币用码单独显示（与渠道管理页一致） */
export function money(value: unknown): string {
  const n = Number(value);
  if (value === null || value === undefined || !Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  const digits = abs >= 100 ? 0 : abs >= 1 ? 2 : 4;
  return n.toFixed(digits);
}

/** 余额分档口径：≤20% 低（红）、≤50% 中（琥珀），其余默认主色 */
export function toneClass(percent: number | null | undefined): Record<string, boolean> {
  const n = Number(percent);
  if (percent === null || percent === undefined || !Number.isFinite(n)) return {};
  if (n <= 20) return { "is-low": true };
  if (n <= 50) return { "is-mid": true };
  return {};
}

/** 剩余占比：没有总量（或总量为 0）时返回 null，不画 0% 的条 */
export function percentOf(remain: unknown, total: unknown): number | null {
  const r = Number(remain);
  const t = Number(total);
  if (!Number.isFinite(r) || !Number.isFinite(t) || t <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((r / t) * 100)));
}

/** 数值归一：转不成有限数时为 null */
export function numOrNull(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** 吸底条胶囊悬浮说明 */
export function pillTitleOf(row: CreditRow & { usageText?: string; keyUsageText?: string; metrics?: Array<{ label?: string; amount?: number | string | null; currency?: string | null }>; usedLabel?: string }): string {
  if (!row.ok) return `${row.mask}：${row.error || "未查到读数"}`;
  if (row.usageText) return `${row.mask}：今日已用 ${row.usageText}`;
  if (row.keyUsageText) return `${row.mask}：${row.keyUsageText}`;
  const bits = [
    `剩余 ${money(row.remain)}`,
    `${row.usedLabel || "已用"} ${money(row.used)}`,
    `总量 ${money(row.total)}${row.currency ? " " + row.currency : ""}`,
  ];
  for (const m of row.metrics ?? []) {
    bits.push(`${m.label || "读数"} ${money(m.amount)}${m.currency ? " " + m.currency : ""}`);
  }
  return `${row.mask}：` + bits.join("，");
}

/** 指标格悬浮说明 */
export function metricTitleOf(m: { label?: string; amount?: number | string | null; currency?: string | null }): string {
  return `${m.label || "读数"}：${money(m.amount)}${m.currency ? " " + m.currency : ""}`;
}

/** 资源池窗口视图（SenseNova / z.ai）：每个池按滚动窗口给剩余读数 + 赠送余额 */
export interface PoolWindowView {
  label: string;
  remaining: number | null;
  limit: number | null;
  percent: number | null;
  reset: string;
}
export interface PoolView {
  name: string;
  windows: PoolWindowView[];
  grant: number | null;
}

/** 单个窗口 → 视图：数值统一转数；percent 优先用后端算好的，缺失时按剩余/上限算 */
export function poolWindowViewOf(label: string, w: Record<string, unknown>): PoolWindowView {
  const remaining = numOrNull(w.remaining);
  const limit = numOrNull(w.limit);
  const percent = typeof w.percent === "number" ? w.percent : percentOf(remaining, limit);
  // 重置时间两套字段口径：z.ai 通用窗口数组是 reset，SenseNova 固定窗口是 reset_at
  return { label, remaining, limit, percent, reset: String(w.reset_at || w.reset || "") };
}

/**
 * 把后端 extra.pools 归一成模板友好的窗口视图。
 *
 * <p>没有该结构（或解析后为空）时返回空数组，模板回退到通用 metrics 徽章。</p>
 */
export function poolsOf(row: CreditRow): PoolView[] {
  const pools = row.extra?.pools;
  if (!Array.isArray(pools) || !pools.length) return [];
  const views: PoolView[] = [];
  for (const raw of pools) {
    if (!raw || typeof raw !== "object") continue;
    const pool = raw as Record<string, unknown>;
    const name = String(pool.name || pool.id || "资源池");
    const windows: PoolWindowView[] = [];
    if (Array.isArray(pool.windows)) {
      for (const w of pool.windows) {
        if (!w || typeof w !== "object") continue;
        windows.push(poolWindowViewOf(String((w as Record<string, unknown>).label || "窗口"), w as Record<string, unknown>));
      }
    } else {
      for (const [key, label] of [["window_7d", "7 天"], ["window_5h", "5 小时"]] as const) {
        const w = pool[key];
        if (!w || typeof w !== "object") continue;
        windows.push(poolWindowViewOf(label, w as Record<string, unknown>));
      }
    }
    const grant = numOrNull(pool.grant_balance);
    if (!windows.length && grant === null) continue;
    views.push({ name, windows, grant });
  }
  return views;
}

/** 池视图标题：z.ai 等 extra.pools_title 优先，缺省仍是 SenseNova 的「资源池明细」 */
export function poolsTitleOf(row: CreditRow): string {
  return String(row.extra?.pools_title || "资源池明细");
}

/** 订阅视图（sub2api）：每个订阅一个额度窗口 + 状态 / 到期 */
export interface SubView {
  name: string;
  status: string;
  statusLabel: string;
  statusTone: "ok" | "warn" | "off";
  active: boolean;
  expires: string;
  expiresText: string;
  expiresAt: number | null;
  totalMs: number | null;
  windowKey: string;
  window: string;
  usage: number | null;
  limit: number | null;
  remain: number | null;
  percent: number | null;
}

const SUB_WINDOW_LABELS: Record<string, string> = {
  monthly: "月",
  weekly: "周",
  daily: "日",
  mixed: "混合",
};

const SUB_STATUS_LABELS: Record<string, string> = {
  active: "生效中",
  expired: "已过期",
  cancelled: "已取消",
  pending: "待生效",
};

/** 到期时间短展示：能解析成日期的取「YYYY-MM-DD」，其余原样返回 */
export function subExpiresTextOf(value: string): string {
  const t = Date.parse(value);
  if (!Number.isFinite(t)) return value;
  const d = new Date(t);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 倒计时环的周长（r=8 的圆）：stroke-dasharray / stroke-dashoffset 都用它 */
export const SUB_RING_LEN = 2 * Math.PI * 8;

const SUB_WINDOW_MS: Record<string, number> = {
  monthly: 30 * 86400000,
  weekly: 7 * 86400000,
  daily: 86400000,
};

/** 剩余时长文案（时钟由页面传入）：整秒跳动 */
export function countdownTextOf(sub: SubView, now: number): string {
  if (sub.expiresAt === null) return "";
  const remain = sub.expiresAt - now;
  if (remain <= 0) return "已到期";
  const total = Math.floor(remain / 1000);
  const days = Math.floor(total / 86400);
  const pad = (n: number) => String(n).padStart(2, "0");
  const clock = `${pad(Math.floor((total % 86400) / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
  return days > 0 ? `剩 ${days}天 ${clock}` : `剩 ${clock}`;
}

/** 倒计时分色：余量充足绿 / 不足一天琥珀 / 已到期红 */
export function countdownToneOf(sub: SubView, now: number): "ok" | "warn" | "off" {
  if (sub.expiresAt === null || sub.expiresAt <= now) return "off";
  return sub.expiresAt - now < 86400000 ? "warn" : "ok";
}

/** 倒计时环的剩余占比：剩余时长 / 订阅总周期，夹在 0..1 */
export function countdownFractionOf(sub: SubView, now: number): number {
  if (sub.expiresAt === null) return 0;
  const remain = Math.max(0, sub.expiresAt - now);
  const total = sub.totalMs && sub.totalMs > 0
    ? sub.totalMs
    : (SUB_WINDOW_MS[sub.windowKey] || 30 * 86400000);
  return Math.min(1, remain / total);
}

/** 余额令牌到期分色阈值：剩 30 分钟内转琥珀 */
export const TOKEN_WARN_MS = 30 * 60 * 1000;

/** 余额令牌（JWT）到期视图（时钟由页面传入） */
export function tokenExpiryOf(row: CreditRow, now: number): { at: number | null; text: string; tone: "ok" | "warn" | "off" } {
  const at = Number(row.extra?.expires_at);
  if (!Number.isFinite(at) || at <= 0) return { at: null, text: "", tone: "ok" };
  const remain = at - now;
  if (remain <= 0) return { at, text: "令牌已过期", tone: "off" };
  const pad = (n: number) => String(n).padStart(2, "0");
  if (remain < 3600000) {
    const totalSec = Math.floor(remain / 1000);
    return { at, text: `令牌剩 ${pad(Math.floor(totalSec / 60))}:${pad(totalSec % 60)}`, tone: "warn" };
  }
  const totalMin = Math.floor(remain / 60000);
  const days = Math.floor(totalMin / 1440);
  const clock = `${pad(Math.floor((totalMin % 1440) / 60))}:${pad(totalMin % 60)}`;
  const tone = remain < TOKEN_WARN_MS ? "warn" : "ok";
  return { at, text: days > 0 ? `令牌剩 ${days}天 ${clock}` : `令牌剩 ${clock}`, tone };
}

/** 到期徽章的悬浮说明（完整到期时刻） */
export function tokenExpiryTitleOf(row: CreditRow): string {
  const at = Number(row.extra?.expires_at);
  return Number.isFinite(at) && at > 0 ? `余额令牌到期时间：${new Date(at).toLocaleString()}` : "";
}

/** 把后端 extra.subscriptions 归一成模板友好的订阅视图 */
export function subsOf(row: CreditRow): SubView[] {
  const subs = row.extra?.subscriptions;
  if (!Array.isArray(subs) || !subs.length) return [];
  const views: SubView[] = [];
  for (const raw of subs) {
    if (!raw || typeof raw !== "object") continue;
    const sub = raw as Record<string, unknown>;
    const usage = numOrNull(sub.usage);
    const limit = numOrNull(sub.limit);
    let remain = numOrNull(sub.remain);
    if (remain === null && limit !== null && usage !== null) remain = limit - usage;
    if (remain === null && usage === null) continue;
    const status = String(sub.status || "").trim();
    const statusKey = status.toLowerCase();
    const expiresRaw = String(sub.expires_at || "");
    const expiresAt = Number.isFinite(Date.parse(expiresRaw)) ? Date.parse(expiresRaw) : null;
    const startsRaw = String(sub.starts_at || "");
    const startsAt = Number.isFinite(Date.parse(startsRaw)) ? Date.parse(startsRaw) : null;
    const windowKey = String(sub.window || "");
    views.push({
      name: String(sub.group || "订阅"),
      status,
      statusLabel: SUB_STATUS_LABELS[statusKey] || status,
      statusTone: statusKey === "" || statusKey === "active" ? "ok" : statusKey === "pending" ? "warn" : "off",
      active: statusKey === "" || statusKey === "active",
      expires: expiresRaw,
      expiresText: subExpiresTextOf(expiresRaw),
      expiresAt,
      totalMs: expiresAt !== null && startsAt !== null && expiresAt > startsAt ? expiresAt - startsAt : null,
      windowKey,
      window: SUB_WINDOW_LABELS[windowKey] || "",
      usage,
      limit,
      remain,
      percent: percentOf(remain, limit),
    });
  }
  return views;
}

const COPILOT_PLAN_LABELS: Record<string, string> = {
  free_limited_copilot: "Copilot Free",
  copilot_pro: "Copilot Pro",
  copilot_pro_plus: "Copilot Pro+",
  copilot_business: "Copilot Business",
  copilot_enterprise: "Copilot Enterprise",
};

/** Copilot 时刻字段（epoch 秒/毫秒都兼容）→「YYYY-MM-DD HH:mm」；解析不了返回空串 */
export function copilotTimeTextOf(value: unknown): string {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return "";
  const d = new Date(n > 1e12 ? n : n * 1000);
  const pad = (x: number) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Copilot 单项配额视图 */
export interface CopilotQuotaView {
  key: string;
  label: string;
  remaining: number | null;
  used: number | null;
  limit: number | null;
  percent: number | null;
  overText: string;
}

const COARENA_PLAN_LABELS: Record<string, string> = {
  free: "免费档（每日额度）",
  paid: "付费档（credits）",
  suspended: "已停用",
};

/** Coarena 专属视图（extra.mode=coarena）：每日额度与付费余额分开呈现 */
export interface CoarenaView {
  planLabel: string;
  limit: number | null;
  remain: number | null;
  used: number | null;
  percent: number | null;
  credits: number | null;
  requests: number | null;
  rpm: number | null;
  concurrency: number | null;
  resetText: string;
}

/** 把后端 extra 归一成 Coarena 额度视图 */
export function coarenaViewOf(row: CreditRow): CoarenaView | null {
  const extra = row.extra;
  if (!extra || extra.mode !== "coarena") return null;
  if (row.remain === null || row.remain === undefined) return null;
  const limit = numOrNull(extra.usd_per_day);
  const remain = Number(row.remain);
  const used = numOrNull(extra.used_usd);
  const planRaw = typeof extra.plan === "string" ? extra.plan.trim() : "";
  return {
    planLabel: COARENA_PLAN_LABELS[planRaw] || planRaw,
    limit,
    remain: Number.isFinite(remain) ? remain : null,
    used,
    percent: percentOf(remain, limit),
    credits: numOrNull(extra.credits_available_usd),
    requests: numOrNull(extra.requests_today),
    rpm: numOrNull(extra.requests_per_minute),
    concurrency: numOrNull(extra.concurrency),
    resetText: copilotTimeTextOf(extra.resets_at),
  };
}

/** Copilot 专属视图（extra.mode=copilot） */
export interface CopilotView {
  planLabel: string;
  unit: string;
  quotas: CopilotQuotaView[];
  resetText: string;
  expiresText: string;
}

/** 把后端 extra.quotas 归一成 Copilot 配额视图 */
export function copilotViewOf(row: CreditRow): CopilotView | null {
  const extra = row.extra;
  if (!extra || extra.mode !== "copilot") return null;
  const rawQuotas = Array.isArray(extra.quotas) ? extra.quotas : [];
  const quotas: CopilotQuotaView[] = [];
  for (const raw of rawQuotas) {
    if (!raw || typeof raw !== "object") continue;
    const q = raw as Record<string, unknown>;
    const remaining = numOrNull(q.remaining);
    const used = numOrNull(q.used);
    const limit = numOrNull(q.limit);
    const over = used !== null && limit !== null ? used - limit : null;
    quotas.push({
      key: String(q.key || ""),
      label: String(q.label || q.key || "配额"),
      remaining,
      used,
      limit,
      percent: percentOf(remaining, limit),
      overText: over !== null && over > 0 ? `超支 ${money(over)}` : remaining === 0 ? "已用完" : "",
    });
  }
  if (!quotas.length) return null;
  const planRaw = typeof extra.plan === "string" ? extra.plan.trim() : "";
  return {
    planLabel: COPILOT_PLAN_LABELS[planRaw] || planRaw,
    unit: String(extra.unit || "次"),
    quotas,
    resetText: copilotTimeTextOf(extra.reset_at),
    expiresText: copilotTimeTextOf(extra.expires_at),
  };
}

/** 读数单位：extra.unit（如 sensenova 的 tokens）优先，其次币种码 */
export function unitOf(row: CreditRow): string {
  return String(row.extra?.unit || row.currency || "");
}

/** 套餐名（sensenova extra.plan）：对象取 name 字段，字符串原样；取不到返回空串 */
export function planNameOf(row: CreditRow): string {
  const plan = row.extra?.plan as unknown;
  if (!plan) return "";
  if (typeof plan === "string") return plan.trim();
  if (typeof plan === "object") {
    const name = (plan as Record<string, unknown>).name;
    if (typeof name === "string" || typeof name === "number") return String(name).trim();
  }
  return "";
}

/** ModelScope 官网用量口径（extra.mode=usage）：拼出「5 次」这样的展示文本 */
export function usageTextOf(row: CreditRow): string {
  const extra = row.extra;
  if (!extra || extra.mode !== "usage") return "";
  if (row.remain !== null && row.remain !== undefined) return "";
  const used = extra.current_usage_per_day;
  if (used === null || used === undefined || used === "") return "";
  const unit = String(extra.unit || row.currency || "次");
  return `${money(used)} ${unit}`.trim();
}

/** OpenRouter 普通推理 Key 兜底口径（extra.mode=key-usage）：拼出「1.23 USD」 */
export function keyUsageTextOf(row: CreditRow): string {
  const extra = row.extra;
  if (!extra || extra.mode !== "key-usage") return "";
  if (row.remain !== null && row.remain !== undefined) return "";
  const used = extra.key_usage;
  if (used === null || used === undefined || used === "") return "";
  return `${money(used)} ${row.currency || "USD"}`.trim();
}

/** 通用参数芯片 */
export interface ExtraChip { label: string; value: string }

/** 已被专属视图消费的 extra 键：不再重复出现在通用参数芯片里 */
export const EXTRA_CONSUMED_KEYS = new Set(["pools", "pools_title", "subscriptions", "plan", "unit", "mode", "window", "coding_plan", "current_usage_per_day", "request_limit_per_day", "key_usage", "key_limit_remaining", "expires_at", "quotas", "reset_at", "refresh_in", "usd_per_day", "used_usd", "requests_today", "requests_per_minute", "concurrency", "credits_available_usd", "credits_plan"]);

/** 上游返回但没有专属视图的余额参数：压平成「键: 值」小芯片（最多 10 条） */
export function extraChipsOf(row: CreditRow): ExtraChip[] {
  const extra = row.extra;
  if (!extra || typeof extra !== "object") return [];
  const chips: ExtraChip[] = [];
  const push = (label: string, value: unknown) => {
    if (chips.length >= 10) return;
    if (value === null || value === undefined || value === "") return;
    if (typeof value === "object") return;
    chips.push({ label, value: String(value) });
  };
  for (const [key, value] of Object.entries(extra as Record<string, unknown>)) {
    if (EXTRA_CONSUMED_KEYS.has(key)) continue;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      for (const [k2, v2] of Object.entries(value as Record<string, unknown>)) push(`${key}.${k2}`, v2);
    } else {
      push(key, value);
    }
  }
  return chips;
}
