<script setup lang="ts">
import { onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import ReButton from "@repo/ui/re-button";
import ReEmpty from "@repo/ui/re-empty";
import ReErrorState from "@repo/ui/re-error-state";
import ReInput from "@repo/ui/re-input";
import ReInputNumber from "@repo/ui/re-input-number";
import ReSelect from "@repo/ui/re-select";
import ReTag from "@repo/ui/re-tag";
import { ReOption } from "@repo/ui/re-kit";
import { diagnoseMethod, fetchDiagnosticProviders, type MethodDiagnosticRequest, type MethodDiagnosticResult } from "../api/trace";

const providers = ref<string[]>([]);
const provider = ref("");
const catalogLoading = ref(false);
const running = ref(false);
const catalogError = ref("");
const executionError = ref("");
const result = ref<MethodDiagnosticResult | null>(null);
const form = reactive<MethodDiagnosticRequest>({ projectId: 0, className: "", methodName: "", maxSamples: 1, timeoutSeconds: 5, telnetPort: 3658 });
let disposed = false;
let runSeq = 0;
let catalogController: AbortController | undefined;
let runController: AbortController | undefined;

async function loadProviders(): Promise<void> {
  catalogController?.abort();
  const controller = new AbortController();
  catalogController = controller;
  const timeout = window.setTimeout(() => controller.abort(), 15000);
  catalogLoading.value = true;
  catalogError.value = "";
  try {
    const data = await fetchDiagnosticProviders(controller.signal);
    if (!disposed && catalogController === controller) {
      providers.value = Array.isArray(data) ? data.filter((name): name is string => typeof name === "string" && name.trim() !== "") : [];
      if (!providers.value.includes(provider.value)) provider.value = providers.value[0] ?? "";
    }
  } catch (cause) {
    if (!disposed && catalogController === controller) catalogError.value = controller.signal.aborted ? "诊断实现目录加载超时" : cause instanceof Error ? cause.message : "诊断实现目录加载失败";
  } finally {
    window.clearTimeout(timeout);
    if (!disposed && catalogController === controller) catalogLoading.value = false;
  }
}

async function runDiagnostic(): Promise<void> {
  // 缺项时不能用「按钮禁用」打发：点下去一点反应都没有，用户会以为整个诊断功能坏了。
  // 统一给一条可读提示，说明还缺哪一项。
  const missing = !provider.value
    ? "诊断 SPI"
    : !form.projectId
      ? "目标项目 ID"
      : !form.className.trim()
        ? "业务类全名"
        : !form.methodName.trim()
          ? "方法名"
          : "";
  if (running.value) return;
  if (missing) {
    executionError.value = `请先填写「${missing}」再开始诊断`;
    result.value = null;
    return;
  }
  const seq = ++runSeq;
  const controller = new AbortController();
  runController = controller;
  const timeout = window.setTimeout(() => controller.abort(), 60000);
  running.value = true;
  executionError.value = "";
  result.value = null;
  try {
    const response = await diagnoseMethod(provider.value, { ...form, className: form.className.trim(), methodName: form.methodName.trim() }, controller.signal);
    if (!disposed && seq === runSeq) {
      if (!response) {
        executionError.value = "诊断服务返回空结果，请检查目标主机与服务日志";
      } else {
        result.value = response;
      }
    }
  } catch (cause) {
    if (!disposed && seq === runSeq && !executionError.value) {
      executionError.value = controller.signal.aborted
        ? "等待响应超时；远端仍按服务端期限中断，请勿立即重复诊断"
        : cause instanceof Error ? cause.message : "诊断请求失败";
    }
  } finally {
    window.clearTimeout(timeout);
    if (!disposed && seq === runSeq) running.value = false;
  }
}

// 修改目标后旧结果不再对应当前输入，避免把上一次输出误读成本次诊断。
watch([form, provider], () => {
  if (!running.value) {
    result.value = null;
    executionError.value = "";
  }
}, { deep: true });

/** 只停止本地等待；远端 Python 仍由服务端期限与中断逻辑收尾。 */
function cancelRun(): void {
  if (!runController) return;
  runSeq++;
  runController.abort();
  running.value = false;
  executionError.value = "已停止等待；远端仍按服务端期限中断，请勿立即重复诊断";
}

onMounted(() => { void loadProviders(); });
onBeforeUnmount(() => {
  disposed = true;
  runSeq++;
  catalogController?.abort();
  runController?.abort();
});
</script>

<template>
  <section class="diagnostic-panel" aria-label="管理员方法诊断">
    <p class="diagnostic-note">仅管理员可执行。此操作是面向明确项目的实时方法采样，不是历史链路回放；不自动挂载 Arthas。远端需 Python 3、有效 app.pid，且诊断端口所属 PID 必须与项目一致。</p>
    <ReErrorState v-if="catalogError" size="compact" :description="catalogError" retry-text="重试" @retry="loadProviders" />
    <p v-else-if="catalogLoading" role="status">正在加载可用诊断实现…</p>
    <ReEmpty v-else-if="!providers.length" layout="el" description="未安装诊断 SPI，或当前身份不是有效管理员；日志与 Span 查询不受影响" :image-size="56" />
    <template v-else>
      <div class="diagnostic-form">
        <label>诊断 SPI<ReSelect v-model="provider" :disabled="running" placeholder="选择已安装实现" aria-label="诊断 SPI"><ReOption v-for="name in providers" :key="name" :label="name" :value="name" /></ReSelect></label>
        <label>目标项目 ID<ReInputNumber v-model="form.projectId" :min="1" :precision="0" :disabled="running" aria-label="目标项目 ID" /></label>
        <label>业务类全名<ReInput v-model="form.className" :disabled="running" :maxlength="256" placeholder="精确类名，不支持通配符" aria-label="业务类全名" /></label>
        <label>方法名<ReInput v-model="form.methodName" :disabled="running" :maxlength="128" placeholder="精确方法名，不接受表达式" aria-label="方法名" /></label>
        <label>最多采样次数<ReInputNumber v-model="form.maxSamples" :min="1" :max="5" :precision="0" :disabled="running" aria-label="最多采样次数" /></label>
        <label>采样期限（秒）<ReInputNumber v-model="form.timeoutSeconds" :min="1" :max="15" :precision="0" :disabled="running" aria-label="采样期限（秒）" /></label>
        <label>诊断端口（Arthas 为 Telnet）<ReInputNumber v-model="form.telnetPort" :min="1" :max="65535" :precision="0" :disabled="running" aria-label="诊断端口" /></label>
      </div>
      <div class="diagnostic-actions">
        <ReButton type="primary" :loading="running" @click="runDiagnostic">开始受限诊断</ReButton>
        <ReButton v-if="running" @click="cancelRun">停止等待</ReButton>
        <ReButton :disabled="running || catalogLoading" @click="loadProviders">刷新实现</ReButton>
      </div>
      <p v-if="running" class="diagnostic-note" role="status" aria-live="polite">正在等待方法调用；达到采样次数、时间或输出上限后结束。离开页面只停止本地等待，远端仍由服务端期限控制。</p>
      <ReErrorState v-if="executionError" size="compact" :description="executionError" retry-text="" />
      <template v-if="result">
        <ReTag :type="result.success ? 'success' : 'warning'">{{ result.message }}</ReTag>
        <pre class="diagnostic-output">{{ result.output || '无终端输出' }}</pre>
      </template>
    </template>
  </section>
</template>

<style scoped>
.diagnostic-panel { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.diagnostic-note { margin: 0; font-size: 12px; line-height: 1.7; color: var(--text-secondary); }
.diagnostic-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; }
.diagnostic-form label { display: flex; flex-direction: column; gap: 6px; font-size: 12px; color: var(--text-primary); }
.diagnostic-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.diagnostic-output { margin: 0; max-height: 420px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--text-primary); background: var(--bg-sunken); font-size: 12px; }
</style>
