<!--
   采集器属性快速编辑弹窗：采集管理列表里点「编辑」打开。

   与「流程设计」的分工：设计器承载画布（节点 / 连线 / 参数），本弹窗只改
   dsl 之外的实体属性（名称 / 编码 / 分类 / 调度 / 并发 / 线程 / 备注）。
   函数库 / 变量 / 通知三张表都有「编辑」入口，采集管理此前只有「流程设计」，
   改个名字或 cron 要开整屏设计器再点齿轮，这里补上列表侧的等价入口。

   dsl 原样回传：CollectFlowSave 必填 dsl，所以打开时先取 /flow/detail，
   保存时把取回来的 dsl 原样拼回去 —— 画布内容零改动，只更新实体字段。
   detail 拿不到 dsl（脏数据）时直接拒绝保存，不把用户的流程内容覆盖成空。
-->
<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from "vue";
import { msgError, msgSuccess, msgWarning } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReCron from "@repo/ui/re-cron";
import ReDialog from "@repo/ui/re-dialog";
import ReInput from "@repo/ui/re-input";
import ReInputNumber from "@repo/ui/re-input-number";
import ReSelect from "@repo/ui/re-select";
import type { ReOption } from "@repo/ui/re-select";
import { fetchCategoryOptions, getFlow, updateFlow } from "../api/collectApi";
import { errText } from "../composables/useCollectView";
import type { CollectDsl, CollectFlow, CollectOption } from "../types/collect";

const props = defineProps<{
  modelValue: boolean;
  /** 要编辑的采集器 ID；null 表示没有可编辑的行（弹窗不会打开） */
  flowId?: number | null;
}>();

const emit = defineEmits<{
  (event: "update:modelValue", value: boolean): void;
  (event: "saved", flowId: number): void;
}>();

const loading = ref(false);
const saving = ref(false);
const loadError = ref("");
const saveError = ref("");
const busy = computed(() => loading.value || saving.value);

/** 关闭、切换采集器或卸载后，旧请求不得再回填当前表单。 */
let requestSequence = 0;

/** ReCron 回报非法（且表达式非空）时拦截保存：留空是「不定时调度」，不算错 */
const cronBroken = ref(false);

const categoryOptions = ref<CollectOption[]>([]);

/** detail 取回的原样 dsl：保存时原样拼回，画布零改动 */
const detailDsl = ref<CollectDsl | null>(null);
const formDisabled = computed(() => busy.value || !detailDsl.value || Boolean(loadError.value));

const form = reactive({
  name: "",
  code: "",
  categoryId: 0,
  cron: "",
  concurrency: 1,
  threadCount: 4,
  remark: "",
});

const categorySelectOptions = computed<ReOption[]>(() => [
  { label: "未分类", value: 0 },
  ...categoryOptions.value.map((item) => ({ label: item.label, value: Number(item.value) })),
]);

/** 打开即取详情与分类选项；两次请求并行，互不依赖 */
watch(
  () => [props.modelValue, props.flowId] as const,
  ([visible, flowId]) => {
    requestSequence += 1;
    loading.value = false;
    saving.value = false;
    loadError.value = "";
    saveError.value = "";
    detailDsl.value = null;
    categoryOptions.value = [];
    Object.assign(form, { name: "", code: "", categoryId: 0, cron: "", concurrency: 1, threadCount: 4, remark: "" });
    cronBroken.value = false;
    if (!visible || !flowId) {
      return;
    }
    void load();
  },
  { immediate: true, flush: "sync" },
);

/** 只重试读取，不自动重试保存；失败状态留在弹窗内供用户处理。 */
async function load(): Promise<void> {
  const flowId = props.flowId;
  if (!props.modelValue || !flowId || busy.value) {
    return;
  }
  const sequence = ++requestSequence;
  detailDsl.value = null;
  loadError.value = "";
  loading.value = true;
  try {
    const [flow, options] = await Promise.all([getFlow(flowId), fetchCategoryOptions()]);
    if (!isCurrentRequest(sequence, flowId)) return;
    if (!flow) {
      throw new Error("没有取到这个采集器，可能已被删除");
    }
    if (!flow.dsl) {
      throw new Error("这个采集器的流程数据缺失，请关闭弹窗后用「流程设计」打开保存一次");
    }
    categoryOptions.value = options ?? [];
    applyFlow(flow);
  } catch (error) {
    if (isCurrentRequest(sequence, flowId)) loadError.value = errText(error);
  } finally {
    if (isCurrentRequest(sequence, flowId)) loading.value = false;
  }
}

function isCurrentRequest(sequence: number, flowId: number): boolean {
  return sequence === requestSequence && props.modelValue && props.flowId === flowId;
}

onBeforeUnmount(() => { requestSequence += 1; });

function applyFlow(flow: CollectFlow): void {
  detailDsl.value = flow.dsl;
  form.name = flow.collectFlowName ?? "";
  form.code = flow.collectFlowCode ?? "";
  form.categoryId = flow.collectFlowCategoryId ?? 0;
  form.cron = flow.collectFlowCron ?? "";
  form.concurrency = flow.collectFlowConcurrency || 1;
  form.threadCount = flow.collectFlowThreadCount || 4;
  form.remark = flow.collectFlowRemark ?? "";
}

/** ReCron 回报合法性：留空是「不定时调度」，不算错 */
function onCronChange(expression: string, valid: boolean): void {
  cronBroken.value = !valid && Boolean(expression.trim());
}

async function save(): Promise<void> {
  const flowId = props.flowId;
  if (!props.modelValue || !flowId || busy.value || loadError.value) {
    return;
  }
  if (!form.name.trim()) {
    msgWarning("请填写采集器名称");
    return;
  }
  if (cronBroken.value) {
    msgWarning("cron 表达式不合法，请修正后再保存");
    return;
  }
  if (!detailDsl.value) {
    msgError("这个采集器的流程数据缺失（可能是脏数据），请改用「流程设计」打开保存一次");
    return;
  }
  const sequence = requestSequence;
  saveError.value = "";
  saving.value = true;
  try {
    const saved = await updateFlow({
      collectFlowId: flowId,
      collectFlowName: form.name.trim(),
      collectFlowCategoryId: form.categoryId || 0,
      collectFlowCode: form.code.trim() || null,
      collectFlowCron: form.cron.trim() || null,
      collectFlowConcurrency: form.concurrency,
      collectFlowThreadCount: form.threadCount,
      collectFlowRemark: form.remark || null,
      dsl: detailDsl.value,
    });
    if (!isCurrentRequest(sequence, flowId)) return;
    emit("saved", saved.collectFlowId);
    msgSuccess(`已保存（ID ${saved.collectFlowId}）`);
    emit("update:modelValue", false);
  } catch (error) {
    if (isCurrentRequest(sequence, flowId)) saveError.value = errText(error);
  } finally {
    if (sequence === requestSequence) saving.value = false;
  }
}
</script>

<template>
  <ReDialog
    :model-value="modelValue"
    title="编辑采集器"
    :width="620"
    :close-on-click-modal="false"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <p v-if="loading" class="flow-edit-state" role="status">正在读取采集器属性…</p>
    <div v-else-if="loadError" class="flow-edit-state is-error" role="alert">
      <span>属性加载失败：{{ loadError }}</span>
      <ReButton icon="RefreshRight" :disabled="busy" @click="load">重试</ReButton>
    </div>
    <p v-if="saveError" class="flow-edit-state is-error" role="alert">保存失败：{{ saveError }}。输入已保留，可再次保存。</p>
    <fieldset class="collect-form flow-edit-form" :disabled="formDisabled" :inert="formDisabled" :aria-busy="busy" aria-label="采集器属性">
      <div class="collect-form__item">
        <span class="collect-form__label"><i class="req">*</i>采集器名称</span>
        <ReInput v-model="form.name" :disabled="formDisabled" maxlength="128" placeholder="必填，不超过 128 字" />
      </div>
      <div class="collect-form__item">
        <span class="collect-form__label">采集器编码</span>
        <ReInput v-model="form.code" :disabled="formDisabled" maxlength="64" placeholder="留空保持不变" />
      </div>
      <div class="collect-form__item">
        <span class="collect-form__label">分类</span>
        <ReSelect v-model="form.categoryId" :disabled="formDisabled" style="width: 100%" :options="categorySelectOptions" />
      </div>
      <div class="collect-form__item collect-form__item--stack">
        <span class="collect-form__label">自动调度</span>
        <ReCron
          v-model="form.cron"
          :disabled="formDisabled"
          :preview-count="5"
          placeholder="6 段表达式，留空表示不定时调度"
          @change="onCronChange"
        />
      </div>
      <div class="collect-form__item">
        <span class="collect-form__label">并发数</span>
        <ReInputNumber v-model="form.concurrency" :disabled="formDisabled" :min="1" :max="32" controls-position="right" />
        <span class="collect-hint collect-hint--muted">同一流程在途任务上限，超出时本次触发跳过</span>
      </div>
      <div class="collect-form__item">
        <span class="collect-form__label">线程数</span>
        <ReInputNumber v-model="form.threadCount" :disabled="formDisabled" :min="1" :max="64" controls-position="right" />
        <span class="collect-hint collect-hint--muted">流程内节点并行执行线程数</span>
      </div>
      <div class="collect-form__item collect-form__item--stack">
        <span class="collect-form__label">备注</span>
        <ReInput v-model="form.remark" :disabled="formDisabled" type="textarea" :rows="2" />
      </div>
    </fieldset>
    <template #footer>
      <ReButton type="primary" :disabled="formDisabled" :loading="saving" @click="save">保存</ReButton>
    </template>
  </ReDialog>
</template>

<style scoped>
.flow-edit-form {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}
.flow-edit-state {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin: 0;
  color: var(--text-secondary);
}
.flow-edit-state.is-error {
  color: var(--status-error-text);
}
</style>
