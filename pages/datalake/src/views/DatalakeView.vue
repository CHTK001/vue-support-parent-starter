<!--
  数据中台控制台（datalake 管理面）。

  四个页签：
  - 管线管理：管线配置 CRUD（DSL JSON 原文编辑，后端保存前做解析校验，前端只做即时预检）；
  - 运行统计：StatisticSink 累计吞吐与单管线计数；
  - 订阅器：已登记订阅器清单；
  - Sink：已注册 Sink 清单（类型 + 是否带数据源）。

  口径说明（如实陈述）：当前引擎执行管线中的 source 读取与 sink 投递阶段；
  filter / parser / cleaner / standardizer 等中间阶段为后续规划，配置项暂不参与
  运行。运行计数来自 StatisticSink，未注册统计 Sink 时按 0 展示。

  后端端点：spring-support-datalake-starter 的 /v2/datalake/**，仅当宿主
  datalake.enabled=true 时装配；未启用时端点 404，本页呈现「数据中台未启用」空态。
  鉴权走宿主统一接口鉴权（Bearer accessToken），删除等变更操作均有二次确认。
-->
<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import {
  ElAlert,
  ElButton,
  ElDialog,
  ElEmpty,
  ElInput,
  ElTable,
  ElTableColumn,
  ElTabPane,
  ElTabs,
  ElTag,
} from "element-plus";
import { Plus, Refresh } from "@element-plus/icons-vue";
import { message, msgError, msgSuccess } from "@repo/core";
import { DatalakeError, deletePipeline, getStats, listPipelines, listSinks, listSubscribers, savePipeline } from "../api/datalakeApi";
import type { DatalakePipeline, DatalakeSink, DatalakeStats, DatalakeSubscriber } from "../types/datalake";

defineOptions({ name: "DatalakeConsole" });

/** 当前页签 */
const activeTab = ref("pipelines");
/** 整页加载态 */
const loading = ref(false);
/** 加载失败信息（非 404 的失败；404 走 notEnabled 空态） */
const loadError = ref("");
/** 后端未启用数据中台（端点 404） */
const notEnabled = ref(false);

/** 管线清单 */
const pipelines = ref<DatalakePipeline[]>([]);
/** 运行统计快照 */
const stats = ref<DatalakeStats | null>(null);
/** 订阅器清单 */
const subscribers = ref<DatalakeSubscriber[]>([]);
/** Sink 清单 */
const sinks = ref<DatalakeSink[]>([]);

/** 新建/编辑弹层 */
const editorVisible = ref(false);
/** 是否在编辑既有管线（true 时 id 不可改） */
const editingId = ref(false);
const editorId = ref("");
const editorDsl = ref("");
const editorSaving = ref(false);

/** 弹层里对 DSL 的即时 JSON 预检（权威校验在保存时由后端完成） */
const dslError = computed<string>(() => {
  const text = editorDsl.value.trim();
  if (!text) {
    return "DSL 不能为空";
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return `JSON 解析失败：${(e as Error).message}`;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return 'DSL 必须是 JSON 对象（如 { "id": ..., "stages": ... }）';
  }
  return "";
});

/** 拉取全部管理面数据；任一端点 404 即判定「数据中台未启用」 */
async function loadAll(): Promise<void> {
  loading.value = true;
  loadError.value = "";
  const [pipelinesResult, statsResult, subscribersResult, sinksResult] = await Promise.allSettled([
    listPipelines(),
    getStats(),
    listSubscribers(),
    listSinks(),
  ]);
  const results = [pipelinesResult, statsResult, subscribersResult, sinksResult];
  const failure = results.find((item) => item.status === "rejected") as PromiseRejectedResult | undefined;
  const failureReason = failure?.reason;
  if (failureReason instanceof DatalakeError && failureReason.status === 404) {
    notEnabled.value = true;
    loading.value = false;
    return;
  }
  notEnabled.value = false;
  if (pipelinesResult.status === "fulfilled") {
    pipelines.value = Array.isArray(pipelinesResult.value) ? pipelinesResult.value : [];
  }
  if (statsResult.status === "fulfilled") {
    stats.value = statsResult.value;
  }
  if (subscribersResult.status === "fulfilled") {
    subscribers.value = Array.isArray(subscribersResult.value) ? subscribersResult.value : [];
  }
  if (sinksResult.status === "fulfilled") {
    sinks.value = Array.isArray(sinksResult.value) ? sinksResult.value : [];
  }
  if (failureReason) {
    loadError.value = failureReason instanceof Error ? failureReason.message : String(failureReason);
  }
  loading.value = false;
}

/**
 * 打开新建/编辑弹层；编辑时把 DSL 尽量格式化为缩进 JSON 便于阅读。
 *
 * @param row 既有管线行；不传即新建
 */
function openEditor(row?: DatalakePipeline): void {
  editingId.value = !!row;
  editorId.value = row?.id ?? "";
  const raw = row?.dsl ?? "";
  let pretty = raw;
  if (raw) {
    try {
      pretty = JSON.stringify(JSON.parse(raw), null, 2);
    } catch {
      pretty = raw;
    }
  }
  editorDsl.value = pretty;
  editorVisible.value = true;
}

/** 把弹层里的 DSL 文本格式化为缩进 JSON（解析失败时保留原文，由 dslError 提示） */
function formatDsl(): void {
  try {
    editorDsl.value = JSON.stringify(JSON.parse(editorDsl.value), null, 2);
  } catch {
    /* 解析失败不动原文，错误提示已在下方展示 */
  }
}

/** 保存管线（后端权威校验 DSL；失败弹后端原因） */
async function saveEditor(): Promise<void> {
  const id = editorId.value.trim();
  if (!id || dslError.value || editorSaving.value) {
    return;
  }
  editorSaving.value = true;
  try {
    await savePipeline(id, editorDsl.value);
    msgSuccess(`管线「${id}」已保存`);
    editorVisible.value = false;
    await loadAll();
  } catch (e) {
    msgError(e instanceof DatalakeError ? e.message : String(e));
  } finally {
    editorSaving.value = false;
  }
}

/** 删除管线：二次确认后提交；点取消不产生任何请求 */
async function confirmDelete(row: DatalakePipeline): Promise<void> {
  try {
    await message.confirm(`删除后管线配置与运行缓存会同步清除，确定删除「${row.id}」？`, "删除管线", "删除");
  } catch {
    return;
  }
  try {
    await deletePipeline(row.id);
    msgSuccess(`管线「${row.id}」已删除`);
    await loadAll();
  } catch (e) {
    msgError(e instanceof DatalakeError ? e.message : String(e));
  }
}

/** 计数千展示：空值/非法值按 0 */
function formatCount(value?: number): string {
  return typeof value === "number" && Number.isFinite(value) ? value.toLocaleString() : "0";
}

/** 时间展示：兼容毫秒时间戳与 ISO 字符串，空值显示 - */
function formatTime(value?: number | string | null): string {
  if (value === undefined || value === null || value === "") {
    return "-";
  }
  const date = typeof value === "number" ? new Date(value) : new Date(String(value).replace(" ", "T"));
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

/** 订阅主题展示：空集合按「全部主题」口径 */
function formatTopics(topics?: string[] | null): string {
  if (!Array.isArray(topics) || topics.length === 0) {
    return "全部主题";
  }
  return topics.join("、");
}

/** 新建弹层的 DSL 示例（与后端 PipelineConfig 结构一致） */
const DSL_PLACEHOLDER = `{
  "id": "pipeline-001",
  "stages": {
    "default": {
      "filter": [{ "name": "null-filter" }],
      "parser": [{ "name": "json" }],
      "sink": [{ "type": "jdbc" }, { "type": "realtime" }]
    }
  }
}`;

onMounted(() => {
  void loadAll();
});
</script>

<template>
  <!-- 未启用空态：后端未装配 DatalakeManageController（datalake.enabled=false）时端点 404 -->
  <div v-if="notEnabled" class="dl-page dl-page--empty">
    <el-empty description="数据中台未启用">
      <div class="dl-empty-hint">
        后端未开启数据中台能力（datalake.enabled=false），管理端点不可达。
        如需使用，请在后端开启 datalake.enabled 后刷新本页。
      </div>
    </el-empty>
  </div>

  <div v-else class="dl-page">
    <header class="dl-head">
      <div class="dl-head-text">
        <h2 class="dl-title">数据中台</h2>
        <p class="dl-sub">管线配置、运行统计、订阅器与 Sink 清单；运行计数来自 StatisticSink。</p>
      </div>
      <el-button :icon="Refresh" :loading="loading" @click="loadAll">刷新</el-button>
    </header>

    <el-alert v-if="loadError" class="dl-alert" type="error" :title="loadError" :closable="false" show-icon />

    <el-tabs v-model="activeTab" class="dl-tabs">
      <!-- 管线管理 -->
      <el-tab-pane label="管线管理" name="pipelines">
        <div class="dl-toolbar">
          <span class="dl-toolbar-note">
            共 {{ pipelines.length }} 条管线；引擎执行 source 读取与 sink 投递，中间阶段（filter/parser/cleaner/standardizer）暂不参与运行。
          </span>
          <el-button type="primary" :icon="Plus" @click="openEditor()">新建管线</el-button>
        </div>
        <el-table :data="pipelines" class="dl-table">
          <el-table-column prop="id" label="管线 ID" min-width="200" show-overflow-tooltip />
          <el-table-column label="运行计数" width="120" align="right">
            <template #default="{ row }">
              <span class="dl-num">{{ formatCount(row.count) }}</span>
            </template>
          </el-table-column>
          <el-table-column label="创建时间" width="180">
            <template #default="{ row }">{{ formatTime(row.gmtCreate) }}</template>
          </el-table-column>
          <el-table-column label="修改时间" width="180">
            <template #default="{ row }">{{ formatTime(row.gmtModified) }}</template>
          </el-table-column>
          <el-table-column label="操作" width="140" fixed="right">
            <template #default="{ row }">
              <el-button link type="primary" @click="openEditor(row as DatalakePipeline)">编辑</el-button>
              <el-button link type="danger" @click="confirmDelete(row as DatalakePipeline)">删除</el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-tab-pane>

      <!-- 运行统计 -->
      <el-tab-pane label="运行统计" name="stats">
        <div class="dl-stats">
          <div class="dl-stat">
            <div class="dl-stat-label">累计投递</div>
            <div class="dl-stat-value">{{ formatCount(stats?.total) }}</div>
          </div>
          <div class="dl-stat">
            <div class="dl-stat-label">管线数</div>
            <div class="dl-stat-value">{{ formatCount(stats?.pipelines) }}</div>
          </div>
          <div class="dl-stat">
            <div class="dl-stat-label">订阅器</div>
            <div class="dl-stat-value">{{ formatCount(stats?.subscribers) }}</div>
          </div>
          <div class="dl-stat">
            <div class="dl-stat-label">Sink</div>
            <div class="dl-stat-value">{{ formatCount(stats?.sinks) }}</div>
          </div>
        </div>
        <el-table :data="stats?.perPipeline ?? []" class="dl-table">
          <el-table-column prop="id" label="管线 ID" min-width="200" show-overflow-tooltip />
          <el-table-column label="累计投递" width="160" align="right">
            <template #default="{ row }">
              <span class="dl-num">{{ formatCount(row.count) }}</span>
            </template>
          </el-table-column>
        </el-table>
      </el-tab-pane>

      <!-- 订阅器 -->
      <el-tab-pane label="订阅器" name="subscribers">
        <el-table :data="subscribers" class="dl-table">
          <el-table-column prop="subscriberId" label="订阅器 ID" min-width="220" show-overflow-tooltip />
          <el-table-column label="订阅主题" min-width="260">
            <template #default="{ row }">{{ formatTopics(row.topics) }}</template>
          </el-table-column>
        </el-table>
      </el-tab-pane>

      <!-- Sink 清单 -->
      <el-tab-pane label="Sink" name="sinks">
        <el-table :data="sinks" class="dl-table">
          <el-table-column prop="type" label="类型" min-width="180" />
          <el-table-column label="绑定数据源" width="140">
            <template #default="{ row }">
              <el-tag :type="row.hasDataSource ? 'success' : 'info'" size="small">
                {{ row.hasDataSource ? "已绑定" : "未绑定" }}
              </el-tag>
            </template>
          </el-table-column>
        </el-table>
      </el-tab-pane>
    </el-tabs>

    <!-- 新建/编辑管线：前端只做 JSON 即时预检，权威校验在保存时由后端完成 -->
    <el-dialog
      v-model="editorVisible"
      :title="editingId ? `编辑管线「${editorId}」` : '新建管线'"
      width="720px"
      :close-on-click-modal="false"
      append-to-body
    >
      <div class="dl-field">
        <label class="dl-field-label">管线 ID</label>
        <el-input v-model="editorId" :disabled="editingId" maxlength="128" placeholder="管线唯一标识，如 pipeline-001" />
      </div>
      <div class="dl-field">
        <label class="dl-field-label">管线 DSL（JSON）</label>
        <el-input
          v-model="editorDsl"
          type="textarea"
          :rows="14"
          spellcheck="false"
          class="dl-dsl-input"
          :placeholder="DSL_PLACEHOLDER"
        />
        <div class="dl-field-help">
          <el-button link size="small" type="primary" @click="formatDsl">格式化 JSON</el-button>
          <span v-if="dslError" class="dl-dsl-error">{{ dslError }}</span>
          <span v-else-if="editorDsl.trim()" class="dl-dsl-ok">JSON 校验通过</span>
        </div>
      </div>
      <el-alert
        type="info"
        :closable="false"
        show-icon
        title="口径说明"
        description="当前引擎执行 source 读取与 sink 投递阶段；filter / parser / cleaner / standardizer 等中间阶段为后续规划，配置暂不参与运行。"
      />
      <template #footer>
        <el-button @click="editorVisible = false">取消</el-button>
        <el-button
          type="primary"
          :loading="editorSaving"
          :disabled="!!dslError || !editorId.trim() || !editorDsl.trim()"
          @click="saveEditor"
        >
          保存
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.dl-page {
  padding: 16px 20px 24px;
}

.dl-page--empty {
  min-height: 60vh;
  display: flex;
  align-items: center;
  justify-content: center;
}

.dl-empty-hint {
  max-width: 420px;
  color: var(--el-text-color-secondary, #909399);
  font-size: 13px;
  line-height: 1.7;
  text-align: center;
}

.dl-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 12px;
}

.dl-title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
}

.dl-sub {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--el-text-color-secondary, #909399);
}

.dl-alert {
  margin-bottom: 12px;
}

.dl-tabs {
  padding: 8px 16px 16px;
  background: var(--el-bg-color, #fff);
  border-radius: 8px;
}

.dl-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin: 4px 0 12px;
}

.dl-toolbar-note {
  font-size: 12px;
  color: var(--el-text-color-secondary, #909399);
}

.dl-table {
  width: 100%;
}

.dl-num {
  font-variant-numeric: tabular-nums;
}

.dl-stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  margin: 4px 0 16px;
}

.dl-stat {
  padding: 14px 16px;
  border: 1px solid var(--el-border-color-lighter, #ebeef5);
  border-radius: 8px;
}

.dl-stat-label {
  font-size: 12px;
  color: var(--el-text-color-secondary, #909399);
}

.dl-stat-value {
  margin-top: 6px;
  font-size: 24px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.dl-field {
  margin-bottom: 14px;
}

.dl-field-label {
  display: block;
  margin-bottom: 6px;
  font-size: 13px;
  color: var(--el-text-color-regular, #606266);
}

.dl-dsl-input :deep(textarea) {
  font-family: var(--el-font-family-mono, "JetBrains Mono", Consolas, monospace);
  font-size: 12px;
  line-height: 1.6;
}

.dl-field-help {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 4px;
  font-size: 12px;
}

.dl-dsl-error {
  color: var(--el-color-danger, #f56c6c);
}

.dl-dsl-ok {
  color: var(--el-color-success, #67c23a);
}
</style>
