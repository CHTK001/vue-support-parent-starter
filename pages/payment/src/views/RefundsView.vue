<!--
  退款管理页。

  <p>真实对接 /api/refund/page（pageNum/pageSize）与 PUT /api/refund/{id}/success|fail。
  标记成功/失败走表单确认，写入后刷新列表。</p>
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
  REFUND_STATUSES,
  type RefundOrderVO,
  type RefundOperateDTO,
  fetchRefundDetail,
  fetchRefundPage,
  operateRefund,
} from "../api/paymentApi";
import { REFUND_STATUS_TAG, type TagType, fmtAmount, fmtTime, sumDecimalStrings } from "./payCommon";
import { ReFormItem, ReOption, ReDescriptions, ReDescriptionsItem } from "@repo/ui/re-kit";
import ReTag from "@repo/ui/re-tag";

const filters = reactive({
  merchantId: "",
  orderNo: "",
  refundNo: "",
  status: "",
});
const rows = ref<RefundOrderVO[]>([]);
const total = ref(0);
const pageNum = ref(1);
const pageSize = ref(10);
const loading = ref(false);
const refundTable = ref<{ goto: (page?: number, size?: number) => Promise<void> } | null>(null);

async function loadPage({ page, pageSize: size }: ReTableLoadParams): Promise<RePageResult<RefundOrderVO>> {
  loading.value = true;
  try {
    const result = await fetchRefundPage({
      pageNum: page,
      pageSize: size,
      merchantId: filters.merchantId ? Number(filters.merchantId) : undefined,
      orderNo: filters.orderNo.trim() || undefined,
      refundNo: filters.refundNo.trim() || undefined,
      status: filters.status || undefined,
    });
    return { data: result.data ?? [], total: result.total ?? 0 };
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载退款单失败");
    return { data: [], total: 0 };
  } finally {
    loading.value = false;
  }
}

function onRowsLoaded(result: RePageResult<RefundOrderVO>): void {
  rows.value = result.data ?? result.records ?? [];
  total.value = result.total ?? 0;
}

async function load(page = pageNum.value): Promise<void> {
  await refundTable.value?.goto(page, pageSize.value);
}

function resetFilters(): void {
  filters.merchantId = "";
  filters.orderNo = "";
  filters.refundNo = "";
  filters.status = "";
  void load(1);
}

// ---------- 退款单操作 ----------
const opVisible = ref(false);
const opAction = ref<"success" | "fail">("success");
const opRow = ref<RefundOrderVO | null>(null);
const opSubmitting = ref(false);
const opForm = reactive({
  operator: "admin",
  remark: "",
  refundAmount: "",
  thirdPartyRefundNo: "",
});

function openOperate(action: "success" | "fail", row: RefundOrderVO): void {
  opAction.value = action;
  opRow.value = row;
  opForm.operator = "admin";
  opForm.remark = "";
  // 退款金额取自退款单本身，只读展示：金额在申请时已锁定，
  // 由列表侧临时改写会与真实资金流水不符（后端 refundFail 只用 remark 作为失败原因）。
  opForm.refundAmount = row.refundAmount == null ? "" : String(row.refundAmount);
  opForm.thirdPartyRefundNo = row.thirdPartyRefundNo ?? "";
  opVisible.value = true;
}

async function submitOperate(): Promise<void> {
  const row = opRow.value;
  if (!row) return;
  if (opAction.value === "fail" && !opForm.remark.trim()) {
    ElMessage.warning("请填写退款失败原因");
    return;
  }
  const body: RefundOperateDTO = {
    operator: opForm.operator || undefined,
    remark: opForm.remark.trim() || undefined,
    refundAmount: opForm.refundAmount || undefined,
    thirdPartyRefundNo: opForm.thirdPartyRefundNo || undefined,
  };
  opSubmitting.value = true;
  try {
    await operateRefund(row.id, opAction.value, body);
    ElMessage.success(opAction.value === "success" ? "已标记退款成功" : "已标记退款失败");
    opVisible.value = false;
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "操作失败");
  } finally {
    opSubmitting.value = false;
  }
}

// ---------- 详情 ----------
const detailVisible = ref(false);
const detailLoading = ref(false);
const detail = ref<RefundOrderVO | null>(null);

async function openDetail(row: RefundOrderVO): Promise<void> {
  detail.value = row;
  detailVisible.value = true;
  detailLoading.value = true;
  try {
    detail.value = await fetchRefundDetail(row.id);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载退款单详情失败");
  } finally {
    detailLoading.value = false;
  }
}

function statusTag(status: string): TagType {
  return REFUND_STATUS_TAG[status] ?? "info";
}

</script>

<template>
  <div class="pay-page">
    <PaymentSummary scope="当前查询 · 退款金额仅汇总本页" :loading="loading" :items="[
      { label: '匹配退款单', value: total, unit: '笔' },
      { label: '本页退款金额', value: sumDecimalStrings(rows.map((row: RefundOrderVO) => row.refundAmount)), unit: '元', tone: 'brand' },
      { label: '本页处理中', value: rows.filter((row: RefundOrderVO) => row.status === 'PROCESSING').length, unit: '笔' },
      { label: '本页失败', value: rows.filter((row: RefundOrderVO) => row.status === 'FAILED').length, unit: '笔', tone: 'danger' },
    ]" />
    <div class="pay-filter">
      <nav class="pay-queue" aria-label="退款状态快捷筛选">
        <button type="button" :aria-pressed="!filters.status" @click="filters.status = ''; load(1)">全部退款</button>
        <button v-for="s in REFUND_STATUSES" :key="s.value" type="button" :aria-pressed="filters.status === s.value" @click="filters.status = s.value; load(1)">{{ s.label }}</button>
      </nav>
      <el-form inline :model="filters" @submit.prevent>
        <ReFormItem label="退款单号">
          <el-input
            v-model="filters.refundNo"
            placeholder="退款单号"
            clearable
            style="width: 220px"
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
        <ReFormItem label="商户ID">
          <el-input
            v-model="filters.merchantId"
            placeholder="商户ID"
            clearable
            style="width: 140px"
            @keyup.enter="load(1)"
          />
        </ReFormItem>
        <ReFormItem label="状态">
          <el-select v-model="filters.status" placeholder="全部" clearable style="width: 150px">
            <ReOption
              v-for="s in REFUND_STATUSES"
              :key="s.value"
              :label="s.label"
              :value="s.value"
            />
          </el-select>
        </ReFormItem>
        <div class="pay-filter-actions">
          <ReButton type="primary" :loading="loading" @click="load(1)">查询</ReButton>
          <ReButton @click="resetFilters">重置</ReButton>
        </div>
      </el-form>
    </div>

    <div class="pay-card">
      <div class="pay-toolbar">
        <span class="pay-toolbar-title">退款管理</span>
        <span class="pay-toolbar-tip">共 {{ total }} 条</span>
      </div>
      <ReTable
        ref="refundTable"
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
        <el-table-column label="退款单号" min-width="200" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="pay-no">{{ row.refundNo }}</span>
          </template>
        </el-table-column>
        <el-table-column label="订单号" min-width="200" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="pay-no">{{ row.orderNo }}</span>
          </template>
        </el-table-column>
        <el-table-column label="商户" min-width="140" show-overflow-tooltip>
          <template #default="{ row }">{{ row.merchantName ?? row.merchantId }}</template>
        </el-table-column>
        <el-table-column label="退款金额" width="120" align="right">
          <template #default="{ row }">
            <span class="pay-amount pay-amount--out">{{ fmtAmount(row.refundAmount) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="110">
          <template #default="{ row }">
            <ReTag :type="statusTag(row.status)" size="small">
              {{ row.statusDesc ?? row.status }}
            </ReTag>
          </template>
        </el-table-column>
        <el-table-column prop="reason" label="退款原因" min-width="140" show-overflow-tooltip>
          <template #default="{ row }">{{ row.reason ?? "-" }}</template>
        </el-table-column>
        <el-table-column prop="operator" label="操作人" width="100">
          <template #default="{ row }">{{ row.operator ?? "-" }}</template>
        </el-table-column>
        <el-table-column label="创建时间" width="170">
          <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="220" fixed="right">
          <template #default="{ row }">
            <ReButton layout="square" icon="View" tip="详情" @click="openDetail(row)" />
            <ReButton layout="square" type="success" icon="Check" tip="标记成功" @click="openOperate('success', row)" />
            <ReButton layout="square" type="danger" icon="Close" tip="标记失败" @click="openOperate('fail', row)" />
          </template>
        </el-table-column>
        <template #empty>
          <div class="pay-empty">暂无退款单</div>
        </template>
      </ReTable>
    </div>

    <!-- 退款单操作对话框 -->
    <ReDialog
      v-model="opVisible"
      :title="`${opAction === 'success' ? '标记退款成功' : '标记退款失败'}${opRow ? '：' + opRow.refundNo : ''}`"
      width="520px"
      destroy-on-close
    >
      <el-form label-width="130px">
        <ReFormItem label="操作人">
          <el-input v-model="opForm.operator" placeholder="操作人" style="width: 260px" />
        </ReFormItem>
        <ReFormItem label="退款金额">
          <el-input v-model="opForm.refundAmount" readonly placeholder="退款金额（元）" style="width: 260px" />
        </ReFormItem>
        <ReFormItem label="第三方退款单号">
          <el-input v-model="opForm.thirdPartyRefundNo" placeholder="第三方退款单号" style="width: 260px" />
        </ReFormItem>
        <ReFormItem :label="opAction === 'fail' ? '失败原因' : '备注'" :required="opAction === 'fail'">
          <el-input
            v-model="opForm.remark"
            type="textarea"
            :rows="2"
            :placeholder="opAction === 'fail' ? '请填写退款失败原因（必填）' : '备注（可选）'"
            style="width: 300px"
          />
        </ReFormItem>
      </el-form>
      <template #footer>
        <ReButton @click="opVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="opSubmitting" @click="submitOperate">确认</ReButton>
      </template>
    </ReDialog>

    <!-- 退款单详情对话框 -->
    <ReDrawer v-model="detailVisible" title="退款单详情" size="760px" class="pay-drawer" destroy-on-close close-only>
      <div v-loading="detailLoading" class="pay-detail">
        <template v-if="detail">
          <ReDescriptions :column="2" border size="small">
            <ReDescriptionsItem label="退款单号">{{ detail.refundNo }}</ReDescriptionsItem>
            <ReDescriptionsItem label="订单号">{{ detail.orderNo }}</ReDescriptionsItem>
            <ReDescriptionsItem label="商户">
              {{ detail.merchantName ?? detail.merchantId }}
            </ReDescriptionsItem>
            <ReDescriptionsItem label="状态">
              <ReTag :type="statusTag(detail.status)" size="small">
                {{ detail.statusDesc ?? detail.status }}
              </ReTag>
            </ReDescriptionsItem>
            <ReDescriptionsItem label="退款金额">
              <span class="pay-amount pay-amount--out">{{ fmtAmount(detail.refundAmount) }}</span>
            </ReDescriptionsItem>
            <ReDescriptionsItem label="第三方退款单号">
              {{ detail.thirdPartyRefundNo ?? "-" }}
            </ReDescriptionsItem>
            <ReDescriptionsItem label="退款原因">{{ detail.reason ?? "-" }}</ReDescriptionsItem>
            <ReDescriptionsItem label="操作人">{{ detail.operator ?? "-" }}</ReDescriptionsItem>
            <ReDescriptionsItem label="创建时间">{{ fmtTime(detail.createdAt) }}</ReDescriptionsItem>
            <ReDescriptionsItem label="更新时间">{{ fmtTime(detail.updatedAt) }}</ReDescriptionsItem>
            <ReDescriptionsItem label="回调状态">{{ detail.notifyStatus ?? "-" }}</ReDescriptionsItem>
            <ReDescriptionsItem label="源订单状态">
              {{ detail.sourceOrderStatusDesc ?? detail.sourceOrderStatus ?? "-" }}
            </ReDescriptionsItem>
            <ReDescriptionsItem label="备注" :span="2">{{ detail.remark ?? "-" }}</ReDescriptionsItem>
            <ReDescriptionsItem label="请求报文" :span="2">
              <pre class="pay-payload">{{ detail.requestPayload ?? "-" }}</pre>
            </ReDescriptionsItem>
            <ReDescriptionsItem label="响应报文" :span="2">
              <pre class="pay-payload">{{ detail.responsePayload ?? "-" }}</pre>
            </ReDescriptionsItem>
          </ReDescriptions>
        </template>
        <div v-else class="pay-empty">暂无详情</div>
      </div>
      <template #footer>
        <ReButton @click="detailVisible = false">关闭</ReButton>
      </template>
    </ReDrawer>
  </div>
</template>
