<!--
  支付运维看板页。

  <p>真实对接 /api/ops/*：概览指标（dashboard/summary，支持日期区间）、
  回调审计与订单号策略（overview）、回调日志分页、失败回调分页与重试。
  指标与日志全部来自后端聚合结果，前端不计算业务口径；重试为写操作，
  执行前二次确认，完成后刷新列表。</p>
-->
<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus";
import { computed, onMounted, reactive, ref } from "vue";
import ReButton from "@repo/ui/re-button";
import ReDrawer from "@repo/ui/re-drawer";
import ReSegmented from "@repo/ui/re-segmented";
import ReTable, { type RePageResult, type ReTableColumn, type ReTableLoadParams } from "@repo/ui/re-table";
import { ReFormItem, ReDescriptions, ReDescriptionsItem } from "@repo/ui/re-kit";
import ReTag from "@repo/ui/re-tag";
import ReDatePicker from "@repo/ui/re-date-picker";
import { useDetailColumnCount } from "./useDetailColumnCount";
import {
  NOTIFY_ERROR_STATUSES,
  NOTIFY_PROCESS_STATUSES,
  fetchDashboardSummary,
  fetchNotifyErrorPage,
  fetchNotifyLogPage,
  fetchOpsOverview,
  retryNotifyError,
  type PaymentCallbackAuditVO,
  type PaymentDashboardSummaryVO,
  type PaymentNotifyError,
  type PaymentNotifyLog,
  type PaymentOrderNumberStrategyVO,
} from "../api/paymentApi";
import {
  NOTIFY_ERROR_STATUS_TAG,
  NOTIFY_PROCESS_STATUS_TAG,
  fmtAmount,
  fmtTime,
} from "./payCommon";

// ---------- 概览指标 ----------
type StatTone = "brand" | "success" | "danger";

interface StatItem {
  label: string;
  value: string | number;
  tone?: StatTone;
}

const detailColumnCount = useDetailColumnCount();
const dateRange = ref<[string, string] | null>(null);
const summary = ref<PaymentDashboardSummaryVO | null>(null);
const summaryLoading = ref(false);

const stats = computed<StatItem[]>(() => {
  const s = summary.value;
  return [
    { label: "回调失败", value: s?.failedNotifyCount ?? "-", tone: "danger" },
    { label: "回调请求数", value: s?.callbackRequestCount ?? "-" },
    { label: "回调成功", value: s?.successNotifyCount ?? "-", tone: "success" },
    { label: "商户总数", value: s?.merchantTotal ?? "-" },
    { label: "启用商户", value: s?.activeMerchantCount ?? "-" },
    { label: "已配置支付商户", value: s?.configuredMerchantCount ?? "-" },
    { label: "支付订单数", value: s?.paymentOrderCount ?? "-" },
    { label: "退款单数", value: s?.refundCount ?? "-" },
    { label: "交易流水数", value: s?.transactionCount ?? "-" },
    {
      label: "平均处理耗时",
      value: s?.averageProcessDurationMs == null ? "-" : `${s.averageProcessDurationMs} ms`,
    },
    { label: "消费总额", value: fmtAmount(s?.totalConsumeAmount), tone: "brand" },
    { label: "退款总额", value: fmtAmount(s?.totalRefundAmount) },
  ];
});

function statClass(item: StatItem): Record<string, boolean> {
  return {
    "pay-stat__value--brand": item.tone === "brand",
    "pay-stat__value--success": item.tone === "success",
    "pay-stat__value--danger": item.tone === "danger",
  };
}

async function loadSummary(): Promise<void> {
  summaryLoading.value = true;
  try {
    const range = dateRange.value;
    summary.value = await fetchDashboardSummary(
      range ? { startDate: range[0], endDate: range[1] } : undefined,
    );
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载概览指标失败");
  } finally {
    summaryLoading.value = false;
  }
}

function resetSummary(): void {
  dateRange.value = null;
  void loadSummary();
}

// ---------- 回调审计 / 订单号策略 ----------
/** ReTable 统一宽类型入口（与原 element 子列同一份全量审计数据） */
const callbackAuditRows = computed<Array<Record<string, unknown>>>(
  () => callbackAudits.value as unknown as Array<Record<string, unknown>>
);
const orderNumberStrategyRows = computed<Array<Record<string, unknown>>>(
  () => orderNumberStrategies.value as unknown as Array<Record<string, unknown>>
);

/** 回调审计列定义与原 element 子列逐列对齐 */
const callbackAuditColumns: ReTableColumn[] = [
  { prop: "callbackType", label: "回调类型", minWidth: 130, showOverflowTooltip: true },
  { prop: "callbackName", label: "名称", minWidth: 150, showOverflowTooltip: true },
  { prop: "recommendedPattern", label: "推荐匹配", minWidth: 200, showOverflowTooltip: true },
  { prop: "scopedIdentifier", label: "作用域标识", minWidth: 160, showOverflowTooltip: true },
  { prop: "strictScoped", label: "严格作用域", slot: "strictScoped", width: 110, align: "center" },
  { prop: "effectivePriority", label: "优先级", width: 90, align: "right" },
  { prop: "notes", label: "说明", minWidth: 220, showOverflowTooltip: true },
];

/** 订单号策略列定义与原 element 子列逐列对齐 */
const orderNumberStrategyColumns: ReTableColumn[] = [
  { prop: "businessType", label: "业务类型", minWidth: 140, showOverflowTooltip: true },
  { prop: "fieldName", label: "字段", minWidth: 120, showOverflowTooltip: true },
  { prop: "generationRule", label: "生成规则", minWidth: 220, showOverflowTooltip: true },
  { prop: "callerOverrideField", label: "调用方可覆盖", minWidth: 150, showOverflowTooltip: true },
  { prop: "idempotentRule", label: "幂等规则", minWidth: 180, showOverflowTooltip: true },
  { prop: "notes", label: "说明", minWidth: 220, showOverflowTooltip: true },
];

const callbackAudits = ref<PaymentCallbackAuditVO[]>([]);
const orderNumberStrategies = ref<PaymentOrderNumberStrategyVO[]>([]);
const overviewLoading = ref(false);

async function loadOverview(): Promise<void> {
  overviewLoading.value = true;
  try {
    const result = await fetchOpsOverview();
    callbackAudits.value = result.callbackAudits ?? [];
    orderNumberStrategies.value = result.orderNumberStrategies ?? [];
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载运营总览失败");
  } finally {
    overviewLoading.value = false;
  }
}

// ---------- 回调日志 ----------
const activeTab = ref("errors");

/** 回调日志处理状态快捷筛选：首项「全部」为空值，点选即查询。 */
const LOG_STATUS_FILTER_OPTIONS = [
  { label: "全部", value: "" },
  ...NOTIFY_PROCESS_STATUSES,
];
/** 失败回调处理状态快捷筛选：首项「全部」为空值，点选即查询。 */
const ERROR_STATUS_FILTER_OPTIONS = [
  { label: "全部", value: "" },
  ...NOTIFY_ERROR_STATUSES,
];

const logFilters = reactive({ notifyType: "", processStatus: "", orderNo: "", refundNo: "" });
/** 回调日志列定义与原 element 子列逐列对齐（服务端分页 loader 供数） */
const callbackLogColumns: ReTableColumn[] = [
  { prop: "notifyType", label: "回调类型", slot: "notifyType", width: 110 },
  { prop: "orderNo", label: "订单号", slot: "orderNo", minWidth: 190, showOverflowTooltip: true },
  { prop: "refundNo", label: "退款单号", slot: "refundNo", minWidth: 170, showOverflowTooltip: true },
  { prop: "channelType", label: "渠道", width: 100 },
  { prop: "signVerified", label: "验签", slot: "signVerified", width: 80, align: "center" },
  { prop: "processStatus", label: "处理状态", slot: "processStatus", width: 110 },
  { prop: "retryCount", label: "重试", width: 70, align: "right" },
  { prop: "receivedTime", label: "接收时间", slot: "receivedTime", width: 170 },
  { prop: "processedTime", label: "处理时间", slot: "processedTime", width: 170 },
  { prop: "actions", label: "操作", slot: "actions", width: 80, fixed: "right" },
];

/** 失败回调列定义与原 element 子列逐列对齐（服务端分页 loader 供数） */
const callbackErrorColumns: ReTableColumn[] = [
  { prop: "notifyType", label: "回调类型", width: 110 },
  { prop: "orderNo", label: "订单号", slot: "orderNo", minWidth: 180, showOverflowTooltip: true },
  { prop: "errorType", label: "错误类型", width: 120, showOverflowTooltip: true },
  { prop: "errorMessage", label: "错误信息", minWidth: 220, showOverflowTooltip: true },
  { prop: "retry", label: "重试", slot: "retry", width: 90, align: "right" },
  { prop: "nextRetryTime", label: "下次重试", slot: "nextRetryTime", width: 170 },
  { prop: "status", label: "状态", slot: "status", width: 100 },
  { prop: "actions", label: "操作", slot: "actions", width: 150, fixed: "right" },
];

const logRows = ref<PaymentNotifyLog[]>([]);
const logTotal = ref(0);
const logPageNo = ref(1);
const logPageSize = ref(10);
const logLoading = ref(false);
const logTable = ref<{ goto: (page?: number, size?: number) => Promise<void> } | null>(null);

async function loadLogPage({ page, pageSize }: ReTableLoadParams): Promise<RePageResult<PaymentNotifyLog>> {
  logLoading.value = true;
  try {
    const result = await fetchNotifyLogPage({
      pageNum: page,
      pageSize,
      notifyType: logFilters.notifyType.trim() || undefined,
      processStatus: logFilters.processStatus || undefined,
      orderNo: logFilters.orderNo.trim() || undefined,
      refundNo: logFilters.refundNo.trim() || undefined,
    });
    return { data: result.data ?? [], total: result.total ?? 0 };
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载回调日志失败");
    return { data: [], total: 0 };
  } finally {
    logLoading.value = false;
  }
}

function onLogsLoaded(result: RePageResult<PaymentNotifyLog>): void {
  logRows.value = result.data ?? result.records ?? [];
  logTotal.value = result.total ?? 0;
}

async function loadLogs(page = logPageNo.value): Promise<void> {
  await logTable.value?.goto(page, logPageSize.value);
}

function changeLogStatus(value: string | number | boolean): void {
  logFilters.processStatus = String(value ?? "");
  void loadLogs(1);
}

function resetLogFilters(): void {
  logFilters.notifyType = "";
  logFilters.processStatus = "";
  logFilters.orderNo = "";
  logFilters.refundNo = "";
  void loadLogs(1);
}

const logDetailVisible = ref(false);
const logDetail = ref<PaymentNotifyLog | null>(null);

function openLogDetail(row: PaymentNotifyLog): void {
  logDetail.value = row;
  logDetailVisible.value = true;
}

// ---------- 失败回调 ----------
const errorFilters = reactive({ notifyType: "", status: "", orderNo: "", refundNo: "" });
const errorRows = ref<PaymentNotifyError[]>([]);
const errorTotal = ref(0);
const errorPageNo = ref(1);
const errorPageSize = ref(10);
const errorLoading = ref(false);
const retryingId = ref<number | null>(null);
const errorTable = ref<{ goto: (page?: number, size?: number) => Promise<void> } | null>(null);

async function loadErrorPage({ page, pageSize }: ReTableLoadParams): Promise<RePageResult<PaymentNotifyError>> {
  errorLoading.value = true;
  try {
    const result = await fetchNotifyErrorPage({
      pageNum: page,
      pageSize,
      notifyType: errorFilters.notifyType.trim() || undefined,
      status: errorFilters.status || undefined,
      orderNo: errorFilters.orderNo.trim() || undefined,
      refundNo: errorFilters.refundNo.trim() || undefined,
    });
    return { data: result.data ?? [], total: result.total ?? 0 };
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载失败回调失败");
    return { data: [], total: 0 };
  } finally {
    errorLoading.value = false;
  }
}

function onErrorsLoaded(result: RePageResult<PaymentNotifyError>): void {
  errorRows.value = result.data ?? result.records ?? [];
  errorTotal.value = result.total ?? 0;
}

async function loadErrors(page = errorPageNo.value): Promise<void> {
  await errorTable.value?.goto(page, errorPageSize.value);
}

function changeErrorStatus(value: string | number | boolean): void {
  errorFilters.status = String(value ?? "");
  void loadErrors(1);
}

function resetErrorFilters(): void {
  errorFilters.notifyType = "";
  errorFilters.status = "";
  errorFilters.orderNo = "";
  errorFilters.refundNo = "";
  void loadErrors(1);
}

async function onRetry(row: PaymentNotifyError): Promise<void> {
  if (retryingId.value !== null) return;
  try {
    await ElMessageBox.confirm(
      `确认重试该失败回调（订单号 ${row.orderNo ?? "-"}）？重试结果以后端处理状态为准。`,
      "重试失败回调",
      { type: "warning" },
    );
  } catch {
    return; // 用户取消
  }
  retryingId.value = row.id;
  try {
    const ok = await retryNotifyError(row.id);
    await loadErrors();
    if (ok) {
      ElMessage.success("已提交重试");
    } else {
      ElMessage.warning("后端未确认重试成功，请刷新后查看状态");
    }
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "重试失败");
  } finally {
    retryingId.value = null;
  }
}

const errorDetailVisible = ref(false);
const errorDetail = ref<PaymentNotifyError | null>(null);

function openErrorDetail(row: PaymentNotifyError): void {
  errorDetail.value = row;
  errorDetailVisible.value = true;
}

onMounted(() => {
  void loadSummary();
  void loadOverview();
});
</script>

<template>
  <div class="pay-page">
    <div class="pay-filter">
      <el-form inline @submit.prevent>
        <ReFormItem label="统计区间">
          <ReDatePicker
            v-model="dateRange"
            type="daterange"
            value-format="YYYY-MM-DD"
            range-separator="至"
            start-placeholder="开始日期"
            end-placeholder="结束日期"
            style="width: 260px"
          />
        </ReFormItem>
        <div class="pay-filter-actions">
          <ReButton type="primary" :loading="summaryLoading" @click="loadSummary">统计</ReButton>
          <ReButton @click="resetSummary">重置</ReButton>
        </div>
      </el-form>
    </div>

    <div v-loading="summaryLoading" class="pay-stat-grid">
      <div v-for="item in stats" :key="item.label" class="pay-stat">
        <span class="pay-stat__label">{{ item.label }}</span>
        <span class="pay-stat__value" :class="statClass(item)">{{ item.value }}</span>
      </div>
    </div>

    <div class="pay-card">
      <el-tabs v-model="activeTab">
        <!-- 回调审计 + 订单号策略 -->
        <el-tab-pane label="回调审计" name="overview">
          <div v-loading="overviewLoading">
            <div class="pay-toolbar">
              <span class="pay-toolbar-title">回调入口审计</span>
            </div>
            <ReTable :data="callbackAuditRows" :columns="callbackAuditColumns" table-id="payment-ops-callback-audits" row-key="callbackType" class="pay-table" :pagination="false" :toolbar="false" :virtual-scroll="true" :layout-table="{ fill: false, height: 360 }" :config="{ selection: { enable: false } }" empty-text="暂无回调审计数据">
              <template #col-strictScoped="{ row }">
                <ReTag :type="(row as unknown as PaymentCallbackAuditVO).strictScoped ? 'success' : 'info'" size="small">
                  {{ (row as unknown as PaymentCallbackAuditVO).strictScoped ? "是" : "否" }}
                </ReTag>
              </template>
            </ReTable>

            <div class="pay-toolbar" style="margin-top: 4px">
              <span class="pay-toolbar-title">订单号生成策略</span>
            </div>
            <ReTable :data="orderNumberStrategyRows" :columns="orderNumberStrategyColumns" table-id="payment-ops-order-number-strategies" row-key="businessType" class="pay-table" :pagination="false" :toolbar="false" :virtual-scroll="true" :layout-table="{ fill: false, height: 360 }" :config="{ selection: { enable: false } }" empty-text="暂无订单号策略数据" />
          </div>
        </el-tab-pane>

        <!-- 回调日志 -->
        <el-tab-pane label="回调日志" name="logs" lazy>
          <el-form inline :model="logFilters" @submit.prevent>
            <ReFormItem label="回调类型">
              <el-input
                v-model="logFilters.notifyType"
                placeholder="如 PAY / REFUND"
                clearable
                style="width: 150px"
                @keyup.enter="loadLogs(1)"
              />
            </ReFormItem>
            <ReFormItem label="处理状态">
              <ReSegmented
                :model-value="logFilters.processStatus"
                :options="LOG_STATUS_FILTER_OPTIONS"
                aria-label="回调日志处理状态快捷筛选"
                @change="changeLogStatus"
              />
            </ReFormItem>
            <ReFormItem label="订单号">
              <el-input
                v-model="logFilters.orderNo"
                placeholder="订单号"
                clearable
                style="width: 180px"
                @keyup.enter="loadLogs(1)"
              />
            </ReFormItem>
            <ReFormItem label="退款单号">
              <el-input
                v-model="logFilters.refundNo"
                placeholder="退款单号"
                clearable
                style="width: 180px"
                @keyup.enter="loadLogs(1)"
              />
            </ReFormItem>
            <div class="pay-filter-actions">
              <ReButton type="primary" :loading="logLoading" @click="loadLogs(1)">查询</ReButton>
              <ReButton @click="resetLogFilters">重置</ReButton>
            </div>
          </el-form>

          <div class="pay-toolbar">
            <span class="pay-toolbar-title">回调日志</span>
          </div>
          <ReTable
            ref="logTable"
            table-id="payment-ops-callback-logs"
            :loader="loadLogPage"
            :loading="logLoading"
            v-model:page="logPageNo"
            v-model:page-size="logPageSize"
            :page-sizes="[10, 20, 50]"
            :columns="callbackLogColumns"
            row-key="id"
            class="pay-table"
            :toolbar="false"
            :layout-table="{ fill: false, minHeight: 0 }"
            :config="{ selection: { enable: false } }"
            @load="onLogsLoaded"
          >
            <template #col-notifyType="{ row }">{{ (row as unknown as PaymentNotifyLog).notifyType ?? "-" }}</template>
            <template #col-orderNo="{ row }"><span class="pay-no">{{ (row as unknown as PaymentNotifyLog).orderNo ?? "-" }}</span></template>
            <template #col-refundNo="{ row }"><span class="pay-no">{{ (row as unknown as PaymentNotifyLog).refundNo ?? "-" }}</span></template>
            <template #col-signVerified="{ row }">
              <ReTag :type="(row as unknown as PaymentNotifyLog).signVerified === 1 ? 'success' : 'danger'" size="small">
                {{ (row as unknown as PaymentNotifyLog).signVerified === 1 ? "通过" : "失败" }}
              </ReTag>
            </template>
            <template #col-processStatus="{ row }">
              <ReTag
                v-if="(row as unknown as PaymentNotifyLog).processStatus"
                :type="NOTIFY_PROCESS_STATUS_TAG[(row as unknown as PaymentNotifyLog).processStatus!] ?? 'info'"
                size="small"
              >
                {{ (row as unknown as PaymentNotifyLog).processStatus }}
              </ReTag>
              <span v-else>-</span>
            </template>
            <template #col-receivedTime="{ row }">{{ fmtTime((row as unknown as PaymentNotifyLog).receivedTime ?? (row as unknown as PaymentNotifyLog).receivedAt) }}</template>
            <template #col-processedTime="{ row }">{{ fmtTime((row as unknown as PaymentNotifyLog).processedTime ?? (row as unknown as PaymentNotifyLog).processedAt) }}</template>
            <template #col-actions="{ row }">
              <ReButton layout="square" icon="View" tip="详情" aria-label="详情" @click="openLogDetail(row as unknown as PaymentNotifyLog)" />
            </template>
            <template #empty>
              <div class="pay-empty">暂无回调日志</div>
            </template>
          </ReTable>
        </el-tab-pane>

        <!-- 失败回调 -->
        <el-tab-pane label="失败重试" name="errors">
          <el-form inline :model="errorFilters" @submit.prevent>
            <ReFormItem label="回调类型">
              <el-input
                v-model="errorFilters.notifyType"
                placeholder="如 PAY / REFUND"
                clearable
                style="width: 150px"
                @keyup.enter="loadErrors(1)"
              />
            </ReFormItem>
            <ReFormItem label="处理状态">
              <ReSegmented
                :model-value="errorFilters.status"
                :options="ERROR_STATUS_FILTER_OPTIONS"
                aria-label="失败回调处理状态快捷筛选"
                @change="changeErrorStatus"
              />
            </ReFormItem>
            <ReFormItem label="订单号">
              <el-input
                v-model="errorFilters.orderNo"
                placeholder="订单号"
                clearable
                style="width: 180px"
                @keyup.enter="loadErrors(1)"
              />
            </ReFormItem>
            <ReFormItem label="退款单号">
              <el-input
                v-model="errorFilters.refundNo"
                placeholder="退款单号"
                clearable
                style="width: 180px"
                @keyup.enter="loadErrors(1)"
              />
            </ReFormItem>
            <div class="pay-filter-actions">
              <ReButton type="primary" :loading="errorLoading" @click="loadErrors(1)">查询</ReButton>
              <ReButton @click="resetErrorFilters">重置</ReButton>
            </div>
          </el-form>

          <div class="pay-toolbar">
            <span class="pay-toolbar-title">失败回调</span>
          </div>
          <ReTable
            ref="errorTable"
            table-id="payment-ops-callback-errors"
            :loader="loadErrorPage"
            :loading="errorLoading"
            v-model:page="errorPageNo"
            v-model:page-size="errorPageSize"
            :page-sizes="[10, 20, 50]"
            :columns="callbackErrorColumns"
            row-key="id"
            class="pay-table"
            :toolbar="false"
            :layout-table="{ fill: false, minHeight: 0 }"
            :config="{ selection: { enable: false } }"
            @load="onErrorsLoaded"
          >
            <template #col-orderNo="{ row }"><span class="pay-no">{{ (row as unknown as PaymentNotifyError).orderNo ?? "-" }}</span></template>
            <template #col-retry="{ row }">{{ (row as unknown as PaymentNotifyError).retryCount ?? 0 }} / {{ (row as unknown as PaymentNotifyError).maxRetryCount ?? "-" }}</template>
            <template #col-nextRetryTime="{ row }">{{ fmtTime((row as unknown as PaymentNotifyError).nextRetryTime) }}</template>
            <template #col-status="{ row }">
              <ReTag v-if="(row as unknown as PaymentNotifyError).status" :type="NOTIFY_ERROR_STATUS_TAG[(row as unknown as PaymentNotifyError).status!] ?? 'info'" size="small">
                {{ (row as unknown as PaymentNotifyError).status }}
              </ReTag>
              <span v-else>-</span>
            </template>
            <template #col-actions="{ row }">
              <ReButton layout="square" icon="View" tip="详情" aria-label="详情" @click="openErrorDetail(row as unknown as PaymentNotifyError)" />
              <ReButton
                layout="square"
                type="primary"
                icon="Refresh"
                tip="重试"
                aria-label="重试"
                :loading="retryingId === (row as unknown as PaymentNotifyError).id"
                :disabled="retryingId !== null"
                @click="onRetry(row as unknown as PaymentNotifyError)"
              />
            </template>
            <template #empty>
              <div class="pay-empty">暂无失败回调</div>
            </template>
          </ReTable>
        </el-tab-pane>
      </el-tabs>
    </div>

    <!-- 回调日志详情 -->
    <ReDrawer v-model="logDetailVisible" title="回调日志详情" size="800px" class="pay-drawer" destroy-on-close close-only>
      <ReDescriptions v-if="logDetail" :column="detailColumnCount" border size="small" class="pay-desc">
        <ReDescriptionsItem label="日志ID">{{ logDetail.id }}</ReDescriptionsItem>
        <ReDescriptionsItem label="回调类型">{{ logDetail.notifyType ?? "-" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="商户ID">{{ logDetail.merchantId ?? "-" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="渠道">{{ logDetail.channelType ?? "-" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="订单号">{{ logDetail.orderNo ?? "-" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="退款单号">{{ logDetail.refundNo ?? "-" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="第三方单号" :span="2">
          {{ logDetail.thirdPartyTradeNo ?? "-" }}
        </ReDescriptionsItem>
        <ReDescriptionsItem label="验签">
          <ReTag :type="logDetail.signVerified === 1 ? 'success' : 'danger'" size="small">
            {{ logDetail.signVerified === 1 ? "通过" : "失败" }}
          </ReTag>
        </ReDescriptionsItem>
        <ReDescriptionsItem label="处理状态">
          {{ logDetail.processStatus ?? "-" }}
        </ReDescriptionsItem>
        <ReDescriptionsItem label="处理结果" :span="2">
          {{ logDetail.processResult ?? "-" }}
        </ReDescriptionsItem>
        <ReDescriptionsItem label="错误信息" :span="2">
          {{ logDetail.errorMessage ?? "-" }}
        </ReDescriptionsItem>
        <ReDescriptionsItem label="重试次数">{{ logDetail.retryCount ?? 0 }}</ReDescriptionsItem>
        <ReDescriptionsItem label="接收时间">
          {{ fmtTime(logDetail.receivedTime ?? logDetail.receivedAt) }}
        </ReDescriptionsItem>
        <ReDescriptionsItem label="处理时间" :span="2">
          {{ fmtTime(logDetail.processedTime ?? logDetail.processedAt) }}
        </ReDescriptionsItem>
      </ReDescriptions>

      <div class="pay-toolbar" style="margin-top: 4px">
        <span class="pay-toolbar-title">请求报文</span>
      </div>
      <pre class="pay-payload">{{ logDetail?.requestHeaders || "（无请求头）" }}</pre>
      <pre class="pay-payload" style="margin-top: 4px">{{ logDetail?.requestBody || "（无请求体）" }}</pre>
      <pre class="pay-payload" style="margin-top: 4px">{{ logDetail?.requestParams || "（无请求参数）" }}</pre>
    </ReDrawer>

    <!-- 失败回调详情 -->
    <ReDrawer v-model="errorDetailVisible" title="失败回调详情" size="800px" class="pay-drawer" destroy-on-close close-only>
      <ReDescriptions v-if="errorDetail" :column="detailColumnCount" border size="small" class="pay-desc">
        <ReDescriptionsItem label="记录ID">{{ errorDetail.id }}</ReDescriptionsItem>
        <ReDescriptionsItem label="回调日志ID">{{ errorDetail.notifyLogId ?? "-" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="回调类型">{{ errorDetail.notifyType ?? "-" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="商户ID">{{ errorDetail.merchantId ?? "-" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="订单号">{{ errorDetail.orderNo ?? "-" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="退款单号">{{ errorDetail.refundNo ?? "-" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="错误类型">{{ errorDetail.errorType ?? "-" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="状态">
          <ReTag v-if="errorDetail.status" :type="NOTIFY_ERROR_STATUS_TAG[errorDetail.status] ?? 'info'" size="small">
            {{ errorDetail.status }}
          </ReTag>
          <span v-else>-</span>
        </ReDescriptionsItem>
        <ReDescriptionsItem label="重试次数">
          {{ errorDetail.retryCount ?? 0 }} / {{ errorDetail.maxRetryCount ?? "-" }}
        </ReDescriptionsItem>
        <ReDescriptionsItem label="下次重试">{{ fmtTime(errorDetail.nextRetryTime) }}</ReDescriptionsItem>
        <ReDescriptionsItem label="解决时间">{{ fmtTime(errorDetail.resolvedAt) }}</ReDescriptionsItem>
        <ReDescriptionsItem label="解决人">{{ errorDetail.resolvedBy ?? "-" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="错误信息" :span="2">
          {{ errorDetail.errorMessage ?? "-" }}
        </ReDescriptionsItem>
        <ReDescriptionsItem label="备注" :span="2">{{ errorDetail.remark ?? "-" }}</ReDescriptionsItem>
      </ReDescriptions>

      <div class="pay-toolbar" style="margin-top: 4px">
        <span class="pay-toolbar-title">请求数据</span>
      </div>
      <pre class="pay-payload">{{ errorDetail?.requestData || "（无请求数据）" }}</pre>
      <div class="pay-toolbar" style="margin-top: 4px">
        <span class="pay-toolbar-title">错误堆栈</span>
      </div>
      <pre class="pay-payload">{{ errorDetail?.errorStack || "（无堆栈）" }}</pre>
    </ReDrawer>
  </div>
</template>
