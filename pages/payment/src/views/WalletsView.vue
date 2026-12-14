<!--
  钱包管理页（账户为主面，无页签）。

  <p>真实对接 /api/wallet/*：账户分页（GET /wallet/account/page）、账户充值、钱包流水分页、
  钱包订单分页/详情/新建（充值/转账/提现）。端点缺失（404/405）时显示「后端未支持全部账户列表」
  空态，其余失败走错误态与重试，不做前端聚合伪造。</p>

  <p>「钱包流水」「钱包订单」不再作为独立页签：钱包订单已并入订单管理页，流水与
  消费订单收敛进账户详情抽屉。UI 只显示名称（商户/用户），缺失显示占位，不回退裸 ID。</p>
-->
<script setup lang="ts">
import { ElMessage } from "element-plus";
import {
  CreditCard,
  EditPen,
  Money,
  OfficeBuilding,
  User,
} from "@element-plus/icons-vue";
import { computed, nextTick, onMounted, reactive, ref } from "vue";
import ReButton from "@repo/ui/re-button";
import { useRouter } from "vue-router";
import ReDialog from "@repo/ui/re-dialog";
import ReDrawer from "@repo/ui/re-drawer";
import ReInput from "@repo/ui/re-input";
import ReSegmented from "@repo/ui/re-segmented";
import ReTable, {
  type RePageResult,
  type ReTableLoadParams,
  type ReTableSearchConfig,
} from "@repo/ui/re-table";
import { message as appMessage, confirmThen } from "@repo/core/msg";
import PayMerchantSelect from "../components/PayMerchantSelect.vue";
import PayUserSelect from "../components/PayUserSelect.vue";
import PaymentStatSummary from "../components/PaymentStatSummary.vue";
import PayTableState from "../components/PayTableState.vue";
import { usePaymentRealtimeRefresh } from "../composables/usePaymentRealtime";
import {
  ReAlert,
  ReDescriptions,
  ReDescriptionsItem,
  ReFormItem,
} from "@repo/ui/re-kit";
import ReTag from "@repo/ui/re-tag";
import {
  WALLET_ORDER_TYPES,
  type WalletAccountLog,
  type WalletAccountVO,
  type WalletOrderVO,
  type WalletRechargeDTO,
  type WalletTransferDTO,
  type WalletWithdrawDTO,
  createWalletOrder,
  fetchGlobalConfig,
  fetchWalletAccountPage,
  fetchWalletLogPage,
  fetchWalletOrder,
  fetchWalletOrderPage,
  rechargeWalletAccount,
} from "../api/paymentApi";
import { loadMerchantSelectOptions } from "../components/payOptions";
import {
  WALLET_ACCOUNT_STATUSES,
  WALLET_ACCOUNT_STATUS_TAG,
  WALLET_BIZ_TYPES,
  WALLET_ORDER_STATUSES,
  WALLET_ORDER_STATUS_TAG,
  NAME_PLACEHOLDERS,
  type TagType,
  displayName,
  enumLabel,
  fmtAmount,
  fmtTime,
  sumDecimalStrings,
} from "./payCommon";
import { useColumnPreset } from "./useColumnPreset";
import { collectAll, downloadCsv, stampSuffix } from "./payExport";

const ACCOUNT_COLUMN_PRESETS = [
  { label: "完整", value: "all", columns: ["merchant", "user", "available", "frozen", "withdrawable", "coupon", "status", "lastTrade", "actions"] },
  { label: "余额核对", value: "balance", columns: ["merchant", "user", "available", "frozen", "withdrawable", "status", "actions"] },
  { label: "风控审查", value: "risk", columns: ["merchant", "user", "available", "frozen", "coupon", "status", "lastTrade", "actions"] },
] as const;
const { preset: accountPreset, options: accountPresetOptions, visible: accountColumnVisible } = useColumnPreset("payment:wallets:column-preset", ACCOUNT_COLUMN_PRESETS);

const CHANGE_TYPE_LABELS: Record<string, string> = {
  IN: "收入",
  OUT: "支出",
  FREEZE: "券冻结",
  UNFREEZE: "券解冻",
};

// ---------- 账户分页主表（默认全部已开通账户） ----------
const router = useRouter();
const searchModel = ref<Record<string, unknown>>({ merchantId: "" });
const SEARCH_ACCOUNT: ReTableSearchConfig = {
  title: "筛选",
  filters: [
    {
      key: "merchantId",
      label: "商户",
      type: "select",
      loader: loadMerchantSelectOptions,
      placeholder: "搜索商户名称或编号",
    },
  ],
};
const accounts = ref<WalletAccountVO[]>([]);
const total = ref(0);
const pageNo = ref(1);
const pageSize = ref(10);
const loading = ref(false);
const accountTable = ref<{
  goto: (page?: number, size?: number) => Promise<void>;
} | null>(null);
/** 余额展示：仅由全局配置 paymentAmountAlwaysVisible 控制，不提供本地显隐开关 */
const visibleAmount = computed(() => amountAlwaysVisible.value);
/** 全局配置：金额是否展示明文；关闭时所有余额列统一脱敏，不提供本地开关 */
const amountAlwaysVisible = ref(false);
/** 分页端点未部署（404）时置位，空态文案与普通「暂无账户」区分 */
const accountsUnsupported = ref(false);
const loadError = ref("");
/** 首载完成标志：骨架屏只在首次取数完成前显示 */
const accountsReady = ref(false);

function isUnsupportedEndpoint(error: unknown): boolean {
  const err = error as {
    status?: number;
    statusCode?: number;
    code?: string | number;
    response?: { status?: number };
    message?: string;
  };
  const status = err?.status ?? err?.statusCode ?? err?.response?.status;
  // 只有端点缺失（404）或方法不匹配（405）才算「后端未支持」；
  // 其余错误（含 5xx）是真实失败，走 loadError 与重试，不冒充未部署。
  if (status === 404 || status === 405) return true;
  if (typeof status === "number") return false;
  return /未部署|not implemented|no mapping|resource not found/i.test(String(err?.message ?? ""));
}

async function loadPage({
  page,
  pageSize: size,
}: ReTableLoadParams): Promise<RePageResult<WalletAccountVO>> {
  loading.value = true;
  loadError.value = "";
  try {
    const merchantId = searchModel.value.merchantId
      ? Number(searchModel.value.merchantId)
      : undefined;
    const result = await fetchWalletAccountPage({
      pageNum: page,
      pageSize: size,
      merchantId,
    });
    accountsUnsupported.value = false;
    return { data: result.data ?? [], total: result.total ?? 0 };
  } catch (error) {
    accountsUnsupported.value = isUnsupportedEndpoint(error);
    loadError.value = accountsUnsupported.value
      ? "后端未支持全部账户列表（GET /wallet/account/page 未部署），当前不展示伪造数据。"
      : error instanceof Error
        ? error.message
        : "加载钱包账户失败";
    return { data: [], total: 0 };
  } finally {
    loading.value = false;
    accountsReady.value = true;
  }
}

function onRowsLoaded(result: RePageResult<WalletAccountVO>): void {
  accounts.value = result.data ?? result.records ?? [];
  total.value = result.total ?? 0;
}

async function loadAccounts(page = pageNo.value): Promise<void> {
  await accountTable.value?.goto(page, pageSize.value);
}

// 实时：钱包账户余额或钱包订单变化时静默刷新当前页
usePaymentRealtimeRefresh(["walletAccounts", "walletOrders"], () => {
  void loadAccounts();
});

/** 导出当前筛选下的全部钱包账户（分页拉全量，不是当前页） */
const exporting = ref(false);
async function exportAccounts(): Promise<void> {
  exporting.value = true;
  try {
    const merchantId = searchModel.value.merchantId ? Number(searchModel.value.merchantId) : undefined;
    const { rows: all, total: allTotal, truncated } = await collectAll<WalletAccountVO>((page, size) =>
      fetchWalletAccountPage({ pageNum: page, pageSize: size, merchantId }),
    );
    if (!all.length) {
      ElMessage.warning("当前筛选没有可导出的钱包账户");
      return;
    }
    downloadCsv(`钱包账户-${stampSuffix()}`, [
      { title: "商户", value: (r) => displayName(r.merchantName, NAME_PLACEHOLDERS.merchant) },
      { title: "用户", value: (r) => displayName(r.userName, NAME_PLACEHOLDERS.user) },
      { title: "可用余额", value: (r) => fmtAmount(r.availableBalance) },
      { title: "提现冻结", value: (r) => fmtAmount(r.frozenBalance) },
      { title: "可提现", value: (r) => fmtAmount(r.withdrawableBalance) },
      { title: "券冻结", value: (r) => fmtAmount(r.couponFrozenAmount) },
      { title: "状态", value: (r) => accountStatusLabel(r.status) },
      { title: "最近消费时间", value: (r) => fmtTime(r.updatedAt) },
    ], all);
    ElMessage.success(truncated ? `已导出前 ${all.length} 户（共 ${allTotal} 户）` : `已导出 ${all.length} 户钱包账户`);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "导出失败");
  } finally {
    exporting.value = false;
  }
}

onMounted(async () => {
  try {
    const cfg = await fetchGlobalConfig();
    amountAlwaysVisible.value = cfg.paymentAmountAlwaysVisible === true;
    withdrawMode.value = cfg.withdrawMode ?? "BOTH";
  } catch {
    amountAlwaysVisible.value = false;
    withdrawMode.value = "BOTH";
  }
});

/** 全局提现模式：CUSTOM 仅自定义额度 / FULL 仅全额 / BOTH 两者都可 */
const withdrawMode = ref("BOTH");

/** 当前账户可提现余额（已扣券冻结），全部提现按此取值 */
const withdrawableOfDetail = computed(() =>
  Number(detailAccount.value?.withdrawableBalance ?? 0),
);

/** 「全部提现」快捷：把金额填成当前可提现余额 */
function fillFullWithdraw(): void {
  createForm.amount = withdrawableOfDetail.value.toFixed(2);
}

/** 余额脱敏展示：隐藏时用圆点占位，不显示 0 或空态混淆真实数据 */
function maskMoney(value: string | number | null | undefined): string {
  return visibleAmount.value ? fmtAmount(value) : "•••";
}

function accountStatusLabel(status: number | null | undefined): string {
  return enumLabel(WALLET_ACCOUNT_STATUSES, status);
}

function accountStatusTag(status: number | null | undefined): TagType {
  return WALLET_ACCOUNT_STATUS_TAG[Number(status ?? 0)] ?? "info";
}

function lastTradeLabel(row: WalletAccountVO): string {
  return fmtTime(row.lastTradeTime ?? row.updatedAt);
}

/** 钱包账户「最近消费」悬停浮层：按账户取最近 5 笔钱包订单，离开即清空避免残留 */
const recentOrders = ref<WalletOrderVO[]>([]);
const recentLoading = ref(false);
async function loadRecentOrders(row: WalletAccountVO): Promise<void> {
  recentLoading.value = true;
  recentOrders.value = [];
  try {
    const res = await fetchWalletOrderPage({
      pageNum: 1,
      pageSize: 5,
      merchantId: row.merchantId,
      userId: row.userId ?? undefined,
    });
    recentOrders.value = res.data ?? [];
  } catch {
    recentOrders.value = [];
  } finally {
    recentLoading.value = false;
  }
}
function clearRecentOrders(): void { recentOrders.value = []; }
function walletOrderTypeLabel(t: string | null): string {
  return enumLabel(WALLET_ORDER_TYPES, t);
}

// ---------- 账户详情（消费订单 + 钱包流水 + 充值/转账/提现） ----------
type DetailSection = "orders" | "logs";
const detailVisible = ref(false);
const detailAccount = ref<WalletAccountVO | null>(null);
const detailSection = ref<DetailSection>("orders");
const detailOrders = ref<WalletOrderVO[]>([]);
const detailOrdersTotal = ref(0);
const detailOrdersLoading = ref(false);
const detailOrdersPage = ref(1);
const detailOrdersSize = ref(10);
const detailOrdersTable = ref<{
  goto: (page?: number, size?: number) => Promise<void>;
} | null>(null);

const detailLogs = ref<WalletAccountLog[]>([]);
const detailLogsTotal = ref(0);
const detailLogsLoading = ref(false);
const detailLogsPage = ref(1);
const detailLogsSize = ref(10);
const detailLogsTable = ref<{
  goto: (page?: number, size?: number) => Promise<void>;
} | null>(null);

const SECTION_OPTIONS = [
  { label: "消费订单", value: "orders" },
  { label: "钱包流水", value: "logs" },
];

function openAccountDetail(row: WalletAccountVO): void {
  detailAccount.value = row;
  detailSection.value = "orders";
  detailOrdersPage.value = 1;
  detailLogsPage.value = 1;
  detailVisible.value = true;
}

async function loadDetailOrders({
  page,
  pageSize: size,
}: ReTableLoadParams): Promise<RePageResult<WalletOrderVO>> {
  const account = detailAccount.value;
  if (!account) return { data: [], total: 0 };
  detailOrdersLoading.value = true;
  try {
    const result = await fetchWalletOrderPage({
      pageNum: page,
      pageSize: size,
      merchantId: account.merchantId,
      userId: account.userId,
    });
    return { data: result.data ?? [], total: result.total ?? 0 };
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : "加载消费订单失败",
    );
    return { data: [], total: 0 };
  } finally {
    detailOrdersLoading.value = false;
  }
}

function onDetailOrdersLoaded(result: RePageResult<WalletOrderVO>): void {
  detailOrders.value = result.data ?? result.records ?? [];
  detailOrdersTotal.value = result.total ?? 0;
}

async function loadDetailLogs({
  page,
  pageSize: size,
}: ReTableLoadParams): Promise<RePageResult<WalletAccountLog>> {
  const account = detailAccount.value;
  if (!account) return { data: [], total: 0 };
  detailLogsLoading.value = true;
  try {
    const result = await fetchWalletLogPage({
      pageNum: page,
      pageSize: size,
      merchantId: account.merchantId,
      userId: account.userId,
    });
    return { data: result.data ?? [], total: result.total ?? 0 };
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : "加载钱包流水失败",
    );
    return { data: [], total: 0 };
  } finally {
    detailLogsLoading.value = false;
  }
}

function onDetailLogsLoaded(result: RePageResult<WalletAccountLog>): void {
  detailLogs.value = result.data ?? result.records ?? [];
  detailLogsTotal.value = result.total ?? 0;
}

function orderStatusLabel(status: string | null): string {
  return enumLabel(WALLET_ORDER_STATUSES, status);
}

function orderStatusTag(status: string | null): TagType {
  return WALLET_ORDER_STATUS_TAG[status ?? ""] ?? "info";
}

/** 详情内切换分区后，新挂载的 ReTable 自行首查 */
async function refreshDetailSection(): Promise<void> {
  await nextTick();
  if (detailSection.value === "orders") await detailOrdersTable.value?.goto(1);
  else await detailLogsTable.value?.goto(1);
}

// ---------- 账户充值（二次确认 + 真实入账） ----------
const rechargeVisible = ref(false);
const rechargeSubmitting = ref(false);
const rechargeTarget = ref<WalletAccountVO | null>(null);
const rechargeForm = reactive({ amount: "", operator: "admin", remark: "" });

function openRecharge(row: WalletAccountVO | null): void {
  if (!row) return;
  rechargeTarget.value = row;
  rechargeForm.amount = "";
  rechargeForm.operator = "admin";
  rechargeForm.remark = "";
  rechargeVisible.value = true;
}

async function submitRecharge(): Promise<void> {
  if (rechargeSubmitting.value) return;
  const target = rechargeTarget.value;
  if (!target) return;
  if (!rechargeForm.amount) {
    ElMessage.warning("请填写充值金额");
    return;
  }
  const accountName = `${displayName(target.merchantName, NAME_PLACEHOLDERS.merchant)} / ${displayName(target.userName, NAME_PLACEHOLDERS.user)}`;
  const confirmed = await confirmThen(
    appMessage.confirm,
    `确认向「${accountName}」账户充值 ${rechargeForm.amount} 元？充值将直接入账且不可撤销。`,
    "钱包账户充值",
    "确认充值",
    "返回",
    "warning",
  );
  if (!confirmed) return;
  rechargeSubmitting.value = true;
  try {
    const body: WalletRechargeDTO = {
      merchantId: target.merchantId,
      userId: target.userId,
      amount: rechargeForm.amount,
      operator: rechargeForm.operator || undefined,
      remark: rechargeForm.remark || undefined,
    };
    const updated = await rechargeWalletAccount(body);
    rechargeVisible.value = false;
    if (detailAccount.value && detailAccount.value.id === updated.id) {
      detailAccount.value = updated;
    }
    await loadAccounts(pageNo.value);
    await refreshDetailSection();
    ElMessage.success("充值成功");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "充值失败");
  } finally {
    rechargeSubmitting.value = false;
  }
}

// ---------- 钱包订单详情（从消费订单行进入） ----------
const orderDetailVisible = ref(false);
const orderDetail = ref<WalletOrderVO | null>(null);
const orderDetailLoading = ref(false);
const orderDetailError = ref("");

async function openWalletOrderDetail(row: WalletOrderVO): Promise<void> {
  orderDetail.value = null;
  orderDetailError.value = "";
  orderDetailLoading.value = true;
  orderDetailVisible.value = true;
  try {
    orderDetail.value = await fetchWalletOrder(row.orderNo);
  } catch (error) {
    orderDetailError.value =
      error instanceof Error ? error.message : "加载钱包订单详情失败";
  } finally {
    orderDetailLoading.value = false;
  }
}

// ---------- 新建钱包订单（充值/转账/提现，入口保留在账户详情内） ----------
const createVisible = ref(false);
const createKind = ref<"recharge" | "transfer" | "withdraw">("recharge");
const createSubmitting = ref(false);
const createForm = reactive({
  merchantId: "" as string,
  userId: "" as string | number,
  toUserId: "" as string | number,
  amount: "",
  bankAccount: "",
  bankName: "",
  accountName: "",
  operator: "admin",
  remark: "",
});

const CREATE_TITLES: Record<typeof createKind.value, string> = {
  recharge: "钱包充值订单（待确认）",
  transfer: "钱包转账订单（待确认）",
  withdraw: "钱包提现订单（待确认）",
};

function openCreate(kind: "recharge" | "transfer" | "withdraw"): void {
  createKind.value = kind;
  const account = detailAccount.value;
  createForm.merchantId = account ? String(account.merchantId) : "";
  createForm.userId = account ? account.userId : "";
  createForm.toUserId = "";
  createForm.amount = "";
  createForm.bankAccount = "";
  createForm.bankName = "";
  createForm.accountName = "";
  createForm.operator = "admin";
  createForm.remark = "";
  if (kind === "withdraw" && withdrawMode.value === "FULL" && account) {
    // 全局配置为仅全额提现：金额固定为可提现余额
    createForm.amount = Number(account.withdrawableBalance ?? 0).toFixed(2);
  }
  createVisible.value = true;
}

async function submitCreate(): Promise<void> {
  if (createSubmitting.value) return;
  const merchantId = Number(createForm.merchantId);
  const userId = Number(createForm.userId);
  if (!merchantId || !userId || !createForm.amount) {
    ElMessage.warning("请选择商户与用户并填写金额");
    return;
  }
  if (createKind.value === "transfer" && !Number(createForm.toUserId)) {
    ElMessage.warning("转账需选择收款用户");
    return;
  }
  if (
    createKind.value === "withdraw" &&
    withdrawMode.value === "FULL" &&
    Math.abs(Number(createForm.amount) - withdrawableOfDetail.value) > 0.0001
  ) {
    ElMessage.warning(
      `全局配置为仅全额提现，请提取全部可提现余额 ${withdrawableOfDetail.value.toFixed(2)} 元`,
    );
    return;
  }
  const confirmed = await confirmThen(
    appMessage.confirm,
    `确认创建「${CREATE_TITLES[createKind.value]}」订单：金额 ${createForm.amount} 元？`,
    CREATE_TITLES[createKind.value],
    "确认创建",
    "返回",
    "warning",
  );
  if (!confirmed) return;
  createSubmitting.value = true;
  try {
    let created: WalletOrderVO;
    if (createKind.value === "recharge") {
      const body: WalletRechargeDTO = {
        merchantId,
        userId,
        amount: createForm.amount,
        operator: createForm.operator || undefined,
        remark: createForm.remark || undefined,
      };
      created = await createWalletOrder("recharge", body);
    } else if (createKind.value === "transfer") {
      const body: WalletTransferDTO = {
        merchantId,
        fromUserId: userId,
        toUserId: Number(createForm.toUserId),
        amount: createForm.amount,
        operator: createForm.operator || undefined,
        remark: createForm.remark || undefined,
      };
      created = await createWalletOrder("transfer", body);
    } else {
      const body: WalletWithdrawDTO = {
        merchantId,
        userId,
        amount: createForm.amount,
        bankAccount: createForm.bankAccount || undefined,
        bankName: createForm.bankName || undefined,
        accountName: createForm.accountName || undefined,
        operator: createForm.operator || undefined,
        remark: createForm.remark || undefined,
      };
      created = await createWalletOrder("withdraw", body);
    }
    ElMessage.success(`${CREATE_TITLES[createKind.value]}成功：${created.orderNo}`);
    createVisible.value = false;
    await loadAccounts(pageNo.value);
    await refreshDetailSection();
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : "创建钱包订单失败",
    );
  } finally {
    createSubmitting.value = false;
  }
}

/** 详情内已展示的账户名称，避免向用户展示裸 ID */
const detailAccountName = computed(() => {
  const account = detailAccount.value;
  if (!account) return "-";
  return `${displayName(account.merchantName, NAME_PLACEHOLDERS.merchant)} / ${displayName(account.userName, NAME_PLACEHOLDERS.user)}`;
});
</script>

<template>
  <div class="pay-page pay-page--wallet">
    <PaymentStatSummary
      menu="wallet-accounts"
      scope="匹配账户为分页总数 · 余额合计仅统计本页"
      :loading="loading"
      :fallback-items="[
        { label: '匹配账户', value: total, unit: '户' },
        {
          label: '本页可用余额',
          value: sumDecimalStrings(accounts.map((row) => row.availableBalance)),
          unit: '元',
          tone: 'brand',
        },
        {
          label: '本页可提现',
          value: sumDecimalStrings(
            accounts.map((row) => row.withdrawableBalance),
          ),
          unit: '元',
          tone: 'success',
        },
        {
          label: '本页提现冻结',
          value: sumDecimalStrings(accounts.map((row) => row.frozenBalance)),
          unit: '元',
        },
      ]"
    />
    <div class="pay-card pay-card--wallet">
      <div class="pay-toolbar">
        <span class="pay-toolbar-title">钱包账户</span>
        <div class="pay-toolbar-actions">
          <ReSegmented v-model="accountPreset" :options="accountPresetOptions" size="small" aria-label="钱包账户列集" />
          <el-tooltip placement="top" content="默认展示全部已开通账户，按最近消费时间倒序；导出为当前筛选全量">
            <ReButton size="small" :loading="exporting" icon="Download" tip="导出钱包账户 CSV（默认展示全部已开通账户）" aria-label="导出钱包账户 CSV" @click="exportAccounts">导出 CSV</ReButton>
          </el-tooltip>
        </div>
      </div>

      <ReAlert
        v-if="loadError"
        :title="loadError"
        :type="accountsUnsupported ? 'info' : 'warning'"
        show-icon
        :closable="false"
        class="pay-wallet-alert"
      >
        <ReButton size="small" @click="loadAccounts(1)">重试</ReButton>
      </ReAlert>

      <PayTableState :bootstrapped="accountsReady" @retry="loadAccounts(1)">
      <ReTable
        ref="accountTable"
        table-id="payment-wallet-accounts"
        :loader="loadPage"
        :loading="loading"
        v-model:page="pageNo"
        v-model:page-size="pageSize"
        :page-sizes="[10, 20, 50]"
        engine="element"
        class="pay-table"
        :toolbar="true"
        :search-default-collapsed="false"
        v-model:search-model="searchModel"
        :search="SEARCH_ACCOUNT"
        :layout-table="{ fill: true }"
        :config="{ selection: { enable: false } }"
        @search="loadAccounts(1)"
        @search-reset="loadAccounts(1)"
        @load="onRowsLoaded"
      >
        <template #toolbar>
          <div class="pay-toolbar-actions">
            <ReButton layout="square" icon="DataAnalysis" tip="查看钱包/用户趋势图" aria-label="查看钱包/用户趋势图" @click="router.push({ path: '/stats', query: { tab: 'users' } })" />
          </div>
        </template>
        <el-table-column v-if="accountColumnVisible('merchant')" label="商户" min-width="160" show-overflow-tooltip>
          <template #default="{ row }">{{
            displayName(row.merchantName, NAME_PLACEHOLDERS.merchant)
          }}</template>
        </el-table-column>
        <el-table-column v-if="accountColumnVisible('user')" label="用户" min-width="150" show-overflow-tooltip>
          <template #default="{ row }">
            <el-popover
              placement="right-start"
              :width="380"
              trigger="hover"
              :show-after="120"
              :hide-after="200"
              popper-class="pay-wallet-recent-popover"
              :popper-options="{ modifiers: [{ name: 'flip', options: { fallbackPlacements: ['left-start', 'top'] } }] }"
              @show="loadRecentOrders(row)"
              @hide="clearRecentOrders"
            >
              <template #reference>
                <span class="pay-link-text">{{ displayName(row.userName, NAME_PLACEHOLDERS.user) }}</span>
              </template>
              <div class="pay-wallet-recent" v-loading="recentLoading">
                <div class="pay-toolbar">
                  <span class="pay-toolbar-title">最近消费 · {{ displayName(row.userName, NAME_PLACEHOLDERS.user) }}</span>
                </div>
                <div v-if="recentOrders.length" class="pay-wallet-recent__list">
                  <div v-for="o in recentOrders" :key="o.id" class="pay-wallet-recent__row">
                    <span class="pay-wallet-recent__type">{{ walletOrderTypeLabel(o.orderType) }}</span>
                    <span class="pay-wallet-recent__amount">{{ fmtAmount(o.amount) }}</span>
                    <ReTag :type="WALLET_ORDER_STATUS_TAG[o.status ?? ''] ?? 'info'" size="small">{{ enumLabel(WALLET_ORDER_STATUSES, o.status) }}</ReTag>
                    <span class="pay-wallet-recent__time">{{ fmtTime(o.createTime) }}</span>
                  </div>
                </div>
                <div v-else-if="!recentLoading" class="pay-empty">该账户暂无消费订单</div>
              </div>
            </el-popover>
          </template>
        </el-table-column>
        <el-table-column v-if="accountColumnVisible('available')" label="可用余额" width="130" align="right">
          <template #default="{ row }">
            <span class="pay-amount pay-amount--in">{{
              maskMoney(row.availableBalance)
            }}</span>
          </template>
        </el-table-column>
        <el-table-column v-if="accountColumnVisible('frozen')" label="提现冻结" width="120" align="right">
          <template #default="{ row }">
            <span class="pay-amount">{{ maskMoney(row.frozenBalance) }}</span>
          </template>
        </el-table-column>
        <el-table-column v-if="accountColumnVisible('withdrawable')" label="可提现" width="120" align="right">
          <template #default="{ row }">
            <span class="pay-amount">{{ maskMoney(row.withdrawableBalance) }}</span>
          </template>
        </el-table-column>
        <el-table-column v-if="accountColumnVisible('coupon')" label="券冻结" width="120" align="right">
          <template #default="{ row }">
            <span class="pay-amount">{{
              maskMoney(row.couponFrozenAmount)
            }}</span>
          </template>
        </el-table-column>
        <el-table-column v-if="accountColumnVisible('status')" label="状态" width="100">
          <template #default="{ row }">
            <ReTag :type="accountStatusTag(row.status)" size="small">
              {{ accountStatusLabel(row.status) }}
            </ReTag>
          </template>
        </el-table-column>
        <el-table-column v-if="accountColumnVisible('lastTrade')" label="最近消费时间" width="180">
          <template #default="{ row }">{{ lastTradeLabel(row) }}</template>
        </el-table-column>
        <el-table-column v-if="accountColumnVisible('actions')" label="操作" width="120" fixed="right">
          <template #default="{ row }">
            <ReButton
              layout="square"
              icon="View"
              tip="详情"
              @click="openAccountDetail(row)"
            />
            <ReButton
              layout="square"
              icon="Money"
              tip="账户充值"
              @click="openRecharge(row)"
            />
          </template>
        </el-table-column>
        <template #empty>
          <div class="pay-empty">
            {{
              accountsUnsupported
                ? "后端未支持全部账户列表"
                : "暂无钱包账户"
            }}
          </div>
        </template>
      </ReTable>
      </PayTableState>
    </div>

    <!-- 账户详情：余额概览 + 消费订单/钱包流水 + 资金操作 -->
    <ReDrawer
      v-model="detailVisible"
      title="钱包账户详情"
      size="900px"
      class="pay-drawer"
      destroy-on-close
      close-only
    >
      <div v-if="detailAccount" class="pay-detail pay-wallet-detail">
        <div class="pay-toolbar">
          <span class="pay-toolbar-title">{{ detailAccountName }}</span>
          <div class="pay-toolbar-actions">
            <ReButton size="small" @click="openCreate('recharge')"
              >充值</ReButton
            >
            <ReButton size="small" @click="openCreate('transfer')"
              >转账</ReButton
            >
            <ReButton size="small" @click="openCreate('withdraw')"
              >提现</ReButton
            >
            <ReButton
              type="primary"
              size="small"
              @click="openRecharge(detailAccount)"
              >直接入账</ReButton
            >
          </div>
        </div>
        <ReDescriptions :column="2" border size="small" class="pay-desc">
          <ReDescriptionsItem label="商户">{{
            displayName(detailAccount.merchantName, NAME_PLACEHOLDERS.merchant)
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="用户">{{
            displayName(detailAccount.userName, NAME_PLACEHOLDERS.user)
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="可用余额">
            <span class="pay-amount pay-amount--in">{{
              maskMoney(detailAccount.availableBalance)
            }}</span>
          </ReDescriptionsItem>
          <ReDescriptionsItem label="可提现余额">
            <span class="pay-amount">{{
              maskMoney(detailAccount.withdrawableBalance)
            }}</span>
          </ReDescriptionsItem>
          <ReDescriptionsItem label="提现冻结">
            <span class="pay-amount">{{
              maskMoney(detailAccount.frozenBalance)
            }}</span>
          </ReDescriptionsItem>
          <ReDescriptionsItem label="优惠券冻结（不可提现）">
            <span class="pay-amount">{{
              maskMoney(detailAccount.couponFrozenAmount)
            }}</span>
          </ReDescriptionsItem>
          <ReDescriptionsItem label="状态">
            <ReTag :type="accountStatusTag(detailAccount.status)" size="small">
              {{ accountStatusLabel(detailAccount.status) }}
            </ReTag>
          </ReDescriptionsItem>
          <ReDescriptionsItem label="最近消费时间">{{
            lastTradeLabel(detailAccount)
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="创建时间">{{
            fmtTime(detailAccount.createdAt)
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="更新时间">{{
            fmtTime(detailAccount.updatedAt)
          }}</ReDescriptionsItem>
        </ReDescriptions>

        <div class="pay-toolbar pay-wallet-detail__tabs">
          <ReSegmented
            v-model="detailSection"
            :options="SECTION_OPTIONS"
            aria-label="钱包账户详情分区"
          />
          <span class="pay-toolbar-tip">
            {{
              detailSection === "orders"
                ? `消费订单共 ${detailOrdersTotal} 笔`
                : `钱包流水共 ${detailLogsTotal} 条`
            }}
          </span>
        </div>

        <ReTable
          v-if="detailSection === 'orders'"
          :key="`orders-${detailAccount.id}`"
          ref="detailOrdersTable"
          table-id="payment-wallet-detail-orders"
          :loader="loadDetailOrders"
          :loading="detailOrdersLoading"
          v-model:page="detailOrdersPage"
          v-model:page-size="detailOrdersSize"
          :page-sizes="[5, 10, 20]"
          engine="element"
          class="pay-table"
          :toolbar="false"
          :layout-table="{ fill: false, minHeight: 0 }"
          :config="{ selection: { enable: false } }"
          @load="onDetailOrdersLoaded"
        >
          <el-table-column
            label="钱包订单号"
            min-width="180"
            show-overflow-tooltip
          >
            <template #default="{ row }">
              <span class="pay-no">{{ row.orderNo }}</span>
            </template>
          </el-table-column>
          <el-table-column label="类型" width="90">
            <template #default="{ row }">{{
              enumLabel(WALLET_ORDER_TYPES, row.orderType)
            }}</template>
          </el-table-column>
          <el-table-column label="金额" width="110" align="right">
            <template #default="{ row }">
              <span
                class="pay-amount"
                :class="
                  row.orderType === 'WITHDRAW'
                    ? 'pay-amount--out'
                    : 'pay-amount--in'
                "
              >
                {{ fmtAmount(row.amount) }}
              </span>
            </template>
          </el-table-column>
          <el-table-column label="状态" width="100">
            <template #default="{ row }">
              <ReTag :type="orderStatusTag(row.status)" size="small">
                {{ orderStatusLabel(row.status) }}
              </ReTag>
            </template>
          </el-table-column>
          <el-table-column label="创建时间" width="170">
            <template #default="{ row }">{{ fmtTime(row.createTime) }}</template>
          </el-table-column>
          <el-table-column label="完成时间" width="170">
            <template #default="{ row }">{{
              fmtTime(row.completedAt)
            }}</template>
          </el-table-column>
          <el-table-column label="操作" width="80" fixed="right">
            <template #default="{ row }">
              <ReButton
                layout="square"
                icon="View"
                tip="订单详情"
                @click="openWalletOrderDetail(row)"
              />
            </template>
          </el-table-column>
          <template #empty>
            <div class="pay-empty">暂无消费订单</div>
          </template>
        </ReTable>

        <ReTable
          v-else
          :key="`logs-${detailAccount.id}`"
          ref="detailLogsTable"
          table-id="payment-wallet-detail-logs"
          :loader="loadDetailLogs"
          :loading="detailLogsLoading"
          v-model:page="detailLogsPage"
          v-model:page-size="detailLogsSize"
          :page-sizes="[5, 10, 20]"
          engine="element"
          class="pay-table"
          :toolbar="false"
          :layout-table="{ fill: false, minHeight: 0 }"
          :config="{ selection: { enable: false } }"
          @load="onDetailLogsLoaded"
        >
          <el-table-column
            label="业务单号"
            min-width="180"
            show-overflow-tooltip
          >
            <template #default="{ row }">
              <span class="pay-no">{{ row.bizNo ?? "-" }}</span>
            </template>
          </el-table-column>
          <el-table-column label="业务类型" width="100">
            <template #default="{ row }">{{
              enumLabel(WALLET_BIZ_TYPES, row.bizType)
            }}</template>
          </el-table-column>
          <el-table-column label="变动类型" width="90">
            <template #default="{ row }">{{
              CHANGE_TYPE_LABELS[row.changeType ?? ""] ?? row.changeType ?? "-"
            }}</template>
          </el-table-column>
          <el-table-column label="变动金额" width="110" align="right">
            <template #default="{ row }">
              <span
                class="pay-amount"
                :class="
                  row.changeType === 'OUT'
                    ? 'pay-amount--out'
                    : row.changeType === 'IN'
                      ? 'pay-amount--in'
                      : ''
                "
              >
                {{ fmtAmount(row.changeAmount) }}
              </span>
            </template>
          </el-table-column>
          <el-table-column label="变动前" width="100" align="right">
            <template #default="{ row }">
              <span class="pay-amount">{{ fmtAmount(row.balanceBefore) }}</span>
            </template>
          </el-table-column>
          <el-table-column label="变动后" width="100" align="right">
            <template #default="{ row }">
              <span class="pay-amount">{{ fmtAmount(row.balanceAfter) }}</span>
            </template>
          </el-table-column>
          <el-table-column prop="operator" label="操作人" width="90">
            <template #default="{ row }">{{ row.operator ?? "-" }}</template>
          </el-table-column>
          <el-table-column label="时间" width="170">
            <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
          </el-table-column>
          <template #empty>
            <div class="pay-empty">暂无钱包流水</div>
          </template>
        </ReTable>
      </div>
    </ReDrawer>

    <!-- 钱包订单详情（消费订单行进入） -->
    <ReDrawer
      v-model="orderDetailVisible"
      title="钱包订单详情"
      size="720px"
      class="pay-drawer"
      destroy-on-close
      close-only
    >
      <div v-loading="orderDetailLoading" class="pay-detail">
        <ReAlert
          v-if="orderDetailError"
          :title="orderDetailError"
          type="error"
          show-icon
          :closable="false"
        />
        <ReDescriptions
          v-if="orderDetail"
          :column="2"
          border
          size="small"
          class="pay-desc"
        >
          <ReDescriptionsItem label="订单号">{{
            orderDetail.orderNo
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="类型">{{
            enumLabel(WALLET_ORDER_TYPES, orderDetail.orderType)
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="金额">{{
            fmtAmount(orderDetail.amount)
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="状态">
            <ReTag :type="orderStatusTag(orderDetail.status)" size="small">
              {{ orderStatusLabel(orderDetail.status) }}
            </ReTag>
          </ReDescriptionsItem>
          <ReDescriptionsItem label="第三方单号">{{
            orderDetail.thirdPartyOrderNo ?? "-"
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="收款银行">{{
            orderDetail.bankName ?? "-"
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="银行账户">{{
            orderDetail.bankAccount ?? "-"
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="账户名">{{
            orderDetail.accountName ?? "-"
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="操作人">{{
            orderDetail.operator ?? "-"
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="创建时间">{{
            fmtTime(orderDetail.createTime)
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="完成时间">{{
            fmtTime(orderDetail.completedAt)
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="备注" :span="2">{{
            orderDetail.remark ?? "-"
          }}</ReDescriptionsItem>
        </ReDescriptions>
        <div
          v-if="orderDetail?.responsePayload"
          class="pay-toolbar"
          style="margin-top: 4px"
        >
          <span class="pay-toolbar-title">渠道响应</span>
        </div>
        <pre v-if="orderDetail?.responsePayload" class="pay-payload">{{
          orderDetail.responsePayload
        }}</pre>
      </div>
    </ReDrawer>

    <!-- 账户充值对话框 -->
    <ReDialog
      v-model="rechargeVisible"
      title="钱包账户充值（直接入账）"
      width="520px"
      destroy-on-close
    >
      <el-form label-width="130px" :disabled="rechargeSubmitting">
        <ReFormItem label="充值金额" required>
          <ReInput
            v-model="rechargeForm.amount"
            placeholder="充值金额（元）"
            style="width: 300px"
            :prefix-icon-component="Money"
            prefix-icon-label="充值金额图标"
          />
        </ReFormItem>
        <ReFormItem label="操作人">
          <ReInput
            v-model="rechargeForm.operator"
            placeholder="操作人"
            style="width: 300px"
            :prefix-icon-component="User"
            prefix-icon-label="操作人图标"
          />
        </ReFormItem>
        <ReFormItem label="备注">
          <ReInput
            v-model="rechargeForm.remark"
            placeholder="备注"
            style="width: 300px"
            :prefix-icon-component="EditPen"
            prefix-icon-label="备注图标"
          />
        </ReFormItem>
      </el-form>
      <template #footer>
        <ReButton :disabled="rechargeSubmitting" @click="rechargeVisible = false">取消</ReButton>
        <ReButton
          type="primary"
          :loading="rechargeSubmitting"
          :disabled="rechargeSubmitting"
          @click="submitRecharge"
          >确认充值</ReButton
        >
      </template>
    </ReDialog>

    <!-- 新建钱包订单 -->
    <ReDialog
      v-model="createVisible"
      :title="CREATE_TITLES[createKind]"
      width="520px"
      destroy-on-close
    >
      <p class="pay-form-tip">本入口仅创建待确认订单，不立即入账；需到账/转账/提现终态确认后余额才变化。直接入账请用行内「账户充值」。</p>
      <el-form label-width="130px" :disabled="createSubmitting">
        <ReFormItem label="商户" required>
          <PayMerchantSelect
            v-model="createForm.merchantId"
            width="300px"
            aria-label="选择商户"
          />
        </ReFormItem>
        <ReFormItem
          :label="createKind === 'transfer' ? '付款用户' : '用户'"
          required
        >
          <PayUserSelect
            v-model="createForm.userId"
            width="300px"
            :aria-label="createKind === 'transfer' ? '选择付款用户' : '选择用户'"
          />
        </ReFormItem>
        <ReFormItem v-if="createKind === 'transfer'" label="收款用户" required>
          <PayUserSelect
            v-model="createForm.toUserId"
            width="300px"
            aria-label="选择收款用户"
          />
        </ReFormItem>
        <ReFormItem label="金额" required>
          <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
            <ReInput
              v-model="createForm.amount"
              placeholder="金额（元）"
              style="width: 300px"
              :prefix-icon-component="Money"
              prefix-icon-label="金额图标"
              :disabled="createKind === 'withdraw' && withdrawMode === 'FULL'"
            />
            <ReButton
              v-if="createKind === 'withdraw' && withdrawMode !== 'CUSTOM'"
              size="small"
              tip="填入当前可提现余额"
              aria-label="全部提现"
              @click="fillFullWithdraw"
              >全部提现</ReButton
            >
          </div>
        </ReFormItem>
        <template v-if="createKind === 'withdraw'">
          <ReFormItem label="收款银行">
            <ReInput
              v-model="createForm.bankName"
              placeholder="银行名称"
              style="width: 300px"
              :prefix-icon-component="OfficeBuilding"
              prefix-icon-label="银行名称图标"
            />
          </ReFormItem>
          <ReFormItem label="银行账户">
            <ReInput
              v-model="createForm.bankAccount"
              placeholder="银行账号"
              style="width: 300px"
              :prefix-icon-component="CreditCard"
              prefix-icon-label="银行账号图标"
            />
          </ReFormItem>
          <ReFormItem label="账户名">
            <ReInput
              v-model="createForm.accountName"
              placeholder="账户名"
              style="width: 300px"
              :prefix-icon-component="User"
              prefix-icon-label="账户名图标"
            />
          </ReFormItem>
        </template>
        <ReFormItem label="操作人">
          <ReInput
            v-model="createForm.operator"
            placeholder="操作人"
            style="width: 300px"
            :prefix-icon-component="User"
            prefix-icon-label="操作人图标"
          />
        </ReFormItem>
        <ReFormItem label="备注">
          <ReInput
            v-model="createForm.remark"
            placeholder="备注"
            style="width: 300px"
            :prefix-icon-component="EditPen"
            prefix-icon-label="备注图标"
          />
        </ReFormItem>
      </el-form>
      <template #footer>
        <ReButton :disabled="createSubmitting" @click="createVisible = false">取消</ReButton>
        <ReButton
          type="primary"
          :loading="createSubmitting"
          :disabled="createSubmitting"
          @click="submitCreate"
          >确认</ReButton
        >
      </template>
    </ReDialog>
  </div>
</template>