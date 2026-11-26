<script setup lang="ts">
/**
 * 主机「更多」配置弹窗（表格行操作入口）
 * mode:
 *  - online —— 在离线检测（serverHostOnlineEnabled / serverHostOnlineInterval）
 *  - metric —— 指标采集（serverHostCollectMode / serverHostCollectInterval / serverHostAgentEnabled）
 *  - delay  —— 延迟检测（serverHostDelayEnabled / serverHostDelayInterval，RTT 由后台 delayTick 回写）
 * 三类检测均由后台 HostOnlineScheduler 驱动，保存走 saveHost。
 * @author CH
 * @since 4.0.0
 */
import { message } from "@repo/core";
import { ref, computed, watch } from "vue";

import { ReFormItem } from "@repo/ui/re-kit";
import { saveHost, getHost } from "../api";
/** 主机字段（与 AssetsView.Host 保持一致——跨 .vue 文件类型导入解析不可靠，独立声明） */
interface Host {
  id: number;
  serverHostName: string;
  serverHostCollectMode?: string;
  serverHostCollectInterval?: number;
  serverHostOnlineEnabled?: number;
  serverHostOnlineInterval?: number;
  serverHostAgentEnabled?: number;
  serverHostRemoteEnabled?: number;
  serverHostDelayEnabled?: number;
  serverHostDelayInterval?: number;
  serverHostDelayMs?: number | null;
  serverHostLastDelayTime?: string | null;
}

type Mode = "online" | "metric" | "delay";
const MODE_TITLE: Record<Mode, string> = {
  online: "在离线检测",
  metric: "指标采集",
  delay: "延迟检测",
};

const props = defineProps<{
  modelValue: boolean;
  host: Host | null;
  mode: Mode;
}>();
const emit = defineEmits<{
  (e: "update:modelValue", v: boolean): void;
  (e: "saved"): void;
}>();

const saving = ref(false);
let loadSequence = 0;
const modeInfo = computed(() => props.mode === 'metric'
  ? { icon: 'Odometer', label: '资源采集', description: '设置主机资源的采集通道与周期。资源图表和常驻指标使用这些采样。' }
  : props.mode === 'online'
    ? { icon: 'Connection', label: '在线探测', description: '通过主机端口的连通性判断在离线状态，检测由后台执行。' }
    : { icon: 'Timer', label: '网络响应', description: '周期测量 TCP 连接耗时，在主机清单与底部指标展示最近结果。' });
const form = ref({
  // 在离线
  serverHostOnlineEnabled: 1,
  serverHostOnlineInterval: 60,
  // 指标
  serverHostCollectMode: "SCHEDULED",
  serverHostCollectInterval: 3600,
  serverHostAgentEnabled: 0,
  // 延迟
  serverHostDelayEnabled: 1,
  serverHostDelayInterval: 60,
});

/** 当前延迟（只读展示，后台 delayTick 回写） */
const lastDelayMs = ref<number | null | undefined>(undefined);

const collectModes = [
  { label: "不采集", value: "NONE" },
  { label: "OpenSSH采集", value: "OPENSSH" },
  { label: "定时采集", value: "SCHEDULED" },
  { label: "Agent采集", value: "AGENT" },
  { label: "HTTP采集", value: "HTTP" },
  { label: "Prometheus采集", value: "PROMETHEUS" },
  { label: "本机自采集(OSHI)", value: "LOCAL" },
];

const title = computed(() => `${MODE_TITLE[props.mode]} · ${props.host?.serverHostName ?? ""}`);

/**
 * 用主机数据回填表单
 * @param source 主机数据
 */
function fillFrom(source: Partial<Host>): void {
  form.value = {
    serverHostOnlineEnabled: source.serverHostOnlineEnabled ?? 1,
    serverHostOnlineInterval: source.serverHostOnlineInterval ?? 60,
    serverHostCollectMode: source.serverHostCollectMode || "SCHEDULED",
    serverHostCollectInterval: source.serverHostCollectInterval ?? 3600,
    serverHostAgentEnabled: source.serverHostAgentEnabled ?? 0,
    serverHostDelayEnabled: source.serverHostDelayEnabled ?? 1,
    serverHostDelayInterval: source.serverHostDelayInterval ?? 60,
  };
  lastDelayMs.value = source.serverHostDelayMs;
}

watch(() => [props.modelValue, props.mode, props.host?.id] as const, async ([v]) => {
  const request = ++loadSequence;
  if (!v || !props.host) return;
  // 行数据先填充；详情接口返回后覆盖为最新值
  fillFrom(props.host);
  lastDelayMs.value = props.host.serverHostDelayMs;
  try {
    const full = (await getHost(props.host.id)) as Partial<Host> | undefined;
    if (full && props.modelValue && request === loadSequence) fillFrom(full);
  } catch { /* 保留行数据 */ }
});

async function save(): Promise<void> {
  if (!props.host) return;
  saving.value = true;
  try {
    // 只提交本弹窗编辑的检测/采集字段：整包 props.host 会把打开弹窗时缓存的
    // 名称、地址、端口等原值一起写回，用户刚改过的地址会被旧值覆盖（表现为「保存又还原」）。
    await saveHost(props.host.id, { ...form.value } as Partial<Host>);
    message.success(`${MODE_TITLE[props.mode]}已保存`);
    emit("update:modelValue", false);
    emit("saved");
  } catch (e) {
    message.error(String((e as Error)?.message ?? e));
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <ReDialog :model-value="props.modelValue" @update:model-value="emit('update:modelValue', $event)" :title="title" width="680px" :close-on-click-modal="false">
    <div class="host-config-workspace"><aside class="host-config-context"><span><ReIcon :name="modeInfo.icon" :size="27" /></span><h3>{{ modeInfo.label }}</h3><p>{{ modeInfo.description }}</p><strong>{{ host?.serverHostName }}</strong></aside><div class="host-config-form">
    <ReForm v-if="props.mode === 'online'" :model="form" label-position="top">
      <ReFormItem label="在离线检测">
        <ReSwitch layout="square" v-model="form.serverHostOnlineEnabled" :active-value="1" :inactive-value="0" />
      </ReFormItem>
      <ReFormItem label="检测间隔(秒)">
        <ReInputNumber v-model="form.serverHostOnlineInterval" :min="10" :max="3600" :step="10" style="width:100%" />
      </ReFormItem>
      <p class="hint">后台按间隔 TCP 探测主机端口，不可达自动标记离线。</p>
    </ReForm>

    <ReForm v-else-if="props.mode === 'metric'" :model="form" label-position="top">
      <ReFormItem label="采集方式">
        <ReSelect v-model="form.serverHostCollectMode" style="width:100%" :options="collectModes" />
      </ReFormItem>
      <ReFormItem label="采集间隔(秒)">
        <ReInputNumber v-model="form.serverHostCollectInterval" :min="60" :max="86400" :step="60" style="width:100%" />
      </ReFormItem>
      <ReFormItem v-if="form.serverHostCollectMode === 'AGENT'" label="Agent上报">
        <ReSwitch layout="square" v-model="form.serverHostAgentEnabled" :active-value="1" :inactive-value="0" />
      </ReFormItem>
      <p class="hint">后台按采集方式（定时/Agent/HTTP/Prometheus）周期抓取主机硬件指标。</p>
    </ReForm>

    <ReForm v-else :model="form" label-position="top">
      <ReFormItem label="延迟检测">
        <ReSwitch layout="square" v-model="form.serverHostDelayEnabled" :active-value="1" :inactive-value="0" />
      </ReFormItem>
      <ReFormItem label="检测间隔(秒)">
        <ReInputNumber v-model="form.serverHostDelayInterval" :min="10" :max="3600" :step="10" style="width:100%" />
      </ReFormItem>
      <ReFormItem label="最近延迟">
        <div class="delay-view">
          <b v-if="lastDelayMs == null">—</b>
          <b v-else-if="lastDelayMs < 0" class="bad">不可达</b>
          <b v-else>{{ lastDelayMs }} ms</b>
          <span v-if="props.host?.serverHostLastDelayTime" class="dim">（{{ props.host.serverHostLastDelayTime }}）</span>
        </div>
      </ReFormItem>
      <p class="hint">后台按间隔 TCP 建连测 RTT，结果回写「最近延迟」列。</p>
    </ReForm>
    </div></div>

    <template #footer>
      <ReButton @click="emit('update:modelValue', false)">取消</ReButton>
      <ReButton type="primary" :loading="saving" icon="Check" :show-text="true" @click="save">保存</ReButton>
    </template>
  </ReDialog>
</template>

<style scoped>
.host-config-workspace { display: grid; grid-template-columns: minmax(0, .85fr) minmax(0, 1.3fr); gap: var(--space-6); }.host-config-context { color: var(--text-secondary); border-right: 1px solid var(--border-default); padding-right: var(--space-5); }.host-config-context > span { display: grid; place-items: center; width: 52px; height: 56px; color: var(--brand-600); background: var(--brand-50); border: 1px solid var(--brand-100); border-radius: var(--radius-lg); }.host-config-context h3 { font-size: var(--font-size-title); color: var(--text-primary); margin: var(--space-4) 0 var(--space-3); }.host-config-context p { font-size: var(--font-size-small); line-height: 1.9; color: var(--text-tertiary); }.host-config-context strong { display: block; margin-top: var(--space-5); font-size: var(--font-size-small); font-weight: 500; overflow-wrap: anywhere; }.host-config-form { min-width: 0; }
@media(max-width: 600px) { .host-config-workspace { grid-template-columns: 1fr; gap: var(--space-4); }.host-config-context { border-right: 0; border-bottom: 1px solid var(--border-default); padding: 0 0 var(--space-3); }.host-config-context > span, .host-config-context strong { display: none; }.host-config-context h3 { margin-top: 0; } }
.hint {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--text-tertiary);
  line-height: 1.5;
}
.delay-view {
  display: flex;
  align-items: baseline;
  gap: 6px;
  font-size: 13px;
}
.delay-view .bad {
  color: var(--status-error-text);
}
.delay-view .dim {
  color: var(--text-tertiary);
  font-size: 12px;
}
</style>
