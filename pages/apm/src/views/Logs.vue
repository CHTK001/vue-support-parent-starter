<!--
  日志 —— 对齐 SkyWalking 的 Log 页面。

  SkyWalking 的日志（queryLogs）是 OAP 从各 agent 采集上来的过程日志，
  字段是「服务 / 实例 / 端点 / traceId / 级别 / 内容」，没有「文件 / 路径」概念 ——
  因此这里不做主机日志那套（那是 @pages/system 的领域），只按 APM 口径展示。
-->
<template>
  <ApmGate v-slot="{ status }">
    <div class="apm-bar apm-toolbar">
      <ReSelect
        v-model="service"
        :options="serviceOptions"
        placeholder="全部服务"
        clearable
        filterable
        style="width: 220px"
        @change="load"
      />
      <ReInput v-model="keyword" placeholder="按日志内容 / traceId 过滤" clearable style="width: 260px" @keyup.enter="load" />
      <ApmTimeWindow v-model="timeWindow" @change="load" />
      <!-- 服务与时间窗都是选了就查，只有关键字需要显式提交；
           因此这里不再单独放「刷新」——它和查询做的是同一件事，只会多一个按钮。 -->
      <ReButton icon="Search" type="primary" :loading="loading" @click="load">查询</ReButton>
      <span class="apm-bar__spacer" />
      <span class="apm-count">{{ logs.length }} 条日志</span>
      <ApmAutoRefresh @refresh="load" />
    </div>

    <ReSkeleton v-if="loading && !logs.length" :rows="8" animated />

    <!-- 空态放在页面级：表格自己的空态会缩在表头下面，
         一张 600px 高的白卡里只有一行灰字，看起来像加载失败 -->
    <div v-else-if="!rows.length" class="apm-empty-card">
      <span class="apm-empty-card__icon"><ReIcon name="Document" :size="22" /></span>
      <div class="apm-empty-card__title">该时间窗口内没有日志</div>
      <p class="apm-empty-card__desc">
        OAP 只返回 agent 上报的过程日志。如果确认应该有，请检查 agent 的日志采集开关与 OAP 的日志存储。
      </p>
    </div>

    <ReTable
      v-else
      :data="rows"
      :columns="columns"
      engine="element"
      :loading="loading"
      :settings="{ border: false }"
      :config="{ pagination: { enable: false }, toolbar: { enable: false } }"
      empty-text="该时间窗口内没有日志（OAP 可能未开启日志采集）"
      :layout-table="{ maxHeight: 620 }"
      table-id="apm-logs"
    >
      <template #col-timestamp="{ row }">
        <span class="apm-muted">{{ fmtTime(row.timestamp) }}</span>
      </template>
      <template #col-level="{ row }">
        <ReTag :type="levelType(row.level)" size="small" round>{{ row.level || "—" }}</ReTag>
      </template>
      <template #col-serviceName="{ row }">
        <ReLink
          v-if="row.serviceName"
          type="primary"
          :underline="false"
          class="apm-mono"
          @click="openService(row.serviceName)"
        >
          {{ row.serviceName }}
        </ReLink>
        <span v-else class="apm-muted">—</span>
      </template>
      <template #col-content="{ row }">
        <span class="apm-mono log-content" :title="row.content">{{ row.content || "—" }}</span>
      </template>
      <template #col-traceId="{ row }">
        <ReLink v-if="row.traceId" type="primary" :underline="false" @click="openTrace(row)">
          {{ shortId(row.traceId) }}
        </ReLink>
        <span v-else class="apm-muted">—</span>
      </template>
    </ReTable>

    <div v-if="!status.capabilities.includes('logs')" class="apm-muted">
      引擎 {{ status.name }} 不支持日志查询。
    </div>
  </ApmGate>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { message } from "@repo/core";
import { Search } from "@element-plus/icons-vue";
import ReButton from "@repo/ui/re-button";
import ReInput from "@repo/ui/re-input";
import ReIcon from "@repo/ui/re-icon";
import ReSelect from "@repo/ui/re-select";
import ReSkeleton from "@repo/ui/re-skeleton";
import ReTable from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import type { ReTableColumn } from "@repo/ui/re-table";
import ApmGate from "../components/ApmGate.vue";
import ApmAutoRefresh from "../components/ApmAutoRefresh.vue";
import ApmTimeWindow from "../components/ApmTimeWindow.vue";
import { listLogs, listServices } from "../api/apmApi";
import type { ApmLogRecord } from "../api/apmApi";
import { useApmStatus } from "../composables/useApmStatus";
import { ROUTE_PREFIX } from "../config";
import { consumeApmTabContext } from "../tabs";
import type { ApmTabContext } from "../tabs";
import { useApmTabActivated } from "../composables/useApmTabActivated";
import { fmtTime } from "../utils/format";
import { timeQuery, timeWindowQuery } from "../utils/timeRange";
import type { ApmTimeWindow as ApmTimeWindowState } from "../utils/timeRange";
import { ReLink } from "@repo/ui/re-kit";

const router = useRouter();
const { present, ensure } = useApmStatus();

/** 本页在 URL 上的页签名，必须与 tabs.ts 里的 name 一致 */
const TAB_NAME = "logs";

const logs = ref<ApmLogRecord[]>([]);
const services = ref<string[]>([]);
const service = ref("");
const keyword = ref("");
/** 时间窗：预设分钟数或自定义区间（从链路 / 告警带时间窗跳过来时用） */
const timeWindow = ref<ApmTimeWindowState>({ minutes: 60 });
const loading = ref(false);

const rows = computed(() => logs.value as unknown as Record<string, unknown>[]);
const serviceOptions = computed(() => services.value.map((s) => ({ label: s, value: s })));

const columns: ReTableColumn[] = [
  { prop: "timestamp", label: "时间", width: 175, slot: "timestamp", sortable: true },
  { prop: "level", label: "级别", width: 90, align: "center", slot: "level" },
  { prop: "serviceName", label: "服务", width: 180, slot: "serviceName" },
  { prop: "content", label: "内容", minWidth: 380, slot: "content" },
  { prop: "traceId", label: "Trace", width: 130, slot: "traceId" },
];

/** 日志级别 → 标签样式 */
function levelType(level?: string | null): "danger" | "warning" | "info" | "success" | "primary" {
  const value = (level || "").toUpperCase();
  if (value === "ERROR" || value === "FATAL") {
    return "danger";
  }
  if (value === "WARN" || value === "WARNING") {
    return "warning";
  }
  if (value === "DEBUG" || value === "TRACE") {
    return "info";
  }
  if (value === "INFO") {
    return "success";
  }
  return "primary";
}

/** traceId 太长，列里只显示尾段；title 里仍有全量 */
function shortId(traceId: string): string {
  return traceId.length > 16 ? `…${traceId.slice(-14)}` : traceId;
}

/** 点 traceId 回到链路详情：把服务与时间窗一起带过去。
 *
 *  只带 traceId 的话，详情页「返回列表」会退成默认筛选（全部服务、
 *  默认时间窗），一条日志点进去再退回来就丢了上下文 —— 这正是
 *  「要点好几次」的来源。TraceDetail 的 goBack 会原样还原这些参数。
 */
function openTrace(row: ApmLogRecord) {
  router.push({
    path: `${ROUTE_PREFIX}/traces/detail`,
    query: {
      traceId: String(row.traceId ?? ""),
      ...(row.serviceName ? { service: row.serviceName } : {}),
      ...timeWindowQuery(timeWindow.value),
    },
  });
}

/** 点服务名直接看这个服务的健康与端点，不用回服务列表再找一遍 */
function openService(name: string) {
  router.push({ path: `${ROUTE_PREFIX}/services/detail`, query: { service: name } });
}

async function load() {
  await ensure();
  if (!present.value) {
    return;
  }
  loading.value = true;
  try {
    logs.value =
      (await listLogs({
        service: service.value || undefined,
        keyword: keyword.value || undefined,
        ...timeQuery(timeWindow.value),
        pageSize: 200,
      })) || [];
  } catch (e) {
    logs.value = [];
    message.error(`加载日志失败：${(e as Error)?.message ?? e}`);
  } finally {
    loading.value = false;
  }
}

async function loadServices() {
  try {
    services.value = ((await listServices({})) || []).map((s) => s.name);
  } catch {
    services.value = [];
  }
}

/** 把跳转上下文落到筛选条件（服务 / 时间窗） */
function applyContext(context: ApmTabContext): void {
  if (context.service) {
    service.value = context.service;
  }
  if (context.startTime && context.endTime) {
    timeWindow.value = { minutes: 0, startTime: context.startTime, endTime: context.endTime };
  } else if (context.minutes) {
    timeWindow.value = { minutes: context.minutes };
  }
}

onMounted(async () => {
  // 从链路 / 告警带上下文跳过来：直接按它筛选，别让人重选一遍
  const context = consumeApmTabContext();
  if (context) {
    applyContext(context);
  }
  await loadServices();
  load();
});

/**
 * 页签常驻保活（v-show 切换）：从告警下钻再次切到本页签时 onMounted 不会重跑，
 * 一次性上下文（事发时间小窗）在这里接住；普通切回也重取一次，日志才不会停在旧的一屏。
 */
useApmTabActivated(TAB_NAME, () => {
  const context = consumeApmTabContext();
  if (context) {
    applyContext(context);
  }
  load();
});
</script>

<style scoped>
.log-content {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-primary, var(--el-text-color-primary));
}
</style>
