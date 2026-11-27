/**
 * 支付管理控制台路由树（router 模式，hash 路由由框架默认提供）。
 *
 * <p>管理路由菜单由 createContextApp 的 buildMenuFromRoutes 从本表
 * 自动推导（meta.title/icon/showLink），展示顺序与下方数组顺序一致。兜底路由把未知 hash 重定向回
 * /orders，避免直达陌生地址白屏。</p>
 */
import type { RouteConfigsTable } from "@repo/core";
import PaymentOrdersView from "../views/PaymentOrdersView.vue";
import TransactionsView from "../views/TransactionsView.vue";
import RefundsView from "../views/RefundsView.vue";
import WithdrawalsView from "../views/WithdrawalsView.vue";
import WalletsView from "../views/WalletsView.vue";
import MerchantChannelsView from "../views/MerchantChannelsView.vue";
import GlobalConfigView from "../views/GlobalConfigView.vue";
import ReconciliationView from "../views/ReconciliationView.vue";
import CouponsView from "../views/CouponsView.vue";
import ProfitSharingView from "../views/ProfitSharingView.vue";
import PayScoreOrdersView from "../views/PayScoreOrdersView.vue";
import OrderPartitionConfigView from "../views/OrderPartitionConfigView.vue";
import OpsDashboardView from "../views/OpsDashboardView.vue";

export const paymentRoutes: RouteConfigsTable[] = [
  {
    path: "/orders",
    name: "PaymentOrders",
    component: PaymentOrdersView,
    meta: { title: "支付订单", icon: "Tickets", showLink: true, rank: 1 },
  },
  {
    path: "/refunds",
    name: "PaymentRefunds",
    component: RefundsView,
    meta: { title: "退款管理", icon: "Coin", showLink: true, rank: 2 },
  },
  {
    path: "/transactions",
    name: "PaymentTransactions",
    component: TransactionsView,
    meta: { title: "交易流水", icon: "List", showLink: true, rank: 3 },
  },
  {
    path: "/withdrawals",
    name: "PaymentWithdrawals",
    component: WithdrawalsView,
    meta: { title: "提现审核", icon: "Money", showLink: true, rank: 4 },
  },
  {
    path: "/wallets",
    name: "PaymentWallets",
    component: WalletsView,
    meta: { title: "钱包管理", icon: "Wallet", showLink: true, rank: 5 },
  },
  {
    path: "/merchant-channels",
    name: "PaymentMerchantChannels",
    component: MerchantChannelsView,
    meta: { title: "商户渠道配置", icon: "Shop", showLink: true, rank: 6 },
  },
  {
    path: "/reconciliation",
    name: "PaymentReconciliation",
    component: ReconciliationView,
    meta: { title: "渠道对账", icon: "DocumentChecked", showLink: true, rank: 7 },
  },
  {
    path: "/coupons",
    name: "PaymentCoupons",
    component: CouponsView,
    meta: { title: "优惠券", icon: "Discount", showLink: true, rank: 8 },
  },
  {
    path: "/payscore-orders",
    name: "PaymentPayScoreOrders",
    component: PayScoreOrdersView,
    meta: { title: "支付分订单", icon: "Stopwatch", showLink: true, rank: 9 },
  },
  {
    path: "/global-config",
    name: "PaymentGlobalConfig",
    component: GlobalConfigView,
    meta: { title: "全局配置", icon: "Setting", showLink: true, rank: 10 },
  },
  {
    path: "/order-partitions",
    name: "PaymentOrderPartitions",
    component: OrderPartitionConfigView,
    meta: { title: "订单分表", icon: "Grid", showLink: true, rank: 11 },
  },
  {
    path: "/ops-dashboard",
    name: "PaymentOpsDashboard",
    component: OpsDashboardView,
    meta: { title: "运维看板", icon: "DataAnalysis", showLink: true, rank: 12 },
  },
  {
    path: "/profit-sharing",
    name: "PaymentProfitSharing",
    component: ProfitSharingView,
    meta: { title: "分账管理", icon: "Share", showLink: false, rank: 13 },
  },
  {
    path: "/:pathMatch(.*)*",
    name: "PaymentFallback",
    redirect: "/orders",
    meta: { showLink: false },
  },
];

export default paymentRoutes;
