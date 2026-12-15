/**
 * @pages/payment —— 支付管理控制台包。
 *
 * <p>13 个管理页面：支付订单 / 交易流水 / 退款管理 / 提现审核 / 钱包管理 /
 * 商户配置 / 全局配置 / 渠道对账 / 优惠券 / 分账管理 /
 * 分表配置 / 运维看板 / 统计配置。数据全部来自真实后端
 * spring-support-payment-starter 管理端点（19127 宿主），无 mock 数据。</p>
 *
 * <p>对外导出：页面组件与 API（API 一并导出，避免调用方再拼一遍路径）。
 * 样式 {@code styles/payment.css} 自带 {@code pay-} 前缀，颜色一律引用 koi
 * 设计令牌，可单独挂到任意宿主。</p>
 */
import "./styles/payment.css";

export { default as PaymentOrdersView } from "./views/PaymentOrdersView.vue";
export { default as TransactionsView } from "./views/TransactionsView.vue";
export { default as RefundsView } from "./views/RefundsView.vue";
export { default as WithdrawalsView } from "./views/WithdrawalsView.vue";
export { default as WalletsView } from "./views/WalletsView.vue";
export { default as MerchantChannelsView } from "./views/MerchantChannelsView.vue";
export { default as GlobalConfigView } from "./views/GlobalConfigView.vue";
export { default as ReconciliationView } from "./views/ReconciliationView.vue";
export { default as CouponsView } from "./views/CouponsView.vue";
export { default as ProfitSharingView } from "./views/ProfitSharingView.vue";
export { default as OrderPartitionConfigView } from "./views/OrderPartitionConfigView.vue";
export { default as OpsDashboardView } from "./views/OpsDashboardView.vue";
export { default as StatConfigView } from "./views/StatConfigView.vue";
export { default as MembersView } from "./views/MembersView.vue";
export { default as PrepayView } from "./views/PrepayView.vue";
export { default as PayScoreView } from "./views/PayScoreView.vue";

export * from "./api/paymentApi";
