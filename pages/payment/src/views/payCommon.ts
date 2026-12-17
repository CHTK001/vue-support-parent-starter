/**
 * 支付管理控制台页面公共助手。
 *
 * <p>枚举 → el-tag 类型映射、金额/时间格式化。全部口径来自后端契约
 * （contracts.md §23 枚举字典），前端只做展示映射，不做业务判定。</p>
 */
import {
  CHANNEL_STATUSES,
  CHANNEL_TYPES,
  MERCHANT_STATUSES,
  ORDER_EVENTS,
  ORDER_ITEM_SOURCES,
  ORDER_STATES,
  PRODUCT_STATUSES,
  RECON_DIFF_TYPES,
  RECON_STATUSES,
  REFUND_STATUSES,
  enumLabel,
} from "../api/paymentApi";
import { getUserInfo, resolveUserDisplayInfo } from "@repo/utils";

export type TagType = "success" | "warning" | "danger" | "info" | "primary";

/**
 * 当前登录用户的操作人名称。
 *
 * <p>人工状态流转（支付成功/失败/完成）、退款、充值、开户这类写操作会把操作人写进后端
 * 状态日志与资金流水；此前页面写死 `"admin"` 导致审计归属失真。这里走框架用户展示口径
 * （昵称 → 登录名 → 用户 ID），取不到（未登录/匿名）回落 `console`，保证日志既有真实归属也不出现空串。</p>
 */
export function currentOperatorName(): string {
  const display = resolveUserDisplayInfo();
  const name = (display.nickname || display.username || "").trim();
  if (name) return name;
  const userId = display.userId === null || display.userId === undefined ? "" : String(display.userId).trim();
  if (userId && userId !== "0") return `用户${userId}`;
  const raw = (getUserInfo<Record<string, unknown>>() ?? {}) as Record<string, unknown>;
  const sysUserId = raw.sysUserId === null || raw.sysUserId === undefined ? "" : String(raw.sysUserId).trim();
  if (sysUserId && sysUserId !== "0") return `用户${sysUserId}`;
  return "console";
}


/** 订单状态 → tag 类型 */
export const ORDER_STATE_TAG: Record<string, TagType> = {
  PENDING: "warning",
  PAYING: "primary",
  PAID: "success",
  COMPLETED: "success",
  CANCELLED: "warning",
  TIMEOUT: "info",
  FAILED: "danger",
  REFUNDING: "warning",
  REFUNDED: "info",
  PARTIALLY_REFUNDED: "warning",
  CLOSED: "info",
  MANUALLY_CLOSED: "danger",
};

/** 商品状态 → tag 类型 */
export const PRODUCT_STATUS_TAG: Record<string, TagType> = {
  ENABLED: "success",
  DISABLED: "info",
};

/** 交易类型 → tag 类型（支付=primary / 退款=danger） */
export const TRANSACTION_TYPE_TAG: Record<string, TagType> = {
  PAY: "primary",
  REFUND: "danger",
};

/** 退款单状态 → tag 类型 */
export const REFUND_STATUS_TAG: Record<string, TagType> = {
  PROCESSING: "warning",
  REFUNDED: "success",
  FAILED: "danger",
};

/** 对账单状态 → tag 类型 */
export const RECON_STATUS_TAG: Record<string, TagType> = {
  MATCHED: "success",
  DIFF: "warning",
  FAILED: "danger",
};

/** 对账差异类型 → tag 类型 */
export const RECON_DIFF_TAG: Record<string, TagType> = {
  LOCAL_MISSING: "warning",
  CHANNEL_MISSING: "info",
  AMOUNT_MISMATCH: "danger",
};

/** 渠道类型 → tag 类型 */
export const CHANNEL_TYPE_TAG: Record<string, TagType> = {
  WECHAT: "success",
  ALIPAY: "primary",
  EPAY: "warning",
  COMPOSITE: "info",
  WALLET: "info",
};

/** 商户状态（Integer）→ tag 类型 */
export const MERCHANT_STATUS_TAG: Record<number, TagType> = {
  0: "warning",
  1: "success",
  2: "info",
  3: "danger",
};

/** 渠道状态（Integer）→ tag 类型 */
export const CHANNEL_STATUS_TAG: Record<number, TagType> = {
  0: "danger",
  1: "success",
};

/** 交易流水状态（Integer：0=失败 1=成功 2=处理中） */
export const TRANSACTION_STATUSES = [
  { value: 0, label: "失败" },
  { value: 1, label: "成功" },
  { value: 2, label: "处理中" },
] as const;

export const TRANSACTION_STATUS_TAG: Record<number, TagType> = {
  0: "danger",
  1: "success",
  2: "warning",
};

/** 交易类型（PAY=支付 / REFUND=退款，源码 recordTransaction 实证） */
export const TRANSACTION_TYPES = [
  { value: "PAY", label: "支付" },
  { value: "REFUND", label: "退款" },
] as const;

/** 钱包订单状态（PENDING/PROCESSING/SUCCESS/FAILED，服务端流转） */
export const WALLET_ORDER_STATUSES = [
  { value: "PENDING", label: "待处理" },
  { value: "PROCESSING", label: "处理中" },
  { value: "SUCCESS", label: "成功" },
  { value: "FAILED", label: "失败" },
] as const;

export const WALLET_ORDER_STATUS_TAG: Record<string, TagType> = {
  PENDING: "warning",
  PROCESSING: "primary",
  SUCCESS: "success",
  FAILED: "danger",
};

/** 钱包账户状态（后端 WalletAccountServiceImpl 仅定义启用=1，其余按停用展示） */
export const WALLET_ACCOUNT_STATUSES = [
  { value: 1, label: "正常" },
  { value: 0, label: "停用" },
] as const;

export const WALLET_ACCOUNT_STATUS_TAG: Record<number, TagType> = {
  1: "success",
  0: "danger",
};

/** 提现审批状态 */
export const WITHDRAW_APPROVAL_STATUSES = [
  { value: "PENDING", label: "待审批" },
  { value: "APPROVED", label: "已通过" },
  { value: "REJECTED", label: "已拒绝" },
] as const;

export const WITHDRAW_APPROVAL_TAG: Record<string, TagType> = {
  PENDING: "warning",
  APPROVED: "success",
  REJECTED: "danger",
};

/** 通用启用/停用状态（优惠券模板、分账接收方）→ tag 类型 */
export const ENABLED_STATUS_TAG: Record<string, TagType> = {
  ENABLED: "success",
  DISABLED: "info",
};

/** 用户优惠券状态 → tag 类型 */
export const COUPON_STATUS_TAG: Record<string, TagType> = {
  UNUSED: "primary",
  FROZEN: "warning",
  USED: "success",
  EXPIRED: "info",
};

/** 分账订单状态 → tag 类型 */
export const PROFIT_SHARING_ORDER_STATUS_TAG: Record<string, TagType> = {
  PENDING: "warning",
  PROCESSING: "primary",
  SUCCEEDED: "success",
  FAILED: "danger",
  RETURNED: "info",
};

/** 分账回退状态 → tag 类型 */
export const PROFIT_SHARING_RETURN_STATUS_TAG: Record<string, TagType> = {
  PENDING: "warning",
  SUCCEEDED: "success",
  FAILED: "danger",
};

/** 回调日志处理状态 → tag 类型 */
export const NOTIFY_PROCESS_STATUS_TAG: Record<string, TagType> = {
  PENDING: "warning",
  PROCESSING: "primary",
  SUCCESS: "success",
};

/** 回调错误处理状态 → tag 类型 */
export const NOTIFY_ERROR_STATUS_TAG: Record<string, TagType> = {
  PENDING: "warning",
  PROCESSING: "primary",
  RESOLVED: "success",
  ABANDONED: "info",
};

/** 钱包流水业务类型，与 WalletAccountServiceImpl 实际入账类型一致。 */
export const WALLET_BIZ_TYPES = [
  { value: "RECHARGE", label: "充值" },
  { value: "WITHDRAW", label: "提现" },
  { value: "WITHDRAW_CONFIRM", label: "提现到账" },
  { value: "WITHDRAW_CANCEL", label: "提现取消" },
  { value: "TRANSFER_OUT", label: "转账转出" },
  { value: "TRANSFER_IN", label: "转账转入" },
  { value: "PAY", label: "订单支付" },
  { value: "REFUND", label: "订单退款" },
] as const;

export {
  CHANNEL_STATUSES,
  CHANNEL_TYPES,
  MERCHANT_STATUSES,
  ORDER_EVENTS,
  ORDER_ITEM_SOURCES,
  ORDER_STATES,
  PRODUCT_STATUSES,
  RECON_DIFF_TYPES,
  RECON_STATUSES,
  REFUND_STATUSES,
  enumLabel,
};

/** 金额展示：兼容后端以数字或字符串返回；空值显示 - */
/** 币种代码 → 展示名；未知代码原样大写显示，不臆造 */
export const CURRENCY_LABELS: Record<string, string> = {
  CNY: "人民币",
  USD: "美元",
  EUR: "欧元",
  HKD: "港币",
  JPY: "日元",
  GBP: "英镑",
  AUD: "澳元",
  CAD: "加元",
  SGD: "新加坡元",
};

/** 币种展示：优先符号+代码，例如「¥ CNY」 */
export function currencyLabel(code: string | null | undefined): string {
  const key = (code ?? "").trim().toUpperCase();
  if (!key) return "CNY";
  return CURRENCY_LABELS[key] ? `${CURRENCY_LABELS[key]} ${key}` : key;
}

/** 币种符号：金额前缀用 */
export const CURRENCY_SYMBOLS: Record<string, string> = {
  CNY: "¥",
  USD: "$",
  EUR: "€",
  HKD: "HK$",
  JPY: "¥",
  GBP: "£",
  AUD: "A$",
  CAD: "C$",
  SGD: "S$",
};

/** 取币种符号，未知代码返回空串（不假装是人民币） */
export function currencySymbol(code: string | null | undefined): string {
  const key = (code ?? "").trim().toUpperCase() || "CNY";
  return CURRENCY_SYMBOLS[key] ?? "";
}

/** 金额是否含部分退款（有退款但少于已付） */
export function isPartialRefundAmount(
  paid: string | number | null | undefined,
  refunded: string | number | null | undefined,
): boolean {
  const p = Number(paid ?? 0);
  const r = Number(refunded ?? 0);
  if (!Number.isFinite(p) || !Number.isFinite(r)) return false;
  return r > 0 && r < p;
}

export function fmtAmount(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "-";
  return String(value);
}

/** Sum decimal values using integer units; never perform the sum through floating point. */
export function sumDecimalStrings(
  values: Iterable<string | number | null | undefined>,
): string | null {
  let sum = BigInt(0);
  let scale = 2;
  for (const value of values) {
    if (value == null || value === "") return null;
    const match = /^([+-]?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(
      String(value).trim(),
    );
    if (!match) return null;
    const exponent = Number(match[4] ?? "0");
    if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 1000)
      return null;
    let integer = match[2];
    let fraction = match[3] ?? "";
    if (exponent !== 0) {
      const digits = integer + fraction;
      const decimalIndex = integer.length + exponent;
      if (decimalIndex <= 0) {
        integer = "0";
        fraction = `${"0".repeat(-decimalIndex)}${digits}`;
      } else if (decimalIndex >= digits.length) {
        integer = `${digits}${"0".repeat(decimalIndex - digits.length)}`;
        fraction = "";
      } else {
        integer = digits.slice(0, decimalIndex);
        fraction = digits.slice(decimalIndex);
      }
    }
    if (fraction.length > scale) {
      sum *= BigInt(10) ** BigInt(fraction.length - scale);
      scale = fraction.length;
    }
    const units = BigInt(integer + fraction.padEnd(scale, "0"));
    sum += match[1] === "-" ? -units : units;
  }
  const digits = (sum < BigInt(0) ? -sum : sum)
    .toString()
    .padStart(scale + 1, "0");
  return `${sum < BigInt(0) ? "-" : ""}${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
}

/** Difference of two decimal values without binary floating point. */
export function subtractDecimalStrings(
  left: string | number | null | undefined,
  right: string | number | null | undefined,
): string | null {
  if (left == null || right == null) return null;
  const normalized = String(right)
    .trim()
    .replace(/^([+-]?)/, (sign) => (sign === "-" ? "+" : "-"));
  return sumDecimalStrings([left, normalized]);
}

/** 时间展示：截掉毫秒与 T，空值显示 - */
export function fmtTime(value: string | null | undefined): string {
  if (!value) return "-";
  return String(value).replace("T", " ").slice(0, 19);
}

/**
 * 折扣率展示：1 → 无折扣，0.9 → 9 折，0.85 → 8.5 折；非法/空值 → 无折扣。
 *
 * <p>后端折扣率是 4 位小数（1.0000 表示无折扣），这里只做展示换算，不参与金额计算。</p>
 */
export function fmtDiscountRate(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "无折扣";
  const rate = Number(value);
  if (!Number.isFinite(rate) || rate <= 0 || rate >= 1) return "无折扣";
  const tenths = Math.round(rate * 100);
  const display = tenths % 10 === 0 ? String(tenths / 10) : (tenths / 10).toFixed(1);
  return `${display} 折`;
}

/** 名称缺失时的统一占位文案（UI 只显示名称，不回退裸 ID） */
export const NAME_PLACEHOLDERS = {
  merchant: "商户信息不可用",
  user: "用户信息不可用",
  channel: "渠道信息不可用",
  product: "商品信息不可用",
} as const;

/** 取展示名；缺失/空串一律回落占位，绝不回退内部 ID */
export function displayName(
  name: string | null | undefined,
  placeholder: string,
): string {
  const text = typeof name === "string" ? name.trim() : "";
  return text || placeholder;
}

/**
 * 状态文案：后端 statusDesc 可能是空串，空串必须回落枚举/状态值，不能渲染成空白。
 */
export function statusText(
  desc: string | null | undefined,
  status: string | number | null | undefined,
  dict?: ReadonlyArray<{ value: string | number; label: string }>,
): string {
  const text = typeof desc === "string" ? desc.trim() : "";
  if (text) return text;
  if (dict) return enumLabel(dict, status);
  if (status === null || status === undefined || status === "") return "-";
  return String(status);
}

/**
 * 报文脱敏（前端最小掩码，仅用于展示）。
 *
 * <p>敏感键清单按常见凭据形态给出，需与后端契约最终确认；JSON 命中键时值保留前 4 + 后 2 位，
 * 非 JSON 文本对 `sk-*` / `Bearer *` 一类 token 形态做掩码。原文仍可通过「复制完整报文」取得。</p>
 */
const SENSITIVE_KEY_PATTERN =
  /(token|secret|password|passwd|sign|signature|openid|open_id|unionid|mobile|phone|idcard|id_card|api_?key|private_?key|public_?key|cert|app_?secret|client_?secret|access_?key)/i;

function maskValue(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    if (value.length <= 6) return "******";
    return `${value.slice(0, 4)}****${value.slice(-2)}`;
  }
  if (Array.isArray(value)) return value.map(maskValue);
  if (typeof value === "object") {
    const next: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      next[key] = SENSITIVE_KEY_PATTERN.test(key) ? maskValue(inner) : inner;
    }
    return next;
  }
  return value;
}

/** 报文脱敏入口：JSON 逐键掩码，非 JSON 按 token 形态掩码 */
export function maskPayload(text: string | null | undefined): string {
  if (!text) return "";
  const trimmed = text.trim();
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    return JSON.stringify(maskValue(parsed), null, 2);
  } catch {
    return trimmed
      .replace(/(sk-[A-Za-z0-9_-]{4})[A-Za-z0-9_-]+/g, "$1****")
      .replace(/(Bearer\s+[A-Za-z0-9._-]{4})[A-Za-z0-9._-]+/gi, "$1****");
  }
}
