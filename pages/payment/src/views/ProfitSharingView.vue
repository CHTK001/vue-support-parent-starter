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
import PaymentSummary from "../components/PaymentSummary.vue";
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
  updateProfitSharingReceiver,
  type ProfitSharingOrderVO,
  type ProfitSharingReceiverDTO,
  type ProfitSharingReceiverVO,
  type ProfitSharingReturnVO,
} from "../api/paymentApi";
import {
  CHANNEL_TYPES,
  ENABLED_STATUS_TAG,
  PROFIT_SHARING_ORDER_STATUS_TAG,
  PROFIT_SHARING_RETURN_STATUS_TAG,
  enumLabel,
  fmtAmount,
  fmtTime,
  sumDecimalStrings,
} from "./payCommon";

const activeTab = ref("orders");

// ---------- 分账订单 ----------
const orderFilters = reactive({ merchantId: "", sharingOrderNo: "", orderNo: "", status: "" });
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
      merchantId: orderFilters.merchantId ? Number(orderFilters.merchantId) : undefined,
      sharingOrderNo: orderFilters.sharingOrderNo.trim() || undefined,
      orderNo: orderFilters.orderNo.trim() || undefined,
      status: orderFilters.status || undefined,
    });
    orderRows.value = result.data ?? [];
    orderTotal.value = result.total ?? 0;
    orderPageNo.value = page;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载分账订单失败");
  } finally {
    orderLoading.value = false;
  }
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
    ElMessage.error(error instanceof Error ? error.message : "加载分账订单详情失败");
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
  returnForm.amount = row.sharingAmount == null ? "" : String(row.sharingAmount);
  returnForm.reason = "";
  returnVisible.value = true;
}

async function submitReturn(): Promise<void> {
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
    if (detailVisible.value && detail.value?.sharingOrderNo === target.sharingOrderNo) {
      detailReturns.value = await fetchProfitSharingReturns(target.sharingOrderNo);
    }
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "发起回退失败");
  } finally {
    returnSubmitting.value = false;
  }
}

// ---------- 分账接收方 ----------
const receiverMerchantId = ref("");
const receiverFilters = reactive({ channelType: "", status: "" });
const receiverRows = ref<ProfitSharingReceiverVO[]>([]);
const receiverLoading = ref(false);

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
    ElMessage.error(error instanceof Error ? error.message : "加载分账接收方失败");
  } finally {
    receiverLoading.value = false;
  }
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
      ElMessage.success("分账接收方已创建");
    } else {
      await updateProfitSharingReceiver(editingReceiverId.value, body);
      ElMessage.success("分账接收方已保存");
    }
    receiverDialogVisible.value = false;
    await loadReceivers();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存分账接收方失败");
  } finally {
    receiverSubmitting.value = false;
  }
}

async function onToggleReceiver(row: ProfitSharingReceiverVO): Promise<void> {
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
  try {
    if (enable) {
      await enableProfitSharingReceiver(row.id);
    } else {
      await disableProfitSharingReceiver(row.id);
    }
    ElMessage.success(`已${enable ? "启用" : "停用"}`);
    await loadReceivers();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : `${enable ? "启用" : "停用"}失败`);
  }
}

async function onDeleteReceiver(row: ProfitSharingReceiverVO): Promise<void> {
  try {
    await ElMessageBox.confirm(
      `确认删除分账接收方「${row.name}」？删除后不可恢复。`,
      "删除分账接收方",
      { type: "warning" },
    );
  } catch {
    return; // 用户取消
  }
  try {
    const ok = await deleteProfitSharingReceiver(row.id);
    if (ok) {
      ElMessage.success("分账接收方已删除");
    } else {
      ElMessage.warning("后端未确认删除成功，请刷新确认");
    }
    await loadReceivers();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "删除分账接收方失败");
  }
}

function onTabChange(name: string | number): void {
  if (name === "receivers" && receiverRows.value.length === 0 && canLoadReceivers.value) {
    void loadReceivers();
  }
}

onMounted(() => {
  void loadOrders(1);
});
</script>

<template>
  <div class="pay-page">
    <header class="pay-hero">
      <div class="pay-hero__copy">
        <p class="pay-hero__eyebrow">Payment operations</p>
        <h1 class="pay-hero__title">分账管理</h1>
        <p class="pay-hero__description">串联分账订单、接收方与回退记录；金额约束和渠道状态以服务端处理为准。</p>
      </div>
      <div class="pay-hero__aside"><span class="pay-hero__mark">PS</span><span>分账案卷</span></div>
    </header>
    <PaymentSummary v-if="activeTab === 'orders'" scope="当前分账查询 · 金额与状态计数仅统计本页" :loading="orderLoading" :items="[
      { label: '匹配分账单', value: orderTotal, unit: '单' },
      { label: '本页分账金额', value: sumDecimalStrings(orderRows.map((row: ProfitSharingOrderVO) => row.sharingAmount)), unit: '元', tone: 'brand' },
      { label: '本页已成功', value: orderRows.filter((row: ProfitSharingOrderVO) => row.status === 'SUCCEEDED').length, unit: '单', tone: 'success' },
      { label: '本页失败', value: orderRows.filter((row: ProfitSharingOrderVO) => row.status === 'FAILED').length, unit: '单', tone: 'danger' },
    ]" />
    <div class="pay-card">
      <el-tabs v-model="activeTab" @tab-change="onTabChange">
        <!-- 分账订单 -->
        <el-tab-pane label="分账订单" name="orders">
          <nav class="pay-queue" aria-label="分账状态快捷筛选">
            <button type="button" :aria-pressed="!orderFilters.status" @click="orderFilters.status = ''; loadOrders(1)">全部分账单</button>
            <button v-for="state in PROFIT_SHARING_ORDER_STATUSES" :key="state.value" type="button" :aria-pressed="orderFilters.status === state.value" @click="orderFilters.status = state.value; loadOrders(1)">{{ state.label }}</button>
          </nav>
          <el-form inline :model="orderFilters" @submit.prevent>
            <el-form-item label="商户ID">
              <el-input
                v-model="orderFilters.merchantId"
                placeholder="商户ID"
                clearable
                style="width: 130px"
                @keyup.enter="loadOrders(1)"
              />
            </el-form-item>
            <el-form-item label="分账单号">
              <el-input
                v-model="orderFilters.sharingOrderNo"
                placeholder="分账单号"
                clearable
                style="width: 190px"
                @keyup.enter="loadOrders(1)"
              />
            </el-form-item>
            <el-form-item label="订单号">
              <el-input
                v-model="orderFilters.orderNo"
                placeholder="订单号"
                clearable
                style="width: 190px"
                @keyup.enter="loadOrders(1)"
              />
            </el-form-item>
            <el-form-item label="状态">
              <el-select v-model="orderFilters.status" placeholder="全部" clearable style="width: 140px">
                <el-option
                  v-for="item in PROFIT_SHARING_ORDER_STATUSES"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
            </el-form-item>
            <div class="pay-filter-actions">
              <el-button type="primary" :loading="orderLoading" @click="loadOrders(1)">查询</el-button>
              <el-button @click="resetOrderFilters">重置</el-button>
            </div>
          </el-form>

          <div class="pay-toolbar">
            <span class="pay-toolbar-title">分账订单</span>
            <span class="pay-toolbar-tip">共 {{ orderTotal }} 条</span>
          </div>
          <el-table v-loading="orderLoading" :data="orderRows" class="pay-table" border stripe>
            <el-table-column label="分账单号" min-width="200" show-overflow-tooltip>
              <template #default="{ row }">
                <span class="pay-no">{{ row.sharingOrderNo }}</span>
              </template>
            </el-table-column>
            <el-table-column label="订单号" min-width="190" show-overflow-tooltip>
              <template #default="{ row }">
                <span class="pay-no">{{ row.orderNo ?? "-" }}</span>
              </template>
            </el-table-column>
            <el-table-column label="商户" width="90">
              <template #default="{ row }">{{ row.merchantId }}</template>
            </el-table-column>
            <el-table-column label="渠道" width="100">
              <template #default="{ row }">{{ row.channelType ?? "-" }}</template>
            </el-table-column>
            <el-table-column label="订单金额" width="120" align="right">
              <template #default="{ row }">
                <span class="pay-amount">{{ fmtAmount(row.totalAmount) }}</span>
              </template>
            </el-table-column>
            <el-table-column label="分账金额" width="120" align="right">
              <template #default="{ row }">
                <span class="pay-amount pay-amount--in">{{ fmtAmount(row.sharingAmount) }}</span>
              </template>
            </el-table-column>
            <el-table-column label="状态" width="110">
              <template #default="{ row }">
                <el-tag :type="PROFIT_SHARING_ORDER_STATUS_TAG[row.status] ?? 'info'" size="small">
                  {{ row.statusDesc ?? enumLabel(PROFIT_SHARING_ORDER_STATUSES, row.status) }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="失败原因" min-width="180" show-overflow-tooltip>
              <template #default="{ row }">{{ row.failReason ?? "-" }}</template>
            </el-table-column>
            <el-table-column label="完成时间" width="170">
              <template #default="{ row }">{{ fmtTime(row.finishAt) }}</template>
            </el-table-column>
            <el-table-column label="创建时间" width="170">
              <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
            </el-table-column>
            <el-table-column label="操作" width="150" fixed="right">
              <template #default="{ row }">
                <el-button link type="primary" @click="openDetail(row)">详情</el-button>
                <el-button link type="primary" @click="openReturn(row)">回退</el-button>
              </template>
            </el-table-column>
            <template #empty>
              <div class="pay-empty">暂无分账订单</div>
            </template>
          </el-table>
          <div class="pay-pagination">
            <el-pagination
              v-model:current-page="orderPageNo"
              v-model:page-size="orderPageSize"
              :total="orderTotal"
              :page-sizes="[10, 20, 50]"
              layout="total, sizes, prev, pager, next, jumper"
              background
              @current-change="(p: number) => loadOrders(p)"
              @size-change="(s: number) => { orderPageSize = s; loadOrders(1); }"
            />
          </div>
        </el-tab-pane>

        <!-- 分账接收方 -->
        <el-tab-pane label="分账接收方" name="receivers">
          <el-form inline @submit.prevent>
            <el-form-item label="商户ID" required>
              <el-input
                v-model="receiverMerchantId"
                placeholder="商户ID（必填）"
                clearable
                style="width: 150px"
                @keyup.enter="loadReceivers"
              />
            </el-form-item>
            <el-form-item label="渠道">
              <el-select v-model="receiverFilters.channelType" placeholder="全部" clearable style="width: 140px">
                <el-option
                  v-for="item in CHANNEL_TYPES"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
            </el-form-item>
            <el-form-item label="状态">
              <el-select v-model="receiverFilters.status" placeholder="全部" clearable style="width: 140px">
                <el-option
                  v-for="item in PROFIT_SHARING_RECEIVER_STATUSES"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
            </el-form-item>
            <div class="pay-filter-actions">
              <el-button type="primary" :loading="receiverLoading" @click="loadReceivers">查询</el-button>
              <el-button @click="resetReceiverFilters">重置</el-button>
              <el-button type="primary" plain @click="openCreateReceiver">新增接收方</el-button>
            </div>
          </el-form>

          <div class="pay-toolbar">
            <span class="pay-toolbar-title">分账接收方</span>
            <span class="pay-toolbar-tip">
              {{ canLoadReceivers ? `共 ${receiverRows.length} 项（后端不分页）` : "填写商户ID后查询" }}
            </span>
          </div>
          <el-table v-loading="receiverLoading" :data="receiverRows" class="pay-table" border stripe>
            <el-table-column prop="name" label="接收方名称" min-width="160" show-overflow-tooltip />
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
              <template #default="{ row }">{{ row.ratio ? `${row.ratio}%` : "-" }}</template>
            </el-table-column>
            <el-table-column label="状态" width="100">
              <template #default="{ row }">
                <el-tag :type="ENABLED_STATUS_TAG[row.status] ?? 'info'" size="small">
                  {{ row.statusDesc ?? enumLabel(PROFIT_SHARING_RECEIVER_STATUSES, row.status) }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="备注" min-width="160" show-overflow-tooltip>
              <template #default="{ row }">{{ row.remark ?? "-" }}</template>
            </el-table-column>
            <el-table-column label="创建时间" width="170">
              <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
            </el-table-column>
            <el-table-column label="操作" width="220" fixed="right">
              <template #default="{ row }">
                <el-button link type="primary" @click="openEditReceiver(row)">编辑</el-button>
                <el-button link type="primary" @click="onToggleReceiver(row)">
                  {{ row.status === "ENABLED" ? "停用" : "启用" }}
                </el-button>
                <el-button link type="danger" @click="onDeleteReceiver(row)">删除</el-button>
              </template>
            </el-table-column>
            <template #empty>
              <div class="pay-empty">
                {{ canLoadReceivers ? "该商户暂无分账接收方" : "填写商户ID后查询" }}
              </div>
            </template>
          </el-table>
        </el-tab-pane>
      </el-tabs>
    </div>

    <!-- 分账订单详情 -->
    <el-drawer v-model="detailVisible" title="分账订单详情" size="820px" class="pay-drawer" destroy-on-close>
      <div v-loading="detailLoading">
        <el-descriptions v-if="detail" :column="2" border size="small" class="pay-desc">
          <el-descriptions-item label="分账单号" :span="2">
            {{ detail.sharingOrderNo }}
          </el-descriptions-item>
          <el-descriptions-item label="订单号">{{ detail.orderNo ?? "-" }}</el-descriptions-item>
          <el-descriptions-item label="第三方单号">{{ detail.thirdPartyOrderNo ?? "-" }}</el-descriptions-item>
          <el-descriptions-item label="商户ID">{{ detail.merchantId }}</el-descriptions-item>
          <el-descriptions-item label="渠道">{{ detail.channelType ?? "-" }}</el-descriptions-item>
          <el-descriptions-item label="订单金额">{{ fmtAmount(detail.totalAmount) }}</el-descriptions-item>
          <el-descriptions-item label="分账金额">{{ fmtAmount(detail.sharingAmount) }}</el-descriptions-item>
          <el-descriptions-item label="状态">
            <el-tag :type="PROFIT_SHARING_ORDER_STATUS_TAG[detail.status] ?? 'info'" size="small">
              {{ detail.statusDesc ?? enumLabel(PROFIT_SHARING_ORDER_STATUSES, detail.status) }}
            </el-tag>
          </el-descriptions-item>
          <el-descriptions-item label="渠道分账单号">{{ detail.channelOrderNo ?? "-" }}</el-descriptions-item>
          <el-descriptions-item label="失败原因" :span="2">{{ detail.failReason ?? "-" }}</el-descriptions-item>
          <el-descriptions-item label="接收方明细" :span="2">
            <pre class="pay-payload">{{ detail.receivers || "（无接收方明细）" }}</pre>
          </el-descriptions-item>
          <el-descriptions-item label="完成时间">{{ fmtTime(detail.finishAt) }}</el-descriptions-item>
          <el-descriptions-item label="创建时间">{{ fmtTime(detail.createdAt) }}</el-descriptions-item>
          <el-descriptions-item label="备注" :span="2">{{ detail.remark ?? "-" }}</el-descriptions-item>
        </el-descriptions>

        <div class="pay-toolbar" style="margin-top: 16px">
          <span class="pay-toolbar-title">回退记录</span>
          <span class="pay-toolbar-tip">共 {{ detailReturns.length }} 条</span>
        </div>
        <el-table :data="detailReturns" class="pay-table" border stripe size="small">
          <el-table-column label="回退单号" min-width="180" show-overflow-tooltip>
            <template #default="{ row }">
              <span class="pay-no">{{ row.returnNo ?? "-" }}</span>
            </template>
          </el-table-column>
          <el-table-column label="金额" width="120" align="right">
            <template #default="{ row }">{{ fmtAmount(row.amount) }}</template>
          </el-table-column>
          <el-table-column label="接收方账号" min-width="170" show-overflow-tooltip>
            <template #default="{ row }">{{ row.receiverAccount ?? "-" }}</template>
          </el-table-column>
          <el-table-column label="状态" width="110">
            <template #default="{ row }">
              <el-tag :type="PROFIT_SHARING_RETURN_STATUS_TAG[row.status] ?? 'info'" size="small">
                {{ row.statusDesc ?? enumLabel(PROFIT_SHARING_ORDER_STATUSES, row.status) }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="失败原因" min-width="160" show-overflow-tooltip>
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
        <el-button @click="detailVisible = false">关闭</el-button>
      </template>
    </el-drawer>

    <!-- 发起回退 -->
    <el-dialog v-model="returnVisible" title="发起分账回退" width="560px" destroy-on-close>
      <el-descriptions v-if="returnTarget" :column="2" border size="small" class="pay-desc">
        <el-descriptions-item label="分账单号" :span="2">
          {{ returnTarget.sharingOrderNo }}
        </el-descriptions-item>
        <el-descriptions-item label="分账金额">{{ fmtAmount(returnTarget.sharingAmount) }}</el-descriptions-item>
        <el-descriptions-item label="状态">
          {{ returnTarget.statusDesc ?? enumLabel(PROFIT_SHARING_ORDER_STATUSES, returnTarget.status) }}
        </el-descriptions-item>
      </el-descriptions>
      <el-form label-width="110px" style="margin-top: 12px">
        <el-form-item label="接收方账号" required>
          <el-input v-model="returnForm.receiverAccount" placeholder="回退目标接收方账号" style="width: 300px" />
        </el-form-item>
        <el-form-item label="回退金额" required>
          <el-input v-model="returnForm.amount" placeholder="如 1.00" style="width: 200px" />
        </el-form-item>
        <el-form-item label="回退原因">
          <el-input v-model="returnForm.reason" type="textarea" :rows="2" placeholder="回退原因" />
        </el-form-item>
      </el-form>
      <div class="pay-form-tip">
        回退由后端向渠道发起，结果以回退记录状态为准；金额不得超过已分账金额。
      </div>
      <template #footer>
        <el-button @click="returnVisible = false">取消</el-button>
        <el-button type="primary" :loading="returnSubmitting" @click="submitReturn">确认回退</el-button>
      </template>
    </el-dialog>

    <!-- 接收方新建/编辑 -->
    <el-dialog
      v-model="receiverDialogVisible"
      :title="editingReceiverId == null ? '新增分账接收方' : '编辑分账接收方'"
      width="600px"
      destroy-on-close
    >
      <el-form label-width="110px">
        <el-form-item label="商户ID" required>
          <el-input v-model="receiverForm.merchantId" placeholder="商户ID" style="width: 220px" />
        </el-form-item>
        <el-form-item label="渠道类型" required>
          <el-select v-model="receiverForm.channelType" style="width: 220px">
            <el-option
              v-for="item in CHANNEL_TYPES"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="接收方名称" required>
          <el-input v-model="receiverForm.name" placeholder="接收方名称" style="width: 300px" />
        </el-form-item>
        <el-form-item label="接收方账号" required>
          <el-input v-model="receiverForm.account" placeholder="账号（商户号 / openid / 登录账号）" style="width: 300px" />
        </el-form-item>
        <el-form-item label="账号类型" required>
          <el-select v-model="receiverForm.type" style="width: 220px">
            <el-option
              v-for="item in PROFIT_SHARING_ACCOUNT_TYPES"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="与商户关系">
          <el-select v-model="receiverForm.relationType" placeholder="请选择" clearable style="width: 220px">
            <el-option
              v-for="item in PROFIT_SHARING_RELATION_TYPES"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="分账比例">
          <el-input v-model="receiverForm.ratio" placeholder="0~100，留空表示不限" style="width: 220px" />
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="receiverForm.remark" type="textarea" :rows="2" style="width: 300px" />
        </el-form-item>
      </el-form>
      <div class="pay-form-tip">
        同商户同渠道同账号会被后端判重拒绝；比例需在 0~100 之间。
      </div>
      <template #footer>
        <el-button @click="receiverDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="receiverSubmitting" @click="submitReceiver">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>
