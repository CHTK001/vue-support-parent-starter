<template>
  <div class="sc-vnc">
    <ScRemoteSessionBar v-if="connection" :host-name="connection.hostName" protocol="vnc" hint="画面自适应窗口，不更改远端分辨率">
      <template #status><span class="sc-vnc__status" :class="`is-${state}`" role="status">
        <i class="sc-vnc__dot" />
        {{ stateLabel }}
      </span></template>
      <template #actions>
        <ReButton v-if="state === 'error'" layout="square" icon="Refresh" size="small" type="primary" tip="重新连接 VNC" title="重新连接 VNC" @click="connect" />
        <ReButton v-if="!hideClose" layout="square" icon="SwitchButton" size="small" type="danger" tip="断开连接" @click="emit('close')" />
      </template>
    </ScRemoteSessionBar>
    <div class="sc-vnc__stage">
      <div ref="screenRef" class="sc-vnc__screen" />
      <div v-if="!connection || state !== 'connected'" class="sc-vnc__placeholder" :class="{ 'is-error': state === 'error' }" role="status">
        <div class="sc-vnc__empty-icon"><component :is="state === 'error' ? Warning : Monitor" /></div>
        <strong>{{ !connection ? '选择一台主机开始控制' : state === 'error' ? '远程桌面暂不可用' : '正在建立远程连接' }}</strong>
        <p>{{ !connection ? '从主机资产发起 VNC 连接，在这里操作远程桌面。' : statusText || '等待 VNC 服务响应…' }}</p>
        <ReButton v-if="connection && state === 'error'" icon="Refresh" type="primary" @click="connect">重新连接</ReButton>
        <span v-else-if="connection" class="sc-vnc__connecting">连接建立后自动显示远程画面</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Monitor, Warning } from '@element-plus/icons-vue';
import ReButton from '@repo/ui/re-button';
import ScRemoteSessionBar from './ScRemoteSessionBar.vue';
import RFB from '@novnc/novnc';
import { getVncCredential } from '../api';
import { getAccessToken } from "@repo/utils";
import type { SpecialKeyStep } from './specialKeys';

type VncConnection = {
  hostId: number;
  hostName: string;
  protocol: string;
  identityId?: number | null;
  targetPort?: number | null;
} | null;

const props = defineProps<{ connection: VncConnection; hideClose?: boolean }>();
const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'disconnected', reason: string): void;
}>();

const screenRef = ref<HTMLDivElement>();
const state = ref<'idle' | 'connecting' | 'connected' | 'error'>('idle');
const statusText = ref('');
const stateLabel = computed(() => ({ idle: '未连接', connecting: '连接中', connected: '已连接', error: '连接异常' })[state.value]);

let rfb: any = null;
let credential = { username: '', password: '' };

/* ===== 画面指标：帧率 / 链路延迟 / 画面与帧缓冲尺寸（宿主 HUD 轮询） ===== */
/** 最近 1 秒内到达的画面更新时间戳 */
const frameTimes: number[] = [];
/** 最近几次「更新请求 → 画面更新」的往返延迟（毫秒） */
const latencySamples: number[] = [];
/** 已发出、尚未收到画面更新的请求时间（同一条链路一次只有一个请求在途） */
let requestAt = 0;
/** 已挂钩子的 rfb 实例，避免重复包装 */
let hookedRfb: any = null;

/** 记录一次画面更新：更新帧时间戳，并为在途请求收一次链路延迟样本 */
function recordFrame(): void {
  const now = Date.now();
  frameTimes.push(now);
  if (requestAt > 0 && now - requestAt < 5000) {
    latencySamples.push(now - requestAt);
    if (latencySamples.length > 5) latencySamples.shift();
  }
  requestAt = 0;
}

/**
 * 在 rfb 实例上挂帧计数与请求计时。
 *
 * <p>noVNC 没有公开「收到一帧」事件，这里包装内部 {@code _framebufferUpdate}：
 * 每收到一次 FramebufferUpdate 消息计一帧。同时在 {@code _sock.flush} 上识别
 * 单独成包的 FramebufferUpdateRequest（首字节 type=3、共 10 字节）——noVNC 每处理完
 * 一次更新就会补发一条，因此「请求发出 → 更新到达」正好是这条 VNC 链路的往返延迟。
 * 只读不改协议内容。</p>
 *
 * @param target RFB 实例
 */
function hookFrames(target: any): void {
  if (!target || hookedRfb === target) return;
  const orig = target._framebufferUpdate;
  if (typeof orig !== 'function') return;
  hookedRfb = target;
  target._framebufferUpdate = function (this: any, ...args: any[]) {
    const result = orig.apply(this, args);
    recordFrame();
    return result;
  };
  const sock = target._sock;
  const origFlush = sock?.flush;
  if (typeof origFlush !== 'function') return;
  sock.flush = function (this: any, ...rest: any[]) {
    // noVNC 把待发客户端消息排在 _sQ 里，flush 时整包发走。
    // FramebufferUpdateRequest 固定 10 字节且单独 flush，首字节 3 即该请求。
    if (requestAt === 0 && this._sQlen === 10 && this._sQ?.[0] === 3) {
      requestAt = Date.now();
    }
    return origFlush.call(this, ...rest);
  };
}

/** 当前指标快照 */
function getMetrics(): {
  fps: number;
  latencyMs: number | null;
  fbWidth: number;
  fbHeight: number;
  displayWidth: number;
  displayHeight: number;
  connected: boolean;
} {
  const now = Date.now();
  while (frameTimes.length && now - frameTimes[0] > 1000) frameTimes.shift();
  let latencyMs: number | null = null;
  if (latencySamples.length) {
    latencyMs = Math.round(latencySamples.reduce((a, b) => a + b, 0) / latencySamples.length);
  }
  const canvas = screenRef.value?.querySelector('canvas') as HTMLCanvasElement | null;
  const rect = canvas?.getBoundingClientRect();
  return {
    fps: frameTimes.length,
    latencyMs,
    fbWidth: canvas?.width ?? 0,
    fbHeight: canvas?.height ?? 0,
    displayWidth: rect ? Math.round(rect.width) : 0,
    displayHeight: rect ? Math.round(rect.height) : 0,
    connected: state.value === 'connected',
  };
}

function buildWsUrl(hostId: number, identityId?: number | null, targetPort?: number | null): string {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const qs = new URLSearchParams({ hostId: String(hostId) });
  if (identityId != null) {
    qs.set('identityId', String(identityId));
  }
  if (targetPort != null && targetPort > 0) {
    qs.set('targetPort', String(targetPort));
  }
  // VNC 直连端点在 AuthFilter 层做统一鉴权（与 SSH 直连同规则），
  // 必须在 WS query 携带 x-oauth-token，否则握手直接 403「用户信息不存在」。
  const token = getAccessToken();
  if (token) qs.set('x-oauth-token', token);
  return `${proto}//${location.host}/ws/ms/server/terminal/vnc?${qs.toString()}`;
}

function teardown() {
  if (rfb) {
    try {
      rfb.disconnect();
    } catch {
      // ignore
    }
    rfb = null;
  }
}

async function connect() {
  const conn = props.connection;
  if (!conn || !screenRef.value) {
    return;
  }
  teardown();
  state.value = 'connecting';
  statusText.value = '正在获取 VNC 凭据…';
  // 新会话从干净的指标开始，避免上一台的帧率/延迟残留
  frameTimes.length = 0;
  latencySamples.length = 0;
  requestAt = 0;
  hookedRfb = null;
  try {
    credential = await getVncCredential(conn.hostId, conn.identityId);
  } catch (e: any) {
    state.value = 'error';
    statusText.value = `凭据获取失败：${e?.message ?? e}`;
    return;
  }

  statusText.value = `正在连接 ${conn.hostName}…`;
  try {
    rfb = new RFB(screenRef.value, buildWsUrl(conn.hostId, conn.identityId), {
      credentials: { username: credential.username, password: credential.password, target: '' },
      shared: true,
    });
    // 帧计数只挂在统计用，不干预 RFB 的正常处理
    hookFrames(rfb);
    // 自适应：远程帧缩放到容器，不主动改远端分辨率
    rfb.scaleViewport = true;
    rfb.clipViewport = true;
    rfb.resizeSession = false;
    rfb.showDotCursor = true;

    rfb.addEventListener('connect', () => {
      state.value = 'connected';
      statusText.value = `${conn.hostName} · 已连接（右键可呼出桌面菜单）`;
    });
    rfb.addEventListener('disconnect', (ev: any) => {
      const clean = ev?.detail?.clean;
      state.value = 'error';
      statusText.value = clean ? '远程桌面已断开' : '连接中断（VNC 服务是否可达）';
      emit('disconnected', statusText.value);
    });
    rfb.addEventListener('credentialsrequired', () => {
      rfb.sendCredentials({
        username: credential.username,
        password: credential.password,
        target: '',
      });
    });
    rfb.addEventListener('securityfailure', (ev: any) => {
      state.value = 'error';
      statusText.value = `认证/安全失败：${ev?.detail?.reason ?? '口令错误或安全类型不支持'}`;
    });
  } catch (e: any) {
    state.value = 'error';
    statusText.value = `连接失败：${e?.message ?? e}`;
  }
}

/**
 * 下发特殊按键序列（本机 OS 截获、键盘无法透传的组合键）
 *
 * Ctrl+Alt+Del 走 noVNC 内置 {@code sendCtrlAltDel}（携带正确扫描码，
 * 触发远端 Windows 安全注意序列）；其余组合先全部按下、再逆序松开。
 *
 * @param keys 按键序列
 */
function sendSpecialKey(keys: SpecialKeyStep[]): void {
  if (!rfb || !keys?.length) {
    return;
  }
  const isCtrlAltDel =
    keys.length === 3 &&
    keys[0]?.keysym === 0xffe3 &&
    keys[1]?.keysym === 0xffe9 &&
    keys[2]?.keysym === 0xffff;
  if (isCtrlAltDel && typeof rfb.sendCtrlAltDel === 'function') {
    rfb.sendCtrlAltDel();
    return;
  }
  for (const k of keys) {
    rfb.sendKey(k.keysym, k.code, true);
  }
  window.setTimeout(() => {
    for (let i = keys.length - 1; i >= 0; i--) {
      rfb?.sendKey(keys[i].keysym, keys[i].code, false);
    }
  }, 60);
}

onMounted(connect);
watch(
  () => props.connection,
  () => {
    void connect();
  },
);
onBeforeUnmount(teardown);
defineExpose({ disconnect: teardown, sendSpecialKey, getMetrics });
</script>

<style scoped>
.sc-vnc {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  flex: 1;
  background: var(--bg-container);
}

.sc-vnc__status {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
  min-width: 0;
  white-space: nowrap;
}

.sc-vnc__dot {
  width: 6px;
  height: 6px;
  border-radius: var(--radius-sm);
  background: var(--pulse-offline);
  flex-shrink: 0;
}

.sc-vnc__status.is-connecting .sc-vnc__dot {
  background: var(--pulse-unknown);
}

.sc-vnc__status.is-connected .sc-vnc__dot {
  background: var(--pulse-online);
}
.sc-vnc__status.is-connected { color: var(--sev-p3-text); }
.sc-vnc__status.is-error { color: var(--status-error-text); }

.sc-vnc__status.is-error .sc-vnc__dot {
  background: var(--pulse-alarm);
}
.sc-vnc__stage { position: relative; display: flex; flex: 1; min-height: 0; }

.sc-vnc__screen {
  position: relative;
  flex: 1;
  min-height: 0;
  background: var(--terminal-bg);
  overflow: hidden;
}

.sc-vnc__screen :deep(canvas) {
  outline: none;
}

.sc-vnc__placeholder {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-3);
  padding: var(--space-6);
  background: var(--bg-container);
  color: var(--text-secondary);
  text-align: center;
  font-size: var(--font-size-body);
}
.sc-vnc__empty-icon { display: grid; place-items: center; width: 64px; height: 64px; border: 1px solid var(--border-subtle); border-radius: var(--radius-xl); background: var(--bg-elevated); color: var(--brand-500); }
.sc-vnc__empty-icon svg { width: 28px; height: 28px; }
.sc-vnc__placeholder.is-error .sc-vnc__empty-icon { color: var(--sev-p2-text); background: var(--sev-p2-bg); border-color: var(--sev-p2-border); }
.sc-vnc__placeholder > strong { font-size: var(--font-size-title); color: var(--text-primary); }
.sc-vnc__placeholder > p { margin: 0; max-width: 480px; line-height: 1.7; overflow-wrap: anywhere; }
.sc-vnc__connecting { font-size: var(--font-size-caption); color: var(--text-tertiary); }
</style>
