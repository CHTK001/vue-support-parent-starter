<script setup lang="ts">
/**
 * RDP 直连渲染组件 —— iframe 嵌入后端静态页 `/rdp-direct.html`
 *
 * 与 guacd 中转的分工：本组件不经过 guacd，页面通过 WebSocket 直连
 * `/ws/ms/server/terminal/rdp`，由后端 `RdpDirectWebSocketHandler` 调用
 * rdpj.dll（FreeRDP 3.x 原生桥）接出到目标 RDP 服务器；
 * 画面按「32 字节帧头 + 脏行 BGRA」推给 canvas，键鼠事件以 JSON 文本帧回传。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { getAccessToken } from '@repo/utils';
import { getRdpDisplay, type RdpDisplay } from '../api/terminalDisplay';
import ReButton from '@repo/ui/re-button';
import { ElPopover } from 'element-plus';
import { FullScreen, Monitor } from '@element-plus/icons-vue';
import ScRemoteSessionBar from './ScRemoteSessionBar.vue';

const props = defineProps<{
  connection: {
    hostId: number;
    hostName: string;
    protocol: string;
    identityId?: number | null;
    targetPort?: number | null;
    /** 申请的分辨率：缺省 1280×800，服务端会按协商结果回推真实尺寸 */
    width?: number | null;
    height?: number | null;
  } | null;
  /** 由外层工具条接管断开时，隐藏 viewer 自带的「断开」按钮 */
  hideClose?: boolean;
}>();

const emit = defineEmits<{ (e: 'close'): void }>();

/** 画面指标快照（由 iframe 内 rdp-direct.html 每秒 postMessage 回传） */
interface ViewerMetrics {
  /** 最近 1 秒呈现的帧数 */
  fps: number;
  /** 输入到画面更新的响应延迟（毫秒），无样本为 null */
  latencyMs: number | null;
  /** 远端帧缓冲宽（像素） */
  fbWidth: number;
  /** 远端帧缓冲高（像素） */
  fbHeight: number;
  /** 画面在容器内的显示宽（CSS 像素） */
  displayWidth: number;
  /** 画面在容器内的显示高（CSS 像素） */
  displayHeight: number;
  /** 是否已收到首帧 */
  connected: boolean;
  /** 远程通道真实状态，失败与尚未收到画面分别呈现。 */
  connectionState: 'connecting' | 'connected' | 'failed' | 'closed';
}

/** 指标默认值（未连接 / 未收到回传） */
function emptyMetrics(): ViewerMetrics {
  return {
    fps: 0,
    latencyMs: null,
    fbWidth: 0,
    fbHeight: 0,
    displayWidth: 0,
    displayHeight: 0,
    connected: false,
    connectionState: 'connecting',
  };
}

const iframeRef = ref<HTMLIFrameElement>();
const metrics = ref<ViewerMetrics>(emptyMetrics());

/**
 * 平台级 RDP 显示参数（分辨率等）。
 *
 * <p>读回来之前不渲染 iframe：`iframeSrc` 一变浏览器就重载页面，等于重连一次 RDP。
 * 一次请求的等待成本，远低于「先按默认尺寸连上、再被重连一次」。</p>
 */
const display = ref<RdpDisplay | null>(null);
const displayReady = ref(false);

/**
 * 接收 iframe 回传的指标：只认本 iframe 的来源，避免同页其它消息串台。
 *
 * @param ev window message 事件
 */
function onMetricsMessage(ev: MessageEvent): void {
  if (ev.source !== iframeRef.value?.contentWindow) return;
  const data = ev.data as { source?: string; type?: string; metrics?: Partial<ViewerMetrics> } | null;
  if (!data || data.source !== 'rdp-direct' || data.type !== 'metrics' || !data.metrics) return;
  metrics.value = { ...emptyMetrics(), ...data.metrics };
}
onMounted(() => window.addEventListener('message', onMetricsMessage));
onBeforeUnmount(() => window.removeEventListener('message', onMetricsMessage));

// 显示参数：失败也置 ready（退回组件内默认值），不能因为一个配置把桌面挡在门外
onMounted(async () => {
  try {
    display.value = await getRdpDisplay();
  } catch {
    display.value = null;
  } finally {
    displayReady.value = true;
  }
});
watch(() => props.connection, () => { metrics.value = emptyMetrics(); });

/**
 * 当前指标快照（宿主页每 500ms 轮询一次）。
 */
function getMetrics(): ViewerMetrics {
  return { ...metrics.value };
}
defineExpose({ getMetrics });

/** 区分连接请求尺寸与远端确认尺寸，不把默认画布当作远端分辨率。 */
const requestedSize = computed(() => ({
  width: props.connection?.width && props.connection.width > 0 ? props.connection.width : (display.value?.width ?? 1280),
  height: props.connection?.height && props.connection.height > 0 ? props.connection.height : (display.value?.height ?? 800),
}));
const remoteSize = computed(() => metrics.value.connected && metrics.value.fbWidth > 0 && metrics.value.fbHeight > 0
  ? `${metrics.value.fbWidth} × ${metrics.value.fbHeight}` : '等待远端画面');
const viewportSize = computed(() => metrics.value.displayWidth > 0 && metrics.value.displayHeight > 0
  ? `${metrics.value.displayWidth} × ${metrics.value.displayHeight}` : '—');
const connectionLabel = computed(() => metrics.value.connectionState === 'failed' ? '连接失败'
  : metrics.value.connectionState === 'closed' ? '已断开'
    : metrics.value.connected ? '已收到画面' : '等待画面');

/** iframe 地址：只带定位信息与申请分辨率，凭据由后端按主机台账解析 */
const iframeSrc = computed(() => {
  const c = props.connection;
  if (!c) return '';
  // 优先级：调用方显式给的分辨率 > 平台配置（后端已校验）> 组件内默认值。
  // 直连桥每帧还会收到 width/height 消息自适应，这里只决定"首帧申请多大"。
  const { width, height } = requestedSize.value;
  const params = new URLSearchParams({
    hostId: String(c.hostId),
    width: String(width),
    height: String(height),
  });
  if (c.identityId != null) params.set('identityId', String(c.identityId));
  const token = getAccessToken();
  if (token) params.set('x-oauth-token', token);
  return `/rdp-direct.html?${params.toString()}`;
});
</script>

<template>
  <div class="rdp-wrap">
    <ScRemoteSessionBar v-if="connection" :host-name="connection.hostName" protocol="rdp" hint="点击远程画面后使用键盘鼠标">
      <template #status><span class="rdp-state" :class="{ 'is-connected': metrics.connected, 'is-failed': metrics.connectionState === 'failed' }" role="status"><i />{{ connectionLabel }}</span></template>
      <template #actions>
        <ElPopover placement="bottom-end" trigger="click" :width="320" popper-class="rdp-display-popover">
          <template #reference><ReButton layout="square" icon="FullScreen" size="small" title="查看 RDP 显示信息" tip="查看 RDP 显示信息" /></template>
          <div class="rdp-display">
            <div class="rdp-display__title"><Monitor /><strong>显示信息</strong><span>RDP</span></div>
            <div class="rdp-display__hero"><FullScreen /><div><span>远端分辨率</span><strong>{{ remoteSize }}</strong></div></div>
            <dl class="rdp-display__rows">
              <div><dt>申请尺寸</dt><dd>{{ displayReady ? `${requestedSize.width} × ${requestedSize.height}` : '读取中…' }}</dd></div>
              <div><dt>窗口内画面</dt><dd>{{ viewportSize }}</dd></div>
            </dl>
            <p class="rdp-display__note">申请尺寸用于建立连接，远端分辨率以收到的画面为准。</p>
          </div>
        </ElPopover>
        <ReButton v-if="!hideClose" layout="square" icon="SwitchButton" type="danger" size="small" tip="断开连接" @click="emit('close')" />
      </template>
    </ScRemoteSessionBar>
    <iframe
      v-if="connection && displayReady"
      ref="iframeRef"
      :src="iframeSrc"
      class="rdp-iframe"
      :title="`${connection.hostName} RDP 远程桌面`"
      frameborder="0"
      allow="clipboard-read; clipboard-write; keyboard; fullscreen"
    />
  </div>
</template>

<style scoped lang="scss">
.rdp-wrap {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--bg-container);
}
.rdp-state { display: inline-flex; align-items: center; gap: var(--space-1); color: var(--text-tertiary); white-space: nowrap; }
.rdp-state i { width: 6px; height: 6px; background: var(--pulse-unknown); border-radius: var(--radius-sm); }
.rdp-state.is-connected { color: var(--sev-p3-text); }
.rdp-state.is-connected i { background: var(--pulse-online); }
.rdp-state.is-failed { color: var(--status-error); }
.rdp-state.is-failed i { background: var(--status-error); }
.rdp-display { display: flex; flex-direction: column; gap: var(--space-4); color: var(--text-primary); }
.rdp-display__title { display: flex; align-items: center; gap: var(--space-2); }
.rdp-display__title svg { width: 16px; height: 16px; color: var(--brand-500); }
.rdp-display__title strong { flex: 1; font-size: var(--font-size-body); }
.rdp-display__title > span { font: var(--font-size-caption)/1 var(--font-family-mono); color: var(--text-tertiary); }
.rdp-display__hero { display: flex; align-items: center; gap: var(--space-3); padding: var(--space-3); background: var(--bg-elevated); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); }
.rdp-display__hero > svg { width: 32px; height: 32px; color: var(--proto-rdp); }
.rdp-display__hero > div { display: flex; flex-direction: column; gap: var(--space-1); }
.rdp-display__hero span { color: var(--text-tertiary); font-size: var(--font-size-caption); }
.rdp-display__hero strong { font-size: var(--font-size-title); font-variant-numeric: tabular-nums; }
.rdp-display__rows { display: flex; flex-direction: column; gap: var(--space-3); margin: 0; }
.rdp-display__rows > div { display: flex; justify-content: space-between; gap: var(--space-3); font-size: var(--font-size-small); }
.rdp-display__rows dt { color: var(--text-tertiary); }
.rdp-display__rows dd { margin: 0; font-family: var(--font-family-mono); }
.rdp-display__note { margin: 0; padding-top: var(--space-3); border-top: 1px solid var(--border-subtle); color: var(--text-tertiary); font-size: var(--font-size-caption); line-height: 1.7; }
.rdp-iframe {
  flex: 1;
  width: 100%;
  border: none;
  background: var(--terminal-bg);
  min-height: 0;
  display: block;
}
</style>
