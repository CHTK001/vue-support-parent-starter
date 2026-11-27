<!--
  交易流水页。

  <p>真实对接 /api/transaction/page（pageNum/pageSize 命名；status 为 Integer，
  0=失败 1=成功 2=处理中；transactionType 为 PAY/REFUND）。只读页面。</p>
-->
<script setup lang="ts">
import { ElMessage } from "element-plus";
import { computed, reactive, ref } from "vue";
import ReButton from "@repo/ui/re-button";
import ReDrawer from "@repo/ui/re-drawer";
import ReTable, { type RePageResult, type ReTableLoadParams } from "@repo/ui/re-table";
import PaymentSummary from "../components/PaymentSummary.vue";
import { ReFormItem, ReOption, ReDescriptions, ReDescriptionsItem } from "@repo/ui/re-kit";
import ReTag from "@repo/ui/re-tag";
import {
  type PageQuery,
  type TransactionRecord,
  fetchTransactionDetail,
  fetchTransactionPage,
} from "../api/paymentApi";
import {
  CHANNEL_TYPE_TAG,
  TRANSACTION_STATUSES,
  TRANSACTION_STATUS_TAG,
  TRANSACTION_TYPES,
  sumDecimalStrings,
  type TagType,
  enumLabel,
  fmtAmount,
  fmtTime,
} from "./payCommon";

const filters = reactive({
  merchantId: "",
  orderNo: "",
  transactionType: "",
  status: "" as string | number,
  keyword: "",
});
const rows = ref<TransactionRecord[]>([]);
const total = ref(0);
const pageNum = ref(1);
const pageSize = ref(10);
const loading = ref(false);
const transactionTable = ref<{ goto: (page?: number, size?: number) => Promise<void> } | null>(null);

/**
 * 关键词过滤：后端 /transaction/page 无时间区间与关键词参数（只有 merchantId/orderNo/
 * transactionType/status），单号类关键字在本页内过滤，界面标注「本页」。
 */
const displayRows = computed<TransactionRecord[]>(() => {
  const kw = filters.keyword.trim().toLowerCase();
  if (!kw) return rows.value;
  return rows.value.filter((row) =>
    [row.transactionNo, row.orderNo ?? "", row.thirdPartyTransactionNo ?? "", String(row.merchantId)]
      .join(" ")
      .toLowerCase()
      .includes(kw),
  );
});

const pageSummary = computed(() => {
  const sum = (type: string) => sumDecimalStrings(displayRows.value.filter((row) => row.transactionType === type).map((row) => row.amount));
  return { pay: sum("PAY"), refund: sum("REFUND"), count: displayRows.value.length };
});

async function loadPage({ page, pageSize: size }: ReTableLoadParams): Promise<RePageResult<TransactionRecord>> {
  loading.value = true;
  try {
    const query: PageQuery & Record<string, unknown> = {
      pageNum: page,
      pageSize: size,
    };
    if (filters.merchantId) query.merchantId = Number(filters.merchantId);
    if (filters.orderNo.trim()) query.orderNo = filters.orderNo.trim();
    if (filters.transactionType) query.transactionType = filters.transactionType;
    if (filters.status !== "" && filters.status !== null && filters.status !== undefined) {
      query.status = Number(filters.status);
    }
    const result = await fetchTransactionPage(query);
    rows.value = result.data ?? [];
    return { data: displayRows.value, total: result.total ?? 0 };
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载交易流水失败");
    return { data: [], total: 0 };
  } finally {
    loading.value = false;
  }
}

function onRowsLoaded(result: RePageResult<TransactionRecord>): void {
  total.value = result.total ?? 0;
}

async function load(page = pageNum.value): Promise<void> {
  await transactionTable.value?.goto(page, pageSize.value);
}

function resetFilters(): void {
  filters.merchantId = "";
  filters.orderNo = "";
  filters.transactionType = "";
  filters.status = "";
  filters.keyword = "";
  void load(1);
}

// ---------- 详情 ----------
const detailVisible = ref(false);
const detailLoading = ref(false);
const detail = ref<TransactionRecord | null>(null);

async function openDetail(row: TransactionRecord): Promise<void> {
  detail.value = row;
  detailVisible.value = true;
  detailLoading.value = true;
  try {
    detail.value = await fetchTransactionDetail(row.id);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载流水详情失败");
  } finally {
    detailLoading.value = false;
  }
}

function statusTag(status: number | null): TagType {
  if (status === null || status === undefined) return "info";
  return TRANSACTION_STATUS_TAG[status] ?? "info";
}

</script>

<template>
  <div class="pay-page">
    <PaymentSummary scope="当前页可见流水 · 含所有状态，非结算净额" :loading="loading" :items="[
      { label: '可见流水', value: pageSummary.count, unit: '笔' },
      { label: '支付记录金额', value: pageSummary.pay, unit: '元', tone: 'brand' },
      { label: '退款记录金额', value: pageSummary.refund, unit: '元' },
      { label: '查询匹配总数', value: total, unit: '笔' },
    ]" />
    <div class="pay-filter">
      <nav class="pay-queue" aria-label="交易状态快捷筛选">
        <button type="button" :aria-pressed="filters.status === ''" @click="filters.status = ''; load(1)">全部状态</button>
        <button v-for="s in TRANSACTION_STATUSES" :key="s.value" type="button" :aria-pressed="filters.status === s.value" @click="filters.status = s.value; load(1)">{{ s.label }}</button>
      </nav>
      <el-form inline :model="filters" @submit.prevent>
        <ReFormItem label="商户ID">
          <el-input
            v-model="filters.merchantId"
            placeholder="商户ID"
            clearable
            style="width: 140px"
            @keyup.enter="load(1)"
          />
        </ReFormItem>
        <ReFormItem label="订单号">
          <el-input
            v-model="filters.orderNo"
            placeholder="订单号"
            clearable
            style="width: 220px"
            @keyup.enter="load(1)"
          />
        </ReFormItem>
        <ReFormItem label="交易类型">
          <el-select v-model="filters.transactionType" placeholder="全部" clearable style="width: 140px">
            <ReOption
              v-for="t in TRANSACTION_TYPES"
              :key="t.value"
              :label="t.label"
              :value="t.value"
            />
          </el-select>
        </ReFormItem>
        <ReFormItem label="状态">
          <el-select v-model="filters.status" placeholder="全部" clearable style="width: 140px">
            <ReOption
              v-for="s in TRANSACTION_STATUSES"
              :key="s.value"
              :label="s.label"
              :value="s.value"
            />
          </el-select>
        </ReFormItem>
        <ReFormItem label="关键词">
          <el-input
            v-model="filters.keyword"
            placeholder="流水号 / 订单号 / 第三方交易号"
            clearable
            style="width: 240px"
            @input="load(pageNum)"
          />
        </ReFormItem>
        <div class="pay-filter-actions">
          <ReButton type="primary" :loading="loading" @click="load(1)">查询</ReButton>
          <ReButton @click="resetFilters">重置</ReButton>
        </div>
        <div class="pay-form-tip" style="width: 100%">
          后端分页不支持时间区间；关键词在本页内过滤。本页 {{ pageSummary.count }} 条：支付合计
          {{ pageSummary.pay }} 元，退款合计 {{ pageSummary.refund }} 元。
        </div>
      </el-form>
    </div>

    <div class="pay-card">
      <div class="pay-toolbar">
        <span class="pay-toolbar-title">交易流水</span>
        <span class="pay-toolbar-tip">共 {{ total }} 条</span>
      </div>
      <ReTable
        ref="transactionTable"
        :loader="loadPage"
        :loading="loading"
        v-model:page="pageNum"
        v-model:page-size="pageSize"
        :page-sizes="[10, 20, 50]"
        engine="element"
        class="pay-table"
        :toolbar="false"
        :layout-table="{ fill: false, minHeight: 0 }"
        :config="{ selection: { enable: false } }"
        @load="onRowsLoaded"
      >
        <el-table-column label="交易流水号" min-width="200" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="pay-no">{{ row.transactionNo }}</span>
          </template>
        </el-table-column>
        <el-table-column label="交易类型" width="100">
          <template #default="{ row }">
            {{ row.transactionType === "REFUND" ? "退款" : row.transactionType === "PAY" ? "支付" : (row.transactionType ?? "-") }}
          </template>
        </el-table-column>
        <el-table-column label="金额" width="120" align="right">
          <template #default="{ row }">
            <span class="pay-amount" :class="row.transactionType === 'REFUND' ? 'pay-amount--out' : 'pay-amount--in'">
              {{ fmtAmount(row.amount) }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="渠道" width="110">
          <template #default="{ row }">
            <ReTag v-if="row.channelType" :type="CHANNEL_TYPE_TAG[row.channelType] ?? 'info'" size="small">
              {{ row.channelType }}
            </ReTag>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="100">
          <template #default="{ row }">
            <ReTag :type="statusTag(row.status)" size="small">
              {{ enumLabel(TRANSACTION_STATUSES, row.status) }}
            </ReTag>
          </template>
        </el-table-column>
        <el-table-column label="订单号" min-width="200" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="pay-no">{{ row.orderNo ?? "-" }}</span>
          </template>
        </el-table-column>
        <el-table-column label="第三方交易号" min-width="180" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="pay-no">{{ row.thirdPartyTransactionNo ?? "-" }}</span>
          </template>
        </el-table-column>
        <el-table-column label="商户ID" width="90" align="center">
          <template #default="{ row }">{{ row.merchantId }}</template>
        </el-table-column>
        <el-table-column label="时间" width="170">
          <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="90" fixed="right">
          <template #default="{ row }">
            <ReButton layout="square" icon="View" tip="详情" @click="openDetail(row)" />
          </template>
        </el-table-column>
        <template #empty>
          <div class="pay-empty">暂无交易流水</div>
        </template>
      </ReTable>
    </div>

    <!-- 流水详情对话框 -->
    <ReDrawer v-model="detailVisible" title="交易流水详情" size="760px" class="pay-drawer" destroy-on-close close-only>
      <div v-loading="detailLoading" class="pay-detail">
        <ReDescriptions v-if="detail" :column="2" border size="small">
          <ReDescriptionsItem label="流水号">{{ detail.transactionNo }}</ReDescriptionsItem>
          <ReDescriptionsItem label="订单号">{{ detail.orderNo ?? "-" }}</ReDescriptionsItem>
          <ReDescriptionsItem label="交易类型">
            {{ detail.transactionType === "REFUND" ? "退款" : detail.transactionType === "PAY" ? "支付" : (detail.transactionType ?? "-") }}
          </ReDescriptionsItem>
          <ReDescriptionsItem label="状态">
            <ReTag :type="statusTag(detail.status)" size="small">
              {{ enumLabel(TRANSACTION_STATUSES, detail.status) }}
            </ReTag>
          </ReDescriptionsItem>
          <ReDescriptionsItem label="金额">
            <span class="pay-amount" :class="detail.transactionType === 'REFUND' ? 'pay-amount--out' : 'pay-amount--in'">
              {{ fmtAmount(detail.amount) }}
            </span>
          </ReDescriptionsItem>
          <ReDescriptionsItem label="渠道">
            <ReTag v-if="detail.channelType" :type="CHANNEL_TYPE_TAG[detail.channelType] ?? 'info'" size="small">
              {{ detail.channelType }}
            </ReTag>
            <span v-else>-</span>
          </ReDescriptionsItem>
          <ReDescriptionsItem label="商户ID">{{ detail.merchantId }}</ReDescriptionsItem>
          <ReDescriptionsItem label="渠道ID">{{ detail.channelId ?? "-" }}</ReDescriptionsItem>
          <ReDescriptionsItem label="第三方交易号" :span="2">
            {{ detail.thirdPartyTransactionNo ?? "-" }}
          </ReDescriptionsItem>
          <ReDescriptionsItem label="发生时间">{{ fmtTime(detail.createdAt) }}</ReDescriptionsItem>
          <ReDescriptionsItem label="备注">{{ detail.remark ?? "-" }}</ReDescriptionsItem>
          <ReDescriptionsItem label="请求报文" :span="2">
            <pre class="pay-payload">{{ detail.requestPayload ?? "-" }}</pre>
          </ReDescriptionsItem>
          <ReDescriptionsItem label="响应报文" :span="2">
            <pre class="pay-payload">{{ detail.responsePayload ?? "-" }}</pre>
          </ReDescriptionsItem>
        </ReDescriptions>
        <div v-else class="pay-empty">暂无详情</div>
      </div>
      <template #footer>
        <ReButton @click="detailVisible = false">关闭</ReButton>
      </template>
    </ReDrawer>
  </div>
</template>
