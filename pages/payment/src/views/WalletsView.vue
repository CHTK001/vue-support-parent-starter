<!--
  钱包管理页。

  <p>真实对接 /api/wallet/*：账户查询（merchantId+userId 必填）、账户充值、
  钱包流水分页、钱包订单分页/详情/新建（充值/转账/提现）。全部为后端契约端点，无 mock。</p>
-->
<script setup lang="ts">
import { ElMessage } from "element-plus";
import { reactive, ref } from "vue";
import ReButton from "@repo/ui/re-button";
import ReDialog from "@repo/ui/re-dialog";
import ReDrawer from "@repo/ui/re-drawer";
import ReTable, { type RePageResult, type ReTableLoadParams } from "@repo/ui/re-table";
import PaymentSummary from "../components/PaymentSummary.vue";
import {
  WALLET_ORDER_TYPES,
  type WalletAccountLog,
  type WalletAccountVO,
  type WalletOrderVO,
  type WalletRechargeDTO,
  type WalletTransferDTO,
  type WalletWithdrawDTO,
  createWalletOrder,
  fetchWalletAccount,
  fetchWalletLogPage,
  fetchWalletOrder,
  fetchWalletOrderPage,
  rechargeWalletAccount,
} from "../api/paymentApi";
import {
  WALLET_BIZ_TYPES,
  WALLET_ORDER_STATUSES,
  WALLET_ORDER_STATUS_TAG,
  type TagType,
  enumLabel,
  fmtAmount,
  fmtTime,
  sumDecimalStrings,
} from "./payCommon";

const activeTab = ref("account");

// ---------- 账户查询与充值 ----------
const accountQuery = reactive({ merchantId: "", userId: "" });
const account = ref<WalletAccountVO | null>(null);
const accountLoading = ref(false);

async function loadAccount(): Promise<void> {
  const merchantId = Number(accountQuery.merchantId);
  const userId = Number(accountQuery.userId);
  if (!merchantId || !userId) {
    ElMessage.warning("商户ID与用户ID均必填");
    return;
  }
  accountLoading.value = true;
  try {
    account.value = await fetchWalletAccount(merchantId, userId);
  } catch (error) {
    account.value = null;
    ElMessage.error(error instanceof Error ? error.message : "查询钱包账户失败");
  } finally {
    accountLoading.value = false;
  }
}

const rechargeVisible = ref(false);
const rechargeSubmitting = ref(false);
const rechargeForm = reactive({ amount: "", operator: "admin", remark: "" });

function openRecharge(): void {
  if (!account.value) return;
  rechargeForm.amount = "";
  rechargeForm.operator = "admin";
  rechargeForm.remark = "";
  rechargeVisible.value = true;
}

async function submitRecharge(): Promise<void> {
  if (!account.value) return;
  if (!rechargeForm.amount) {
    ElMessage.warning("请填写充值金额");
    return;
  }
  rechargeSubmitting.value = true;
  try {
    const body: WalletRechargeDTO = {
      merchantId: account.value.merchantId,
      userId: account.value.userId,
      amount: rechargeForm.amount,
      operator: rechargeForm.operator || undefined,
      remark: rechargeForm.remark || undefined,
    };
    account.value = await rechargeWalletAccount(body);
    ElMessage.success("充值成功");
    rechargeVisible.value = false;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "充值失败");
  } finally {
    rechargeSubmitting.value = false;
  }
}

// ---------- 钱包流水 ----------
const logFilters = reactive({ merchantId: "", userId: "", bizType: "", bizNo: "" });
const logRows = ref<WalletAccountLog[]>([]);
const logTotal = ref(0);
const logPageNum = ref(1);
const logPageSize = ref(10);
const logLoading = ref(false);
const logTable = ref<{ goto: (page?: number, size?: number) => Promise<void> } | null>(null);

async function loadLogPage({ page, pageSize }: ReTableLoadParams): Promise<RePageResult<WalletAccountLog>> {
  logLoading.value = true;
  try {
    const result = await fetchWalletLogPage({
      pageNum: page,
      pageSize,
      merchantId: logFilters.merchantId ? Number(logFilters.merchantId) : undefined,
      userId: logFilters.userId ? Number(logFilters.userId) : undefined,
      bizType: logFilters.bizType || undefined,
      bizNo: logFilters.bizNo.trim() || undefined,
    });
    return { data: result.data ?? [], total: result.total ?? 0 };
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载钱包流水失败");
    return { data: [], total: 0 };
  } finally {
    logLoading.value = false;
  }
}

function onLogsLoaded(result: RePageResult<WalletAccountLog>): void {
  logRows.value = result.data ?? result.records ?? [];
  logTotal.value = result.total ?? 0;
}

async function loadLogs(page = logPageNum.value): Promise<void> {
  await logTable.value?.goto(page, logPageSize.value);
}

function resetLogFilters(): void {
  logFilters.merchantId = "";
  logFilters.userId = "";
  logFilters.bizType = "";
  logFilters.bizNo = "";
  void loadLogs(1);
}

// ---------- 钱包订单 ----------
const orderFilters = reactive({ merchantId: "", userId: "", orderType: "", status: "" });
const orderRows = ref<WalletOrderVO[]>([]);
const orderTotal = ref(0);
const orderPageNum = ref(1);
const orderPageSize = ref(10);
const orderLoading = ref(false);
const orderTable = ref<{ goto: (page?: number, size?: number) => Promise<void> } | null>(null);

async function loadOrderPage({ page, pageSize }: ReTableLoadParams): Promise<RePageResult<WalletOrderVO>> {
  orderLoading.value = true;
  try {
    const result = await fetchWalletOrderPage({
      pageNum: page,
      pageSize,
      merchantId: orderFilters.merchantId ? Number(orderFilters.merchantId) : undefined,
      userId: orderFilters.userId ? Number(orderFilters.userId) : undefined,
      orderType: orderFilters.orderType || undefined,
      status: orderFilters.status || undefined,
    });
    return { data: result.data ?? [], total: result.total ?? 0 };
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载钱包订单失败");
    return { data: [], total: 0 };
  } finally {
    orderLoading.value = false;
  }
}

function onOrdersLoaded(result: RePageResult<WalletOrderVO>): void {
  orderRows.value = result.data ?? result.records ?? [];
  orderTotal.value = result.total ?? 0;
}

async function loadOrders(page = orderPageNum.value): Promise<void> {
  await orderTable.value?.goto(page, orderPageSize.value);
}

function resetOrderFilters(): void {
  orderFilters.merchantId = "";
  orderFilters.userId = "";
  orderFilters.orderType = "";
  orderFilters.status = "";
  void loadOrders(1);
}

// 订单详情
const detailVisible = ref(false);
const detailRow = ref<WalletOrderVO | null>(null);
const detailLoading = ref(false);
const detailError = ref("");

async function openDetail(row: WalletOrderVO): Promise<void> {
  detailRow.value = null;
  detailError.value = "";
  detailLoading.value = true;
  detailVisible.value = true;
  try {
    detailRow.value = await fetchWalletOrder(row.orderNo);
  } catch (error) {
    detailError.value = error instanceof Error ? error.message : "加载钱包订单详情失败";
  } finally {
    detailLoading.value = false;
  }
}

// 新建订单（充值/转账/提现）
const createVisible = ref(false);
const createKind = ref<"recharge" | "transfer" | "withdraw">("recharge");
const createSubmitting = ref(false);
const createForm = reactive({
  merchantId: "",
  userId: "",
  toUserId: "",
  amount: "",
  bankAccount: "",
  bankName: "",
  accountName: "",
  operator: "admin",
  remark: "",
});

const CREATE_TITLES: Record<typeof createKind.value, string> = {
  recharge: "钱包充值",
  transfer: "钱包转账",
  withdraw: "钱包提现",
};

function openCreate(kind: "recharge" | "transfer" | "withdraw"): void {
  createKind.value = kind;
  createForm.merchantId = "";
  createForm.userId = "";
  createForm.toUserId = "";
  createForm.amount = "";
  createForm.bankAccount = "";
  createForm.bankName = "";
  createForm.accountName = "";
  createForm.operator = "admin";
  createForm.remark = "";
  createVisible.value = true;
}

async function submitCreate(): Promise<void> {
  const merchantId = Number(createForm.merchantId);
  const userId = Number(createForm.userId);
  if (!merchantId || !userId || !createForm.amount) {
    ElMessage.warning("商户ID、用户ID、金额均必填");
    return;
  }
  if (createKind.value === "transfer" && !Number(createForm.toUserId)) {
    ElMessage.warning("转账需填写收款用户ID");
    return;
  }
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
    await loadOrders(1);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "创建钱包订单失败");
  } finally {
    createSubmitting.value = false;
  }
}

function orderStatusTag(status: string | null): TagType {
  return WALLET_ORDER_STATUS_TAG[status ?? ""] ?? "info";
}

</script>

<template>
  <div class="pay-page">
    <div class="pay-card">
      <el-tabs v-model="activeTab">
        <!-- 账户 -->
        <el-tab-pane label="钱包账户" name="account">
          <el-form inline :model="accountQuery" @submit.prevent>
            <el-form-item label="商户ID">
              <el-input v-model="accountQuery.merchantId" placeholder="商户ID" clearable style="width: 140px" @keyup.enter="loadAccount" />
            </el-form-item>
            <el-form-item label="用户ID">
              <el-input v-model="accountQuery.userId" placeholder="用户ID" clearable style="width: 140px" @keyup.enter="loadAccount" />
            </el-form-item>
            <el-form-item>
              <el-button type="primary" :loading="accountLoading" @click="loadAccount">查询账户</el-button>
            </el-form-item>
          </el-form>

          <PaymentSummary v-if="account" :scope="`商户 ${account.merchantId} · 用户 ${account.userId} 的当前账户`" :loading="accountLoading" :items="[
            { label: '可用余额', value: account.availableBalance, unit: '元', tone: 'brand' },
            { label: '冻结余额', value: account.frozenBalance, unit: '元' },
            { label: '账户状态', value: account.status },
          ]" />
          <el-descriptions v-if="account" :column="3" border size="small" class="pay-desc">
            <el-descriptions-item label="账户ID">{{ account.id }}</el-descriptions-item>
            <el-descriptions-item label="商户ID">{{ account.merchantId }}</el-descriptions-item>
            <el-descriptions-item label="用户ID">{{ account.userId }}</el-descriptions-item>
            <el-descriptions-item label="可用余额">
              <span class="pay-amount pay-amount--in pay-stat__value" style="font-size: 16px">
                {{ fmtAmount(account.availableBalance) }}
              </span>
            </el-descriptions-item>
            <el-descriptions-item label="冻结余额">
              <span class="pay-amount">{{ fmtAmount(account.frozenBalance) }}</span>
            </el-descriptions-item>
            <el-descriptions-item label="状态">{{ account.status ?? "-" }}</el-descriptions-item>
            <el-descriptions-item label="创建时间">{{ fmtTime(account.createdAt) }}</el-descriptions-item>
            <el-descriptions-item label="更新时间">{{ fmtTime(account.updatedAt) }}</el-descriptions-item>
            <el-descriptions-item label="操作">
              <el-button type="primary" size="small" @click="openRecharge">账户充值</el-button>
            </el-descriptions-item>
          </el-descriptions>
          <div v-else class="pay-empty">输入商户ID与用户ID查询钱包账户</div>
        </el-tab-pane>

        <!-- 流水 -->
        <el-tab-pane label="钱包流水" name="logs">
          <PaymentSummary scope="匹配流水为分页总数 · 变动总额与方向计数仅统计本页，不代表净额" :loading="logLoading" :items="[
            { label: '匹配流水', value: logTotal, unit: '条' },
            { label: '本页变动总额', value: sumDecimalStrings(logRows.map((row: WalletAccountLog) => row.changeAmount)), unit: '元', tone: 'brand' },
            { label: '本页借记', value: logRows.filter((row: WalletAccountLog) => row.changeType === 'OUT').length, unit: '条' },
            { label: '本页贷记', value: logRows.filter((row: WalletAccountLog) => row.changeType === 'IN').length, unit: '条', tone: 'success' },
          ]" />
          <el-form inline :model="logFilters" @submit.prevent>
            <el-form-item label="商户ID">
              <el-input v-model="logFilters.merchantId" placeholder="商户ID" clearable style="width: 130px" @keyup.enter="loadLogs(1)" />
            </el-form-item>
            <el-form-item label="用户ID">
              <el-input v-model="logFilters.userId" placeholder="用户ID" clearable style="width: 130px" @keyup.enter="loadLogs(1)" />
            </el-form-item>
            <el-form-item label="业务类型">
              <el-select v-model="logFilters.bizType" placeholder="全部" clearable style="width: 140px">
                <el-option v-for="t in WALLET_BIZ_TYPES" :key="t.value" :label="t.label" :value="t.value" />
              </el-select>
            </el-form-item>
            <el-form-item label="业务单号">
              <el-input v-model="logFilters.bizNo" placeholder="业务单号" clearable style="width: 200px" @keyup.enter="loadLogs(1)" />
            </el-form-item>
            <el-form-item>
              <el-button type="primary" :loading="logLoading" @click="loadLogs(1)">查询</el-button>
              <el-button @click="resetLogFilters">重置</el-button>
            </el-form-item>
          </el-form>

          <ReTable
            ref="logTable"
            :loader="loadLogPage"
            :loading="logLoading"
            v-model:page="logPageNum"
            v-model:page-size="logPageSize"
            :page-sizes="[10, 20, 50]"
            engine="element"
            class="pay-table"
            :toolbar="false"
            :layout-table="{ fill: false, minHeight: 0 }"
            :config="{ selection: { enable: false } }"
            @load="onLogsLoaded"
          >
            <el-table-column label="业务单号" min-width="190" show-overflow-tooltip>
              <template #default="{ row }"><span class="pay-no">{{ row.bizNo ?? "-" }}</span></template>
            </el-table-column>
            <el-table-column label="业务类型" width="100">
              <template #default="{ row }">{{ enumLabel(WALLET_BIZ_TYPES, row.bizType) }}</template>
            </el-table-column>
            <el-table-column label="变动类型" width="100">
              <template #default="{ row }">{{ row.changeType ?? "-" }}</template>
            </el-table-column>
            <el-table-column label="变动金额" width="120" align="right">
              <template #default="{ row }">
                <span class="pay-amount" :class="row.changeType === 'OUT' ? 'pay-amount--out' : 'pay-amount--in'">
                  {{ fmtAmount(row.changeAmount) }}
                </span>
              </template>
            </el-table-column>
            <el-table-column label="变动前" width="110" align="right">
              <template #default="{ row }"><span class="pay-amount">{{ fmtAmount(row.balanceBefore) }}</span></template>
            </el-table-column>
            <el-table-column label="变动后" width="110" align="right">
              <template #default="{ row }"><span class="pay-amount">{{ fmtAmount(row.balanceAfter) }}</span></template>
            </el-table-column>
            <el-table-column prop="operator" label="操作人" width="100">
              <template #default="{ row }">{{ row.operator ?? "-" }}</template>
            </el-table-column>
            <el-table-column label="时间" width="170">
              <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
            </el-table-column>
            <template #empty>
              <div class="pay-empty">暂无钱包流水</div>
            </template>
          </ReTable>
        </el-tab-pane>

        <!-- 订单 -->
        <el-tab-pane label="钱包订单" name="orders">
          <PaymentSummary scope="匹配订单为分页总数 · 金额和状态计数仅包含本页" :loading="orderLoading" :items="[
            { label: '匹配订单', value: orderTotal, unit: '笔' },
            { label: '本页订单金额', value: sumDecimalStrings(orderRows.map((row: WalletOrderVO) => row.amount)), unit: '元', tone: 'brand' },
            { label: '本页处理中', value: orderRows.filter((row: WalletOrderVO) => row.status === 'PROCESSING').length, unit: '笔' },
            { label: '本页失败', value: orderRows.filter((row: WalletOrderVO) => row.status === 'FAILED').length, unit: '笔', tone: 'danger' },
          ]" />
          <nav class="pay-queue" aria-label="钱包订单状态快捷筛选">
            <button type="button" :aria-pressed="!orderFilters.status" @click="orderFilters.status = ''; loadOrders(1)">全部订单</button>
            <button v-for="state in WALLET_ORDER_STATUSES" :key="state.value" type="button" :aria-pressed="orderFilters.status === state.value" @click="orderFilters.status = state.value; loadOrders(1)">{{ state.label }}</button>
          </nav>
          <el-form inline :model="orderFilters" @submit.prevent>
            <el-form-item label="商户ID">
              <el-input v-model="orderFilters.merchantId" placeholder="商户ID" clearable style="width: 130px" @keyup.enter="loadOrders(1)" />
            </el-form-item>
            <el-form-item label="用户ID">
              <el-input v-model="orderFilters.userId" placeholder="用户ID" clearable style="width: 130px" @keyup.enter="loadOrders(1)" />
            </el-form-item>
            <el-form-item label="订单类型">
              <el-select v-model="orderFilters.orderType" placeholder="全部" clearable style="width: 130px">
                <el-option v-for="t in WALLET_ORDER_TYPES" :key="t.value" :label="t.label" :value="t.value" />
              </el-select>
            </el-form-item>
            <el-form-item label="状态">
              <el-select v-model="orderFilters.status" placeholder="全部" clearable style="width: 130px">
                <el-option v-for="s in WALLET_ORDER_STATUSES" :key="s.value" :label="s.label" :value="s.value" />
              </el-select>
            </el-form-item>
            <el-form-item>
              <el-button type="primary" :loading="orderLoading" @click="loadOrders(1)">查询</el-button>
              <el-button @click="resetOrderFilters">重置</el-button>
              <el-button type="success" @click="openCreate('recharge')">充值</el-button>
              <el-button @click="openCreate('transfer')">转账</el-button>
              <el-button @click="openCreate('withdraw')">提现</el-button>
            </el-form-item>
          </el-form>

          <ReTable
            ref="orderTable"
            :loader="loadOrderPage"
            :loading="orderLoading"
            v-model:page="orderPageNum"
            v-model:page-size="orderPageSize"
            :page-sizes="[10, 20, 50]"
            engine="element"
            class="pay-table"
            :toolbar="false"
            :layout-table="{ fill: false, minHeight: 0 }"
            :config="{ selection: { enable: false } }"
            @load="onOrdersLoaded"
          >
            <el-table-column label="钱包订单号" min-width="190" show-overflow-tooltip>
              <template #default="{ row }"><span class="pay-no">{{ row.orderNo }}</span></template>
            </el-table-column>
            <el-table-column label="类型" width="90">
              <template #default="{ row }">{{ enumLabel(WALLET_ORDER_TYPES, row.orderType) }}</template>
            </el-table-column>
            <el-table-column label="金额" width="120" align="right">
              <template #default="{ row }">
                <span class="pay-amount" :class="row.orderType === 'WITHDRAW' ? 'pay-amount--out' : 'pay-amount--in'">
                  {{ fmtAmount(row.amount) }}
                </span>
              </template>
            </el-table-column>
            <el-table-column label="状态" width="100">
              <template #default="{ row }">
                <el-tag :type="orderStatusTag(row.status)" size="small">{{ row.status ?? "-" }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="商户ID" width="90" align="center">
              <template #default="{ row }">{{ row.merchantId }}</template>
            </el-table-column>
            <el-table-column label="用户ID" width="90" align="center">
              <template #default="{ row }">{{ row.userId ?? "-" }}</template>
            </el-table-column>
            <el-table-column label="创建时间" width="170">
              <template #default="{ row }">{{ fmtTime(row.createTime) }}</template>
            </el-table-column>
            <el-table-column label="完成时间" width="170">
              <template #default="{ row }">{{ fmtTime(row.completedAt) }}</template>
            </el-table-column>
            <el-table-column label="操作" width="90" fixed="right">
              <template #default="{ row }">
                <ReButton layout="square" icon="View" tip="详情" @click="openDetail(row)" />
              </template>
            </el-table-column>
            <template #empty>
              <div class="pay-empty">暂无钱包订单</div>
            </template>
          </ReTable>
        </el-tab-pane>
      </el-tabs>
    </div>

    <!-- 账户充值对话框 -->
    <ReDialog v-model="rechargeVisible" title="钱包账户充值（直接入账）" width="480px" destroy-on-close>
      <el-form label-width="110px">
        <el-form-item label="充值金额">
          <el-input v-model="rechargeForm.amount" placeholder="充值金额（元）" style="width: 240px" />
        </el-form-item>
        <el-form-item label="操作人">
          <el-input v-model="rechargeForm.operator" placeholder="操作人" style="width: 240px" />
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="rechargeForm.remark" placeholder="备注" style="width: 240px" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="rechargeVisible = false">取消</el-button>
        <el-button type="primary" :loading="rechargeSubmitting" @click="submitRecharge">确认充值</el-button>
      </template>
    </ReDialog>

    <!-- 钱包订单详情 -->
    <ReDrawer v-model="detailVisible" title="钱包订单详情" size="720px" class="pay-drawer" destroy-on-close close-only>
      <div v-loading="detailLoading" class="pay-detail">
      <el-alert v-if="detailError" :title="detailError" type="error" show-icon :closable="false" />
      <el-descriptions v-if="detailRow" :column="2" border size="small" class="pay-desc">
        <el-descriptions-item label="订单号">{{ detailRow.orderNo }}</el-descriptions-item>
        <el-descriptions-item label="类型">{{ enumLabel(WALLET_ORDER_TYPES, detailRow.orderType) }}</el-descriptions-item>
        <el-descriptions-item label="金额">{{ fmtAmount(detailRow.amount) }}</el-descriptions-item>
        <el-descriptions-item label="状态">{{ detailRow.status ?? "-" }}</el-descriptions-item>
        <el-descriptions-item label="商户ID">{{ detailRow.merchantId }}</el-descriptions-item>
        <el-descriptions-item label="用户ID">{{ detailRow.userId ?? "-" }}</el-descriptions-item>
        <el-descriptions-item label="关联用户ID">{{ detailRow.relatedUserId ?? "-" }}</el-descriptions-item>
        <el-descriptions-item label="第三方单号">{{ detailRow.thirdPartyOrderNo ?? "-" }}</el-descriptions-item>
        <el-descriptions-item label="收款银行">{{ detailRow.bankName ?? "-" }}</el-descriptions-item>
        <el-descriptions-item label="银行账户">{{ detailRow.bankAccount ?? "-" }}</el-descriptions-item>
        <el-descriptions-item label="账户名">{{ detailRow.accountName ?? "-" }}</el-descriptions-item>
        <el-descriptions-item label="操作人">{{ detailRow.operator ?? "-" }}</el-descriptions-item>
        <el-descriptions-item label="创建时间">{{ fmtTime(detailRow.createTime) }}</el-descriptions-item>
        <el-descriptions-item label="完成时间">{{ fmtTime(detailRow.completedAt) }}</el-descriptions-item>
        <el-descriptions-item label="备注" :span="2">{{ detailRow.remark ?? "-" }}</el-descriptions-item>
      </el-descriptions>
      <div v-if="detailRow?.responsePayload" class="pay-toolbar" style="margin-top: 12px">
        <span class="pay-toolbar-title">渠道响应</span>
      </div>
      <pre v-if="detailRow?.responsePayload" class="pay-payload">{{ detailRow.responsePayload }}</pre>
      </div>
    </ReDrawer>

    <!-- 新建钱包订单 -->
    <ReDialog v-model="createVisible" :title="CREATE_TITLES[createKind]" width="520px" destroy-on-close>
      <el-form label-width="130px">
        <el-form-item label="商户ID">
          <el-input v-model="createForm.merchantId" placeholder="商户ID" style="width: 240px" />
        </el-form-item>
        <el-form-item :label="createKind === 'transfer' ? '付款用户ID' : '用户ID'">
          <el-input v-model="createForm.userId" placeholder="用户ID" style="width: 240px" />
        </el-form-item>
        <el-form-item v-if="createKind === 'transfer'" label="收款用户ID">
          <el-input v-model="createForm.toUserId" placeholder="收款用户ID" style="width: 240px" />
        </el-form-item>
        <el-form-item label="金额">
          <el-input v-model="createForm.amount" placeholder="金额（元）" style="width: 240px" />
        </el-form-item>
        <template v-if="createKind === 'withdraw'">
          <el-form-item label="收款银行">
            <el-input v-model="createForm.bankName" placeholder="银行名称" style="width: 240px" />
          </el-form-item>
          <el-form-item label="银行账户">
            <el-input v-model="createForm.bankAccount" placeholder="银行账号" style="width: 240px" />
          </el-form-item>
          <el-form-item label="账户名">
            <el-input v-model="createForm.accountName" placeholder="账户名" style="width: 240px" />
          </el-form-item>
        </template>
        <el-form-item label="操作人">
          <el-input v-model="createForm.operator" placeholder="操作人" style="width: 240px" />
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="createForm.remark" placeholder="备注" style="width: 240px" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="createVisible = false">取消</el-button>
        <el-button type="primary" :loading="createSubmitting" @click="submitCreate">确认</el-button>
      </template>
    </ReDialog>
  </div>
</template>
