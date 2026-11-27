<script setup lang="ts">
/**
 * 远程控制工作区 —— design.md §4.8（沉浸式 master–detail）
 * 左侧主机资源条（点选即切）+ 右侧 ScGuacViewer 远控渲染（guacamole 客户端直连隧道）
 * 支持 ?hostId= 直达：从资产页「连接」进入并自动选中、自动连接。
 * @author CH
 * @since 4.0.0
 */
import { message } from "@repo/core";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ElDropdown, ElDropdownMenu, ElDropdownItem } from "element-plus";
import { encodeQueryObject } from "@repo/utils";
import { queryHosts, getHost } from "../api";
import ScGuacViewer from "../components/ScGuacViewer.vue";
import ScSshDirectViewer from "../components/ScSshDirectViewer.vue";
import ScVncDirectViewer from "../components/ScVncDirectViewer.vue";
import ScRdpDirectViewer from "../components/ScRdpDirectViewer.vue";
import ScTerminalSidePanel from "../components/ScTerminalSidePanel.vue";
import {
  SPECIAL_KEY_COMBOS,
  TASK_MANAGER_KEYS,
  type SpecialKeyStep,
} from "../components/specialKeys";
import ReInput from "@repo/ui/re-input";
import ReScrollbar from "@repo/ui/re-scrollbar";
import { Monitor, Odometer, Timer } from "@element-plus/icons-vue";
import { osIconSvg } from "../utils/osIcon";

interface Host {
  id: number;
  serverHostName: string;
  serverHostAddress: string;
  serverHostPort: number;
  serverHostOsType: string;
  serverHostOnline: number;
  serverHostRemoteEnabled: number;
  /** 远控协议（空表示按平台推断） */
  serverHostRemoteProtocol?: string | null;
  /** 远控端口（空表示按协议默认） */
  serverHostRemotePort?: number | null;
  /** 远控通道：GUACD 中转 / DIRECT 直连 */
  serverHostRemoteMode?: string | null;
}
/**
 * 嵌入模式：作为主机工作区的「远控」页签渲染。
 *
 * <p>嵌入时主机由页签绑定（{@link props.hostId}），左侧主机资源条由工作区外壳提供，
 * 这里只渲染右侧远控台与工具条。非嵌入时保持原有独立页面行为。</p>
 */
const props = withDefaults(
  defineProps<{
    /** 嵌入模式 */
    embedded?: boolean;
    /** 嵌入模式下锁定连接的主机 id */
    hostId?: number | null;
    /** 嵌入模式下显式协议（缺省按主机配置/平台推断） */
    protocol?: string | null;
    /** 嵌入模式下显式登录身份 */
    identityId?: number | null;
  }>(),
  { embedded: false, hostId: null, protocol: null, identityId: null },
);

/** 复杂/新信息类型尽量少展开，读取必需字段用 any 规约 */
const layout = { railWidth: 288, railCollapsed: 48 };

const route = useRoute();
const router = useRouter();

const hosts = ref<Host[]>([]);
const loading = ref(false);
const error = ref("");
const selectedId = ref<number | null>(null);
const railOpen = ref(true);
const keyword = ref("");

/** 终端右侧小列面板（文件管理 / 片段）开关 */
const sidePanelVisible = ref(false);
/** 终端里执行 pwd 回传的当前目录（驱动右侧文件面板定位） */
const terminalCwd = ref("");
/** 目录回传序号：同一路径重复 pwd 时也触发面板重新定位 */
const terminalCwdSeq = ref(0);
/**
 * SSH 直连渲染组件实例（作用：把片段命令下发到 iframe 中的终端）。
 * 注意 ref 指向 ScSshDirectViewer；它 expose({ sendCommand, sendCommands })
 */
const sshViewerRef = ref<any>(null);

/**
 * 读取路由上显式指定的协议（直达链接 / 资产页指定协议入口）
 * @returns 规范化协议名或空串
 */
function protocolQuery(): string {
  const raw = props.embedded ? props.protocol : route.query.protocol;
  const q = (Array.isArray(raw) ? raw[0] : raw) || "";
  const v = q.toLowerCase();
  return v === "ssh" || v === "telnet" || v === "rdp" || v === "vnc" ? v : "";
}
/**
 * 主机默认协议：主机配置优先，未配置时按平台推断
 * @param h 主机
 */
function defaultProtocolOf(h: Host): string {
  const configured = (h.serverHostRemoteProtocol ?? "").toUpperCase();
  if (configured === "SSH" || configured === "TELNET" || configured === "RDP" || configured === "VNC") return configured.toLowerCase();
  const s = (h.serverHostOsType ?? "").toUpperCase();
  if (s.includes("WIN")) return "rdp";
  if (s.includes("MAC")) return "vnc";
  return "ssh";
}
/**
 * 当前生效协议：直达链接显式指定的协议优先（可在 VNC 主机上临时开 SSH），
 * 未显式指定时回落到主机默认协议
 * @param h 主机
 */
function protocolOf(h: Host): string {
  return protocolQuery() || defaultProtocolOf(h);
}
/**
 * 生效远控端口：协议与台账一致时用台账端口，否则按协议默认。
 * 台账 remotePort 只对「该协议本身」有意义（SSH 主机配 22 是 SSH 端口，
 * 选中 VNC 时不能拿它当 VNC 端口）。SSH 端口回落到资产接入端口（serverHostPort），
 * 不再返回 null —— 低层 viewer（guacd / noVNC）统一按「有端口值」处理。
 * @param h 主机
 */
function remotePortOf(h: Host): number {
  const p = protocolOf(h);
  const configured = (h.serverHostRemoteProtocol ?? "").toLowerCase();
  if (configured === p && h.serverHostRemotePort && h.serverHostRemotePort > 0) return h.serverHostRemotePort;
  if (p === "ssh") return h.serverHostPort || 22;
  if (p === "telnet") return h.serverHostPort || 23;
  return p === "rdp" ? 3389 : 5900;
}

/**
 * 生效远控通道（协议联动）：SSH / Telnet / VNC / RDP 由平台自研客户端直连
 * （MINA SSHD PTY / WS↔TCP 透传 / noVNC RFB / FreeRDP 原生桥），不需要 guacd 中转通道。
 * 主机显式配置「无需通道」(NONE) 时尊重该选择（本机客户端连，平台不中转），
 * 其余一律落到 DIRECT。
 * @param h 主机
 */
function remoteModeOf(h: Host): string {
  const mode = (h.serverHostRemoteMode ?? "").toUpperCase();
  if (mode === "NONE") return "NONE";
  /* 显式选了 guacd 中转的主机仍按配置走（兼容存量台账） */
  if (mode === "GUACD") return "GUACD";
  return "DIRECT";
}

const railWidth = computed(() => (railOpen.value ? `${layout.railWidth}px` : `${layout.railCollapsed}px`));

/** 当前选中资产 */
const selectedHost = computed(() => hosts.value.find(h => h.id === selectedId.value) ?? null);

/** 手动断开标记：切换主机或点关闭时复位 */
const disconnected = ref(false);

/** 传给远控渲染组件的连接对象 */
const connection = computed(() => {
  const h = selectedHost.value;
  if (!h || disconnected.value) return null;
  const qIdentity = props.embedded
    ? (props.identityId != null ? Number(props.identityId) : null)
    : (route.query.identityId ? Number(route.query.identityId) : null);
  return {
    hostId: h.id,
    hostName: `${h.serverHostName} (${h.serverHostAddress})`,
    address: h.serverHostAddress,
    protocol: protocolOf(h),
    identityId: Number.isFinite(qIdentity as number) ? (qIdentity as number) : null,
    targetPort: remotePortOf(h),
    mode: remoteModeOf(h),
  };
});

/**
 * 「无需通道」时本机客户端的连接目标：远控端口优先，SSH 回落资产接入端口，RDP/VNC 用协议默认端口
 */
const noneTarget = computed(() => {
  const c = connection.value;
  if (!c) return "";
  if (c.targetPort) return `${c.address}:${c.targetPort}`;
  if (c.protocol === "ssh") return `${c.address}:${selectedHost.value?.serverHostPort ?? 22}`;
  if (c.protocol === "telnet") return `${c.address}:${selectedHost.value?.serverHostPort ?? 23}`;
  return `${c.address}:${c.protocol === "rdp" ? 3389 : 5900}`;
});

/* ================== 远控工具条：断开 / 全屏 / 可视范围全屏 / 弹出独立页面 ================== */
const termMainRef = ref<HTMLElement | null>(null);
/** 应用内沉浸：隐藏左侧资源条，显示区铺满内容区（不触发浏览器全屏） */
const immersive = ref(false);
/** 浏览器/OS 级全屏状态（Fullscreen API） */
const isFullscreen = ref(false);

/* ===== 特殊按键下发：Ctrl+Alt+Del 等本机 OS 会截获、键盘无法透传的组合 ===== */
/** 特殊按键候选项（工具条下拉） */
const specialKeyCombos = SPECIAL_KEY_COMBOS;
/** guacd 渲染组件实例（内嵌 Guacamole 客户端） */
const guacViewerRef = ref<any>(null);
/** VNC 直连渲染组件实例（noVNC） */
const vncViewerRef = ref<any>(null);

/** RDP 直连渲染组件实例（FreeRDP 原生桥） */
const rdpViewerRef = ref<any>(null);

/** 当前连接是否支持特殊按键下发（SSH/Telnet 字符终端无桌面语义、NONE 无线上通道；RDP 直连页暂不下发） */
const supportsSpecialKeys = computed(() => {
  const c = connection.value;
  if (!c || c.mode === "NONE") return false;
  if (c.protocol === "ssh" || c.protocol === "telnet") return false;
  if (c.protocol === "rdp" && c.mode === "DIRECT") return false;
  return true;
});

/**
 * 把片段命令下发到当前生效的终端。
 *
 * <p>终端是 iframe（/ssh-direct.html）里的 xterm，只能跨窗口发消息：
 * `ScSshDirectViewer.expose.sendCommand` 把 `{type: 'TERMINAL_INPUT', command}`
 * 送给 iframe；iframe 页面收到后在 xterm 里键入并执行（Rx + 回车）。</p>
 *
 * @param command 双击的片段正文（可含多行，终端按换行逐行执行）
 */
function onSnippetCommand(command: string): void {
  const c = connection.value;
  if (!c) return;
  if (c.protocol !== 'ssh' && c.protocol !== 'telnet') {
    message.warning(`当前为 ${c.protocol.toUpperCase()} 终端，不支持下发片段：请手动粘贴 「${command}」`);
    return;
  }
  sshViewerRef.value?.sendCommand?.(command.trim());
}

/**
 * 终端里执行 `pwd` 后，把右侧文件面板切到该目录并展开。
 * @param cwd iframe 回传的绝对路径
 */
function onTerminalCwd(cwd: string): void {
  if (!cwd) return;
  terminalCwd.value = cwd;
  terminalCwdSeq.value += 1;
  sidePanelVisible.value = true;
}

/**
 * 把按键序列下发给当前生效的渲染组件
 * @param keys 按键序列
 */
function sendSpecialKeys(keys: SpecialKeyStep[]): void {
  const c = connection.value;
  if (!c) return;
  const viewer = c.protocol === "vnc" && c.mode === "DIRECT" ? vncViewerRef.value : guacViewerRef.value;
  viewer?.sendSpecialKey?.(keys);
}

/** 「任务管理器」按钮：Ctrl+Alt+Del（Windows 安全注意序列） */
function triggerTaskManager(): void {
  sendSpecialKeys(TASK_MANAGER_KEYS);
}

/**
 * 特殊按键下拉选择
 * @param command 组合 key
 */
function onSpecialCommand(command: string): void {
  const combo = specialKeyCombos.find((c) => c.value === command);
  if (combo) sendSpecialKeys(combo.keys);
}

/** 断开当前连接：渲染区回到空态 */
function disconnect(): void {
  disconnected.value = true;
}

/** 切换浏览器/OS 级全屏（作用于右侧显示区），ESC 退出；环境禁止时回落到应用内沉浸 */
async function toggleFullscreen(): Promise<void> {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else if (termMainRef.value) {
      await termMainRef.value.requestFullscreen();
    }
  } catch (e) {
    // 内嵌 / 自动化浏览器可能禁止 Fullscreen API：回落到应用内沉浸，仍把显示区最大化
    immersive.value = true;
    message.warning("浏览器未允许全屏，已切换为应用内全屏");
  }
}
function onFsChange(): void {
  isFullscreen.value = !!document.fullscreenElement;
}

/* ===== 工具条自动隐显：终端内鼠标一有动作就滑出，静止 1.6s 或移出终端即收起 ===== */
const toolbarHidden = ref(false);
const hoverToolbar = ref(false);
/** 特殊按键下拉是否展开：下拉被 teleport 到 body，悬停态会丢，需单独记住 */
const dropdownOpen = ref(false);
let hideTimer: ReturnType<typeof setTimeout> | null = null;

function revealToolbar(): void {
  if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
  toolbarHidden.value = false;
}
function scheduleHide(): void {
  if (hideTimer) clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    if (!hoverToolbar.value && !dropdownOpen.value && !termMainRef.value?.querySelector('.term-toolbar')?.contains(document.activeElement)) toolbarHidden.value = true;
  }, 1600);
}
/** 终端区域内任意移动 = 用户要操作，先亮出工具条，再从这一刻重新计时 */
function onTermMouseMove(): void {
  revealToolbar();
  scheduleHide();
}
/** 移出终端：立刻收起，不等定时器 */
function onTermMouseLeave(): void {
  if (hoverToolbar.value || dropdownOpen.value || termMainRef.value?.querySelector('.term-toolbar')?.contains(document.activeElement)) return;
  if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
  toolbarHidden.value = true;
}
function onToolbarEnter(): void {
  hoverToolbar.value = true;
  revealToolbar();
}
function onToolbarLeave(): void {
  hoverToolbar.value = false;
  scheduleHide();
}
/** tooltip 会截获 Enter/Space；工具条在捕获阶段保留原生按钮激活语义。 */
function onToolbarKeydown(event: KeyboardEvent): void {
  if (event.key !== "Enter" && event.key !== " ") return;
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button");
  if (!button || button.disabled) return;
  event.preventDefault();
  event.stopPropagation();
  if (!event.repeat) button.click();
}
watch([immersive, isFullscreen], () => {
  revealToolbar();
  scheduleHide();
});

/* ================== 性能指标 HUD：FPS / 延迟 / 画面尺寸 / 分辨率 ================== */
/** 指标显示位置（四个角） */
type HudCorner = "tl" | "tr" | "bl" | "br";
/** 四个角的位置定义（顺序即 2×2 小方格的排列：左上、右上、左下、右下） */
const HUD_CORNERS: Array<{ value: HudCorner; label: string }> = [
  { value: "tl", label: "左上角" },
  { value: "tr", label: "右上角" },
  { value: "bl", label: "左下角" },
  { value: "br", label: "右下角" },
];
const METRICS_VISIBLE_KEY = "term-metrics-visible";
const METRICS_CORNER_KEY = "term-metrics-corner";

/**
 * 规范化持久化里的角标值（旧值/脏值一律回落右上角）
 *
 * @param raw localStorage 原值
 */
function readCorner(raw: string | null): HudCorner {
  return HUD_CORNERS.some(c => c.value === raw) ? (raw as HudCorner) : "tr";
}

/** 指标卡开关（跨会话保留） */
const metricsVisible = ref(localStorage.getItem(METRICS_VISIBLE_KEY) === "1");
/** 指标卡显示位置（跨会话保留，支持四个角配置） */
const metricsCorner = ref<HudCorner>(readCorner(localStorage.getItem(METRICS_CORNER_KEY)));

/** 渲染组件回传的画面指标 */
interface ViewerMetrics {
  /** 最近 1 秒呈现帧数 */
  fps: number;
  /** 输入到画面更新的响应延迟（毫秒），无样本为 null */
  latencyMs: number | null;
  /** 远端帧缓冲宽 */
  fbWidth: number;
  /** 远端帧缓冲高 */
  fbHeight: number;
  /** 画面在容器内的显示宽（CSS 像素） */
  displayWidth: number;
  /** 画面在容器内的显示高（CSS 像素） */
  displayHeight: number;
  /** 是否已收到首帧 */
  connected: boolean;
}

/**
 * 指标空值
 */
function emptyMetrics(): ViewerMetrics {
  return { fps: 0, latencyMs: null, fbWidth: 0, fbHeight: 0, displayWidth: 0, displayHeight: 0, connected: false };
}

const metrics = ref<ViewerMetrics>(emptyMetrics());

/** 只有直连的画面协议（RDP / VNC）才有帧率与帧缓冲尺寸可测；字符终端不做假数据 */
const supportsMetrics = computed(() => {
  const c = connection.value;
  return !!c && c.mode === "DIRECT" && (c.protocol === "rdp" || c.protocol === "vnc");
});

/** 当前生效的画面渲染组件（VNC / RDP 直连各一个实例） */
function metricsViewer(): any {
  return connection.value?.protocol === "vnc" ? vncViewerRef.value : rdpViewerRef.value;
}

let metricsTimer: ReturnType<typeof setInterval> | null = null;

/** 拉一次指标快照 */
function sampleMetrics(): void {
  const m = metricsViewer()?.getMetrics?.();
  if (m) metrics.value = m;
}
/** 停止轮询 */
function stopMetricsPolling(): void {
  if (metricsTimer) {
    clearInterval(metricsTimer);
    metricsTimer = null;
  }
}
/** 重启轮询（先立即取一次，避免开关后空等半秒） */
function startMetricsPolling(): void {
  stopMetricsPolling();
  sampleMetrics();
  metricsTimer = setInterval(sampleMetrics, 500);
}
/** 按「开关 + 当前协议 + 当前主机」对齐轮询状态 */
function syncMetricsPolling(): void {
  if (metricsVisible.value && supportsMetrics.value) {
    startMetricsPolling();
  } else {
    stopMetricsPolling();
    metrics.value = emptyMetrics();
  }
}
watch([metricsVisible, supportsMetrics, () => connection.value?.protocol, () => connection.value?.hostId], syncMetricsPolling, { immediate: true });
watch(metricsVisible, v => localStorage.setItem(METRICS_VISIBLE_KEY, v ? "1" : "0"));
watch(metricsCorner, v => localStorage.setItem(METRICS_CORNER_KEY, v));
onBeforeUnmount(stopMetricsPolling);

/** 顶部工具条的指标开关 */
function toggleMetrics(): void {
  if (!supportsMetrics.value) {
    message.info("字符终端没有画面指标：FPS / 延迟 / 分辨率仅对 RDP、VNC 直连可用");
    return;
  }
  metricsVisible.value = !metricsVisible.value;
  revealToolbar();
  scheduleHide();
}

/**
 * 切换指标显示位置
 *
 * @param corner 四角之一
 */
function setMetricsCorner(corner: HudCorner): void {
  metricsCorner.value = corner;
  revealToolbar();
  scheduleHide();
}

/**
 * 指标数值文案（无样本显示「—」，不拿 0 冒充）
 *
 * @param v 数值
 * @param unit 单位后缀
 */
function metricsText(v: number | null, unit = ""): string {
  return v == null || !Number.isFinite(v) ? "—" : `${v}${unit}`;
}

/** 远端分辨率文案（帧缓冲尺寸） */
function fbSizeText(): string {
  const m = metrics.value;
  return m.connected && m.fbWidth > 0 && m.fbHeight > 0 ? `${m.fbWidth}×${m.fbHeight}` : "—";
}

/** 当前画面显示尺寸文案（CSS 像素） */
function displaySizeText(): string {
  const m = metrics.value;
  return m.displayWidth > 0 && m.displayHeight > 0 ? `${m.displayWidth}×${m.displayHeight}` : "—";
}

/** 指标卡底部：协议 + 通道 */
const metricsChannelText = computed(() => {
  const c = connection.value;
  if (!c) return "";
  return `${(c.protocol || "").toUpperCase()} · ${c.mode === "DIRECT" ? "直连" : c.mode}`;
});

/** 切换应用内沉浸（可视范围全屏） */
function toggleImmersive(): void {
  immersive.value = !immersive.value;
}

/** 弹出不带应用外壳、独占可视范围的独立全屏窗口（用 a[target=_blank] 兼容弹窗策略） */
function popout(): void {
  const h = selectedHost.value;
  if (!h) return;
  // 地址栏脱敏：业务参数走与路由层同一套加密（新窗口打开后由 parseQuery 解密还原）
  const query: Record<string, string> = { hostId: String(h.id), protocol: protocolOf(h) };
  const c = connection.value;
  if (c && c.identityId != null) query.identityId = String(c.identityId);
  const q = new URLSearchParams(encodeQueryObject(query) as Record<string, string>);
  const url = `${window.location.origin}${window.location.pathname}#/terminal-standalone?${q.toString()}`;
  const a = document.createElement("a");
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** 选中主机：复位断开标记；写入该主机的默认协议（不沿用上个主机的显式协议） */
function selectHost(h: Host): void {
  selectedId.value = h.id;
  disconnected.value = false;
  // 嵌入模式：主机由所属页签绑定，不写路由（否则开多个远控页签会互相改写 URL）
  if (props.embedded) return;
  const q: Record<string, string> = { hostId: String(h.id), protocol: defaultProtocolOf(h) };
  const qId = route.query.identityId;
  if (qId) q.identityId = String(qId);
  router.replace({ path: "/terminal", query: q });
}

const filteredHosts = computed(() => {
  let list = hosts.value;
  if (keyword.value) {
    const k = keyword.value.toLowerCase();
    list = list.filter(
      h => h.serverHostName.toLowerCase().includes(k) || h.serverHostAddress.toLowerCase().includes(k),
    );
  }
  return [...list].sort((a, b) => (b.serverHostOnline ?? 0) - (a.serverHostOnline ?? 0));
});

/** 标签分割 */
function splitTags(tags?: string | null): string[] {
  if (!tags || !tags.trim()) return [];
  return tags.split(",").map(t => t.trim()).filter(Boolean);
}

/** 按标签分组：有标签的按首个标签归组，无标签进「默认」 */
const tagGroups = computed(() => {
  const map = new Map<string, Host[]>();
  const def: Host[] = [];
  for (const h of filteredHosts.value) {
    const tags = splitTags((h as any).serverHostTags);
    if (tags.length) {
      const key = tags[0];
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(h);
    } else {
      def.push(h);
    }
  }
  const groups: { label: string; list: Host[] }[] = [];
  for (const [label, list] of map) groups.push({ label, list });
  if (def.length) groups.push({ label: "默认", list: def });
  return groups;
});

/** 终端字体大小（默认 / 小 / 中 / 大） */
const fontScale = ref<number>(13);
/**
 * 终端字体样式
 */
function fontStyle(): Record<string, string> {
  return { "--term-font-size": `${fontScale.value}px` };
}
/**
 * 字号标签
 * @param n 字号
 */
function fontLabel(n: number): string {
  return n + "px";
}

async function loadHosts(): Promise<void> {
  loading.value = true;
  error.value = "";
  try {
    hosts.value = (await queryHosts()) ?? [];
  } catch (e) {
    error.value = String((e as Error)?.message ?? e);
  } finally {
    loading.value = false;
  }
}

/** 同步路由 query.hostId → 选中 */
function syncFromQuery(qid: string | string[] | undefined): void {
  const base = qid instanceof Array ? qid[0] : qid;
  if (!base) return;
  const id = Number(base);
  if (!Number.isFinite(id)) return;
  selectedId.value = id;
  disconnected.value = false;
}

/** 从资产页直达时：先按 query 选中，若无该 host 再从后端补拉 */
async function selectFromQuery(): Promise<void> {
  const qid = props.embedded ? props.hostId : route.query.hostId;
  if (qid == null || qid === "") return;
  const base = Array.isArray(qid) ? qid[0] : qid;
  const id = Number(base);
  if (!Number.isFinite(id)) return;
  if (hosts.value.some(h => h.id === id)) {
    selectedId.value = id;
    return;
  }
  try {
    const h = await getHost(id);
    if (h) {
      const mapped: Host = {
        id: h.id,
        serverHostName: h.serverHostName,
        serverHostAddress: h.serverHostAddress,
        serverHostPort: h.serverHostPort,
        serverHostOsType: h.serverHostOsType,
        serverHostOnline: h.serverHostOnline,
        serverHostRemoteEnabled: h.serverHostRemoteEnabled,
        serverHostRemoteProtocol: h.serverHostRemoteProtocol,
        serverHostRemotePort: h.serverHostRemotePort,
        serverHostRemoteMode: h.serverHostRemoteMode,
      };
      hosts.value = [mapped, ...hosts.value];
      selectedId.value = id;
    }
  } catch {
    /* 静默：拿不到就保持空选 */
  }
}

/** 左列表点选：就地断言 + 更新 URL（同路由不重建整页，保留 identityId）；嵌入模式不跟随路由 */
watch(() => route.query.hostId, (val) => {
  if (props.embedded) return;
  if (val != null) syncFromQuery(val as string | string[]);
});

/** 嵌入模式：父级切换锁定主机时重连 */
watch(() => props.hostId, (id) => {
  if (!props.embedded || id == null) return;
  if (selectedId.value === id) return;
  selectedId.value = id;
  disconnected.value = false;
});

async function onMountedInit(): Promise<void> {
  await loadHosts();
  await selectFromQuery();
}
onMounted(onMountedInit);
onMounted(() => document.addEventListener("fullscreenchange", onFsChange));
onMounted(() => termMainRef.value?.addEventListener("mousemove", onTermMouseMove));
onMounted(() => termMainRef.value?.addEventListener("mouseleave", onTermMouseLeave));
onBeforeUnmount(() => document.removeEventListener("fullscreenchange", onFsChange));
onBeforeUnmount(() => termMainRef.value?.removeEventListener("mousemove", onTermMouseMove));
onBeforeUnmount(() => termMainRef.value?.removeEventListener("mouseleave", onTermMouseLeave));
onBeforeUnmount(() => { if (hideTimer) clearTimeout(hideTimer); });
</script>

<template>
  <div :class="['tw', 'tel-page', { immersive, 'is-embedded': embedded }]">
    <!-- 左侧主机资源条（嵌入到工作区页签时由外壳统一提供，这里不再渲染） -->
    <aside v-if="!embedded" :style="{ width: railWidth }" class="rail tel-rail">
      <div v-if="railOpen" class="rail-inner">
        <div class="rail-head">
          <span class="rail-title">主机资源</span>
          <span class="rail-count">{{ hosts.length }}</span>
          <span class="rail-collapse-btn" @click="railOpen = false" title="折叠资源条">«</span>
        </div>
        <ReInput v-model="keyword" placeholder="搜索主机 / IP" clearable class="rail-search" />
        <div v-if="loading" class="tip">加载中…</div>
        <div v-else-if="error" class="tip err">{{ error }}</div>
        <ReScrollbar v-else class="rail-list">
          <template v-for="g in tagGroups" :key="g.label">
            <div class="g-title">
              {{ g.label === "默认" ? "∅ 默认" : "#" + g.label }}
              <span class="g-count">{{ g.list.length }}</span>
            </div>
            <div v-for="h in g.list" :key="h.id" class="rail-group">
              <div
                :class="['rail-item', { active: selectedId === h.id }]"
                @click="selectHost(h)"
              >
                <span class="ri-os"><span v-html="osIconSvg(h.serverHostOsType)"></span></span>
                <span class="ri-name">{{ h.serverHostName }}</span>
                <span :class="['pdot', h.serverHostOnline === 1 ? 'pdot-online' : 'pdot-offline']" />
                <span :class="['ri-proto', `proto-${defaultProtocolOf(h)}`]">{{ defaultProtocolOf(h).toUpperCase() }}</span>
              </div>
              <div class="g-meta" v-if="false">{{ h.serverHostAddress }}:{{ h.serverHostPort }}</div>
            </div>
          </template>
          <div v-if="tagGroups.length === 0" class="tip">暂无主机</div>
        </ReScrollbar>
        <div class="rail-foot">
          <span class="foot-hint" v-if="!selectedHost">从左侧选择一台主机开始控制</span>
          <span class="foot-hint" v-else>已选择 {{ selectedHost.serverHostName }}</span>
        </div>
      </div>
      <div v-else class="rail-collapsed" @click="railOpen = true" title="展开资源条">☰</div>
    </aside>

    <!-- 右侧控制台：SSH/Telnet/VNC/RDP 直连走平台自研桥接（MINA PTY / WS↔TCP / RFB / FreeRDP），其余经 guacd 隧道 -->
    <main ref="termMainRef" class="term-main">
      <!-- iframe 内的鼠标事件不冒泡：保留一个可聚焦的顶部把手，始终能唤出工具条。 -->
      <button v-if="selectedHost" type="button" class="term-toolbar-handle" aria-label="显示远控工具条" title="显示远控工具条" @mouseenter="revealToolbar" @focus="revealToolbar" @click="revealToolbar"><span /></button>
      <!-- 远控工具条：断开 / 全屏 / 可视范围全屏 / 弹出独立页面 -->
      <div
        v-if="selectedHost"
        :class="['term-toolbar', { 'is-hidden': toolbarHidden }]"
        role="toolbar"
        aria-label="远程终端工具"
        @mouseenter="onToolbarEnter"
        @mouseleave="onToolbarLeave"
        @focusin="revealToolbar"
        @focusout="scheduleHide"
        @keydown.capture="onToolbarKeydown"
      >
        <ReButton layout="square" icon="SwitchButton" type="danger" title="断开连接" tip="断开连接" @click="disconnect" />
        <!-- 特殊按键：Ctrl+Alt+Del 等会被本机 OS 截获，需显式下发 -->
        <template v-if="supportsSpecialKeys">
          <span class="tt-sep" />
          <ReButton
            layout="square"
            icon="Tools"
            title="任务管理器（Ctrl+Alt+Del）"
            tip="任务管理器（Ctrl+Alt+Del）"
            @click="triggerTaskManager"
          />
          <ElDropdown trigger="click" placement="bottom" @command="onSpecialCommand" @visible-change="dropdownOpen = $event">
            <ReButton layout="square" icon="MoreFilled" title="其它无法透传的按键" tip="更多特殊按键" />
            <template #dropdown>
              <ElDropdownMenu>
                <ElDropdownItem v-for="c in specialKeyCombos" :key="c.value" :command="c.value">
                  {{ c.label }}
                  <span class="tt-key-hint">{{ c.hint }}</span>
                </ElDropdownItem>
              </ElDropdownMenu>
            </template>
          </ElDropdown>
          <span class="tt-sep" />
        </template>
        <ReButton
          layout="square"
          :icon="isFullscreen ? 'Aim' : 'FullScreen'"
          :type="isFullscreen ? 'primary' : 'default'"
          :title="isFullscreen ? '退出全屏' : '全屏（浏览器/OS）'"
          :tip="isFullscreen ? '退出全屏' : '浏览器全屏'"
          @click="toggleFullscreen"
        />
        <ReButton
          layout="square"
          :icon="immersive ? 'Rank' : 'Expand'"
          :type="immersive ? 'primary' : 'default'"
          :title="immersive ? '退出可视范围全屏' : '可视范围全屏（应用内）'"
          :tip="immersive ? '退出可视范围全屏' : '应用内沉浸'"
          @click="toggleImmersive"
        />
        <ReButton layout="square" icon="TopRight" title="弹出独立页面（独占可视范围）" tip="在独立窗口中打开" @click="popout" />
        <!-- 性能指标：开关 + 四角位置（直连 RDP / VNC 才有画面指标） -->
        <template v-if="supportsMetrics">
          <span class="tt-sep" />
          <ReButton
            layout="square"
            icon="Odometer"
            :type="metricsVisible ? 'primary' : 'default'"
            :title="metricsVisible ? '隐藏性能指标' : '显示性能指标（FPS / 延迟 / 画面尺寸 / 分辨率）'"
            :tip="metricsVisible ? '隐藏性能指标' : '显示性能指标'"
            @click="toggleMetrics"
          />
          <div v-if="metricsVisible" class="tt-corners" title="指标显示位置：四个角可配置">
            <button
              v-for="c in HUD_CORNERS"
              :key="c.value"
              type="button"
              class="tt-corners__cell"
              :class="{ 'is-on': metricsCorner === c.value }"
              :title="c.label"
              :aria-label="`指标位置：${c.label}`"
              :aria-pressed="metricsCorner === c.value"
              @click="setMetricsCorner(c.value)"
            />
          </div>
        </template>
        <ReButton
          layout="square"
          :icon="sidePanelVisible ? 'Fold' : 'Files'"
          :type="sidePanelVisible ? 'primary' : 'default'"
          title="文件与片段面板（双击片段 | 终端内弹出）"
          tip="文件与命令片段"
          @click="sidePanelVisible = !sidePanelVisible"
        />
      </div>
      <div v-if="connection && connection.mode === 'NONE'" class="remote-empty">
        「{{ connection.hostName }}」的远控通道为「无需通道」，平台不做中转：请用本机
        <b class="mono">{{ connection.protocol.toUpperCase() }}</b> 客户端连接
        <b class="mono">{{ noneTarget }}</b>
        ；需要网页远控请把该主机的远控通道改为「平台直连」或「Guacd 中转」。
      </div>
      <!-- SSH / Telnet 始终走自研原生直连桥（不依赖 guacd）；NONE 已在上方分支提示用本地客户端 -->
      <ScSshDirectViewer
        v-else-if="connection && (connection.protocol === 'ssh' || connection.protocol === 'telnet')"
        ref="sshViewerRef"
        :connection="connection"
        hide-close
        @close="disconnected = true"
        @cwd="onTerminalCwd"
      />
      <ScVncDirectViewer v-else-if="connection && connection.protocol === 'vnc' && connection.mode === 'DIRECT'" ref="vncViewerRef" :connection="connection" hide-close @close="disconnected = true" />
      <!-- RDP 平台直连：FreeRDP 原生桥（rdpj.dll），不经过 guacd -->
      <ScRdpDirectViewer v-else-if="connection && connection.protocol === 'rdp' && connection.mode === 'DIRECT'" ref="rdpViewerRef" :connection="connection" hide-close @close="disconnected = true" />
      <!-- 必须有 connection 守卫，不能写成 v-else 兜底：
           ScGuacViewer 的 inline 根容器 .guac-wrap--inline 是 height:100% + min-height:400px，
           与连接无关。写成 v-else 后，未选主机时它照样渲染并占满整个显示区，
           把下方那句「从左侧选择一台主机开始控制」顶到 745px 之下、被 .tw 的
           overflow-y:auto 裁掉 —— 表现为右侧整块空白，而 DOM 里提示文字其实在
           （快照能抓到两份）。加上守卫后两处都不渲染，只留 .remote-empty。 -->
      <ScGuacViewer v-else-if="connection" ref="guacViewerRef" :connection="connection" inline @close="disconnected = true" />
      <div v-if="!connection" class="remote-empty">
        {{ embedded ? '正在建立远控会话…' : '从左侧选择一台主机开始控制' }}
      </div>

      <!-- 性能指标 HUD：叠在画面四角之一，不接管鼠标（pointer-events: none），不挡远控操作 -->
      <div
        v-if="metricsVisible && supportsMetrics"
        class="term-hud"
        :class="`is-${metricsCorner}`"
      >
        <div class="term-hud__head"><Odometer /><strong>画面性能</strong><span>{{ metrics.connected ? '实时' : '等待首帧' }}</span></div>
        <div class="term-hud__metrics">
        <div class="term-hud__row" title="最近 1 秒收到并绘制的画面帧数（画面静止时为 0）">
          <span><Monitor />帧率</span><b class="mono">{{ metrics.connected ? metrics.fps : '—' }}<i>fps</i></b>
        </div>
        <div class="term-hud__row" title="画面链路往返：RDP 为心跳往返，VNC 为画面更新请求往返">
          <span><Timer />延迟</span><b class="mono">{{ metricsText(metrics.latencyMs) }}<i>ms</i></b>
        </div>
        </div>
        <div class="term-hud__size" title="画面在窗口内的显示尺寸（CSS 像素）">
          <span>画面</span><b class="mono">{{ displaySizeText() }}</b>
        </div>
        <div class="term-hud__size" title="远端桌面分辨率（帧缓冲）">
          <span>分辨率</span><b class="mono">{{ fbSizeText() }}</b>
        </div>
        <div class="term-hud__foot">
          <i class="term-hud__dot" :class="metrics.connected ? 'is-on' : 'is-off'" />
          {{ metricsChannelText }}
        </div>
      </div>

      <!-- 终端右侧小列面板：文件管理 + 片段（终端内部弹出的面板） -->
      <ScTerminalSidePanel
        v-if="sidePanelVisible"
        :host-id="connection?.hostId ?? null"
        :host-name="connection?.hostName ?? ''"
        :file-enabled="connection?.protocol === 'ssh' || connection?.protocol === 'telnet'"
        :path="terminalCwd"
        :path-seq="terminalCwdSeq"
        :visible="sidePanelVisible"
        @update:visible="(v: boolean) => sidePanelVisible = v"
        :on-command="onSnippetCommand"
      />
    </main>
  </div>
</template>

<style scoped lang="scss">
.tw {
  display: flex;
  position: relative;
  width: 100%;
  /* 高度交给全局 .tel-page 的 height:100%（外层 .main 才是滚动容器）。
     不能写 calc(100vh - 56px)：外壳实际由 56px 顶栏 + 42px 标签条 + .main 的 20px
     上内边距叠成，硬编码 56px 会让整个工作区比可视范围多出约 51px、底部被裁掉。 */
  min-height: 0;
}
/* 嵌入到工作区页签：页签面板已给出确定高度，远控台直接吃满，不能再让全局
   .tel-page 的 height:100% 撑出第二层滚动条 */
.tw.is-embedded {
  height: 100%;
  min-height: 0;
}
.rail {
  flex-shrink: 0;
  height: 100%;
  background: var(--bg-container);
  border-right: 1px solid var(--border-subtle);
  transition: width 0.2s ease;
  overflow: hidden;
}
.rail-inner {
  display: flex;
  flex-direction: column;
  height: 100%;
}
.rail-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 16px 16px 8px;
}
.rail-title {
  font-size: 15px;
  font-weight: 600;
}
.rail-count {
  padding: 0 7px;
  font-size: 11px;
  line-height: 18px;
  color: var(--text-tertiary);
  background: var(--border-subtle);
  border-radius: 9px;
}
/* 搜索框内边距必须挂在 .el-input 上，不能挂在这个类自己身上：
   ReInput 的包裹层是 .re-input { display: contents }（见 ReInput.vue，
   刻意不产生盒子以免影响既有布局），写在 display:contents 元素上的 padding
   永远不渲染 —— 实测输入框宽 287px，正好等于 .rail-inner 的 287px，
   左右两侧贴死资源条边框，和上方 16px 内缩的标题行、下方 12px 内缩的主机
   列表全部错位。改挂到真正生成盒子的 .el-input 上，取 12px 与列表对齐。 */
.rail-search :deep(.el-input) {
  /* width:auto 是必需的：el-input 自带 width:100%，会顶着外边距继续撑满 287px
     并溢出右边界（实测 margin 生效后盒子仍宽 287，右缘到 548 > 容器 536）。
     置回 auto 后它才按「容器宽 − 左右 margin」收缩。 */
  width: auto;
  margin: 0 12px 8px;
}
.rail-list {
  flex: 1;
  min-height: 0;
  padding: 0 12px 8px;
}
.tip {
  padding: 20px;
  font-size: 12px;
  color: var(--text-tertiary);
  text-align: center;
  &.err { color: var(--pulse-alarm); }
}
.rail-group {
  margin-bottom: 6px;
}
.g-title {
  padding: 8px 6px 4px;
  font-size: 12px;
  color: var(--text-tertiary);
}
.g-meta {
  padding: 0 6px 6px 28px;
  font-size: 11px;
  color: var(--text-tertiary);
  font-family: monospace;
}
.rail-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 10px;
  border-radius: 6px;
  cursor: pointer;
  border: 1px solid transparent;
  transition: all 0.15s ease;
  &:hover {
    background: var(--brand-50);
  }
  &.active {
    background: var(--brand-100);
    border-color: var(--brand-100);
  }
}
.ri-os {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  flex-shrink: 0;
  font-size: 16px;
  color: var(--brand-500);
}
.ri-os :deep(svg) { display: block; }
.ri-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 13px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ri-proto {
  padding: 1px 5px;
  font-size: 9px;
  font-weight: 700;
  font-family: monospace;
  border-radius: 3px;
  &.proto-ssh { color: var(--proto-ssh); background: color-mix(in srgb, var(--proto-ssh) 10%, transparent); }
  &.proto-rdp { color: var(--proto-rdp); background: color-mix(in srgb, var(--proto-rdp) 10%, transparent); }
  &.proto-vnc { color: var(--proto-vnc); background: color-mix(in srgb, var(--proto-vnc) 10%, transparent); }
}
.rail-foot {
  padding: 10px 16px;
  border-top: 1px solid var(--border-subtle);
}
.foot-hint {
  font-size: 12px;
  color: var(--text-tertiary);
}
.rail-collapsed {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  font-size: 18px;
  color: var(--text-tertiary);
  cursor: pointer;
}
.term-main {
  position: relative;
  flex: 1;
  min-width: 0;
  min-height: 0;
}
/* 应用内沉浸（可视范围全屏）：隐藏资源条，显示区铺满整个工作区 */
.tw.immersive .rail { display: none; }
.tw.immersive .term-main { position: absolute; inset: 0; }
/* 浏览器/OS 全屏时显示区底色 */
.term-main:fullscreen { background: var(--terminal-bg); }
.term-toolbar-handle { position: absolute; top: 0; left: 50%; z-index: 39; display: grid; place-items: center; width: 56px; height: 10px; padding: 0; transform: translateX(-50%); border: 1px solid var(--border-default); border-top: 0; border-radius: 0 0 var(--radius-sm) var(--radius-sm); background: var(--bg-container); color: var(--text-tertiary); cursor: pointer; }
.term-toolbar-handle > span { width: 24px; height: 2px; background: currentColor; border-radius: var(--radius-sm); }
.term-toolbar-handle:focus-visible { outline: none; box-shadow: var(--focus-ring); }

/* 远控工具条：悬浮于显示区顶部居中 */
.term-toolbar {
  position: absolute;
  top: 10px;
  left: 50%;
  z-index: 40;
  display: flex;
  align-items: center;
  max-width: calc(100% - var(--space-6));
  gap: var(--space-1);
  padding: var(--space-1);
  background: color-mix(in srgb, var(--bg-container) 94%, transparent);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-lg);
  backdrop-filter: blur(8px);
  transform: translateX(-50%);
  transition: transform var(--duration-normal) var(--ease-out), opacity var(--duration-normal) var(--ease-out);
}
/* 自动收起：鼠标静止或移出终端后向上滑出可视范围，再次移动即滑下 */
.term-toolbar.is-hidden {
  transform: translate(-50%, -130%);
  opacity: 0;
  pointer-events: none;
}
.term-toolbar:focus-within { transform: translateX(-50%); opacity: 1; pointer-events: auto; }
/* 工具条分组分隔线 */
.tt-sep {
  width: 1px;
  align-self: stretch;
  margin: 2px 1px;
  background: var(--border-default);
}
/* 特殊按键下拉项：组合键提示 */
.tt-key-hint {
  margin-left: 8px;
  font-family: monospace;
  font-size: 11px;
  color: var(--text-tertiary);
}
/* 指标位置选择：2×2 小方格，点哪格就贴哪个角 */
.tt-corners {
  display: grid;
  grid-template-columns: repeat(2, 8px);
  grid-template-rows: repeat(2, 8px);
  gap: 3px;
  align-self: center;
  padding: 4px;
  background: var(--bg-fill);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-sm);
}
.tt-corners__cell {
  width: 8px;
  height: 8px;
  padding: 0;
  background: transparent;
  border: 1px solid var(--text-tertiary);
  border-radius: var(--radius-sm);
  cursor: pointer;
  outline: none;
  transition: background-color var(--duration-fast) var(--ease-out), border-color var(--duration-fast) var(--ease-out);
}
.tt-corners__cell:hover {
  border-color: var(--brand-500);
}
.tt-corners__cell.is-on {
  background: var(--brand-500);
  border-color: var(--brand-500);
}
.tt-corners__cell:focus-visible {
  box-shadow: var(--focus-ring);
}
/* 性能指标卡跟随应用主题，四角可配；鼠标穿透到远控画面。 */
.term-hud {
  position: absolute;
  z-index: 24;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  width: 224px;
  padding: var(--space-3);
  color: var(--text-primary);
  font-size: var(--font-size-small);
  background: color-mix(in srgb, var(--bg-container) 94%, transparent);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-lg);
  backdrop-filter: blur(6px);
  pointer-events: none;
  user-select: none;
}
.term-hud.is-tl { top: 12px; left: 12px; }
.term-hud.is-tr { top: 12px; right: 12px; }
.term-hud.is-bl { bottom: 12px; left: 12px; }
.term-hud.is-br { bottom: 12px; right: 12px; }
.term-hud__head { display: flex; align-items: center; gap: var(--space-1); }
.term-hud__head > svg { width: 14px; height: 14px; color: var(--brand-500); }
.term-hud__head > strong { flex: 1; font-size: var(--font-size-small); }
.term-hud__head > span { font-size: var(--font-size-caption); color: var(--text-tertiary); }
.term-hud__metrics { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); border-bottom: 1px solid var(--border-subtle); padding-bottom: var(--space-2); gap: var(--space-3); }
.term-hud__row {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  line-height: 1.35;
}
.term-hud__row > span {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
}
.term-hud__row svg { width: 12px; height: 12px; }
.term-hud__row > b {
  font-weight: 600;
  font-size: 22px;
  font-variant-numeric: tabular-nums;
}
.term-hud__row i {
  margin-left: 2px;
  font-weight: 400;
  font-size: 10px;
  font-style: normal;
  color: var(--text-tertiary);
}
.term-hud__size { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); font-size: var(--font-size-caption); }
.term-hud__size > span { color: var(--text-tertiary); }
.term-hud__size > b { font-weight: 500; font-variant-numeric: tabular-nums; }
.term-hud__foot {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: 2px;
  padding-top: 6px;
  border-top: 1px solid var(--border-subtle);
  color: var(--text-tertiary);
  font-family: monospace;
  font-size: 10px;
}
.term-hud__dot {
  width: 6px;
  height: 6px;
  border-radius: var(--radius-sm);
  background: var(--pulse-unknown);
}
.term-hud__dot.is-on { background: var(--pulse-online); }
.term-hud__dot.is-off { background: var(--pulse-unknown); }

.remote-frame {
  width: 100%;
  height: 100%;
  display: block;
  border: none;
  background: var(--terminal-bg);
}
.remote-empty {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-secondary);
  font-size: 14px;
}
@media (prefers-reduced-motion: reduce) { .term-toolbar, .tt-corners__cell { transition: none; } }
</style>
