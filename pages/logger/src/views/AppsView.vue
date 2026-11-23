<script setup lang="ts">
/**
 * 应用实例：GET /v2/logger/apps。
 * errorCount > 0 的实例在应用列挂「异常」标签、错误数红色加粗（行级高亮）；
 * lastSeen 用 ReTime 组件展示（绝对时间 + 中文相对时间），超过 OFFLINE_AFTER_MS 未上报灰显为离线；
 * 点应用名下钻到日志检索页（有错误的实例预置 level=ERROR）；
 * 支持应用/实例关键字过滤与刷新。
 */
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";
import ReTime from "@repo/ui/re-time";
import { fetchApps, type LoggerAppInfo } from "../api/logger";
import { goSearch } from "../utils/navigation";

/** 超过该时长未上报视为离线（灰显） */
const OFFLINE_AFTER_MS = 5 * 60 * 1000;

const rows = ref<LoggerAppInfo[]>([]);
const loading = ref(false);
/** ReTable 内置搜索的过滤值；本地数据模式表格不自动过滤，由页面 watch 后自行计算 */
const searchModel = ref<Record<string, unknown>>({});

const columns: ReTableColumn[] = [
  { prop: "app", label: "应用", minWidth: 200 },
  { prop: "instance", label: "实例", minWidth: 220, showOverflowTooltip: true },
  { prop: "lastSeen", label: "最近上报", width: 150 },
  { prop: "eventCount", label: "日志数", width: 120, align: "right" },
  { prop: "errorCount", label: "错误数", width: 120, align: "right" },
];

const filteredRows = computed<LoggerAppInfo[]>(() => {
  const kw = String(searchModel.value.keyword ?? "").trim().toLowerCase();
  if (!kw) return rows.value;
  return rows.value.filter((row) => `${row.app ?? ""}\n${row.instance ?? ""}`.toLowerCase().includes(kw));
});

const errorTotal = computed(() => rows.value.reduce((sum, row) => sum + (Number(row.errorCount) || 0), 0));

const router = useRouter();

/** 是否离线：lastSeen 缺失，或距今超过 OFFLINE_AFTER_MS */
function isOffline(row: LoggerAppInfo): boolean {
  const raw = row.lastSeen;
  if (raw === undefined || raw === null || raw === "") return true;
  const ts = typeof raw === "number" || /^\d+$/.test(String(raw)) ? Number(raw) : Date.parse(String(raw));
  if (!Number.isFinite(ts)) return false;
  return Date.now() - ts > OFFLINE_AFTER_MS;
}

/** 行下钻：跳检索页按该应用/实例查日志；有错误的实例预置 level=ERROR */
function drillToSearch(row: LoggerAppInfo): void {
  goSearch(router, {
    app: row.app || undefined,
    instance: row.instance || undefined,
    level: Number(row.errorCount) > 0 ? "ERROR" : undefined,
  });
}

async function load(): Promise<void> {
  loading.value = true;
  try {
    rows.value = (await fetchApps()) ?? [];
  } catch {
    // 错误提示由 http 层统一弹出
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div class="apps-view logger-scope">
    <div class="logger-card apps-toolbar">
      <div class="apps-summary">
        <span>实例 {{ rows.length }}</span>
        <span :class="{ 'is-error': errorTotal > 0 }">错误总数 {{ errorTotal }}</span>
        <el-button size="small" plain :loading="loading" @click="load">刷新</el-button>
      </div>
    </div>
    <ReTable
      v-model:search-model="searchModel"
      :columns="columns"
      :data="filteredRows"
      :loading="loading"
      :search="{ filters: [{ key: 'keyword', type: 'input', label: '关键字', placeholder: '过滤应用 / 实例' }] }"
      :config="{ pagination: { hideOnSinglePage: true, hideWhenEmpty: true } }"
    >
      <template #col-app="{ row }">
        <span class="app-cell">
          <el-link type="primary" underline="never" class="app-link" @click="drillToSearch(row)">
            {{ row.app || "-" }}
          </el-link>
          <el-tag v-if="Number(row.errorCount) > 0" type="danger" size="small" effect="light">异常</el-tag>
        </span>
      </template>
      <template #col-instance="{ row }">
        <span :class="{ 'is-offline': isOffline(row) }">{{ row.instance || "-" }}</span>
      </template>
      <template #col-lastSeen="{ row }">
        <ReTime
          :value="row.lastSeen"
          format="YYYY-MM-DD HH:mm"
          relative
          placeholder="-"
          :class="{ 'is-offline': isOffline(row) }"
        />
      </template>
      <template #col-errorCount="{ row }">
        <span class="error-count" :class="{ 'is-error': Number(row.errorCount) > 0 }">{{ row.errorCount ?? 0 }}</span>
      </template>
    </ReTable>
  </div>
</template>

<style scoped>
.app-link {
  font-weight: 500;
}

.is-offline {
  color: var(--el-text-color-disabled, #a8abb2);
}

/* ReTime 主行/相对行各自上色，离线灰显需穿透覆盖到两行 */
.is-offline :deep(.re-time__main),
.is-offline :deep(.re-time__relative) {
  color: var(--el-text-color-disabled, #a8abb2);
}
</style>
