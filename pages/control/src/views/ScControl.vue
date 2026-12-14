<template>
  <div class="sc-control">
    <!-- 顶部工具条：状态 + 全局动作 -->
    <div class="ctrl-bar">
      <div class="bar-title">设备远程控制</div>
      <span class="pill" :class="statusTone">
        <i class="dot" :class="statusTone"></i>
        {{ status.text }}
      </span>
      <span v-if="form.sessionId" class="pill mono">{{ form.sessionId }}</span>
      <span class="bar-grow"></span>
      <ReButton size="small" :icon="Key" :type="keyboardMode ? 'primary' : 'default'" plain
                 :disabled="!controls.connected" @click="onToggleKeyboard">
        {{ keyboardMode ? '键盘已开启' : '开启键盘' }}
      </ReButton>
      <ReButton size="small" plain :aria-expanded="logOpen" aria-controls="ctrl-log" @click="toggleLog">
        {{ logOpen ? '收起日志' : '展开日志' }}
      </ReButton>
      <ReButton size="small" type="danger" plain :loading="disconnecting" :disabled="!controls.connected || disconnecting" @click="onDisconnect">
        断开
      </ReButton>
    </div>

    <!-- 后端不可用时的可读提示（代替一片黑） -->
    <div v-if="backendNotice" class="notice">
      <span class="notice-tag">后端</span>
      <span class="notice-text">{{ backendNotice }}</span>
      <ReButton link type="primary" size="small" @click="refreshBackend">重新检测</ReButton>
    </div>

    <div class="ctrl-body">
      <!-- 左栏：接入设置（选目标 → 信令 → 建立连接）+ 活跃会话 -->
      <div class="rail">
        <section class="card">
          <header class="card-head">
            <span>接入设置</span>
            <span class="bar-grow"></span>
            <span class="conn" :class="controls.connected ? 'ok' : controls.connecting ? 'warn' : 'idle'">
              {{ controls.connected ? '信令已连接' : controls.connecting ? '连接中' : '信令未连接' }}
            </span>
          </header>
          <div class="card-body">
            <div class="group">
              <div class="group-title">
                <span class="step" :class="{ dim: !!form.sessionId }">1</span>
                <span>目标设备</span>
              </div>
              <label class="field">
                <span>会话 ID</span>
                <ReInput v-model="form.sessionId" placeholder="device-001" aria-label="会话 ID" clearable :disabled="controls.connected">
                  <template #suffix>
                    <el-tooltip content="与后端创建的会话一致；重复填写同一 ID 会复用会话" placement="top">
                      <span class="field-info"><el-icon><InfoFilled /></el-icon></span>
                    </el-tooltip>
                  </template>
                </ReInput>
              </label>
              <label class="field">
                <span>Peer ID</span>
                <ReInput v-model="form.peerId" placeholder="browser-001" aria-label="Peer ID" clearable :disabled="controls.connected">
                  <template #suffix>
                    <el-tooltip content="本浏览器在本会话中的连接标识；留空时按会话 ID 自动生成" placement="top">
                      <span class="field-info"><el-icon><InfoFilled /></el-icon></span>
                    </el-tooltip>
                  </template>
                </ReInput>
              </label>
              <em class="field-tip">与后端会话一致；重复填写同一 ID 会复用会话</em>
            </div>

            <div class="group">
              <div class="group-title">
                <span class="step" :class="{ dim: controls.connected }">2</span>
                <span>信令地址</span>
              </div>
              <label class="field">
                <span>信令地址</span>
                <ReInput v-model="form.wsUrl" class="mono" placeholder="ws://host:10000/webrtc" aria-label="信令地址" clearable :disabled="controls.connected">
                  <template #suffix>
                    <el-tooltip content="后端 /control/config 下发的地址优先；手动修改只对本次连接生效" placement="top">
                      <span class="field-info"><el-icon><InfoFilled /></el-icon></span>
                    </el-tooltip>
                  </template>
                </ReInput>
              </label>
            </div>

            <ReButton type="primary" class="full" :loading="controls.connecting" :disabled="!form.sessionId || signalRunning === false"
                       @click="onConnect">
              建立连接
            </ReButton>
            <em v-if="signalRunning === false" class="field-tip">后端信令服务未运行，连接已禁用。</em>
          </div>
        </section>

        <section class="card grow">
          <header class="card-head">
            <span>活跃会话</span>
            <span class="count">{{ sessions.length }}</span>
            <span class="bar-grow"></span>
            <ReButton link type="primary" size="small" :loading="sessionLoading" @click="refreshSessions">
              刷新
            </ReButton>
          </header>
          <div ref="railListRef" class="card-body tight" @scroll="onRailScroll">
            <div
              v-for="s in pagedSessions"
              :key="s.sessionId"
              class="session"
              role="button"
              tabindex="0"
              :aria-label="`接入会话 ${s.sessionId}，${s.peerCount} 端`"
              @click="onPickSession(s.sessionId)"
              @keydown.enter.prevent="onPickSession(s.sessionId)"
              @keydown.space.prevent="onPickSession(s.sessionId)"
            >
              <i class="dot" :class="s.capturing ? 'ok' : 'idle'"></i>
              <span class="session-id mono">{{ s.sessionId }}</span>
              <span class="session-meta">{{ s.peerCount }} 端</span>
              <ReButton layout="square" size="small" type="primary" icon="Switch" :tip="`接入会话 ${s.sessionId}`" :aria-label="`接入会话 ${s.sessionId}`" :disabled="controls.connected" @click.stop="onPickSession(s.sessionId)" />
            </div>
            <div v-if="!sessions.length && sessionLoading" class="empty-mini">加载中…</div>
            <div v-else-if="!sessions.length && sessionLoadError" class="empty-mini">会话列表加载失败，点「刷新」重试</div>
            <div v-else-if="!sessions.length && bootstrapped" class="empty-mini">无活跃会话</div>
            <ReButton
              v-if="railHiddenCount > 0"
              class="rail-more"
              layout="square"
              size="small"
              plain
              icon="ArrowDown"
              :tip="`加载更多会话，还剩 ${railHiddenCount} 条`"
              :aria-label="`加载更多会话，还剩 ${railHiddenCount} 条`"
              @click="loadMoreRail"
            >
              还有 {{ railHiddenCount }} 条
            </ReButton>
          </div>
        </section>
      </div>

      <!-- 右栏：画面 -->
      <section class="screen">
        <header class="screen-head">
          <div class="tabs" role="tablist" aria-label="画面与屏幕源" @keydown="onTabsKeydown">
            <button type="button" id="ctrl-tab-video" role="tab" aria-controls="ctrl-panel-video" :tabindex="activeTab === 'video' ? 0 : -1" :aria-selected="activeTab === 'video'" class="tab" :class="{ on: activeTab === 'video' }" @click="activeTab = 'video'">
              画面
            </button>
            <button type="button" id="ctrl-tab-screens" role="tab" aria-controls="ctrl-panel-screens" :tabindex="activeTab === 'screens' ? 0 : -1" :aria-selected="activeTab === 'screens'" class="tab" :class="{ on: activeTab === 'screens' }" @click="switchScreens">
              屏幕源
            </button>
          </div>
          <span class="bar-grow"></span>
          <span class="hint mono">{{ coords }}</span>
          <ReButton layout="square" size="small" :icon="isFullscreen ? 'Close' : 'FullScreen'" :tip="isFullscreen ? '退出全屏' : '全屏画面'" :aria-label="isFullscreen ? '退出全屏' : '全屏画面'" :aria-pressed="isFullscreen" :disabled="!videoRef" @click="toggleFullscreen" />
        </header>

        <div v-show="activeTab === 'video'" id="ctrl-panel-video" role="tabpanel" aria-labelledby="ctrl-tab-video" class="stage"
             @mousedown="onMouseDown"
             @mouseup="onMouseUp"
             @mousemove="onMouseMove"
             @wheel="onWheel"
             @contextmenu="onContextMenu">
          <video id="remoteVideo" ref="videoRef" preload="auto" muted></video>

          <div v-if="!controls.connected" class="stage-empty">
            <div class="ring">▣</div>
            <h4>{{ form.sessionId ? '还没有接入画面' : '还没有选择目标设备' }}</h4>
            <p>
              填好左侧会话 ID 后点「建立连接」。连上之后，鼠标与键盘会直接作用在远端桌面。
            </p>
            <div class="chips">
              <span>1 填会话 ID</span>
              <span>2 建立连接</span>
              <span>3 开始操作</span>
            </div>
          </div>

          <span class="stage-badge">{{ controls.connected ? 'LIVE' : 'OFFLINE' }}</span>
          <span class="stage-meta mono">{{ streamMeta }}</span>
        </div>

        <div v-show="activeTab === 'screens'" id="ctrl-panel-screens" role="tabpanel" aria-labelledby="ctrl-tab-screens" class="screen-list">
          <div class="screen-list-head">
            <span>桌面采集源</span>
            <span class="bar-grow"></span>
            <ReButton size="small" plain :loading="screenLoading" @click="loadScreens">重新枚举</ReButton>
          </div>
          <div v-for="s in screens" :key="s.id" class="screen-row">
            <span class="mono">{{ s.id }}</span>
            <span class="screen-name">{{ s.name }}</span>
            <span class="mono">{{ s.width }} × {{ s.height }}</span>
            <span v-if="selectedScreenId === s.id" class="screen-current">当前</span>
            <ReButton layout="square" size="small" type="primary" icon="Switch" :tip="`切换到屏幕 ${s.id}`" :aria-label="`切换到屏幕 ${s.id}`" :loading="selectingScreenId === s.id" @click="onSelectScreen(s.id)" />
          </div>
          <div v-if="!screens.length" class="empty-mini">
            {{ screenLoading ? '枚举中…' : '没有可用的桌面源（后端未提供采集实现时恒为空）' }}
          </div>
        </div>
      </section>
    </div>

    <!-- 底部日志抽屉 -->
    <section v-show="logOpen" id="ctrl-log" class="log">
      <header class="log-head">
        <span>输出日志</span>
        <span class="count">{{ logLines.length }}</span>
        <span class="bar-grow"></span>
        <ReButton link size="small" @click="clearLog">清空</ReButton>
        <ReButton link size="small" @click="toggleLog">收起</ReButton>
      </header>
      <div ref="logContent" class="log-body">
        <div v-for="(line, i) in logLines" :key="i" class="log-line" :class="line.type">
          <span class="tm">{{ line.time }}</span>
          <span class="msg">{{ line.text }}</span>
        </div>
        <div v-if="!logLines.length" class="empty-mini">暂无日志</div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
  /**
   * 设备远程控制页面（任务流版式）
   *
   * <p>与 Java WebRtcServer 的交互协议（`/webrtc` 信令 WebSocket）：</p>
   * <ul>
   *   <li>握手 query 带 {@code sessionId}、{@code peerId} 与会话级短时令牌（后端按会话校验）</li>
   *   <li>浏览器作为 offerer：先建一个 DataChannel（让 offer 携带 SCTP），再发送首帧
   *       `{"sessionId":"&lt;会话ID&gt;","peerId":"&lt;PeerID&gt;","type":"offer","payload":"&lt;SDP offer&gt;"}`</li>
   *   <li>接收 `{"type":"answer","peerId":"&lt;PeerID&gt;","payload":"&lt;SDP answer&gt;"}` → setRemoteDescription</li>
   *   <li>接收 `{"type":"ice-candidate","payload":"&lt;候选人 JSON 文本&gt;"}` → addIceCandidate</li>
   *   <li>Java 侧创建 "control" 数据通道 → 浏览器 ondatachannel 收到后发送键鼠事件</li>
   *   <li>Java 侧推送桌面视频轨道 → ontrack → video</li>
   * </ul>
   *
   * <p>sessionId 是 REST 创建的会话标识，peerId 才是本浏览器连接的标识；
   * 同一会话可并存多个 Peer（服务端上限 4 个）。</p>
   *
   * <p>版式：左栏是一条三步流程（选目标 → 信令 → 会话），右栏是画面，日志收进可折叠抽屉。
   * 后端未挂载时（`/control/**` 404/403/500）在顶部给出可读提示，而不是让画面一片黑。</p>
   *
   * @author CH
   * @since 4.0.0.50
   */
  import { ref, reactive, computed, onMounted, onBeforeUnmount, nextTick } from 'vue'
  import { ElMessage, ElMessageBox } from 'element-plus'
  import { InfoFilled, Key } from '@element-plus/icons-vue'
  import {
    createControlSession,
    destroyControlSession,
    getControlConfig,
    listControlSessions,
    listControlScreens,
    selectControlScreen,
    keyboardEventJson,
    mouseEventJson,
    signalingUrl,
    withSignalingToken,
  } from '../api/controlApi'
  import type { ControlIceServer, ControlScreen, ControlSession, KeyboardEventPayload, MouseEventPayload } from '../api/controlApi'
import ReButton from '@repo/ui/re-button'
  import ReInput from '@repo/ui/re-input'

  /** WebRTC 信令服务端点 */
  const WS_URL = signalingUrl()

  /** 远程桌面视频流 */
  const remoteStream = ref<MediaStream | null>(null)
  const videoRef = ref<HTMLVideoElement>()
  const logContent = ref<HTMLDivElement>()

  /** 状态 */
  const controls = reactive<{ connecting: boolean; connected: boolean; online: boolean }>({
    connecting: false,
    connected: false,
    online: false,
  })

  const status = reactive<{ type: 'info' | 'success' | 'warning' | 'error'; text: string }>({
    type: 'info',
    text: '未连接',
  })

  const form = reactive<{ sessionId: string; peerId: string; wsUrl: string }>({
    sessionId: '',
    peerId: '',
    wsUrl: WS_URL,
  })

  const logLines = ref<{ time: string; type: string; text: string }[]>([])
  const sessions = ref<ControlSession[]>([])
  const screens = ref<ControlScreen[]>([])

  /** 全局令牌（/control/config 下发，仅作无短时令牌时的兼容回退） */
  const signalingToken = ref('')
  /** 会话级短时令牌（创建会话时签发，连接时优先使用） */
  const sessionToken = ref('')
  /** ICE 服务器列表（/control/config 下发；未配置时同网直连） */
  const iceServers = ref<ControlIceServer[]>([])
  /** 当前已选屏幕 ID（/config 回显 + 切换时更新） */
  const selectedScreenId = ref<string | null>(null)
  /** 信令服务是否在跑（/control/config 回显；false 时连接必失败，先给明确结论） */
  const signalRunning = ref<boolean | null>(null)
  /** 后端配置的采集帧率（/control/config 回显；未连通时只作配置展示，不冒充实测） */
  const configFrameRate = ref<number | null>(null)
  /** 实测帧率：由 video.requestVideoFrameCallback 统计，未连通时为 — */
  const measuredFps = ref<number | null>(null)
  /** 实测分辨率：来自 video.videoWidth/Height，未连通时为 — */
  const streamSize = ref('')
  /** 连接质量：local-candidate 的 RTT 与 inbound-rtp 帧率/码率（getStats 真值，未拿到时为空，不臆造） */
  const streamRtt = ref<number | null>(null)
  const streamBitrate = ref<number | null>(null)
  const streamFramesRate = ref<number | null>(null)
  let prevBytesReceived: number | null = null
  let prevStatsAt = 0
  let statsTimer: ReturnType<typeof setInterval> | null = null
  let fpsTimer: ReturnType<typeof setInterval> | null = null
  let fpsFrames = 0
  let fpsWindowStart = 0
  /** FPS 循环开关：rAF 回调没有句柄可取消，停转靠此标志在下一帧自停 */
  let fpsRunning = false
  const selectingScreenId = ref<string | null>(null)

  /** 面板状态：日志抽屉、右侧页签、加载中、后端可用性 */
  const logOpen = ref(true)
  const activeTab = ref<'video' | 'screens'>('video')
  const sessionLoading = ref(false)
  const screenLoading = ref(false)
  const backendNotice = ref('')
  /** 首载是否完成（含失败）：未完成前不展示「无活跃会话」假空态 */
  const bootstrapped = ref(false)
  /** 本次会话拉取是否失败，决定空态与错误态取舍 */
  const sessionLoadError = ref(false)
  /** 鼠标移动日志节流：每帧只发数据、不记日志，避免刷爆抽屉 */
  let lastMoveLoggedAt = 0

  /** 连入端通道 */
  let ws: WebSocket | null = null
  let pc: RTCPeerConnection | null = null
  let controlChannel: RTCDataChannel | null = null

  /** 本地 ICE 候选缓冲：offer 帧发送前先缓存，保证首帧携带会话 ID */
  let pendingCandidates: { sdpMid: string | null; sdpMLineIndex: number | null; sdp: string }[] = []
  /** offer 是否已发送 */
  let offerSent = false

  /** 鼠标移动合并：每帧最多发一次，避免高频 mousemove 刷爆 DataChannel */
  let pendingMove: { x: number; y: number } | null = null
  let moveFrame = 0

  /** 键盘模式 */
  const keyboardMode = ref(false)

  /** 鼠标坐标显示（未进入画面时是占位符，不代表连接状态） */
  const coords = ref('—')
  /** 是否处于全屏（由 fullscreenchange 同步，Esc 退出也会回落） */
  const isFullscreen = ref(false)

  function onFullscreenChange(): void {
    isFullscreen.value = !!document.fullscreenElement
  }

  /** 画面徽标：已连接显示实测 FPS、分辨率、码率与 RTT；未连接只显示配置帧率并明确未测 */
  const streamMeta = computed(() => {
    if (controls.connected && measuredFps.value != null) {
      // 有 getStats 的 inbound-rtp framesPerSecond 时以它为准；本地 rAF 回落是显示帧近似，不冒充视频实测
      const fps = streamFramesRate.value != null
        ? `${streamFramesRate.value.toFixed(1)} FPS`
        : `约 ${measuredFps.value.toFixed(1)} FPS(近似)`
      const quality: string[] = []
      if (streamBitrate.value != null) quality.push(streamBitrate.value >= 1000000 ? `${(streamBitrate.value / 1000000).toFixed(1)} Mbps` : `${(streamBitrate.value / 1000).toFixed(0)} kbps`)
      if (streamRtt.value != null) quality.push(`RTT ${Math.round(streamRtt.value * 1000)} ms`)
      return `实测 ${fps} · ${streamSize.value || '—'}${quality.length ? ` · ${quality.join(' · ')}` : ''}${configFrameRate.value ? ` · 配置 ${configFrameRate.value}` : ''}`
    }
    if (controls.connected) return `连接中 · 配置 ${configFrameRate.value ?? '—'} FPS`
    return configFrameRate.value ? `配置 ${configFrameRate.value} FPS · 未连通未测` : '未连通 · FPS 未测'
  })

  /** 状态胶囊的色调 */
  const statusTone = computed(() => {
    switch (status.type) {
      case 'success':
        return 'ok'
      case 'warning':
        return 'warn'
      case 'error':
        return 'err'
      default:
        return 'idle'
    }
  })

  /** 页签键盘漫游：左右箭头/Home/End 切换并移动焦点（APG tablist 口径） */
  function onTabsKeydown(e: KeyboardEvent): void {
    const tabs: Array<'video' | 'screens'> = ['video', 'screens']
    const idx = tabs.indexOf(activeTab.value)
    let next: 'video' | 'screens' | null = null
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = tabs[(idx + 1) % tabs.length]
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = tabs[(idx + tabs.length - 1) % tabs.length]
    else if (e.key === 'Home') next = tabs[0]
    else if (e.key === 'End') next = tabs[tabs.length - 1]
    else return
    e.preventDefault()
    if (next === 'screens') void switchScreens()
    else activeTab.value = next
    nextTick(() => document.getElementById(`ctrl-tab-${next}`)?.focus())
  }

  /** 全屏画面：优先元素全屏（宿主壳内可用），失败回落 requestFullscreen 到舞台 */
  async function toggleFullscreen(): Promise<void> {
    const el = videoRef.value
    if (!el) return
    try {
      const stage = el.closest('.stage') as HTMLElement | null
      const target = stage ?? el
      if (document.fullscreenElement) await document.exitFullscreen()
      else await target.requestFullscreen()
    } catch (e) {
      addLog('warn', `[media] 全屏失败: ${String(e)}`)
      ElMessage.warning('全屏失败，请确认浏览器允许全屏')
    }
  }

  /** 连接质量采样：2 秒读一次 getStats（RTT 取 local-candidate，码率/帧率取 inbound-rtp） */
  function startStatsMeter(): void {
    stopStatsMeter(true)
    statsTimer = setInterval(() => {
      void collectStreamStats()
    }, 2000)
  }

  function stopStatsMeter(keep = false): void {
    if (statsTimer) {
      clearInterval(statsTimer)
      statsTimer = null
    }
    prevBytesReceived = null
    prevStatsAt = 0
    if (!keep) {
      streamRtt.value = null
      streamBitrate.value = null
      streamFramesRate.value = null
    }
  }

  async function collectStreamStats(): Promise<void> {
    if (!pc || pc.connectionState !== 'connected') return
    try {
      const report = await pc.getStats()
      let rtt: number | null = null
      let bytesReceived: number | null = null
      let frames: number | null = null
      report.forEach((s) => {
        const st = s as unknown as Record<string, unknown>
        const type = typeof st.type === 'string' ? st.type : ''
        if (type === 'local-candidate' && typeof st.currentRoundTripTime === 'number') rtt = st.currentRoundTripTime as number
        if (type === 'candidate-pair' && typeof st.currentRoundTripTime === 'number' && (st.state === 'succeeded' || st.nominated === true)) rtt = st.currentRoundTripTime as number
        if (type === 'inbound-rtp' && (st.mediaType === 'video' || st.kind === 'video')) {
          if (typeof st.framesPerSecond === 'number') frames = st.framesPerSecond as number
          if (typeof st.bytesReceived === 'number') bytesReceived = st.bytesReceived as number
        }
      })
      const now = performance.now()
      if (rtt != null) streamRtt.value = rtt
      if (frames != null) streamFramesRate.value = frames
      // 码率只能用相邻采样的字节增量推导：累计 bytesReceived 直接当 bps 会随连接时长线性虚增
      if (bytesReceived != null) {
        if (prevBytesReceived != null && prevStatsAt > 0 && now > prevStatsAt) {
          const deltaBytes = bytesReceived - prevBytesReceived
          if (deltaBytes >= 0) streamBitrate.value = (deltaBytes * 8) / ((now - prevStatsAt) / 1000)
        }
        prevBytesReceived = bytesReceived
        prevStatsAt = now
      }
    } catch {
      // getStats 失败只放弃本轮采样，不影响连接与控制
    }
  }

  function addLog(type: string, ...args: any[]): void {
    const now = new Date().toLocaleTimeString('zh-CN', { hour12: false })
    logLines.value.push({ time: now, type, text: args.join(' ') })
    if (logLines.value.length > 300) logLines.value = logLines.value.slice(-300)
    nextTick(() => {
      if (logContent.value) logContent.value.scrollTop = logContent.value.scrollHeight
    })
  }

  function clearLog(): void {
    logLines.value = []
  }

  function toggleLog(): void {
    logOpen.value = !logOpen.value
  }

  function setStatus(type: 'info' | 'success' | 'warning' | 'error', text: string): void {
    status.type = type
    status.text = text
    addLog(type === 'error' ? 'err' : type === 'warning' ? 'warn' : 'ok', `[status] ${text}`)
  }

  /**
   * 把后端请求失败翻译成一句人话。
   *
   * <p>`/control/**` 在网关鉴权兜底与「映射不存在」两种情况下都可能返回 403，
   * 前端看到的只是状态码，因此这里按状态码给出可执行的下一步提示。</p>
   *
   * @param e 抛出的异常
   * @returns 提示文本；能确认后端可用时返回空串
   */
  function describeBackendError(e: unknown): string {
    const text = String((e as Error)?.message ?? e)
    if (/\b500\b/.test(text)) {
      return '后端 /control 接口返回 500：控制模块已挂载但内部实现不可用（多为 WebRTC 采集/信令未就绪）。'
    }
    if (/\b403\b/.test(text)) {
      return '后端 /control 接口返回 403：monitor 后端没有挂载远程控制模块，或当前会话未通过鉴权。'
    }
    if (/\b404\b/.test(text)) {
      return '后端 /control 接口返回 404：monitor 后端没有挂载远程控制模块。'
    }
    if (/用户信息不存在|重新登录/.test(text)) {
      return '后端 /control 接口未放行：网关报「用户信息不存在」，通常是该路径未在鉴权白名单内。'
    }
    return ''
  }

  /** 本浏览器连接的 Peer 标识：表单填写优先，未填时按会话回退生成 */
  function currentPeerId(): string {
    const v = (form.peerId || '').trim()
    return v || `peer-${form.sessionId || 'default'}`
  }

  /** 创建并挂接本地 PeerConnection */
  function createPeer(): RTCPeerConnection {
    const rtc = new RTCPeerConnection({
      iceServers: iceServers.value.map((s) => ({
        urls: s.urls,
        username: s.username ?? undefined,
        credential: s.credential ?? undefined,
      })),
    })

    // 关键：offerer 必须先建 DataChannel，SDP 才会带 m=application(SCTP)，
    // Java 端创建的 "control" 通道才能协商成功。
    rtc.createDataChannel('browser')

    // 关键：offer 必须自带一条 video m-line（只收不发）。
    // 后端 WebRtcPeerImpl 是在收到 offer 之后才 addTrack(桌面轨道) 并 createAnswer；
    // 而 answer 不允许新增 offer 里没有的 m-line。少了这句，SDP 只有 data channel，
    // 后端加轨被 Chrome 丢弃 —— 表现为「已连接、DataChannel 通、但没有画面、video 宽高为 0」。
    rtc.addTransceiver('video', { direction: 'recvonly' })

    const genEarly = connectGeneration
    rtc.ondatachannel = (e: RTCDataChannelEvent) => {
      if (genEarly !== connectGeneration) return
      const ch = e.channel
      addLog('ok', `[channel] ${ch.readyState} → ${ch.label}`)
      ch.onopen = () => {
        controlChannel = ch
        addLog('ok', `[control] channel open: ${ch.label}`)
      }
      ch.onclose = () => {
        addLog('ok', `[control] channel close: ${ch.label}`)
        controlChannel = null
      }
      ch.onmessage = (ev: MessageEvent) => {
        const msg = ev.data instanceof ArrayBuffer ? new TextDecoder().decode(ev.data) : String(ev.data)
        addLog('ok', `[control] ${msg}`)
      }
      if (ch.readyState === 'open') {
        controlChannel = ch
        addLog('ok', `[control] channel already open: ${ch.label}`)
      }
    }

    rtc.ontrack = (e: RTCTrackEvent) => {
      if (genEarly !== connectGeneration) return
      addLog('ok', `[media] remote track: ${e.track?.id} streams=${e.streams.length}`)
      const stream = e.streams[0] ?? new MediaStream([e.track])
      if (remoteStream.value) remoteStream.value.getTracks().forEach((t) => t.stop())
      remoteStream.value = stream
      if (videoRef.value) {
        videoRef.value.srcObject = stream
        playVideo()
      }
      startFpsMeter()
    }

    const gen = connectGeneration
    rtc.onconnectionstatechange = () => {
      if (gen !== connectGeneration) return
      const s = rtc.connectionState
      addLog('ok', `[state] ${s}`)
      switch (s) {
        case 'connected':
          controls.online = true
          controls.connected = true
          coords.value = '—'
          clearReconnect()
          setStatus('success', '已连接')
          startStatsMeter()
          void collectStreamStats()
          // 会话在 onConnect 里才创建，挂载时那一次刷新拿不到；连上后补一次，
          // 左栏「活跃会话」才不会一直是 0。
          void refreshSessions()
          break
        case 'failed':
          controls.connecting = false
          controls.connected = false
          controls.online = false
          stopFpsMeter()
          stopStatsMeter()
          setStatus('warning', '连接失败，正在自动重连')
          scheduleReconnect()
          break
        case 'disconnected':
          controls.connecting = false
          controls.connected = false
          controls.online = false
          stopFpsMeter()
          stopStatsMeter()
          setStatus('warning', '连接已断开，正在自动重连')
          scheduleReconnect()
          break
        case 'closed':
          controls.connecting = false
          controls.connected = false
          controls.online = false
          stopFpsMeter()
          stopStatsMeter()
          setStatus('info', '连接已断开')
          break
      }
    }

    rtc.onicecandidate = (e: RTCPeerConnectionIceEvent) => {
      if (!e.candidate) return
      const init = {
        sdpMid: e.candidate.sdpMid,
        sdpMLineIndex: e.candidate.sdpMLineIndex,
        sdp: e.candidate.candidate,
      }
      if (!offerSent) {
        pendingCandidates.push(init)
        return
      }
      sendSignaling({ sessionId: form.sessionId, peerId: currentPeerId(), type: 'ice-candidate', payload: JSON.stringify(init) })
      addLog('ok', `[ice] sent candidate: ${init.sdp}`)
    }
    return rtc
  }

  /** 实测 FPS：优先 requestVideoFrameCallback 逐帧计数，1 秒窗口出值；不支持时回落 rAF 近似 */
  function startFpsMeter(): void {
    stopFpsMeter()
    fpsRunning = true
    fpsFrames = 0
    fpsWindowStart = performance.now()
    const tick = () => {
      if (!fpsRunning) return
      const el = videoRef.value
      if (!el) return
      streamSize.value = el.videoWidth && el.videoHeight ? `${el.videoWidth}×${el.videoHeight}` : ''
      fpsFrames++
      window.requestAnimationFrame(tick)
    }
    if (videoRef.value && 'requestVideoFrameCallback' in videoRef.value) {
      const onFrame = () => {
        if (!fpsRunning) return
        fpsFrames++
        const el = videoRef.value
        if (el) streamSize.value = el.videoWidth && el.videoHeight ? `${el.videoWidth}×${el.videoHeight}` : ''
        ;(el as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number })?.requestVideoFrameCallback?.(onFrame)
      }
      ;(videoRef.value as HTMLVideoElement & { requestVideoFrameCallback: (cb: () => void) => number }).requestVideoFrameCallback(onFrame)
    } else {
      // 回落 rAF 时数的是显示帧而非视频帧，徽标仍标「实测」会高估；此处只作近似并收敛到视频帧率上限
      window.requestAnimationFrame(tick)
    }
    fpsTimer = setInterval(() => {
      const now = performance.now()
      const elapsed = (now - fpsWindowStart) / 1000
      if (elapsed >= 1 && fpsFrames > 0) {
        measuredFps.value = fpsFrames / elapsed
        fpsFrames = 0
        fpsWindowStart = now
      }
    }, 1000)
  }

  function stopFpsMeter(): void {
    fpsRunning = false
    if (fpsTimer) {
      clearInterval(fpsTimer)
      fpsTimer = null
    }
    measuredFps.value = null
    streamSize.value = ''
    fpsFrames = 0
  }

  /** 手动暴露远程桌面视频流 */
  async function playVideo(): Promise<void> {
    const el = videoRef.value
    if (!el) return
    try {
      await el.play()
    } catch {
      // 自动播放被拦截时不抛错
    }
  }

  /** 建立 WS 长连接（等待 onopen 完成；仅连接建立阶段的 onerror/onclose 才拒绝） */
  function connectWs(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const gen = connectGeneration
      const token = sessionToken.value || signalingToken.value
      ws = new WebSocket(withSignalingToken(form.wsUrl, token, form.sessionId, currentPeerId()))
      ws.binaryType = 'arraybuffer'
      let settled = false
      ws.onopen = () => {
        if (gen !== connectGeneration) return
        addLog('ok', '[ws] connected')
        settled = true
        resolve()
      }
      ws.onclose = (ev: CloseEvent) => {
        if (gen !== connectGeneration) return
        addLog('warn', `[ws] closed code=${ev.code}`)
        if (!settled) {
          settled = true
          reject(new Error(`WebSocket closed code=${ev.code}`))
        } else if (controls.connected || controls.connecting) {
          // 已打开后被远端关闭：同步连接状态并走退避重连，避免胶囊仍显示「已连接」
          controls.connecting = false
          controls.connected = false
          controls.online = false
          setStatus('warning', '信令连接已断开，正在自动重连')
          scheduleReconnect()
        }
      }
      ws.onerror = () => {
        if (gen !== connectGeneration) return
        addLog('err', '[ws] error')
        if (!settled) {
          settled = true
          reject(new Error('WebSocket error'))
        }
      }
      ws.onmessage = (ev: MessageEvent) => {
        if (gen !== connectGeneration) return
        handleFrame(ev.data)
      }
    })
  }

  /** 将信令消息发送至 Java 服务端 */
  function sendSignaling(msg: Record<string, unknown>): void {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg))
      return
    }
    addLog('warn', '[sig] ws not ready')
  }

  /** 处理入站信令帧 */
  function handleFrame(data: any): void {
    const raw = (typeof data === 'string' && data) || (data instanceof ArrayBuffer && new TextDecoder().decode(data))
    if (!raw) {
      addLog('warn', '[sig] unknown frame', typeof data)
      return
    }
    let frame: { type?: string; payload?: string; peerId?: string }
    try {
      frame = JSON.parse(raw)
    } catch {
      addLog('warn', '[sig] parse fail', raw)
      return
    }
    // 多 Peer 时只处理发给本连接的帧（服务端已按 peerId 路由，此处再兜一层）
    if (frame.peerId && frame.peerId !== currentPeerId()) {
      addLog('warn', `[sig] peer mismatch: ${frame.peerId}`)
      return
    }
    const { type, payload } = frame
    switch (type) {
      case 'answer':
        addLog('ok', `[sdp] answer received (len=${payload ? payload.length : 0})`)
        if (!pc) return
        pc.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp: payload! }))
          .then(() => addLog('ok', '[sdp] remote description set (answer)'))
          .catch((e: any) => addLog('err', `[sdp] setRemoteDescription failed: ${String(e)}`))
        break
      case 'ice-candidate':
        if (!pc || !payload) return
        try {
          const init = JSON.parse(payload) as {
            sdpMid?: string | null
            sdpMLineIndex?: number | null
            sdp?: string
            candidate?: string
          }
          pc.addIceCandidate({
            candidate: init.candidate ?? init.sdp ?? '',
            sdpMid: init.sdpMid ?? undefined,
            sdpMLineIndex: init.sdpMLineIndex ?? undefined,
          })
            .then(() => addLog('ok', '[ice] candidate added'))
            .catch((e: any) => addLog('err', `[ice] addIceCandidate failed: ${String(e)}`))
        } catch (e: any) {
          addLog('err', `[ice] parse failed: ${String(e)}`)
        }
        break
      case 'ok':
        addLog('ok', '[sig] ok')
        break
      default:
        addLog('warn', `[sig] unknown type: ${type}`)
    }
  }

  /** 映射鼠标坐标到远端视频流像素空间（扣掉 object-fit: contain 的黑边） */
  function mapPixel(e: MouseEvent): { x: number; y: number } {
    const el = videoRef.value
    if (!el) return { x: 0, y: 0 }
    const rect = el.getBoundingClientRect()
    const streamW = el.videoWidth || rect.width
    const streamH = el.videoHeight || rect.height
    if (!rect.width || !rect.height || !streamW || !streamH) {
      return { x: 0, y: 0 }
    }
    // video 是 object-fit: contain：先算出实际画面区域（居中），再按缩放比换算
    const scale = Math.min(rect.width / streamW, rect.height / streamH)
    const offsetX = (rect.width - streamW * scale) / 2
    const offsetY = (rect.height - streamH * scale) / 2
    const x = (e.clientX - rect.left - offsetX) / scale
    const y = (e.clientY - rect.top - offsetY) / scale
    return {
      x: Math.max(0, Math.min(streamW - 1, Math.floor(x))),
      y: Math.max(0, Math.min(streamH - 1, Math.floor(y))),
    }
  }

  /** 发送原始控制事件 JSON（字段平铺到根节点）；label 为空表示静默（数据照发，不写日志） */
  function sendRaw(json: string, label: string): void {
    const ch = controlChannel
    if (!ch || ch.readyState !== 'open') {
      if (label) addLog('warn', '[control] channel not ready')
      return
    }
    ch.send(json)
    if (label) addLog('ok', `[control] ${label}`)
  }

  /** 发送鼠标事件；move 已在 flushMove 节流，此处只负责 press/release/wheel 的日志开关由调用方决定 */
  function sendMouse(payload: MouseEventPayload): void {
    sendRaw(mouseEventJson(payload), `mouse ${payload.action} (${payload.x},${payload.y})`)
  }

  /** 发送鼠标事件（静默）：数据照发，不写日志，适合高频 press/release 之外的批量帧 */
  function sendMouseSilent(payload: MouseEventPayload): void {
    sendRaw(mouseEventJson(payload), '')
  }

  /** 已按下按键：长按自动重复时只发一次 down，松开/失焦/关闭时统一补 up */
  const pressedKeys = new Set<string>()

  /** 浏览器 KeyboardEvent.code → Java AWT VK 码（契约只认 keyCode，故在前端映射） */
  const CODE_TO_VK: Record<string, number> = {
    Escape: 27, Digit1: 49, Digit2: 50, Digit3: 51, Digit4: 52, Digit5: 53, Digit6: 54, Digit7: 55, Digit8: 56, Digit9: 57, Digit0: 48,
    Minus: 45, Equal: 61, Backspace: 8, Tab: 9,
    KeyQ: 81, KeyW: 87, KeyE: 69, KeyR: 82, KeyT: 84, KeyY: 89, KeyU: 85, KeyI: 73, KeyO: 79, KeyP: 80,
    BracketLeft: 91, BracketRight: 93, Enter: 10,
    KeyA: 65, KeyS: 83, KeyD: 68, KeyF: 70, KeyG: 71, KeyH: 72, KeyJ: 74, KeyK: 75, KeyL: 76,
    Semicolon: 59, Quote: 222, Backquote: 192,
    Backslash: 92,
    KeyZ: 90, KeyX: 88, KeyC: 67, KeyV: 86, KeyB: 66, KeyN: 78, KeyM: 77,
    Comma: 44, Period: 46, Slash: 47,
    Space: 32,
    F1: 112, F2: 113, F3: 114, F4: 115, F5: 116, F6: 117, F7: 118, F8: 119, F9: 120, F10: 121, F11: 122, F12: 123,
    CapsLock: 20, ShiftLeft: 16, ShiftRight: 16, ControlLeft: 17, ControlRight: 17, AltLeft: 18, AltRight: 18, MetaLeft: 157, MetaRight: 157,
    ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40,
    Insert: 155, Delete: 127, Home: 36, End: 35, PageUp: 33, PageDown: 34,
    Numpad0: 96, Numpad1: 97, Numpad2: 98, Numpad3: 99, Numpad4: 100, Numpad5: 101, Numpad6: 102, Numpad7: 103, Numpad8: 104, Numpad9: 105,
    NumpadMultiply: 106, NumpadAdd: 107, NumpadSubtract: 109, NumpadDecimal: 110, NumpadDivide: 111,
  }

  /** 取 AWT VK 码：优先 code（布局无关），缺失时回退 keyCode */
  function resolveVkCode(e: KeyboardEvent): number {
    return CODE_TO_VK[e.code] ?? e.keyCode ?? 0
  }

  function sendKeyboardEvent(code: string, vk: number, action: 'down' | 'up', e?: KeyboardEvent): void {
    if (action === 'down') {
      if (pressedKeys.has(code)) return
      pressedKeys.add(code)
    } else {
      pressedKeys.delete(code)
    }
    sendKeyboard({
      type: 'keyboard', path: 'control', timestamp: Date.now(), keyCode: vk, action,
      control: e?.ctrlKey ?? false, alt: e?.altKey ?? false, shift: e?.shiftKey ?? false, meta: e?.metaKey ?? false,
    })
  }

  /** 失焦/断开/关闭键盘模式时把所有已按下键补发 up，避免远端卡键 */
  function releaseAllKeys(): void {
    for (const code of [...pressedKeys]) {
      sendKeyboardEvent(code, CODE_TO_VK[code] ?? 0, 'up')
    }
    pressedKeys.clear()
  }

  /** 发送键盘事件；松开(up)记一条日志，下按(down)静默，避免长按刷满抽屉 */
  function sendKeyboard(payload: KeyboardEventPayload): void {
    const json = keyboardEventJson(payload)
    if (payload.action === 'up') sendRaw(json, `keyboard up keyCode=${payload.keyCode}`)
    else sendRaw(json, '')
  }

  /** 连接时才吞掉右键菜单（未连接时保留浏览器原生菜单/右键刷新） */
  function onContextMenu(e: MouseEvent): void {
    if (controls.connected) e.preventDefault()
  }

  /** 焦点在表单控件内时不接管键盘，避免吞掉输入/Tab/快捷键 */
  function isFormTarget(e: KeyboardEvent): boolean {
    const t = e.target as HTMLElement | null
    if (!t) return false
    return t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable
  }

  /** 断开进行中：防止连点重复销毁同一会话 */
  const disconnecting = ref(false)
  /** 断线重连：临时断联时按退避自动重连（上限 3 次），用户主动断开不触发 */
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let reconnectAttempts = 0
  const MAX_RECONNECT = 3
  /** 连接代次：每次新建连接递增，旧 pc/ws 的迟到事件按代次丢弃，避免重连后旧回调误改状态 */
  let connectGeneration = 0

  function clearReconnect(): void {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
    reconnectAttempts = 0
  }

  function scheduleReconnect(): void {
    if (reconnectTimer || reconnectAttempts >= MAX_RECONNECT || disconnecting.value) return
    reconnectAttempts++
    const delay = Math.min(2000 * (2 ** (reconnectAttempts - 1)), 16000)
    addLog('warn', `[ws] 将在 ${delay}ms 后重连（第 ${reconnectAttempts}/${MAX_RECONNECT} 次）`)
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      void onConnect()
    }, delay)
  }

  /** 退出连接 */
  async function onDisconnect(): Promise<void> {
    if (disconnecting.value) return
    disconnecting.value = true
    clearReconnect()
    stopFpsMeter()
    stopStatsMeter()
    releaseAllKeys()
    const sessionId = form.sessionId
    if (pc) {
      pc.close()
      pc = null
    }
    if (ws) {
      ws.close()
      ws = null
    }
    if (remoteStream.value) {
      remoteStream.value.getTracks().forEach((t) => t.stop())
      remoteStream.value = null
    }
    const video = videoRef.value
    if (video) {
      video.srcObject = null
      video.pause()
    }
    controlChannel = null
    pendingCandidates = []
    offerSent = false
    if (moveFrame) {
      cancelAnimationFrame(moveFrame)
      moveFrame = 0
    }
    pendingMove = null
    controls.connected = false
    controls.online = false
    keyboardMode.value = false
    coords.value = '—'
    setStatus('info', '已断开')
    if (sessionId) {
      try {
        await destroyControlSession(sessionId)
      } catch {
        // 会话可能不存在，忽略
      }
    }
    disconnecting.value = false
  }

  /** 连接（先建 WebSocket，再走 Offer/Answer 信令） */
  async function onConnect(): Promise<void> {
    if (!form.sessionId) {
      ElMessage.warning('请填写会话 ID')
      return
    }
    if (controls.connecting) return
    // 代次递增并清掉上一轮残留连接：重连/重入时旧 ws/pc 的迟到回调不会再改状态
    connectGeneration++
    controls.connecting = true
    controls.connected = false
    controls.online = false
    stopFpsMeter()
    stopStatsMeter()
    if (pc) {
      try { pc.close() } catch { /* 已关闭 */ }
      pc = null
    }
    if (ws) {
      try { ws.close() } catch { /* 已关闭 */ }
      ws = null
    }
    if (remoteStream.value) {
      remoteStream.value.getTracks().forEach((t) => t.stop())
      remoteStream.value = null
    }
    if (videoRef.value) {
      videoRef.value.srcObject = null
      videoRef.value.pause()
    }
    controlChannel = null
    setStatus('warning', '连接中...')
    clearLog()

    try {
      const session = await createControlSession({ sessionId: form.sessionId, peerId: currentPeerId() })
      sessionToken.value = session.sessionToken || ''
      addLog('ok', `[session] created: ${JSON.stringify(session)}`)
      // 带 sessionId 的握手只认会话级短时令牌：创建成功却未下发令牌即中止，
      // 不再拿全局令牌去撞必被拒的握手（避免误判为网络故障）
      if (!sessionToken.value) {
        controls.connecting = false
        setStatus('error', '会话令牌未下发')
        ElMessage.error('会话创建成功但未下发短时令牌，已中止连接')
        addLog('err', '[session] sessionToken empty, abort connect')
        try { await destroyControlSession(form.sessionId) } catch { /* 已创建的会话回收失败只记日志 */ }
        return
      }
    } catch (e) {
      // 会话创建失败即中止：无令牌时带 sessionId 握手必被拒，继续连只会误报为信令故障
      sessionToken.value = ''
      controls.connecting = false
      setStatus('error', '会话创建失败')
      ElMessage.error(describeBackendError(e) || '会话创建失败，请检查后端会话接口后重试')
      addLog('err', `[session] create fail, abort connect: ${String(e)}`)
      return
    }

    try {
      await connectWs()
      addLog('ok', '[ws] signaling connection established')
    } catch (e) {
      addLog('err', `[ws] signaling fail: ${String(e)}`)
      ElMessage.error('信令连接失败：请确认后端信令服务已运行且地址可达（当前地址 ' + form.wsUrl + '）')
      // 失败后必须落回可重试的状态，否则顶部胶囊会一直停在「连接中...」
      // await 后 TS 会把模块变量窄化成 never，清理由显式类型的参数函数承接
      const cleanupFailedWs = (sock: WebSocket | null): void => {
        if (!sock) return
        sock.onclose = null
        sock.onerror = null
        sock.onmessage = null
        try { sock.close() } catch { /* 已关闭 */ }
        if (ws === sock) ws = null
      }
      cleanupFailedWs(ws)
      controls.connecting = false
      controls.connected = false
      controls.online = false
      setStatus('error', '信令连接失败')
      try { await destroyControlSession(form.sessionId) } catch { /* 已创建的会话回收失败只记日志 */ }
      return
    }

    try {
      offerSent = false
      pendingCandidates = []
      pc = createPeer()
      const offer = await pc.createOffer()
      await pc.setLocalDescription(offer)
      addLog('ok', '[sdp] offer created')
      sendSignaling({ sessionId: form.sessionId, peerId: currentPeerId(), type: 'offer', payload: String(offer.sdp ?? '') })
      offerSent = true
      // 发送 offer 前缓存的 ICE 候选
      for (const candidate of pendingCandidates) {
        sendSignaling({ sessionId: form.sessionId, peerId: currentPeerId(), type: 'ice-candidate', payload: JSON.stringify(candidate) })
      }
      pendingCandidates = []
      controls.connecting = false
      addLog('ok', '[sdp] offer sent to signaling server')
    } catch (e) {
      addLog('err', `[signaling] offer fail: ${String(e)}`)
      ElMessage.error('信令失败: ' + String(e))
      await onDisconnect()
      controls.connecting = false
    }
  }

  /** 枚举远端桌面源 */
  async function loadScreens(): Promise<void> {
    screenLoading.value = true
    try {
      const screensList = await listControlScreens()
      screens.value = screensList
      backendNotice.value = ''
      addLog('ok', `[screens] ${screensList.length} 个屏幕源`)
      screensList.forEach((s) => addLog('ok', `[screens] ${s.id} ${s.name} ${s.width}x${s.height}`))
    } catch (e) {
      screens.value = []
      const hint = describeBackendError(e)
      if (hint) backendNotice.value = hint
      addLog('warn', `[screens] load fail: ${String(e)}`)
    } finally {
      screenLoading.value = false
    }
  }

  /** 切到「屏幕源」页签并刷新 */
  async function switchScreens(): Promise<void> {
    activeTab.value = 'screens'
    await loadScreens()
  }

  /**
   * 左栏活跃会话滚动分页：sessions 全量留内存、只挂载前 railLimit 条，
   * 滚到底或点击末尾「还有 N 条」再追加。头部计数仍用 sessions.length（全量）。
   */
  const RAIL_PAGE = 30
  const railLimit = ref(RAIL_PAGE)
  const railListRef = ref<HTMLElement | null>(null)
  const pagedSessions = computed(() => sessions.value.slice(0, railLimit.value))
  const railHiddenCount = computed(() => Math.max(0, sessions.value.length - pagedSessions.value.length))
  const loadMoreRail = () => {
    railLimit.value = Math.min(sessions.value.length, railLimit.value + RAIL_PAGE)
  }
  const onRailScroll = (e: Event) => {
    const el = e.target as HTMLElement
    // 归顶后（scrollTop=0）DOM 收缩派生的钳制 scroll 不算触底。
    if (el.scrollTop <= 0) return
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 24) loadMoreRail()
  }

  /** 刷新活跃会话；失败时给出后端状态提示 */
  async function refreshSessions(): Promise<void> {
    if (sessionLoading.value) return
    sessionLoading.value = true
    try {
      const list = await listControlSessions()
      sessions.value = list
      railLimit.value = RAIL_PAGE
      if (railListRef.value) railListRef.value.scrollTop = 0
      sessionLoadError.value = false
      backendNotice.value = signalRunning.value === false ? backendNotice.value : ''
      addLog('ok', `[session] ${list.length} active sessions`)
    } catch (e) {
      sessions.value = []
      railLimit.value = RAIL_PAGE
      if (railListRef.value) railListRef.value.scrollTop = 0
      sessionLoadError.value = true
      const hint = describeBackendError(e)
      backendNotice.value = hint
      addLog('warn', `[session] load fail: ${String(e)}`)
    } finally {
      sessionLoading.value = false
      bootstrapped.value = true
    }
  }

  /** 顶部「重新检测」：配置 + 会话 + 屏幕源并行重探，按三态给出可执行结论 */
  async function refreshBackend(): Promise<void> {
    await Promise.allSettled([loadConfig(), refreshSessions(), loadScreens()])
  }

  /**
   * 读取后端信令配置。
   *
   * <p>wsUrl 的 host 由后端按当前请求的 Host 拼好，令牌也只从这个已鉴权接口取；
   * 页面不再依赖写死的 127.0.0.1。</p>
   */
  async function loadConfig(): Promise<void> {
    try {
      const cfg = await getControlConfig()
      if (cfg?.wsUrl) {
        form.wsUrl = cfg.wsUrl
      }
      signalingToken.value = cfg?.token || ''
      iceServers.value = cfg?.iceServers ?? []
      selectedScreenId.value = cfg?.selectedScreenId ?? null
      signalRunning.value = cfg?.running ?? null
      configFrameRate.value = cfg?.frameRate ?? null
      backendNotice.value = signalRunning.value === false
        ? '信令服务已挂载但未运行：请先在后端启用远程控制（control.webrtc.enabled=true 并配置 token）后重新检测。'
        : ''
      addLog('ok', `[config] signaling ${form.wsUrl} running=${signalRunning.value} ice=${iceServers.value.length}`)
    } catch (e) {
      const hint = describeBackendError(e)
      if (hint) backendNotice.value = hint
      addLog('warn', `[config] load fail: ${String(e)}`)
    }
  }

  /** 选择要采集的屏幕（全局生效；已连接时后端会立即切换采集源） */
  async function onSelectScreen(screenId: string): Promise<void> {
    if (selectingScreenId.value) return
    if (controls.connected && selectedScreenId.value && selectedScreenId.value !== screenId) {
      try {
        await ElMessageBox.confirm(`当前已连接，切换到屏幕 ${screenId} 会立即改变远端画面，确认切换？`, '切换屏幕确认', { confirmButtonText: '确认切换', cancelButtonText: '取消', type: 'warning' })
      } catch {
        addLog('warn', `[screen] 切换已取消: ${screenId}`)
        return
      }
    }
    selectingScreenId.value = screenId
    try {
      await selectControlScreen(screenId)
      selectedScreenId.value = screenId
      ElMessage.success(`已切换到屏幕 ${screenId}`)
      addLog('ok', `[screen] selected: ${screenId}`)
    } catch (e) {
      addLog('warn', `[screen] select fail: ${String(e)}`)
      ElMessage.error(`切换屏幕失败: ${String(e)}`)
    } finally {
      selectingScreenId.value = null
    }
  }

  /** 点会话行：填进目标设备 */
  function onPickSession(sessionId: string): void {
    if (controls.connected) return
    form.sessionId = sessionId
    addLog('ok', `[session] 选中 ${sessionId}`)
  }

  function onToggleKeyboard(): void {
    keyboardMode.value = !keyboardMode.value
    if (keyboardMode.value) {
      window.addEventListener('keydown', onKeyDown, true)
      window.addEventListener('keyup', onKeyUp, true)
      window.addEventListener('blur', onWindowBlur)
    } else {
      releaseAllKeys()
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('blur', onWindowBlur)
    }
    ElMessage.info(keyboardMode.value ? '已进入键盘控制模式' : '已退出键盘控制模式')
  }

  function onWindowBlur(): void {
    releaseAllKeys()
  }

  function onKeyDown(e: KeyboardEvent): void {
    if (!keyboardMode.value || !controls.connected || isFormTarget(e)) return
    e.preventDefault()
    if (e.repeat) return
    sendKeyboardEvent(e.code || String(e.keyCode), resolveVkCode(e), 'down', e)
  }

  function onKeyUp(e: KeyboardEvent): void {
    if (!keyboardMode.value || !controls.connected || isFormTarget(e)) return
    e.preventDefault()
    sendKeyboardEvent(e.code || String(e.keyCode), resolveVkCode(e), 'up', e)
  }

  function onMouseDown(e: MouseEvent): void {
    if (!controls.connected || !videoRef.value) return
    const { x, y } = mapPixel(e)
    const button = e.button === 2 ? 'right' : e.button === 1 ? 'middle' : 'left'
    sendMouse({ type: 'mouse', path: 'control', timestamp: Date.now(), x, y, button, action: 'press', delta: 0 })
  }

  function onMouseUp(e: MouseEvent): void {
    if (!controls.connected || !videoRef.value) return
    const { x, y } = mapPixel(e)
    const button = e.button === 2 ? 'right' : e.button === 1 ? 'middle' : 'left'
    sendMouse({ type: 'mouse', path: 'control', timestamp: Date.now(), x, y, button, action: 'release', delta: 0 })
  }

  /** 把本帧攒下的最后一个鼠标位置发出去（数据照发，日志每 2 秒最多一条） */
  function flushMove(): void {
    moveFrame = 0
    const point = pendingMove
    pendingMove = null
    if (!point || !controls.connected) return
    const now = Date.now()
    const payload: MouseEventPayload = { type: 'mouse', path: 'control', timestamp: now, x: point.x, y: point.y, button: 'left', action: 'move', delta: 0 }
    if (now - lastMoveLoggedAt >= 2000) {
      lastMoveLoggedAt = now
      sendMouse(payload)
    } else {
      sendMouseSilent(payload)
    }
  }

  function onMouseMove(e: MouseEvent): void {
    if (!videoRef.value) return
    const { x, y } = mapPixel(e)
    coords.value = `${x}, ${y}`
    if (!controls.connected) return
    pendingMove = { x, y }
    if (!moveFrame) {
      moveFrame = requestAnimationFrame(flushMove)
    }
  }

  function onWheel(e: WheelEvent): void {
    if (!controls.connected || !videoRef.value) return
    // 已连接时才拦截默认滚动（滚轮转发给远端）；未连接时保持页面可正常滚动
    e.preventDefault()
    const { x, y } = mapPixel(e)
    // 归一 deltaMode：0=像素、1=行、2=页，统一换算到像素再分级（大力度/整页滚动不被压成 1 格）
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1
    const mag = Math.abs(e.deltaY) * unit
    const steps = mag >= 100 ? 5 : mag >= 40 ? 3 : 1
    const dir = e.deltaY > 0 ? -1 : 1
    for (let i = 0; i < steps; i++) {
      // 首帧记日志，后续批量帧静默，避免一次大滚动刷满抽屉
      const payload: MouseEventPayload = { type: 'mouse', path: 'control', timestamp: Date.now(), x, y, button: 'middle', action: 'wheel', delta: dir }
      if (i === 0) sendMouse(payload)
      else sendMouseSilent(payload)
    }
  }

  onMounted(async () => {
    document.addEventListener('fullscreenchange', onFullscreenChange)
    addLog('ok', '[control] loaded')
    setStatus('warning', '准备连接')
    await loadConfig()
    await refreshSessions()
  })

  onBeforeUnmount(() => {
    document.removeEventListener('fullscreenchange', onFullscreenChange)
    window.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('keyup', onKeyUp, true)
    window.removeEventListener('blur', onWindowBlur)
    clearReconnect()
    stopFpsMeter()
    stopStatsMeter()
    releaseAllKeys()
    void onDisconnect()
  })
</script>

<style scoped>
  /*
   * 版式令牌全部走 monitor（koi/Element）的全局变量，并给出同色 fallback，
   * 这样本页被单独挂载时也不会退回自造暗色皮肤。
   */
  .sc-control {
    --c-brand: var(--brand-500);
    --c-brand-weak: var(--brand-50);
    --c-bg: var(--bg-layout, var(--bg-container));
    --c-surface: var(--bg-container);
    --c-fill: var(--bg-fill, var(--bg-hover));
    --c-line: var(--border-subtle);
    --c-line-2: var(--border-secondary, var(--border-subtle));
    --c-text: var(--text-primary);
    --c-text-2: var(--text-secondary);
    --c-text-3: var(--text-tertiary, var(--text-secondary));
    --c-ok: var(--status-success, var(--pulse-online));
    --c-warn: var(--status-warning, var(--pulse-unknown));
    --c-err: var(--status-error);
    --c-radius: var(--radius-md, 8px);
    --c-mono: var(--font-mono, ui-monospace, SFMono-Regular, Consolas, monospace);
    --c-warn-bg: var(--sev-p2-bg);
    --c-warn-text: var(--sev-p2-text);
    --c-warn-line: var(--sev-p2-border);
    --c-inverse: var(--text-inverse);
    --c-stage-bg: var(--terminal-bg);
    --c-stage-fg: var(--terminal-fg);
    --c-stage-line: var(--border-subtle);
    --c-overlay: var(--overlay-bg);

    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background: var(--c-bg);
    color: var(--c-text);
    font-size: 13px;
  }

  /* ── 顶部工具条 ───────────────────────────── */
  .ctrl-bar {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 9px 16px;
    background: var(--c-surface);
    border-bottom: 1px solid var(--c-line);
    flex: none;
  }

  .bar-title {
    font-size: 14px;
    font-weight: 600;
    color: var(--c-text);
  }

  .bar-grow {
    flex: 1;
  }

  .pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 2px 9px;
    border-radius: 999px;
    background: var(--c-fill);
    border: 1px solid var(--c-line);
    color: var(--c-text-2);
    font-size: 12px;
    line-height: 18px;
  }

  .pill.mono {
    font-family: var(--c-mono);
  }

  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--c-text-3);
    flex: none;
  }

  .dot.ok {
    background: var(--c-ok);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--c-ok) 16%, transparent);
  }

  .dot.warn {
    background: var(--c-warn);
  }

  .dot.err {
    background: var(--c-err);
  }

  .dot.idle {
    background: var(--c-line-2);
  }

  /* ── 后端提示 ─────────────────────────────── */
  .notice {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 12px 16px 0;
    padding: 8px 12px;
    border: 1px solid var(--c-warn-line);
    background: var(--c-warn-bg);
    border-radius: var(--c-radius);
    color: var(--c-warn-text);
    font-size: 12.5px;
    flex: none;
  }

  .notice-tag {
    flex: none;
    padding: 1px 6px;
    border-radius: 4px;
    background: var(--c-warn);
    color: var(--c-inverse);
    font-size: 11px;
  }

  .notice-text {
    flex: 1;
    line-height: 1.5;
  }

  /* ── 主体 ────────────────────────────────── */
  .ctrl-body {
    flex: 1;
    display: grid;
    grid-template-columns: 300px minmax(0, 1fr);
    gap: 14px;
    padding: 14px 16px;
    min-height: 0;
  }

  .rail {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-height: 0;
    /* 步骤卡按内容占高；剩余高度给「活跃会话」，不够时整栏滚动而不是压扁 */
    overflow-y: auto;
    padding-right: 2px;
  }

  /*
   * monitor 的 pages.css 里有同名全局类（.card / .card-head / .tabs / .mono），
   * 这里把它们漏出来的 padding / shadow / margin / justify-content 显式覆盖掉，
   * 否则卡片会被撑开、标题被推到右边、页签下面多一条线。
   */
  .card {
    background: var(--c-surface);
    border: 1px solid var(--c-line);
    border-radius: var(--c-radius);
    box-shadow: none;
    padding: 0;
    display: flex;
    flex-direction: column;
    min-height: 0;
    flex: 0 0 auto;
  }

  .card.grow {
    flex: 1 1 0;
    min-height: 96px;
  }

  .card-head {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 8px;
    padding: 9px 12px;
    margin-bottom: 0;
    border-bottom: 1px solid var(--c-line);
    font-weight: 600;
    font-size: 12.5px;
    color: var(--c-text);
    flex: none;
  }

  .card-body {
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-height: 0;
  }

  .card-body.tight {
    padding: 6px;
    gap: 2px;
    overflow: auto;
  }

  .step {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: var(--c-brand);
    color: var(--c-inverse);
    display: grid;
    place-items: center;
    font-size: 11px;
    font-weight: 600;
    flex: none;
  }

  .step.dim {
    background: var(--c-line-2);
  }

  .count {
    padding: 0 6px;
    border-radius: 8px;
    background: var(--c-fill);
    color: var(--c-text-2);
    font-size: 11px;
    font-weight: 500;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .field > span {
    font-size: 12px;
    color: var(--c-text-2);
  }

  .field-tip {
    font-style: normal;
    font-size: 11.5px;
    line-height: 1.5;
    color: var(--c-text-3);
  }

  .field-info {
    display: inline-flex;
    align-items: center;
    color: var(--c-text-3);
    cursor: help;
    line-height: 1;
  }

  .rail-more {
    width: 100%;
    margin-top: 4px;
  }

  .field.mono :deep(.el-input__inner),
  .mono {
    font-family: var(--c-mono);
    font-size: 12px;
  }

  /* ── 接入设置里的分组（目标 / 信令） ───────── */
  .group {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding-bottom: 12px;
    border-bottom: 1px dashed var(--c-line);
  }

  .group:last-of-type {
    padding-bottom: 0;
    border-bottom: 0;
  }

  .group-title {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--c-text);
  }

  /* 卡片标题右侧的信令状态 */
  .conn {
    font-size: 11.5px;
    color: var(--c-text-3);
    font-weight: 500;
  }

  .conn.ok {
    color: var(--c-ok);
  }

  .conn.warn {
    color: var(--c-warn);
  }

  .full {
    width: 100%;
  }

  .session {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 8px;
    border-radius: 6px;
    cursor: pointer;
  }

  .session:hover {
    background: var(--c-fill);
  }

  .session-id {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    color: var(--c-text);
  }

  .session-meta,
  .session-pick {
    font-size: 11.5px;
    color: var(--c-text-3);
    flex: none;
  }

  .session-pick {
    color: var(--c-brand);
  }

  .empty-mini {
    padding: 14px 8px;
    text-align: center;
    font-size: 12px;
    color: var(--c-text-3);
  }

  /* ── 画面区 ──────────────────────────────── */
  .screen {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    background: var(--c-surface);
    border: 1px solid var(--c-line);
    border-radius: var(--c-radius);
    overflow: hidden;
  }

  .screen-head {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 12px;
    border-bottom: 1px solid var(--c-line);
    flex: none;
  }

  .tabs {
    display: flex;
    gap: 2px;
    border-bottom: 0;
    margin-bottom: 0;
  }

  .tab {
    border: 0;
    background: transparent;
    padding: 5px 12px;
    border-radius: 6px;
    font: inherit;
    font-size: 12.5px;
    color: var(--c-text-2);
    cursor: pointer;
  }

  .tab:hover {
    background: var(--c-fill);
  }

  .tab.on {
    background: var(--c-brand-weak);
    color: var(--c-brand);
    font-weight: 600;
  }

  .hint {
    font-size: 11.5px;
    color: var(--c-text-3);
  }

  .stage {
    position: relative;
    flex: 1;
    min-height: 0;
    background: var(--c-stage-bg);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: crosshair;
  }

  #remoteVideo {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
  }

  .stage-empty {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    padding: 24px;
    text-align: center;
    color: var(--c-text-3);
    pointer-events: none;
  }

  .stage-empty h4 {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    color: var(--c-stage-fg);
  }

  .stage-empty p {
    margin: 0;
    max-width: 420px;
    font-size: 12.5px;
    line-height: 1.7;
  }

  .ring {
    width: 52px;
    height: 52px;
    border: 2px dashed var(--c-line-2);
    border-radius: 50%;
    display: grid;
    place-items: center;
    color: var(--c-text-3);
    font-size: 16px;
  }

  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    justify-content: center;
  }

  .chips span {
    padding: 3px 10px;
    border: 1px solid var(--c-line-2);
    background: var(--c-surface);
    border-radius: 999px;
    font-size: 12px;
    color: var(--c-text-2);
  }

  .stage-badge {
    position: absolute;
    top: 10px;
    right: 10px;
    padding: 2px 8px;
    border-radius: 4px;
    background: var(--c-overlay);
    color: var(--c-inverse);
    font-family: var(--c-mono);
    font-size: 11px;
    letter-spacing: 0.06em;
    pointer-events: none;
  }

  .stage-meta {
    position: absolute;
    top: 10px;
    left: 10px;
    padding: 2px 8px;
    border-radius: 4px;
    background: var(--c-overlay);
    color: var(--c-inverse);
    font-size: 11px;
    pointer-events: none;
  }

  .screen-list {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 0 0 8px;
  }

  .screen-list-head {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 9px 12px;
    border-bottom: 1px solid var(--c-line);
    font-size: 12.5px;
    font-weight: 600;
    color: var(--c-text);
  }

  .screen-row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 9px 12px;
    border-bottom: 1px dashed var(--c-line);
    font-size: 12px;
    color: var(--c-text-2);
  }

  .screen-name {
    flex: 1;
    color: var(--c-text);
  }

  .screen-current {
    font-size: 11px;
    color: var(--c-ok);
  }

  /* ── 日志抽屉 ────────────────────────────── */
  .log {
    flex: none;
    height: 150px;
    margin: 0 16px 14px;
    display: flex;
    flex-direction: column;
    background: var(--c-surface);
    border: 1px solid var(--c-line);
    border-radius: var(--c-radius);
    overflow: hidden;
  }

  .log-head {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 12px;
    border-bottom: 1px solid var(--c-line);
    font-size: 12px;
    color: var(--c-text-2);
    flex: none;
  }

  .log-body {
    flex: 1;
    overflow-y: auto;
    padding: 4px 0;
    font-family: var(--c-mono);
    font-size: 11.5px;
    line-height: 1.65;
  }

  .log-line {
    display: flex;
    gap: 10px;
    padding: 1px 12px;
    color: var(--c-text-2);
  }

  .log-line .tm {
    flex: none;
    color: var(--c-text-3);
  }

  .log-line .msg {
    word-break: break-all;
  }

  .log-line.ok .msg {
    color: var(--c-ok);
  }

  .log-line.warn .msg {
    color: var(--c-warn);
  }

  .log-line.err .msg {
    color: var(--c-err);
  }

  /* 窄屏：左栏折到上面，画面保底高度 */
  @media (max-width: 1100px) {
    .ctrl-body {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto minmax(320px, 1fr);
    }

    .rail {
      max-height: 260px;
      overflow: auto;
    }
  }
</style>
