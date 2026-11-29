<script setup lang="ts">
import { computed, ref } from "vue";
import { ElAlert, ElButton, ElDialog, ElInput, ElOption, ElSelect } from "element-plus";
import { Delete, Plus } from "@element-plus/icons-vue";
import { readPipelineSinks, writePipelineSinks } from "../utils/pipelineForm";
import type { PipelineSinkForm } from "../utils/pipelineForm";
import type { DatalakePipeline, DatalakeSink } from "../types/datalake";
import "../styles/controls.css";

const props = defineProps<{ sinks: DatalakeSink[]; pipelines: DatalakePipeline[]; saving: boolean }>();
const emit = defineEmits<{ save: [id: string, dsl: string, overwrite: boolean] }>();
const visible = ref(false);
const editing = ref(false);
const id = ref("");
const mode = ref<"form" | "json">("form");
const dsl = ref("");
const base = ref<Record<string, unknown> | null>({});
const targets = ref<PipelineSinkForm[]>([]);
const template = ref("");
const templates = [
  { key: "blank", label: "空白配置", types: [] },
  { key: "jdbc", label: "写入数据库", types: ["jdbc"] },
  { key: "realtime", label: "实时与统计", types: ["realtime", "statistic"] },
  { key: "log", label: "日志投递", types: ["log"] },
];
const conflict = computed(() => !editing.value && props.pipelines.some(row => row.id === id.value.trim()));
const error = computed(() => {
  try {
    const value: unknown = JSON.parse(dsl.value);
    return value === null || typeof value !== "object" || Array.isArray(value) ? "配置必须是 JSON 对象" : "";
  } catch { return "JSON 格式有误，请检查配置"; }
});
const incomplete = computed(() => mode.value === "form" && targets.value.some(target => !target.type));
const warning = computed(() => {
  if (error.value) return "";
  const list = readPipelineSinks(JSON.parse(dsl.value));
  if (!list.length) return "尚未配置投递目标，当前配置不会投递数据。";
  const unknown = list.filter(target => !props.sinks.some(sink => sink.type === target.type));
  return unknown.length ? `以下目标未注册：${[...new Set(unknown.map(target => target.type))].join("、")}` : "";
});
const sinkOptions = computed(() => [...new Set([...props.sinks.map(sink => sink.type), ...targets.value.map(target => target.type).filter(Boolean)])]);

function syncForm(): void {
  try {
    const value: unknown = JSON.parse(dsl.value);
    base.value = value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch { base.value = null; }
  targets.value = base.value ? readPipelineSinks(base.value) : [];
}
function updateDsl(): void {
  if (base.value) dsl.value = writePipelineSinks(base.value, targets.value);
}
function changeMode(value: "form" | "json"): void {
  if (value === mode.value) return;
  if (mode.value === "form") updateDsl();
  mode.value = value;
  if (value === "form") syncForm();
}
function applyTemplate(key: string): void {
  const selected = templates.find(item => item.key === key);
  if (!selected) return;
  template.value = key;
  base.value = { stages: { default: { sink: selected.types.map(type => ({ type })) } } };
  dsl.value = JSON.stringify(base.value, null, 2);
  syncForm();
}
function open(row?: DatalakePipeline, clone = false): void {
  editing.value = !!row && !clone;
  id.value = row?.id ?? "";
  if (clone && row) {
    let suffix = 1;
    id.value = `${row.id}-copy`;
    while (props.pipelines.some(item => item.id === id.value)) id.value = `${row.id}-copy-${++suffix}`;
  }
  template.value = "";
  dsl.value = row?.dsl ?? '{"stages":{"default":{"sink":[]}}}';
  try { dsl.value = JSON.stringify(JSON.parse(dsl.value), null, 2); } catch { /* 原文留给 JSON 编辑器修复。 */ }
  syncForm();
  mode.value = base.value ? "form" : "json";
  visible.value = true;
}
function move(index: number, delta: number): void {
  const next = index + delta;
  if (next < 0 || next >= targets.value.length) return;
  const [target] = targets.value.splice(index, 1);
  targets.value.splice(next, 0, target);
  updateDsl();
}
function remove(index: number): void { targets.value.splice(index, 1); updateDsl(); }
function add(): void { targets.value.push({ type: "", config: {} }); updateDsl(); }
function format(): void { if (!error.value) dsl.value = JSON.stringify(JSON.parse(dsl.value), null, 2); }
function save(): void {
  if (mode.value === "form") updateDsl();
  if (id.value.trim() && !error.value && !incomplete.value) emit("save", id.value.trim(), dsl.value, conflict.value);
}
defineExpose({ open, close: () => { visible.value = false; } });
</script>

<template>
  <ElDialog v-model="visible" :title="editing ? '编辑投递配置' : '新建投递配置'" width="760px" class="pipeline-editor" :close-on-click-modal="false" :close-on-press-escape="!saving" :show-close="!saving" append-to-body>
    <div class="pe-content">
      <div class="pe-field">
        <label for="pipeline-id">配置标识</label>
        <ElInput id="pipeline-id" v-model="id" :disabled="editing || saving" maxlength="128" placeholder="例如 orders-to-warehouse" />
        <span v-if="conflict" class="pe-warning">同名配置已存在，保存前会再次确认覆盖。</span>
      </div>
      <div v-if="!editing" class="pe-field">
        <span class="pe-label">从模板开始</span>
        <div class="pe-templates">
          <button v-for="item in templates" :key="item.key" type="button" :class="{ active: template === item.key }" :disabled="saving" @click="applyTemplate(item.key)">{{ item.label }}</button>
        </div>
      </div>
      <div class="pe-mode">
        <strong>投递配置</strong>
        <div class="pe-mode-buttons" role="group" aria-label="配置编辑方式">
          <ElButton size="small" :type="mode === 'form' ? 'primary' : 'default'" :plain="mode === 'form'" :aria-pressed="mode === 'form'" :disabled="saving" @click="changeMode('form')">可视配置</ElButton>
          <ElButton size="small" :type="mode === 'json' ? 'primary' : 'default'" :plain="mode === 'json'" :aria-pressed="mode === 'json'" :disabled="saving" @click="changeMode('json')">JSON</ElButton>
        </div>
      </div>
      <template v-if="mode === 'form'">
        <ElAlert v-if="base === null" title="请切换 JSON 修复配置后再使用可视配置" type="warning" :closable="false" />
        <template v-else>
          <div v-for="(target, index) in targets" :key="index" class="pe-target">
            <div class="pe-target-head"><span class="pe-index">{{ index + 1 }}</span><strong>投递目标</strong><div class="pe-target-actions">
              <ElButton link :disabled="index === 0 || saving" @click="move(index, -1)">上移</ElButton>
              <ElButton link :disabled="index === targets.length - 1 || saving" @click="move(index, 1)">下移</ElButton>
              <ElButton link type="danger" :icon="Delete" :disabled="saving" :aria-label="`移除目标 ${index + 1}`" @click="remove(index)">移除</ElButton>
            </div></div>
            <ElSelect v-model="target.type" filterable placeholder="选择已注册的 Sink" :aria-label="`目标 ${index + 1} 类型`" :disabled="saving" @change="updateDsl">
              <ElOption v-for="type in sinkOptions" :key="type" :value="type" :label="type" />
            </ElSelect>
            <ElInput v-if="target.type === 'jdbc'" v-model="target.config.table" placeholder="目标表（使用已绑定的数据源）" aria-label="JDBC 目标表" :disabled="saving" @input="updateDsl" />
          </div>
          <div v-if="!targets.length" class="pe-empty">添加目标，定义数据要投递到哪里。</div>
          <ElButton :icon="Plus" :disabled="saving" @click="add">添加投递目标</ElButton>
          <span v-if="incomplete" class="pe-warning">请选择目标类型，或移除未配置的目标。</span>
          <p class="pe-help">按列表顺序投递；已有扩展参数完整保留，更多参数可在 JSON 中编辑。</p>
        </template>
      </template>
      <template v-else>
        <ElInput v-model="dsl" type="textarea" :rows="14" spellcheck="false" aria-label="投递 JSON 配置" class="pe-json" :disabled="saving" />
        <div class="pe-mode"><span :class="error ? 'pe-warning' : 'pe-help'">{{ error || 'JSON 格式正确' }}</span><ElButton link type="primary" :disabled="!!error || saving" @click="format">格式化 JSON</ElButton></div>
      </template>
      <ElAlert v-if="warning" :title="warning" type="warning" :closable="false" show-icon />
      <p class="pe-help">这里配置数据投递目标。抓取、清洗、分支与 AI 处理在采集器的处理流程中配置；底层投递引擎暂不执行中间处理阶段。</p>
    </div>
    <template #footer><ElButton :disabled="saving" @click="visible = false">取消</ElButton><ElButton type="primary" :loading="saving" :disabled="!id.trim() || !!error || incomplete" @click="save">保存配置</ElButton></template>
  </ElDialog>
</template>

<style scoped>
.pe-content, .pe-field { display: flex; flex-direction: column; gap: var(--space-3); min-width: 0; }
.pe-content { gap: var(--space-5); }
.pe-field > label, .pe-label { font-size: var(--font-size-body); color: var(--text-secondary); font-weight: 600; }
.pe-mode, .pe-target-head, .pe-target-actions, .pe-templates { display: flex; align-items: center; gap: var(--space-2); }
.pe-mode { justify-content: space-between; }
.pe-mode-buttons { display: flex; gap: var(--space-1); }
.pe-mode-buttons :deep(.el-button + .el-button) { margin-left: 0; }
.pe-templates { flex-wrap: wrap; }
.pe-templates button { padding: var(--space-2) var(--space-3); background: var(--bg-container); color: var(--text-secondary); border: 1px solid var(--border-default); border-radius: var(--radius-md); cursor: pointer; font: inherit; }
.pe-templates button.active { color: var(--brand-600); border-color: var(--brand-500); background: var(--brand-50); }
.pe-target { display: grid; gap: var(--space-3); border: 1px solid var(--border-default); border-radius: var(--radius-lg); padding: var(--space-4); }
.pe-target-head { min-width: 0; }
.pe-target-actions { margin-left: auto; }
.pe-target-actions :deep(.el-button + .el-button) { margin-left: 0; }
.pe-index { display: grid; place-items: center; width: 24px; height: 24px; border-radius: var(--radius-sm); background: var(--brand-50); color: var(--brand-600); font-variant-numeric: tabular-nums; }
.pe-help, .pe-empty { font-size: var(--font-size-small); color: var(--text-tertiary); line-height: 1.7; margin: 0; }
.pe-empty { padding: var(--space-6); text-align: center; background: var(--bg-fill); border-radius: var(--radius-md); }
.pe-warning { color: var(--sev-p2-text); font-size: var(--font-size-small); }
.pe-json :deep(textarea) { font-family: var(--font-family-mono); font-size: var(--font-size-small); line-height: 1.7; }
button:focus-visible { outline: 2px solid var(--brand-500); outline-offset: 2px; }
</style>

<style>
.el-dialog.pipeline-editor:not(.re-dialog):not(.koi-dialog-shell) { max-width: calc(100vw - var(--space-6)); max-height: calc(100dvh - var(--space-4) - var(--space-4)); margin: var(--space-4) auto; margin-top: var(--space-4) !important; display: flex; flex-direction: column; overflow: hidden; }
.el-dialog.pipeline-editor:not(.re-dialog):not(.koi-dialog-shell) > .el-dialog__header,
.el-dialog.pipeline-editor:not(.re-dialog):not(.koi-dialog-shell) > .el-dialog__footer { flex: 0 0 auto; }
.el-dialog.pipeline-editor:not(.re-dialog):not(.koi-dialog-shell) > .el-dialog__body { flex: 1 1 auto; min-height: 0; overflow: auto; }
</style>
