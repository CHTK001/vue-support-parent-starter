<!--
  交易流水页。

  <p>真实对接 /api/transaction/page（pageNum/pageSize 命名；status 为 Integer，
  0=失败 1=成功 2=处理中；transactionType 为 PAY/REFUND）。只读页面。</p>
-->
<script setup lang="ts">
import { ElMessage } from "element-plus";
import { onMounted, reactive, ref } from "vue";
import {
  type PageQuery,
  type TransactionRecord,
  fetchTransactionPage,
} from "../api/paymentApi";
import {
  CHANNEL_TYPE_TAG,
  TRANSACTION_STATUSES,
  TRANSACTION_STATUS_TAG,
  TRANSACTION_TYPES,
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
});
const rows = ref<TransactionRecord[]>([]);
const total = ref(0);
const pageNum = ref(1);
const pageSize = ref(10);
const loading = ref(false);

async function load(page = pageNum.value): Promise<void> {
  loading.value = true;
  try {
    const query: PageQuery & Record<string, unknown> = {
      pageNum: page,
      pageSize: pageSize.value,
    };
    if (filters.merchantId) query.merchantId = Number(filters.merchantId);
    if (filters.orderNo.trim()) query.orderNo = filters.orderNo.trim();
    if (filters.transactionType) query.transactionType = filters.transactionType;
    if (filters.status !== "" && filters.status !== null && filters.status !== undefined) {
      query.status = Number(filters.status);
    }
    const result = await fetchTransactionPage(query);
    rows.value = result.data ?? [];
    total.value = result.total ?? 0;
    pageNum.value = page;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载交易流水失败");
  } finally {
    loading.value = false;
  }
}

function resetFilters(): void {
  filters.merchantId = "";
  filters.orderNo = "";
  filters.transactionType = "";
  filters.status = "";
  void load(1);
}

function statusTag(status: number | null): TagType {
  if (status === null || status === undefined) return "info";
  return TRANSACTION_STATUS_TAG[status] ?? "info";
}

onMounted(() => {
  void load(1);
});
</script>

<template>
  <div class="pay-page">
    <div class="pay-filter">
      <el-form inline :model="filters" @submit.prevent>
        <el-form-item label="商户ID">
          <el-input
            v-model="filters.merchantId"
            placeholder="商户ID"
            clearable
            style="width: 140px"
            @keyup.enter="load(1)"
          />
        </el-form-item>
        <el-form-item label="订单号">
          <el-input
            v-model="filters.orderNo"
            placeholder="订单号"
            clearable
            style="width: 220px"
            @keyup.enter="load(1)"
          />
        </el-form-item>
        <el-form-item label="交易类型">
          <el-select v-model="filters.transactionType" placeholder="全部" clearable style="width: 140px">
            <el-option
              v-for="t in TRANSACTION_TYPES"
              :key="t.value"
              :label="t.label"
              :value="t.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="状态">
          <el-select v-model="filters.status" placeholder="全部" clearable style="width: 140px">
            <el-option
              v-for="s in TRANSACTION_STATUSES"
              :key="s.value"
              :label="s.label"
              :value="s.value"
            />
          </el-select>
        </el-form-item>
        <div class="pay-filter-actions">
          <el-button type="primary" :loading="loading" @click="load(1)">查询</el-button>
          <el-button @click="resetFilters">重置</el-button>
        </div>
      </el-form>
    </div>

    <div class="pay-card">
      <div class="pay-toolbar">
        <span class="pay-toolbar-title">交易流水</span>
        <span class="pay-toolbar-tip">共 {{ total }} 条</span>
      </div>
      <el-table v-loading="loading" :data="rows" class="pay-table" border stripe>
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
            <el-tag v-if="row.channelType" :type="CHANNEL_TYPE_TAG[row.channelType] ?? 'info'" size="small">
              {{ row.channelType }}
            </el-tag>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="100">
          <template #default="{ row }">
            <el-tag :type="statusTag(row.status)" size="small">
              {{ enumLabel(TRANSACTION_STATUSES, row.status) }}
            </el-tag>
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
        <template #empty>
          <div class="pay-empty">暂无交易流水</div>
        </template>
      </el-table>
      <div class="pay-pagination">
        <el-pagination
          v-model:current-page="pageNum"
          v-model:page-size="pageSize"
          :total="total"
          :page-sizes="[10, 20, 50]"
          layout="total, sizes, prev, pager, next, jumper"
          background
          @current-change="(p: number) => load(p)"
          @size-change="(s: number) => { pageSize = s; load(1); }"
        />
      </div>
    </div>
  </div>
</template>
