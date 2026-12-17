<!--
  退款管理页。

  <p>真实对接 /api/refund/page（pageNum/pageSize）与 PUT /api/refund/{id}/success|fail。
  标记成功/失败走表单确认，写入后刷新列表。</p>
-->
<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus";
import { reactive, ref } from "vue";
import ReButton from "@repo/ui/re-button";
import ReSegmented from "@repo/ui/re-segmented";
import { useRouter } from "vue-router";
import ReDialog from "@repo/ui/re-dialog";
import ReDrawer from "@repo/ui/re-drawer";
import ReTable, { type RePageResult, type ReTableColumn, type ReTableLoadParams, type ReTableSearchConfig } from "@repo/ui/re-table";
import PaymentStatSummary from "../components/PaymentStatSummary.vue";
import PayTableState from "../components/PayTableState.vue";
import { DATE_RANGE_SHORTCUTS, dateRangeParams } from "../components/payDateRange";
import { loadMerchantSelectOptions } from "../components/payOptions";
import { usePaymentRealtimeRefresh } from "../composables/usePaymentRealtime";
import {
  REFUND_STATUSES,
  type RefundOrderVO,
  type RefundOperateDTO,
  fetchRefundDetail,
  fetchRefundPage,
  operateRefund,
} from "../api/paymentApi";
import { REFUND_STATUS_TAG, type TagType, fmtAmount, fmtTime, statusText, sumDecimalStrings, currentOperatorName } from "./payCommon";
import { collectAll, downloadCsv, stampSuffix } from "./payExport";
import { useSearchUrlSync } from "./useSearchUrlSync";
import { useDetailColumnCount } from "./useDetailColumnCount";
import { ReFormItem, ReDescriptions, ReDescriptionsItem } from "@repo/ui/re-kit";
import ReTag from "@repo/ui/re-tag";

/** 列表查询条件（ReTable 自带 ReSearch 的双向模型） */
const router = useRouter();
const searchModel = ref<Record<string, unknown>>({
  merchantId: "",
  orderNo: "",
  refundNo: "",
  status: "",
  dateRange: null,
});
useSearchUrlSync(searchModel);
const detailColumnCount = useDetailColumnCount();

/** 状态快捷筛选：首项「全部」为空值，点选即触发分页查询 */
const STATUS_OPTIONS = [
  { label: "全部", value: "" },
  ...REFUND_STATUSES.map((s) => ({ label: s.label, value: s.value })),
];
const statusFilter = ref<string | number>("");

function onStatusChange(value: string | number | boolean): void {
  const next = String(value ?? "");
  statusFilter.value = next;
  searchModel.value.status = next;
  void load(1);
}

function onSearchReset(): void {
  statusFilter.value = "";
  searchModel.value.status = "";
  void load(1);
}

/** ReTable 自带 ReSearch 的过滤项配置（状态已移入 ReSegmented） */
const SEARCH: ReTableSearchConfig = {
  title: "筛选",
  filters: [
    { key: "merchantId", label: "商户", type: "select", loader: loadMerchantSelectOptions, placeholder: "搜索商户名称或编号" },
    { key: "orderNo", label: "订单号", type: "input", placeholder: "订单号" },
    { key: "refundNo", label: "退款单号", type: "input", placeholder: "退款单号" },
    { key: "dateRange", label: "创建时间", type: "daterange", span: 2, attrs: { shortcuts: DATE_RANGE_SHORTCUTS } },
  ],
};
/** 退款主表列定义（服务端分页 loader 供数，与原 element 子列逐列对齐） */
const refundColumns: ReTableColumn[] = [
  { prop: "refundNo", label: "退款单号", slot: "refundNo", minWidth: 200, showOverflowTooltip: true },
  { prop: "orderNo", label: "订单号", slot: "orderNo", minWidth: 200, showOverflowTooltip: true },
  { prop: "merchantName", label: "商户", slot: "merchantName", minWidth: 140, showOverflowTooltip: true },
  { prop: "refundAmount", label: "退款金额", slot: "refundAmount", width: 120, align: "right" },
  { prop: "status", label: "状态", slot: "status", width: 110 },
  { prop: "reason", label: "退款原因", slot: "reason", minWidth: 140, showOverflowTooltip: true },
  { prop: "operator", label: "操作人", width: 100, showOverflowTooltip: true },
  { prop: "createdAt", label: "创建时间", slot: "createdAt", width: 170 },
  { prop: "actions", label: "操作", slot: "actions", width: 220, fixed: "right" },
];

const rows = ref<RefundOrderVO[]>([]);
const total = ref(0);
const pageNum = ref(1);
const pageSize = ref(10);
const loading = ref(false);
const bootstrapped = ref(false);
const loadError = ref("");
const refundTable = ref<{ goto: (page?: number, size?: number) => Promise<void> } | null>(null);

async function loadPage({ page, pageSize: size }: ReTableLoadParams): Promise<RePageResult<RefundOrderVO>> {
  loading.value = true;
  loadError.value = "";
  try {
    const model = searchModel.value;
    const range = Array.isArray(model.dateRange) ? (model.dateRange as string[]) : null;
    const result = await fetchRefundPage({
      pageNum: page,
      pageSize: size,
      merchantId: model.merchantId ? Number(model.merchantId) : undefined,
      orderNo: String(model.orderNo ?? "").trim() || undefined,
      refundNo: String(model.refundNo ?? "").trim() || undefined,
      status: String(model.status ?? "") || undefined,
      ...dateRangeParams(range),
    });
    return { data: result.data ?? [], total: result.total ?? 0 };
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : "加载退款单失败";
    return { data: [], total: 0 };
  } finally {
    bootstrapped.value = true;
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

// 实时：有新退款或退款状态变化时静默刷新当前页
usePaymentRealtimeRefresh(["refunds"], () => {
  void load();
});



// ---------- 批量与导出 ----------
const batchRunning = ref(false);
const batchProgress = ref("");
const selectedRows = ref<RefundOrderVO[]>([]);

function onSelectionChange(selection: RefundOrderVO[]): void {
  selectedRows.value = selection;
}

/** 只有处理中的退款单可批量标记成功；已成功/已失败的跳过 */
function batchApplicable(): RefundOrderVO[] {
  return selectedRows.value.filter((row) => row.status === "PROCESSING");
}

async function batchMarkSuccess(): Promise<void> {
  if (batchRunning.value) return;
  const targets = batchApplicable();
  if (!targets.length) {
    ElMessage.warning("请选择处理中的退款单（已成功/已失败的不能重复标记）");
    return;
  }
  try {
    await ElMessageBox.confirm(
      `将对选中的 ${targets.length} 笔退款单标记为「退款成功」，金额按各单原值、不可撤销。确认继续？`,
      "批量标记退款成功",
      { type: "warning", confirmButtonText: "确认标记", cancelButtonText: "取消" },
    );
  } catch {
    return;
  }
  batchRunning.value = true;
  let ok = 0;
  const failed: string[] = [];
  try {
    for (let i = 0; i < targets.length; i += 1) {
      const row = targets[i];
      batchProgress.value = `${i + 1}/${targets.length}`;
      try {
        await operateRefund(row.id, "success", {
          operator: "admin",
          remark: "批量标记成功",
          refundAmount: row.refundAmount == null ? undefined : String(row.refundAmount),
          thirdPartyRefundNo: row.thirdPartyRefundNo || undefined,
        });
        ok += 1;
      } catch (error) {
        failed.push(`${row.refundNo}：${error instanceof Error ? error.message : "失败"}`);
      }
    }
    const skipped = selectedRows.value.length - targets.length;
    if (failed.length) {
      ElMessage.warning(`成功 ${ok} 笔，失败 ${failed.length} 笔${skipped ? `，跳过 ${skipped} 笔非处理中` : ""}；首个失败：${failed[0]}`);
    } else {
      ElMessage.success(`已标记 ${ok} 笔退款成功${skipped ? `，跳过 ${skipped} 笔非处理中` : ""}`);
    }
    await load();
  } finally {
    batchRunning.value = false;
    batchProgress.value = "";
  }
}

/** 导出当前筛选下的全部退款单（分页拉全量，不是当前页） */
const exporting = ref(false);
async function exportRefunds(): Promise<void> {
  exporting.value = true;
  try {
    const model = searchModel.value;
    const range = Array.isArray(model.dateRange) ? (model.dateRange as string[]) : null;
    const { rows: all, total: allTotal, truncated } = await collectAll<RefundOrderVO>((page, size) =>
      fetchRefundPage({
        pageNum: page,
        pageSize: size,
        merchantId: model.merchantId ? Number(model.merchantId) : undefined,
        orderNo: String(model.orderNo ?? "").trim() || undefined,
        refundNo: String(model.refundNo ?? "").trim() || undefined,
        status: String(model.status ?? "") || undefined,
        ...dateRangeParams(range),
      }),
    );
    if (!all.length) {
      ElMessage.warning("当前筛选没有可导出的退款单");
      return;
    }
    downloadCsv(`退款单-${stampSuffix()}`, [
      { title: "退款单号", value: (r) => r.refundNo },
      { title: "订单号", value: (r) => r.orderNo },
      { title: "商户", value: (r) => r.merchantName || "商户信息不可用" },
      { title: "退款金额", value: (r) => r.refundAmount },
      { title: "状态", value: (r) => statusText(r.statusDesc, r.status, REFUND_STATUSES) },
      { title: "退款原因", value: (r) => r.reason },
      { title: "操作人", value: (r) => r.operator },
      { title: "第三方退款单号", value: (r) => r.thirdPartyRefundNo },
      { title: "创建时间", value: (r) => fmtTime(r.createdAt) },
    ], all);
    ElMessage.success(truncated ? `已导出前 ${all.length} 笔（共 ${allTotal} 笔，超出上限请缩小筛选）` : `已导出 ${all.length} 笔退款单`);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "导出失败");
  } finally {
    exporting.value = false;
  }
}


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
  opForm.operator = currentOperatorName();
  opForm.remark = "";
  // 退款金额取自退款单本身，只读展示：金额在申请时已锁定，
  // 由列表侧临时改写会与真实资金流水不符（后端 refundFail 只用 remark 作为失败原因）。
  opForm.refundAmount = row.refundAmount == null ? "" : String(row.refundAmount);
  opForm.thirdPartyRefundNo = row.thirdPartyRefundNo ?? "";
  opVisible.value = true;
}

async function submitOperate(): Promise<void> {
  if (opSubmitting.value) return;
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
    opVisible.value = false;
    await load();
    ElMessage.success(opAction.value === "success" ? "已标记退款成功" : "已标记退款失败");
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

/** 退款状态次级文案：与订单页同口径，列表直接看时点，不必进详情（终态取更新时间，处理中取创建时间） */
function refundStatusSub(row: RefundOrderVO): string {
  if (row.status === "REFUNDED") return `退款完成 ${fmtTime(row.updatedAt ?? row.createdAt)}`;
  if (row.status === "FAILED") return `退款失败 ${fmtTime(row.updatedAt ?? row.createdAt)}`;
  if (row.status === "PROCESSING") return `处理中 · ${fmtTime(row.createdAt)}`;
  return "";
}

/** 订单号跳转到订单管理并预置该单号筛选（与流水页同口径） */
function goOrder(orderNo: string | null | undefined): void {
  const no = String(orderNo ?? "").trim();
  if (!no) return;
  void router.push({ path: "/orders", query: { orderNo: no } });
}

</script>

<template>
  <div class="pay-page pay-page--refunds">
    <PaymentStatSummary menu="refunds" scope="当前查询 · 退款金额仅汇总本页" :loading="loading" :fallback-items="[
      { label: '匹配退款单', value: total, unit: '笔' },
      { label: '本页退款金额', value: sumDecimalStrings(rows.map((row: RefundOrderVO) => row.refundAmount)), unit: '元', tone: 'brand' },
      { label: '本页处理中', value: rows.filter((row: RefundOrderVO) => row.status === 'PROCESSING').length, unit: '笔' },
      { label: '本页失败', value: rows.filter((row: RefundOrderVO) => row.status === 'FAILED').length, unit: '笔', tone: 'danger' },
    ]" />
    <div class="pay-card pay-card--refunds">
      <div class="pay-toolbar">
        <span class="pay-toolbar-title">退款管理</span>
        <span class="pay-toolbar-tip" v-if="selectedRows.length">
          已选 {{ selectedRows.length }} 笔 · 可批量标记 {{ batchApplicable().length }} 笔
        </span>
        <div class="pay-toolbar-actions">
          <ReButton
            size="small"
            type="success"
            :loading="batchRunning"
            :disabled="!selectedRows.length"
            @click="batchMarkSuccess"
          >
            {{ batchRunning ? `批量处理中 ${batchProgress}` : "批量标记成功" }}
          </ReButton>
          <el-tooltip placement="top" content="导出为当前筛选全量">
            <ReButton size="small" :loading="exporting" icon="Download" tip="导出为当前筛选全量" aria-label="导出退款 CSV" @click="exportRefunds">导出 CSV</ReButton>
          </el-tooltip>
        </div>
      </div>
      <PayTableState :bootstrapped="bootstrapped" :error="loadError" @retry="load(1)">
      <ReTable
        ref="refundTable"
        table-id="payment-refunds"
        :loader="loadPage"
        :loading="loading"
        v-model:page="pageNum"
        v-model:page-size="pageSize"
        :page-sizes="[10, 20, 50]"
        :columns="refundColumns"
        row-key="id"
        class="pay-table"
        :toolbar="true"
        :search-default-collapsed="false"
        v-model:search-model="searchModel"
        :search="SEARCH"
        :layout-table="{ fill: true }"
        :config="{ selection: { enable: true, dragSelect: false } }"
        @search="load(1)"
        @search-reset="onSearchReset"
        @load="onRowsLoaded"
        @selection-change="(rows: Record<string, unknown>[]) => onSelectionChange(rows as unknown as RefundOrderVO[])"
      >
        <!-- 状态快捷筛选并入过滤栏顶行：首项「全部」，点选即查询 -->
        <template #search-nav>
          <ReSegmented
            :model-value="statusFilter"
            :options="STATUS_OPTIONS"
            aria-label="退款状态快捷筛选"
            @change="onStatusChange"
          />
        </template>
        <template #toolbar>
          <div class="pay-toolbar-actions">
            <ReButton layout="square" icon="DataAnalysis" tip="查看退款趋势图" aria-label="查看退款趋势图" @click="router.push({ path: '/stats', query: { tab: 'refunds' } })" />
          </div>
        </template>
        <template #col-refundNo="{ row }"><span class="pay-no">{{ (row as unknown as RefundOrderVO).refundNo }}</span></template>
        <template #col-orderNo="{ row }">
          <ReButton
            v-if="(row as unknown as RefundOrderVO).orderNo"
            link
            type="primary"
            :title="`查看订单 ${(row as unknown as RefundOrderVO).orderNo}`"
            @click="goOrder((row as unknown as RefundOrderVO).orderNo!)"
            >{{ (row as unknown as RefundOrderVO).orderNo }}</ReButton
          >
          <span v-else>-</span>
        </template>
        <template #col-merchantName="{ row }">{{ (row as unknown as RefundOrderVO).merchantName ?? (row as unknown as RefundOrderVO).merchantId }}</template>
        <template #col-refundAmount="{ row }"><span class="pay-amount pay-amount--out">{{ fmtAmount((row as unknown as RefundOrderVO).refundAmount) }}</span></template>
        <template #col-status="{ row }">
          <div class="pay-status-cell">
            <ReTag :type="statusTag((row as unknown as RefundOrderVO).status)" size="small">
              {{ statusText((row as unknown as RefundOrderVO).statusDesc, (row as unknown as RefundOrderVO).status, REFUND_STATUSES) }}
            </ReTag>
            <span v-if="refundStatusSub(row as unknown as RefundOrderVO)" class="pay-status-sub">{{ refundStatusSub(row as unknown as RefundOrderVO) }}</span>
          </div>
        </template>
        <template #col-reason="{ row }">{{ (row as unknown as RefundOrderVO).reason ?? "-" }}</template>
        <template #col-createdAt="{ row }">{{ fmtTime((row as unknown as RefundOrderVO).createdAt) }}</template>
        <template #col-actions="{ row }">
          <ReButton layout="square" icon="View" tip="详情" aria-label="详情" @click="openDetail(row as unknown as RefundOrderVO)" />
          <ReButton layout="square" type="success" icon="Check" tip="标记成功" aria-label="标记成功" @click="openOperate('success', row as unknown as RefundOrderVO)" />
          <ReButton layout="square" type="danger" icon="Close" tip="标记失败" aria-label="标记失败" @click="openOperate('fail', row as unknown as RefundOrderVO)" />
        </template>
        <template #empty>
          <div class="pay-empty">暂无退款单</div>
        </template>
      </ReTable>
      </PayTableState>
    </div>

    <!-- 退款单操作对话框 -->
    <ReDialog
      v-model="opVisible"
      :title="`${opAction === 'success' ? '标记退款成功' : '标记退款失败'}${opRow ? '：' + opRow.refundNo : ''}`"
      width="520px"
      destroy-on-close
    >
      <el-form label-width="130px" :disabled="opSubmitting">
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
        <ReButton :disabled="opSubmitting" @click="opVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="opSubmitting" :disabled="opSubmitting" @click="submitOperate">确认</ReButton>
      </template>
    </ReDialog>

    <!-- 退款单详情对话框 -->
    <ReDrawer v-model="detailVisible" title="退款单详情" size="760px" class="pay-drawer" destroy-on-close close-only>
      <div v-loading="detailLoading" class="pay-detail">
        <template v-if="detail">
          <ReDescriptions :column="detailColumnCount" border size="small">
            <ReDescriptionsItem label="退款单号">{{ detail.refundNo }}</ReDescriptionsItem>
            <ReDescriptionsItem label="订单号">{{ detail.orderNo }}</ReDescriptionsItem>
            <ReDescriptionsItem label="商户">
              {{ detail.merchantName ?? detail.merchantId }}
            </ReDescriptionsItem>
            <ReDescriptionsItem label="状态">
              <ReTag :type="statusTag(detail.status)" size="small">
                {{ statusText(detail.statusDesc, detail.status, REFUND_STATUSES) }}
              </ReTag>
              <span v-if="refundStatusSub(detail)" class="pay-status-sub">{{ refundStatusSub(detail) }}</span>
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
