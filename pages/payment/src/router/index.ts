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
import CouponTemplatesView from "../views/CouponTemplatesView.vue";
import ProfitSharingView from "../views/ProfitSharingView.vue";
import OrderPartitionConfigView from "../views/OrderPartitionConfigView.vue";
import OpsDashboardView from "../views/OpsDashboardView.vue";
import StatConfigView from "../views/StatConfigView.vue";
import ProductsView from "../views/ProductsView.vue";
import StockView from "../views/StockView.vue";
import StatsView from "../views/StatsView.vue";
import SellersView from "../views/SellersView.vue";
import MyWalletView from "../views/MyWalletView.vue";
import MembersView from "../views/MembersView.vue";

export const paymentRoutes: RouteConfigsTable[] = [
  group("/grp-payment-mine", "GroupPaymentMine", "我的资金", "Wallet", [
    {
      path: "/my-wallet",
      name: "PaymentMyWallet",
      component: MyWalletView,
      meta: { title: "我的钱包", icon: "Wallet", showLink: true, rank: 0 },
    },
  ]),
  group("/grp-payment-trade", "GroupPaymentTrade", "交易管理", "Tickets", [
    {
      path: "/orders",
      name: "PaymentOrders",
      component: PaymentOrdersView,
      meta: { title: "支付订单", icon: "Tickets", showLink: true, rank: 1 },
    },
    {
      path: "/transactions",
      name: "PaymentTransactions",
      component: TransactionsView,
      meta: { title: "交易流水", icon: "List", showLink: true, rank: 2 },
    },
    {
      path: "/refunds",
      name: "PaymentRefunds",
      component: RefundsView,
      meta: { title: "退款管理", icon: "Coin", showLink: true, rank: 3 },
    },
  ]),
  group("/grp-payment-funds", "GroupPaymentFunds", "资金管理", "Wallet", [
    {
      path: "/wallets",
      name: "PaymentWallets",
      component: WalletsView,
      meta: { title: "钱包管理", icon: "Wallet", showLink: true, rank: 5 },
    },
    {
      path: "/withdrawals",
      name: "PaymentWithdrawals",
      component: WithdrawalsView,
      meta: { title: "提现审核", icon: "Money", showLink: true, rank: 6 },
    },
  ]),
  group("/grp-payment-channels", "GroupPaymentChannels", "商户与渠道", "Shop", [
    {
      path: "/merchant-channels",
      name: "PaymentMerchantChannels",
      component: MerchantChannelsView,
      meta: { title: "商户配置", icon: "Shop", showLink: true, rank: 7 },
    },
    {
      path: "/reconciliation",
      name: "PaymentReconciliation",
      component: ReconciliationView,
      meta: { title: "渠道对账", icon: "DocumentChecked", showLink: true, rank: 8 },
    },
  ]),
  group("/grp-payment-marketing", "GroupPaymentMarketing", "营销管理", "Discount", [
    {
      path: "/members",
      name: "PaymentMembers",
      component: MembersView,
      meta: { title: "会员管理", icon: "Medal", showLink: true, rank: 9 },
    },
    {
      path: "/coupons",
      name: "PaymentCoupons",
      component: CouponsView,
      meta: { title: "用户优惠券", icon: "Discount", showLink: true, rank: 9 },
    },
    {
      path: "/coupon-templates",
      name: "PaymentCouponTemplates",
      component: CouponTemplatesView,
      meta: { title: "优惠券模板", icon: "Ticket", showLink: true, rank: 10 },
    },
  ]),
  group("/grp-payment-goods", "GroupPaymentGoods", "商品与库存", "Goods", [
    {
      path: "/products",
      name: "PaymentProducts",
      component: ProductsView,
      meta: { title: "商品管理", icon: "Goods", showLink: true, rank: 15 },
    },
    {
      path: "/sellers",
      name: "PaymentSellers",
      component: SellersView,
      meta: { title: "销售商管理", icon: "Shop", showLink: true, rank: 16 },
    },
    {
      path: "/stock",
      name: "PaymentStock",
      component: StockView,
      meta: { title: "库存管理", icon: "Box", showLink: true, rank: 17 },
    },
  ]),
  group("/grp-payment-stats", "GroupPaymentStats", "统计管理", "DataAnalysis", [
    {
      path: "/stats",
      name: "PaymentStats",
      component: StatsView,
      meta: { title: "统计中心", icon: "DataAnalysis", showLink: true, rank: 18 },
    },
    {
      path: "/stat-config",
      name: "PaymentStatConfig",
      component: StatConfigView,
      meta: { title: "统计配置", icon: "Setting", showLink: true, rank: 19 },
    },
  ]),
  group("/grp-payment-settings", "GroupPaymentSettings", "配置与运维", "Setting", [
    {
      path: "/global-config",
      name: "PaymentGlobalConfig",
      component: GlobalConfigView,
      meta: { title: "支付配置", icon: "Setting", showLink: true, rank: 11 },
    },
    {
      path: "/order-partitions",
      name: "PaymentOrderPartitions",
      component: OrderPartitionConfigView,
      meta: { title: "订单分表配置", icon: "Grid", showLink: true, rank: 12 },
    },
    {
      path: "/ops-dashboard",
      name: "PaymentOpsDashboard",
      component: OpsDashboardView,
      meta: { title: "运维看板", icon: "DataAnalysis", showLink: true, rank: 13 },
    },
  ]),
  {
    path: "/profit-sharing",
    name: "PaymentProfitSharing",
    component: ProfitSharingView,
    meta: { title: "分账管理", icon: "Share", showLink: false, rank: 14 },
  },
  {
    path: "/:pathMatch(.*)*",
    name: "PaymentFallback",
    redirect: "/orders",
    meta: { showLink: false },
  },
];

/** 分组父节点仅参与菜单构建；无 component 时不会额外注册为业务页面。 */
function group(
  path: string,
  name: string,
  title: string,
  icon: string,
  children: NonNullable<RouteConfigsTable["children"]>
): RouteConfigsTable {
  return {
    path,
    name,
    meta: { title, icon, isGroup: true, showLink: true },
    children,
  };
}

export default paymentRoutes;
