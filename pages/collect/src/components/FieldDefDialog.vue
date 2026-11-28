<!--
  采集结果字段定义：按流程 + 节点维护 collect_field。

  后端 /field/replace 是「整体替换」语义：保存某个节点时，先删该节点旧定义再写入本表内容。
  因此这里必须明确当前编辑的是哪个节点，不能让用户以为在改「全部字段」。节点下拉里的
  「流程级字段」对应后端 nodeId 为空，和节点字段是两组独立数据。

  字段名 / 列标题 / 类型 / 主键 / 长度 / 排序 / 显隐都由后端 CollectField 支持；
  保存后由调用方刷新结果表，列顺序与标题立即生效。
-->
<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { msgError, msgSuccess, msgWarning } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReDialog from "@repo/ui/re-dialog";
import ReInput from "@repo/ui/re-input";
import ReInputNumber from "@repo/ui/re-input-number";
import ReSelect from "@repo/ui/re-select";
import type { ReOption } from "@repo/ui/re-select";
import { fetchFields, getFlow, replaceFields } from "../api/collectApi";
import { confirmAction, errText } from "../composables/useCollectView";
import type { CollectFieldDef, CollectNode } from "../types/collect";

const props = defineProps<{
  modelValue: boolean;
  flowId?: number | null;
}>();

const emit = defineEmits<{
  (event: "update:modelValue", value: boolean): void;
  (event: "saved"): void;
}>();

interface EditableField {
  collectFieldName: string;
  collectFieldLabel: string;
  collectFieldType: string;
  collectFieldPrimary: number;
  collectFieldLength: number;
  collectFieldSort: number;
  collectFieldEnabled: number;
}

const TYPE_OPTIONS: ReOption[] = [
  { label: "STRING", value: "STRING" },
  { label: "INT", value: "INT" },
  { label: "LONG", value: "LONG" },
  { label: "DECIMAL", value: "DECIMAL" },
  { label: "DATE", value: "DATE" },
  { label: "TEXT", value: "TEXT" },
];

const PRIMARY_OPTIONS: ReOption[] = [
  { label: "否", value: 0 },
  { label: "是", value: 1 },
];

const ENABLED_OPTIONS: ReOption[] = [
  { label: "显示", value: 1 },
  { label: "隐藏", value: 0 },
];

const loading = ref(false);
const loadingNodes = ref(false);
const saving = ref(false);
const fieldsReady = ref(false);
const loadError = ref("");
const nodes = ref<CollectNode[]>([]);
const selectedNode = ref("");
const fields = ref<EditableField[]>([]);
let fieldsRequestId = 0;
let nodesRequestId = 0;

/** nodeId 为空是流程级字段，和具体节点字段分开维护 */
const nodeOptions = computed<ReOption[]>(() => [
  { label: "流程级字段（不绑定节点）", value: "" },
  ...nodes.value.map(node => ({
    label: `${node.name || node.id}（${node.id}）`,
    value: node.id,
  })),
]);

const selectedNodeLabel = computed(
  () => nodeOptions.value.find(item => item.value === selectedNode.value)?.label ?? "流程级字段",
);

function toEditable(field: CollectFieldDef, index: number): EditableField {
  return {
    collectFieldName: field.collectFieldName ?? "",
    collectFieldLabel: field.collectFieldLabel ?? "",
    collectFieldType: field.collectFieldType || "STRING",
    collectFieldPrimary: Number(field.collectFieldPrimary ?? 0),
    collectFieldLength: Number(field.collectFieldLength ?? 0),
    collectFieldSort: Number(field.collectFieldSort ?? index),
    collectFieldEnabled: Number(field.collectFieldEnabled ?? 1),
  };
}

async function loadFields(): Promise<void> {
  const requestId = ++fieldsRequestId;
  const flowId = props.flowId;
  const nodeId = selectedNode.value;
  const isCurrent = () => requestId === fieldsRequestId && props.modelValue
    && props.flowId === flowId && selectedNode.value === nodeId;
  fields.value = [];
  fieldsReady.value = false;
  loadError.value = "";
  if (!props.modelValue || !flowId) {
    loading.value = false;
    return;
  }
  loading.value = true;
  try {
    const rows = await fetchFields(flowId, nodeId || undefined);
    if (!isCurrent()) {
      return;
    }
    // 不传节点时契约返回全流程字段；编辑器仅显示当前保存范围。
    fields.value = (rows ?? [])
      .filter(field => (field.collectFieldNodeId ?? "") === nodeId)
      .map(toEditable);
    fieldsReady.value = true;
  } catch (error) {
    if (isCurrent()) {
      loadError.value = errText(error);
      msgError(loadError.value);
    }
  } finally {
    if (isCurrent()) {
      loading.value = false;
    }
  }
}

/** 打开时重新取流程节点与当前字段，避免沿用上一次弹窗的脏状态 */
watch(
  () => [props.modelValue, props.flowId] as const,
  async ([visible, flowId]) => {
    const requestId = ++nodesRequestId;
    nodes.value = [];
    selectedNode.value = "";
    if (!visible || !flowId) {
      loadingNodes.value = false;
      return;
    }
    loadingNodes.value = true;
    try {
      const flow = await getFlow(flowId);
      if (requestId === nodesRequestId && props.modelValue && props.flowId === flowId) {
        nodes.value = flow.dsl?.nodes ?? [];
      }
    } catch (error) {
      if (requestId === nodesRequestId && props.modelValue && props.flowId === flowId) {
        msgError(errText(error));
      }
    } finally {
      if (requestId === nodesRequestId) {
        loadingNodes.value = false;
      }
    }
  },
  { immediate: true },
);

/** 切节点只换当前编辑集合，不自动保存，避免误删另一个节点的字段 */
watch(
  () => [props.modelValue, props.flowId, selectedNode.value] as const,
  () => void loadFields(),
  { immediate: true },
);

function addField(): void {
  if (!fieldsReady.value || saving.value) {
    return;
  }
  fields.value.push({
    collectFieldName: "",
    collectFieldLabel: "",
    collectFieldType: "STRING",
    collectFieldPrimary: 0,
    collectFieldLength: 0,
    collectFieldSort: fields.value.length,
    collectFieldEnabled: 1,
  });
}

async function removeField(index: number): Promise<void> {
  if (!fieldsReady.value || saving.value) {
    return;
  }
  const field = fields.value[index];
  const label = field?.collectFieldLabel || field?.collectFieldName || `第 ${index + 1} 个字段`;
  const ok = await confirmAction(`删除字段「${label}」？确认后从清单移除，保存后提交到后端。`, "删除字段");
  if (!ok || fields.value[index] !== field) {
    return;
  }
  fields.value.splice(index, 1);
}

async function save(): Promise<void> {
  if (!props.flowId || !fieldsReady.value || loading.value || saving.value) {
    return;
  }
  const flowId = props.flowId;
  const nodeId = selectedNode.value;
  const nodeLabel = selectedNodeLabel.value;
  const requestId = fieldsRequestId;
  const names = new Set<string>();
  for (const field of fields.value) {
    const name = field.collectFieldName.trim();
    if (!name) {
      msgWarning("字段名不能为空");
      return;
    }
    if (names.has(name)) {
      msgWarning(`字段名重复：${name}`);
      return;
    }
    names.add(name);
  }
  saving.value = true;
  try {
    await replaceFields({
      collectFlowId: flowId,
      collectNodeId: nodeId || null,
      fields: fields.value.map((field) => ({
        collectFieldName: field.collectFieldName.trim(),
        collectFieldLabel: field.collectFieldLabel.trim() || null,
        collectFieldType: field.collectFieldType || "STRING",
        collectFieldPrimary: field.collectFieldPrimary ? 1 : 0,
        collectFieldLength: Number(field.collectFieldLength) || 0,
        collectFieldSort: Number(field.collectFieldSort) || 0,
        collectFieldEnabled: field.collectFieldEnabled ? 1 : 0,
      })),
    });
    msgSuccess(`已保存「${nodeLabel}」的字段定义`);
    emit("saved");
    if (requestId === fieldsRequestId && props.modelValue
      && props.flowId === flowId && selectedNode.value === nodeId) {
      emit("update:modelValue", false);
    }
  } catch (error) {
    msgError(errText(error));
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <ReDialog
    :model-value="modelValue"
    title="字段定义"
    :width="980"
    :close-on-click-modal="false"
    :loading="loading || saving"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div class="field-def">
      <div class="field-def__toolbar">
        <span class="field-def__label">节点</span>
        <ReSelect
          v-model="selectedNode"
          style="width: 340px"
          :options="nodeOptions"
          :disabled="loadingNodes || saving"
          filterable
          placeholder="选择要维护的节点"
        />
        <span class="field-def__hint">
          保存会整体替换该节点的字段定义；切换节点不会自动保存。
        </span>
        <span class="field-def__spacer" />
        <ReButton
          icon="Plus"
          layout="square"
          size="small"
          tip="新增字段"
          :disabled="!fieldsReady || saving"
          @click="addField"
        />
      </div>

      <div v-if="loadError" class="field-def__empty" role="alert">
        <span>{{ loadError }}</span>
        <ReButton size="small" @click="loadFields">重试</ReButton>
      </div>
      <div v-else-if="fields.length" class="field-def__table-wrap">
        <table class="field-def__table">
          <thead>
            <tr>
              <th class="field-def__col-name">字段名</th>
              <th class="field-def__col-label">列标题</th>
              <th class="field-def__col-type">类型</th>
              <th class="field-def__col-primary">主键</th>
              <th class="field-def__col-length">长度</th>
              <th class="field-def__col-enabled">显隐</th>
              <th class="field-def__col-sort">排序</th>
              <th class="field-def__col-action">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(field, index) in fields" :key="index">
              <td>
                <ReInput v-model="field.collectFieldName" placeholder="必填，唯一" maxlength="128" />
              </td>
              <td>
                <ReInput v-model="field.collectFieldLabel" placeholder="默认同字段名" maxlength="128" />
              </td>
              <td>
                <ReSelect v-model="field.collectFieldType" :options="TYPE_OPTIONS" style="width: 100%" />
              </td>
              <td>
                <ReSelect v-model="field.collectFieldPrimary" :options="PRIMARY_OPTIONS" style="width: 100%" />
              </td>
              <td>
                <ReInputNumber
                  v-model="field.collectFieldLength"
                  :min="0"
                  :max="65535"
                  controls-position="right"
                  style="width: 100%"
                />
              </td>
              <td>
                <ReSelect v-model="field.collectFieldEnabled" :options="ENABLED_OPTIONS" style="width: 100%" />
              </td>
              <td>
                <ReInputNumber
                  v-model="field.collectFieldSort"
                  :min="0"
                  :max="9999"
                  controls-position="right"
                  style="width: 100%"
                />
              </td>
              <td class="field-def__action">
                <ReButton
                  icon="Delete"
                  type="danger"
                  layout="square"
                  size="small"
                  tip="删除该字段"
                  @click="removeField(index)"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-else-if="fieldsReady" class="field-def__empty">
        当前节点还没有字段定义。可从节点执行结果自动登记，也可以点右上角「新增字段」手工补。
      </div>

      <p class="field-def__tip">
        字段名用于结果列和落库列，列标题只影响展示；主键字段用于同键覆盖写入。长度 0 表示使用默认长度。
      </p>
    </div>
    <template #footer>
      <ReButton type="primary" :loading="saving" :disabled="!fieldsReady || loading" @click="save">
        保存
      </ReButton>
    </template>
  </ReDialog>
</template>

<style scoped>
.field-def {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.field-def__toolbar {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-wrap: wrap;
}

.field-def__label {
  color: var(--text-secondary);
  white-space: nowrap;
}

.field-def__hint {
  color: var(--text-secondary);
  font-size: 12px;
}

.field-def__spacer {
  flex: 1;
}

.field-def__table-wrap {
  overflow-x: auto;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
}

.field-def__table {
  width: 100%;
  min-width: 960px;
  border-collapse: collapse;
}

.field-def__table th,
.field-def__table td {
  padding: 8px;
  border-bottom: 1px solid var(--border-default);
  text-align: left;
  vertical-align: middle;
}

.field-def__table th {
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 500;
  background: var(--bg-fill);
}

.field-def__table tbody tr:last-child td {
  border-bottom: none;
}

.field-def__col-name,
.field-def__col-label {
  min-width: 150px;
}

.field-def__col-type {
  width: 120px;
}

.field-def__col-primary,
.field-def__col-enabled {
  width: 96px;
}

.field-def__col-length {
  width: 120px;
}

.field-def__col-sort {
  width: 100px;
}

.field-def__col-action {
  width: 64px;
  text-align: center !important;
}

.field-def__action {
  text-align: center !important;
}

.field-def__empty {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-3);
  padding: 28px 12px;
  color: var(--text-secondary);
  text-align: center;
  border: 1px dashed var(--border-default);
  border-radius: var(--radius-md);
}

.field-def__tip {
  margin: 0;
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1.6;
}
</style>
