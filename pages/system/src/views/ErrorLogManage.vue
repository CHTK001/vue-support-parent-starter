<script setup lang="ts">
/**
 * 异常日志（前端上报）—— 只读列表 + 详情堆栈。
 *
 * <p>数据来自 `/v2/log/error-page`（后端 `SysErrorLogController`），与操作日志、登录日志
 * 一起构成审计中心三个页签；本页只做展示，不提供删除/清理（清理入口保留在后端管理端点）。</p>
 */
import { computed, ref, defineAsyncComponent } from "vue";
import { ElMessageBox } from "element-plus";
import { message } from "@repo/core";

import { cleanErrorLog, getErrorLogDetail, getStepUpStatus, getTotpStatus, pageForErrorLog, requestStepUp } from "../api/systemApi";
import type { SysErrorLog } from "../api/types";
import type { ReTableColumn, ReTableLoadParams, RePageResult } from "@repo/ui/re-table";

/** 与操作/登录日志同口径：ReIcon 的 default 是异步组件，显式按 default 取 */
const ReIcon = defineAsyncComponent(() => import("@repo/ui/re-icon").then((m) => m.default));

const query = ref<{ page: number; pageSize: number }>({ page: 1, pageSize: 20 });

const SOURCE_OPTIONS: Array<{ label: string; value: string }> = [
  { label: "JS 异常", value: "js" },
  { label: "Promise 未捕获", value: "rejection" },
  { label: "资源加载", value: "resource" },
  { label: "手工上报", value: "manual" },
];

const STATUS_OPTIONS: Array<{ label: string; value: number }> = [
  { label: "未处理", value: 0 },
  { label: "已处理", value: 1 },
  { label: "已忽略", value: 2 },
];

const searchFilters = computed(() => [
  { key: "sysErrorMessage", label: "异常消息", type: "input" as const, placeholder: "关键字" },
  { key: "sysErrorSource", label: "来源", type: "select" as const, placeholder: "请选择", options: SOURCE_OPTIONS },
  { key: "sysErrorStatus", label: "状态", type: "select" as const, placeholder: "请选择", options: STATUS_OPTIONS },
  { key: "sysErrorLogUrl", label: "请求地址", type: "input" as const, placeholder: "包含即匹配" },
]);

const tableRef = ref();

function handleReset() {
  query.value = { page: 1, pageSize: 20 };
  tableRef.value?.reload();
}

function reload() {
  tableRef.value?.reload();
}

/**
 * 清理 N 天前的异常日志（后端 `DELETE /v2/log/error/clean`）。
 *
 * <p>破坏性操作，先弹确认；取消（reject "cancel"/"close"）不静默当失败。</p>
 */
async function handleClean() {
  try {
    const { value } = await ElMessageBox.prompt(
      "清理多少天前的异常日志？该操作不可撤销。",
      "清理异常日志",
      {
        confirmButtonText: "清理",
        cancelButtonText: "取消",
        inputValue: "30",
        inputPattern: /^\d+$/,
        inputErrorMessage: "请输入正整数天数",
        type: "warning",
      },
    );
    const days = Number(value);
    const stepUpToken = await acquireStepUpToken();
    const res = await cleanErrorLog(days, stepUpToken);
    message.success(`已清理 ${res?.data ?? 0} 条异常日志`);
    tableRef.value?.reload();
  } catch (e) {
    if (e === "cancel" || e === "close") {
      return;
    }
    message.error((e as Error)?.message ?? "清理失败");
  }
}

/**
 * 取二次验证令牌：后端未启用/未部署该能力时返回 undefined（保持原行为）；
 * 用户已绑定 TOTP 时要求输入 6 位码，未绑定则由后端直接签发。
 */
async function acquireStepUpToken(): Promise<string | undefined> {
  let enabled = false;
  try {
    const status = await getStepUpStatus();
    enabled = Boolean(status?.data?.enabled);
  } catch {
    // 旧后端没有 /v2/security/step-up/status：按未启用处理，直接走原清理链路
    return undefined;
  }
  if (!enabled) {
    return undefined;
  }
  let totpBound = false;
  try {
    const totp = await getTotpStatus();
    totpBound = Boolean(totp?.data?.enabled);
  } catch {
    totpBound = false;
  }
  let code = "";
  if (totpBound) {
    const { value } = await ElMessageBox.prompt("请输入 6 位动态验证码", "二次验证", {
      confirmButtonText: "验证",
      cancelButtonText: "取消",
      inputPattern: /^\d{6}$/,
      inputErrorMessage: "请输入 6 位数字",
    });
    code = String(value ?? "");
  }
  const res = await requestStepUp(code);
  return res?.data?.token || undefined;
}

async function loadLogs({ page, pageSize, params }: ReTableLoadParams): Promise<RePageResult> {
  const status = params.sysErrorStatus;
  const res = await pageForErrorLog({
    page,
    pageSize,
    sysErrorMessage: (params.sysErrorMessage as string) || undefined,
    sysErrorSource: (params.sysErrorSource as string) || undefined,
    sysErrorStatus: status === "" || status == null ? undefined : (status as number),
    sysErrorLogUrl: (params.sysErrorLogUrl as string) || undefined,
  });
  return {
    total: res?.data?.total ?? 0,
    data: (res?.data?.data ?? []) as unknown as Record<string, unknown>[],
  };
}

/* 详情：列表行不带完整堆栈，打开时按 id 取一次详情 */
const detailVisible = ref(false);
const detailLoading = ref(false);
const current = ref<SysErrorLog | null>(null);

async function openDetail(row: Record<string, unknown>) {
  const id = Number(row.sysErrorLogId ?? 0);
  current.value = row as unknown as SysErrorLog;
  detailVisible.value = true;
  if (!id) {
    return;
  }
  detailLoading.value = true;
  try {
    const res = await getErrorLogDetail(id);
    if (res?.data) {
      current.value = res.data;
    }
  } finally {
    detailLoading.value = false;
  }
}

const sourceLabel = computed(() => sourceLabelOf(current.value?.sysErrorSource));

/**
 * 来源 code → 展示名（模板里不要写 `SOURCE_OPTIONS.find(item => ...)`：
 * 模板表达式中的回调参数在 vue-tsc 下推断不到类型，会报 TS7006）。
 */
function sourceLabelOf(value?: string): string {
  return SOURCE_OPTIONS.find((item) => item.value === value)?.label ?? (value || "未知");
}

const statusLabel = computed(() => {
  const status = current.value?.sysErrorStatus;
  if (status === 1) {
    return "已处理";
  }
  if (status === 2) {
    return "已忽略";
  }
  return "未处理";
});

const statusType = computed(() => {
  const status = current.value?.sysErrorStatus;
  if (status === 1) {
    return "success";
  }
  if (status === 2) {
    return "info";
  }
  return "danger";
});

const messageOf = (row: Record<string, unknown>) =>
  String(row.sysErrorMessage ?? row.sysErrorLogMessage ?? "").trim() || "-";

const stackOf = computed(() => {
  const row = current.value;
  return String(row?.sysErrorLogStack ?? row?.sysErrorStack ?? "").trim();
});

const locationOf = computed(() => {
  const row = current.value;
  if (!row) {
    return "-";
  }
  const parts: string[] = [];
  if (row.sysErrorFilename) {
    parts.push(String(row.sysErrorFilename));
  }
  if (row.sysErrorLineno != null) {
    parts.push(`:${row.sysErrorLineno}`);
  }
  if (row.sysErrorColno != null) {
    parts.push(`:${row.sysErrorColno}`);
  }
  return parts.join("") || "-";
});

const columns: ReTableColumn[] = [
  { prop: "sysErrorLogId", label: "ID", width: 70 },
  { prop: "sysErrorLogType", label: "类型", width: 130, slot: "type" },
  { prop: "sysErrorSource", label: "来源", width: 120, slot: "source" },
  { prop: "sysErrorMessage", label: "异常消息", minWidth: 240, slot: "message" },
  { prop: "sysErrorLogUrl", label: "请求地址", minWidth: 180 },
  { prop: "sysErrorLogUsername", label: "操作人", width: 110 },
  { prop: "sysErrorCount", label: "次数", width: 80, align: "center" },
  { prop: "sysErrorStatus", label: "状态", width: 100, slot: "status" },
  { prop: "createTime", label: "最近上报", width: 170 },
  { prop: "action", label: "操作", width: 80, slot: "action", fixed: "right", align: "center" },
];
</script>

<template>
  <div class="system-page">
    <ReTable
      ref="tableRef"
      table-id="system-errorlog"
      :search="{ filters: searchFilters, title: '搜索', btnMode: 'text' }"
      v-model:search-model="query"
      @search-reset="handleReset"
      :loader="loadLogs"
      :columns="columns"
      :pagination="true"
      :params="query"
      row-key="sysErrorLogId"
      v-model:page="query.page"
      v-model:page-size="query.pageSize"
    >
      <template #toolbar>
        <ReButton type="danger" text icon="Delete" @click="handleClean">清理</ReButton>
      </template>

      <template #empty>
        <div class="page-empty">
          <span class="page-empty__icon"><ReIcon name="Warning" :size="22" /></span>
          <span class="page-empty__title">还没有异常记录</span>
          <span class="page-empty__desc">前端异常上报会在这里汇总，含来源、消息与完整堆栈。</span>
          <span class="page-empty__actions">
            <ReButton icon="Refresh" @click="reload">刷新</ReButton>
          </span>
        </div>
      </template>

      <template #type="{ row }">
        <span class="elog-type">{{ row.sysErrorLogType || "-" }}</span>
      </template>

      <template #source="{ row }">
        <ReTag round effect="light" size="small">
          {{ sourceLabelOf(row.sysErrorSource as string) }}
        </ReTag>
      </template>

      <template #message="{ row }">
        <span
          class="elog-message"
          role="button"
          tabindex="0"
          @click="openDetail(row)"
          @keydown.enter.space="openDetail(row)"
        >{{ messageOf(row) }}</span>
      </template>

      <template #status="{ row }">
        <ReTag
          round
          effect="light"
          dot
          size="small"
          :type="row.sysErrorStatus === 1 ? 'success' : row.sysErrorStatus === 2 ? 'info' : 'danger'"
        >
          {{ row.sysErrorStatus === 1 ? "已处理" : row.sysErrorStatus === 2 ? "已忽略" : "未处理" }}
        </ReTag>
      </template>

      <template #action="{ row }">
        <ReButton
          layout="square"
          icon="View"
          tip="查看详情"
          aria-label="查看异常详情"
          @click="openDetail(row)"
        />
      </template>
    </ReTable>

    <ReDialog
      v-model="detailVisible"
      class="elog-detail-dialog"
      width="820px"
      headless
      :show-footer="false"
      :footer-hidden="true"
    >
      <div v-if="current" class="elog-detail" v-loading="detailLoading">
        <header class="elog-detail__header">
          <span class="elog-detail__icon">
            <ReIcon name="Warning" :size="22" />
          </span>
          <div class="elog-detail__heading">
            <h3 class="elog-detail__title">异常详情</h3>
            <p class="elog-detail__subtitle">{{ current.sysErrorLogType || "未知类型" }}</p>
          </div>
          <ReTag round effect="light" dot size="large" :type="statusType">{{ statusLabel }}</ReTag>
        </header>

        <div class="elog-detail__meta">
          <div class="elog-detail__cell"><span>来源</span><strong>{{ sourceLabel }}</strong></div>
          <div class="elog-detail__cell"><span>操作人</span><strong>{{ current.sysErrorLogUsername || "-" }}</strong></div>
          <div class="elog-detail__cell"><span>发生次数</span><strong>{{ current.sysErrorCount ?? 1 }}</strong></div>
          <div class="elog-detail__cell"><span>最近上报</span><strong>{{ current.createTime || "-" }}</strong></div>
          <div class="elog-detail__cell elog-detail__cell--wide"><span>请求地址</span><strong>{{ current.sysErrorLogUrl || "-" }}</strong></div>
          <div class="elog-detail__cell elog-detail__cell--wide"><span>出错位置</span><strong>{{ locationOf }}</strong></div>
        </div>

        <section class="elog-detail__section">
          <h4 class="elog-detail__section-title">异常消息</h4>
          <p class="elog-detail__message">{{ current.sysErrorMessage || current.sysErrorLogMessage || "-" }}</p>
        </section>

        <section class="elog-detail__section">
          <h4 class="elog-detail__section-title">堆栈</h4>
          <pre v-if="stackOf" class="elog-detail__stack">{{ stackOf }}</pre>
          <p v-else class="elog-detail__empty">该条记录没有堆栈信息。</p>
        </section>

        <section v-if="current.sysErrorLogParam" class="elog-detail__section">
          <h4 class="elog-detail__section-title">请求参数</h4>
          <pre class="elog-detail__stack">{{ current.sysErrorLogParam }}</pre>
        </section>
      </div>
    </ReDialog>
  </div>
</template>

<style scoped>
.elog-type {
  font-family: var(--el-font-family-mono, monospace);
  font-size: 12px;
  color: var(--el-text-color-regular);
}

.elog-message {
  color: var(--el-color-primary);
  cursor: pointer;
  word-break: break-all;
}

.elog-message:hover {
  text-decoration: underline;
}

.elog-detail {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 20px 24px 24px;
}

.elog-detail__header {
  display: flex;
  align-items: center;
  gap: 12px;
}

.elog-detail__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  color: var(--el-color-danger);
  background: var(--el-color-danger-light-9);
}

.elog-detail__heading {
  flex: 1 1 auto;
  min-width: 0;
}

.elog-detail__title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.elog-detail__subtitle {
  margin: 2px 0 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.elog-detail__meta {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 16px;
  padding: 12px 14px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  background: var(--el-fill-color-lighter);
}

.elog-detail__cell {
  display: flex;
  gap: 8px;
  min-width: 0;
  font-size: 13px;
}

.elog-detail__cell > span {
  flex: 0 0 auto;
  color: var(--el-text-color-secondary);
}

.elog-detail__cell > strong {
  min-width: 0;
  font-weight: 500;
  color: var(--el-text-color-primary);
  word-break: break-all;
}

.elog-detail__cell--wide {
  grid-column: 1 / -1;
}

.elog-detail__section-title {
  margin: 0 0 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.elog-detail__message {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--el-text-color-regular);
  word-break: break-all;
}

.elog-detail__stack {
  max-height: 280px;
  margin: 0;
  padding: 12px 14px;
  overflow: auto;
  border-radius: 10px;
  background: var(--el-fill-color-dark);
  color: var(--el-text-color-regular);
  font-family: var(--el-font-family-mono, monospace);
  font-size: 12px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-all;
}

.elog-detail__empty {
  margin: 0;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
</style>
