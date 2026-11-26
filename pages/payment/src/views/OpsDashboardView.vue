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

const logFilters = reactive({ notifyType: "", processStatus: "", orderNo: "", refundNo: "" });
const logRows = ref<PaymentNotifyLog[]>([]);
const logTotal = ref(0);
const logPageNo = ref(1);
const logPageSize = ref(10);
const logLoading = ref(false);

async function loadLogs(page = logPageNo.value): Promise<void> {
  logLoading.value = true;
  try {
    const result = await fetchNotifyLogPage({
      pageNum: page,
      pageSize: logPageSize.value,
      notifyType: logFilters.notifyType.trim() || undefined,
      processStatus: logFilters.processStatus || undefined,
      orderNo: logFilters.orderNo.trim() || undefined,
      refundNo: logFilters.refundNo.trim() || undefined,
    });
    logRows.value = result.data ?? [];
    logTotal.value = result.total ?? 0;
    logPageNo.value = page;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载回调日志失败");
  } finally {
    logLoading.value = false;
  }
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

async function loadErrors(page = errorPageNo.value): Promise<void> {
  errorLoading.value = true;
  try {
    const result = await fetchNotifyErrorPage({
      pageNum: page,
      pageSize: errorPageSize.value,
      notifyType: errorFilters.notifyType.trim() || undefined,
      status: errorFilters.status || undefined,
      orderNo: errorFilters.orderNo.trim() || undefined,
      refundNo: errorFilters.refundNo.trim() || undefined,
    });
    errorRows.value = result.data ?? [];
    errorTotal.value = result.total ?? 0;
    errorPageNo.value = page;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载失败回调失败");
  } finally {
    errorLoading.value = false;
  }
}

function resetErrorFilters(): void {
  errorFilters.notifyType = "";
  errorFilters.status = "";
  errorFilters.orderNo = "";
  errorFilters.refundNo = "";
  void loadErrors(1);
}

async function onRetry(row: PaymentNotifyError): Promise<void> {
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
    if (ok) {
      ElMessage.success("已提交重试");
    } else {
      ElMessage.warning("后端未确认重试成功，请刷新后查看状态");
    }
    await loadErrors();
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

function onTabChange(name: string | number): void {
  if (name === "logs" && logRows.value.length === 0) void loadLogs(1);
  if (name === "errors" && errorRows.value.length === 0) void loadErrors(1);
}

onMounted(() => {
  void loadSummary();
  void loadOverview();
  void loadErrors(1);
});
</script>

<template>
  <div class="pay-page">
    <header class="pay-hero">
      <div class="pay-hero__copy">
        <p class="pay-hero__eyebrow">Payment operations</p>
        <h1 class="pay-hero__title">支付运营台</h1>
        <p class="pay-hero__description">查看服务端统计、回调审计与失败记录；重试提交和最终处理状态分别呈现。</p>
      </div>
      <div class="pay-hero__aside"><span class="pay-hero__mark">OP</span><span>运行与回调</span></div>
    </header>
    <div class="pay-filter">
      <el-form inline @submit.prevent>
        <el-form-item label="统计区间">
          <el-date-picker
            v-model="dateRange"
            type="daterange"
            value-format="YYYY-MM-DD"
            range-separator="至"
            start-placeholder="开始日期"
            end-placeholder="结束日期"
            style="width: 260px"
          />
        </el-form-item>
        <div class="pay-filter-actions">
          <el-button type="primary" :loading="summaryLoading" @click="loadSummary">统计</el-button>
          <el-button @click="resetSummary">重置</el-button>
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
      <el-tabs v-model="activeTab" @tab-change="onTabChange">
        <!-- 回调审计 + 订单号策略 -->
        <el-tab-pane label="回调审计" name="overview">
          <div v-loading="overviewLoading">
            <div class="pay-toolbar">
              <span class="pay-toolbar-title">回调入口审计</span>
              <span class="pay-toolbar-tip">共 {{ callbackAudits.length }} 项</span>
            </div>
            <el-table :data="callbackAudits" class="pay-table" border stripe>
              <el-table-column prop="callbackType" label="回调类型" min-width="130" show-overflow-tooltip />
              <el-table-column prop="callbackName" label="名称" min-width="150" show-overflow-tooltip />
              <el-table-column prop="recommendedPattern" label="推荐匹配" min-width="200" show-overflow-tooltip />
              <el-table-column prop="scopedIdentifier" label="作用域标识" min-width="160" show-overflow-tooltip />
              <el-table-column label="严格作用域" width="110" align="center">
                <template #default="{ row }">
                  <el-tag :type="row.strictScoped ? 'success' : 'info'" size="small">
                    {{ row.strictScoped ? "是" : "否" }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column prop="effectivePriority" label="优先级" width="90" align="right" />
              <el-table-column prop="notes" label="说明" min-width="220" show-overflow-tooltip />
              <template #empty>
                <div class="pay-empty">暂无回调审计数据</div>
              </template>
            </el-table>

            <div class="pay-toolbar" style="margin-top: 16px">
              <span class="pay-toolbar-title">订单号生成策略</span>
              <span class="pay-toolbar-tip">共 {{ orderNumberStrategies.length }} 项</span>
            </div>
            <el-table :data="orderNumberStrategies" class="pay-table" border stripe>
              <el-table-column prop="businessType" label="业务类型" min-width="140" show-overflow-tooltip />
              <el-table-column prop="fieldName" label="字段" min-width="120" show-overflow-tooltip />
              <el-table-column prop="generationRule" label="生成规则" min-width="220" show-overflow-tooltip />
              <el-table-column prop="callerOverrideField" label="调用方可覆盖" min-width="150" show-overflow-tooltip />
              <el-table-column prop="idempotentRule" label="幂等规则" min-width="180" show-overflow-tooltip />
              <el-table-column prop="notes" label="说明" min-width="220" show-overflow-tooltip />
              <template #empty>
                <div class="pay-empty">暂无订单号策略数据</div>
              </template>
            </el-table>
          </div>
        </el-tab-pane>

        <!-- 回调日志 -->
        <el-tab-pane label="回调日志" name="logs">
          <el-form inline :model="logFilters" @submit.prevent>
            <el-form-item label="回调类型">
              <el-input
                v-model="logFilters.notifyType"
                placeholder="如 PAY / REFUND"
                clearable
                style="width: 150px"
                @keyup.enter="loadLogs(1)"
              />
            </el-form-item>
            <el-form-item label="处理状态">
              <el-select
                v-model="logFilters.processStatus"
                placeholder="全部"
                clearable
                style="width: 140px"
              >
                <el-option
                  v-for="item in NOTIFY_PROCESS_STATUSES"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
            </el-form-item>
            <el-form-item label="订单号">
              <el-input
                v-model="logFilters.orderNo"
                placeholder="订单号"
                clearable
                style="width: 180px"
                @keyup.enter="loadLogs(1)"
              />
            </el-form-item>
            <el-form-item label="退款单号">
              <el-input
                v-model="logFilters.refundNo"
                placeholder="退款单号"
                clearable
                style="width: 180px"
                @keyup.enter="loadLogs(1)"
              />
            </el-form-item>
            <div class="pay-filter-actions">
              <el-button type="primary" :loading="logLoading" @click="loadLogs(1)">查询</el-button>
              <el-button @click="resetLogFilters">重置</el-button>
            </div>
          </el-form>

          <div class="pay-toolbar">
            <span class="pay-toolbar-title">回调日志</span>
            <span class="pay-toolbar-tip">共 {{ logTotal }} 条</span>
          </div>
          <el-table v-loading="logLoading" :data="logRows" class="pay-table" border stripe>
            <el-table-column label="回调类型" width="110">
              <template #default="{ row }">{{ row.notifyType ?? "-" }}</template>
            </el-table-column>
            <el-table-column label="订单号" min-width="190" show-overflow-tooltip>
              <template #default="{ row }">
                <span class="pay-no">{{ row.orderNo ?? "-" }}</span>
              </template>
            </el-table-column>
            <el-table-column label="退款单号" min-width="170" show-overflow-tooltip>
              <template #default="{ row }">
                <span class="pay-no">{{ row.refundNo ?? "-" }}</span>
              </template>
            </el-table-column>
            <el-table-column label="渠道" width="100">
              <template #default="{ row }">{{ row.channelType ?? "-" }}</template>
            </el-table-column>
            <el-table-column label="验签" width="80" align="center">
              <template #default="{ row }">
                <el-tag :type="row.signVerified === 1 ? 'success' : 'danger'" size="small">
                  {{ row.signVerified === 1 ? "通过" : "失败" }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="处理状态" width="110">
              <template #default="{ row }">
                <el-tag
                  v-if="row.processStatus"
                  :type="NOTIFY_PROCESS_STATUS_TAG[row.processStatus] ?? 'info'"
                  size="small"
                >
                  {{ row.processStatus }}
                </el-tag>
                <span v-else>-</span>
              </template>
            </el-table-column>
            <el-table-column label="重试" width="70" align="right">
              <template #default="{ row }">{{ row.retryCount ?? 0 }}</template>
            </el-table-column>
            <el-table-column label="接收时间" width="170">
              <template #default="{ row }">{{ fmtTime(row.receivedTime ?? row.receivedAt) }}</template>
            </el-table-column>
            <el-table-column label="处理时间" width="170">
              <template #default="{ row }">{{ fmtTime(row.processedTime ?? row.processedAt) }}</template>
            </el-table-column>
            <el-table-column label="操作" width="80" fixed="right">
              <template #default="{ row }">
                <el-button link type="primary" @click="openLogDetail(row)">详情</el-button>
              </template>
            </el-table-column>
            <template #empty>
              <div class="pay-empty">暂无回调日志</div>
            </template>
          </el-table>
          <div class="pay-pagination">
            <el-pagination
              v-model:current-page="logPageNo"
              v-model:page-size="logPageSize"
              :total="logTotal"
              :page-sizes="[10, 20, 50]"
              layout="total, sizes, prev, pager, next, jumper"
              background
              @current-change="(p: number) => loadLogs(p)"
              @size-change="(s: number) => { logPageSize = s; loadLogs(1); }"
            />
          </div>
        </el-tab-pane>

        <!-- 失败回调 -->
        <el-tab-pane label="失败重试" name="errors">
          <el-form inline :model="errorFilters" @submit.prevent>
            <el-form-item label="回调类型">
              <el-input
                v-model="errorFilters.notifyType"
                placeholder="如 PAY / REFUND"
                clearable
                style="width: 150px"
                @keyup.enter="loadErrors(1)"
              />
            </el-form-item>
            <el-form-item label="处理状态">
              <el-select v-model="errorFilters.status" placeholder="全部" clearable style="width: 140px">
                <el-option
                  v-for="item in NOTIFY_ERROR_STATUSES"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
            </el-form-item>
            <el-form-item label="订单号">
              <el-input
                v-model="errorFilters.orderNo"
                placeholder="订单号"
                clearable
                style="width: 180px"
                @keyup.enter="loadErrors(1)"
              />
            </el-form-item>
            <el-form-item label="退款单号">
              <el-input
                v-model="errorFilters.refundNo"
                placeholder="退款单号"
                clearable
                style="width: 180px"
                @keyup.enter="loadErrors(1)"
              />
            </el-form-item>
            <div class="pay-filter-actions">
              <el-button type="primary" :loading="errorLoading" @click="loadErrors(1)">查询</el-button>
              <el-button @click="resetErrorFilters">重置</el-button>
            </div>
          </el-form>

          <div class="pay-toolbar">
            <span class="pay-toolbar-title">失败回调</span>
            <span class="pay-toolbar-tip">共 {{ errorTotal }} 条</span>
          </div>
          <el-table v-loading="errorLoading" :data="errorRows" class="pay-table" border stripe>
            <el-table-column label="回调类型" width="110">
              <template #default="{ row }">{{ row.notifyType ?? "-" }}</template>
            </el-table-column>
            <el-table-column label="订单号" min-width="180" show-overflow-tooltip>
              <template #default="{ row }">
                <span class="pay-no">{{ row.orderNo ?? "-" }}</span>
              </template>
            </el-table-column>
            <el-table-column label="错误类型" width="120" show-overflow-tooltip>
              <template #default="{ row }">{{ row.errorType ?? "-" }}</template>
            </el-table-column>
            <el-table-column label="错误信息" min-width="220" show-overflow-tooltip>
              <template #default="{ row }">{{ row.errorMessage ?? "-" }}</template>
            </el-table-column>
            <el-table-column label="重试" width="90" align="right">
              <template #default="{ row }">{{ row.retryCount ?? 0 }} / {{ row.maxRetryCount ?? "-" }}</template>
            </el-table-column>
            <el-table-column label="下次重试" width="170">
              <template #default="{ row }">{{ fmtTime(row.nextRetryTime) }}</template>
            </el-table-column>
            <el-table-column label="状态" width="100">
              <template #default="{ row }">
                <el-tag v-if="row.status" :type="NOTIFY_ERROR_STATUS_TAG[row.status] ?? 'info'" size="small">
                  {{ row.status }}
                </el-tag>
                <span v-else>-</span>
              </template>
            </el-table-column>
            <el-table-column label="操作" width="150" fixed="right">
              <template #default="{ row }">
                <el-button link type="primary" @click="openErrorDetail(row)">详情</el-button>
                <el-button
                  link
                  type="primary"
                  :loading="retryingId === row.id"
                  @click="onRetry(row)"
                >
                  重试
                </el-button>
              </template>
            </el-table-column>
            <template #empty>
              <div class="pay-empty">暂无失败回调</div>
            </template>
          </el-table>
          <div class="pay-pagination">
            <el-pagination
              v-model:current-page="errorPageNo"
              v-model:page-size="errorPageSize"
              :total="errorTotal"
              :page-sizes="[10, 20, 50]"
              layout="total, sizes, prev, pager, next, jumper"
              background
              @current-change="(p: number) => loadErrors(p)"
              @size-change="(s: number) => { errorPageSize = s; loadErrors(1); }"
            />
          </div>
        </el-tab-pane>
      </el-tabs>
    </div>

    <!-- 回调日志详情 -->
    <el-drawer v-model="logDetailVisible" title="回调日志详情" size="800px" class="pay-drawer" destroy-on-close>
      <el-descriptions v-if="logDetail" :column="2" border size="small" class="pay-desc">
        <el-descriptions-item label="日志ID">{{ logDetail.id }}</el-descriptions-item>
        <el-descriptions-item label="回调类型">{{ logDetail.notifyType ?? "-" }}</el-descriptions-item>
        <el-descriptions-item label="商户ID">{{ logDetail.merchantId ?? "-" }}</el-descriptions-item>
        <el-descriptions-item label="渠道">{{ logDetail.channelType ?? "-" }}</el-descriptions-item>
        <el-descriptions-item label="订单号">{{ logDetail.orderNo ?? "-" }}</el-descriptions-item>
        <el-descriptions-item label="退款单号">{{ logDetail.refundNo ?? "-" }}</el-descriptions-item>
        <el-descriptions-item label="第三方单号" :span="2">
          {{ logDetail.thirdPartyTradeNo ?? "-" }}
        </el-descriptions-item>
        <el-descriptions-item label="验签">
          <el-tag :type="logDetail.signVerified === 1 ? 'success' : 'danger'" size="small">
            {{ logDetail.signVerified === 1 ? "通过" : "失败" }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="处理状态">
          {{ logDetail.processStatus ?? "-" }}
        </el-descriptions-item>
        <el-descriptions-item label="处理结果" :span="2">
          {{ logDetail.processResult ?? "-" }}
        </el-descriptions-item>
        <el-descriptions-item label="错误信息" :span="2">
          {{ logDetail.errorMessage ?? "-" }}
        </el-descriptions-item>
        <el-descriptions-item label="重试次数">{{ logDetail.retryCount ?? 0 }}</el-descriptions-item>
        <el-descriptions-item label="接收时间">
          {{ fmtTime(logDetail.receivedTime ?? logDetail.receivedAt) }}
        </el-descriptions-item>
        <el-descriptions-item label="处理时间" :span="2">
          {{ fmtTime(logDetail.processedTime ?? logDetail.processedAt) }}
        </el-descriptions-item>
      </el-descriptions>

      <div class="pay-toolbar" style="margin-top: 16px">
        <span class="pay-toolbar-title">请求报文</span>
      </div>
      <pre class="pay-payload">{{ logDetail?.requestHeaders || "（无请求头）" }}</pre>
      <pre class="pay-payload" style="margin-top: 8px">{{ logDetail?.requestBody || "（无请求体）" }}</pre>
      <pre class="pay-payload" style="margin-top: 8px">{{ logDetail?.requestParams || "（无请求参数）" }}</pre>
    </el-drawer>

    <!-- 失败回调详情 -->
    <el-drawer v-model="errorDetailVisible" title="失败回调详情" size="800px" class="pay-drawer" destroy-on-close>
      <el-descriptions v-if="errorDetail" :column="2" border size="small" class="pay-desc">
        <el-descriptions-item label="记录ID">{{ errorDetail.id }}</el-descriptions-item>
        <el-descriptions-item label="回调日志ID">{{ errorDetail.notifyLogId ?? "-" }}</el-descriptions-item>
        <el-descriptions-item label="回调类型">{{ errorDetail.notifyType ?? "-" }}</el-descriptions-item>
        <el-descriptions-item label="商户ID">{{ errorDetail.merchantId ?? "-" }}</el-descriptions-item>
        <el-descriptions-item label="订单号">{{ errorDetail.orderNo ?? "-" }}</el-descriptions-item>
        <el-descriptions-item label="退款单号">{{ errorDetail.refundNo ?? "-" }}</el-descriptions-item>
        <el-descriptions-item label="错误类型">{{ errorDetail.errorType ?? "-" }}</el-descriptions-item>
        <el-descriptions-item label="状态">
          <el-tag v-if="errorDetail.status" :type="NOTIFY_ERROR_STATUS_TAG[errorDetail.status] ?? 'info'" size="small">
            {{ errorDetail.status }}
          </el-tag>
          <span v-else>-</span>
        </el-descriptions-item>
        <el-descriptions-item label="重试次数">
          {{ errorDetail.retryCount ?? 0 }} / {{ errorDetail.maxRetryCount ?? "-" }}
        </el-descriptions-item>
        <el-descriptions-item label="下次重试">{{ fmtTime(errorDetail.nextRetryTime) }}</el-descriptions-item>
        <el-descriptions-item label="解决时间">{{ fmtTime(errorDetail.resolvedAt) }}</el-descriptions-item>
        <el-descriptions-item label="解决人">{{ errorDetail.resolvedBy ?? "-" }}</el-descriptions-item>
        <el-descriptions-item label="错误信息" :span="2">
          {{ errorDetail.errorMessage ?? "-" }}
        </el-descriptions-item>
        <el-descriptions-item label="备注" :span="2">{{ errorDetail.remark ?? "-" }}</el-descriptions-item>
      </el-descriptions>

      <div class="pay-toolbar" style="margin-top: 16px">
        <span class="pay-toolbar-title">请求数据</span>
      </div>
      <pre class="pay-payload">{{ errorDetail?.requestData || "（无请求数据）" }}</pre>
      <div class="pay-toolbar" style="margin-top: 16px">
        <span class="pay-toolbar-title">错误堆栈</span>
      </div>
      <pre class="pay-payload">{{ errorDetail?.errorStack || "（无堆栈）" }}</pre>
    </el-drawer>
  </div>
</template>
