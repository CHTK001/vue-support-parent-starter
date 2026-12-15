/**
 * 支付管理控制台 API（@pages/payment）。
 *
 * <p>真实对接 spring-support-payment-starter 管理端点（19127 宿主，路径无
 * /api 前缀；壳 vite 代理按 /api 前缀转发并剥掉前缀）。全部为后端契约端点，
 * 无 mock 数据；后端未支持的端点页面上明确提示，不伪造。</p>
 *
 * <p>返回包装以实测契约为准（2026-11-25 核对 19127 宿主）：</p>
 * <ul>
 *   <li>框架端点：{ code:"00000", data, msg:"操作成功", success, ok }；</li>
 *   <li>payment 业务端点（含分页）：{ code:0, msg:"success", data: PageResult }，
 *       失败时 code 非 0、提示取 msg。</li>
 * </ul>
 *
 * <p>分页参数两套命名并存（以控制器源码为准）：
 * 订单 /order/list 与商户 /merchant/list 用 page/size；
 * 流水、退款、钱包、对账等用 pageNum/pageSize。</p>
 *
 * <p>金额响应兼容 JSON 数字与字符串（BigDecimal 序列化形态依宿主配置），请求金额仍按字符串提交以避免前端浮点运算。</p>
 */
import { http, unwrapResult } from "@repo/utils";

// ==================== 通用包装与分页 ====================

/** PageResult<T>（ReturnPageResult.data） */
export interface PageResult<T> {
  pageNo: number;
  pageSize: number;
  totalPages: number;
  total: number;
  data: T[];
}

/** pageNum/pageSize 分页查询基类 */
export interface PageQuery {
  pageNum?: number;
  pageSize?: number;
}

/** 分页解包：兼容两套后端封装——
 * ① payment 业务端点 { code:0, msg:"success", data: PageResult }；
 * ② 框架端点 { code:"00000", success:true, data: ... }。
 * 失败提示取 message || msg。 */
async function unwrapPage<T>(res: unknown): Promise<PageResult<T>> {
  const body = ((res as { data?: unknown })?.data ?? res) as {
    data?: PageResult<T> | null;
    message?: string;
    msg?: string;
    success?: boolean;
    code?: number | string;
  };
  const ok = !!body && (body.success === true || body.code === 0 || body.code === "00000");
  const httpStatus = (res as { status?: number })?.status;
  if (httpStatus !== undefined && httpStatus >= 400) {
    throw new Error(body?.message || body?.msg || `请求失败（HTTP ${httpStatus}）`);
  }
  if (ok) {
    return body.data ?? { pageNo: 1, pageSize: 10, totalPages: 0, total: 0, data: [] };
  }
  throw new Error(body?.message || body?.msg || "请求失败");
}

// ==================== 枚举字典（§23） ====================

/** 订单状态（与后端 OrderState 对齐：12 项） */
export const ORDER_STATES = [
  { value: "PENDING", label: "待支付" },
  { value: "PAYING", label: "支付中" },
  { value: "PAID", label: "支付成功" },
  { value: "COMPLETED", label: "已完成" },
  { value: "CANCELLED", label: "已取消" },
  { value: "TIMEOUT", label: "支付超时" },
  { value: "FAILED", label: "支付失败" },
  { value: "REFUNDING", label: "退款中" },
  { value: "REFUNDED", label: "已退款" },
  { value: "PARTIALLY_REFUNDED", label: "部分退款" },
  { value: "CLOSED", label: "已关闭" },
  { value: "MANUALLY_CLOSED", label: "人工关闭" },
] as const;

/** 订单状态事件（与后端 OrderEvent 对齐：14 项，仅用于展示翻译） */
export const ORDER_EVENTS = [
  { value: "PAY", label: "发起支付" },
  { value: "PAY_SUCCESS", label: "支付成功" },
  { value: "PAY_FAIL", label: "支付失败" },
  { value: "COMPLETE", label: "完成订单" },
  { value: "CANCEL", label: "取消订单" },
  { value: "TIMEOUT", label: "支付超时" },
  { value: "REFUND", label: "申请退款" },
  { value: "REFUND_SUCCESS", label: "退款成功" },
  { value: "REFUND_PARTIAL_SUCCESS", label: "部分退款成功" },
  { value: "REFUND_FAIL", label: "退款失败" },
  { value: "REFUND_FAIL_COMPLETED", label: "退款失败（回退已完成）" },
  { value: "REFUND_FAIL_PARTIAL", label: "退款失败（回退部分退款）" },
  { value: "CLOSE", label: "关闭订单" },
  { value: "CLOSE_MANUAL", label: "人工关闭订单" },
] as const;

/** 商品状态 */
export const PRODUCT_STATUSES = [
  { value: "ENABLED", label: "已启用" },
  { value: "DISABLED", label: "已停用" },
] as const;

/** 订单明细来源 */
export const ORDER_ITEM_SOURCES = [
  { value: "INTERNAL", label: "自营" },
  { value: "THIRD_PARTY", label: "三方" },
] as const;

/** 退款单状态 */
export const REFUND_STATUSES = [
  { value: "PROCESSING", label: "退款中" },
  { value: "REFUNDED", label: "已退款" },
  { value: "FAILED", label: "退款失败" },
] as const;

/** 对账单状态 */
export const RECON_STATUSES = [
  { value: "MATCHED", label: "对账一致" },
  { value: "DIFF", label: "存在差异" },
  { value: "FAILED", label: "对账失败" },
] as const;

/** 对账差异类型 */
export const RECON_DIFF_TYPES = [
  { value: "LOCAL_MISSING", label: "渠道有本地无" },
  { value: "CHANNEL_MISSING", label: "本地有渠道无" },
  { value: "AMOUNT_MISMATCH", label: "金额不一致" },
] as const;

/** 支付渠道类型 */
export const CHANNEL_TYPES = [
  { value: "WECHAT", label: "微信支付" },
  { value: "ALIPAY", label: "支付宝" },
  { value: "EPAY", label: "易支付" },
  { value: "COMPOSITE", label: "运营网关" },
  { value: "WALLET", label: "钱包" },
] as const;

/** 商户状态（Integer） */
export const MERCHANT_STATUSES = [
  { value: 0, label: "待审核" },
  { value: 1, label: "已激活" },
  { value: 2, label: "已停用" },
  { value: 3, label: "已关闭" },
] as const;

/** 渠道状态（Integer） */
export const CHANNEL_STATUSES = [
  { value: 0, label: "已禁用" },
  { value: 1, label: "已启用" },
] as const;

/** 钱包订单类型 */
export const WALLET_ORDER_TYPES = [
  { value: "RECHARGE", label: "充值" },
  { value: "TRANSFER", label: "转账" },
  { value: "WITHDRAW", label: "提现" },
] as const;

/** 枚举值 → 文案 */
export function enumLabel(
  dict: ReadonlyArray<{ value: string | number; label: string }>,
  value: string | number | null | undefined,
): string {
  if (value === null || value === undefined || value === "") return "-";
  return dict.find((d) => String(d.value) === String(value))?.label ?? String(value);
}

// ==================== VO 类型（§22.2 / §22.3） ====================

/** 后端金额字段可能以 JSON 数字或十进制字符串返回。 */
export type MoneyValue = string | number | null;

/**
 * 订单明细快照（后端 OrderVO.items，对应 OrderItemVO record）。
 *
 * <p>只有商品名与业务金额，productId 仅用于比较、不展示；后端没有订单号/商品编码字段。</p>
 */
export interface OrderItemVO {
  id: number;
  productId: number | null;
  productName: string | null;
  unitPrice: MoneyValue;
  quantity: number | null;
  /** 计量单位（来自商品扩展表；缺失时页面回落「件」） */
  unit?: string | null;
  lineAmount: MoneyValue;
  discountAmount: MoneyValue;
  source: string | null;
  createdAt: string | null;
}

/** 订单创建商品明细行（后端 OrderItemCreateDTO：多商品时逐行命中会员折扣并落快照） */
export interface OrderItemCreateDTO {
  productId?: number | null;
  productNo?: string;
  productName?: string;
  unitPrice: string;
  quantity?: number;
  source?: string;
}

/** 支付订单 */
export interface OrderVO {
  id: number;
  orderNo: string;
  businessOrderNo: string | null;
  merchantId: number;
  merchantName: string | null;
  channelId: number | null;
  channelName: string | null;
  userId: number | null;
  /** 付款用户展示名（后端 UserQuery 批量翻译；未接入时为 null，页面显示占位不显示 userId） */
  userName?: string | null;
  /** 订单商品明细（后端未返回时为空数组/undefined，页面显示「无商品明细」） */
  items?: OrderItemVO[] | null;
  channelType: string | null;
  channelSubType: string | null;
  orderAmount: MoneyValue;
  paidAmount: MoneyValue;
  refundAmount: MoneyValue;
  discountAmount: MoneyValue;
  currency: string | null;
  status: string;
  statusDesc: string | null;
  subject: string | null;
  body: string | null;
  notifyUrl: string | null;
  returnUrl: string | null;
  expireTime: string | null;
  payTime: string | null;
  /** 发起支付时间 */
  payStartTime?: string | null;
  completeTime: string | null;
  refundTime: string | null;
  /** 首次发起退款时间 */
  refundStartTime?: string | null;
  /** 取消时间 */
  cancelTime?: string | null;
  /** 取消来源 USER / SERVICE */
  cancelType?: string | null;
  /** 取消原因 */
  cancelReason?: string | null;
  /** 是否存在部分退款（有退款但未全额退） */
  partialRefund?: boolean | null;
  thirdPartyOrderNo: string | null;
  remark: string | null;
  deleted: boolean | null;
  createdAt: string | null;
  updatedAt: string | null;
}

/** 订单状态日志 */
export interface OrderStateLogVO {
  id: number;
  orderId: number;
  fromState: string | null;
  toState: string | null;
  event: string | null;
  operator: string | null;
  remark: string | null;
  createdAt: string | null;
}

/** 退款单 */
export interface RefundOrderVO {
  id: number;
  refundNo: string;
  orderId: number;
  orderNo: string;
  merchantId: number;
  merchantName: string | null;
  channelId: number | null;
  channelName: string | null;
  sourceOrderStatus: string | null;
  sourceOrderStatusDesc: string | null;
  thirdPartyRefundNo: string | null;
  refundAmount: MoneyValue;
  status: string;
  statusDesc: string | null;
  reason: string | null;
  notifyStatus: string | null;
  requestPayload: string | null;
  responsePayload: string | null;
  operator: string | null;
  remark: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

/** 交易流水 */
export interface TransactionRecord {
  id: number;
  transactionNo: string;
  orderId: number | null;
  orderNo: string | null;
  merchantId: number;
  /** 商户展示名（后端交易 VO 补齐前为 null，页面用 options 映射兜底后显示占位） */
  merchantName?: string | null;
  channelId: number | null;
  /** 渠道展示名（同上，缺失时页面用 CHANNEL_TYPES 字典兜底） */
  channelName?: string | null;
  transactionType: string | null;
  amount: MoneyValue;
  channelType: string | null;
  thirdPartyTransactionNo: string | null;
  status: number | null;
  requestPayload: string | null;
  responsePayload: string | null;
  remark: string | null;
  createdAt: string | null;
}

/** 钱包账户 */
export interface WalletAccountVO {
  id: number;
  merchantId: number;
  /** 商户展示名（缺失显示「商户信息不可用」） */
  merchantName?: string | null;
  userId: number;
  /** 用户展示名（缺失显示「用户信息不可用」） */
  userName?: string | null;
  availableBalance: MoneyValue;
  frozenBalance: MoneyValue;
  couponFrozenAmount: MoneyValue;
  withdrawableBalance: MoneyValue;
  /** 账户状态（后端 Integer：1=启用，0=停用） */
  status: number | null;
  /** 最近消费时间（后端聚合；缺失时列表按 updatedAt 回退） */
  lastTradeTime?: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

/** 钱包流水 */
export interface WalletAccountLog {
  id: number;
  merchantId: number;
  userId: number | null;
  bizType: string | null;
  bizNo: string | null;
  changeType: string | null;
  changeAmount: MoneyValue;
  balanceBefore: MoneyValue;
  balanceAfter: MoneyValue;
  operator: string | null;
  remark: string | null;
  createdAt: string | null;
}

/** 钱包订单 */
export interface WalletOrderVO {
  id: number;
  orderNo: string;
  orderType: string | null;
  merchantId: number;
  userId: number | null;
  relatedUserId: number | null;
  amount: MoneyValue;
  status: string | null;
  thirdPartyOrderNo: string | null;
  bankAccount: string | null;
  bankName: string | null;
  accountName: string | null;
  requestPayload: string | null;
  responsePayload: string | null;
  operator: string | null;
  remark: string | null;
  notifyUrl: string | null;
  completedAt: string | null;
  createTime: string | null;
  updateTime: string | null;
}

/** 提现审批 */
export interface WalletWithdrawApproval {
  id: number;
  merchantId: number;
  /** 商户名称（后端翻译；缺失显示占位，不显示 merchantId） */
  merchantName?: string | null;
  userId: number;
  /** 用户展示名（后端翻译；缺失显示占位，不显示 userId） */
  userName?: string | null;
  amount: MoneyValue;
  bankAccount: string | null;
  bankName: string | null;
  accountName: string | null;
  withdrawNo: string | null;
  status: string | null;
  operator: string | null;
  remark: string | null;
  approveTime: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

/** 商户 */
export interface MerchantVO {
  id: number;
  merchantNo: string | null;
  merchantName: string;
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  businessLicense: string | null;
  legalPerson: string | null;
  defaultNotifyUrl: string | null;
  defaultReturnUrl: string | null;
  paymentWalletEnabled: boolean | null;
  paymentAutoCloseEnabled: boolean | null;
  paymentAutoCloseMinutes: number | null;
  paymentSplitTableEnabled: boolean | null;
  paymentProfitSharingEnabled: boolean | null;
  paymentCouponEnabled: boolean | null;
  remark: string | null;
  status: number;
  statusDesc: string | null;
  channelCount: number | null;
  createdAt: string | null;
  updatedAt: string | null;
}

/** 商户渠道 */
export interface MerchantChannelVO {
  id: number;
  merchantId: number;
  merchantName: string | null;
  channelType: string;
  channelSubType: string | null;
  channelName: string | null;
  appId: string | null;
  merchantNo: string | null;
  apiKeyConfigured: boolean | null;
  privateKeyConfigured: boolean | null;
  publicKeyConfigured: boolean | null;
  certConfigured: boolean | null;
  sandboxMode: 0 | 1 | null;
  notifyUrl: string | null;
  returnUrl: string | null;
  status: number;
  statusDesc: string | null;
  extConfig: string | null;
  guideTitle: string | null;
  guideUrl: string | null;
  channelTypeDesc: string | null;
  effectiveNotifyUrl: string | null;
  effectiveReturnUrl: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

/** 支付方式开通指南（渠道目录） */
export interface PaymentMethodGuideVO {
  channelType: string;
  channelSubType: string | null;
  title: string | null;
  officialName: string | null;
  officialUrl: string | null;
  applyUrl: string | null;
  sandboxUrl: string | null;
  summary: string | null;
  requiredMaterials: string[] | null;
  steps: string[] | null;
  tips: string[] | null;
}

/** 商户支付配置 */
export interface MerchantPaymentConfigVO {
  merchantId: number;
  orderReusable: boolean | null;
  orderTimeoutMinutes: number | null;
  pendingOrderLimit: number | null;
  autoCancelTimeoutOrder: boolean | null;
}

/** 商户钱包限额 */
export interface MerchantWalletLimitVO {
  merchantId: number;
  singleRechargeLimit: MoneyValue;
  dailyRechargeLimit: MoneyValue;
  singleWithdrawLimit: MoneyValue;
  dailyWithdrawLimit: MoneyValue;
  singleTransferLimit: MoneyValue;
  dailyTransferLimit: MoneyValue;
  balanceLimit: MoneyValue;
}

/** 支付宝接入参数（平台默认值，回流时不回传应用私钥） */
export interface AlipaySettingsVO {
  appId: string | null;
  privateKeyConfigured: boolean;
  publicKey: string | null;
  sandbox: boolean;
  serverUrl: string | null;
  signType: string | null;
  charset: string | null;
  format: string | null;
  connectTimeout: number | null;
  readTimeout: number | null;
  keepAliveDuration: number | null;
}

/** 支付宝接入参数入参（privateKey：null=不改动，空串=清空） */
export interface AlipaySettingsDTO {
  appId?: string;
  privateKey?: string;
  publicKey?: string;
  sandbox?: boolean;
  serverUrl?: string;
  signType?: string;
  charset?: string;
  format?: string;
  connectTimeout?: number;
  readTimeout?: number;
  keepAliveDuration?: number;
}

/** 支付全局配置 */
export interface PaymentGlobalConfigVO {
  configKey: string | null;
  paymentNotifyBaseUrl: string | null;
  paymentReturnUrl: string | null;
  paymentCallbackPathTemplate: string | null;
  paymentAutoRefreshSeconds: number | null;
  remark: string | null;
  paymentSamplePayNotifyUrl: string | null;
  paymentSampleRefundNotifyUrl: string | null;
  couponDeductWithdrawable: boolean | null;
  withdrawMode: string | null;
  withdrawSingleLimit: number | null;
  withdrawDailyLimit: number | null;
  memberRepeatPurchase: boolean | null;
  paymentAmountAlwaysVisible: boolean | null;
  alipay: AlipaySettingsVO | null;
  updatedAt: string | null;
}

/** 对账单 */
export interface ReconciliationStatementVO {
  id: number;
  statementNo: string;
  merchantId: number;
  channelId: number | null;
  channelType: string | null;
  billDate: string | null;
  channelCount: number | null;
  channelAmount: MoneyValue;
  localCount: number | null;
  localAmount: MoneyValue;
  diffCount: number | null;
  status: string;
  statusDesc: string | null;
  failReason: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

/** 对账差异 */
export interface ReconciliationDiffVO {
  id: number;
  statementId: number | null;
  statementNo: string | null;
  merchantId: number | null;
  channelType: string | null;
  billDate: string | null;
  diffType: string;
  diffTypeDesc: string | null;
  orderNo: string | null;
  thirdPartyNo: string | null;
  channelAmount: MoneyValue;
  localAmount: MoneyValue;
  diffAmount: MoneyValue;
  remark: string | null;
  createdAt: string | null;
}

/** 商品（后端 ProductVO：pay_product + 扩展信息；商户只给名称） */
export interface ProductVO {
  id: number;
  productNo: string;
  /** 商品名称（后端字段名就是 name） */
  name: string;
  description: string | null;
  unitPrice: MoneyValue;
  /** 折扣率：1.0000=无折扣，0.9000=9 折 */
  discountRate: string | number | null;
  status: string;
  /** 可售商户名称（后端批量翻译；为空显示「商户信息不可用」） */
  merchantNames?: string[] | null;
  createdAt: string | null;
  updatedAt: string | null;
  /** 计量单位（缺失回落「件」） */
  unit?: string | null;
  /** 商品图片地址列表（filesystem 直链，直接 <img> 展示） */
  images?: string[] | null;
  /** 添加人名称 */
  creatorName?: string | null;
  /** 商户负责人名称 */
  ownerName?: string | null;
  /** 审核状态：PENDING / APPROVED / REJECTED */
  auditStatus?: string | null;
  /** 审核备注 */
  auditRemark?: string | null;
  /** 审核时间 */
  auditedAt?: string | null;
  /** 累计售卖数量（按订单明细聚合） */
  saleCount?: number | null;
  /** 累计售卖总额（元） */
  saleAmount?: MoneyValue | null;
  /** 多时段折扣规则 */
  discountRules?: ProductDiscountRuleVO[] | null;
  /** 当前时间命中的折扣率（无命中为 1） */
  activeDiscountRate?: string | number | null;
  /** 关联库存实时数量 */
  stockQuantity?: string | number | null;
  /** 库存状态 OUT / LOW / NORMAL */
  stockStatus?: string | null;
}

/** 商品库存（后端 ProductStockVO） */
export interface ProductStockVO {
  id: number;
  productId: number;
  productName: string | null;
  productNo: string | null;
  quantity: string | number;
  safetyStock: string | number;
  status: "OUT" | "LOW" | "NORMAL" | string;
  updatedAt: string | null;
}

/** 出入库记录（后端 ProductStockLogVO） */
export interface ProductStockLogVO {
  id: number;
  productId: number;
  productName: string | null;
  productNo: string | null;
  changeType: "IN" | "OUT" | "SET" | string;
  delta: string | number | null;
  beforeQuantity: string | number | null;
  afterQuantity: string | number | null;
  reason: string | null;
  operator: string | null;
  createdAt: string | null;
}

/** 商品多时段折扣规则（后端 ProductDiscountRuleVO） */
export interface ProductDiscountRuleVO {
  id: number | null;
  productId?: number | null;
  name: string | null;
  startTime: string | null;
  endTime: string | null;
  discountRate: string | number | null;
  status: string | null;
}

/** 商品售卖统计（后端 ProductStatsVO） */
export interface ProductStatsVO {
  total: number;
  enabledCount: number;
  pendingCount: number;
  averageDiscount: string | number | null;
  saleCount: number;
  saleAmount: MoneyValue;
}

/** 购买明细（后端 ProductPurchaseVO，订单明细快照 + 商户/用户翻译） */
export interface ProductPurchaseVO {
  id: number;
  orderNo: string | null;
  merchantName: string | null;
  userName: string | null;
  productName: string | null;
  unitPrice: MoneyValue;
  quantity: number | null;
  lineAmount: MoneyValue;
  discountAmount: MoneyValue;
  source: string | null;
  createdAt: string | null;
}

// ==================== 请求 DTO（§22.1） ====================

/** 订单操作入参（pay-start / pay-success / pay-fail / cancel / complete / refund-success / refund-fail） */
export interface OrderOperateDTO {
  operator?: string;
  remark?: string;
  paidAmount?: string;
  refundAmount?: string;
  thirdPartyOrderNo?: string;
}

/** 订单退款申请入参 */
export interface RefundApplyDTO {
  refundAmount: string;
  refundReason?: string;
  operator?: string;
}

/** 退款单操作入参 */
export interface RefundOperateDTO {
  operator?: string;
  remark?: string;
  refundAmount?: string;
  thirdPartyRefundNo?: string;
}

/** 钱包充值入参 */
export interface WalletRechargeDTO {
  merchantId: number;
  userId: number;
  rechargeNo?: string;
  notifyUrl?: string;
  amount: string;
  operator?: string;
  remark?: string;
}

/** 钱包转账入参 */
export interface WalletTransferDTO {
  merchantId: number;
  fromUserId: number;
  toUserId: number;
  transferNo?: string;
  notifyUrl?: string;
  amount: string;
  operator?: string;
  remark?: string;
}

/** 钱包提现入参 */
export interface WalletWithdrawDTO {
  merchantId: number;
  userId: number;
  withdrawNo?: string;
  notifyUrl?: string;
  amount: string;
  bankAccount?: string;
  bankName?: string;
  accountName?: string;
  operator?: string;
  remark?: string;
}

/** 商户新建/编辑入参 */
export interface MerchantDTO {
  merchantName: string;
  contactName?: string;
  contactPhone?: string;
  contactEmail?: string;
  businessLicense?: string;
  legalPerson?: string;
  defaultNotifyUrl?: string;
  defaultReturnUrl?: string;
  paymentWalletEnabled?: boolean;
  paymentAutoCloseEnabled?: boolean;
  paymentAutoCloseMinutes?: number;
  paymentSplitTableEnabled?: boolean;
  paymentProfitSharingEnabled?: boolean;
  paymentCouponEnabled?: boolean;
  remark?: string;
}

/** 商户支付配置入参 */
export interface MerchantPaymentConfigDTO {
  orderReusable?: boolean;
  orderTimeoutMinutes?: number;
  pendingOrderLimit?: number;
  autoCancelTimeoutOrder?: boolean;
}

/** 商户钱包限额入参 */
export interface MerchantWalletLimitDTO {
  singleRechargeLimit?: string | null;
  dailyRechargeLimit?: string | null;
  singleWithdrawLimit?: string | null;
  dailyWithdrawLimit?: string | null;
  singleTransferLimit?: string | null;
  dailyTransferLimit?: string | null;
  balanceLimit?: string | null;
}

/** 渠道配置入参 */
export interface ChannelConfigDTO {
  merchantId: number;
  channelType: string;
  channelSubType?: string;
  channelName?: string;
  appId?: string;
  merchantNo?: string;
  apiKey?: string;
  privateKey?: string;
  publicKey?: string;
  certPath?: string;
  sandboxMode?: 0 | 1;
  notifyUrl?: string;
  returnUrl?: string;
  status?: number;
  extConfig?: string;
}

/** 支付全局配置入参 */
export interface PaymentGlobalConfigDTO {
  paymentNotifyBaseUrl?: string;
  paymentReturnUrl?: string;
  paymentCallbackPathTemplate?: string;
  paymentAutoRefreshSeconds?: number;
  couponDeductWithdrawable?: boolean;
  withdrawMode?: string;
  withdrawSingleLimit?: number;
  withdrawDailyLimit?: number;
  memberRepeatPurchase?: boolean;
  paymentAmountAlwaysVisible?: boolean;
  alipay?: AlipaySettingsDTO;
  remark?: string;
}

/** 对账触发入参 */
export interface ReconciliationTriggerDTO {
  merchantId?: number;
  channelType?: string;
  billDate?: string;
}

/** 商品新建/编辑入参（后端 ProductDTO record） */
export interface ProductDTO {
  productNo?: string;
  /** 商品名称（后端字段名 name） */
  name: string;
  description?: string;
  /** 售价（元，字符串提交由 Jackson 转 BigDecimal） */
  unitPrice: string;
  /** 折扣率：1=无折扣，0.9=9 折 */
  discountRate?: string;
  status?: string;
  merchantIds?: number[];
  /** 计量单位 */
  unit?: string;
  /** 商品图片地址列表（filesystem 直链） */
  images?: string[];
  /** 商户负责人标识 */
  ownerId?: number;
  /** 商户负责人名称 */
  ownerName?: string;
  /** 多时段折扣规则（全量覆盖；null=不改，[]=清空） */
  discountRules?: ProductDiscountRuleDTO[];
}

/** 商品多时段折扣规则入参（后端 ProductDTO.ProductDiscountRuleDTO） */
export interface ProductDiscountRuleDTO {
  id?: number | null;
  name?: string;
  startTime: string;
  endTime: string;
  discountRate: string;
  status?: string;
}

// ==================== 1. 支付订单 /order ====================

/** 订单分页列表（注意：page/size 命名） */
export async function fetchOrderPage(params: {
  page?: number;
  size?: number;
  merchantId?: number;
  orderNo?: string;
  status?: string;
  /** 商品关键词（匹配订单商品摘要） */
  productKeyword?: string;
}): Promise<PageResult<OrderVO>> {
  const res = await http().get("/api/order/list").query({ ...params });
  return unwrapPage<OrderVO>(res);
}

/** 订单详情 */
export async function fetchOrderDetail(id: number): Promise<OrderVO> {
  const res = await http().get(`/api/order/${id}`);
  return unwrapResult<OrderVO>(res);
}

/** 订单状态日志 */
export async function fetchOrderLogs(id: number): Promise<OrderStateLogVO[]> {
  const res = await http().get(`/api/order/${id}/logs`);
  return unwrapResult<OrderStateLogVO[]>(res) ?? [];
}

/** 订单状态操作（pay-start / pay-success / pay-fail / cancel / complete） */
export async function operateOrder(
  id: number,
  action: "pay-start" | "pay-success" | "pay-fail" | "complete",
  body?: OrderOperateDTO,
): Promise<boolean> {
  const req = http().put(`/api/order/${id}/${action}`);
  const res = await req.data({ ...(body ?? {}) } as unknown as Record<string, unknown>);
  return unwrapResult<boolean>(res) ?? false;
}

/** 取消订单（refund=true 已支付先退款再取消；false 仅取消 PENDING/PAYING）
 *
 * <p>cancelType：USER=用户取消，SERVICE=客服取消（后端 CancelOrderCommand 携带；不传时后端兜底）。</p>
 */
export async function cancelOrder(
  id: number,
  refund: boolean,
  body?: OrderOperateDTO,
  cancelType?: "USER" | "SERVICE",
): Promise<boolean> {
  const res = await http()
    .put(`/api/order/${id}/cancel`)
    .query(cancelType ? { refund, cancelType } : { refund })
    .data({ ...(body ?? {}) } as unknown as Record<string, unknown>);
  return unwrapResult<boolean>(res) ?? false;
}

/**
 * 关闭订单（PUT /api/order/{id}/close）。
 *
 * <p>manual=true（缺省）→ MANUALLY_CLOSED 人工关闭；manual=false → CLOSED。后端只允许从
 * PAID / COMPLETED / PARTIALLY_REFUNDED 关闭，REFUNDING 不可关闭。</p>
 */
export async function closeOrder(
  id: number,
  body?: { operator?: string; reason?: string; manual?: boolean },
): Promise<boolean> {
  const res = await http()
    .put(`/api/order/${id}/close`)
    .data({ manual: true, ...(body ?? {}) } as unknown as Record<string, unknown>);
  return unwrapResult<boolean>(res) ?? false;
}

/** 订单退款申请（RefundApplyDTO 必填） */
export async function refundOrder(id: number, body: RefundApplyDTO): Promise<boolean> {
  const res = await http().post(`/api/order/${id}/refund`).data(body as unknown as Record<string, unknown>);
  return unwrapResult<boolean>(res) ?? false;
}

// ==================== 1b. 待支付订单二维码 /qrcode ====================

/** 二维码扫码内容结果（后端 QrCodeResult） */
export interface QrCodeResultVO {
  orderNo: string;
  codeUrl: string;
  channel: string;
  expireAt: number;
}

/** 生成待支付订单扫码内容 */
export async function generateQrCode(orderNo: string): Promise<QrCodeResultVO> {
  const res = await http().get("/api/qrcode/generate").query({ orderNo });
  return unwrapResult<QrCodeResultVO>(res);
}

/** 扫码内容渲染为二维码 PNG，返回 objectURL（调用方负责 revoke） */
export async function fetchQrCodeImage(codeUrl: string): Promise<string> {
  const res = await http()
    .get("/api/qrcode/image")
    .query({ codeUrl })
    .responseType("blob")
    .noToast(true);
  const blob = (res as unknown as { data: Blob }).data;
  return URL.createObjectURL(blob);
}

/** 钱包扫码确认（浏览器扫码后无登录态访问，后端一次性令牌鉴权） */
export async function confirmWalletQr(token: string): Promise<string> {
  const res = await http().get("/api/qrcode/wallet/confirm").query({ token });
  return unwrapResult<string>(res) ?? "";
}

// ==================== 2. 交易流水 /transaction ====================

/** 流水分页（pageNum/pageSize；status 为 Integer） */
export async function fetchTransactionPage(params: PageQuery & {
  merchantId?: number;
  orderNo?: string;
  transactionType?: string;
  status?: number;
}): Promise<PageResult<TransactionRecord>> {
  const res = await http().get("/api/transaction/page").query({ ...params });
  return unwrapPage<TransactionRecord>(res);
}

// ==================== 3. 退款管理 /refund ====================

/** 退款单分页（pageNum/pageSize） */
export async function fetchRefundPage(params: PageQuery & {
  merchantId?: number;
  orderNo?: string;
  refundNo?: string;
  status?: string;
}): Promise<PageResult<RefundOrderVO>> {
  const res = await http().get("/api/refund/page").query({ ...params });
  return unwrapPage<RefundOrderVO>(res);
}

/** 退款单标记成功/失败 */
export async function operateRefund(id: number, action: "success" | "fail", body?: RefundOperateDTO): Promise<boolean> {
  const res = await http()
    .put(`/api/refund/${id}/${action}`)
    .data({ ...(body ?? {}) } as unknown as Record<string, unknown>);
  return unwrapResult<boolean>(res) ?? false;
}

// ==================== 4. 提现审核 /wallet/withdraw-approval ====================

/** 提现审批分页（pageNum/pageSize；status 如 PENDING/APPROVED/REJECTED；merchantId 可空） */
export async function fetchWithdrawApprovalPage(params: PageQuery & { status?: string; merchantId?: number; startTime?: string; endTime?: string }): Promise<PageResult<WalletWithdrawApproval>> {
  const res = await http().get("/api/wallet/withdraw-approval/page").query({ ...params });
  return unwrapPage<WalletWithdrawApproval>(res);
}

/** 提现申请详情（管理员权限与列表相同） */
export async function fetchWithdrawApproval(id: number): Promise<WalletWithdrawApproval> {
  const res = await http().get(`/api/wallet/withdraw-approval/${id}`);
  return unwrapResult<WalletWithdrawApproval>(res);
}

/** 审批通过（成功消息「审批通过，提现订单已创建」） */
export async function approveWithdraw(id: number): Promise<string> {
  const res = await http().post(`/api/wallet/withdraw-approval/${id}/approve`);
  return unwrapResult<string>(res) ?? "";
}

/** 审批拒绝 */
export async function rejectWithdraw(id: number, reason?: string): Promise<string> {
  const req = http().post(`/api/wallet/withdraw-approval/${id}/reject`);
  if (reason) req.query({ reason });
  const res = await req;
  return unwrapResult<string>(res) ?? "";
}

/** 提现到账确认 */
export async function confirmWithdrawSuccess(orderNo: string, thirdPartyOrderNo?: string): Promise<string> {
  const req = http().post(`/api/wallet/withdraw-approval/${orderNo}/withdrawal/success`);
  if (thirdPartyOrderNo) req.query({ thirdPartyOrderNo });
  const res = await req;
  return unwrapResult<string>(res) ?? "";
}

/** 提现失败记录 */
export async function confirmWithdrawFail(orderNo: string, reason?: string): Promise<string> {
  const req = http().post(`/api/wallet/withdraw-approval/${orderNo}/withdrawal/fail`);
  if (reason) req.query({ reason });
  const res = await req;
  return unwrapResult<string>(res) ?? "";
}

// ==================== 5. 钱包管理 /wallet ====================

/** 钱包账户查询（merchantId 与 userId 均必填） */
export async function fetchWalletAccount(merchantId: number, userId: number): Promise<WalletAccountVO> {
  const res = await http().get("/api/wallet/account").query({ merchantId, userId });
  return unwrapResult<WalletAccountVO>(res);
}

/**
 * 钱包账户分页（GET /wallet/account/page）。
 *
 * <p>后端 `WalletAccountController.pageAccounts` 已暴露真实端点，返回
 * `WalletAccountPageVO`（与前端 `WalletAccountVO` 字段对齐）。仅端点缺失
 * （404/405）时页面显示「后端未支持全部账户列表」；5xx 等真实失败走错误态。</p>
 */
export async function fetchWalletAccountPage(params: PageQuery & {
  merchantId?: number;
}): Promise<PageResult<WalletAccountVO>> {
  const res = await http().get("/api/wallet/account/page").query({ ...params });
  return unwrapPage<WalletAccountVO>(res);
}

/** 钱包账户充值（直接入账） */
export async function rechargeWalletAccount(body: WalletRechargeDTO): Promise<WalletAccountVO> {
  const res = await http().post("/api/wallet/account/recharge").data(body as unknown as Record<string, unknown>);
  return unwrapResult<WalletAccountVO>(res);
}

/** 钱包流水分页 */
export async function fetchWalletLogPage(params: PageQuery & {
  merchantId?: number;
  userId?: number;
  bizType?: string;
  bizNo?: string;
  startTime?: string;
  endTime?: string;
}): Promise<PageResult<WalletAccountLog>> {
  const res = await http().get("/api/wallet/account/log/page").query({ ...params });
  return unwrapPage<WalletAccountLog>(res);
}

/** 钱包订单分页 */
export async function fetchWalletOrderPage(params: PageQuery & {
  merchantId?: number;
  userId?: number;
  orderType?: string;
  status?: string;
  startTime?: string;
  endTime?: string;
}): Promise<PageResult<WalletOrderVO>> {
  const res = await http().get("/api/wallet/order/page").query({ ...params });
  return unwrapPage<WalletOrderVO>(res);
}

/** 钱包订单详情 */
export async function fetchWalletOrder(orderNo: string): Promise<WalletOrderVO> {
  const res = await http().get(`/api/wallet/order/${orderNo}`);
  return unwrapResult<WalletOrderVO>(res);
}

/** 创建钱包订单（充值/转账/提现） */
export async function createWalletOrder(
  kind: "recharge" | "transfer" | "withdraw",
  body: WalletRechargeDTO | WalletTransferDTO | WalletWithdrawDTO,
): Promise<WalletOrderVO> {
  const res = await http().post(`/api/wallet/order/${kind}`).data(body as unknown as Record<string, unknown>);
  return unwrapResult<WalletOrderVO>(res);
}

/** 当前账户提现配置（模式 / 生效限额 / 可提现余额） */
export interface WithdrawConfigVO {
  mode: string;
  singleLimit: number | null;
  dailyLimit: number | null;
  availableBalance: number;
  couponFrozenAmount: number;
  withdrawableBalance: number;
}

/** 读取本人钱包账户（后端按当前登录身份解析用户，不传 userId） */
export async function fetchMyWallet(merchantId: number): Promise<WalletAccountVO> {
  const res = await http().get("/api/account/wallet").query({ merchantId });
  return unwrapResult<WalletAccountVO>(res);
}

/** 读取当前账户提现配置 */
export async function fetchWithdrawConfig(merchantId: number): Promise<WithdrawConfigVO> {
  const res = await http().get("/api/account/wallet/withdraw-config").query({ merchantId });
  return unwrapResult<WithdrawConfigVO>(res);
}

/** 用户自助提现入参（userId 由后端按当前登录账户覆盖，无需传入） */
export interface WalletWithdrawApplyDTO {
  merchantId: number;
  amount: number;
  bankAccount: string;
  bankName?: string;
  accountName?: string;
  remark?: string;
}

/** 提交提现申请：冻结可用余额并生成待审批单 */
export async function applyWalletWithdraw(body: WalletWithdrawApplyDTO): Promise<{ id: number; withdrawNo?: string; amount?: number }> {
  const res = await http().post("/api/account/wallet/withdraw").data(body as unknown as Record<string, unknown>);
  return unwrapResult<{ id: number; withdrawNo?: string; amount?: number }>(res);
}

/** 我的提现申请（仅当前登录用户） */
export async function fetchMyWithdrawPage(params: PageQuery & {
  status?: string;
}): Promise<PageResult<WalletWithdrawApproval>> {
  const res = await http().get("/api/account/wallet/withdraw/page").query({ ...params });
  return unwrapPage<WalletWithdrawApproval>(res);
}

/** 取消我自己的待审批提现（解冻可用余额） */
export async function cancelMyWithdraw(approvalId: number, reason?: string): Promise<void> {
  const req = http().post(`/api/account/wallet/withdraw/${approvalId}/cancel`);
  if (reason) req.query({ reason });
  await req;
}

// ==================== 6. 商户与渠道 /merchant、/channel ====================

/** 商户分页（注意：page/size 命名，控制器源码 L104-108 实证） */
export async function fetchMerchantPage(params: {
  page?: number;
  size?: number;
  merchantName?: string;
  status?: number;
}): Promise<PageResult<MerchantVO>> {
  const res = await http().get("/api/merchant/list").query({ ...params });
  return unwrapPage<MerchantVO>(res);
}

/** 商户详情 */
export async function fetchMerchantDetail(id: number): Promise<MerchantVO> {
  const res = await http().get(`/api/merchant/${id}`);
  return unwrapResult<MerchantVO>(res);
}

/** 新建商户 */
export async function createMerchant(body: MerchantDTO): Promise<MerchantVO> {
  const res = await http().post("/api/merchant").data(body as unknown as Record<string, unknown>);
  return unwrapResult<MerchantVO>(res);
}

/** 编辑商户 */
export async function updateMerchant(id: number, body: MerchantDTO): Promise<MerchantVO> {
  const res = await http().put(`/api/merchant/${id}`).data(body as unknown as Record<string, unknown>);
  return unwrapResult<MerchantVO>(res);
}

/** 删除商户 */
export async function deleteMerchant(id: number): Promise<boolean> {
  const res = await http().delete(`/api/merchant/${id}`);
  return unwrapResult<boolean>(res) ?? false;
}

/** 商户激活/停用 */
export async function operateMerchant(id: number, action: "activate" | "deactivate"): Promise<boolean> {
  const res = await http().put(`/api/merchant/${id}/${action}`);
  return unwrapResult<boolean>(res) ?? false;
}

/** 商户支付配置读取 */
export async function fetchMerchantPaymentConfig(merchantId: number): Promise<MerchantPaymentConfigVO> {
  const res = await http().get(`/api/merchant/${merchantId}/payment-config`);
  return unwrapResult<MerchantPaymentConfigVO>(res);
}

/** 商户支付配置保存 */
export async function saveMerchantPaymentConfig(
  merchantId: number,
  body: MerchantPaymentConfigDTO,
): Promise<MerchantPaymentConfigVO> {
  const res = await http()
    .put(`/api/merchant/${merchantId}/payment-config`)
    .data(body as unknown as Record<string, unknown>);
  return unwrapResult<MerchantPaymentConfigVO>(res);
}

/** 商户钱包限额读取 */
export async function fetchMerchantWalletLimit(merchantId: number): Promise<MerchantWalletLimitVO> {
  const res = await http().get(`/api/merchant/${merchantId}/wallet-limit`);
  return unwrapResult<MerchantWalletLimitVO>(res);
}

/** 商户钱包限额保存 */
export async function saveMerchantWalletLimit(
  merchantId: number,
  body: MerchantWalletLimitDTO,
): Promise<MerchantWalletLimitVO> {
  const res = await http()
    .put(`/api/merchant/${merchantId}/wallet-limit`)
    .data(body as unknown as Record<string, unknown>);
  return unwrapResult<MerchantWalletLimitVO>(res);
}

/** 渠道列表（ReturnResult<List>，不分页） */
export async function fetchChannelList(params?: {
  merchantId?: number;
  channelType?: string;
  status?: number;
}): Promise<MerchantChannelVO[]> {
  const res = await http().get("/api/channel/list").query({ ...(params ?? {}) });
  return unwrapResult<MerchantChannelVO[]>(res) ?? [];
}

/** 渠道目录（开通指南，ReturnResult<List>） */
export async function fetchChannelCatalog(): Promise<PaymentMethodGuideVO[]> {
  const res = await http().get("/api/channel/catalog");
  return unwrapResult<PaymentMethodGuideVO[]>(res) ?? [];
}

/** 新建渠道 */
export async function createChannel(body: ChannelConfigDTO): Promise<MerchantChannelVO> {
  const res = await http().post("/api/channel").data(body as unknown as Record<string, unknown>);
  return unwrapResult<MerchantChannelVO>(res);
}

/** 编辑渠道 */
export async function updateChannel(id: number, body: ChannelConfigDTO): Promise<MerchantChannelVO> {
  const res = await http().put(`/api/channel/${id}`).data(body as unknown as Record<string, unknown>);
  return unwrapResult<MerchantChannelVO>(res);
}

/** 删除渠道 */
export async function deleteChannel(id: number): Promise<boolean> {
  const res = await http().delete(`/api/channel/${id}`);
  return unwrapResult<boolean>(res) ?? false;
}

/** 渠道启停 */
export async function operateChannel(id: number, action: "enable" | "disable"): Promise<boolean> {
  const res = await http().put(`/api/channel/${id}/${action}`);
  return unwrapResult<boolean>(res) ?? false;
}

// ==================== 7. 全局配置 /payment-global-config ====================

/** 读取支付全局配置 */
export async function fetchGlobalConfig(): Promise<PaymentGlobalConfigVO> {
  const res = await http().get("/api/payment-global-config");
  return unwrapResult<PaymentGlobalConfigVO>(res);
}

/** 保存支付全局配置 */
export async function saveGlobalConfig(body: PaymentGlobalConfigDTO): Promise<PaymentGlobalConfigVO> {
  const res = await http().put("/api/payment-global-config").data(body as unknown as Record<string, unknown>);
  return unwrapResult<PaymentGlobalConfigVO>(res);
}

/** 会员套餐（后端 MemberPlanVO：pay_member_plan） */
export interface MemberPlanVO {
  id: number;
  merchantId: number | null;
  name: string;
  level: number | null;
  description: string | null;
  monthPrice: MoneyValue;
  yearPrice: MoneyValue;
  durationDays: number | null;
  discountRate: string | number | null;
  scopeType: string | null;
  scopeIds: string | null;
  channelTypes: string | null;
  benefits: string | null;
  sortNo: number | null;
  recommended: boolean | null;
  status: string | null;
  remark: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

/** 用户会员（后端 MemberUserVO：pay_member_user） */
export interface MemberUserVO {
  id: number;
  planId: number;
  planName: string | null;
  merchantId: number;
  userId: number;
  status: string | null;
  startAt: string | null;
  expireAt: string | null;
  active: boolean | null;
  openOrderNo: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

/** 会员开通订单（后端 MemberOrderVO：pay_member_order） */
export interface MemberOrderVO {
  id: number;
  orderNo: string;
  planId: number;
  planName: string | null;
  merchantId: number;
  userId: number;
  billingCycle: string | null;
  amount: MoneyValue;
  paidAmount: MoneyValue | null;
  currency: string | null;
  status: string | null;
  payChannelType: string | null;
  payOrderNo: string | null;
  thirdPartyNo: string | null;
  effectStartAt: string | null;
  effectExpireAt: string | null;
  remark: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

/** 会员套餐新建/编辑入参（后端 MemberPlanDTO record） */
export interface MemberPlanDTO {
  merchantId?: number | null;
  name: string;
  level?: number;
  description?: string;
  monthPrice: string;
  yearPrice?: string;
  durationDays?: number;
  discountRate?: string;
  scopeType?: string;
  scopeIds?: string;
  channelTypes?: string;
  benefits?: string;
  sortNo?: number;
  recommended?: boolean;
  status?: string;
  remark?: string;
}

/** 会员折扣试算结果（后端 MemberDiscountPreviewVO） */
export interface MemberDiscountPreviewVO {
  memberActive: boolean | null;
  planId: number | null;
  planName: string | null;
  discountRate: string | number | null;
  originalAmount: MoneyValue;
  payableAmount: MoneyValue;
  discountAmount: MoneyValue;
}

/** 会员套餐分页（GET /api/member/plan/page） */
export async function fetchMemberPlanPage(params: {
  pageNum?: number;
  pageSize?: number;
  merchantId?: number;
  name?: string;
  status?: string;
}): Promise<PageResult<MemberPlanVO>> {
  const res = await http().get("/api/member/plan/page").query({ ...params });
  return unwrapPage<MemberPlanVO>(res);
}

/** 会员套餐详情 */
export async function fetchMemberPlan(id: number): Promise<MemberPlanVO> {
  const res = await http().get(`/api/member/plan/${id}`);
  return unwrapResult<MemberPlanVO>(res);
}

/** 新建会员套餐 */
export async function createMemberPlan(body: MemberPlanDTO): Promise<MemberPlanVO> {
  const res = await http().post("/api/member/plan").data(body as unknown as Record<string, unknown>);
  return unwrapResult<MemberPlanVO>(res);
}

/** 编辑会员套餐 */
export async function updateMemberPlan(id: number, body: MemberPlanDTO): Promise<MemberPlanVO> {
  const res = await http().put(`/api/member/plan/${id}`).data(body as unknown as Record<string, unknown>);
  return unwrapResult<MemberPlanVO>(res);
}

/** 删除会员套餐 */
export async function deleteMemberPlan(id: number): Promise<boolean> {
  const res = await http().delete(`/api/member/plan/${id}`);
  return unwrapResult<boolean>(res) ?? false;
}

/** 创建会员开通订单（待支付；不允许重复购买且仍有效时后端拒绝） */
export async function createMemberOpenOrder(body: {
  merchantId: number;
  userId: number;
  planId: number;
  billingCycle?: string;
  payChannelType?: string;
  remark?: string;
}): Promise<MemberOrderVO> {
  const res = await http().post("/api/member/open-order").data(body as unknown as Record<string, unknown>);
  return unwrapResult<MemberOrderVO>(res);
}

/** 会员开通订单支付收口（开通/续期，幂等） */
export async function payMemberOpenOrder(
  id: number,
  body?: { paidAmount?: string; payOrderNo?: string; thirdPartyNo?: string; payChannelType?: string },
): Promise<MemberOrderVO> {
  const res = await http().post(`/api/member/open-order/${id}/pay`).data((body ?? {}) as unknown as Record<string, unknown>);
  return unwrapResult<MemberOrderVO>(res);
}

/** 取消会员开通订单 */
export async function cancelMemberOpenOrder(id: number): Promise<boolean> {
  const res = await http().post(`/api/member/open-order/${id}/cancel`);
  return unwrapResult<boolean>(res) ?? false;
}

/** 会员开通订单分页 */
export async function fetchMemberOrderPage(params: {
  pageNum?: number;
  pageSize?: number;
  merchantId?: number;
  userId?: number;
  status?: string;
}): Promise<PageResult<MemberOrderVO>> {
  const res = await http().get("/api/member/open-order/page").query({ ...params });
  return unwrapPage<MemberOrderVO>(res);
}

/** 查询用户当前有效会员（无则 null） */
export async function fetchActiveMember(merchantId: number, userId: number): Promise<MemberUserVO | null> {
  const res = await http().get("/api/member/user/active").query({ merchantId, userId });
  return unwrapResult<MemberUserVO | null>(res);
}

/** 查询用户全部会员行 */
export async function fetchUserMembers(merchantId: number, userId: number): Promise<MemberUserVO[]> {
  const res = await http().get("/api/member/user/list").query({ merchantId, userId });
  return unwrapResult<MemberUserVO[]>(res) ?? [];
}

/** 会员折扣试算（只读） */
export async function fetchMemberDiscountPreview(params: {
  merchantId: number;
  userId: number;
  productId?: number;
  channelType?: string;
  originalAmount: string;
}): Promise<MemberDiscountPreviewVO> {
  const res = await http().get("/api/member/discount-preview").query({ ...params });
  return unwrapResult<MemberDiscountPreviewVO>(res);
}

// ==================== 8. 渠道对账 /reconciliation ====================

/** 对账单分页 */
export async function fetchStatementPage(params: PageQuery & {
  merchantId?: number;
  channelType?: string;
  billDate?: string;
  billDateFrom?: string;
  billDateTo?: string;
  status?: string;
}): Promise<PageResult<ReconciliationStatementVO>> {
  const res = await http().get("/api/reconciliation/statements/page").query({ ...params });
  return unwrapPage<ReconciliationStatementVO>(res);
}

/** 对账差异分页 */
export async function fetchDiffPage(params: PageQuery & {
  statementId?: number;
  statementNo?: string;
  merchantId?: number;
  channelType?: string;
  billDate?: string;
  diffType?: string;
}): Promise<PageResult<ReconciliationDiffVO>> {
  const res = await http().get("/api/reconciliation/diffs/page").query({ ...params });
  return unwrapPage<ReconciliationDiffVO>(res);
}

/** 触发对账 */
export async function runReconciliation(body?: ReconciliationTriggerDTO): Promise<ReconciliationStatementVO[]> {
  const res = await http()
    .post("/api/reconciliation/run")
    .data({ ...(body ?? {}) } as unknown as Record<string, unknown>);
  return unwrapResult<ReconciliationStatementVO[]>(res) ?? [];
}

/** 单据差异明细 */
export async function fetchStatementDiffs(statementNo: string): Promise<ReconciliationDiffVO[]> {
  const res = await http().get(`/api/reconciliation/statements/${statementNo}/diffs`);
  return unwrapResult<ReconciliationDiffVO[]>(res) ?? [];
}

/** 对账单详情 */
export async function fetchStatementDetail(statementNo: string): Promise<ReconciliationStatementVO> {
  const res = await http().get(`/api/reconciliation/statements/${statementNo}`);
  return unwrapResult<ReconciliationStatementVO>(res);
}

// ==================== 9. 补充详情端点（既有控制器，前端此前未接） ====================

/** 流水详情 */
export async function fetchTransactionDetail(id: number): Promise<TransactionRecord> {
  const res = await http().get(`/api/transaction/${id}`);
  return unwrapResult<TransactionRecord>(res);
}

/** 退款单详情 */
export async function fetchRefundDetail(id: number): Promise<RefundOrderVO> {
  const res = await http().get(`/api/refund/${id}`);
  return unwrapResult<RefundOrderVO>(res);
}

/** 渠道详情 */
export async function fetchChannelDetail(id: number): Promise<MerchantChannelVO> {
  const res = await http().get(`/api/channel/${id}`);
  return unwrapResult<MerchantChannelVO>(res);
}

/** 订单状态同步 */
export async function syncOrder(id: number): Promise<OrderVO> {
  const res = await http().post(`/api/order/${id}/sync`);
  return unwrapResult<OrderVO>(res);
}

// ==================== 10. 优惠券 /coupon-template、/coupon ====================

/** 优惠券模板状态 */
export const COUPON_TEMPLATE_STATUSES = [
  { value: "ENABLED", label: "已启用" },
  { value: "DISABLED", label: "已停用" },
] as const;

/** 优惠券类型 */
export const COUPON_TYPES = [
  { value: "CASH", label: "满减券" },
  { value: "DEDUCT", label: "直减券" },
] as const;

/** 用户优惠券状态 */
export const COUPON_STATUSES = [
  { value: "UNUSED", label: "未使用" },
  { value: "FROZEN", label: "下单锁定" },
  { value: "USED", label: "已核销" },
  { value: "EXPIRED", label: "已过期" },
] as const;

/** 优惠券模板 */
export interface CouponTemplateVO {
  id: number;
  merchantId: number | null;
  /** 商户名称（后端翻译；缺失时页面显示占位，不显示 merchantId） */
  merchantName?: string | null;
  name: string;
  type: string;
  typeDesc: string | null;
  amount: MoneyValue;
  minOrderAmount: MoneyValue;
  totalCount: number | null;
  issuedCount: number | null;
  perUserLimit: number | null;
  validDays: number | null;
  validStartAt: string | null;
  validEndAt: string | null;
  status: string;
  remark: string | null;
  /** 是否可与其他券叠加 */
  stackable?: boolean | null;
  /** 单笔最多叠加张数 */
  stackCount?: number | null;
  /** 适用范围 ALL / PRODUCT / MERCHANT */
  scopeType?: string | null;
  /** 适用范围对象名称（PRODUCT/MERCHANT 时为商品名或商户名） */
  scopeNames?: string[] | null;
  createdAt: string | null;
  updatedAt: string | null;
}

/** 用户优惠券 */
export interface CouponVO {
  id: number;
  merchantId: number;
  /** 商户名称，由后端按商户台账翻译；控制台不展示裸 ID */
  merchantName: string | null;
  userId: number | null;
  /** 用户展示名（昵称或账号），由后端按用户只读契约翻译；控制台不展示裸 ID */
  userName: string | null;
  templateId: number | null;
  couponNo: string;
  name: string | null;
  type: string | null;
  typeDesc: string | null;
  amount: MoneyValue;
  minOrderAmount: MoneyValue;
  status: string;
  statusDesc: string | null;
  orderId: number | null;
  orderNo: string | null;
  usedAt: string | null;
  expireAt: string | null;
  createdAt: string | null;
}

/** 优惠券模板入参 */
export interface CouponTemplateDTO {
  merchantId?: number;
  name: string;
  type: string;
  amount: string;
  minOrderAmount?: string;
  totalCount?: number;
  perUserLimit?: number;
  validDays?: number;
  validStartAt?: string;
  validEndAt?: string;
  status?: string;
  remark?: string;
  /** 是否可与其他券叠加 */
  stackable?: boolean;
  /** 单笔最多叠加张数（后端上限 3） */
  stackCount?: number;
  /** 适用范围：ALL / PRODUCT / MERCHANT */
  scopeType?: string;
  /** 适用范围对象 ID 列表（PRODUCT=商品ID，MERCHANT=商户ID） */
  scopeIds?: number[];
}

/** 优惠券发放入参 */
export interface CouponIssueDTO {
  merchantId: number;
  templateId: number;
  userIds: number[];
  operator?: string;
  remark?: string;
}

/** 用户选项：发券选择用户时只取最小展示字段 */
export interface UserOption {
  userId: number;
  username: string;
  nickname?: string | null;
  avatar?: string | null;
}

/** 搜索启用用户（由 UserQuery 契约提供，系统模块实现） */
export async function fetchUserOptions(params: { keyword?: string; limit?: number } = {}): Promise<UserOption[]> {
  const res = await http().get("/api/user/options").query(params);
  return unwrapResult<UserOption[]>(res) ?? [];
}

/** 优惠券模板分页 */
export async function fetchCouponTemplatePage(params: PageQuery & {
  merchantId?: number;
  name?: string;
  status?: string;
}): Promise<PageResult<CouponTemplateVO>> {
  const res = await http().get("/api/coupon-template/page").query({ ...params });
  return unwrapPage<CouponTemplateVO>(res);
}

/** 优惠券模板详情 */
export async function fetchCouponTemplateDetail(id: number): Promise<CouponTemplateVO> {
  const res = await http().get(`/api/coupon-template/${id}`);
  return unwrapResult<CouponTemplateVO>(res);
}

/** 新建优惠券模板 */
export async function createCouponTemplate(body: CouponTemplateDTO): Promise<CouponTemplateVO> {
  const res = await http().post("/api/coupon-template").data(body as unknown as Record<string, unknown>);
  return unwrapResult<CouponTemplateVO>(res);
}

/** 编辑优惠券模板 */
export async function updateCouponTemplate(id: number, body: CouponTemplateDTO): Promise<CouponTemplateVO> {
  const res = await http().put(`/api/coupon-template/${id}`).data(body as unknown as Record<string, unknown>);
  return unwrapResult<CouponTemplateVO>(res);
}

/** 删除优惠券模板 */
export async function deleteCouponTemplate(id: number): Promise<boolean> {
  const res = await http().delete(`/api/coupon-template/${id}`);
  return unwrapResult<boolean>(res) ?? false;
}

/** 用户优惠券分页 */
export async function fetchCouponPage(params: PageQuery & {
  merchantId?: number;
  userId?: number;
  status?: string;
  couponNo?: string;
  /** 领取时间起（YYYY-MM-DD HH:mm:ss） */
  startTime?: string;
  /** 领取时间止（YYYY-MM-DD HH:mm:ss） */
  endTime?: string;
}): Promise<PageResult<CouponVO>> {
  const res = await http().get("/api/coupon/page").query({ ...params });
  return unwrapPage<CouponVO>(res);
}

/** 按模板发放优惠券 */
export async function issueCoupon(body: CouponIssueDTO): Promise<CouponVO[]> {
  const res = await http().post("/api/coupon/issue").data(body as unknown as Record<string, unknown>);
  return unwrapResult<CouponVO[]>(res) ?? [];
}

// ==================== 11. 分账 /profit-sharing ====================

/** 分账订单状态 */
export const PROFIT_SHARING_ORDER_STATUSES = [
  { value: "PENDING", label: "待分账" },
  { value: "PROCESSING", label: "分账中" },
  { value: "SUCCEEDED", label: "分账成功" },
  { value: "FAILED", label: "分账失败" },
  { value: "RETURNED", label: "已回退" },
] as const;

/** 分账回退状态 */
export const PROFIT_SHARING_RETURN_STATUSES = [
  { value: "PENDING", label: "处理中" },
  { value: "SUCCEEDED", label: "回退成功" },
  { value: "FAILED", label: "回退失败" },
] as const;

/** 分账接收方状态 */
export const PROFIT_SHARING_RECEIVER_STATUSES = [
  { value: "ENABLED", label: "已启用" },
  { value: "DISABLED", label: "已停用" },
] as const;

/** 分账接收方账号类型 */
export const PROFIT_SHARING_ACCOUNT_TYPES = [
  { value: "MERCHANT_ID", label: "商户号" },
  { value: "PERSONAL_OPENID", label: "个人 openid" },
  { value: "LOGIN_NAME", label: "登录账号" },
] as const;

/** 分账接收方与商户关系 */
export const PROFIT_SHARING_RELATION_TYPES = [
  { value: "PARTNER", label: "合作方" },
  { value: "SERVICE_PROVIDER", label: "服务商" },
  { value: "STORE", label: "门店" },
  { value: "STAFF", label: "员工" },
] as const;

/** 分账订单 */
export interface ProfitSharingOrderVO {
  id: number;
  sharingOrderNo: string;
  merchantId: number;
  channelId: number | null;
  channelType: string | null;
  orderId: number | null;
  orderNo: string | null;
  thirdPartyOrderNo: string | null;
  totalAmount: MoneyValue;
  sharingAmount: MoneyValue;
  receivers: string | null;
  status: string;
  statusDesc: string | null;
  channelOrderNo: string | null;
  failReason: string | null;
  finishAt: string | null;
  remark: string | null;
  createdAt: string | null;
}

/** 分账接收方 */
export interface ProfitSharingReceiverVO {
  id: number;
  merchantId: number;
  channelType: string;
  name: string;
  account: string;
  type: string;
  relationType: string | null;
  ratio: string | null;
  status: string;
  statusDesc: string | null;
  remark: string | null;
  createdAt: string | null;
}

/** 分账回退单 */
export interface ProfitSharingReturnVO {
  id: number;
  returnNo: string | null;
  merchantId: number | null;
  sharingOrderId: number | null;
  sharingOrderNo: string | null;
  orderNo: string | null;
  amount: MoneyValue;
  receiverAccount: string | null;
  reason: string | null;
  status: string;
  statusDesc: string | null;
  channelReturnNo: string | null;
  failReason: string | null;
  finishAt: string | null;
  createdAt: string | null;
}

/** 分账接收方入参 */
export interface ProfitSharingReceiverDTO {
  merchantId: number;
  channelType: string;
  name: string;
  account: string;
  type: string;
  relationType?: string;
  ratio?: string;
  remark?: string;
}

/** 分账回退入参 */
export interface ProfitSharingReturnDTO {
  sharingOrderNo: string;
  receiverAccount: string;
  amount: string;
  reason?: string;
}

/** 分账订单分页 */
export async function fetchProfitSharingOrderPage(params: PageQuery & {
  merchantId?: number;
  sharingOrderNo?: string;
  orderNo?: string;
  status?: string;
}): Promise<PageResult<ProfitSharingOrderVO>> {
  const res = await http().get("/api/profit-sharing/orders/page").query({ ...params });
  return unwrapPage<ProfitSharingOrderVO>(res);
}

/** 分账订单详情 */
export async function fetchProfitSharingOrder(sharingOrderNo: string): Promise<ProfitSharingOrderVO> {
  const res = await http().get(`/api/profit-sharing/orders/${sharingOrderNo}`);
  return unwrapResult<ProfitSharingOrderVO>(res);
}

/** 发起分账回退 */
export async function createProfitSharingReturn(body: ProfitSharingReturnDTO): Promise<ProfitSharingReturnVO> {
  const res = await http().post("/api/profit-sharing/returns").data(body as unknown as Record<string, unknown>);
  return unwrapResult<ProfitSharingReturnVO>(res);
}

/** 分账订单回退记录 */
export async function fetchProfitSharingReturns(sharingOrderNo: string): Promise<ProfitSharingReturnVO[]> {
  const res = await http().get(`/api/profit-sharing/orders/${sharingOrderNo}/returns`);
  return unwrapResult<ProfitSharingReturnVO[]>(res) ?? [];
}

/** 分账接收方列表（merchantId 必填，不分页） */
export async function fetchProfitSharingReceivers(params: {
  merchantId: number;
  channelType?: string;
  status?: string;
}): Promise<ProfitSharingReceiverVO[]> {
  const res = await http().get("/api/profit-sharing/receiver/list").query({ ...params });
  return unwrapResult<ProfitSharingReceiverVO[]>(res) ?? [];
}

/** 分账接收方详情 */
export async function fetchProfitSharingReceiver(id: number): Promise<ProfitSharingReceiverVO> {
  const res = await http().get(`/api/profit-sharing/receiver/${id}`);
  return unwrapResult<ProfitSharingReceiverVO>(res);
}

/** 新建分账接收方 */
export async function createProfitSharingReceiver(body: ProfitSharingReceiverDTO): Promise<ProfitSharingReceiverVO> {
  const res = await http()
    .post("/api/profit-sharing/receiver")
    .data(body as unknown as Record<string, unknown>);
  return unwrapResult<ProfitSharingReceiverVO>(res);
}

/** 编辑分账接收方 */
export async function updateProfitSharingReceiver(
  id: number,
  body: ProfitSharingReceiverDTO,
): Promise<ProfitSharingReceiverVO> {
  const res = await http()
    .put(`/api/profit-sharing/receiver/${id}`)
    .data(body as unknown as Record<string, unknown>);
  return unwrapResult<ProfitSharingReceiverVO>(res);
}

/** 删除分账接收方 */
export async function deleteProfitSharingReceiver(id: number): Promise<boolean> {
  const res = await http().delete(`/api/profit-sharing/receiver/${id}`);
  return unwrapResult<boolean>(res) ?? false;
}

/** 启用分账接收方 */
export async function enableProfitSharingReceiver(id: number): Promise<ProfitSharingReceiverVO> {
  const res = await http().post(`/api/profit-sharing/receiver/${id}/enable`);
  return unwrapResult<ProfitSharingReceiverVO>(res);
}

/** 停用分账接收方 */
export async function disableProfitSharingReceiver(id: number): Promise<ProfitSharingReceiverVO> {
  const res = await http().post(`/api/profit-sharing/receiver/${id}/disable`);
  return unwrapResult<ProfitSharingReceiverVO>(res);
}

// ==================== 12. 订单分表配置 /order-config/partitions ====================

/** 分表配置 */
export interface OrderPartitionConfigVO {
  businessType: string;
  sourceTable: string | null;
  partitionPrefix: string | null;
  partitionGranularity: string | null;
  retentionDays: number | null;
  createAheadDays: number | null;
  migrateBeforeDays: number | null;
  autoCreateEnabled: boolean | null;
  autoMigrateEnabled: boolean | null;
  keepSourceData: boolean | null;
  migrationDryRun: boolean | null;
  tableTimeColumn: string | null;
  tableIdColumn: string | null;
  createTaskKey: string | null;
  migrateTaskKey: string | null;
  lastPartitionTable: string | null;
  lastPartitionAt: string | null;
  lastMigrateAt: string | null;
  remark: string | null;
}

/** 分表策略预览 */
export interface OrderPartitionPreviewVO {
  businessType: string;
  sourceTable: string | null;
  nextPartitionTable: string | null;
  migrateTargetTable: string | null;
  migrateBeforeTime: string | null;
  createTaskKey: string | null;
  migrateTaskKey: string | null;
}

/** 分表配置入参 */
export interface OrderPartitionConfigDTO {
  businessType?: string;
  sourceTable?: string;
  partitionPrefix?: string;
  partitionGranularity?: string;
  retentionDays?: number;
  createAheadDays?: number;
  migrateBeforeDays?: number;
  autoCreateEnabled?: boolean;
  autoMigrateEnabled?: boolean;
  keepSourceData?: boolean;
  migrationDryRun?: boolean;
  tableTimeColumn?: string;
  tableIdColumn?: string;
  remark?: string;
}

/** 分表配置列表 */
export async function fetchOrderPartitionConfigs(): Promise<OrderPartitionConfigVO[]> {
  const res = await http().get("/api/order-config/partitions");
  return unwrapResult<OrderPartitionConfigVO[]>(res) ?? [];
}

/** 保存分表配置 */
export async function updateOrderPartitionConfig(
  businessType: string,
  body: OrderPartitionConfigDTO,
): Promise<OrderPartitionConfigVO> {
  const res = await http()
    .put(`/api/order-config/partitions/${businessType}`)
    .data(body as unknown as Record<string, unknown>);
  return unwrapResult<OrderPartitionConfigVO>(res);
}

/** 预览分表策略 */
export async function previewOrderPartition(businessType: string): Promise<OrderPartitionPreviewVO> {
  const res = await http().get(`/api/order-config/partitions/${businessType}/preview`);
  return unwrapResult<OrderPartitionPreviewVO>(res);
}

/** 手动触发建表 */
export async function triggerPartitionCreate(businessType: string): Promise<void> {
  const res = await http().post(`/api/order-config/partitions/${businessType}/create`);
  unwrapResult<void>(res);
}

/** 手动触发迁移 */
export async function triggerPartitionMigrate(businessType: string): Promise<void> {
  const res = await http().post(`/api/order-config/partitions/${businessType}/migrate`);
  unwrapResult<void>(res);
}

// ==================== 14. 运维看板与回调日志 /ops ====================

/** 回调日志处理状态 */
export const NOTIFY_PROCESS_STATUSES = [
  { value: "PENDING", label: "待处理" },
  { value: "PROCESSING", label: "处理中" },
  { value: "SUCCESS", label: "处理成功" },
] as const;

/** 回调错误处理状态 */
export const NOTIFY_ERROR_STATUSES = [
  { value: "PENDING", label: "待处理" },
  { value: "PROCESSING", label: "处理中" },
  { value: "RESOLVED", label: "已解决" },
  { value: "ABANDONED", label: "已放弃" },
] as const;

/** 回调通知日志（PaymentNotifyLog，无独立 VO） */
export interface PaymentNotifyLog {
  id: number;
  notifyType: string | null;
  tenantId: number | null;
  merchantId: number | null;
  channelId: number | null;
  channelType: string | null;
  channelSubType: string | null;
  orderId: number | null;
  orderNo: string | null;
  refundId: number | null;
  refundNo: string | null;
  thirdPartyTradeNo: string | null;
  requestHeaders: string | null;
  requestBody: string | null;
  requestParams: string | null;
  signVerified: number | null;
  processStatus: string | null;
  processResult: string | null;
  errorMessage: string | null;
  retryCount: number | null;
  receivedAt: string | null;
  processedAt: string | null;
  createTime: string | null;
  updateTime: string | null;
  relatedOrderId: number | null;
  relatedRefundId: number | null;
  receivedTime: string | null;
  processedTime: string | null;
}

/** 回调通知错误（PaymentNotifyError，无独立 VO） */
export interface PaymentNotifyError {
  id: number;
  notifyLogId: number | null;
  notifyType: string | null;
  tenantId: number | null;
  merchantId: number | null;
  orderNo: string | null;
  refundNo: string | null;
  errorType: string | null;
  errorMessage: string | null;
  errorStack: string | null;
  requestData: string | null;
  retryCount: number | null;
  maxRetryCount: number | null;
  nextRetryTime: string | null;
  status: string | null;
  resolvedAt: string | null;
  resolvedBy: string | null;
  remark: string | null;
  createTime: string | null;
  updateTime: string | null;
}

/** 支付概览汇总（裸对象返回，无包装） */
export interface PaymentDashboardSummaryVO {
  startTime: string | null;
  endTime: string | null;
  merchantTotal: number | null;
  activeMerchantCount: number | null;
  configuredMerchantCount: number | null;
  paymentOrderCount: number | null;
  refundCount: number | null;
  transactionCount: number | null;
  callbackRequestCount: number | null;
  successNotifyCount: number | null;
  failedNotifyCount: number | null;
  averageProcessDurationMs: number | null;
  totalConsumeAmount: MoneyValue;
  totalRefundAmount: MoneyValue;
}

/** 回调审计条目 */
export interface PaymentCallbackAuditVO {
  callbackType: string | null;
  callbackName: string | null;
  recommendedPattern: string | null;
  scopedIdentifier: string | null;
  strictScoped: boolean | null;
  effectivePriority: number | null;
  notes: string | null;
}

/** 订单号生成策略 */
export interface PaymentOrderNumberStrategyVO {
  businessType: string | null;
  fieldName: string | null;
  generationRule: string | null;
  callerOverrideField: string | null;
  idempotentRule: string | null;
  notes: string | null;
}

/** 运营总览 */
export interface PaymentOpsOverviewVO {
  callbackAudits: PaymentCallbackAuditVO[] | null;
  orderNumberStrategies: PaymentOrderNumberStrategyVO[] | null;
}

/** 支付概览汇总（startDate/endDate 为 yyyy-MM-dd） */
export async function fetchDashboardSummary(params?: {
  startDate?: string;
  endDate?: string;
}): Promise<PaymentDashboardSummaryVO> {
  const res = await http().get("/api/ops/dashboard/summary").query({ ...(params ?? {}) });
  return unwrapResult<PaymentDashboardSummaryVO>(res);
}

/** 运营总览 */
export async function fetchOpsOverview(): Promise<PaymentOpsOverviewVO> {
  const res = await http().get("/api/ops/overview");
  return unwrapResult<PaymentOpsOverviewVO>(res);
}

/** 回调日志分页 */
export async function fetchNotifyLogPage(params: PageQuery & {
  notifyType?: string;
  processStatus?: string;
  orderNo?: string;
  refundNo?: string;
}): Promise<PageResult<PaymentNotifyLog>> {
  const res = await http().get("/api/ops/notify/log/page").query({ ...params });
  return unwrapPage<PaymentNotifyLog>(res);
}

/** 回调错误分页 */
export async function fetchNotifyErrorPage(params: PageQuery & {
  notifyType?: string;
  status?: string;
  orderNo?: string;
  refundNo?: string;
}): Promise<PageResult<PaymentNotifyError>> {
  const res = await http().get("/api/ops/notify/error/page").query({ ...params });
  return unwrapPage<PaymentNotifyError>(res);
}

// ==================== 支付统计（/api/stat/*） ====================

/**
 * 统计菜单键（与后端 menuKey 一一对应）。
 *
 * <p>页面顶部摘要按 {@code menu} 请求 {@code /api/stat/summary}；
 * 统计配置页按同一批键逐行维护指标、窗口与刷新周期。</p>
 */
export const PAYMENT_STAT_MENUS = [
  { value: "payment-orders", label: "支付订单" },
  { value: "transactions", label: "交易流水" },
  { value: "refunds", label: "退款管理" },
  { value: "withdrawals", label: "提现审核" },
  { value: "wallet-logs", label: "钱包流水" },
  { value: "wallet-orders", label: "钱包订单" },
  { value: "reconciliation", label: "渠道对账" },
  { value: "coupons", label: "用户优惠券" },
  { value: "profit-sharing", label: "分账管理" },
  { value: "merchant", label: "商户配置" },
] as const;

/** 统计菜单键字面量类型 */
export type PaymentStatMenuKey = (typeof PAYMENT_STAT_MENUS)[number]["value"];

/** 统计窗口类型（后端大写枚举） */
export const STAT_WINDOW_TYPES = [
  { value: "TODAY", label: "今日" },
  { value: "LAST_7_DAYS", label: "近 7 天" },
  { value: "ALL", label: "全部" },
] as const;

/** 统计窗口类型字面量类型 */
export type StatWindowType = (typeof STAT_WINDOW_TYPES)[number]["value"];

/** 统计指标：后端已算好 label/value/unit/tone，前端只负责展示 */
export interface PaymentStatMetric {
  key: string;
  label: string;
  value: string | number | null;
  unit?: string | null;
  tone?: string | null;
}

/** 统计指标定义（目录项，含中文展示名） */
export interface PaymentStatMetricDef {
  key: string;
  label: string;
  unit?: string | null;
  tone?: string | null;
}

/** 页面统计摘要 */
export interface PaymentStatSummaryVO {
  menu: string;
  computedAt: string | null;
  metrics: PaymentStatMetric[] | null;
}

/** 统计配置（读） */
export interface PaymentStatConfigVO {
  menuKey: string;
  menuLabel?: string | null;
  metricKeys: string[] | null;
  windowType: string | null;
  intervalSeconds: number | null;
  enabled: boolean | null;
}

/** 统计配置（写） */
export interface PaymentStatConfigDTO {
  menuKey: string;
  metricKeys: string[];
  windowType: string;
  intervalSeconds: number;
  enabled: boolean;
}

/** 按菜单键取统计摘要（列表页顶部摘要） */
export async function fetchPaymentStatSummary(menu: string): Promise<PaymentStatSummaryVO> {
  const res = await http().get("/api/stat/summary").query({ menu });
  return unwrapResult<PaymentStatSummaryVO>(res);
}

/** 统计指标目录（菜单键 → 指标定义，含中文展示名） */
export async function fetchPaymentStatMetrics(): Promise<Record<string, PaymentStatMetricDef[]>> {
  const res = await http().get("/api/stat/metrics");
  return unwrapResult<Record<string, PaymentStatMetricDef[]>>(res) ?? {};
}

/** 统计配置列表 */
export async function fetchPaymentStatConfigs(): Promise<PaymentStatConfigVO[]> {
  const res = await http().get("/api/stat/config");
  return unwrapResult<PaymentStatConfigVO[]>(res) ?? [];
}

/** 保存单条统计配置 */
export async function savePaymentStatConfig(body: PaymentStatConfigDTO): Promise<void> {
  const res = await http().put("/api/stat/config").data(body as unknown as Record<string, unknown>);
  unwrapResult<void>(res);
}

/** 立即刷新统计缓存 */
export async function refreshPaymentStat(): Promise<void> {
  const res = await http().post("/api/stat/refresh");
  unwrapResult<void>(res);
}

/** 重试失败回调（返回裸 Boolean，需单独解包） */
export async function retryNotifyError(id: number): Promise<boolean> {
  const res = await http().post(`/api/ops/notify/error/${id}/retry`);
  const body = ((res as { data?: unknown })?.data ?? res) as unknown;
  if (body === true) return true;
  if (body && typeof body === "object") {
    const obj = body as { code?: string | number; success?: boolean; ok?: boolean; data?: unknown };
    if (obj.success === false || obj.ok === false) return false;
    if (typeof obj.data === "boolean") return obj.data;
    return false;
  }
  return false;
}

// ==================== 13. 商品管理 /product ====================

/**
 * 商品分页（GET /api/product/page，后端 ProductQueryDTO：
 * page/size/keyword/merchantId/status/discounted/auditStatus）。
 *
 * <p>注意分页参数是 page/size（不是 pageNum/pageSize），与订单/商户同口径。</p>
 */
export async function fetchProductPage(params: {
  page?: number;
  size?: number;
  keyword?: string;
  merchantId?: number;
  status?: string;
  /** 仅看有折扣商品（后端 discountRate < 1） */
  discounted?: boolean;
  /** 审核状态 PENDING / APPROVED / REJECTED */
  auditStatus?: string;
}): Promise<PageResult<ProductVO>> {
  const res = await http().get("/api/product/page").query({ ...params });
  return unwrapPage<ProductVO>(res);
}

/** 商品售卖统计（GET /api/product/stats） */
export async function fetchProductStats(): Promise<ProductStatsVO> {
  const res = await http().get("/api/product/stats");
  return unwrapResult<ProductStatsVO>(res);
}

/** 商品详情 */
export async function fetchProductDetail(id: number): Promise<ProductVO> {
  const res = await http().get(`/api/product/${id}`);
  return unwrapResult<ProductVO>(res);
}

/** 新建商品 */
export async function createProduct(body: ProductDTO): Promise<ProductVO> {
  const res = await http().post("/api/product").data(body as unknown as Record<string, unknown>);
  return unwrapResult<ProductVO>(res);
}

/** 编辑商品 */
export async function updateProduct(id: number, body: ProductDTO): Promise<ProductVO> {
  const res = await http().put(`/api/product/${id}`).data(body as unknown as Record<string, unknown>);
  return unwrapResult<ProductVO>(res);
}

/** 商品启停（POST 语义为 @RequestParam status，走 query 而不是 body） */
export async function operateProductStatus(id: number, status: string): Promise<boolean> {
  const res = await http().put(`/api/product/${id}/status`).query({ status });
  return unwrapResult<boolean>(res) ?? false;
}

/** 删除商品（软删） */
export async function deleteProduct(id: number): Promise<boolean> {
  const res = await http().delete(`/api/product/${id}`);
  return unwrapResult<boolean>(res) ?? false;
}

/** 审核商品：APPROVED 通过 / REJECTED 驳回 */
export async function auditProduct(
  id: number,
  body: { status: string; remark?: string },
): Promise<ProductVO> {
  const res = await http().put(`/api/product/${id}/audit`).data(body);
  return unwrapResult<ProductVO>(res);
}

/** 我的商品分页（用户端，后端强制 creatorId=当前登录用户） */
export async function fetchMyProductPage(params: {
  page?: number;
  size?: number;
  keyword?: string;
  status?: string;
  auditStatus?: string;
}): Promise<PageResult<ProductVO>> {
  const res = await http().get("/api/product/mine").query({ ...params });
  return unwrapPage<ProductVO>(res);
}

/** 用户提交商品（待审核；商户关系由管理员审核后配置） */
export async function submitMyProduct(body: ProductDTO): Promise<ProductVO> {
  const res = await http().post("/api/product/mine").data(body as unknown as Record<string, unknown>);
  return unwrapResult<ProductVO>(res);
}

/** 用户修改自己提交的商品（重新待审核） */
export async function updateMyProduct(id: number, body: ProductDTO): Promise<ProductVO> {
  const res = await http()
    .put(`/api/product/mine/${id}`)
    .data(body as unknown as Record<string, unknown>);
  return unwrapResult<ProductVO>(res);
}

/** 用户删除自己提交的商品 */
export async function deleteMyProduct(id: number): Promise<boolean> {
  const res = await http().delete(`/api/product/mine/${id}`);
  return unwrapResult<boolean>(res) ?? false;
}

/** 上传商品图片（复用 common-service 的本地文件上传端点，返回可直显的 /v2/file/view URL） */
export async function uploadProductImage(file: File): Promise<{ url: string; key?: string }> {
  const form = new FormData();
  form.append("file", file);
  form.append("fileBucket", "default");
  const res = await http().post("/api/v2/file/upload").data(form);
  const body = ((res as { data?: unknown })?.data ?? res) as {
    code?: number | string;
    success?: boolean;
    data?: { url?: string; key?: string } | null;
    message?: string;
    msg?: string;
  };
  if (body.success === true || body.code === 0 || body.code === "00000") {
    const url = body.data?.url;
    if (!url) throw new Error("上传返回缺少图片地址");
    return { url, key: body.data?.key };
  }
  throw new Error(body.message || body.msg || "图片上传失败");
}

/**
 * 购买明细分页（GET /api/product/purchases，分页参数 page/size）。
 *
 * <p>含 source=THIRD_PARTY 的历史单行快照；商户/用户为后端翻译名称。</p>
 */
export async function fetchProductPurchasePage(params: {
  productId?: number;
  merchantId?: number;
  page?: number;
  size?: number;
}): Promise<PageResult<ProductPurchaseVO>> {
  const res = await http().get("/api/product/purchases").query({ ...params });
  return unwrapPage<ProductPurchaseVO>(res);
}

// ==================== 14. 商品库存 /stock ====================

/** 库存分页（GET /api/stock/page，page/size 命名） */
export async function fetchStockPage(params: {
  page?: number;
  size?: number;
  keyword?: string;
  status?: string;
}): Promise<PageResult<ProductStockVO>> {
  const res = await http().get("/api/stock/page").query({ ...params });
  return unwrapPage<ProductStockVO>(res);
}

/** 低库存/缺货告警 */
export async function fetchStockAlerts(): Promise<ProductStockVO[]> {
  const res = await http().get("/api/stock/alerts");
  return unwrapResult<ProductStockVO[]>(res) ?? [];
}

/** 出入库记录分页（GET /api/stock/logs，productId/page/size） */
export async function fetchStockLogs(params: {
  productId?: number;
  page?: number;
  size?: number;
}): Promise<PageResult<ProductStockLogVO>> {
  const res = await http().get("/api/stock/logs").query({ ...params });
  return unwrapPage<ProductStockLogVO>(res);
}

/** 初始化缺失库存（批量） */
export async function initMissingProductStocks(): Promise<number> {
  const res = await http().post("/api/stock/init-missing");
  return unwrapResult<number>(res) ?? 0;
}

/** 初始化商品库存（幂等） */
export async function ensureProductStock(productId: number): Promise<ProductStockVO> {
  const res = await http().post(`/api/stock/${productId}`);
  return unwrapResult<ProductStockVO>(res);
}

/** 设置库存数量与安全库存 */
export async function setProductStock(
  productId: number,
  body: { quantity: string; safetyStock: string; reason?: string },
): Promise<ProductStockVO> {
  const res = await http().put(`/api/stock/${productId}`).data(body);
  return unwrapResult<ProductStockVO>(res);
}

/** 增减库存（正数入库 / 负数出库） */
export async function adjustProductStock(
  productId: number,
  body: { delta: string; reason?: string },
): Promise<ProductStockVO> {
  const res = await http().post(`/api/stock/${productId}/adjust`).data(body);
  return unwrapResult<ProductStockVO>(res);
}

// ==================== 14. 运维看板与回调日志 /ops ====================

/** 回调日志处理状态 */
export const NOTIFY_PROCESS_STATUSES = [
  { value: "PENDING", label: "待处理" },
  { value: "PROCESSING", label: "处理中" },
  { value: "SUCCESS", label: "处理成功" },
] as const;

/** 回调错误处理状态 */
export const NOTIFY_ERROR_STATUSES = [
  { value: "PENDING", label: "待处理" },
  { value: "PROCESSING", label: "处理中" },
  { value: "RESOLVED", label: "已解决" },
  { value: "ABANDONED", label: "已放弃" },
] as const;

/** 回调通知日志（PaymentNotifyLog，无独立 VO） */
export interface PaymentNotifyLog {
  id: number;
  notifyType: string | null;
  tenantId: number | null;
  merchantId: number | null;
  channelId: number | null;
  channelType: string | null;
  channelSubType: string | null;
  orderId: number | null;
  orderNo: string | null;
  refundId: number | null;
  refundNo: string | null;
  thirdPartyTradeNo: string | null;
  requestHeaders: string | null;
  requestBody: string | null;
  requestParams: string | null;
  signVerified: number | null;
  processStatus: string | null;
  processResult: string | null;
  errorMessage: string | null;
  retryCount: number | null;
  receivedAt: string | null;
  processedAt: string | null;
  createTime: string | null;
  updateTime: string | null;
  relatedOrderId: number | null;
  relatedRefundId: number | null;
  receivedTime: string | null;
  processedTime: string | null;
}

/** 回调通知错误（PaymentNotifyError，无独立 VO） */
export interface PaymentNotifyError {
  id: number;
  notifyLogId: number | null;
  notifyType: string | null;
  tenantId: number | null;
  merchantId: number | null;
  orderNo: string | null;
  refundNo: string | null;
  errorType: string | null;
  errorMessage: string | null;
  errorStack: string | null;
  requestData: string | null;
  retryCount: number | null;
  maxRetryCount: number | null;
  nextRetryTime: string | null;
  status: string | null;
  resolvedAt: string | null;
  resolvedBy: string | null;
  remark: string | null;
  createTime: string | null;
  updateTime: string | null;
}

/** 支付概览汇总（裸对象返回，无包装） */
export interface PaymentDashboardSummaryVO {
  startTime: string | null;
  endTime: string | null;
  merchantTotal: number | null;
  activeMerchantCount: number | null;
  configuredMerchantCount: number | null;
  paymentOrderCount: number | null;
  refundCount: number | null;
  transactionCount: number | null;
  callbackRequestCount: number | null;
  successNotifyCount: number | null;
  failedNotifyCount: number | null;
  averageProcessDurationMs: number | null;
  totalConsumeAmount: MoneyValue;
  totalRefundAmount: MoneyValue;
}

/** 回调审计条目 */
export interface PaymentCallbackAuditVO {
  callbackType: string | null;
  callbackName: string | null;
  recommendedPattern: string | null;
  scopedIdentifier: string | null;
  strictScoped: boolean | null;
  effectivePriority: number | null;
  notes: string | null;
}

/** 订单号生成策略 */
export interface PaymentOrderNumberStrategyVO {
  businessType: string | null;
  fieldName: string | null;
  generationRule: string | null;
  callerOverrideField: string | null;
  idempotentRule: string | null;
  notes: string | null;
}

/** 运营总览 */
export interface PaymentOpsOverviewVO {
  callbackAudits: PaymentCallbackAuditVO[] | null;
  orderNumberStrategies: PaymentOrderNumberStrategyVO[] | null;
}

/** 支付概览汇总（startDate/endDate 为 yyyy-MM-dd） */
export async function fetchDashboardSummary(params?: {
  startDate?: string;
  endDate?: string;
}): Promise<PaymentDashboardSummaryVO> {
  const res = await http().get("/api/ops/dashboard/summary").query({ ...(params ?? {}) });
  return unwrapResult<PaymentDashboardSummaryVO>(res);
}

/** 运营总览 */
export async function fetchOpsOverview(): Promise<PaymentOpsOverviewVO> {
  const res = await http().get("/api/ops/overview");
  return unwrapResult<PaymentOpsOverviewVO>(res);
}

/** 回调日志分页 */
export async function fetchNotifyLogPage(params: PageQuery & {
  notifyType?: string;
  processStatus?: string;
  orderNo?: string;
  refundNo?: string;
}): Promise<PageResult<PaymentNotifyLog>> {
  const res = await http().get("/api/ops/notify/log/page").query({ ...params });
  return unwrapPage<PaymentNotifyLog>(res);
}

/** 回调错误分页 */
export async function fetchNotifyErrorPage(params: PageQuery & {
  notifyType?: string;
  status?: string;
  orderNo?: string;
  refundNo?: string;
}): Promise<PageResult<PaymentNotifyError>> {
  const res = await http().get("/api/ops/notify/error/page").query({ ...params });
  return unwrapPage<PaymentNotifyError>(res);
}

// ==================== 支付统计（/api/stat/*） ====================

/**
 * 统计菜单键（与后端 menuKey 一一对应）。
 *
 * <p>页面顶部摘要按 {@code menu} 请求 {@code /api/stat/summary}；
 * 统计配置页按同一批键逐行维护指标、窗口与刷新周期。</p>
 */
export const PAYMENT_STAT_MENUS = [
  { value: "payment-orders", label: "支付订单" },
  { value: "transactions", label: "交易流水" },
  { value: "refunds", label: "退款管理" },
  { value: "withdrawals", label: "提现审核" },
  { value: "wallet-logs", label: "钱包流水" },
  { value: "wallet-orders", label: "钱包订单" },
  { value: "reconciliation", label: "渠道对账" },
  { value: "coupons", label: "用户优惠券" },
  { value: "profit-sharing", label: "分账管理" },
  { value: "merchant", label: "商户配置" },
] as const;

/** 统计菜单键字面量类型 */
export type PaymentStatMenuKey = (typeof PAYMENT_STAT_MENUS)[number]["value"];

/** 统计窗口类型（后端大写枚举） */
export const STAT_WINDOW_TYPES = [
  { value: "TODAY", label: "今日" },
  { value: "LAST_7_DAYS", label: "近 7 天" },
  { value: "ALL", label: "全部" },
] as const;

/** 统计窗口类型字面量类型 */
export type StatWindowType = (typeof STAT_WINDOW_TYPES)[number]["value"];

/** 统计指标：后端已算好 label/value/unit/tone，前端只负责展示 */
export interface PaymentStatMetric {
  key: string;
  label: string;
  value: string | number | null;
  unit?: string | null;
  tone?: string | null;
}

/** 统计指标定义（目录项，含中文展示名） */
export interface PaymentStatMetricDef {
  key: string;
  label: string;
  unit?: string | null;
  tone?: string | null;
}

/** 页面统计摘要 */
export interface PaymentStatSummaryVO {
  menu: string;
  computedAt: string | null;
  metrics: PaymentStatMetric[] | null;
}

/** 统计配置（读） */
export interface PaymentStatConfigVO {
  menuKey: string;
  menuLabel?: string | null;
  metricKeys: string[] | null;
  windowType: string | null;
  intervalSeconds: number | null;
  enabled: boolean | null;
}

/** 统计配置（写） */
export interface PaymentStatConfigDTO {
  menuKey: string;
  metricKeys: string[];
  windowType: string;
  intervalSeconds: number;
  enabled: boolean;
}

/** 按菜单键取统计摘要（列表页顶部摘要） */
export async function fetchPaymentStatSummary(menu: string): Promise<PaymentStatSummaryVO> {
  const res = await http().get("/api/stat/summary").query({ menu });
  return unwrapResult<PaymentStatSummaryVO>(res);
}

/** 统计指标目录（菜单键 → 指标定义，含中文展示名） */
export async function fetchPaymentStatMetrics(): Promise<Record<string, PaymentStatMetricDef[]>> {
  const res = await http().get("/api/stat/metrics");
  return unwrapResult<Record<string, PaymentStatMetricDef[]>>(res) ?? {};
}

/** 统计配置列表 */
export async function fetchPaymentStatConfigs(): Promise<PaymentStatConfigVO[]> {
  const res = await http().get("/api/stat/config");
  return unwrapResult<PaymentStatConfigVO[]>(res) ?? [];
}

/** 保存单条统计配置 */
export async function savePaymentStatConfig(body: PaymentStatConfigDTO): Promise<void> {
  const res = await http().put("/api/stat/config").data(body as unknown as Record<string, unknown>);
  unwrapResult<void>(res);
}

/** 立即刷新统计缓存 */
export async function refreshPaymentStat(): Promise<void> {
  const res = await http().post("/api/stat/refresh");
  unwrapResult<void>(res);
}

/** 重试失败回调（返回裸 Boolean，需单独解包） */
export async function retryNotifyError(id: number): Promise<boolean> {
  const res = await http().post(`/api/ops/notify/error/${id}/retry`);
  const body = ((res as { data?: unknown })?.data ?? res) as unknown;
  if (body === true) return true;
  if (body && typeof body === "object") {
    const obj = body as { code?: string | number; success?: boolean; ok?: boolean; data?: unknown };
    if (obj.success === false || obj.ok === false) return false;
    if (typeof obj.data === "boolean") return obj.data;
    return false;
  }
  return false;
}

// ==================== 13. 商品管理 /product ====================

/**
 * 商品分页（GET /api/product/page，后端 ProductQueryDTO：
 * page/size/keyword/merchantId/status/discounted/auditStatus）。
 *
 * <p>注意分页参数是 page/size（不是 pageNum/pageSize），与订单/商户同口径。</p>
 */
export async function fetchProductPage(params: {
  page?: number;
  size?: number;
  keyword?: string;
  merchantId?: number;
  status?: string;
  /** 仅看有折扣商品（后端 discountRate < 1） */
  discounted?: boolean;
  /** 审核状态 PENDING / APPROVED / REJECTED */
  auditStatus?: string;
}): Promise<PageResult<ProductVO>> {
  const res = await http().get("/api/product/page").query({ ...params });
  return unwrapPage<ProductVO>(res);
}

/** 商品售卖统计（GET /api/product/stats） */
export async function fetchProductStats(): Promise<ProductStatsVO> {
  const res = await http().get("/api/product/stats");
  return unwrapResult<ProductStatsVO>(res);
}

/** 商品详情 */
export async function fetchProductDetail(id: number): Promise<ProductVO> {
  const res = await http().get(`/api/product/${id}`);
  return unwrapResult<ProductVO>(res);
}

/** 新建商品 */
export async function createProduct(body: ProductDTO): Promise<ProductVO> {
  const res = await http().post("/api/product").data(body as unknown as Record<string, unknown>);
  return unwrapResult<ProductVO>(res);
}

/** 编辑商品 */
export async function updateProduct(id: number, body: ProductDTO): Promise<ProductVO> {
  const res = await http().put(`/api/product/${id}`).data(body as unknown as Record<string, unknown>);
  return unwrapResult<ProductVO>(res);
}

/** 商品启停（POST 语义为 @RequestParam status，走 query 而不是 body） */
export async function operateProductStatus(id: number, status: string): Promise<boolean> {
  const res = await http().put(`/api/product/${id}/status`).query({ status });
  return unwrapResult<boolean>(res) ?? false;
}

/** 删除商品（软删） */
export async function deleteProduct(id: number): Promise<boolean> {
  const res = await http().delete(`/api/product/${id}`);
  return unwrapResult<boolean>(res) ?? false;
}

/** 审核商品：APPROVED 通过 / REJECTED 驳回 */
export async function auditProduct(
  id: number,
  body: { status: string; remark?: string },
): Promise<ProductVO> {
  const res = await http().put(`/api/product/${id}/audit`).data(body);
  return unwrapResult<ProductVO>(res);
}

/** 我的商品分页（用户端，后端强制 creatorId=当前登录用户） */
export async function fetchMyProductPage(params: {
  page?: number;
  size?: number;
  keyword?: string;
  status?: string;
  auditStatus?: string;
}): Promise<PageResult<ProductVO>> {
  const res = await http().get("/api/product/mine").query({ ...params });
  return unwrapPage<ProductVO>(res);
}

/** 用户提交商品（待审核；商户关系由管理员审核后配置） */
export async function submitMyProduct(body: ProductDTO): Promise<ProductVO> {
  const res = await http().post("/api/product/mine").data(body as unknown as Record<string, unknown>);
  return unwrapResult<ProductVO>(res);
}

/** 用户修改自己提交的商品（重新待审核） */
export async function updateMyProduct(id: number, body: ProductDTO): Promise<ProductVO> {
  const res = await http()
    .put(`/api/product/mine/${id}`)
    .data(body as unknown as Record<string, unknown>);
  return unwrapResult<ProductVO>(res);
}

/** 用户删除自己提交的商品 */
export async function deleteMyProduct(id: number): Promise<boolean> {
  const res = await http().delete(`/api/product/mine/${id}`);
  return unwrapResult<boolean>(res) ?? false;
}

/** 上传商品图片（复用 common-service 的本地文件上传端点，返回可直显的 /v2/file/view URL） */
export async function uploadProductImage(file: File): Promise<{ url: string; key?: string }> {
  const form = new FormData();
  form.append("file", file);
  form.append("fileBucket", "default");
  const res = await http().post("/api/v2/file/upload").data(form);
  const body = ((res as { data?: unknown })?.data ?? res) as {
    code?: number | string;
    success?: boolean;
    data?: { url?: string; key?: string } | null;
    message?: string;
    msg?: string;
  };
  if (body.success === true || body.code === 0 || body.code === "00000") {
    const url = body.data?.url;
    if (!url) throw new Error("上传返回缺少图片地址");
    return { url, key: body.data?.key };
  }
  throw new Error(body.message || body.msg || "图片上传失败");
}

/**
 * 购买明细分页（GET /api/product/purchases，分页参数 page/size）。
 *
 * <p>含 source=THIRD_PARTY 的历史单行快照；商户/用户为后端翻译名称。</p>
 */
export async function fetchProductPurchasePage(params: {
  productId?: number;
  merchantId?: number;
  page?: number;
  size?: number;
}): Promise<PageResult<ProductPurchaseVO>> {
  const res = await http().get("/api/product/purchases").query({ ...params });
  return unwrapPage<ProductPurchaseVO>(res);
}

// ==================== 14. 商品库存 /stock ====================

/** 库存分页（GET /api/stock/page，page/size 命名） */
export async function fetchStockPage(params: {
  page?: number;
  size?: number;
  keyword?: string;
  status?: string;
}): Promise<PageResult<ProductStockVO>> {
  const res = await http().get("/api/stock/page").query({ ...params });
  return unwrapPage<ProductStockVO>(res);
}

/** 低库存/缺货告警 */
export async function fetchStockAlerts(): Promise<ProductStockVO[]> {
  const res = await http().get("/api/stock/alerts");
  return unwrapResult<ProductStockVO[]>(res) ?? [];
}

/** 出入库记录分页（GET /api/stock/logs，productId/page/size） */
export async function fetchStockLogs(params: {
  productId?: number;
  page?: number;
  size?: number;
}): Promise<PageResult<ProductStockLogVO>> {
  const res = await http().get("/api/stock/logs").query({ ...params });
  return unwrapPage<ProductStockLogVO>(res);
}

/** 初始化缺失库存（批量） */
export async function initMissingProductStocks(): Promise<number> {
  const res = await http().post("/api/stock/init-missing");
  return unwrapResult<number>(res) ?? 0;
}

/** 初始化商品库存（幂等） */
export async function ensureProductStock(productId: number): Promise<ProductStockVO> {
  const res = await http().post(`/api/stock/${productId}`);
  return unwrapResult<ProductStockVO>(res);
}

/** 设置库存数量与安全库存 */
export async function setProductStock(
  productId: number,
  body: { quantity: string; safetyStock: string; reason?: string },
): Promise<ProductStockVO> {
  const res = await http().put(`/api/stock/${productId}`).data(body);
  return unwrapResult<ProductStockVO>(res);
}

/** 增减库存（正数入库 / 负数出库） */
export async function adjustProductStock(
  productId: number,
  body: { delta: string; reason?: string },
): Promise<ProductStockVO> {
  const res = await http().post(`/api/stock/${productId}/adjust`).data(body);
  return unwrapResult<ProductStockVO>(res);
}

// ==================== 14. 统一预支付 /prepay ====================

/** 第三方预付款订单支付结果（表单 HTML 由渠道签名返回，前端只展示跳转入口） */
export interface PaymentResultVO {
  success?: boolean | null;
  status?: string | null;
  message?: string | null;
  payUrl?: string | null;
  formHtml?: string | null;
  codeUrl?: string | null;
  rawResponse?: string | null;
  [key: string]: unknown;
}

/** 统一预支付结果（预付/已消费/剩余/本次退还） */
export interface PrepayResultVO {
  orderNo: string;
  prepayAmount: MoneyValue;
  consumedAmount: MoneyValue;
  remainingAmount: MoneyValue;
  refundedAmount: MoneyValue;
  settled: boolean;
  status: string | null;
}

/** 预存资金到目标订单钱包（钱包等内部台账直接入金） */
export async function prepayAdvance(body: {
  orderNo: string;
  prepayAmount: string;
  operator?: string;
}): Promise<PrepayResultVO> {
  const res = await http().post("/api/prepay/prepay").data(body as unknown as Record<string, unknown>);
  return unwrapResult<PrepayResultVO>(res);
}

/** 创建第三方真实预付款订单并返回渠道支付结果（含表单 HTML） */
export async function createPrepayThirdPartyOrder(body: {
  orderNo: string;
  prepayAmount: string;
  operator?: string;
}): Promise<PaymentResultVO> {
  const res = await http().post("/api/prepay/order").data(body as unknown as Record<string, unknown>);
  return unwrapResult<PaymentResultVO>(res);
}

/** 按实际费用消费，剩余低于阈值时结束并退还 */
export async function prepayConsume(body: {
  orderNo: string;
  amount: string;
  reason?: string;
  operator?: string;
}): Promise<PrepayResultVO> {
  const res = await http().post("/api/prepay/consume").data(body as unknown as Record<string, unknown>);
  return unwrapResult<PrepayResultVO>(res);
}

/** 查询预支付状态 */
export async function fetchPrepayStatus(orderNo: string): Promise<PrepayResultVO> {
  const res = await http().get("/api/prepay/status").query({ orderNo });
  return unwrapResult<PrepayResultVO>(res);
}

// ==================== 15. 微信支付分 /wechat/payscore/order ====================

/** 微信支付分订单 */
export interface WechatPayScoreOrderVO {
  id: number;
  merchantId: number | null;
  channelId: number | null;
  userId: number | null;
  outOrderNo: string | null;
  serviceOrderNo: string | null;
  appId: string | null;
  serviceId: string | null;
  openId: string | null;
  state: string | null;
  totalAmount: MoneyValue;
  notifyUrl: string | null;
  serviceIntroduction: string | null;
  startTime: string | null;
  endTime: string | null;
  finishType: string | null;
  reason: string | null;
  finishReason: string | null;
  packageInfo: string | null;
  attach: string | null;
  requestPayload: string | null;
  responsePayload: string | null;
  remark: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  createTime: string | null;
  updateTime: string | null;
}

/** 微信支付分订单状态（后端 state 原值） */
export const PAY_SCORE_STATES = [
  { value: "", label: "全部" },
  { value: "CREATED", label: "已创建" },
  { value: "USER_CONFIRMED", label: "用户已确认" },
  { value: "MCH_COMPLETE", label: "商户已完结" },
  { value: "USER_PAID", label: "用户已支付" },
  { value: "MCH_CANCELLED", label: "商户已取消" },
  { value: "EXPIRED", label: "已过期" },
] as const;

/** 微信支付分订单分页 */
export async function fetchPayScoreOrderPage(params: {
  pageNum?: number;
  pageSize?: number;
  merchantId?: number;
  channelId?: number;
  openId?: string;
  state?: string;
}): Promise<PageResult<WechatPayScoreOrderVO>> {
  const res = await http().get("/api/wechat/payscore/order/page").query({ ...params });
  return unwrapPage<WechatPayScoreOrderVO>(res);
}

/** 微信支付分订单详情 */
export async function fetchPayScoreOrder(outOrderNo: string): Promise<WechatPayScoreOrderVO> {
  const res = await http().get(`/api/wechat/payscore/order/${encodeURIComponent(outOrderNo)}`);
  return unwrapResult<WechatPayScoreOrderVO>(res);
}

/** 创建微信支付分订单 */
export async function createPayScoreOrder(body: Record<string, unknown>): Promise<WechatPayScoreOrderVO> {
  const res = await http().post("/api/wechat/payscore/order").data(body);
  return unwrapResult<WechatPayScoreOrderVO>(res);
}

/** 同步微信支付分订单状态 */
export async function syncPayScoreOrder(outOrderNo: string): Promise<WechatPayScoreOrderVO> {
  const res = await http().post(`/api/wechat/payscore/order/${encodeURIComponent(outOrderNo)}/sync`);
  return unwrapResult<WechatPayScoreOrderVO>(res);
}

/** 完结微信支付分订单 */
export async function completePayScoreOrder(
  outOrderNo: string,
  body?: Record<string, unknown>,
): Promise<WechatPayScoreOrderVO> {
  const req = http().post(`/api/wechat/payscore/order/${encodeURIComponent(outOrderNo)}/complete`);
  if (body) req.data(body);
  const res = await req;
  return unwrapResult<WechatPayScoreOrderVO>(res);
}

/** 取消微信支付分订单 */
export async function cancelPayScoreOrder(
  outOrderNo: string,
  body?: Record<string, unknown>,
): Promise<WechatPayScoreOrderVO> {
  const req = http().post(`/api/wechat/payscore/order/${encodeURIComponent(outOrderNo)}/cancel`);
  if (body) req.data(body);
  const res = await req;
  return unwrapResult<WechatPayScoreOrderVO>(res);
}

// ==================== 16. 会员多行折扣试算 ====================

/** 多行试算明细行 */
export interface MemberDiscountLineInput {
  productId?: number | null;
  amount: string;
}

/** 多行试算逐行结果 */
export interface MemberDiscountLinePreviewVO {
  productId: number | null;
  originalAmount: MoneyValue;
  payableAmount: MoneyValue;
  discountAmount: MoneyValue;
  matched: boolean | null;
}

/** 会员折扣多行试算结果 */
export interface MemberDiscountLinesPreviewVO {
  memberActive: boolean | null;
  planId: number | null;
  planName: string | null;
  discountRate: MoneyValue;
  originalAmount: MoneyValue;
  payableAmount: MoneyValue;
  discountAmount: MoneyValue;
  lines: MemberDiscountLinePreviewVO[] | null;
}

/** 会员折扣多行试算（与普通下单多商品明细同口径） */
export async function fetchMemberDiscountLinesPreview(body: {
  merchantId: number;
  userId: number;
  channelType?: string;
  items: MemberDiscountLineInput[];
}): Promise<MemberDiscountLinesPreviewVO> {
  const res = await http().post("/api/member/discount-preview/lines").data(body as unknown as Record<string, unknown>);
  return unwrapResult<MemberDiscountLinesPreviewVO>(res);
}
