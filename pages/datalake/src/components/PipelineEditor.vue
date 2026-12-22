<script setup lang="ts">
import { computed, ref } from "vue";
import { ElAlert, ElButton, ElDialog, ElInput, ElOption, ElSelect, ElTag } from "element-plus";
import { Delete, Plus } from "@element-plus/icons-vue";
import {
  PIPELINE_STAGES,
  STAGE_LABELS,
  readPipelineSinks,
  readPipelineStages,
  writePipelineStages,
} from "../utils/pipelineForm";
import type { PipelineProcessorForm, PipelineSinkForm } from "../utils/pipelineForm";
import type { DatalakePipeline, DatalakeSink, DatalakeStage } from "../types/datalake";
import "../styles/controls.css";

const props = defineProps<{
  sinks: DatalakeSink[];
  stages: DatalakeStage[];
  pipelines: DatalakePipeline[];
  saving: boolean;
}>();
const emit = defineEmits<{ save: [id: string, dsl: string, overwrite: boolean] }>();
const visible = ref(false);
const editing = ref(false);
const id = ref("");
const mode = ref<"form" | "json">("form");
const dsl = ref("");
const base = ref<Record<string, unknown> | null>({});
const targets = ref<PipelineSinkForm[]>([]);
const processors = ref<Record<string, PipelineProcessorForm[]>>({});
/** 决策段在表单中的最小配置；完整选项与等级仍可在 JSON 模式补齐 */
const decisionQuestions = computed(() => processors.value.decision ?? []);
const template = ref("");
const saveError = ref("");
interface EditorTemplate {
  key: string;
  label: string;
  stages: Record<string, string[]>;
  types: string[];
}
const templates: EditorTemplate[] = [
  { key: "blank", label: "空白配置", stages: {}, types: [] },
  { key: "clean", label: "清洗后入库", stages: { filter: ["null"], parser: ["json"], cleaner: ["trim", "drop-empty"] }, types: ["jdbc"] },
  { key: "jdbc", label: "写入数据库", stages: {}, types: ["jdbc"] },
  { key: "realtime", label: "实时与统计", stages: {}, types: ["realtime", "statistic"] },
  { key: "log", label: "日志投递", stages: {}, types: ["log"] },
];
const conflict = computed(() => !editing.value && props.pipelines.some(row => row.id === id.value.trim()));
const error = computed(() => {
  try {
    const value: unknown = JSON.parse(dsl.value);
    return value === null || typeof value !== "object" || Array.isArray(value) ? "配置必须是 JSON 对象" : "";
  } catch { return "JSON 格式有误，请检查配置"; }
});
function decisionConfigValid(item: PipelineProcessorForm): boolean {
  if (!item.type.trim() || !String(item.config.instructions ?? "").trim()) return false;
  const type = String(item.config.type ?? "noul");
  const criteria = item.config.criteria;
  const levels = item.config.levels;
  if (type === "choice") {
    if (!criteria || typeof criteria !== "object" || Array.isArray(criteria)) return false;
    const entries = Object.entries(criteria as Record<string, unknown>);
    return entries.length >= 1
      && entries.length <= 255
      && entries.every(([key, value]) => key.trim() !== "" && String(value ?? "").trim() !== "");
  }
  if (type === "score") {
    return Array.isArray(levels)
      && levels.length >= 2
      && levels.length <= 10
      && levels.every((level) => String(level ?? "").trim() !== "")
      && new Set(levels.map((level) => String(level).trim())).size === levels.length;
  }
  if (type !== "noul") return false;
  if (criteria === undefined || criteria === null) return true;
  if (typeof criteria !== "object" || Array.isArray(criteria)) return false;
  return Object.keys(criteria as Record<string, unknown>).every((key) => key === "true" || key === "false");
}

const incomplete = computed(() => mode.value === "form" && (
  targets.value.some(target => !target.type)
  || PIPELINE_STAGES.filter(stage => stage !== "decision").some(stage => (processors.value[stage] ?? []).some(item => !item.type))
  || decisionQuestions.value.some(item => !decisionConfigValid(item))
  || new Set(decisionQuestions.value.map((item) => item.type.trim()).filter(Boolean)).size !== decisionQuestions.value.filter((item) => item.type.trim()).length
));
const warning = computed(() => {
  if (error.value) return "";
  const list = readPipelineSinks(JSON.parse(dsl.value));
  if (!list.length) return "尚未配置投递目标，当前配置不会投递数据。";
  const unknown = list.filter(target => !props.sinks.some(sink => sink.type === target.type));
  return unknown.length ? `以下目标未注册：${[...new Set(unknown.map(target => target.type))].join("、")}` : "";
});
const stageWarning = computed(() => {
  if (error.value) return "";
  const declared = readPipelineStages(JSON.parse(dsl.value));
  const missing: string[] = [];
  const unavailable: string[] = [];
  for (const stage of PIPELINE_STAGES.filter(name => name !== "decision")) {
    for (const item of declared[stage] ?? []) {
      if (!item.type) continue;
      const row = props.stages.find(entry => entry.stage === stage && entry.type === item.type);
      const label = `${STAGE_LABELS[stage] ?? stage}:${item.type}`;
      if (!row) missing.push(label);
      else if (row.available === false) unavailable.push(label);
    }
  }
  const parts: string[] = [];
  if (missing.length) parts.push(`以下处理段未注册，含它们的管线会被丢弃：${[...new Set(missing)].join("、")}`);
  if (unavailable.length) parts.push(`以下处理段当前不可用（需宿主装配对应依赖，如 AI 段的 ChatClient），含它们的管线会被丢弃：${[...new Set(unavailable)].join("、")}`);
  return parts.join("；");
});
const sinkOptions = computed(() => [...new Set([...props.sinks.map(sink => sink.type), ...targets.value.map(target => target.type).filter(Boolean)])]);
/** 某个段可选的实现名（来自服务端注册的处理段） */
function stageOptions(stage: string): string[] {
  return [...new Set(props.stages.filter(row => row.stage === stage).map(row => row.type))];
}
/** 该实现当前是否可运行（缺省视为可用，后端 available 明确为 false 才判定不可用） */
function stageUsable(stage: string, type: string): boolean {
  return props.stages.find(row => row.stage === stage && row.type === type)?.available !== false;
}
/** 下拉项文案：不可用实现带标注，避免选了才在保存后静默丢数据 */
function stageOptionLabel(stage: string, type: string): string {
  return stageUsable(stage, type) ? type : `${type}（当前不可用）`;
}

function syncForm(): void {
  try {
    const value: unknown = JSON.parse(dsl.value);
    base.value = value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch { base.value = null; }
  targets.value = base.value ? readPipelineSinks(base.value) : [];
  processors.value = base.value ? readPipelineStages(base.value) : {};
}
function updateDsl(): void {
  if (base.value) dsl.value = writePipelineStages(base.value, processors.value, targets.value);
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
  const defaultStage: Record<string, unknown> = { sink: selected.types.map(type => ({ type })) };
  for (const [stage, names] of Object.entries(selected.stages) as Array<[string, string[]]>) {
    defaultStage[stage] = names.map(name => ({ name }));
  }
  base.value = { stages: { default: defaultStage } };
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
function addProcessor(stage: string): void {
  const list = processors.value[stage] ?? (processors.value[stage] = []);
  list.push({ type: "", config: {} });
  updateDsl();
}
function removeProcessor(stage: string, index: number): void {
  processors.value[stage]?.splice(index, 1);
  updateDsl();
}
function moveProcessor(stage: string, index: number, delta: number): void {
  const list = processors.value[stage];
  if (!list) return;
  const next = index + delta;
  if (next < 0 || next >= list.length) return;
  const [item] = list.splice(index, 1);
  list.splice(next, 0, item);
  updateDsl();
}
function addDecision(): void {
  const list = processors.value.decision ?? (processors.value.decision = []);
  list.push({ type: "", config: { type: "noul", instructions: "" } });
  updateDsl();
}
function removeDecision(index: number): void {
  processors.value.decision?.splice(index, 1);
  updateDsl();
}
function setDecisionType(index: number, value: string): void {
  const item = processors.value.decision?.[index];
  if (!item) return;
  item.config.type = value;
  if (value === "score") {
    delete item.config.criteria;
    if (!Array.isArray(item.config.levels) || !(item.config.levels as unknown[]).length) {
      item.config.levels = ["低", "中", "高"];
    }
  } else if (value === "choice") {
    delete item.config.levels;
    const criteria = item.config.criteria;
    if (!criteria || typeof criteria !== "object" || Array.isArray(criteria) || !Object.keys(criteria as Record<string, unknown>).length) {
      item.config.criteria = { A: "" };
    }
  } else {
    delete item.config.levels;
    const criteria = item.config.criteria;
    if (criteria && typeof criteria === "object" && !Array.isArray(criteria)) {
      item.config.criteria = Object.fromEntries(
        Object.entries(criteria as Record<string, unknown>).filter(([key]) => key === "true" || key === "false"),
      );
      if (!Object.keys(item.config.criteria as Record<string, unknown>).length) delete item.config.criteria;
    } else {
      delete item.config.criteria;
    }
  }
  updateDsl();
}

interface DecisionOptionDraft { key: string; value: string }

function decisionOptions(item: PipelineProcessorForm): DecisionOptionDraft[] {
  const criteria = item.config.criteria;
  if (!criteria || typeof criteria !== "object" || Array.isArray(criteria)) return [];
  return Object.entries(criteria as Record<string, unknown>).map(([key, value]) => ({ key, value: String(value ?? "") }));
}

function setDecisionOptions(item: PipelineProcessorForm, options: DecisionOptionDraft[]): void {
  item.config.criteria = Object.fromEntries(options.map((option) => [option.key, option.value]));
  updateDsl();
}

function addDecisionOption(item: PipelineProcessorForm): void {
  setDecisionOptions(item, [...decisionOptions(item), { key: "", value: "" }]);
}

function removeDecisionOption(item: PipelineProcessorForm, index: number): void {
  setDecisionOptions(item, decisionOptions(item).filter((_, optionIndex) => optionIndex !== index));
}

function decisionLevels(item: PipelineProcessorForm): string[] {
  return Array.isArray(item.config.levels) ? (item.config.levels as unknown[]).map((level) => String(level ?? "")) : [];
}

function setDecisionLevels(item: PipelineProcessorForm, levels: string[]): void {
  item.config.levels = levels;
  updateDsl();
}

function addDecisionLevel(item: PipelineProcessorForm): void {
  setDecisionLevels(item, [...decisionLevels(item), ""]);
}

function removeDecisionLevel(item: PipelineProcessorForm, index: number): void {
  setDecisionLevels(item, decisionLevels(item).filter((_, levelIndex) => levelIndex !== index));
}

function moveDecisionLevel(item: PipelineProcessorForm, index: number, delta: number): void {
  const levels = decisionLevels(item);
  const next = index + delta;
  if (next < 0 || next >= levels.length) return;
  [levels[index], levels[next]] = [levels[next], levels[index]];
  setDecisionLevels(item, levels);
}
function setProcessorType(stage: string, index: number, value: string): void {
  const item = processors.value[stage]?.[index];
  if (!item) return;
  item.type = value;
  updateDsl();
}
function format(): void { if (!error.value) dsl.value = JSON.stringify(JSON.parse(dsl.value), null, 2); }
function save(): void {
  saveError.value = "";
  if (mode.value === "form") updateDsl();
  if (!id.value.trim()) { saveError.value = "请填写配置标识"; return; }
  if (error.value) { saveError.value = error.value; return; }
  if (incomplete.value) { saveError.value = "请为每个处理段与目标选择实现，或移除未配置的条目。"; return; }
  emit("save", id.value.trim(), dsl.value, conflict.value);
}
defineExpose({ open, close: () => { visible.value = false; } });
</script>

<template>
  <ElDialog v-model="visible" :title="editing ? '编辑投递配置' : '新建投递配置'" width="800px" class="pipeline-editor" :close-on-click-modal="false" :close-on-press-escape="!saving" :show-close="!saving" append-to-body>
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
          <section v-for="stage in PIPELINE_STAGES.filter((name: string) => name !== 'decision')" :key="stage" class="pe-stage">
            <div class="pe-stage-head">
              <span class="pe-stage-name">{{ STAGE_LABELS[stage] }}</span>
              <span class="pe-stage-note">
                <template v-if="stage === 'filter'">不通过即丢弃，不写入任何目标</template>
                <template v-else-if="stage === 'parser'">把原始内容解析成结构化字段</template>
                <template v-else-if="stage === 'cleaner'">去空白、删空值等噪声清理</template>
                <template v-else>统一字段名与命名风格</template>
              </span>
              <ElButton class="pe-stage-add" :icon="Plus" :disabled="saving || !stageOptions(stage).length" :aria-label="`添加${STAGE_LABELS[stage]}处理段`" @click="addProcessor(stage)">添加</ElButton>
            </div>
            <p v-if="!stageOptions(stage).length" class="pe-help pe-stage-empty">服务端未注册该段的实现，当前无法添加。</p>
            <div v-for="(item, index) in (processors[stage] ?? [])" :key="index" class="pe-processor">
              <span class="pe-index">{{ index + 1 }}</span>
              <ElSelect
                :model-value="item.type"
                filterable
                placeholder="选择实现"
                :aria-label="`${STAGE_LABELS[stage]} ${index + 1} 实现`"
                :disabled="saving"
                @update:model-value="(value: string) => setProcessorType(stage, index, value)"
              >
                <ElOption
                  v-for="name in stageOptions(stage)"
                  :key="name"
                  :value="name"
                  :label="stageOptionLabel(stage, name)"
                  :disabled="!stageUsable(stage, name)"
                />
              </ElSelect>
              <div class="pe-processor-actions">
                <ElButton link :disabled="index === 0 || saving" @click="moveProcessor(stage, index, -1)">上移</ElButton>
                <ElButton link :disabled="index === (processors[stage]?.length ?? 0) - 1 || saving" @click="moveProcessor(stage, index, 1)">下移</ElButton>
                <ElButton link type="danger" :icon="Delete" :disabled="saving" :aria-label="`移除${STAGE_LABELS[stage]} ${index + 1}`" @click="removeProcessor(stage, index)">移除</ElButton>
              </div>
            </div>
          </section>

          <section class="pe-stage pe-stage--decision">
            <div class="pe-stage-head">
              <span class="pe-stage-name">决策</span>
              <span class="pe-stage-note">调用已装配的决策模型判定；未配置决策渠道时数据会被丢弃并留痕</span>
              <ElButton class="pe-stage-add" :icon="Plus" :disabled="saving" aria-label="添加决策问题" @click="addDecision">添加</ElButton>
            </div>
            <div v-for="(item, index) in decisionQuestions" :key="index" class="pe-target pe-decision">
              <div class="pe-target-head">
                <span class="pe-index">{{ index + 1 }}</span><strong>决策问题</strong>
                <div class="pe-target-actions">
                  <ElButton link type="danger" :icon="Delete" :disabled="saving" :aria-label="`移除决策问题 ${index + 1}`" @click="removeDecision(index)">移除</ElButton>
                </div>
              </div>
              <ElInput v-model="item.type" placeholder="问题名（例如 route）" :aria-label="`决策问题 ${index + 1} 名称`" :disabled="saving" @input="updateDsl" />
              <ElSelect :model-value="String(item.config.type ?? 'noul')" :disabled="saving" :aria-label="`决策问题 ${index + 1} 类型`" @update:model-value="(value: string) => setDecisionType(index, value)">
                <ElOption label="是非（noul）" value="noul" />
                <ElOption label="多选一（choice）" value="choice" />
                <ElOption label="分级（score）" value="score" />
              </ElSelect>
              <ElInput :model-value="String(item.config.instructions ?? '')" type="textarea" :rows="2" placeholder="题面说明：模型需要根据什么证据判定？" :aria-label="`决策问题 ${index + 1} 题面`" :disabled="saving" @update:model-value="(value: string) => { item.config.instructions = value; updateDsl(); }" />
              <ElInput :model-value="String(item.config.outputField ?? '')" placeholder="结论写入字段（留空写 _decision.<问题名>）" :aria-label="`决策问题 ${index + 1} 输出字段`" :disabled="saving" @update:model-value="(value: string) => { item.config.outputField = value || undefined; updateDsl(); }" />
              <ElInput :model-value="item.config.dropWhen === undefined ? '' : String(item.config.dropWhen)" placeholder="命中此结论值时丢弃（留空不丢弃）" :aria-label="`决策问题 ${index + 1} 丢弃值`" :disabled="saving" @update:model-value="(value: string) => { item.config.dropWhen = value === '' ? undefined : value; updateDsl(); }" />
              <template v-if="String(item.config.type ?? 'noul') === 'choice'">
                <div v-for="(option, optionIndex) in decisionOptions(item)" :key="optionIndex" class="pe-decision-option">
                  <ElInput
                    :model-value="option.key"
                    placeholder="选项键（如 A）"
                    :aria-label="`决策问题 ${index + 1} 选项 ${optionIndex + 1} 键`"
                    :disabled="saving"
                    @update:model-value="(value: string) => { const next = decisionOptions(item); next[optionIndex] = { ...next[optionIndex], key: value }; setDecisionOptions(item, next); }"
                  />
                  <ElInput
                    :model-value="option.value"
                    placeholder="选项说明"
                    :aria-label="`决策问题 ${index + 1} 选项 ${optionIndex + 1} 说明`"
                    :disabled="saving"
                    @update:model-value="(value: string) => { const next = decisionOptions(item); next[optionIndex] = { ...next[optionIndex], value }; setDecisionOptions(item, next); }"
                  />
                  <ElButton link type="danger" :icon="Delete" :disabled="saving || decisionOptions(item).length <= 1" :aria-label="`移除决策问题 ${index + 1} 选项 ${optionIndex + 1}`" @click="removeDecisionOption(item, optionIndex)">移除</ElButton>
                </div>
                <ElButton size="small" :disabled="saving" @click="addDecisionOption(item)">添加选项</ElButton>
                <p class="pe-help">至少保留 1 个选项，键和说明都不能为空；最多 255 项。</p>
              </template>
              <template v-else-if="String(item.config.type ?? 'noul') === 'score'">
                <div v-for="(level, levelIndex) in decisionLevels(item)" :key="levelIndex" class="pe-decision-option">
                  <ElInput
                    :model-value="level"
                    placeholder="等级名（从低到高）"
                    :aria-label="`决策问题 ${index + 1} 等级 ${levelIndex + 1}`"
                    :disabled="saving"
                    @update:model-value="(value: string) => { const next = decisionLevels(item); next[levelIndex] = value; setDecisionLevels(item, next); }"
                  />
                  <ElButton link :disabled="saving || levelIndex === 0" :aria-label="`上移决策问题 ${index + 1} 等级 ${levelIndex + 1}`" @click="moveDecisionLevel(item, levelIndex, -1)">上移</ElButton>
                  <ElButton link :disabled="saving || levelIndex === decisionLevels(item).length - 1" :aria-label="`下移决策问题 ${index + 1} 等级 ${levelIndex + 1}`" @click="moveDecisionLevel(item, levelIndex, 1)">下移</ElButton>
                  <ElButton link type="danger" :icon="Delete" :disabled="saving || decisionLevels(item).length <= 2" :aria-label="`移除决策问题 ${index + 1} 等级 ${levelIndex + 1}`" @click="removeDecisionLevel(item, levelIndex)">移除</ElButton>
                </div>
                <ElButton size="small" :disabled="saving || decisionLevels(item).length >= 10" @click="addDecisionLevel(item)">添加等级</ElButton>
                <p class="pe-help">保留 2–10 个不重复的等级，列表顺序就是从低到高。</p>
              </template>
              <template v-else>
                <div class="pe-decision-option">
                  <ElInput
                    :model-value="String((item.config.criteria as Record<string, unknown> | undefined)?.true ?? '')"
                    placeholder="为 true 的结论说明（可选）"
                    :aria-label="`决策问题 ${index + 1} true 说明`"
                    :disabled="saving"
                    @update:model-value="(value: string) => { const criteria = { ...((item.config.criteria as Record<string, unknown> | undefined) ?? {}), true: value }; item.config.criteria = criteria; updateDsl(); }"
                  />
                  <ElInput
                    :model-value="String((item.config.criteria as Record<string, unknown> | undefined)?.false ?? '')"
                    placeholder="为 false 的结论说明（可选）"
                    :aria-label="`决策问题 ${index + 1} false 说明`"
                    :disabled="saving"
                    @update:model-value="(value: string) => { const criteria = { ...((item.config.criteria as Record<string, unknown> | undefined) ?? {}), false: value }; item.config.criteria = criteria; updateDsl(); }"
                  />
                </div>
              </template>
            </div>
            <div v-if="!decisionQuestions.length" class="pe-empty">不加决策段时数据按原顺序处理。</div>
          </section>

          <section class="pe-stage pe-stage--sink">
            <div class="pe-stage-head">
              <span class="pe-stage-name">投递目标</span>
              <span class="pe-stage-note">处理完成后按顺序写入每个目标</span>
              <ElButton class="pe-stage-add" :icon="Plus" :disabled="saving" @click="add">添加</ElButton>
            </div>
            <div v-for="(target, index) in targets" :key="index" class="pe-target">
              <div class="pe-target-head"><span class="pe-index">{{ index + 1 }}</span><strong>投递目标</strong><div class="pe-target-actions">
                <ElButton link :disabled="index === 0 || saving" @click="move(index, -1)">上移</ElButton>
                <ElButton link :disabled="index === targets.length - 1 || saving" @click="move(index, 1)">下移</ElButton>
                <ElButton link type="danger" :icon="Delete" :disabled="saving" :aria-label="`移除目标 ${index + 1}`" @click="remove(index)">移除</ElButton>
              </div></div>
              <ElSelect v-model="target.type" filterable placeholder="选择已注册的 Sink" :aria-label="`目标 ${index + 1} 类型`" :disabled="saving" @change="updateDsl">
                <ElOption v-for="type in sinkOptions" :key="type" :value="type" :label="type" />
              </ElSelect>
              <ElInput v-if="target.type === 'jdbc'" :model-value="String(target.config.table ?? '')" placeholder="目标表（使用已绑定的数据源）" aria-label="JDBC 目标表" :disabled="saving" @update:model-value="(value: string) => { target.config.table = value; updateDsl(); }" />
              <template v-if="target.type === 'jdbc'">
                <ElSelect :model-value="String(target.config.shardKey ?? '')" placeholder="分表粒度（留空单表）" aria-label="JDBC 分表粒度" :disabled="saving" @update:model-value="(value: string) => { if (value) { target.config.shardKey = value; } else { delete target.config.shardKey; } updateDsl(); }">
                  <ElOption label="单表（不分表）" value="" />
                  <ElOption label="按天（默认）" value="DAY" />
                  <ElOption label="按月" value="MONTH" />
                  <ElOption label="按小时" value="HOUR" />
                  <ElOption label="按数字ID" value="NUMBER" />
                </ElSelect>
                <ElInput v-if="target.config.shardKey" :model-value="String(target.config.shardColumn ?? '')" placeholder="分片列（时间型缺省 ingest_time，数字型必填整数列）" aria-label="JDBC 分片列" :disabled="saving" @update:model-value="(value: string) => { target.config.shardColumn = value || undefined; updateDsl(); }" />
                <ElInput v-if="target.config.shardKey === 'NUMBER'" :model-value="target.config.shardSize === undefined ? '' : String(target.config.shardSize)" placeholder="每片行数上限（缺省 100000）" aria-label="JDBC 每片行数上限" :disabled="saving" @update:model-value="(value: string) => { target.config.shardSize = value === '' ? undefined : Number(value); updateDsl(); }" />
                <p v-if="target.config.shardKey" class="pe-help">物理表按粒度自动补建；时间型缺分片列时用接收时刻落片，数字型只接受整数或数字字符串。</p>
              </template>
            </div>
            <div v-if="!targets.length" class="pe-empty">添加目标，定义数据要投递到哪里。</div>
            <span v-if="incomplete" class="pe-warning">请为每个处理段与目标选择实现，或移除未配置的条目。</span>
            <p class="pe-help">处理段按 过滤 → 解析 → 清洗 → 标准化 顺序执行；已注册的段会真实执行，未注册的条目会让该条数据被丢弃。更多参数可在 JSON 中编辑。</p>
          </section>
        </template>
      </template>
      <template v-else>
        <ElInput v-model="dsl" type="textarea" :rows="14" spellcheck="false" aria-label="投递 JSON 配置" class="pe-json" :disabled="saving" />
        <div class="pe-mode"><span :class="error ? 'pe-warning' : 'pe-help'">{{ error || 'JSON 格式正确' }}</span><ElButton link type="primary" :disabled="!!error || saving" @click="format">格式化 JSON</ElButton></div>
      </template>
      <ElAlert v-if="saveError" :title="saveError" type="error" :closable="false" show-icon />
      <ElAlert v-if="warning" :title="warning" type="warning" :closable="false" show-icon />
      <ElAlert v-if="stageWarning" :title="stageWarning" type="error" :closable="false" show-icon />
      <p class="pe-help">
        <ElTag size="small" type="info">编排在数据湖内执行</ElTag>
        数据抓取侧只负责投递到本管线；清洗、解析、标准化与落地都在这里完成。
      </p>
    </div>
    <template #footer><ElButton :disabled="saving" @click="visible = false">取消</ElButton><ElButton type="primary" :loading="saving" :disabled="!id.trim() || !!error || incomplete" @click="save">保存配置</ElButton></template>
  </ElDialog>
</template>

<style scoped>
.pe-content, .pe-field { display: flex; flex-direction: column; gap: var(--dl-space-3, var(--space-3)); min-width: 0; }
.pe-content { gap: var(--dl-space-5, var(--space-5)); }
.pe-field > label, .pe-label { font-size: var(--font-size-body); color: var(--text-secondary); font-weight: 600; }
.pe-mode, .pe-target-head, .pe-target-actions, .pe-templates, .pe-stage-head, .pe-processor, .pe-processor-actions { display: flex; align-items: center; gap: var(--dl-space-2, var(--space-2)); }
.pe-mode { justify-content: space-between; }
.pe-mode-buttons { display: flex; gap: var(--dl-space-1, var(--space-1)); }
.pe-mode-buttons :deep(.el-button + .el-button) { margin-left: 0; }
.pe-templates { flex-wrap: wrap; }
.pe-templates button { padding: var(--dl-space-2, var(--space-2)) var(--dl-space-3, var(--space-3)); background: var(--bg-container); color: var(--text-secondary); border: 1px solid var(--border-default); border-radius: var(--radius-md); cursor: pointer; font: inherit; }
.pe-templates button.active { color: var(--brand-600); border-color: var(--brand-500); background: var(--brand-50); }
.pe-stage { display: flex; flex-direction: column; gap: var(--dl-space-2, var(--space-2)); border-top: 1px solid var(--border-subtle); padding-top: var(--dl-space-4, var(--space-4)); }
.pe-stage-head { min-width: 0; flex-wrap: wrap; }
.pe-stage-name { font-size: var(--font-size-body); font-weight: 600; color: var(--text-primary); min-width: 3.5em; }
.pe-stage-note { font-size: var(--font-size-small); color: var(--text-tertiary); flex: 1; min-width: 0; }
.pe-stage-add { margin-left: auto; }
.pe-stage-empty { margin: 0; }
.pe-processor { border: 1px solid var(--border-default); border-radius: var(--radius-md); padding: var(--dl-space-2, var(--space-2)) var(--dl-space-3, var(--space-3)); }
.pe-processor :deep(.el-select) { flex: 1; min-width: 0; }
.pe-processor-actions { margin-left: auto; }
.pe-processor-actions :deep(.el-button + .el-button) { margin-left: 0; }
.pe-target { display: grid; gap: var(--dl-space-3, var(--space-3)); border: 1px solid var(--border-default); border-radius: var(--radius-lg); padding: var(--dl-space-4, var(--space-4)); }
.pe-decision { margin-top: var(--dl-space-2, var(--space-2)); }
.pe-decision-option { display: flex; align-items: center; gap: var(--dl-space-2, var(--space-2)); flex-wrap: wrap; }
.pe-decision-option :deep(.el-input) { flex: 1 1 160px; min-width: 0; }
.pe-target-head { min-width: 0; }
.pe-target-actions { margin-left: auto; }
.pe-target-actions :deep(.el-button + .el-button) { margin-left: 0; }
.pe-index { display: grid; place-items: center; width: 24px; height: 24px; flex: 0 0 24px; border-radius: var(--radius-sm); background: var(--brand-50); color: var(--brand-600); font-variant-numeric: tabular-nums; }
.pe-help, .pe-empty { font-size: var(--font-size-small); color: var(--text-tertiary); line-height: 1.7; margin: 0; }
.pe-empty { padding: var(--dl-space-6, var(--space-6)); text-align: center; background: var(--bg-fill); border-radius: var(--radius-md); }
.pe-warning { color: var(--sev-p2-text); font-size: var(--font-size-small); }
.pe-json :deep(textarea) { font-family: var(--font-family-mono); font-size: var(--font-size-small); line-height: 1.7; }
button:focus-visible { outline: 2px solid var(--brand-500); outline-offset: 2px; }
</style>

<style>
.el-dialog.pipeline-editor:not(.re-dialog):not(.koi-dialog-shell) { max-width: calc(100vw - var(--dl-space-6, var(--space-6))); max-height: calc(100dvh - var(--dl-space-4, var(--space-4)) - var(--dl-space-4, var(--space-4))); margin: var(--dl-space-4, var(--space-4)) auto; margin-top: var(--dl-space-4, var(--space-4)) !important; display: flex; flex-direction: column; overflow: hidden; }
.el-dialog.pipeline-editor:not(.re-dialog):not(.koi-dialog-shell) > .el-dialog__header,
.el-dialog.pipeline-editor:not(.re-dialog):not(.koi-dialog-shell) > .el-dialog__footer { flex: 0 0 auto; }
.el-dialog.pipeline-editor:not(.re-dialog):not(.koi-dialog-shell) > .el-dialog__body { flex: 1 1 auto; min-height: 0; overflow: auto; }
</style>
