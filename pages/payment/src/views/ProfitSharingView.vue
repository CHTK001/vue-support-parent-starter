<!--
  分账管理页。

  <p>真实对接 /api/profit-sharing/*：分账订单分页与详情、分账回退记录与发起回退；
  分账接收方列表（后端按 merchantId 必填、不分页）、新建/编辑/启停/删除。
  判重、额度、归属等业务规则全部由后端校验，前端只做表单收集与提示；
  删除与启停属写操作，执行前二次确认，确认框取消即返回。</p>
-->
<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus";
import { computed, onMounted, reactive, ref } from "vue";
import PayMerchantSelect from "../components/PayMerchantSelect.vue";
import PaymentStatSummary from "../components/PaymentStatSummary.vue";
import {
  ReFormItem,
  ReOption,
  ReDescriptions,
  ReDescriptionsItem,
} from "@repo/ui/re-kit";
import ReButton from "@repo/ui/re-button";
import ReSegmented from "@repo/ui/re-segmented";
import ReTag from "@repo/ui/re-tag";
import RePagination from "@repo/ui/re-pagination";
import {
  PROFIT_SHARING_ACCOUNT_TYPES,
  PROFIT_SHARING_ORDER_STATUSES,
  PROFIT_SHARING_RECEIVER_STATUSES,
  PROFIT_SHARING_RELATION_TYPES,
  createProfitSharingReceiver,
  createProfitSharingReturn,
  deleteProfitSharingReceiver,
  disableProfitSharingReceiver,
  enableProfitSharingReceiver,
  fetchProfitSharingOrder,
  fetchProfitSharingOrderPage,
  fetchProfitSharingReceivers,
  fetchProfitSharingReturns,
  syncProfitSharingOrder,
  updateProfitSharingReceiver,
  type ProfitSharingOrderVO,
  type ProfitSharingReceiverDTO,
  type ProfitSharingReceiverVO,
  type ProfitSharingReturnVO,
} from "../api/paymentApi";
import { useDetailColumnCount } from "./useDetailColumnCount";
import { useSearchUrlSync } from "./useSearchUrlSync";
import {
  CHANNEL_TYPES,
  ENABLED_STATUS_TAG,
  PROFIT_SHARING_ORDER_STATUS_TAG,
  PROFIT_SHARING_RETURN_STATUS_TAG,
  enumLabel,
  fmtAmount,
  fmtTime,
  statusText,
  sumDecimalStrings,
} from "./payCommon";

const detailColumnCount = useDetailColumnCount();
const activeTab = ref("orders");

// ---------- 分账订单 ----------
/** 状态筛选并入过滤栏：空值 = 全部分账单。 */
const PROFIT_SHARING_STATUS_FILTER_OPTIONS = [
  { label: "全部", value: "" },
  ...PROFIT_SHARING_ORDER_STATUSES,
];
/** 接收方状态快捷筛选：首项「全部」为空值，点选即查询。 */
const RECEIVER_STATUS_FILTER_OPTIONS = [
  { label: "全部", value: "" },
  ...PROFIT_SHARING_RECEIVER_STATUSES,
];
const orderFilters = reactive({
  merchantId: "",
  sharingOrderNo: "",
  orderNo: "",
  status: "",
});
// 分账订单/接收方双表筛选与 URL 同步，前缀隔离同页键名（ord_/rcv_）
useSearchUrlSync(orderFilters, { prefix: "ord_" });
const orderRows = ref<ProfitSharingOrderVO[]>([]);
const orderTotal = ref(0);
const orderPageNo = ref(1);
const orderPageSize = ref(10);
const orderLoading = ref(false);

async function loadOrders(page = orderPageNo.value): Promise<void> {
  orderLoading.value = true;
  try {
    const result = await fetchProfitSharingOrderPage({
      pageNum: page,
      pageSize: orderPageSize.value,
      merchantId: orderFilters.merchantId
        ? Number(orderFilters.merchantId)
        : undefined,
      sharingOrderNo: orderFilters.sharingOrderNo.trim() || undefined,
      orderNo: orderFilters.orderNo.trim() || undefined,
      status: orderFilters.status || undefined,
    });
    orderRows.value = result.data ?? [];
    orderTotal.value = result.total ?? 0;
    orderPageNo.value = page;
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : "加载分账订单失败",
    );
  } finally {
    orderLoading.value = false;
  }
}

/** 过滤栏状态分段选择：切换即查询。 */
function changeOrderStatus(value: string | number | boolean): void {
  orderFilters.status = String(value);
  void loadOrders(1);
}

function resetOrderFilters(): void {
  orderFilters.merchantId = "";
  orderFilters.sharingOrderNo = "";
  orderFilters.orderNo = "";
  orderFilters.status = "";
  void loadOrders(1);
}

// ---------- 分账订单详情 ----------
const detailVisible = ref(false);
const detailLoading = ref(false);
const detail = ref<ProfitSharingOrderVO | null>(null);
const detailReturns = ref<ProfitSharingReturnVO[]>([]);

/** 正在同步的分账单号：同一时刻只允许一行同步在途。 */
const syncingSharingOrderNo = ref("");

/** 终态分账单不可再同步（成功/失败/已回退）。 */
function canSyncSharing(row: ProfitSharingOrderVO): boolean {
  return (
    row.channelType === "WECHAT" &&
    !["SUCCEEDED", "FAILED", "RETURNED"].includes(row.status)
  );
}

/** 向微信网关同步分账状态并回读本地结论。 */
async function onSyncSharing(row: ProfitSharingOrderVO): Promise<void> {
  if (syncingSharingOrderNo.value) return;
  syncingSharingOrderNo.value = row.sharingOrderNo;
  try {
    const fresh = await syncProfitSharingOrder(row.sharingOrderNo);
    ElMessage.success(`同步完成，当前状态：${fresh.statusDesc || fresh.status}`);
    await loadOrders(orderPageNo.value);
    if (detail.value?.sharingOrderNo === row.sharingOrderNo) {
      detail.value = fresh;
    }
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : "同步分账状态失败",
    );
  } finally {
    syncingSharingOrderNo.value = "";
  }
}

async function openDetail(row: ProfitSharingOrderVO): Promise<void> {
  detailVisible.value = true;
  detailLoading.value = true;
  detail.value = row;
  detailReturns.value = [];
  try {
    const [fresh, returns] = await Promise.all([
      fetchProfitSharingOrder(row.sharingOrderNo),
      fetchProfitSharingReturns(row.sharingOrderNo),
    ]);
    detail.value = fresh;
    detailReturns.value = returns;
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : "加载分账订单详情失败",
    );
  } finally {
    detailLoading.value = false;
  }
}

// ---------- 发起回退 ----------
const returnVisible = ref(false);
const returnSubmitting = ref(false);
const returnTarget = ref<ProfitSharingOrderVO | null>(null);
const returnForm = reactive({ receiverAccount: "", amount: "", reason: "" });

function openReturn(row: ProfitSharingOrderVO): void {
  returnTarget.value = row;
  returnForm.receiverAccount = "";
  returnForm.amount =
    row.sharingAmount == null ? "" : String(row.sharingAmount);
  returnForm.reason = "";
  returnVisible.value = true;
}

async function submitReturn(): Promise<void> {
  if (returnSubmitting.value) return;
  const target = returnTarget.value;
  if (!target) return;
  if (!returnForm.receiverAccount.trim()) {
    ElMessage.warning("请填写回退的接收方账号");
    return;
  }
  const amount = Number(returnForm.amount);
  if (!returnForm.amount.trim() || Number.isNaN(amount) || amount <= 0) {
    ElMessage.warning("请填写大于 0 的回退金额");
    return;
  }
  returnSubmitting.value = true;
  try {
    await createProfitSharingReturn({
      sharingOrderNo: target.sharingOrderNo,
      receiverAccount: returnForm.receiverAccount.trim(),
      amount: returnForm.amount.trim(),
      reason: returnForm.reason.trim() || undefined,
    });
    ElMessage.success("回退申请已提交");
    returnVisible.value = false;
    await loadOrders();
    if (
      detailVisible.value &&
      detail.value?.sharingOrderNo === target.sharingOrderNo
    ) {
      detailReturns.value = await fetchProfitSharingReturns(
        target.sharingOrderNo,
      );
    }
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "发起回退失败");
  } finally {
    returnSubmitting.value = false;
  }
}

// ---------- 分账接收方 ----------
const receiverMerchantId = ref("");
const receiverFilters = reactive({ merchantId: "", channelType: "", status: "" });
useSearchUrlSync(receiverFilters, { prefix: "rcv_" });
const receiverRows = ref<ProfitSharingReceiverVO[]>([]);
const receiverLoading = ref(false);
/** 正在启停/删除的接收方 id：同一时刻只允许一行写操作在途。 */
const receiverBusyId = ref<number | null>(null);

const canLoadReceivers = computed(() => Number(receiverMerchantId.value) > 0);

async function loadReceivers(): Promise<void> {
  if (!canLoadReceivers.value) {
    ElMessage.warning("请先填写商户ID（后端要求必填）");
    return;
  }
  receiverLoading.value = true;
  try {
    receiverRows.value = await fetchProfitSharingReceivers({
      merchantId: Number(receiverMerchantId.value),
      channelType: receiverFilters.channelType || undefined,
      status: receiverFilters.status || undefined,
    });
  } catch (error) {
    receiverRows.value = [];
    ElMessage.error(
      error instanceof Error ? error.message : "加载分账接收方失败",
    );
  } finally {
    receiverLoading.value = false;
  }
}

function changeReceiverStatus(value: string | number | boolean): void {
  receiverFilters.status = String(value ?? "");
  void loadReceivers();
}

function resetReceiverFilters(): void {
  receiverMerchantId.value = "";
  receiverFilters.channelType = "";
  receiverFilters.status = "";
  receiverRows.value = [];
}

// ---------- 接收方表单 ----------
const receiverDialogVisible = ref(false);
const receiverSubmitting = ref(false);
const editingReceiverId = ref<number | null>(null);
const receiverForm = reactive({
  merchantId: "",
  channelType: "WECHAT",
  name: "",
  account: "",
  type: "MERCHANT_ID",
  relationType: "",
  ratio: "",
  remark: "",
});

function resetReceiverForm(): void {
  receiverForm.merchantId = receiverMerchantId.value;
  receiverForm.channelType = "WECHAT";
  receiverForm.name = "";
  receiverForm.account = "";
  receiverForm.type = "MERCHANT_ID";
  receiverForm.relationType = "";
  receiverForm.ratio = "";
  receiverForm.remark = "";
}

function openCreateReceiver(): void {
  if (!canLoadReceivers.value) {
    ElMessage.warning("请先填写商户ID再新增接收方");
    return;
  }
  editingReceiverId.value = null;
  resetReceiverForm();
  receiverDialogVisible.value = true;
}

function openEditReceiver(row: ProfitSharingReceiverVO): void {
  editingReceiverId.value = row.id;
  receiverForm.merchantId = String(row.merchantId);
  receiverForm.channelType = row.channelType ?? "WECHAT";
  receiverForm.name = row.name ?? "";
  receiverForm.account = row.account ?? "";
  receiverForm.type = row.type ?? "MERCHANT_ID";
  receiverForm.relationType = row.relationType ?? "";
  receiverForm.ratio = row.ratio ?? "";
  receiverForm.remark = row.remark ?? "";
  receiverDialogVisible.value = true;
}

async function submitReceiver(): Promise<void> {
  if (receiverSubmitting.value) return;
  const merchantId = Number(receiverForm.merchantId);
  if (!Number.isFinite(merchantId) || merchantId <= 0) {
    ElMessage.warning("请填写有效的商户ID");
    return;
  }
  if (!receiverForm.channelType) {
    ElMessage.warning("请选择渠道类型");
    return;
  }
  if (!receiverForm.name.trim()) {
    ElMessage.warning("请填写接收方名称");
    return;
  }
  if (!receiverForm.account.trim()) {
    ElMessage.warning("请填写接收方账号");
    return;
  }
  if (!receiverForm.type) {
    ElMessage.warning("请选择账号类型");
    return;
  }
  const ratioText = receiverForm.ratio.trim();
  if (ratioText) {
    const ratio = Number(ratioText);
    if (Number.isNaN(ratio) || ratio < 0 || ratio > 100) {
      ElMessage.warning("分账比例需在 0~100 之间");
      return;
    }
  }
  const body: ProfitSharingReceiverDTO = {
    merchantId,
    channelType: receiverForm.channelType,
    name: receiverForm.name.trim(),
    account: receiverForm.account.trim(),
    type: receiverForm.type,
    relationType: receiverForm.relationType || undefined,
    ratio: ratioText || undefined,
    remark: receiverForm.remark.trim() || undefined,
  };
  receiverSubmitting.value = true;
  try {
    if (editingReceiverId.value == null) {
      await createProfitSharingReceiver(body);
    } else {
      await updateProfitSharingReceiver(editingReceiverId.value, body);
    }
    receiverDialogVisible.value = false;
    await loadReceivers();
    ElMessage.success(editingReceiverId.value == null ? "分账接收方已创建" : "分账接收方已保存");
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : "保存分账接收方失败",
    );
  } finally {
    receiverSubmitting.value = false;
  }
}

async function onToggleReceiver(row: ProfitSharingReceiverVO): Promise<void> {
  if (receiverBusyId.value !== null) return;
  const enable = row.status !== "ENABLED";
  try {
    await ElMessageBox.confirm(
      `确认${enable ? "启用" : "停用"}分账接收方「${row.name}」？${enable ? "" : "停用后该接收方不再参与分账。"}`,
      `${enable ? "启用" : "停用"}分账接收方`,
      { type: "warning" },
    );
  } catch {
    return; // 用户取消
  }
  if (receiverBusyId.value !== null) return;
  receiverBusyId.value = row.id;
  try {
    if (enable) {
      await enableProfitSharingReceiver(row.id);
    } else {
      await disableProfitSharingReceiver(row.id);
    }
    ElMessage.success(`已${enable ? "启用" : "停用"}`);
    await loadReceivers();
  } catch (error) {
    ElMessage.error(
      error instanceof Error
        ? error.message
        : `${enable ? "启用" : "停用"}失败`,
    );
  } finally {
    receiverBusyId.value = null;
  }
}

async function onDeleteReceiver(row: ProfitSharingReceiverVO): Promise<void> {
  if (receiverBusyId.value !== null) return;
  try {
    await ElMessageBox.confirm(
      `确认删除分账接收方「${row.name}」？删除后不可恢复。`,
      "删除分账接收方",
      { type: "warning" },
    );
  } catch {
    return; // 用户取消
  }
  if (receiverBusyId.value !== null) return;
  receiverBusyId.value = row.id;
  try {
    const ok = await deleteProfitSharingReceiver(row.id);
    if (ok) {
      ElMessage.success("分账接收方已删除");
    } else {
      ElMessage.warning("后端未确认删除成功，请刷新确认");
    }
    await loadReceivers();
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : "删除分账接收方失败",
    );
  } finally {
    receiverBusyId.value = null;
  }
}

function onTabChange(name: string | number): void {
  if (
    name === "receivers" &&
    receiverRows.value.length === 0 &&
    canLoadReceivers.value
  ) {
    void loadReceivers();
  }
}

onMounted(() => {
  void loadOrders(1);
});
</script>

<template>
  <div class="pay-page">
    <PaymentStatSummary
      v-if="activeTab === 'orders'"
      menu="profit-sharing"
      scope="当前分账查询 · 金额与状态计数仅统计本页"
      :loading="orderLoading"
      :fallback-items="[
        { label: '匹配分账单', value: orderTotal, unit: '单' },
        {
          label: '本页分账金额',
          value: sumDecimalStrings(
            orderRows.map((row: ProfitSharingOrderVO) => row.sharingAmount),
          ),
          unit: '元',
          tone: 'brand',
        },
        {
          label: '本页已成功',
          value: orderRows.filter(
            (row: ProfitSharingOrderVO) => row.status === 'SUCCEEDED',
          ).length,
          unit: '单',
          tone: 'success',
        },
        {
          label: '本页失败',
          value: orderRows.filter(
            (row: ProfitSharingOrderVO) => row.status === 'FAILED',
          ).length,
          unit: '单',
          tone: 'danger',
        },
      ]"
    />
    <div class="pay-card">
      <el-tabs v-model="activeTab" @tab-change="onTabChange">
        <!-- 分账订单 -->
        <el-tab-pane label="分账订单" name="orders">
          <el-form inline :model="orderFilters" @submit.prevent>
            <ReFormItem label="商户">
              <PayMerchantSelect
                v-model="orderFilters.merchantId"
                width="220px"
                aria-label="按商户筛选分账单"
              />
            </ReFormItem>
            <ReFormItem label="分账单号">
              <el-input
                v-model="orderFilters.sharingOrderNo"
                placeholder="分账单号"
                clearable
                style="width: 190px"
                @keyup.enter="loadOrders(1)"
              />
            </ReFormItem>
            <ReFormItem label="订单号">
              <el-input
                v-model="orderFilters.orderNo"
                placeholder="订单号"
                clearable
                style="width: 190px"
                @keyup.enter="loadOrders(1)"
              />
            </ReFormItem>
            <ReFormItem label="状态">
              <ReSegmented
                :model-value="orderFilters.status"
                :options="PROFIT_SHARING_STATUS_FILTER_OPTIONS"
                aria-label="分账状态筛选"
                @change="changeOrderStatus"
              />
            </ReFormItem>
            <div class="pay-filter-actions">
              <ReButton
                type="primary"
                :loading="orderLoading"
                @click="loadOrders(1)"
                >查询</ReButton
              >
              <ReButton @click="resetOrderFilters">重置</ReButton>
            </div>
          </el-form>

          <div class="pay-toolbar">
            <span class="pay-toolbar-title">分账订单</span>
          </div>
          <el-table
            v-loading="orderLoading"
            :data="orderRows"
            class="pay-table"
            border
            stripe
          >
            <el-table-column
              label="分账单号"
              min-width="200"
              show-overflow-tooltip
            >
              <template #default="{ row }">
                <span class="pay-no">{{ row.sharingOrderNo }}</span>
              </template>
            </el-table-column>
            <el-table-column
              label="订单号"
              min-width="190"
              show-overflow-tooltip
            >
              <template #default="{ row }">
                <span class="pay-no">{{ row.orderNo ?? "-" }}</span>
              </template>
            </el-table-column>
            <el-table-column label="商户" width="90">
              <template #default="{ row }">{{ row.merchantId }}</template>
            </el-table-column>
            <el-table-column label="渠道" width="100">
              <template #default="{ row }">{{
                row.channelType ?? "-"
              }}</template>
            </el-table-column>
            <el-table-column label="订单金额" width="120" align="right">
              <template #default="{ row }">
                <span class="pay-amount">{{ fmtAmount(row.totalAmount) }}</span>
              </template>
            </el-table-column>
            <el-table-column label="分账金额" width="120" align="right">
              <template #default="{ row }">
                <span class="pay-amount pay-amount--in">{{
                  fmtAmount(row.sharingAmount)
                }}</span>
              </template>
            </el-table-column>
            <el-table-column label="状态" width="110">
              <template #default="{ row }">
                <ReTag
                  :type="PROFIT_SHARING_ORDER_STATUS_TAG[row.status] ?? 'info'"
                  size="small"
                >
                  {{
                    statusText(row.statusDesc, row.status, PROFIT_SHARING_ORDER_STATUSES)
                  }}
                </ReTag>
              </template>
            </el-table-column>
            <el-table-column
              label="失败原因"
              min-width="180"
              show-overflow-tooltip
            >
              <template #default="{ row }">{{
                row.failReason ?? "-"
              }}</template>
            </el-table-column>
            <el-table-column label="完成时间" width="170">
              <template #default="{ row }">{{
                fmtTime(row.finishAt)
              }}</template>
            </el-table-column>
            <el-table-column label="创建时间" width="170">
              <template #default="{ row }">{{
                fmtTime(row.createdAt)
              }}</template>
            </el-table-column>
            <el-table-column label="操作" width="200" fixed="right">
              <template #default="{ row }">
                <ReButton
                  layout="square"
                  icon="View"
                  tip="详情"
                  aria-label="详情"
                  @click="openDetail(row)"
                />
                <ReButton
                  v-if="canSyncSharing(row)"
                  layout="square"
                  type="primary"
                  icon="RefreshRight"
                  tip="同步状态"
                  aria-label="同步状态"
                  :loading="syncingSharingOrderNo === row.sharingOrderNo"
                  :disabled="
                    syncingSharingOrderNo !== '' &&
                    syncingSharingOrderNo !== row.sharingOrderNo
                  "
                  @click="onSyncSharing(row)"
                />
                <ReButton
                  layout="square"
                  icon="RefreshLeft"
                  tip="回退"
                  aria-label="回退"
                  @click="openReturn(row)"
                />
              </template>
            </el-table-column>
            <template #empty>
              <div class="pay-empty">暂无分账订单</div>
            </template>
          </el-table>
          <div class="pay-pagination">
            <RePagination
              v-model:current-page="orderPageNo"
              v-model:page-size="orderPageSize"
              :total="orderTotal"
              :page-sizes="[10, 20, 50]"
              layout="total, sizes, prev, pager, next, jumper"
              background
              @current-change="(p: number) => loadOrders(p)"
              @size-change="
                (s: number) => {
                  orderPageSize = s;
                  loadOrders(1);
                }
              "
            />
          </div>
        </el-tab-pane>

        <!-- 分账接收方 -->
        <el-tab-pane label="分账接收方" name="receivers">
          <el-form inline @submit.prevent>
            <ReFormItem label="商户" required>
              <PayMerchantSelect
                v-model="receiverMerchantId"
                width="220px"
                aria-label="选择分账接收方所属商户"
              />
            </ReFormItem>
            <ReFormItem label="渠道">
              <el-select
                v-model="receiverFilters.channelType"
                placeholder="全部"
                clearable
                style="width: 140px"
              >
                <ReOption
                  v-for="item in CHANNEL_TYPES"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
            </ReFormItem>
            <ReFormItem label="状态">
              <ReSegmented
                :model-value="receiverFilters.status"
                :options="RECEIVER_STATUS_FILTER_OPTIONS"
                aria-label="分账接收方状态快捷筛选"
                @change="changeReceiverStatus"
              />
            </ReFormItem>
            <div class="pay-filter-actions">
              <ReButton
                type="primary"
                :loading="receiverLoading"
                @click="loadReceivers"
                >查询</ReButton
              >
              <ReButton @click="resetReceiverFilters">重置</ReButton>
              <ReButton type="primary" plain @click="openCreateReceiver"
                >新增接收方</ReButton
              >
            </div>
          </el-form>

          <div class="pay-toolbar">
            <span class="pay-toolbar-title">分账接收方</span>
            <span class="pay-toolbar-tip">
              {{
                canLoadReceivers
                  ? `共 ${receiverRows.length} 项（后端不分页）`
                  : "选择商户后查询"
              }}
            </span>
          </div>
          <el-table
            v-loading="receiverLoading"
            :data="receiverRows"
            class="pay-table"
            border
            stripe
          >
            <el-table-column
              prop="name"
              label="接收方名称"
              min-width="160"
              show-overflow-tooltip
            />
            <el-table-column label="渠道" width="100">
              <template #default="{ row }">{{ row.channelType }}</template>
            </el-table-column>
            <el-table-column label="账号" min-width="190" show-overflow-tooltip>
              <template #default="{ row }">
                <span class="pay-no">{{ row.account }}</span>
              </template>
            </el-table-column>
            <el-table-column label="账号类型" width="120">
              <template #default="{ row }">
                {{ enumLabel(PROFIT_SHARING_ACCOUNT_TYPES, row.type) }}
              </template>
            </el-table-column>
            <el-table-column label="关系" width="110">
              <template #default="{ row }">
                {{ enumLabel(PROFIT_SHARING_RELATION_TYPES, row.relationType) }}
              </template>
            </el-table-column>
            <el-table-column label="分账比例" width="100" align="right">
              <template #default="{ row }">{{
                row.ratio ? `${row.ratio}%` : "-"
              }}</template>
            </el-table-column>
            <el-table-column label="状态" width="100">
              <template #default="{ row }">
                <ReTag
                  :type="ENABLED_STATUS_TAG[row.status] ?? 'info'"
                  size="small"
                >
                  {{
                    statusText(row.statusDesc, row.status, PROFIT_SHARING_RECEIVER_STATUSES)
                  }}
                </ReTag>
              </template>
            </el-table-column>
            <el-table-column label="备注" min-width="160" show-overflow-tooltip>
              <template #default="{ row }">{{ row.remark ?? "-" }}</template>
            </el-table-column>
            <el-table-column label="创建时间" width="170">
              <template #default="{ row }">{{
                fmtTime(row.createdAt)
              }}</template>
            </el-table-column>
            <el-table-column label="操作" width="220" fixed="right">
              <template #default="{ row }">
                <ReButton
                  layout="square"
                  icon="EditPen"
                  tip="编辑"
                  aria-label="编辑"
                  :loading="receiverBusyId === row.id"
                  :disabled="receiverBusyId !== null"
                  @click="openEditReceiver(row)"
                />
                <ReButton
                  layout="square"
                  :type="row.status === 'ENABLED' ? 'warning' : 'success'"
                  :icon="row.status === 'ENABLED' ? 'SwitchButton' : 'CircleCheck'"
                  :tip="row.status === 'ENABLED' ? '停用' : '启用'"
                  :aria-label="row.status === 'ENABLED' ? '停用' : '启用'"
                  :loading="receiverBusyId === row.id"
                  :disabled="receiverBusyId !== null"
                  @click="onToggleReceiver(row)"
                />
                <ReButton
                  layout="square"
                  type="danger"
                  icon="Delete"
                  tip="删除"
                  aria-label="删除"
                  :loading="receiverBusyId === row.id"
                  :disabled="receiverBusyId !== null"
                  @click="onDeleteReceiver(row)"
                />
              </template>
            </el-table-column>
            <template #empty>
              <div class="pay-empty">
                {{
                  canLoadReceivers ? "该商户暂无分账接收方" : "填写商户ID后查询"
                }}
              </div>
            </template>
          </el-table>
        </el-tab-pane>
      </el-tabs>
    </div>

    <!-- 分账订单详情 -->
    <el-drawer
      v-model="detailVisible"
      title="分账订单详情"
      size="820px"
      class="pay-drawer"
      destroy-on-close
    >
      <div v-loading="detailLoading">
        <ReDescriptions
          v-if="detail"
          :column="detailColumnCount"
          border
          size="small"
          class="pay-desc"
        >
          <ReDescriptionsItem label="分账单号" :span="2">
            {{ detail.sharingOrderNo }}
          </ReDescriptionsItem>
          <ReDescriptionsItem label="订单号">{{
            detail.orderNo ?? "-"
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="第三方单号">{{
            detail.thirdPartyOrderNo ?? "-"
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="商户ID">{{
            detail.merchantId
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="渠道">{{
            detail.channelType ?? "-"
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="订单金额">{{
            fmtAmount(detail.totalAmount)
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="分账金额">{{
            fmtAmount(detail.sharingAmount)
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="状态">
            <ReTag
              :type="PROFIT_SHARING_ORDER_STATUS_TAG[detail.status] ?? 'info'"
              size="small"
            >
              {{
                statusText(detail.statusDesc, detail.status, PROFIT_SHARING_ORDER_STATUSES)
              }}
            </ReTag>
          </ReDescriptionsItem>
          <ReDescriptionsItem label="渠道分账单号">{{
            detail.channelOrderNo ?? "-"
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="失败原因" :span="2">{{
            detail.failReason ?? "-"
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="接收方明细" :span="2">
            <pre class="pay-payload">{{
              detail.receivers || "（无接收方明细）"
            }}</pre>
          </ReDescriptionsItem>
          <ReDescriptionsItem label="完成时间">{{
            fmtTime(detail.finishAt)
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="创建时间">{{
            fmtTime(detail.createdAt)
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="备注" :span="2">{{
            detail.remark ?? "-"
          }}</ReDescriptionsItem>
        </ReDescriptions>

        <div class="pay-toolbar" style="margin-top: 16px">
          <span class="pay-toolbar-title">回退记录</span>
          <span class="pay-toolbar-tip">共 {{ detailReturns.length }} 条</span>
        </div>
        <el-table
          :data="detailReturns"
          class="pay-table"
          border
          stripe
          size="small"
        >
          <el-table-column
            label="回退单号"
            min-width="180"
            show-overflow-tooltip
          >
            <template #default="{ row }">
              <span class="pay-no">{{ row.returnNo ?? "-" }}</span>
            </template>
          </el-table-column>
          <el-table-column label="金额" width="120" align="right">
            <template #default="{ row }">{{ fmtAmount(row.amount) }}</template>
          </el-table-column>
          <el-table-column
            label="接收方账号"
            min-width="170"
            show-overflow-tooltip
          >
            <template #default="{ row }">{{
              row.receiverAccount ?? "-"
            }}</template>
          </el-table-column>
          <el-table-column label="状态" width="110">
            <template #default="{ row }">
              <ReTag
                :type="PROFIT_SHARING_RETURN_STATUS_TAG[row.status] ?? 'info'"
                size="small"
              >
                {{
                  statusText(row.statusDesc, row.status, PROFIT_SHARING_ORDER_STATUSES)
                }}
              </ReTag>
            </template>
          </el-table-column>
          <el-table-column
            label="失败原因"
            min-width="160"
            show-overflow-tooltip
          >
            <template #default="{ row }">{{ row.failReason ?? "-" }}</template>
          </el-table-column>
          <el-table-column label="创建时间" width="170">
            <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
          </el-table-column>
          <template #empty>
            <div class="pay-empty">暂无回退记录</div>
          </template>
        </el-table>
      </div>
      <template #footer>
        <ReButton @click="detailVisible = false">关闭</ReButton>
      </template>
    </el-drawer>

    <!-- 发起回退 -->
    <el-dialog
      v-model="returnVisible"
      title="发起分账回退"
      width="560px"
      destroy-on-close
    >
      <ReDescriptions
        v-if="returnTarget"
        :column="detailColumnCount"
        border
        size="small"
        class="pay-desc"
      >
        <ReDescriptionsItem label="分账单号" :span="2">
          {{ returnTarget.sharingOrderNo }}
        </ReDescriptionsItem>
        <ReDescriptionsItem label="分账金额">{{
          fmtAmount(returnTarget.sharingAmount)
        }}</ReDescriptionsItem>
        <ReDescriptionsItem label="状态">
          {{
            statusText(returnTarget.statusDesc, returnTarget.status, PROFIT_SHARING_ORDER_STATUSES)
          }}
        </ReDescriptionsItem>
      </ReDescriptions>
      <el-form label-width="110px" style="margin-top: 12px" :disabled="returnSubmitting">
        <ReFormItem label="接收方账号" required>
          <el-input
            v-model="returnForm.receiverAccount"
            placeholder="回退目标接收方账号"
            style="width: 300px"
          />
        </ReFormItem>
        <ReFormItem label="回退金额" required>
          <el-input
            v-model="returnForm.amount"
            placeholder="如 1.00"
            style="width: 200px"
          />
        </ReFormItem>
        <ReFormItem label="回退原因">
          <el-input
            v-model="returnForm.reason"
            type="textarea"
            :rows="2"
            placeholder="回退原因"
          />
        </ReFormItem>
      </el-form>
      <div class="pay-form-tip">
        回退由后端向渠道发起，结果以回退记录状态为准；金额不得超过已分账金额。
      </div>
      <template #footer>
        <ReButton :disabled="returnSubmitting" @click="returnVisible = false">取消</ReButton>
        <ReButton
          type="primary"
          :loading="returnSubmitting"
          :disabled="returnSubmitting"
          @click="submitReturn"
          >确认回退</ReButton
        >
      </template>
    </el-dialog>

    <!-- 接收方新建/编辑 -->
    <el-dialog
      v-model="receiverDialogVisible"
      :title="editingReceiverId == null ? '新增分账接收方' : '编辑分账接收方'"
      width="600px"
      destroy-on-close
    >
      <el-form label-width="110px" :disabled="receiverSubmitting">
        <ReFormItem label="商户" required>
          <PayMerchantSelect
            v-model="receiverForm.merchantId"
            width="220px"
            aria-label="选择接收方所属商户"
          />
        </ReFormItem>
        <ReFormItem label="渠道类型" required>
          <el-select v-model="receiverForm.channelType" style="width: 220px">
            <ReOption
              v-for="item in CHANNEL_TYPES"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </ReFormItem>
        <ReFormItem label="接收方名称" required>
          <el-input
            v-model="receiverForm.name"
            placeholder="接收方名称"
            style="width: 300px"
          />
        </ReFormItem>
        <ReFormItem label="接收方账号" required>
          <el-input
            v-model="receiverForm.account"
            placeholder="账号（商户号 / openid / 登录账号）"
            style="width: 300px"
          />
        </ReFormItem>
        <ReFormItem label="账号类型" required>
          <el-select v-model="receiverForm.type" style="width: 220px">
            <ReOption
              v-for="item in PROFIT_SHARING_ACCOUNT_TYPES"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </ReFormItem>
        <ReFormItem label="与商户关系">
          <el-select
            v-model="receiverForm.relationType"
            placeholder="请选择"
            clearable
            style="width: 220px"
          >
            <ReOption
              v-for="item in PROFIT_SHARING_RELATION_TYPES"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </ReFormItem>
        <ReFormItem label="分账比例">
          <el-input
            v-model="receiverForm.ratio"
            placeholder="0~100，留空表示不限"
            style="width: 220px"
          />
        </ReFormItem>
        <ReFormItem label="备注">
          <el-input
            v-model="receiverForm.remark"
            type="textarea"
            :rows="2"
            placeholder="请输入备注（选填）"
            maxlength="500"
            show-word-limit
            style="width: 300px"
          />
        </ReFormItem>
      </el-form>
      <div class="pay-form-tip">
        同商户同渠道同账号会被后端判重拒绝；比例需在 0~100 之间。
      </div>
      <template #footer>
        <ReButton :disabled="receiverSubmitting" @click="receiverDialogVisible = false">取消</ReButton>
        <ReButton
          type="primary"
          :loading="receiverSubmitting"
          :disabled="receiverSubmitting"
          @click="submitReceiver"
          >保存</ReButton
        >
      </template>
    </el-dialog>
  </div>
</template>
