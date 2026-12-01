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
  if (ok) {
    return body.data ?? { pageNo: 1, pageSize: 10, totalPages: 0, total: 0, data: [] };
  }
  throw new Error(body?.message || body?.msg || "请求失败");
}

// ==================== 枚举字典（§23） ====================

/** 订单状态 */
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
  completeTime: string | null;
  refundTime: string | null;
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
  channelId: number | null;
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
  userId: number;
  availableBalance: MoneyValue;
  frozenBalance: MoneyValue;
  status: string | null;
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
  userId: number;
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
  remark?: string;
}

/** 对账触发入参 */
export interface ReconciliationTriggerDTO {
  merchantId?: number;
  channelType?: string;
  billDate?: string;
}

// ==================== 1. 支付订单 /order ====================

/** 订单分页列表（注意：page/size 命名） */
export async function fetchOrderPage(params: {
  page?: number;
  size?: number;
  merchantId?: number;
  orderNo?: string;
  status?: string;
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

/** 取消订单（refund=true 已支付先退款再取消；false 仅取消 PENDING/PAYING） */
export async function cancelOrder(id: number, refund: boolean, body?: OrderOperateDTO): Promise<boolean> {
  const res = await http()
    .put(`/api/order/${id}/cancel`)
    .query({ refund })
    .data({ ...(body ?? {}) } as unknown as Record<string, unknown>);
  return unwrapResult<boolean>(res) ?? false;
}

/** 订单退款申请（RefundApplyDTO 必填） */
export async function refundOrder(id: number, body: RefundApplyDTO): Promise<boolean> {
  const res = await http().post(`/api/order/${id}/refund`).data(body as unknown as Record<string, unknown>);
  return unwrapResult<boolean>(res) ?? false;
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

/** 提现审批分页（pageNum/pageSize；status 如 PENDING/APPROVED/REJECTED） */
export async function fetchWithdrawApprovalPage(params: PageQuery & { status?: string }): Promise<PageResult<WalletWithdrawApproval>> {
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
  createdAt: string | null;
  updatedAt: string | null;
}

/** 用户优惠券 */
export interface CouponVO {
  id: number;
  merchantId: number;
  userId: number | null;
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
}

/** 优惠券发放入参 */
export interface CouponIssueDTO {
  merchantId: number;
  templateId: number;
  userIds: number[];
  operator?: string;
  remark?: string;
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

// ==================== 12. 微信支付分 /wechat/payscore/order ====================

/** 支付分订单 */
export interface WechatPayScoreOrderVO {
  id: number;
  merchantId: number;
  channelId: number | null;
  userId: number | null;
  outOrderNo: string;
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

/** 支付分下单入参 */
export interface WechatPayScoreCreateDTO {
  merchantId?: number;
  channelId: number;
  userId?: number;
  outOrderNo?: string;
  serviceId?: string;
  openId: string;
  totalAmount: string;
  notifyUrl?: string;
  serviceIntroduction?: string;
  startTime?: string;
  endTime?: string;
  reason?: string;
  finishType?: string;
  needUserConfirm?: boolean;
  attach?: string;
  postPayments?: Array<Record<string, unknown>>;
  postDiscounts?: Array<Record<string, unknown>>;
  extraParams?: Record<string, unknown>;
  remark?: string;
}

/** 支付分完结入参 */
export interface WechatPayScoreCompleteDTO {
  totalAmount?: string;
  finishType?: string;
  reason?: string;
  endTime?: string;
  postPayments?: Array<Record<string, unknown>>;
  postDiscounts?: Array<Record<string, unknown>>;
  extraParams?: Record<string, unknown>;
  remark?: string;
}

/** 支付分取消入参 */
export interface WechatPayScoreCancelDTO {
  reason?: string;
  extraParams?: Record<string, unknown>;
  remark?: string;
}

/** 支付分订单分页 */
export async function fetchPayScoreOrderPage(params: PageQuery & {
  merchantId?: number;
  channelId?: number;
  openId?: string;
  state?: string;
}): Promise<PageResult<WechatPayScoreOrderVO>> {
  const res = await http().get("/api/wechat/payscore/order/page").query({ ...params });
  return unwrapPage<WechatPayScoreOrderVO>(res);
}

/** 支付分订单详情 */
export async function fetchPayScoreOrder(outOrderNo: string): Promise<WechatPayScoreOrderVO> {
  const res = await http().get(`/api/wechat/payscore/order/${outOrderNo}`);
  return unwrapResult<WechatPayScoreOrderVO>(res);
}

/** 创建支付分订单 */
export async function createPayScoreOrder(body: WechatPayScoreCreateDTO): Promise<WechatPayScoreOrderVO> {
  const res = await http()
    .post("/api/wechat/payscore/order")
    .data(body as unknown as Record<string, unknown>);
  return unwrapResult<WechatPayScoreOrderVO>(res);
}

/** 同步支付分订单 */
export async function syncPayScoreOrder(outOrderNo: string): Promise<WechatPayScoreOrderVO> {
  const res = await http().post(`/api/wechat/payscore/order/${outOrderNo}/sync`);
  return unwrapResult<WechatPayScoreOrderVO>(res);
}

/** 完结支付分订单 */
export async function completePayScoreOrder(
  outOrderNo: string,
  body?: WechatPayScoreCompleteDTO,
): Promise<WechatPayScoreOrderVO> {
  const res = await http()
    .post(`/api/wechat/payscore/order/${outOrderNo}/complete`)
    .data({ ...(body ?? {}) } as unknown as Record<string, unknown>);
  return unwrapResult<WechatPayScoreOrderVO>(res);
}

/** 取消支付分订单 */
export async function cancelPayScoreOrder(
  outOrderNo: string,
  body?: WechatPayScoreCancelDTO,
): Promise<WechatPayScoreOrderVO> {
  const res = await http()
    .post(`/api/wechat/payscore/order/${outOrderNo}/cancel`)
    .data({ ...(body ?? {}) } as unknown as Record<string, unknown>);
  return unwrapResult<WechatPayScoreOrderVO>(res);
}

// ==================== 13. 订单分表配置 /order-config/partitions ====================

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
