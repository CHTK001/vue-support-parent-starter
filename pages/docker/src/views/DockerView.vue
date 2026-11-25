<script setup lang="ts">
/**
 * Docker 独立页面（路由 {@code /docker}）
 *
 * <p>页面级页签：容器 / 镜像 / 网络 / 卷 / 镜像库 / 模板。容器页签是左右结构：
 * 左栏清单（搜索 / 状态筛选 / 右键菜单），右栏 {@link ContainerWorkspace}
 * （概览 / 实时日志 / 终端 / 环境变量 / 挂载），可关闭。</p>
 *
 * <p>主机来自 {@code /ms/server/host}；页面不依赖 {@code @pages/server}，
 * 这样从资产页跳转过来（{@code /docker?hostId=}）时本包可以单独挂载。</p>
 *
 * <p>长耗时动作全部在子组件里走 SSE：安装容器（{@link InstallContainerDialog}）、
 * 卸载容器 / 日志 / 终端（{@link ContainerWorkspace}）、镜像下载与删除
 * （{@link ImageWorkbench}）。本文件只负责编排与列表刷新。</p>
 *
 * @author CH
 * @since 4.0.0.46
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { message } from "@repo/core";
import ReSkeleton from "@repo/ui/re-skeleton";
// 自带样式：路由工厂可能被宿主直接深导入（不经过包根 index.ts），
// 因此把 CSS 挂在页面组件上，保证任何挂载方式都有一份样式。
import "../styles/docker.css";
import {
  containerAction,
  createNetwork,
  createVolume,
  dockerCapability,
  dockerPrune,
  listContainers,
  listHosts,
  listNetworks,
  listVolumes,
  removeContainer,
  removeNetwork,
  removeVolume,
} from "../api";
import type {
  DockerCapability,
  DockerContainer,
  DockerHost,
  DockerNetwork,
  DockerNetworkRequest,
  DockerTemplate,
  DockerVolume,
  DockerVolumeRequest,
} from "../api";
import ContainerWorkspace from "./ContainerWorkspace.vue";
import ImageWorkbench from "./ImageWorkbench.vue";
import InstallContainerDialog from "./InstallContainerDialog.vue";
import RegistryWorkbench from "./RegistryWorkbench.vue";
import TemplateWorkbench from "./TemplateWorkbench.vue";

/** 页面级页签 */
type PageTab = "overview" | "containers" | "images" | "networks" | "volumes" | "registries" | "templates";

/** 右栏页签（与 ContainerWorkspace 保持一致） */
type WorkspaceTab = "overview" | "logs" | "terminal" | "env" | "mounts";

const route = useRoute();

const props = withDefaults(
  defineProps<{
    /**
     * 上下文主机 id（可选）。
     *
     * <p>路由页从 {@code ?hostId=} 读初值；嵌入主机工作台页签时由父级直接传入，
     * 此时主机下拉锁定在这台机器上 —— 页签标题已经写明是哪台主机，
     * 页内再切主机只会让「标题」和「内容」对不上。</p>
     */
    hostId?: number;
  }>(),
  { hostId: 0 },
);

/** 是否是「主机页签」形态（锁定主机） */
const embedded = computed(() => props.hostId > 0);

/* ==================== 主机 ==================== */

const hosts = ref<DockerHost[]>([]);
const hostsLoading = ref(false);
const hostsError = ref("");
const hostId = ref(0);

/** 当前主机 */
const currentHost = computed(() => hosts.value.find((h) => h.id === hostId.value) ?? null);

/** 判断主机地址是否指向本机（后端按 isLocalHostAddress 同口径注册的本机 Docker 主机） */
function isLocalAddress(address?: string): boolean {
  const value = (address ?? "").trim().toLowerCase();
  return value === "127.0.0.1" || value === "localhost" || value === "::1";
}

/** 主机显示名；本机地址追加「本机」标识，便于识别自注册的本机 Docker 主机 */
function hostLabel(h: DockerHost): string {
  const base = `${h.serverHostName || "未命名主机"}（${h.serverHostAddress || "-"}）`;
  return isLocalAddress(h.serverHostAddress) ? `${base} · 本机` : base;
}

/** 主机下拉选项；空列表给禁用占位，避免下拉框显示裸 0 */
const hostOptions = computed(() => {
  if (!hosts.value.length) {
    return [{ label: hostsLoading.value ? "读取主机…" : "暂无主机", value: 0, disabled: true }];
  }
  return hosts.value.map((h) => ({ label: hostLabel(h), value: h.id }));
});

/** 读取主机台账 */
async function loadHosts(): Promise<void> {
  hostsLoading.value = true;
  hostsError.value = "";
  try {
    const list = await listHosts();
    hosts.value = Array.isArray(list) ? list : [];
    const fromQuery = Number(route.query.hostId);
    if (!hostId.value) {
      // 页签形态优先用父级传入的主机；路由页才看 ?hostId=，最后回落列表第一台
      if (props.hostId > 0) hostId.value = props.hostId;
      else if (Number.isFinite(fromQuery) && hosts.value.some((h) => h.id === fromQuery)) hostId.value = fromQuery;
      else hostId.value = hosts.value[0]?.id ?? 0;
    }
  } catch (e: any) {
    hostsError.value = e?.message ?? "读取主机列表失败";
    hosts.value = [];
  } finally {
    hostsLoading.value = false;
  }
}

/* ==================== 能力 / 容器 ==================== */

const capability = ref<DockerCapability | null>(null);
const capLoading = ref(false);

const containers = ref<DockerContainer[]>([]);
const containersLoading = ref(false);
const containersError = ref("");

const keyword = ref("");
/** 状态筛选：全部 / 运行中 / 已暂停 / 重启中 / 已退出 / 不健康 / 已停止 */
const stateFilter = ref<"all" | "running" | "paused" | "restarting" | "exited" | "unhealthy" | "stopped">("all");
const showAll = ref(true);

/** 容器健康态（docker ps 的 status 文本，如 `Up 3 minutes (healthy)`） */
type ContainerHealth = "healthy" | "unhealthy" | "starting";

/** 从 status 文本解析健康态；unhealthy 含 healthy 子串，必须先判 unhealthy */
function healthOf(c: DockerContainer): ContainerHealth | null {
  const status = String(c.status ?? "").toLowerCase();
  if (status.includes("unhealthy")) return "unhealthy";
  if (status.includes("health: starting")) return "starting";
  if (status.includes("healthy")) return "healthy";
  return null;
}

/** 健康态中文标签 */
function healthLabel(health: ContainerHealth | null): string {
  return health === "healthy" ? "健康" : health === "unhealthy" ? "不健康" : "健康检查中";
}

/** 多选：已选中的容器 id 列表 */
const selectedIds = ref<string[]>([]);

/** 已选容器（按列表顺序） */
const selectedContainers = computed(() => containers.value.filter((c) => selectedIds.value.includes(c.id)));

/** 全选 / 取消全选（只作用于当前过滤列表；交集判定，避免与选择集长度比较被筛选干扰） */
function toggleSelectAll(): void {
  const ids = filteredContainers.value.map((c) => c.id);
  if (allVisibleSelected.value) {
    const visible = new Set(ids);
    selectedIds.value = selectedIds.value.filter((id) => !visible.has(id));
  } else {
    selectedIds.value = Array.from(new Set([...selectedIds.value, ...ids]));
  }
}

/** 过滤后的容器 */
const filteredContainers = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return containers.value.filter((c) => {
    switch (stateFilter.value) {
      case "running":
        // 运行中且非「不健康」：不健康单独成档，便于一眼圈出问题容器
        if (c.state !== "running" || healthOf(c) === "unhealthy") return false;
        break;
      case "paused":
        if (c.state !== "paused") return false;
        break;
      case "restarting":
        if (c.state !== "restarting") return false;
        break;
      case "exited":
        if (c.state !== "exited" && c.state !== "dead") return false;
        break;
      case "unhealthy":
        if (healthOf(c) !== "unhealthy") return false;
        break;
      case "stopped":
        if (c.state === "running") return false;
        break;
    }
    if (!kw) return true;
    return [c.name, c.image, c.status, c.ports, c.id].some((v) => String(v ?? "").toLowerCase().includes(kw));
  });
});

/** 当前过滤列表是否已全部选中（「取消全选」按钮的判定依据） */
const allVisibleSelected = computed(() => {
  const ids = filteredContainers.value.map((c) => c.id);
  return ids.length > 0 && ids.every((id) => selectedIds.value.includes(id));
});

/** 主机能力探测 */
async function loadCapability(): Promise<void> {
  if (!hostId.value) return;
  capLoading.value = true;
  try {
    capability.value = await dockerCapability(hostId.value);
  } catch (e: any) {
    capability.value = { installed: false };
    // 能力探测失败通常意味着后端模块未就绪，用页内提示即可，不弹 toast 打扰
    containersError.value = e?.message ?? "";
  } finally {
    capLoading.value = false;
  }
}

/** 容器清单 */
async function loadContainers(): Promise<void> {
  if (!hostId.value) return;
  containersLoading.value = true;
  containersError.value = "";
  try {
    const list = await listContainers(hostId.value, showAll.value);
    containers.value = Array.isArray(list) ? list : [];
    if (selected.value && !containers.value.some((c) => c.id === selected.value?.id)) selected.value = null;
  } catch (e: any) {
    containersError.value = e?.message ?? "读取容器列表失败";
    containers.value = [];
  } finally {
    containersLoading.value = false;
  }
}

/* ==================== 网络 / 卷 ==================== */

const networks = ref<DockerNetwork[]>([]);
const networksLoading = ref(false);
const volumes = ref<DockerVolume[]>([]);
const volumesLoading = ref(false);

/** 网络清单 */
async function loadNetworks(): Promise<void> {
  if (!hostId.value) return;
  networksLoading.value = true;
  try {
    const list = await listNetworks(hostId.value);
    networks.value = Array.isArray(list) ? list : [];
  } catch (e: any) {
    message.error(e?.message ?? "读取网络列表失败");
    networks.value = [];
  } finally {
    networksLoading.value = false;
  }
}

/** 卷清单 */
async function loadVolumes(): Promise<void> {
  if (!hostId.value) return;
  volumesLoading.value = true;
  try {
    const list = await listVolumes(hostId.value);
    volumes.value = Array.isArray(list) ? list : [];
  } catch (e: any) {
    message.error(e?.message ?? "读取卷列表失败");
    volumes.value = [];
  } finally {
    volumesLoading.value = false;
  }
}

/* ==================== 页签 ==================== */

const tab = ref<PageTab>("overview");

/** 切换页签：首次进入按需拉数据 */
function switchTab(t: PageTab): void {
  tab.value = t;
  if (t === "networks" && !networks.value.length) void loadNetworks();
  if (t === "volumes" && !volumes.value.length) void loadVolumes();
  if (t === "overview") {
    // 总览 KPI 需要网络 / 卷的真实数量，未加载过就补拉
    if (!networks.value.length) void loadNetworks();
    if (!volumes.value.length) void loadVolumes();
  }
}

/** 刷新当前页签的数据 */
function refresh(): void {
  if (!hostId.value) return;
  void loadCapability();
  void loadContainers();
  if (networks.value.length || tab.value === "networks" || tab.value === "overview") void loadNetworks();
  if (volumes.value.length || tab.value === "volumes" || tab.value === "overview") void loadVolumes();
}

/* ==================== 总览驾驶舱 ==================== */

/** 运行中容器数（总览 KPI） */
const runningCount = computed(() => containers.value.filter((c) => c.state === "running").length);

/** 需要关注的容器：健康检查异常（不健康 / 启动中）或不在运行态（暂停 / 重启 / 退出等） */
const attentionContainers = computed(() =>
  containers.value.filter((c) => {
    const health = healthOf(c);
    if (health === "unhealthy" || health === "starting") return true;
    return c.state !== "running";
  }),
);

/** 容器状态分布（总览环图数据，全部由真实容器清单推导；不健康优先于运行态判定） */
const statusSegments = computed(() => {
  const counts = { running: 0, unhealthy: 0, restarting: 0, paused: 0, exited: 0 };
  for (const c of containers.value) {
    if (healthOf(c) === "unhealthy") counts.unhealthy += 1;
    else if (c.state === "running") counts.running += 1;
    else if (c.state === "restarting") counts.restarting += 1;
    else if (c.state === "paused") counts.paused += 1;
    else counts.exited += 1;
  }
  return [
    { key: "running", label: "运行中", color: "var(--el-color-success)", count: counts.running },
    { key: "unhealthy", label: "不健康", color: "var(--el-color-danger)", count: counts.unhealthy },
    { key: "restarting", label: "重启中", color: "var(--el-color-warning)", count: counts.restarting },
    { key: "paused", label: "已暂停", color: "var(--el-color-primary)", count: counts.paused },
    { key: "exited", label: "已退出", color: "var(--el-text-color-placeholder)", count: counts.exited },
  ];
});

/** 环图背景：按状态占比生成 conic-gradient；无容器时给中性底环 */
const ringStyle = computed(() => {
  const total = containers.value.length;
  const parts: string[] = [];
  if (!total) {
    parts.push("var(--el-fill-color-darker) 0deg 360deg");
  } else {
    let acc = 0;
    for (const seg of statusSegments.value) {
      if (!seg.count) continue;
      const from = (acc / total) * 360;
      acc += seg.count;
      parts.push(`${seg.color} ${from.toFixed(2)}deg ${((acc / total) * 360).toFixed(2)}deg`);
    }
  }
  return { background: `conic-gradient(${parts.join(", ")})` };
});

/** 容器状态中文标签 */
function stateLabel(c: DockerContainer): string {
  const labels: Record<string, string> = {
    running: "运行中",
    paused: "已暂停",
    restarting: "重启中",
    exited: "已退出",
    dead: "异常退出",
    created: "已创建",
  };
  return labels[c.state] ?? c.state;
}

/** 关注容器行的问题说明 */
function attentionNote(c: DockerContainer): string {
  const health = healthOf(c);
  if (health === "unhealthy") return `健康检查不通过（${c.status || "状态未知"}）`;
  if (health === "starting") return `健康检查进行中（${c.status || "状态未知"}）`;
  if (c.state === "restarting") return "容器正在重启，请留意是否进入循环";
  if (c.state === "paused") return "容器已暂停，需要手动恢复";
  if (c.state === "dead") return `容器异常退出（${c.status || "状态未知"}）`;
  if (c.state === "exited") return `容器已退出（${c.status || "状态未知"}）`;
  return c.status || c.runningFor || "容器未在运行";
}

/** 关注容器的状态徽标配色 */
function attentionPillClass(c: DockerContainer): string {
  const health = healthOf(c);
  if (health === "unhealthy" || c.state === "dead") return "is-bad";
  if (health === "starting" || c.state === "restarting" || c.state === "paused") return "is-warn";
  return "";
}

/** 从总览进入某个容器的操作台（先切到容器页签，工作台才挂载） */
function viewContainer(c: DockerContainer): void {
  openWorkspace(c);
  switchTab("containers");
}

/* ==================== 选中容器 / 右栏 ==================== */

const selected = ref<DockerContainer | null>(null);
const workspaceTab = ref<WorkspaceTab>("overview");
const workspaceRef = ref<InstanceType<typeof ContainerWorkspace> | null>(null);

/** 打开右栏（默认沿用当前内部页签，避免看日志时点另一台容器被弹回概览） */
function openWorkspace(c: DockerContainer, t: WorkspaceTab = workspaceTab.value): void {
  selected.value = c;
  workspaceTab.value = t;
}

/** 关闭右栏 */
function closeWorkspace(): void {
  selected.value = null;
}

/* ==================== 右键菜单 ==================== */

const menu = ref<{ open: boolean; x: number; y: number; container: DockerContainer | null }>({
  open: false,
  x: 0,
  y: 0,
  container: null,
});

/** 打开右键菜单（贴边时向内收，避免菜单跑出视口） */
function openMenu(e: MouseEvent, c: DockerContainer): void {
  selected.value = c;
  menu.value = {
    open: true,
    x: Math.min(e.clientX, window.innerWidth - 200),
    y: Math.min(e.clientY, window.innerHeight - 300),
    container: c,
  };
}

/** 关闭右键菜单 */
function closeMenu(): void {
  menu.value.open = false;
}

/** 菜单项是否可用 */
function isRunning(c: DockerContainer | null): boolean {
  return c?.state === "running";
}

/** 菜单动作（启停类直接调接口，删除交给右栏复用 SSE 确认流程） */
async function menuAction(action: "start" | "stop" | "restart" | "pause" | "unpause" | "remove"): Promise<void> {
  const c = menu.value.container;
  closeMenu();
  if (!c || !hostId.value) return;
  if (action === "remove") {
    openWorkspace(c, "overview");
    await nextTick();
    workspaceRef.value?.requestRemove();
    return;
  }
  const label = { start: "启动", stop: "停止", restart: "重启", pause: "暂停", unpause: "恢复" }[action];
  try {
    await containerAction(hostId.value, c.id, action);
    message.success(`${label}成功：${c.name}`);
    await loadContainers();
  } catch (e: any) {
    message.error(e?.message ?? `${label}失败`);
  }
}

/** 复制文本（非安全上下文兜底：隐藏 textarea + execCommand） */
async function copyText(text: string, tip: string): Promise<void> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      if (!ok) throw new Error("execCommand 复制失败");
    }
    message.success(`${tip}已复制`);
  } catch {
    message.error("复制失败");
  }
}

/** 菜单 → 打开指定右栏页签 */
function menuOpen(t: WorkspaceTab): void {
  const c = menu.value.container;
  if (c) openWorkspace(c, t);
  closeMenu();
}

/** 菜单 → 复制容器名 / ID */
function menuCopy(kind: "name" | "id"): void {
  const c = menu.value.container;
  if (c) void copyText(kind === "name" ? c.name : c.id, kind === "name" ? "容器名" : "容器 ID");
  closeMenu();
}

/* ==================== 安装弹窗 ==================== */

const installOpen = ref(false);
const installPreset = ref<{ image?: string; registryId?: string; template?: DockerTemplate | null }>({});

/** 打开安装弹窗 */
function openInstall(preset: { image?: string; registryId?: string; template?: DockerTemplate | null } = {}): void {
  if (!hostId.value) {
    message.warning("请先选择主机");
    return;
  }
  installPreset.value = preset;
  installOpen.value = true;
}

/** 批量动作执行态（进度反馈） */
const batchRunning = ref(false);
const batchProgress = ref({ done: 0, total: 0, label: "" });

/** 批量动作（启停重启删逐个调接口；删除用同步版，要求确认；逐个回报 i/n 进度） */
async function batchAction(action: "start" | "stop" | "restart" | "remove"): Promise<void> {
  const ids = selectedIds.value.slice();
  if (!ids.length || batchRunning.value) return;
  const label = { start: "启动", stop: "停止", restart: "重启", remove: "删除" }[action];
  try {
    await message.confirm(`确认 ${label} ${ids.length} 个已选容器？`, label, action === "remove" ? "删除" : "执行");
  } catch {
    return; // 用户取消（message.confirm 取消时 reject）
  }
  batchRunning.value = true;
  batchProgress.value = { done: 0, total: ids.length, label };
  let processed = 0;
  let failed = 0;
  try {
    // 按选中 id 逐个执行：即使清单里已找不到某容器（列表刷新滞后）也计入进度与失败数，
    // 保证进度条一定走到 total、成功计数不虚高
    for (const id of ids) {
      const c = containers.value.find((x) => x.id === id);
      try {
        if (!c || !hostId.value) throw new Error("容器不存在或未选择主机");
        if (action === "remove") {
          await removeContainer(hostId.value, c.id, true);
        } else {
          await containerAction(hostId.value, c.id, action);
        }
      } catch {
        failed++;
      }
      processed++;
      batchProgress.value = { ...batchProgress.value, done: processed };
    }
  } finally {
    batchRunning.value = false;
  }
  if (failed) {
    message.warning(`${label}完成：成功 ${processed - failed} 个，失败 ${failed} 个`);
  } else {
    message.success(`${label}成功：共 ${processed} 个`);
  }
  selectedIds.value = [];
  await loadContainers();
}

/* ==================== 一键清理 ==================== */

const pruneRunning = ref(false);

/** 一键清理（docker system prune -af --volumes）：停容器 / 悬空镜像 / 未用网络与卷 */
async function doPrune(): Promise<void> {
  if (!hostId.value || pruneRunning.value) return;
  try {
    await message.confirm(
      "清理将删除所有已停止容器、未使用镜像 / 网络 / 卷（等价 docker system prune -af --volumes），删除后不可恢复。确认执行？",
      "一键清理",
      "清理",
    );
  } catch {
    return; // 用户取消
  }
  pruneRunning.value = true;
  try {
    const result = await dockerPrune(hostId.value);
    const lines = String(result?.output ?? "")
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    const reclaimed = lines.find((l) => /reclaimed/i.test(l)) ?? "";
    const deleted = lines.filter((l) => !/reclaimed/i.test(l)).length;
    const summary = deleted ? `清理 ${deleted} 项${reclaimed ? `，${reclaimed}` : ""}` : reclaimed || "没有可清理的资源";
    message.success(`清理完成：${summary}`);
    // 清理影响容器 / 网络 / 卷清单，全部刷新（镜像清单在 ImageWorkbench 内部自持）
    await Promise.allSettled([loadContainers(), loadNetworks(), loadVolumes()]);
  } catch (e: any) {
    message.error(e?.message ?? "清理失败");
  } finally {
    pruneRunning.value = false;
  }
}

/* ==================== 网络创建 / 删除 ==================== */

const netCreateOpen = ref(false);
const netCreateLoading = ref(false);
const netCreateError = ref("");

/** 建网表单 */
const netCreateName = ref("");
const netCreateDriver = ref("bridge");
/** 网络参数：一行一个 KEY=VALUE（如 subnet=172.20.0.0/16） */
const netCreateOptions = ref("");

/** 解析 KEY=VALUE 文本为参数数组（按行 / 逗号 / 分号切分，去空行与无 = 的行） */
function parseKeyValueLines(text: string): string[] {
  return text
    .split(/\r?\n|[,;]/)
    .map((s) => s.trim())
    .filter((s) => s && s.includes("="));
}

/** 关闭建网弹窗时清零错误 */
watch(netCreateOpen, (open) => {
  if (open) {
    netCreateError.value = "";
    netCreateName.value = "";
    netCreateDriver.value = "bridge";
    netCreateOptions.value = "";
  }
});

/** 创建网络并刷新列表 */
async function doCreateNetwork(): Promise<void> {
  if (!netCreateName.value.trim() || !hostId.value) return;
  netCreateLoading.value = true;
  netCreateError.value = "";
  try {
    const request: DockerNetworkRequest = { name: netCreateName.value.trim(), driver: netCreateDriver.value };
    const options = parseKeyValueLines(netCreateOptions.value);
    if (options.length) request.options = options;
    await createNetwork(hostId.value, request);
    netCreateOpen.value = false;
    netCreateName.value = "";
    netCreateDriver.value = "bridge";
    netCreateOptions.value = "";
    message.success("网络已创建");
    await loadNetworks();
  } catch (e: any) {
    netCreateError.value = e?.message ?? "创建网络失败";
    message.error(netCreateError.value);
  } finally {
    netCreateLoading.value = false;
  }
}

/** Docker 内置网络不可删除（后端同样拦截） */
function isBuiltinNetwork(n: DockerNetwork): boolean {
  return ["bridge", "host", "none"].includes(String(n.name ?? ""));
}

/** 正在删除的网络 id（行内 loading） */
const networkRemoving = ref("");

/** 删除网络（确认后调接口，成功刷新列表） */
async function doRemoveNetwork(n: DockerNetwork): Promise<void> {
  if (!hostId.value || !n.id || networkRemoving.value) return;
  try {
    await message.confirm(`确认删除网络「${n.name}」？连接中的容器会被断开。`, "删除网络", "删除");
  } catch {
    return; // 用户取消
  }
  networkRemoving.value = n.id;
  try {
    await removeNetwork(hostId.value, n.id);
    message.success(`网络已删除：${n.name}`);
    await loadNetworks();
  } catch (e: any) {
    message.error(e?.message ?? "删除网络失败");
  } finally {
    networkRemoving.value = "";
  }
}

/* ==================== 卷创建 / 删除 ==================== */

const volCreateOpen = ref(false);
const volCreateLoading = ref(false);
const volCreateError = ref("");

/** 建卷表单 */
const volCreateName = ref("");
const volCreateDriver = ref("local");
/** 卷参数：一行一个 KEY=VALUE（如 label=keep） */
const volCreateOptions = ref("");

watch(volCreateOpen, (open) => {
  if (open) {
    volCreateError.value = "";
    volCreateName.value = "";
    volCreateDriver.value = "local";
    volCreateOptions.value = "";
  }
});

/** 创建卷并刷新列表 */
async function doCreateVolume(): Promise<void> {
  if (!volCreateName.value.trim() || !hostId.value) return;
  volCreateLoading.value = true;
  volCreateError.value = "";
  try {
    const request: DockerVolumeRequest = { name: volCreateName.value.trim(), driver: volCreateDriver.value };
    const options = parseKeyValueLines(volCreateOptions.value);
    if (options.length) request.options = options;
    await createVolume(hostId.value, request);
    volCreateOpen.value = false;
    message.success("卷已创建");
    await loadVolumes();
  } catch (e: any) {
    volCreateError.value = e?.message ?? "创建卷失败";
    message.error(volCreateError.value);
  } finally {
    volCreateLoading.value = false;
  }
}

/** 正在删除的卷名（行内 loading） */
const volumeRemoving = ref("");

/** 删除卷（确认后调接口，成功刷新列表） */
async function doRemoveVolume(v: DockerVolume): Promise<void> {
  if (!hostId.value || !v.name || volumeRemoving.value) return;
  try {
    await message.confirm(`确认删除卷「${v.name}」？卷内数据将一并删除。`, "删除卷", "删除");
  } catch {
    return; // 用户取消
  }
  volumeRemoving.value = v.name;
  try {
    await removeVolume(hostId.value, v.name);
    message.success(`卷已删除：${v.name}`);
    await loadVolumes();
  } catch (e: any) {
    message.error(e?.message ?? "删除卷失败");
  } finally {
    volumeRemoving.value = "";
  }
}

/* ==================== 生命周期 ==================== */

/** 主机切换 → 重载全部主机维度数据（连同多选状态一起归零） */
watch(hostId, (id) => {
  selected.value = null;
  selectedIds.value = [];
  capability.value = null;
  containers.value = [];
  networks.value = [];
  volumes.value = [];
  if (!id) return;
  void loadCapability();
  void loadContainers();
  if (tab.value === "networks") void loadNetworks();
  if (tab.value === "volumes") void loadVolumes();
  if (tab.value === "overview") {
    void loadNetworks();
    void loadVolumes();
  }
  // 注意：这里**不能**把 hostId 回写进路由 query。
  // 布局用 `<component :key="route.fullPath">` 挂载页面，回写 query 会改变 fullPath，
  // 触发整页销毁重建 —— 于是 loadHosts / loadCapability / loadContainers 又各发一遍
  // （真机实测：host、docker/4/capability、docker/4/containers 全部成对重复），
  // 顺带把 tab 重置回「容器」。query 里的 hostId 只作为进入本页时的初值提示读取。
});

/** 仅显示运行中 / 全部 */
watch(showAll, () => void loadContainers());

onMounted(() => {
  void loadHosts();
  window.addEventListener("click", closeMenu);
  window.addEventListener("scroll", closeMenu, true);
});

onBeforeUnmount(() => {
  window.removeEventListener("click", closeMenu);
  window.removeEventListener("scroll", closeMenu, true);
});
</script>

<template>
  <div class="dk-page" :class="{ 'dk-page--embedded': embedded }">
    <!-- 顶部：主机 + 能力 + 刷新 + 安装 -->
    <div class="dk-head">
      <span class="dk-title"><ReIcon name="Box" :size="16" /> Docker</span>

      <ReSelect
        v-model="hostId"
        :data="hostOptions"
        size="small"
        :disabled="embedded || hostsLoading || !hosts.length"
        placeholder="选择主机"
        style="width: 280px"
      />

      <span v-if="hostsError" class="dk-pill is-bad">{{ hostsError }}</span>

      <template v-if="capability">
        <span class="dk-pill" :class="capability.installed ? 'is-ok' : 'is-bad'">
          {{ capLoading ? "探测中…" : capability.installed ? `Docker ${capability.version || "已安装"}` : "未安装 Docker" }}
        </span>
        <span v-if="capability.mode === 'api'" class="dk-pill is-warn" title="Docker Engine HTTP API：不支持交互终端">API 通道</span>
        <span v-if="capability.compose" class="dk-pill is-info">compose</span>
        <span v-if="capability.runtime" class="dk-pill">{{ capability.runtime }}</span>
      </template>
      <span v-else-if="capLoading" class="dk-pill">探测中…</span>

      <span class="dk-spacer" />

      <ReButton
        v-if="capability?.installed"
        layout="square"
        icon="Brush"
        tip="清理已停止容器与未使用的镜像 / 网络 / 卷（docker system prune -af --volumes）"
        type="danger"
        :disabled="!hostId || pruneRunning"
        :loading="pruneRunning"
        @click="doPrune"
      >
        一键清理
      </ReButton>
    </div>

    <!-- 页面级分段导航：总览优先，其余功能平铺 -->
    <nav class="dk-nav" aria-label="Docker 功能分区">
      <button type="button" :class="{ on: tab === 'overview' }" @click="switchTab('overview')">
        <ReIcon name="Odometer" :size="13" /> 总览
      </button>
      <button type="button" :class="{ on: tab === 'containers' }" @click="switchTab('containers')">
        <ReIcon name="Box" :size="13" /> 容器 <em>{{ containers.length }}</em>
      </button>
      <button type="button" :class="{ on: tab === 'images' }" @click="switchTab('images')">
        <ReIcon name="Files" :size="13" /> 镜像
      </button>
      <button type="button" :class="{ on: tab === 'networks' }" @click="switchTab('networks')">
        <ReIcon name="Share" :size="13" /> 网络 <em v-if="networks.length">{{ networks.length }}</em>
      </button>
      <button type="button" :class="{ on: tab === 'volumes' }" @click="switchTab('volumes')">
        <ReIcon name="Folder" :size="13" /> 卷 <em v-if="volumes.length">{{ volumes.length }}</em>
      </button>
      <button type="button" :class="{ on: tab === 'registries' }" @click="switchTab('registries')">
        <ReIcon name="Coin" :size="13" /> 镜像库
      </button>
      <button type="button" :class="{ on: tab === 'templates' }" @click="switchTab('templates')">
        <ReIcon name="Document" :size="13" /> 模板
      </button>
    </nav>

    <!-- 无主机 -->
    <div v-if="!hostId && !hostsLoading" class="dk-pane dk-pane--full">
      <div class="dk-guide">
        <ReIcon name="Monitor" :size="26" />
        <b>{{ hosts.length ? "正在选择主机" : "还没有可用的主机" }}</b>
        <span>{{ hosts.length ? "从上方下拉框选择一台主机" : "先在主机资产中登记主机，再回到这里管理 Docker" }}</span>
      </div>
    </div>

    <!-- 总览驾驶舱：KPI + 状态环 + 快捷操作 + 关注容器，全部由真实清单推导 -->
    <template v-else-if="tab === 'overview'">
      <div class="dk-overview">
        <div class="dk-kpis">
          <button type="button" class="dk-kpi" @click="switchTab('containers')">
            <span class="dk-kpi__icon"><ReIcon name="Box" :size="18" /></span>
            <span class="dk-kpi__meta"><b>{{ containers.length }}</b><span>容器总数</span></span>
            <ReIcon class="dk-kpi__go" name="ArrowRight" :size="14" />
          </button>
          <button type="button" class="dk-kpi" @click="switchTab('containers')">
            <span class="dk-kpi__icon is-ok"><ReIcon name="VideoPlay" :size="18" /></span>
            <span class="dk-kpi__meta"><b>{{ runningCount }}</b><span>运行中</span></span>
            <ReIcon class="dk-kpi__go" name="ArrowRight" :size="14" />
          </button>
          <button type="button" class="dk-kpi" @click="switchTab('networks')">
            <span class="dk-kpi__icon is-info"><ReIcon name="Share" :size="18" /></span>
            <span class="dk-kpi__meta"><b>{{ networks.length }}</b><span>网络</span></span>
            <ReIcon class="dk-kpi__go" name="ArrowRight" :size="14" />
          </button>
          <button type="button" class="dk-kpi" @click="switchTab('volumes')">
            <span class="dk-kpi__icon is-warn"><ReIcon name="Folder" :size="18" /></span>
            <span class="dk-kpi__meta"><b>{{ volumes.length }}</b><span>数据卷</span></span>
            <ReIcon class="dk-kpi__go" name="ArrowRight" :size="14" />
          </button>
        </div>

        <div class="dk-overview__row">
          <!-- 容器状态分布环 -->
          <section class="dk-panel dk-panel--ring">
            <header class="dk-panel__head">
              <b>容器状态分布</b>
              <span class="dk-pill">{{ containers.length }} 个容器</span>
            </header>
            <div class="dk-panel__body dk-ring-row">
              <div class="dk-ring" :style="ringStyle" role="img" aria-label="容器状态分布环图">
                <span class="dk-ring__hole"><b>{{ runningCount }}</b><i>运行中</i></span>
              </div>
              <ul class="dk-legend">
                <li v-for="seg in statusSegments" :key="seg.key">
                  <span class="dk-legend__dot" :style="{ background: seg.color }" />
                  <span class="dk-legend__label">{{ seg.label }}</span>
                  <b>{{ seg.count }}</b>
                </li>
              </ul>
            </div>
            <footer v-if="capability" class="dk-panel__foot">
              <span>Docker {{ capability.version || "-" }}</span>
              <span v-if="capability.compose">compose {{ capability.compose }}</span>
              <span v-if="capability.runtime">{{ capability.runtime }}</span>
              <span v-if="capability.mode === 'api'">API 通道（无终端）</span>
            </footer>
          </section>

          <!-- 快捷操作 -->
          <section class="dk-panel dk-panel--quick">
            <header class="dk-panel__head"><b>快捷操作</b></header>
            <div class="dk-panel__body dk-quick">
              <button type="button" class="dk-quick__item" :disabled="containersLoading" @click="refresh">
                <ReIcon name="Refresh" :size="16" /><span>刷新数据</span>
              </button>
              <button type="button" class="dk-quick__item" @click="openInstall()">
                <ReIcon name="Plus" :size="16" /><span>安装容器</span>
              </button>
              <button type="button" class="dk-quick__item" @click="switchTab('images')">
                <ReIcon name="Files" :size="16" /><span>镜像管理</span>
              </button>
              <button type="button" class="dk-quick__item" :disabled="pruneRunning" @click="doPrune">
                <ReIcon name="Brush" :size="16" /><span>{{ pruneRunning ? "清理中…" : "一键清理" }}</span>
              </button>
            </div>
          </section>
        </div>

        <!-- 需要关注的容器 -->
        <section class="dk-panel dk-panel--wide">
          <header class="dk-panel__head">
            <b>需要关注的容器</b>
            <span class="dk-pill" :class="attentionContainers.length ? 'is-warn' : 'is-ok'">{{ attentionContainers.length }}</span>
            <span class="dk-spacer" />
            <ReButton size="small" link icon="Refresh" :loading="containersLoading" @click="loadContainers">刷新</ReButton>
          </header>
          <div class="dk-panel__body">
            <ReSkeleton v-if="containersLoading && !containers.length" :rows="3" animated loading />
            <div v-else-if="!attentionContainers.length" class="dk-empty dk-empty--slim">
              <ReIcon name="CircleCheck" :size="22" />
              <b>所有容器运行正常</b>
              <span>当前没有不健康、重启中或已退出的容器</span>
            </div>
            <table v-else class="dk-table dk-attention">
              <thead>
                <tr>
                  <th>容器</th>
                  <th>状态</th>
                  <th>说明</th>
                  <th class="dk-attention__act">操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="c in attentionContainers" :key="c.id">
                  <td>
                    <span class="dk-attn-main">
                      <span class="dk-attn-name" :title="c.name">{{ c.name }}</span>
                      <span class="dk-attn-image dk-mono" :title="c.image">{{ c.image }}</span>
                    </span>
                  </td>
                  <td>
                    <span class="dk-attention__state">
                      <span class="dk-item-state" :class="attentionPillClass(c)">{{ stateLabel(c) }}</span>
                      <span
                        v-if="healthOf(c)"
                        class="dk-item-state dk-health"
                        :class="healthOf(c) === 'unhealthy' ? 'is-bad' : healthOf(c) === 'starting' ? 'is-warn' : 'is-ok'"
                        :title="c.status"
                      >
                        {{ healthLabel(healthOf(c)) }}
                      </span>
                    </span>
                  </td>
                  <td class="dk-attn-note" :title="attentionNote(c)">{{ attentionNote(c) }}</td>
                  <td class="dk-attention__act">
                    <ReButton size="small" link icon="View" @click="viewContainer(c)">查看</ReButton>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </template>

    <!-- 容器页签 -->
    <template v-else-if="tab === 'containers'">
      <div class="dk-body">
        <div class="dk-pane dk-pane--list">
          <div class="dk-pane-head">
            <ReIcon name="Box" :size="14" />
            <b>容器</b>
            <span class="dk-pill">{{ filteredContainers.length }}/{{ containers.length }}</span>
            <span class="dk-spacer" />
            <ReButton layout="square" icon="Plus" tip="安装容器" :disabled="!hostId" @click="openInstall()">
              安装容器
            </ReButton>
            <ReButton layout="square" link icon="Refresh" tip="刷新容器列表" :loading="containersLoading" @click="loadContainers" />
          </div>

          <!-- 批量操作：列表非空即显示，保证「全选」从零选中态可达（dk-batch 靠 .on 类从底部浮出） -->
          <div v-if="filteredContainers.length || selectedIds.length" class="dk-batch on">
            <button type="button" class="dk-batch__sel" :disabled="batchRunning" @click="toggleSelectAll">
              {{ allVisibleSelected ? "取消全选" : "全选" }}
            </button>
            <span v-if="batchRunning" class="dk-batch__count">
              正在{{ batchProgress.label }} <b>{{ batchProgress.done }}</b> / {{ batchProgress.total }}…
            </span>
            <span v-else>已选 {{ selectedIds.length }} / {{ filteredContainers.length }}</span>
            <span class="dk-spacer" />
            <ReButton layout="square" :disabled="!hostId || batchRunning" @click="batchAction('start')">
              <ReIcon name="VideoPlay" :size="13" /> 批量启动
            </ReButton>
            <ReButton layout="square" :disabled="!hostId || batchRunning" @click="batchAction('restart')">
              <ReIcon name="RefreshRight" :size="13" /> 批量重启
            </ReButton>
            <ReButton layout="square" :disabled="!hostId || batchRunning" @click="batchAction('stop')" type="danger">
              <ReIcon name="VideoPause" :size="13" /> 批量停止
            </ReButton>
            <ReButton layout="square" :disabled="!hostId || batchRunning" type="danger" @click="batchAction('remove')">
              <ReIcon name="Delete" :size="13" /> 批量删除
            </ReButton>
          </div>

          <div class="dk-filter">
            <input v-model="keyword" class="dk-search" placeholder="搜索名称 / 镜像 / 端口" />
            <div class="dk-seg">
              <button type="button" :class="{ on: stateFilter === 'all' }" @click="stateFilter = 'all'">全部</button>
              <button type="button" :class="{ on: stateFilter === 'running' }" @click="stateFilter = 'running'">运行中</button>
              <button type="button" :class="{ on: stateFilter === 'paused' }" @click="stateFilter = 'paused'">已暂停</button>
              <button type="button" :class="{ on: stateFilter === 'restarting' }" @click="stateFilter = 'restarting'">重启中</button>
              <button type="button" :class="{ on: stateFilter === 'exited' }" @click="stateFilter = 'exited'">已退出</button>
              <button type="button" :class="{ on: stateFilter === 'unhealthy' }" @click="stateFilter = 'unhealthy'">不健康</button>
              <button type="button" :class="{ on: stateFilter === 'stopped' }" @click="stateFilter = 'stopped'">已停止</button>
            </div>
            <label class="dk-check">
              <input v-model="showAll" type="checkbox" />
              包含已停止（docker ps -a）
            </label>
          </div>

          <div class="dk-pane-body dk-pane-body--flush">
            <ReSkeleton v-if="containersLoading && !containers.length" :rows="4" animated loading class="dk-loading"/>
            <div v-else-if="containersError" class="dk-empty">
              <ReIcon name="Warning" :size="22" />
              <b>读取失败</b>
              <span>{{ containersError }}</span>
              <ReButton size="small" icon="Refresh" @click="loadContainers">重试</ReButton>
            </div>
            <div v-else-if="!filteredContainers.length" class="dk-empty">
              <ReIcon name="Box" :size="22" />
              <b>{{ containers.length ? "没有匹配的容器" : "还没有容器" }}</b>
              <span>{{ containers.length ? "调整关键字或状态筛选" : "点击右上角「安装容器」创建第一个容器" }}</span>
            </div>
            <ul v-else class="dk-items">
              <li
                v-for="c in filteredContainers"
                :key="c.id"
                class="dk-item"
                :class="{ on: selected?.id === c.id }"
                @click="openWorkspace(c)"
                @contextmenu.prevent="openMenu($event, c)"
              >
                <input
                  v-model="selectedIds"
                  type="checkbox"
                  class="dk-item__check"
                  :value="c.id"
                  @click.stop
                />
                <span class="dk-dot" :class="c.state === 'running' ? 'is-ok' : c.state === 'paused' ? 'is-warn' : 'is-off'" />
                <span class="dk-item-main">
                  <span class="dk-item-name" :title="c.name">{{ c.name }}</span>
                  <span class="dk-item-sub" :title="c.image">{{ c.image }}</span>
                  <span class="dk-item-sub dk-mono" :title="c.ports">{{ c.ports || "未映射端口" }}</span>
                </span>
                <span class="dk-item-meta">
                  <span class="dk-item-state" :class="c.state === 'running' ? 'is-ok' : ''">{{ c.state }}</span>
                  <span
                    v-if="healthOf(c)"
                    class="dk-item-state dk-health"
                    :class="healthOf(c) === 'unhealthy' ? 'is-bad' : healthOf(c) === 'starting' ? 'is-warn' : 'is-ok'"
                    :title="c.status"
                  >
                    {{ healthLabel(healthOf(c)) }}
                  </span>
                  <span class="dk-item-time" :title="c.status">{{ c.status || c.runningFor || "-" }}</span>
                </span>
              </li>
            </ul>
          </div>
        </div>

        <div class="dk-pane dk-pane--main">
          <ContainerWorkspace
            v-if="selected"
            ref="workspaceRef"
            v-model:tab="workspaceTab"
            :host-id="hostId"
            :container="selected"
            :mode="capability?.mode"
            @close="closeWorkspace"
            @refresh="loadContainers"
            @removed="closeWorkspace"
          />
          <div v-else class="dk-guide">
            <ReIcon name="Box" :size="26" />
            <b>选择左侧容器</b>
            <span>单击查看概览，右键可直达日志 / 终端 / 启停 / 删除</span>
          </div>
        </div>
      </div>
    </template>

    <!-- 镜像页签 -->
    <ImageWorkbench
      v-else-if="tab === 'images'"
      :host-id="hostId"
      @create="(image, registryId) => openInstall({ image, registryId })"
    />

    <!-- 网络页签 -->
    <div v-else-if="tab === 'networks'" class="dk-pane dk-pane--full">
      <div class="dk-pane-head">
        <ReIcon name="Share" :size="14" />
        <b>网络</b>
        <span class="dk-pill">{{ networks.length }}</span>
        <span class="dk-spacer" />
        <ReButton layout="square" icon="Plus" tip="创建网络（docker network create）" :disabled="!hostId" @click="netCreateOpen = true">
          创建网络
        </ReButton>
        <ReButton layout="square" link icon="Refresh" tip="刷新网络列表" :loading="networksLoading" @click="loadNetworks" />
      </div>
      <div class="dk-pane-body">
        <ReSkeleton v-if="networksLoading && !networks.length" :rows="4" animated loading class="dk-loading"/>
        <div v-else-if="!networks.length" class="dk-empty">
          <ReIcon name="Share" :size="22" />
          <b>没有自定义网络</b>
          <span>Docker 默认提供 bridge / host / none</span>
        </div>
        <ul v-else class="dk-lines">
          <li v-for="n in networks" :key="n.id || n.name">
            <ReIcon name="Share" :size="13" />
            <b>{{ n.name }}</b>
            <span class="dk-tag">{{ n.driver || "-" }}</span>
            <span v-if="n.scope" class="dk-tag">{{ n.scope }}</span>
            <span class="dk-spacer" />
            <span class="dk-hint dk-mono">{{ n.id?.slice(0, 12) }}</span>
            <ReButton
              v-if="!isBuiltinNetwork(n)"
              layout="square"
              link
              icon="Delete"
              type="danger"
              tip="删除网络（docker network rm）"
              :disabled="networkRemoving === n.id"
              :loading="networkRemoving === n.id"
              @click="doRemoveNetwork(n)"
            />
            <span v-else class="dk-hint" title="Docker 内置网络，不可删除">内置</span>
          </li>
        </ul>
      </div>
    </div>

    <!-- 卷页签 -->
    <div v-else-if="tab === 'volumes'" class="dk-pane dk-pane--full">
      <div class="dk-pane-head">
        <ReIcon name="Folder" :size="14" />
        <b>卷</b>
        <span class="dk-pill">{{ volumes.length }}</span>
        <span class="dk-spacer" />
        <ReButton layout="square" icon="Plus" tip="创建卷（docker volume create）" :disabled="!hostId" @click="volCreateOpen = true">
          创建卷
        </ReButton>
        <ReButton layout="square" link icon="Refresh" tip="刷新卷列表" :loading="volumesLoading" @click="loadVolumes" />
      </div>
      <div class="dk-pane-body">
        <ReSkeleton v-if="volumesLoading && !volumes.length" :rows="4" animated loading class="dk-loading"/>
        <div v-else-if="!volumes.length" class="dk-empty">
          <ReIcon name="Folder" :size="22" />
          <b>没有数据卷</b>
          <span>点右上角「创建卷」新建，或安装容器时填写「宿主:容器」挂载</span>
        </div>
        <ul v-else class="dk-lines">
          <li v-for="v in volumes" :key="v.name">
            <ReIcon name="Folder" :size="13" />
            <b>{{ v.name }}</b>
            <span class="dk-tag">{{ v.driver || "local" }}</span>
            <span class="dk-spacer" />
            <span class="dk-hint dk-mono dk-ellipsis" :title="v.mountpoint">{{ v.mountpoint || "-" }}</span>
            <ReButton
              layout="square"
              link
              icon="Delete"
              type="danger"
              tip="删除卷（docker volume rm）"
              :disabled="volumeRemoving === v.name"
              :loading="volumeRemoving === v.name"
              @click="doRemoveVolume(v)"
            />
          </li>
        </ul>
      </div>
    </div>

    <!-- 镜像库页签 -->
    <RegistryWorkbench v-else-if="tab === 'registries'" />

    <!-- 模板页签 -->
    <TemplateWorkbench v-else :host-id="hostId" @run="(tpl) => openInstall({ template: tpl })" />

    <!-- 容器右键菜单（fixed + Teleport，避免被 pane 的 overflow 裁掉） -->
    <Teleport to="body">
      <div
        v-if="menu.open && menu.container"
        class="dk-menu"
        :style="{ left: `${menu.x}px`, top: `${menu.y}px` }"
        @click.stop
      >
        <button type="button" @click="menuAction('start')" :disabled="isRunning(menu.container)">
          <ReIcon name="VideoPlay" :size="13" /> 启动
        </button>
        <button type="button" @click="menuAction('stop')" :disabled="!isRunning(menu.container)">
          <ReIcon name="VideoPause" :size="13" /> 停止
        </button>
        <button type="button" @click="menuAction('restart')" :disabled="!isRunning(menu.container)">
          <ReIcon name="RefreshRight" :size="13" /> 重启
        </button>
        <span class="dk-menu-sep" />
        <button type="button" @click="menuOpen('overview')">
          <ReIcon name="InfoFilled" :size="13" /> 概览
        </button>
        <button type="button" @click="menuOpen('logs')">
          <ReIcon name="Tickets" :size="13" /> 实时日志
        </button>
        <button type="button" @click="menuOpen('terminal')">
          <ReIcon name="Monitor" :size="13" /> 终端
        </button>
        <button type="button" @click="menuOpen('env')">
          <ReIcon name="Memo" :size="13" /> 环境变量
        </button>
        <button type="button" @click="menuOpen('mounts')">
          <ReIcon name="Folder" :size="13" /> 挂载
        </button>
        <span class="dk-menu-sep" />
        <button type="button" @click="menuCopy('name')">
          <ReIcon name="CopyDocument" :size="13" /> 复制容器名
        </button>
        <button type="button" @click="menuCopy('id')">
          <ReIcon name="DocumentCopy" :size="13" /> 复制容器 ID
        </button>
        <span class="dk-menu-sep" />
        <button type="button" class="is-danger" @click="menuAction('remove')">
          <ReIcon name="Delete" :size="13" /> 删除容器
        </button>
      </div>
    </Teleport>

    <!-- 创建网络 -->
    <div v-if="netCreateOpen" class="dk-mask" @click.self="!netCreateLoading && (netCreateOpen = false)">
      <div class="dk-modal" role="dialog" aria-modal="true">
        <div class="dk-modal-head">
          <ReIcon name="Share" :size="15" />
          <b>创建网络</b>
          <span class="dk-spacer" />
          <ReButton layout="square" link icon="Close" tip="关闭" :disabled="netCreateLoading" @click="netCreateOpen = false" />
        </div>

        <div class="dk-modal-body">
          <div class="dk-form">
            <label class="dk-field">
              <span>网络名称 <i>*</i></span>
              <input v-model="netCreateName" class="dk-input" placeholder="如 web" @keyup.enter="doCreateNetwork" />
            </label>
            <label class="dk-field">
              <span>驱动</span>
              <select v-model="netCreateDriver" class="dk-select">
                <option value="bridge">bridge</option>
                <option value="host">host</option>
                <option value="none">none</option>
                <option value="overlay">overlay（swarm）</option>
              </select>
            </label>
            <label class="dk-field">
              <span>参数 <em>一行一个 KEY=VALUE，如 subnet=172.20.0.0/16</em></span>
              <textarea
                v-model="netCreateOptions"
                class="dk-input dk-textarea"
                rows="3"
                placeholder="subnet=172.20.0.0/16&#10;com.docker.network.bridge.name=br-web"
              ></textarea>
            </label>
            <div v-if="netCreateError" class="dk-hint dk-hint--bad">{{ netCreateError }}</div>
          </div>
        </div>

        <div class="dk-modal-foot">
          <span class="dk-hint">创建过程走 SSE 实时回显</span>
          <span class="dk-spacer" />
          <ReButton :disabled="netCreateLoading" @click="netCreateOpen = false">取消</ReButton>
          <ReButton type="primary" icon="Plus" tip="创建网络" :loading="netCreateLoading" @click="doCreateNetwork">
            创建
          </ReButton>
        </div>
      </div>
    </div>

    <!-- 创建卷 -->
    <div v-if="volCreateOpen" class="dk-mask" @click.self="!volCreateLoading && (volCreateOpen = false)">
      <div class="dk-modal" role="dialog" aria-modal="true">
        <div class="dk-modal-head">
          <ReIcon name="Folder" :size="15" />
          <b>创建卷</b>
          <span class="dk-spacer" />
          <ReButton layout="square" link icon="Close" tip="关闭" :disabled="volCreateLoading" @click="volCreateOpen = false" />
        </div>

        <div class="dk-modal-body">
          <div class="dk-form">
            <label class="dk-field">
              <span>卷名称 <i>*</i></span>
              <input v-model="volCreateName" class="dk-input" placeholder="如 app-data" @keyup.enter="doCreateVolume" />
            </label>
            <label class="dk-field">
              <span>驱动</span>
              <select v-model="volCreateDriver" class="dk-select">
                <option value="local">local</option>
                <option value="nfs">nfs</option>
                <option value="tmpfs">tmpfs</option>
              </select>
            </label>
            <label class="dk-field">
              <span>参数 <em>一行一个 KEY=VALUE，如 label=keep</em></span>
              <textarea
                v-model="volCreateOptions"
                class="dk-input dk-textarea"
                rows="3"
                placeholder="label=keep&#10;type=tmpfs"
              ></textarea>
            </label>
            <div v-if="volCreateError" class="dk-hint dk-hint--bad">{{ volCreateError }}</div>
          </div>
        </div>

        <div class="dk-modal-foot">
          <span class="dk-hint">docker volume create</span>
          <span class="dk-spacer" />
          <ReButton :disabled="volCreateLoading" @click="volCreateOpen = false">取消</ReButton>
          <ReButton type="primary" icon="Plus" tip="创建卷" :loading="volCreateLoading" @click="doCreateVolume">
            创建
          </ReButton>
        </div>
      </div>
    </div>

    <!-- 安装容器 -->
    <InstallContainerDialog
      v-model="installOpen"
      :host-id="hostId"
      :host-name="currentHost ? hostLabel(currentHost) : undefined"
      :preset-image="installPreset.image"
      :preset-registry-id="installPreset.registryId"
      :preset-template="installPreset.template ?? null"
      @installed="
        () => {
          void loadContainers();
          tab = 'containers';
        }
      "
    />
  </div>
</template>
