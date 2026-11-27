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
  ORDER_STATES,
  RECON_DIFF_TYPES,
  RECON_STATUSES,
  REFUND_STATUSES,
  enumLabel,
} from "../api/paymentApi";

export type TagType = "success" | "warning" | "danger" | "info" | "primary";

/** 订单状态 → tag 类型 */
export const ORDER_STATE_TAG: Record<string, TagType> = {
  PENDING: "warning",
  PAYING: "primary",
  PAID: "success",
  COMPLETED: "success",
  CANCELLED: "info",
  TIMEOUT: "info",
  FAILED: "danger",
  REFUNDING: "warning",
  REFUNDED: "info",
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

/** 微信支付分订单状态 → tag 类型（上游回填，未知名回落 info） */
export function payScoreStateTag(state: string | null | undefined): TagType {
  const value = (state ?? "").toUpperCase();
  if (["COMPLETE", "COMPLETED", "SUCCESS", "DONE", "FINISH", "FINISHED", "PAID"].includes(value)) {
    return "success";
  }
  if (["CANCEL", "CANCELLED", "CLOSE", "CLOSED", "REVOKED"].includes(value)) return "info";
  if (["DOING", "USER_CONFIRM", "USER_PAYING", "PENDING", "CREATED"].includes(value)) return "warning";
  return "info";
}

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
  ORDER_STATES,
  RECON_DIFF_TYPES,
  RECON_STATUSES,
  REFUND_STATUSES,
  enumLabel,
};

/** 金额展示：兼容后端以数字或字符串返回；空值显示 - */
export function fmtAmount(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "-";
  return String(value);
}

/** Sum decimal values using integer units; never perform the sum through floating point. */
export function sumDecimalStrings(values: Iterable<string | number | null | undefined>): string | null {
  let sum = BigInt(0);
  let scale = 2;
  for (const value of values) {
    if (value == null || value === "") return null;
    const match = /^([+-]?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(String(value).trim());
    if (!match) return null;
    const exponent = Number(match[4] ?? "0");
    if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 1000) return null;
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
  const digits = (sum < BigInt(0) ? -sum : sum).toString().padStart(scale + 1, "0");
  return `${sum < BigInt(0) ? "-" : ""}${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
}

/** Difference of two decimal values without binary floating point. */
export function subtractDecimalStrings(left: string | number | null | undefined, right: string | number | null | undefined): string | null {
  if (left == null || right == null) return null;
  const normalized = String(right).trim().replace(/^([+-]?)/, (sign) => sign === "-" ? "+" : "-");
  return sumDecimalStrings([left, normalized]);
}

/** 时间展示：截掉毫秒与 T，空值显示 - */
export function fmtTime(value: string | null | undefined): string {
  if (!value) return "-";
  return String(value).replace("T", " ").slice(0, 19);
}
