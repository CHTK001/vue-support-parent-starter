<template>
  <div class="tr-page">
    <el-card shadow="never" class="tr-card">
      <div class="tr-toolbar">
        <ReButton class="tr-refresh" layout="modern" icon="Refresh" :loading="loading" @click="loadTraces">
          刷新
        </ReButton>
        <el-select v-model="app" class="tr-app" placeholder="全部应用" clearable filterable style="width: 190px" @change="loadTraces">
          <el-option v-for="item in apps" :key="String(item.app)" :label="String(item.app)" :value="String(item.app)" />
        </el-select>
        <el-select v-model="provider" class="tr-provider" placeholder="全部来源" clearable style="width: 150px" @change="loadTraces">
          <el-option label="logger" value="logger" />
          <el-option label="opentelemetry" value="opentelemetry" />
        </el-select>
        <el-select v-model="errorOnly" class="tr-error" style="width: 130px" @change="loadTraces">
          <el-option label="全部链路" :value="false" />
          <el-option label="仅含异常" :value="true" />
        </el-select>
        <el-select v-model="limit" class="tr-limit" style="width: 120px" @change="loadTraces">
          <el-option label="20 条" :value="20" />
          <el-option label="50 条" :value="50" />
          <el-option label="100 条" :value="100" />
        </el-select>
        <span class="tr-summary">共 {{ traces.length }} 条链路</span>
      </div>

      <el-alert v-if="error" class="tr-error-alert" type="error" :closable="false" :title="error" show-icon>
        <template #default>
          <ReButton class="tr-retry" layout="modern" @click="loadTraces">重试</ReButton>
        </template>
      </el-alert>

      <el-table
        v-loading="loading"
        class="tr-table"
        :data="traces"
        row-key="traceId"
        empty-text="暂无链路（后端未采集到带链路标识的日志）"
        @row-click="openTrace"
        @expand-change="onExpand"
      >
        <el-table-column type="expand" width="46">
          <template #default="{ row }">
            <div v-loading="expandedLoading[row.traceId]" class="tr-expand">
              <div v-if="expandedMessage[row.traceId]" class="tr-expand__tip">{{ expandedMessage[row.traceId] }}</div>
              <el-table v-else :data="expandedSpans[row.traceId] || []" size="small" empty-text="该链路暂无 Span 数据">
                <el-table-column label="节点" min-width="200">
                  <template #default="scope">{{ scope.row.endpoint || scope.row.name || '-' }}</template>
                </el-table-column>
                <el-table-column label="类型" prop="kind" width="90" />
                <el-table-column label="下游" width="140">
                  <template #default="scope">{{ scope.row.peer || '-' }}</template>
                </el-table-column>
                <el-table-column label="耗时" width="100">
                  <template #default="scope">{{ formatDuration(scope.row.durationMs) }}</template>
                </el-table-column>
                <el-table-column label="状态" width="80">
                  <template #default="scope">
                    <el-tag :type="scope.row.error ? 'danger' : 'success'">{{ scope.row.error ? '异常' : '正常' }}</el-tag>
                  </template>
                </el-table-column>
              </el-table>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="链路标识" min-width="320">
          <template #default="{ row }">
            <span class="tr-trace-id">{{ row.traceId }}</span>
            <el-tooltip content="复制链路标识" placement="top">
              <el-icon class="tr-copy" role="button" aria-label="复制链路标识" @click.stop="copyTrace(row.traceId)">
                <CopyDocument />
              </el-icon>
            </el-tooltip>
          </template>
        </el-table-column>
        <el-table-column label="来源" prop="traceProvider" width="130" />
        <el-table-column label="事件数" prop="count" width="90" />
        <el-table-column label="异常数" width="90">
          <template #default="{ row }">
            <el-tag :type="row.errorCount > 0 ? 'danger' : 'success'">{{ row.errorCount }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="开始时间" width="180">
          <template #default="{ row }">{{ formatTime(row.firstTs) }}</template>
        </el-table-column>
        <el-table-column label="请求耗时" width="120">
          <template #default="{ row }">{{ formatDuration(row.requestDurationMs) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="120" fixed="right">
          <template #default="{ row }">
            <ReButton
              class="tr-open"
              layout="square"
              icon="View"
              tip="查看链路详情"
              aria-label="查看链路详情"
              @click.stop="openTrace(row)"
            />
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-drawer v-model="drawer" :title="`链路详情 ${active?.traceId ?? ''}`" size="72%" class="tr-drawer">
      <el-tabs v-model="tab" class="tr-tabs">
        <el-tab-pane label="Span 明细" name="spans">
          <el-alert v-if="spanMessage" class="tr-span-alert" type="info" :closable="false" :title="spanMessage" show-icon />
          <el-table v-loading="spanLoading" class="tr-span-table" :data="spans" empty-text="该链路暂无 Span 数据">
            <el-table-column label="节点" min-width="220">
              <template #default="{ row }">{{ row.endpoint || row.name || '-' }}</template>
            </el-table-column>
            <el-table-column label="类型" prop="kind" width="100" />
            <el-table-column label="下游" width="160">
              <template #default="{ row }">{{ row.peer || '-' }}</template>
            </el-table-column>
            <el-table-column label="开始" width="180">
              <template #default="{ row }">{{ formatTime(row.startTime) }}</template>
            </el-table-column>
            <el-table-column label="耗时" width="110">
              <template #default="{ row }">{{ formatDuration(row.durationMs) }}</template>
            </el-table-column>
            <el-table-column label="状态" width="90">
              <template #default="{ row }">
                <el-tag :type="row.error ? 'danger' : 'success'">{{ row.error ? '异常' : '正常' }}</el-tag>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>
        <el-tab-pane label="链路日志" name="logs">
          <div class="tr-log-toolbar">
            <ReButton class="tr-log-refresh" layout="modern" icon="Refresh" :loading="eventLoading" @click="loadEvents">
              刷新日志
            </ReButton>
            <span class="tr-log-summary">当前展示 {{ events.length }} 条（按 traceId 过滤）</span>
          </div>
          <el-table v-loading="eventLoading" class="tr-log-table" :data="events" empty-text="该链路暂无日志">
            <el-table-column label="时间" width="180">
              <template #default="{ row }">{{ formatTime(row.ts) }}</template>
            </el-table-column>
            <el-table-column label="级别" prop="level" width="90" />
            <el-table-column label="应用" prop="app" width="140" />
            <el-table-column label="线程" prop="thread" width="150" />
            <el-table-column label="内容" min-width="320">
              <template #default="{ row }">{{ row.message }}</template>
            </el-table-column>
          </el-table>
        </el-tab-pane>
      </el-tabs>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import ReButton from "@repo/ui/re-button";
import { CopyDocument } from "@element-plus/icons-vue";
import { msgSuccess } from "@repo/core";
import {
  fetchApps,
  fetchEvents,
  fetchSpans,
  fetchTraces,
  formatDuration,
  formatTime,
  type ChainSpan,
  type TraceEvent,
  type TraceRow,
} from "../api/chainApi";

const apps = ref<Array<Record<string, unknown>>>([]);
const traces = ref<TraceRow[]>([]);
const app = ref<string>("");
const provider = ref<string>("");
const errorOnly = ref<boolean>(false);
const limit = ref<number>(50);
const loading = ref(false);
const error = ref("");

const drawer = ref(false);
const tab = ref("spans");
const active = ref<TraceRow | null>(null);
const spans = ref<ChainSpan[]>([]);
const spanLoading = ref(false);
const spanMessage = ref("");
const events = ref<TraceEvent[]>([]);
const eventLoading = ref(false);

/** 折叠行：按 traceId 缓存 Span 与加载态/提示。 */
const expandedSpans = ref<Record<string, ChainSpan[]>>({});
const expandedLoading = ref<Record<string, boolean>>({});
const expandedMessage = ref<Record<string, string>>({});

/** 展开行时懒加载该链路的 Span（与抽屉同一接口，不重复造数据）。 */
async function onExpand(row: TraceRow, expandedRows: TraceRow[]): Promise<void> {
  const opened = (expandedRows || []).some((item) => item.traceId === row.traceId);
  if (!opened || expandedSpans.value[row.traceId]) {
    return;
  }
  expandedLoading.value[row.traceId] = true;
  expandedMessage.value[row.traceId] = "";
  try {
    const result = await fetchSpans(row.traceProvider, row.traceId);
    expandedSpans.value[row.traceId] = result?.trace?.spans ?? [];
    if (!result?.available) {
      expandedMessage.value[row.traceId] = result?.message || "该来源暂不可查询 Span";
    }
  } catch (e) {
    expandedMessage.value[row.traceId] = e instanceof Error ? e.message : String(e);
  } finally {
    expandedLoading.value[row.traceId] = false;
  }
}

/** 加载应用列表（失败不阻塞链路列表）。 */
async function loadApps(): Promise<void> {
  try {
    apps.value = await fetchApps();
  } catch (e) {
    apps.value = [];
  }
}

/** 加载链路列表。 */
async function loadTraces(): Promise<void> {
  loading.value = true;
  error.value = "";
  try {
    traces.value = await fetchTraces({
      app: app.value || undefined,
      provider: provider.value || undefined,
      errorOnly: errorOnly.value,
      limit: limit.value,
    });
  } catch (e) {
    traces.value = [];
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    loading.value = false;
  }
}

/** 打开链路详情：同时拉 Span 与日志。 */
async function openTrace(row: TraceRow): Promise<void> {
  active.value = row;
  drawer.value = true;
  tab.value = "spans";
  await Promise.all([loadSpans(), loadEvents()]);
}

/** 加载链路节点。 */
async function loadSpans(): Promise<void> {
  if (!active.value) {
    return;
  }
  spanLoading.value = true;
  spanMessage.value = "";
  spans.value = [];
  try {
    const result = await fetchSpans(active.value.traceProvider, active.value.traceId);
    spans.value = result?.trace?.spans ?? [];
    if (!result?.available) {
      spanMessage.value = result?.message || "该来源暂不可查询 Span";
    }
  } catch (e) {
    spanMessage.value = e instanceof Error ? e.message : String(e);
  } finally {
    spanLoading.value = false;
  }
}

/** 加载链路日志。 */
async function loadEvents(): Promise<void> {
  if (!active.value) {
    return;
  }
  eventLoading.value = true;
  events.value = [];
  try {
    const page = await fetchEvents({ traceId: active.value.traceId, limit: 50 });
    events.value = page?.items ?? [];
  } catch (e) {
    events.value = [];
  } finally {
    eventLoading.value = false;
  }
}

/** 复制链路标识。 */
async function copyTrace(traceId: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(traceId);
    msgSuccess("链路标识已复制");
  } catch (e) {
    error.value = "复制失败：请手动选择文本";
  }
}

onMounted(async () => {
  await loadApps();
  await loadTraces();
});
</script>

<style scoped>
.tr-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
  background: var(--bg-page);
  min-height: 100%;
}

.tr-copy {
  margin-left: 6px;
  cursor: pointer;
  color: var(--text-secondary);
}

.tr-copy:hover {
  color: var(--brand-500);
}

.tr-expand {
  padding: 8px 14px;
}

.tr-expand__tip {
  color: var(--text-secondary);
  font-size: 13px;
}

.tr-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
}

.tr-summary,
.tr-log-summary {
  color: var(--text-secondary);
  font-size: 13px;
}

.tr-trace-id {
  font-family: var(--font-mono, monospace);
  margin-right: 6px;
}

.tr-error-alert {
  margin-bottom: 12px;
}

.tr-log-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
}
</style>
