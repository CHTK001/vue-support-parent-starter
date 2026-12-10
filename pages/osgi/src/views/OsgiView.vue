<!--
  OSGi 插件管理 —— 控制室（Control Room）。

  版式为三舱常驻操作台：左舱是框架体征（运行铭牌、体征仪表、桥接/验收
  开关、验收拒绝记录、运维开关与车辆段·部署目录），中舱是实时架构预览 +
  模块清单（搜索 / 状态筛选 / 排序 / 批量启停卸载 / 生命周期状态带 / 服务总线），
  右舱是实时操作日志流。三舱铺满一屏，任何信息都不用切页就能看到。

  本页没有传统页头：页面身份由左舱顶部的框架运行铭牌承担。

  能力与后端 /osgi/** 完全对齐，全部真实链路：清单、统计、快照、服务登记走
  GET 端点，安装 / 升级 / 启停 / 卸载 / 删除 / 下载走变更端点，无一处 mock。
  卸载与升级前做二次确认；删除 jar 前确认且仅在 bundle 已卸载时可用。

  颜色全部走 koi 设计令牌（@repo/theme tokens.css），明暗自动跟随；
  状态配色：ACTIVE=--status-success、STARTING=--status-warning、
  RESOLVED=--brand-500、STOPPING=--brand-400、INSTALLED=--metric-net、
  UNINSTALLED=--status-error。
-->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { ElDialog, ElDrawer, ElInput, ElOption, ElSelect, ElSwitch, ElTooltip } from "element-plus";
import {
  Delete,
  Download,
  Expand,
  Fold,
  Guide,
  Refresh,
  Search,
  Upload,
  UploadFilled,
  VideoPause,
  VideoPlay,
} from "@element-plus/icons-vue";
import { message, msgError, msgSuccess, useSocketService } from "@repo/core";
import { downloadCsv, downloadTextFile, fileTimestamp, usePersistentFilters } from "@repo/utils";
import ReButton from "@repo/ui/re-button";
import ReDialog from "@repo/ui/re-dialog";
import ReDrawer from "@repo/ui/re-drawer";
import ReErrorState from "@repo/ui/re-error-state";
import ReSkeleton from "@repo/ui/re-skeleton";
import ReTab from "@repo/ui/re-tab";
import ReTag from "@repo/ui/re-tag";
import { ReOption } from "@repo/ui/re-kit";
import OsgiArchGraph from "../components/OsgiArchGraph.vue";
import { stateColor, stateText } from "../utils/osgiState";
import {
  OsgiError,
  batchStartBundles,
  batchStopBundles,
  batchUninstallBundles,
  deleteJar,
  downloadBundle,
  downloadJarFile,
  getBundleDetail,
  getSnapshot,
  installBundle,
  installJarFromDeployDir,
  listActionStats,
  listBundles,
  listJars,
  listRecycleJars,
  listServices,
  listStats,
  listStatsHistory,
  purgeRecycleJar,
  refreshFramework,
  restoreRecycleJar,
  startBundle,
  stopBundle,
  uninstallBundle,
  updateBundle,
} from "../api/osgiApi";
import type {
  OsgiActionStatItem,
  OsgiBatchResult,
  OsgiBundle,
  OsgiBundleDetail,
  OsgiJar,
  OsgiLogEntry,
  OsgiRecycleItem,
  OsgiService,
  OsgiSnapshot,
  OsgiStatSamplePoint,
  OsgiStateEventPayload,
  OsgiStats,
} from "../types/osgi";

defineOptions({ name: "OsgiManage" });

/** 模块墙排序键：default = 后端返回序（bundleId 升序） */
type SortKey = "default" | "name" | "id" | "version" | "state";

/**
 * 页面筛选与视图偏好的持久化状态（复用 @repo/utils 的 usePersistentFilters）。
 *
 * <p>刷新或切走再回来，搜索词、状态筛选、车辆段筛选、日志筛选与排序都保持
 * 原样（localStorage 记忆）。不同步路由 query：本页嵌在宿主路由里，避免污染
 * 宿主 URL。</p>
 */
const { filters } = usePersistentFilters({
  key: "osgi.rack",
  defaults: {
    searchText: "",
    filterState: "all",
    trayFilter: "all" as "all" | "installed" | "only",
    traySearch: "",
    logAction: "all",
    logOnlyProblem: false,
    logOpen: false,
    rightTab: "log" as "log" | "services",
    archOpen: true,
    archHeight: 340,
    /** 顶部实时诊断统计：默认折叠，把高度让给架构图/模块清单 */
    focusOpen: false,
    installStart: true,
    sortKey: "default" as SortKey,
  },
});

/** 运行时插件清单 */
const rows = ref<OsgiBundle[]>([]);
const loading = ref(false);
/** 清单加载失败信息：非空且清单为空时显示失败态与重试入口 */
const loadError = ref("");
/** 正在执行变更的符号名集合：行级忙碌，不同模块的启停 / 升级互不阻塞 */
const busySet = ref(new Set<string>());
/** 全局忙碌（上传安装等无归属操作），期间禁用全部行操作 */
const globalBusy = ref(false);

/**
 * 某模块是否正在执行变更（或处于全局忙碌期）。
 *
 * @param symbolicName bundle 符号名
 * @return 忙碌返回 true
 */
function isBusy(symbolicName: string): boolean {
  return globalBusy.value || busySet.value.has(symbolicName);
}

/** Set 原地增删不触发视图，统一重建新集合 */
function beginBusy(symbolicName: string): void {
  busySet.value = new Set(busySet.value).add(symbolicName);
}

function endBusy(symbolicName: string): void {
  const next = new Set(busySet.value);
  next.delete(symbolicName);
  busySet.value = next;
}

/** 部署目录 jar 清单（含是否仍在框架中） */
const jars = ref<OsgiJar[]>([]);
/** 部署目录读取中 */
const jarLoading = ref(false);
/** 正在删除的文件名 */
const jarBusy = ref("");
/** 回收站清单（删除时移入部署目录 .recycle 的 jar） */
const recycleItems = ref<OsgiRecycleItem[]>([]);
/** 回收站弹窗是否打开 */
const recycleOpen = ref(false);
/** 回收站清单读取中 */
const recycleLoading = ref(false);
/** 回收站操作进行中的文件名（"" 空闲） */
const recycleBusy = ref("");
/** 车辆段筛选：all / installed（在框架中）/ only（仅文件） */
const trayFilter = computed({
  get: () => filters.trayFilter,
  set: value => {
    filters.trayFilter = value;
  },
});
/** 车辆段专用搜索：只过滤车辆段清单，不影响模块墙 */
const traySearch = computed({
  get: () => filters.traySearch,
  set: value => {
    filters.traySearch = value;
  },
});
/** 框架统计（遥测读数） */
const stats = ref<OsgiStats | null>(null);
/** 框架体征历史采样（时间升序），趋势图数据源；采样关闭或宿主刚重启时为空 */
const statHistory = ref<OsgiStatSamplePoint[]>([]);
/** 插件操作统计（按总次数降序），操作统计图数据源 */
const actionStats = ref<OsgiActionStatItem[]>([]);
/** 容器侧桥接快照（遥测读数） */
const snapshot = ref<OsgiSnapshot | null>(null);
/** 服务注册表（服务总线面板） */
const services = ref<OsgiService[]>([]);

type ReadKey = "bundles" | "jars" | "stats" | "snapshot" | "services" | "history" | "actions";
type ReadState = { loading: boolean; error: string; updatedAt: number };
const readStates = reactive<Record<ReadKey, ReadState>>({
  bundles: { loading: false, error: "", updatedAt: 0 },
  jars: { loading: false, error: "", updatedAt: 0 },
  stats: { loading: false, error: "", updatedAt: 0 },
  snapshot: { loading: false, error: "", updatedAt: 0 },
  services: { loading: false, error: "", updatedAt: 0 },
  history: { loading: false, error: "", updatedAt: 0 },
  actions: { loading: false, error: "", updatedAt: 0 },
});
/** 实时事件到达后，标记上次 HTTP 快照待对账。 */
const reconciliationPending = ref(false);
const readSequences: Record<ReadKey, number> = {
  bundles: 0,
  jars: 0,
  stats: 0,
  snapshot: 0,
  services: 0,
  history: 0,
  actions: 0,
};
/** Socket 状态事件版本：事件抵达后，所有在途读取必须放弃提交旧快照。 */
let stateEventVersion = 0;
const readEventVersions: Record<ReadKey, number> = {
  bundles: 0,
  jars: 0,
  stats: 0,
  snapshot: 0,
  services: 0,
  history: 0,
  actions: 0,
};
let viewActive = true;

function isCurrentRead(key: ReadKey, seq: number): boolean {
  return viewActive && seq === readSequences[key] && readEventVersions[key] === stateEventVersion;
}

/** 每个数据区各自记录成功时间；失败时保留最后一份成功数据。 */
function beginRead(key: ReadKey): number {
  const seq = ++readSequences[key];
  readEventVersions[key] = stateEventVersion;
  readStates[key].loading = true;
  return seq;
}

function completeRead(key: ReadKey, seq: number): boolean {
  if (!isCurrentRead(key, seq)) return false;
  readStates[key].loading = false;
  readStates[key].error = "";
  readStates[key].updatedAt = Date.now();
  return true;
}

function failRead(key: ReadKey, seq: number, error: unknown): boolean {
  if (!isCurrentRead(key, seq)) return false;
  readStates[key].loading = false;
  readStates[key].error = errText(error);
  return true;
}

/** 过期响应也结束自己的忙碌状态，但不得清除后来请求的 loading。 */
function finishRead(key: ReadKey, seq: number): void {
  if (viewActive && seq === readSequences[key]) readStates[key].loading = false;
  resumePendingReconciliation();
}

function readStateText(key: ReadKey): string {
  const state = readStates[key];
  if (state.updatedAt > 0) {
    const prefix = reconciliationPending.value
      ? "实时事件待对账 · "
      : state.loading
        ? "更新中 · "
        : state.error
          ? "更新失败 · "
          : "数据";
    return `${prefix}显示截至 ${formatTime(state.updatedAt)}`;
  }
  if (state.loading) return "正在读取真实数据…";
  return "尚无成功读取的数据";
}

const hasPendingRead = computed(() => Object.values(readStates).some(state => state.loading));

const bundlesReady = computed(() => readStates.bundles.updatedAt > 0);
const jarsReady = computed(() => readStates.jars.updatedAt > 0);
const statsReady = computed(() => readStates.stats.updatedAt > 0);
const snapshotReady = computed(() => readStates.snapshot.updatedAt > 0);
const servicesReady = computed(() => readStates.services.updatedAt > 0);
const historyReady = computed(() => readStates.history.updatedAt > 0);
const actionsReady = computed(() => readStates.actions.updatedAt > 0);
const readLabels: Record<ReadKey, string> = {
  bundles: "模块清单", jars: "部署目录", stats: "框架体征", snapshot: "桥接快照",
  services: "服务登记", history: "体征趋势", actions: "操作统计",
};

function readErrorDescription(key: ReadKey): string {
  return `${readStates[key].error} · ${readStateText(key)}`;
}

/** 架构预览只聚合自身所需的三类读取失败；其余观测区独立显示。 */
const archError = computed(() =>
  (["bundles", "services", "snapshot"] as ReadKey[])
    .map(key => readStates[key].error && `${readLabels[key]}：${readStates[key].error}`)
    .filter(Boolean)
    .join("；"),
);
const archUpdatedAt = computed(() => {
  const times = (["bundles", "services", "snapshot"] as ReadKey[])
    .map(key => readStates[key].updatedAt)
    .filter(timestamp => timestamp > 0);
  return times.length ? Math.min(...times) : 0;
});
const archRetrying = computed(() =>
  readStates.bundles.loading || readStates.services.loading || readStates.snapshot.loading,
);
const archReady = computed(() => bundlesReady.value && servicesReady.value && snapshotReady.value);
const serviceRegistrationCount = computed<number | null>(() =>
  servicesReady.value ? serviceRows.value.length : null,
);

function retryArchitecture(): void {
  void Promise.all([reload(), loadServicesState(), loadReadResource("snapshot", getSnapshot, value => {
    snapshot.value = value ?? null;
  })]);
}

const frameworkStatusText = computed(() => {
  if (!snapshotReady.value) return "OSGi 框架状态未知";
  if (snapshot.value?.frameworkActive === false) return "OSGi 框架未活跃";
  if (snapshot.value?.frameworkActive === true) return "OSGi 框架运行中";
  return "OSGi 框架状态未知";
});

const frameworkLedColor = computed(() => {
  if (!snapshotReady.value || snapshot.value?.frameworkActive === undefined) return "var(--text-tertiary)";
  return snapshot.value.frameworkActive ? "var(--status-success)" : "var(--status-error)";
});

const frameworkVersionText = computed(() => {
  const version = framework.value?.version || snapshot.value?.frameworkVersion || stats.value?.frameworkVersion;
  return version ? `v${version}` : "v—";
});

const bridgeStatusText = computed(() => {
  if (!snapshotReady.value) return "未知";
  if (snapshot.value?.bridgeAvailable === true) return "可用";
  if (snapshot.value?.bridgeAvailable === false) return "未装配";
  return "未知";
});

const acceptanceStatusText = computed(() => {
  if (!snapshotReady.value) return "未知";
  if (snapshot.value?.acceptanceEnabled === true) return "开启";
  if (snapshot.value?.acceptanceEnabled === false) return "关闭";
  return "未知";
});

const lifecycleInvalidationText = computed(() => {
  if (!snapshotReady.value) return "未知";
  if (snapshot.value?.invalidateOnBundleLifecycle === true) return "开";
  if (snapshot.value?.invalidateOnBundleLifecycle === false) return "关";
  return "未知";
});

/** 各观测区就地重试，不用整页遮罩阻断其它已成功区域。 */
function retryRead(key: ReadKey): void {
  switch (key) {
    case "bundles":
      void reload();
      break;
    case "jars":
      void reloadJars();
      break;
    case "stats":
      void loadReadResource("stats", listStats, value => { stats.value = value ?? null; });
      break;
    case "snapshot":
      void loadReadResource("snapshot", getSnapshot, value => { snapshot.value = value ?? null; });
      break;
    case "services":
      void loadServicesState();
      break;
    case "history":
      void loadReadResource("history", listStatsHistory, value => { statHistory.value = value ?? []; });
      break;
    case "actions":
      void loadReadResource("actions", listActionStats, value => { actionStats.value = value ?? []; });
      break;
  }
}

/** 搜索关键字（符号名 / ID / 文件名 模糊匹配，纯前端展示过滤） */
const searchText = computed({
  get: () => filters.searchText,
  set: value => {
    filters.searchText = value;
  },
});
/** 搜索输入框绑定值：经 200ms 防抖后同步到 searchText，避免逐字符触发过滤 */
const searchInput = ref(filters.searchText);
let searchTimer: number | undefined;
/** 状态筛选键：all / ACTIVE / RESOLVED / transition / stopped */
const filterState = computed({
  get: () => filters.filterState,
  set: value => {
    filters.filterState = value;
  },
});
/** 模块墙排序键 */
const sortKey = computed({
  get: () => filters.sortKey,
  set: value => {
    filters.sortKey = value;
  },
});
/** 上传 / 拖拽安装后是否立即启动（false = 先装好、择机手动启动） */
const installStart = computed({
  get: () => filters.installStart,
  set: value => {
    filters.installStart = value;
  },
});
/** 详情抽屉：当前查看的模块符号名 */
const inspectName = ref("");
/** 详情抽屉是否打开 */
const inspectOpen = ref(false);
/** 开发说明抽屉是否打开 */
const guideOpen = ref(false);
/** 示例插件下载地址：随前端静态资源分发，下载后可直接「上传安装」 */
const demoJarHref = `${import.meta.env.BASE_URL}demo/demo.jar`;
/** 详情读取中 */
const inspectLoading = ref(false);
/** 详情读取失败；切换目标或关闭抽屉时立即失效旧请求 */
const inspectError = ref("");
let inspectReadSeq = 0;
/** bundle 详情（基本信息 + Manifest 头 + 已注册服务类型） */
const inspectDetail = ref<OsgiBundleDetail | null>(null);
const inspectUpdatedAt = ref(0);
const inspectNeedsReconcile = ref(false);
const inspectReadNote = computed(() => {
  if (!inspectUpdatedAt.value) return inspectLoading.value ? "正在读取模块详情…" : "尚无成功读取的详情";
  const prefix = inspectNeedsReconcile.value
    ? "实时事件待对账 · "
    : inspectLoading.value
      ? "更新中 · "
      : inspectError.value
        ? "更新失败 · "
        : "";
  return `${prefix}详情截至 ${formatTime(inspectUpdatedAt.value)}`;
});
let inspectDataTarget = "";
watch(inspectOpen, open => {
  if (!open) {
    inspectReadSeq += 1;
    inspectLoading.value = false;
  }
}, { flush: "sync" });
/** 拖拽悬停于上传坞时点亮（通电反馈） */
const dockHot = ref(false);

const installInput = ref<HTMLInputElement | null>(null);
const upgradeInput = ref<HTMLInputElement | null>(null);
const upgradeTarget = ref("");
/** 上传进度（0~100；null = 当前没有进行中的 jar 上传） */
const uploadPercent = ref<number | null>(null);
/** 正在上传的文件名（进度条文案用） */
const uploadingName = ref("");
/** 进度条绑定值（el-progress 不接受 null，空档期回 0） */
const uploadPercentSafe = computed(() => uploadPercent.value ?? 0);
/** 进度条文案：上传中 / 传毕转「安装中」（安装与启动耗时不含在上传进度里） */
const uploadProgressLabel = computed(() =>
  uploadPercentSafe.value >= 100 ? `已上传 ${uploadingName.value}，正在安装…` : `正在上传 ${uploadingName.value}`,
);

/** 每 30s 自动刷新开关，默认关，避免端点未开启时反复报错 */
const autoRefresh = ref(false);
/** 管理端点不可用（404/405）的持久警示；任一清单请求成功后解除 */
const endpointDown = ref(false);
/** 验收拒绝明细面板是否展开 */
const rejectOpen = ref(false);

/** 实时日志面板是否展开（默认折叠，状态持久化） */
const logOpen = computed({
  get: () => filters.logOpen,
  set: value => {
    filters.logOpen = value;
  },
});
/** 实时日志条目（最新的在末尾） */
const logs = ref<OsgiLogEntry[]>([]);
/** 日志条数上限：面板是「正在发生什么」的窗口，不是审计库 */
const LOG_LIMIT = 200;
/** 是否已接入 socket 通道（接入前日志区显示提示，避免误以为是后端没推） */
const logChannelReady = ref(false);
/** 日志滚动容器 */
const logBox = ref<HTMLElement | null>(null);
/** 日志搜索框引用：`/` 快捷键聚焦用（只依赖 focus 能力） */
const logSearchInput = ref<{ focus: () => void } | null>(null);
/** 日志自动跟随：用户上翻查看历史时暂停滚底，回底后恢复 */
const logFollow = ref(true);
/** 暂停跟随期间积压的新日志条数（浮层提示用） */
const logUnseen = ref(0);
/** 只保留失败与警告 */
const logOnlyProblem = computed({
  get: () => filters.logOnlyProblem,
  set: value => {
    filters.logOnlyProblem = value;
  },
});
/** 日志操作类型筛选：all = 全部操作 */
const logAction = computed({
  get: () => filters.logAction,
  set: value => {
    filters.logAction = value;
  },
});
/** 日志模块筛选：all = 全部模块（按符号名过滤实时日志） */
const logModule = ref("all");
/** 日志级别筛选：all = 全部级别 */
const logLevel = ref("all");
/** 日志关键字过滤：匹配模块名与消息内容 */
const logSearch = ref("");
/** 日志通道连接状态镜像（socket.connected；null = 未接入通道） */
const logChannelConnected = ref<boolean | null>(null);
/** 断线镜像 watch 句柄：bindLogChannel 在组件作用域外建 watch，卸载时须手动停止 */
let stopConnectedWatch: (() => void) | undefined;
/** 日志舱根元素：失败角标联动时滚动定位用 */
const logSection = ref<HTMLElement | null>(null);

/**
 * 失败角标 → 日志舱联动：日志筛选切到该模块并滚动到日志舱。
 *
 * <p>同时清掉操作类型与「仅异常」过滤，避免既有筛选项把该模块的失败记录藏住，
 * 联动过去却看不到想看的东西。</p>
 *
 * @param symbolicName 模块符号名
 */
function focusModuleLogs(symbolicName: string): void {
  logAction.value = "all";
  logModule.value = symbolicName;
  logOnlyProblem.value = false;
  // 联动的前提是日志舱可见：折叠态先展开，再滚动过去
  logOpen.value = true;
  void nextTick(() => {
    logSection.value?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });
}
/** 每次新日志 +1，用于重触发电平表 / 磁带机动画（新事件 = 电平跳动） */
const logPulse = ref(0);

let unsubscribeLog: (() => void) | undefined;
/** bundle 状态推送退订函数（socket 断开重连由服务自动恢复，这里只存退订句柄） */
let unsubscribeState: (() => void) | undefined;

/** 过滤后的日志（级别 + 异常开关 + 操作类型 + 模块 + 关键字） */
const visibleLogs = computed(() => {
  const keyword = logSearch.value.trim().toLowerCase();
  return logs.value.filter(
    item =>
      (logLevel.value === "all" || item.level === logLevel.value) &&
      (!logOnlyProblem.value || item.level === "ERROR" || item.level === "WARN") &&
      (logAction.value === "all" || item.action === logAction.value) &&
      (logModule.value === "all" || item.symbolicName === logModule.value) &&
      (!keyword ||
        `${item.symbolicName ? `${item.symbolicName} → ` : ""}${item.message}`.toLowerCase().includes(keyword)),
  );
});

/** 失败 / 警告条数（面板折叠时也能看到异常） */
const problemCount = computed(
  () => logs.value.filter(item => item.level === "ERROR" || item.level === "WARN").length,
);

/** 日志中出现过的操作类型（按首次出现顺序，供操作筛选下拉） */
const logActions = computed(() => {
  const seen: string[] = [];
  for (const item of logs.value) {
    if (!seen.includes(item.action)) {
      seen.push(item.action);
    }
  }
  return seen;
});

/** 日志中出现过的模块符号名（按首次出现顺序，供模块筛选下拉） */
const logModules = computed(() => {
  const seen: string[] = [];
  for (const item of logs.value) {
    if (item.symbolicName && !seen.includes(item.symbolicName)) {
      seen.push(item.symbolicName);
    }
  }
  return seen;
});

/** 本会话观测到启动失败的符号名（实时日志 failure 事件），用于模块角标 */
const failedStarts = computed(() => {
  const names = new Set<string>();
  for (const item of logs.value) {
    if (item.action === "start" && item.status === "failure" && item.symbolicName) {
      names.add(item.symbolicName);
    }
  }
  return names;
});

/**
 * 取某模块本会话最近一次启动失败的原因（实时日志 start/failure 事件）。
 *
 * @param symbolicName bundle 符号名
 * @return 失败原因；无记录返回空串
 */
function lastFailureReason(symbolicName: string): string {
  for (let i = logs.value.length - 1; i >= 0; i--) {
    const item = logs.value[i];
    if (item.symbolicName === symbolicName && item.action === "start" && item.status === "failure") {
      return item.message || "后端未返回失败原因";
    }
  }
  return "";
}

/** 验收拒绝记录条数（0 = 无拒绝） */
const rejectedCount = computed<number | undefined>(() => {
  if (!snapshotReady.value) return undefined;
  const rejected = snapshot.value?.rejected;
  return rejected ? Object.keys(rejected).length : undefined;
});

/** 验收拒绝明细文本（格式化 JSON，展开面板阅读用） */
const rejectedText = computed(() => {
  const rejected = snapshot.value?.rejected;
  return rejected && Object.keys(rejected).length ? JSON.stringify(rejected, null, 2) : "{}";
});

/** 自动刷新档位（秒），配合 autoRefresh 开关使用 */
const refreshInterval = ref(30);
/** 自动刷新档位选项 */
const REFRESH_OPTIONS = [15, 30, 60];
/** 最近一次完成刷新的时间（毫秒），0 = 尚未刷新 */
const lastRefreshAt = ref(0);
/** 页面是否处于后台（visibilitychange），后台时暂停自动刷新轮询 */
const pageHidden = ref(document.visibilityState === "hidden");
/** 框架 Refresh 执行中 */
const refreshing = ref(false);

/** 框架系统 bundle（bundleId === 0）：不可停止/卸载/升级，界面上只展示 */
const framework = computed(() => rows.value.find(row => row.bundleId === 0));

/**
 * 顶部遥测读数：全部来自真实端点，取不到就显示 —，不用前端兜底编造。
 */
const chips = computed(() => {
  return [
    { label: "framework", value: frameworkVersionText.value },
    { label: "bundles", value: String(stats.value?.totalBundles ?? (readStates.bundles.updatedAt ? rows.value.length : "—")) },
    { label: "serviceRefs", value: String(stats.value?.heldServiceReferences ?? "—") },
    { label: "definitions", value: String(snapshot.value?.definitionCount ?? "—") },
    { label: "jars", value: String(readStates.jars.updatedAt ? jars.value.length : "—") },
    { label: "autoStartFailures", value: String(stats.value?.autoStartFailures ?? "—") },
    { label: "bridge", value: bridgeStatusText.value },
    { label: "acceptance", value: acceptanceStatusText.value },
    { label: "rejected", value: rejectedCount.value === undefined ? "—" : String(rejectedCount.value) },
  ];
});

/** 排序钮组选项（控制室中舱工具条；方向由排序器固定，不另设箭头） */
const SORT_OPTIONS: Array<{ key: SortKey; label: string }> = [
  { key: "default", label: "默认" },
  { key: "name", label: "名称" },
  { key: "id", label: "ID" },
  { key: "version", label: "版本" },
  { key: "state", label: "状态" },
];

/** 生命周期状态带（中舱底部）：按固定顺序给出各状态计数，只保留非零段 */
const stateStrip = computed(() =>
  (["ACTIVE", "STARTING", "STOPPING", "RESOLVED", "INSTALLED", "UNINSTALLED"] as const)
    .map(state => ({ state, count: rows.value.filter(row => row.state === state).length }))
    .filter(item => item.count > 0),
);

/**
 * 状态带段 → 页面状态筛选键。状态带按 6 种生命周期着色，比筛选档更细：
 * STARTING/STOPPING 同属「启动中」档，INSTALLED/UNINSTALLED 同属「已停止」档。
 *
 * @param state 生命周期状态
 * @return 筛选键
 */
function stripFilterKey(state: string): string {
  if (state === "STARTING" || state === "STOPPING") {
    return "transition";
  }
  if (state === "INSTALLED" || state === "UNINSTALLED") {
    return "stopped";
  }
  return state;
}

/**
 * 点击状态带段筛选：已选中当前档则回到全部，否则切到对应状态档。
 *
 * @param state 生命周期状态
 */
function pickStrip(state: string): void {
  const key = stripFilterKey(state);
  filterState.value = filterState.value === key ? "all" : key;
}

/**
 * 左舱框架体征仪表：bundle 总数 / 持有服务引用 / 桥接定义 / 自动启动失败。
 *
 * <p>比率一律按真实数据计算（引用与定义相对 bundle 总数、失败相对总数），
 * 不用摆拍常数；取不到的统计保留未知，不用 0 冒充真实读数。</p>
 */
const meters = computed(() => {
  const total = stats.value?.totalBundles;
  const refs = stats.value?.heldServiceReferences;
  const defs = snapshot.value?.definitionCount;
  const fail = stats.value?.autoStartFailures;
  return [
    { key: "bundles", label: "Bundle 总数", value: total ?? "—", ratio: total === undefined ? null : 1 },
    { key: "refs", label: "持有服务引用", value: refs ?? "—", ratio: refs === undefined || total === undefined ? null : Math.min(1, refs / Math.max(1, total)) },
    { key: "defs", label: "桥接定义", value: defs ?? "—", ratio: defs === undefined || total === undefined ? null : Math.min(1, defs / Math.max(1, total)) },
    { key: "fail", label: "自动启动失败", value: fail ?? "—", ratio: fail === undefined || total === undefined ? null : fail / Math.max(1, total) },
  ];
});

/** 趋势图视口宽高（SVG 用户单位，组件随容器宽度等比缩放） */
const TREND_W = 320;
const TREND_H = 96;

/**
 * 体征趋势折线数据：把采样历史归一化到 SVG 视口坐标。
 *
 * <p>至少 1 个采样点即可绘制；单点画在水平中线。y 轴上限取历史内
 * bundle 总数峰值（至少为 1），避免空数据除零；坐标保留 1 位小数，
 * 减少无意义的路径长度。</p>
 */
const trendSeries = computed(() => {
  const pts = statHistory.value;
  if (pts.length === 0) {
    return null;
  }
  const maxY = Math.max(1, ...pts.map(p => p.totalBundles));
  const n = pts.length;
  const xAt = (i: number) => (n === 1 ? TREND_W / 2 : (i / (n - 1)) * TREND_W);
  const yAt = (v: number) => TREND_H - 4 - (Math.max(0, v) / maxY) * (TREND_H - 10);
  const line = (pick: (p: OsgiStatSamplePoint) => number) =>
    pts.map((p, i) => `${xAt(i).toFixed(1)},${yAt(pick(p)).toFixed(1)}`).join(" ");
  const totalPts = line(p => p.totalBundles);
  const first = pts[0];
  const last = pts[n - 1];
  return {
    totalPts,
    activePts: line(p => p.activeBundles),
    areaPts: `0,${TREND_H} ${totalPts} ${TREND_W},${TREND_H}`,
    maxY,
    single: n === 1,
    lastX: xAt(n - 1).toFixed(1),
    lastTotalY: yAt(last.totalBundles).toFixed(1),
    lastActiveY: yAt(last.activeBundles).toFixed(1),
    spanMinutes: Math.max(1, Math.round((last.timestamp - first.timestamp) / 60000)),
    lastTime: formatTime(last.timestamp),
  };
});

/** 操作统计条形数据：按总次数归一化为条宽百分比 */
const actionBars = computed(() => {
  const max = Math.max(1, ...actionStats.value.map(a => a.total));
  return actionStats.value.map(a => ({
    ...a,
    percent: Math.round((a.total / max) * 100),
  }));
});

/** 右舱标签页：操作日志 / 服务总线（服务总线已从中间底部移入右舱） */
const rightTab = computed({
  get: () => filters.rightTab,
  set: value => {
    filters.rightTab = value;
  },
});
/** 右舱标签项（带条数徽标，空值不显示） */
const rightTabs = computed(() => [
  { name: "log", label: "操作日志", badge: visibleLogs.value.length || null },
  { name: "services", label: "服务总线", badge: serviceRegistrationCount.value ?? null },
]);

/**
 * 顶部「实时诊断」统计区展开开关。
 *
 * <p>默认折叠：模块档案 / 服务映射 / 桥接 / 异常四个统计卡占掉首屏一大块高度，
 * 而日常操作主要在架构图与模块清单上。折叠后只留一行关键读数，
 * 需要看全指标时再展开。</p>
 */
const focusOpen = computed({
  get: () => filters.focusOpen,
  set: value => {
    filters.focusOpen = value;
  },
});

/** 架构预览展开开关（中舱诊断头下方） */
const archOpen = computed({  get: () => filters.archOpen,
  set: value => {
    filters.archOpen = value;
  },
});

/** 架构预览高度下限 / 上限 / 默认值（px，可拖拽调整并持久化） */
const ARCH_HEIGHT_MIN = 180;
const ARCH_HEIGHT_MAX = 560;
const ARCH_HEIGHT_DEFAULT = 340;
/** 架构预览高度 */
const archHeight = computed({
  get: () => filters.archHeight,
  set: value => {
    filters.archHeight = Math.min(ARCH_HEIGHT_MAX, Math.max(ARCH_HEIGHT_MIN, Math.round(value)));
  },
});

/** 架构预览拖拽起点（null = 未在拖拽） */
let archDragStart: { y: number; height: number } | null = null;

/**
 * 架构预览分隔条按下：分隔条在画布下方，向下拖增大高度。
 *
 * @param event 指针事件
 */
function onArchResizeStart(event: PointerEvent): void {
  if (!archOpen.value) {
    return;
  }
  event.preventDefault();
  archDragStart = { y: event.clientY, height: archHeight.value };
  window.addEventListener("pointermove", onArchResizeMove);
  window.addEventListener("pointerup", onArchResizeEnd);
  window.addEventListener("pointercancel", onArchResizeEnd);
}

/** 拖拽中：向下为正 */
function onArchResizeMove(event: PointerEvent): void {
  if (!archDragStart) {
    return;
  }
  archHeight.value = archDragStart.height + (event.clientY - archDragStart.y);
}

/** 拖拽结束：摘掉 window 级监听 */
function onArchResizeEnd(): void {
  archDragStart = null;
  window.removeEventListener("pointermove", onArchResizeMove);
  window.removeEventListener("pointerup", onArchResizeEnd);
  window.removeEventListener("pointercancel", onArchResizeEnd);
}

/** 双击分隔条：架构预览高度复位 */
function resetArchHeight(): void {
  archHeight.value = ARCH_HEIGHT_DEFAULT;
}

/** 折叠 / 展开架构预览；收起时先结束可能仍在进行的拖拽 */
function toggleArch(): void {
  if (archOpen.value) {
    onArchResizeEnd();
  }
  archOpen.value = !archOpen.value;
}

/** 非系统 bundle 数量（架构预览与面板头共用） */
const archBundleCount = computed(() =>
  bundlesReady.value ? rows.value.filter(row => row.bundleId !== 0).length : null,
);

/** 服务接口类型数 */
const archServiceTypeCount = computed(() =>
  servicesReady.value ? new Set(services.value.map(svc => svc.type)).size : null,
);

/**
 * 架构图点击模块：按符号名打开现有模块档案抽屉。
 *
 * @param symbolicName bundle 符号名
 */
function openBundleByName(symbolicName: string): void {
  const row = rows.value.find(item => item.symbolicName === symbolicName);
  if (row) {
    openInspect(row);
  }
}

/**
 * 架构图点击服务接口：展开服务总线并定位到该类型的首条登记。
 *
 * @param type 服务接口全名
 */
function focusServiceType(type: string): void {
  servicesOpen.value = true;
  const target = services.value.find(svc => svc.type === type);
  serviceOpenId.value = target?.osgiServiceId ?? null;
  if (target) {
    nextTick(() => {
      document
        .querySelector(`[data-osgi-svc="${target.osgiServiceId}"]`)
        ?.scrollIntoView({ block: "nearest" });
    });
  }
}

/** 筛选项定义（V02 线路徽章） */
const lineFilters: Array<{ key: string; label: string }> = [
  { key: "all", label: "全部" },
  { key: "ACTIVE", label: "运行中" },
  { key: "RESOLVED", label: "已解析" },
  { key: "transition", label: "启动中" },
  { key: "stopped", label: "已停止" },
];

/** 排序器：default 保持后端返回序；状态按电平高 → 低（运行中在前），同电平按 ID */
const sorters: Record<Exclude<SortKey, "default">, (a: OsgiBundle, b: OsgiBundle) => number> = {
  name: (a, b) => a.symbolicName.localeCompare(b.symbolicName),
  id: (a, b) => a.bundleId - b.bundleId,
  version: (a, b) => a.version.localeCompare(b.version, undefined, { numeric: true }),
  state: (a, b) => stateLevel(b.state) - stateLevel(a.state) || a.bundleId - b.bundleId,
};

/** 搜索 + 状态筛选 + 排序后的模块清单 */
const filteredRows = computed(() => {
  const kw = searchText.value.trim().toLowerCase();
  const list = rows.value.filter(row => {
    if (!matchFilter(row)) {
      return false;
    }
    if (kw) {
      const hit = row.symbolicName.toLowerCase().includes(kw) || String(row.bundleId).includes(kw);
      if (!hit) {
        return false;
      }
    }
    return true;
  });
  if (sortKey.value === "default") {
    return list;
  }
  return [...list].sort(sorters[sortKey.value]);
});

/** 车辆段筛选结果（按车辆段专用搜索词 + 在架状态过滤） */
const filteredJars = computed(() => {
  const kw = traySearch.value.trim().toLowerCase();
  return jars.value.filter(jar => {
    if (trayFilter.value === "installed" && !jar.installed) {
      return false;
    }
    if (trayFilter.value === "only" && jar.installed) {
      return false;
    }
    if (kw && !jar.fileName.toLowerCase().includes(kw) && !(jar.symbolicName ?? "").toLowerCase().includes(kw)) {
      return false;
    }
    return true;
  });
});

/** 当前框架中的符号名集合：判断车辆段文件是否还有活的对应插件 */
const liveBundleNames = computed(() => new Set(rows.value.map(row => row.symbolicName)));

/**
 * 车辆段文件的异常标记。
 *
 * <p>三类值得用户注意的文件：</p>
 * <ul>
 *   <li>清单失配：框架声称已安装，但 bundle 清单里找不到对应符号名；</li>
 *   <li>无法识别：文件读不出符号名，永远不可能被装进框架（孤儿文件）；</li>
 *   <li>重名副本：同符号名插件已在框架中，这是多余的旧版本文件。</li>
 * </ul>
 *
 * @param jar 车辆段文件
 * @return 标记文本与语气；正常文件返回 null
 */
function jarFlag(jar: OsgiJar): { text: string; tone: "warning" | "danger" | "info"; tip: string } | null {
  if (jar.installed && (!jar.symbolicName || !liveBundleNames.value.has(jar.symbolicName))) {
    return {
      text: "清单失配",
      tone: "warning",
      tip: "框架报告该文件已安装，但 bundle 清单中找不到对应符号名，请刷新或核对框架状态",
    };
  }
  if (!jar.installed && !jar.symbolicName) {
    return {
      text: "无法识别",
      tone: "danger",
      tip: "该文件读不出符号名（可能不是 OSGi bundle 或已损坏），不会被框架加载",
    };
  }
  if (!jar.installed && jar.symbolicName && liveBundleNames.value.has(jar.symbolicName)) {
    return {
      text: "重名副本",
      tone: "info",
      tip: `同名插件 ${jar.symbolicName} 已在框架中，这是多余的旧版本文件，确认后可删除`,
    };
  }
  return null;
}

/** 正在安装的部署目录文件名（"" 空闲） */
const installingJar = ref("");

/**
 * 把部署目录里已有的 jar 直接装进框架。
 *
 * <p>覆盖「从回收站恢复」「卸载后残留」「手工放进目录」三类文件：这些文件已经在
 * 部署目录里，再让用户从本机选一次是多余操作。安装后按「安装后立即启动」开关决定
 * 是否启动，并整体刷新清单。</p>
 *
 * @param jar 部署目录文件
 */
async function installJar(jar: OsgiJar): Promise<void> {
  if (installingJar.value) {
    return;
  }
  installingJar.value = jar.fileName;
  try {
    const bundle = await installJarFromDeployDir(jar.fileName, installStart.value);
    msgSuccess(
      `已安装${installStart.value ? "并启动" : ""} ${bundle.symbolicName}:${bundle.version}`,
    );
    await reloadAll();
  } catch (error) {
    msgError(errText(error));
  } finally {
    installingJar.value = "";
  }
}

/**
 * 服务登记视图：标注每条服务是否为「同类型中 ranking 最高」的当前生效项。
 *
 * <p>后端按 ranking 降序返回；同类型第一条即生效服务，页面用徽标把这个
 * 语义显式表达出来，而不是让用户从一列同类型登记里猜。</p>
 */
const serviceRows = computed(() => {
  const bestByType = new Map<string, number>();
  for (const svc of services.value) {
    const best = bestByType.get(svc.type);
    if (best === undefined || svc.ranking > best) {
      bestByType.set(svc.type, svc.ranking);
    }
  }
  const markedTypes = new Set<string>();
  return services.value.map(svc => {
    const effective = bestByType.get(svc.type) === svc.ranking && !markedTypes.has(svc.type);
    if (effective) {
      markedTypes.add(svc.type);
    }
    return { svc, effective };
  });
});

/** 服务总线搜索词（匹配接口全名、实现类、PID） */
const serviceSearch = ref("");
/** 服务总线按包分组：接口一多必须分组才能定位 */
const serviceGrouped = computed(() => {
  const kw = serviceSearch.value.trim().toLowerCase();
  const hit = kw
    ? serviceRows.value.filter(
        ({ svc }) =>
          svc.type.toLowerCase().includes(kw) ||
          (svc.implClass ?? "").toLowerCase().includes(kw) ||
          (svc.pid ?? "").toLowerCase().includes(kw),
      )
    : serviceRows.value;
  const map = new Map<string, typeof hit>();
  for (const row of hit) {
    const idx = row.svc.type.lastIndexOf(".");
    const pkg = idx > 0 ? row.svc.type.slice(0, idx) : "（默认包）";
    const list = map.get(pkg);
    if (list) list.push(row);
    else map.set(pkg, [row]);
  }
  return [...map.entries()]
    .map(([pkg, rows]) => ({ pkg, rows }))
    .sort((a, b) => b.rows.length - a.rows.length || a.pkg.localeCompare(b.pkg));
});

/**
 * 复制服务接口全名到剪贴板（排查时高频动作）。
 *
 * @param type 接口 FQN
 */
async function copyServiceType(type: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(type);
    msgSuccess("已复制接口全名");
    return;
  } catch {
    // 退回隐藏 textarea
  }
  const helper = document.createElement("textarea");
  helper.value = type;
  helper.style.position = "fixed";
  helper.style.opacity = "0";
  document.body.appendChild(helper);
  helper.select();
  try {
    document.execCommand("copy") ? msgSuccess("已复制接口全名") : msgError("复制失败，请手动选择");
  } catch {
    msgError("复制失败，请手动选择");
  } finally {
    helper.remove();
  }
}

/** 当前展开详情的服务 ID（服务总线接驳线点击展开） */
const serviceOpenId = ref<number | null>(null);

/**
 * 展开 / 收起服务登记详情（实现类、ranking、属性）。
 *
 * @param svc 服务登记
 */
function toggleService(svc: OsgiService): void {
  serviceOpenId.value = serviceOpenId.value === svc.osgiServiceId ? null : svc.osgiServiceId;
}

/**
 * 服务属性格式化为可读 JSON；空属性给明确提示，不显示成空白。
 *
 * @param props 服务属性
 * @return 展示文本
 */
function formatProps(props: Record<string, unknown>): string {
  if (!props || !Object.keys(props).length) {
    return "（无属性）";
  }
  return JSON.stringify(props, null, 2);
}

/** 桥接定义明细面板是否展开 */
const defsOpen = ref(false);
/** 已注册服务类型明细面板是否展开 */
const svcTypesOpen = ref(false);

/** 桥接定义清单（快照 definitions，空安全） */
const definitions = computed(() => snapshot.value?.definitions ?? []);

/** 已注册服务类型清单（统计 registeredServiceTypes，空安全） */
const registeredServiceTypes = computed(() => stats.value?.registeredServiceTypes ?? []);

/**
 * 是否为框架系统 bundle。系统 bundle 不可停止/卸载/升级，界面上只展示。
 *
 * @param row bundle
 * @return 系统 bundle 返回 true
 */
function isSystem(row: OsgiBundle): boolean {
  return row.bundleId === 0;
}

/**
 * 基础设施 bundle 的符号名（精确匹配）。
 *
 * <p>这些 bundle 提供 OSGi shell、SSH 通道或 native 能力，批量启停/卸载
 * 一旦误选会直接让插件运行时或远程运维通道失效，因此不进入批量选择集合。</p>
 */
const INFRASTRUCTURE_SYMBOLIC_NAMES = new Set(["native-rdp-spi"]);

/**
 * 基础设施 bundle 的符号名前缀（Gogo / SSHD / native 等）。
 */
const INFRASTRUCTURE_SYMBOLIC_PREFIXES = [
  "org.apache.felix.framework",
  "org.apache.felix.gogo.",
  "org.apache.sshd.",
  "native-",
];

/**
 * 按符号名判断是否为基础设施 bundle。
 *
 * @param symbolicName bundle 符号名
 * @return 基础设施 bundle 返回 true
 */
function isInfrastructureName(symbolicName: string): boolean {
  const name = (symbolicName || "").toLowerCase();
  if (!name) {
    return false;
  }
  if (INFRASTRUCTURE_SYMBOLIC_NAMES.has(name)) {
    return true;
  }
  return INFRASTRUCTURE_SYMBOLIC_PREFIXES.some(prefix => name === prefix || name.startsWith(prefix));
}

/**
 * 是否为基础设施 bundle。
 *
 * @param row bundle
 * @return 基础设施 bundle 返回 true
 */
function isInfrastructure(row: OsgiBundle): boolean {
  return isInfrastructureName(row.symbolicName);
}

/**
 * 是否禁止进入批量操作集合（系统 bundle + 基础设施 bundle）。
 *
 * @param row bundle
 * @return 禁止批量操作返回 true
 */
function isBatchProtected(row: OsgiBundle): boolean {
  return isSystem(row) || isInfrastructure(row);
}

/**
 * 状态筛选匹配。
 *
 * @param row bundle
 * @return 命中当前筛选返回 true
 */
function matchFilter(row: OsgiBundle): boolean {
  const key = filterState.value;
  if (key === "all") {
    return true;
  }
  if (key === "transition") {
    return row.state === "STARTING" || row.state === "STOPPING";
  }
  if (key === "stopped") {
    return !["ACTIVE", "RESOLVED", "STARTING", "STOPPING"].includes(row.state);
  }
  return row.state === key;
}

/**
 * 状态 → 电平（0–10），LED 电平灯条与数字读数共用这一口径。
 *
 * <p>与状态配色一致：卸载为 0，安装为低位，解析/停止中为中位，
 * 启动中过半，运行中满格。</p>
 *
 * @param state OSGi bundle 状态
 * @return 电平值
 */
function stateLevel(state: string): number {
  const map: Record<string, number> = {
    UNINSTALLED: 0,
    INSTALLED: 3,
    RESOLVED: 4,
    STOPPING: 5,
    STARTING: 6,
    ACTIVE: 8,
  };
  return map[state] ?? 2;
}

/**
 * 状态标签色（固定口径）：
 * INSTALLED=info、RESOLVED=primary、STARTING=warning、ACTIVE=success、
 * STOPPING=primary-light、UNINSTALLED=danger。
 *
 * @param state OSGi bundle 状态
 * @return ReTag 类型
 */
function stateTagType(state: string): "primary" | "success" | "warning" | "info" | "danger" {
  switch (state) {
    case "ACTIVE":
      return "success";
    case "STARTING":
      return "warning";
    case "RESOLVED":
    case "STOPPING":
      return "primary";
    case "UNINSTALLED":
      return "danger";
    default:
      return "info";
  }
}

/**
 * 统一错误文案：端点未开启时给出明确排查方向。
 *
 * @param error 异常
 * @return 展示文本
 */
function errText(error: unknown): string {
  if (error instanceof OsgiError && (error.status === 404 || error.status === 405)) {
    return `${error.message}；请确认后端已开启 plugin.osgi.endpoint.enabled=true`;
  }
  return error instanceof Error ? error.message : String(error);
}

/** 清空搜索与状态筛选（空态引导用） */
function clearFilters(): void {
  searchInput.value = "";
  searchText.value = "";
  filterState.value = "all";
}

/**
 * 打开模块详情抽屉（基本信息 + 已注册服务 + Manifest 头）。
 *
 * @param row bundle 行
 */
function openInspect(row: OsgiBundle): void {
  inspectName.value = row.symbolicName;
  inspectOpen.value = true;
  void loadInspect(row.symbolicName);
}

/** 抽屉当前模块对应的列表行（操作按钮取数源；模块被卸载后为 undefined） */
const inspectRow = computed(() => rows.value.find(row => row.symbolicName === inspectName.value));
/** 抽屉当前模块是否系统 bundle（系统模块禁止启停/升级/卸载） */
const inspectIsSystem = computed(() => (inspectRow.value ? isSystem(inspectRow.value) : false));

/** 抽屉内启停的禁用条件：系统 bundle 与基础设施 bundle 都不允许（与列表侧同口径） */
const inspectToggleBlocked = computed(() => (inspectRow.value ? isBatchProtected(inspectRow.value) : true));

/** 抽屉内启停被拦截的原因文案（用作按钮 tip） */
const inspectToggleTip = computed(() => {
  const row = inspectRow.value;
  if (!row) return "模块未在列表中，无法启停";
  if (isInfrastructure(row)) return "基础设施 bundle（Gogo / SSHD / native 通道），不参与启停";
  if (isSystem(row)) return "系统 bundle（framework 本体），不参与启停";
  return row.state === "ACTIVE" ? "停止" : "启动";
});

/** 抽屉内是否为基础设施 bundle（升级/卸载同样要拦） */
const inspectIsInfrastructure = computed(() => (inspectRow.value ? isInfrastructure(inspectRow.value) : false));

/** 升级/卸载被拦截时的说明（无拦截返回 undefined，让 tooltip 落默认文案） */
const inspectProtectedContext = computed(() => {
  const row = inspectRow.value;
  if (!row) return "模块未在列表中";
  if (isInfrastructure(row)) return "基础设施 bundle（Gogo / SSHD / native 通道），不参与升级或卸载";
  if (isSystem(row)) return "系统 bundle（framework 本体），不参与升级或卸载";
  return undefined;
});

/** 操作后同步刷新抽屉详情（列表已由各操作内部的 reloadAll 刷新） */
async function refreshInspectDetail(): Promise<void> {
  if (inspectOpen.value && inspectName.value) {
    await loadInspect(inspectName.value);
  }
}

/** 抽屉内启动/停止：复用列表侧行为，完成后刷新抽屉 */
async function inspectToggle(): Promise<void> {
  const row = inspectRow.value;
  if (!row || isBatchProtected(row)) {
    return;
  }
  await toggle(row);
  await refreshInspectDetail();
}

/** 抽屉内卸载：成功后模块离场，收起抽屉避免详情 404 报错 */
async function inspectUninstall(): Promise<void> {
  const row = inspectRow.value;
  if (!row || isBatchProtected(row)) {
    return;
  }
  const name = row.symbolicName;
  await remove(row);
  if (!viewActive || !inspectOpen.value || inspectName.value !== name) return;
  if (!rows.value.some(item => item.symbolicName === name)) {
    inspectOpen.value = false;
    return;
  }
  await refreshInspectDetail();
}

/** 抽屉内升级：复用隐藏文件入口与升级确认链 */
function inspectUpgrade(): void {
  const row = inspectRow.value;
  if (!row) return;
  // 基础设施 bundle 的升级会替换掉运行时/运维通道自身，与列表侧同口径拦截
  if (isBatchProtected(row)) {
    msgError(`${isInfrastructure(row) ? "基础设施" : "系统"} bundle 不支持原地升级：${row.symbolicName}`);
    return;
  }
  if (inspectName.value) {
    pickUpgrade(inspectName.value);
  }
}

/** 抽屉内下载当前版本 jar（升级/误操作前的一键备份） */
function inspectDownload(): void {
  const row = inspectRow.value;
  if (row) {
    void download(row);
  }
}

/**
 * 拉取 bundle 详情；失败时保留抽屉并提示原因，不静默吞错。
 *
 * @param symbolicName bundle 符号名
 */
async function loadInspect(symbolicName: string): Promise<void> {
  if (!viewActive || !inspectOpen.value) return;
  const seq = ++inspectReadSeq;
  const eventVersion = stateEventVersion;
  inspectLoading.value = true;
  inspectError.value = "";
  if (inspectDataTarget !== symbolicName) {
    inspectDetail.value = null;
    inspectUpdatedAt.value = 0;
    inspectDataTarget = symbolicName;
    inspectNeedsReconcile.value = false;
  }
  try {
    const detail = await getBundleDetail(symbolicName);
    if (!detail) throw new Error("未取得模块详情，请重新读取");
    if (viewActive && inspectOpen.value && inspectName.value === symbolicName && seq === inspectReadSeq && eventVersion === stateEventVersion) {
      inspectDetail.value = detail;
      inspectUpdatedAt.value = Date.now();
      inspectNeedsReconcile.value = false;
    }
  } catch (error) {
    if (viewActive && inspectOpen.value && inspectName.value === symbolicName && seq === inspectReadSeq && eventVersion === stateEventVersion) {
      inspectError.value = errText(error);
    }
  } finally {
    if (viewActive && seq === inspectReadSeq) inspectLoading.value = false;
  }
}

function retryInspect(): void {
  if (inspectOpen.value && inspectName.value) {
    void loadInspect(inspectName.value);
  }
}

/** 详情抽屉的 Manifest 头条目（保持后端返回顺序） */
const inspectHeaders = computed(() => Object.entries(inspectDetail.value?.headers ?? {}));

/** 值为逗号分隔清单的 Manifest 头：拆成条目展示，不再整串糊在一起 */
const LIST_HEADER_LABELS: Record<string, string> = {
  "Import-Package": "导入包",
  "Export-Package": "导出包",
  "Require-Bundle": "依赖模块",
  "Import-Service": "导入服务",
  "Export-Service": "导出服务",
};

/** 单个清单条目：主名 + 分号后的属性串（如 version="[1.8,2)"） */
interface ManifestEntry {
  name: string;
  attrs: string;
}

/**
 * 按逗号拆分 Manifest 清单值。
 *
 * <p>引号里的逗号属于参数本身（如 `version="[1.0,2.0)"`），必须跳过；
 * 朴素 split(",") 会把带版本区间的包拆碎。</p>
 *
 * @param value Manifest 头原始值
 * @return 拆分后的条目串
 */
function splitHeaderList(value: string): string[] {
  const parts: string[] = [];
  let current = "";
  let inQuote = false;
  for (const ch of value) {
    if (ch === '"') {
      inQuote = !inQuote;
      current += ch;
    } else if (ch === "," && !inQuote) {
      if (current.trim()) {
        parts.push(current.trim());
      }
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) {
    parts.push(current.trim());
  }
  return parts;
}

/** Manifest 头结构化结果：清单类头分组拆条，其余保持键值原样 */
const manifestGroups = computed(() => {
  const groups: Array<{ key: string; label: string; entries: ManifestEntry[] }> = [];
  const others: Array<[string, string]> = [];
  for (const [key, value] of inspectHeaders.value) {
    const label = LIST_HEADER_LABELS[key];
    if (label) {
      const entries = splitHeaderList(value).map(item => {
        const idx = item.indexOf(";");
        return idx === -1
          ? { name: item, attrs: "" }
          : { name: item.slice(0, idx), attrs: item.slice(idx + 1) };
      });
      groups.push({ key, label, entries });
    } else {
      others.push([key, value]);
    }
  }
  return { groups, others };
});

/** 详情抽屉的已注册服务类型清单 */
const inspectServiceTypes = computed(() => inspectDetail.value?.registeredServiceTypes ?? []);
/** 详情抽屉的未满足依赖（后端 BundleWiring 诊断） */
const inspectUnresolved = computed(() => inspectDetail.value?.unresolvedRequirements ?? []);

/** 详情抽屉对应的部署 jar（不在部署目录时为 undefined） */
const inspectJar = computed(() => (inspectName.value ? jarOf(inspectName.value) : undefined));

/** 详情抽屉关闭后清空状态，避免下次打开闪现上一次的内容 */
function onInspectClosed(): void {
  if (inspectOpen.value) return;
  inspectReadSeq += 1;
  inspectLoading.value = false;
  inspectError.value = "";
  inspectDetail.value = null;
  inspectUpdatedAt.value = 0;
  inspectNeedsReconcile.value = false;
  inspectDataTarget = "";
  inspectName.value = "";
}

/**
 * 按符号名找到车辆段里对应的 jar（详情面板展示大小 / 修改时间用）。
 *
 * @param symbolicName bundle 符号名
 * @return 对应 jar；不在部署目录返回 undefined
 */
function jarOf(symbolicName: string): OsgiJar | undefined {
  return jars.value.find(jar => jar.symbolicName === symbolicName);
}

async function reload(): Promise<boolean> {
  if (!viewActive) return false;
  const seq = beginRead("bundles");
  loading.value = true;
  const body = listBody.value;
  const scrollTop = body?.scrollTop ?? 0;
  const prevState = new Map(rows.value.map(row => [row.symbolicName, row.state]));
  try {
    const next = (await listBundles()) ?? [];
    if (!isCurrentRead("bundles", seq)) return false;
    rows.value = next;
    endpointDown.value = false;
    loadError.value = "";
    completeRead("bundles", seq);
    markStateChanged(prevState, next);
    if (body && scrollTop > 0) {
      // 行数可能增删，恢复到旧位置附近即可；等 DOM 提交后再写回
      void nextTick(() => {
        if (isCurrentRead("bundles", seq) && listBody.value) {
          listBody.value.scrollTop = scrollTop;
        }
      });
    }
    return true;
  } catch (error) {
    if (failRead("bundles", seq, error)) loadError.value = errText(error);
    if (isCurrentRead("bundles", seq) && error instanceof OsgiError && (error.status === 404 || error.status === 405)) {
      endpointDown.value = true;
    }
    return false;
  } finally {
    if (viewActive && seq === readSequences.bundles) {
      loading.value = false;
    }
    finishRead("bundles", seq);
  }
}

/**
 * 读取部署目录 jar 清单。
 *
 * <p>与 bundle 清单分开请求：bundle 列表在运行时一直在变，而 jar 列表只在
 * 上传/删除后变化。两个请求任一失败都不该让另一块显示成空。</p>
 */
async function reloadJars(force = false): Promise<boolean> {
  if (!viewActive) return false;
  const seq = beginRead("jars");
  jarLoading.value = true;
  try {
    const next = (await listJars()) ?? [];
    if (!viewActive || seq !== readSequences.jars) return false;
    // 强制对账（批量卸载后的删除追问）：Socket 事件版本变化不得丢弃这次最新结果。
    // 事件触发的常规对账仍以 isCurrentRead 为准，避免旧响应覆盖实时事件。
    if (!force && !isCurrentRead("jars", seq)) return false;
    jars.value = next;
    if (force) {
      readStates.jars.loading = false;
      readStates.jars.error = "";
      readStates.jars.updatedAt = Date.now();
    } else {
      completeRead("jars", seq);
    }
    return true;
  } catch (error) {
    if (force) {
      if (seq === readSequences.jars) {
        readStates.jars.loading = false;
        readStates.jars.error = errText(error);
      }
    } else {
      failRead("jars", seq, error);
    }
    return false;
  } finally {
    if (viewActive && seq === readSequences.jars) {
      jarLoading.value = false;
    }
    finishRead("jars", seq);
  }
}

/**
 * 批量卸载成功后强制刷新部署目录，直到目标符号名不再被框架持有。
 *
 * <p>批量卸载期间 Socket 会推送 bundle-state 事件，使常规读取的事件版本校验失效、
 * 结果被丢弃；此时 `jars` 缓存仍停在 `installed=true`，“同时删除 jar”追问被误判成
 * “文件仍被框架持有”而不再弹出。这里用强制读取 + 有界重试做一次确定性对账，
 * 既覆盖事件失效，也覆盖后端状态落盘延迟。
 *
 * <p>注意：卸载后后端不再返回该 jar 的 symbolicName，判断「是否仍被框架持有」必须按
 * 卸载前记录的 符号名 → 文件名 映射查，不能再按 symbolicName 匹配。</p>
 *
 * @param names 已成功卸载的符号名
 * @param jarNames 卸载前记录的 符号名 → 文件名 映射
 */
async function refreshJarsAfterUninstall(names: string[], jarNames: Map<string, string>): Promise<void> {
  const held = (list: OsgiJar[]): string[] =>
    names.filter(name => {
      const fileName = jarNames.get(name);
      const jar = fileName
        ? list.find(item => item.fileName === fileName)
        : list.find(item => item.symbolicName === name);
      return !!jar && jar.installed;
    });
  for (let attempt = 0; attempt < 8 && viewActive; attempt += 1) {
    await reloadJars(true);
    if (!viewActive) return;
    if (!held(jars.value).length) return;
    await new Promise<void>(resolve => window.setTimeout(resolve, 400));
  }
}

/**
 * 读取统计 / 快照 / 服务登记。
 *
 * <p>三块都是只读观测数据，任一失败只影响对应遥测读数与服务总线，
 * 不牵连模块墙（bundle 清单）的展示。</p>
 */
async function loadMetrics(): Promise<boolean> {
  const results = await Promise.all([
    loadReadResource("stats", listStats, value => { stats.value = value ?? null; }),
    loadReadResource("snapshot", getSnapshot, value => { snapshot.value = value ?? null; }),
    loadServicesState(),
    loadReadResource("history", listStatsHistory, value => { statHistory.value = value ?? []; }),
    loadReadResource("actions", listActionStats, value => { actionStats.value = value ?? []; }),
  ]);
  return results.every(Boolean);
}

/** 每个只读区独立提交；失败保留最后一次成功读数。 */
async function loadReadResource<T>(key: ReadKey, request: () => Promise<T>, commit: (value: T) => void): Promise<boolean> {
  if (!viewActive) return false;
  const seq = beginRead(key);
  try {
    const value = await request();
    if (!isCurrentRead(key, seq)) return false;
    commit(value);
    completeRead(key, seq);
    return true;
  } catch (error) {
    failRead(key, seq, error);
    return false;
  } finally {
    finishRead(key, seq);
  }
}

/**
 * 读取服务登记并写回页面状态。
 *
 * <p>整表刷新与 bundle 状态推送后的增量刷新共用；用请求序号保证
 * 晚到的旧响应不会覆盖新结果。</p>
 */
async function loadServicesState(): Promise<boolean> {
  if (!viewActive) return false;
  const seq = beginRead("services");
  try {
    const list = (await listServices()) ?? [];
    if (!isCurrentRead("services", seq)) return false;
    services.value = list;
    completeRead("services", seq);
    return true;
  } catch (error) {
    failRead("services", seq, error);
    return false;
  } finally {
    finishRead("services", seq);
  }
}

/** reloadAll 请求序号：连发 / 并发刷新时只让最新一次写「最近刷新时间」 */
let reloadSeq = 0;

/** 模块墙滚动容器：轮询刷新后恢复滚动位置，避免列表跳动 */
const listBody = ref<HTMLElement | null>(null);

/** 轮询刷新中状态发生变化的 bundleId（短暂高亮提示） */
const changedIds = ref(new Set<number>());
/** 高亮自动清除定时器 */
let changedTimer: number | undefined;

/**
 * 对比刷新前后的 bundle 状态，把状态变化的行短暂高亮。
 *
 * <p>首次加载（无前值）不高亮；高亮 2 秒后自动消退，避免整墙常亮。
 * 用户操作（启停 / 升级 / 卸载）与自动轮询共用这一反馈通道。</p>
 *
 * @param prev 刷新前 符号名→状态 快照
 * @param next 刷新后的清单
 */
function markStateChanged(prev: Map<string, string>, next: OsgiBundle[]): void {
  if (!prev.size) {
    return;
  }
  const changed = new Set<number>();
  for (const row of next) {
    if (prev.get(row.symbolicName) !== row.state) {
      changed.add(row.bundleId);
    }
  }
  if (!changed.size) {
    return;
  }
  changedIds.value = changed;
  window.clearTimeout(changedTimer);
  changedTimer = window.setTimeout(() => {
    changedIds.value = new Set<number>();
  }, 2000);
}

/** 刷新全部数据：变更操作后调用，避免「卸载了但车辆段还显示在框架中」 */
async function reloadAll(): Promise<void> {
  if (!viewActive) return;
  const seq = ++reloadSeq;
  const eventVersion = stateEventVersion;
  try {
    const results = await Promise.all([reload(), reloadJars(), loadMetrics()]);
    if (viewActive && seq === reloadSeq && eventVersion === stateEventVersion && results.every(Boolean)) {
      lastRefreshAt.value = Date.now();
    }
  } finally {
    resumePendingReconciliation();
  }
}

/** 轻量刷新：只刷易变的模块与 jar 清单（自动刷新降频轮次用） */
async function refreshFast(): Promise<void> {
  if (!viewActive) return;
  const seq = ++reloadSeq;
  const eventVersion = stateEventVersion;
  try {
    const results = await Promise.all([reload(), reloadJars()]);
    if (viewActive && seq === reloadSeq && eventVersion === stateEventVersion && results.every(Boolean)) {
      lastRefreshAt.value = Date.now();
    }
  } finally {
    resumePendingReconciliation();
  }
}

/**
 * 框架 Refresh：重新解析全部 bundle 的装配关系（热更新 / 卸载后收尾用）。
 *
 * <p>等待后端刷新完成事件（最长 30 秒）后再整体刷新页面数据；
 * completed=false 说明限时内未收敛，如实提示，不假装成功。</p>
 */
async function onRefreshFramework(): Promise<void> {
  if (refreshing.value) {
    return;
  }
  try {
    await message.confirm(
      "框架 Refresh 会重新解析全部 bundle 的依赖与类空间，期间框架内服务可能短暂抖动。确认执行？",
      "框架 Refresh",
      "刷新",
      "取消",
      "warning",
    );
  } catch {
    return;
  }
  refreshing.value = true;
  try {
    const result = await refreshFramework(true);
    if (result?.completed === false) {
      msgError(result.note || "框架刷新未在 30 秒内完成，请稍后观察框架状态");
    } else {
      msgSuccess("框架刷新完成");
    }
    await reloadAll();
  } catch (error) {
    msgError(errText(error));
  } finally {
    refreshing.value = false;
  }
}

/**
 * 删除部署目录中的 jar。
 *
 * <p>删除默认只是把 jar 移入部署目录回收站（.recycle，可在车辆段恢复或彻底清除），
 * 未启用回收站时才是物理删除。二次确认里把文件名整串写出来：
 * 部署目录常有 `xxx-1.0.0.jar` 与 `xxx-1.0.1.jar` 并存，只显示前缀很容易删错版本。
 * 删除前先给一次「下载到本地备份」的机会（备份失败只告警，不拦删除）。</p>
 *
 * @param jar 待删除的 jar
 */
async function removeJar(jar: OsgiJar): Promise<void> {
  if (jar.installed) {
    msgError(`${jar.fileName} 仍是框架中的插件（${jar.symbolicName}），请先卸载再删除`);
    return;
  }
  // 删除前备份：文件删了部署目录里就没了，先给一次「下载到本地」的机会
  let backup = false;
  try {
    backup = await message.confirm(
      `删除 ${jar.fileName} 前，是否先把它下载到本地备份？`,
      "删除前备份",
      "先备份",
      "直接删除",
      "warning",
    );
  } catch {
    // 「直接删除」= 跳过备份继续删除（取消入口在下一步删除确认），此处不能直接 return
    backup = false;
  }
  if (backup) {
    try {
      await downloadJarFile(jar.fileName);
      msgSuccess(`已备份 ${jar.fileName} 到本地`);
    } catch (error) {
      // 备份失败不拦删除：如实告知，去留交给下一步的删除确认
      msgError(`备份下载失败：${errText(error)}`);
    }
  }
  try {
    await message.confirm(
      `确认删除 ${jar.fileName}？文件将移入部署目录回收站（.recycle），可恢复或彻底清除；若未启用回收站则直接删除。`,
      "删除 jar 文件",
      "删除",
      "取消",
      "warning",
    );
  } catch {
    return;
  }
  jarBusy.value = jar.fileName;
  try {
    const result = await deleteJar(jar.fileName);
    if (result?.deleted && result?.recycled) {
      msgSuccess(`已将 ${jar.fileName} 移入回收站，可在回收站中恢复或彻底删除`);
    } else if (result?.deleted) {
      msgSuccess(`已删除 ${jar.fileName}`);
    } else {
      msgError(`${jar.fileName} 已不存在，可能是被其他进程清理`);
    }
    await reloadAll();
    loadRecycleJars();
  } catch (error) {
    msgError(errText(error));
  } finally {
    jarBusy.value = "";
  }
}

/**
 * 下载备份单个 jar 文件（车辆段每行的「下载」按钮，不删除）。
 *
 * @param jar 待备份的 jar
 */
async function backupJar(jar: OsgiJar): Promise<void> {
  if (jarBusy.value === jar.fileName) {
    return;
  }
  jarBusy.value = jar.fileName;
  try {
    await downloadJarFile(jar.fileName);
    msgSuccess(`已备份 ${jar.fileName} 到本地`);
  } catch (error) {
    msgError(errText(error));
  } finally {
    jarBusy.value = "";
  }
}

/** 可一键清理的异常 jar：未在框架中的「无法识别 / 重名副本」文件（清单失配文件仍在框架内，须先卸载） */
const cleanableJars = computed(() => jars.value.filter(jar => !jar.installed && jarFlag(jar) !== null));

/**
 * 一键清理车辆段异常文件（无法识别 / 重名副本）。
 *
 * <p>逐个调用删除端点并汇总结果：单个失败不中断其余清理，最后把成功与
 * 失败分开报告。删除前整批二次确认，确认文案列出全部文件名。</p>
 */
async function clearAbnormalJars(): Promise<void> {
  const targets = cleanableJars.value;
  if (!targets.length || jarBusy.value) {
    return;
  }
  try {
    await message.confirm(
      `确认清理 ${targets.length} 个异常文件？${targets.map(jar => jar.fileName).join("、")}。文件将移入部署目录回收站（.recycle），可恢复或彻底清除；若未启用回收站则直接删除。`,
      "清理异常文件",
      "清理",
      "取消",
      "warning",
    );
  } catch {
    return;
  }
  jarBusy.value = "__sweep__";
  let deleted = 0;
  const failed: string[] = [];
  try {
    for (const jar of targets) {
      try {
        const result = await deleteJar(jar.fileName);
        if (result?.deleted) {
          deleted++;
        } else {
          failed.push(jar.fileName);
        }
      } catch {
        failed.push(jar.fileName);
      }
    }
    await reloadAll();
    loadRecycleJars();
    if (failed.length) {
      msgError(`已清理 ${deleted} 个，失败 ${failed.length} 个：${failed.join("、")}`);
    } else {
      msgSuccess(`已清理 ${deleted} 个异常文件`);
    }
  } finally {
    jarBusy.value = "";
  }
}

/**
 * 批量卸载后删除已卸载插件对应的磁盘 jar 文件。
 *
 * <p>卸载只把插件摘出框架，jar 仍留在部署目录。**卸载后后端不再为该 jar 返回
 * symbolicName（`/osgi/jars` 里变成「无法识别」）**，因此不能拿卸载后的清单按
 * 符号名反查——必须用卸载前记录的 符号名 → 文件名 映射。这里先强制对账一次部署
 * 目录（绕过 Socket 事件对在途读取的作废），再按映射提交整批二次确认。</p>
 *
 * @param names 已成功卸载的符号名
 * @param jarNames 卸载前记录的 符号名 → 文件名 映射
 */
async function sweepUninstalledJars(names: string[], jarNames: Map<string, string>): Promise<void> {
  await refreshJarsAfterUninstall(names, jarNames);
  const targets: OsgiJar[] = [];
  const unavailable: string[] = [];
  for (const name of names) {
    const fileName = jarNames.get(name);
    const jar = fileName
      ? jars.value.find(item => item.fileName === fileName)
      : jars.value.find(item => item.symbolicName === name);
    if (fileName && !jar) {
      unavailable.push(`${name}（文件 ${fileName} 已不在部署目录）`);
    } else if (!jar) {
      unavailable.push(`${name}（部署目录无对应文件）`);
    } else if (jar.installed) {
      unavailable.push(`${name}（文件仍被框架持有）`);
    } else {
      targets.push(jar);
    }
  }
  if (!targets.length) {
    if (unavailable.length) {
      msgError(`没有可删除的 jar 文件：${unavailable.join("、")}`);
    }
    return;
  }
  try {
    await message.confirm(
      `确认删除 ${targets.length} 个已卸载插件对应的 jar 文件？${targets.map(jar => jar.fileName).join("、")}。文件将移入部署目录回收站（.recycle），可恢复或彻底清除；若未启用回收站则直接删除。`,
      "删除已卸载的 jar 文件",
      "删除",
      "保留",
      "warning",
    );
  } catch {
    return;
  }
  jarBusy.value = "__sweep__";
  let deleted = 0;
  const failed: string[] = [...unavailable];
  try {
    for (const jar of targets) {
      try {
        const result = await deleteJar(jar.fileName);
        if (result?.deleted) {
          deleted++;
        } else {
          failed.push(jar.fileName);
        }
      } catch {
        failed.push(jar.fileName);
      }
    }
    await reloadAll();
    loadRecycleJars();
    if (failed.length) {
      msgError(`已删除 ${deleted} 个 jar，失败 ${failed.length} 个：${failed.join("、")}`);
    } else {
      msgSuccess(`已删除 ${deleted} 个 jar 文件`);
    }
  } finally {
    jarBusy.value = "";
  }
}

/** 批量结果面板里的「同时删除 jar」：对成功卸载的符号名执行删除，完成后收敛按钮 */
async function deleteReportedJars(): Promise<void> {
  const report = batchReport.value;
  if (!report || !report.successes.length) {
    return;
  }
  await sweepUninstalledJars(report.successes, report.jarNames);
  if (batchReport.value) {
    batchReport.value = { ...batchReport.value, successes: [] };
  }
}

// ==================== jar 回收站 ====================

/**
 * 读取回收站清单。
 *
 * <p>回收站数据纯展示，读取失败只提示、不阻断车辆段主流程；
 * 后端未启用回收站时清单为空。</p>
 */
async function loadRecycleJars(): Promise<void> {
  recycleLoading.value = true;
  try {
    recycleItems.value = (await listRecycleJars()) ?? [];
  } catch (error) {
    msgError(`回收站清单读取失败：${errText(error)}`);
  } finally {
    recycleLoading.value = false;
  }
}

/** 打开回收站弹窗（每次打开拉取最新清单；关闭由 v-model 负责） */
async function toggleRecycle(): Promise<void> {
  recycleOpen.value = true;
  selectedRecycle.value = new Set();
  recycleSearch.value = "";
  await loadRecycleJars();
}

/** 回收站搜索词（匹配原文件名、实际文件名、符号名） */
const recycleSearch = ref("");
/** 回收站多选：用于批量彻底删除 */
const selectedRecycle = ref(new Set<string>());

/** 按搜索词过滤后的回收站条目 */
const filteredRecycleItems = computed(() => {
  const kw = recycleSearch.value.trim().toLowerCase();
  if (!kw) {
    return recycleItems.value;
  }
  return recycleItems.value.filter(
    item =>
      item.originalName.toLowerCase().includes(kw) ||
      item.fileName.toLowerCase().includes(kw) ||
      (item.symbolicName ?? "").toLowerCase().includes(kw),
  );
});

/**
 * 勾选 / 取消勾选回收站条目。
 *
 * @param item 回收站条目
 */
function toggleRecyclePick(item: OsgiRecycleItem): void {
  const next = new Set(selectedRecycle.value);
  if (next.has(item.fileName)) {
    next.delete(item.fileName);
  } else {
    next.add(item.fileName);
  }
  selectedRecycle.value = next;
}

/**
 * 批量彻底删除所选回收站条目。
 *
 * <p>彻底删除不可恢复，确认框里逐条列出文件名；单个失败不中断其余，
 * 最后汇总成功与失败。删除完成后同步清理勾选集合。</p>
 */
async function purgeSelectedRecycle(): Promise<void> {
  const names = [...selectedRecycle.value];
  if (!names.length || recycleBusy.value) {
    return;
  }
  try {
    await message.confirm(
      `确认彻底删除 ${names.length} 个文件？该操作不可恢复。\n${names.join("、")}`,
      "彻底删除所选 jar",
      "彻底删除",
      "取消",
      "warning",
    );
  } catch {
    return;
  }
  recycleBusy.value = "__purge__";
  let deleted = 0;
  const failed: string[] = [];
  try {
    for (const name of names) {
      try {
        const result = await purgeRecycleJar(name);
        if (result?.deleted) {
          deleted++;
        } else {
          failed.push(name);
        }
      } catch {
        failed.push(name);
      }
    }
    await loadRecycleJars();
    selectedRecycle.value = new Set();
    if (failed.length) {
      msgError(`已彻底删除 ${deleted} 个，失败 ${failed.length} 个：${failed.join("、")}`);
    } else {
      msgSuccess(`已彻底删除 ${deleted} 个文件`);
    }
  } finally {
    recycleBusy.value = "";
  }
}

/**
 * 从回收站恢复 jar 到部署目录。
 *
 * <p>恢复后 jar 重新进入热部署扫描范围；部署目录已有同名文件时后端会拒绝，
 * 由用户先处理冲突。恢复属于写入操作，二次确认后才调用。</p>
 *
 * @param item 回收站条目
 */
async function restoreRecycleItem(item: OsgiRecycleItem): Promise<void> {
  if (recycleBusy.value) {
    return;
  }
  try {
    await message.confirm(
      `确认把 ${item.fileName} 恢复到部署目录？恢复后该 jar 将重新进入热部署扫描范围。`,
      "恢复 jar 文件",
      "恢复",
      "取消",
      "info",
    );
  } catch {
    return;
  }
  recycleBusy.value = item.fileName;
  try {
    await restoreRecycleJar(item.fileName);
    msgSuccess(`已恢复 ${item.originalName} 到部署目录`);
    await Promise.all([loadRecycleJars(), reloadJars()]);
  } catch (error) {
    msgError(errText(error));
  } finally {
    recycleBusy.value = "";
  }
}

/**
 * 彻底删除回收站中的 jar（连同元数据，不可恢复）。
 *
 * @param item 回收站条目
 */
async function purgeRecycleItem(item: OsgiRecycleItem): Promise<void> {
  if (recycleBusy.value) {
    return;
  }
  try {
    await message.confirm(
      `确认彻底删除 ${item.fileName}？该操作不可恢复，文件将从磁盘上永久移除。`,
      "彻底删除 jar 文件",
      "彻底删除",
      "取消",
      "warning",
    );
  } catch {
    return;
  }
  recycleBusy.value = item.fileName;
  try {
    const result = await purgeRecycleJar(item.fileName);
    if (result?.deleted) {
      msgSuccess(`已彻底删除 ${item.fileName}`);
    } else {
      msgError(`${item.fileName} 已不存在，可能是被其他进程清理`);
    }
    await loadRecycleJars();
  } catch (error) {
    msgError(errText(error));
  } finally {
    recycleBusy.value = "";
  }
}

/**
 * 追加一条实时日志并滚到底部；同时让电平表与磁带机随新事件跳动。
 *
 * @param entry 日志条目
 */
function appendLog(entry: OsgiLogEntry): void {
  logs.value.push(entry);
  if (logs.value.length > LOG_LIMIT) {
    const trimmed = logs.value.splice(0, logs.value.length - LOG_LIMIT);
    for (const stale of trimmed) {
      expandedLogs.delete(stale);
    }
  }
  logPulse.value++;
  if (!logFollow.value) {
    // 用户正在上翻历史：不拽滚动条，只累计未读数，回底时一次性消化
    logUnseen.value++;
    return;
  }
  void nextTick(() => {
    const box = logBox.value;
    if (box) {
      box.scrollTop = box.scrollHeight;
    }
  });
}

/**
 * 日志容器滚动：贴近底部视为跟随，向上翻阅视为暂停跟随。
 */
function onLogScroll(): void {
  const box = logBox.value;
  if (!box) {
    return;
  }
  if (box.scrollTop + box.clientHeight >= box.scrollHeight - 8) {
    logFollow.value = true;
    logUnseen.value = 0;
  } else if (logFollow.value) {
    logFollow.value = false;
  }
}

/** 点击「N 条新日志」回到底部并恢复自动跟随 */
function resumeLogFollow(): void {
  logFollow.value = true;
  logUnseen.value = 0;
  void nextTick(() => {
    const box = logBox.value;
    if (box) {
      box.scrollTop = box.scrollHeight;
    }
  });
}

/** 展开查看全文的日志条目（按对象引用记录，条目滚出缓冲后自然失效） */
const expandedLogs = reactive(new Set<OsgiLogEntry>());

/** 切换日志条目的展开 / 收起（默认两行截断，点开看全文） */
function toggleLogExpand(entry: OsgiLogEntry): void {
  if (expandedLogs.has(entry)) {
    expandedLogs.delete(entry);
  } else {
    expandedLogs.add(entry);
  }
}

/**
 * 复制单条日志全文（时间 / 级别 / 操作 / 模块 / 消息）。
 *
 * <p>clipboard API 在非 HTTPS 或权限受限场景会失败，退回隐藏 textarea 的
 * execCommand 兜底；两路都失败时如实提示，不假装成功。</p>
 *
 * @param entry 日志条目
 */
async function copyLogEntry(entry: OsgiLogEntry): Promise<void> {
  const text = `[${logTimeFull(entry.startedAt)}] ${entry.level} ${actionText(entry.action)}${
    entry.symbolicName ? ` ${entry.symbolicName}` : ""
  } — ${entry.message}`;
  try {
    await navigator.clipboard.writeText(text);
    msgSuccess("日志已复制到剪贴板");
    return;
  } catch {
    // 走 execCommand 兜底
  }
  const helper = document.createElement("textarea");
  helper.value = text;
  helper.style.position = "fixed";
  helper.style.opacity = "0";
  document.body.appendChild(helper);
  helper.select();
  try {
    if (document.execCommand("copy")) {
      msgSuccess("日志已复制到剪贴板");
    } else {
      msgError("复制失败，请手动选择复制");
    }
  } catch {
    msgError("复制失败，请手动选择复制");
  } finally {
    helper.remove();
  }
}

/**
 * 把 socket 载荷归一成日志条目。
 *
 * <p>载荷可能是 {@code {module,event,data}} 整帧，也可能是已取出的 {@code data}；
 * 两种都接受，避免订阅端与后端任一侧调整层级后日志静默失联。</p>
 *
 * @param raw 原始载荷
 * @return 日志条目；缺关键字段时返回 null
 */
function toLogEntry(raw: unknown): OsgiLogEntry | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const frame = raw as Record<string, unknown>;
  const data =
    frame.data && typeof frame.data === "object" ? (frame.data as Record<string, unknown>) : frame;
  const action = typeof data.action === "string" ? data.action : "";
  if (!action) {
    return null;
  }
  return {
    level: typeof data.level === "string" ? data.level : "INFO",
    status: typeof data.status === "string" ? data.status : "success",
    action,
    symbolicName: typeof data.symbolicName === "string" ? data.symbolicName : "",
    message: typeof data.message === "string" ? data.message : "",
    startedAt: typeof data.startedAt === "number" ? data.startedAt : Date.now(),
    duration: typeof data.duration === "number" ? data.duration : 0,
  };
}

/**
 * 应用 bundle 状态推送，实时更新状态墙。
 *
 * <p>卸载 / 移除把行从清单摘掉；其余动作按 {@code newState} 原地更新状态徽章。
 * 找不到对应行时忽略（安装事件随后由整表刷新补齐），不在这里拼装假行。</p>
 *
 * @param raw socket 载荷（整帧 {@code {module,event,data}} 或已取出的 data 均可）
 */
function applyStateEvent(raw: unknown): void {
  if (!viewActive) return;
  const frame = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const data = (
    frame.data && typeof frame.data === "object" ? frame.data : frame
  ) as Record<string, unknown>;
  const action = typeof data.action === "string" ? data.action : "";
  const symbolicName = typeof data.symbolicName === "string" ? data.symbolicName : "";
  if (!action || !symbolicName) {
    return;
  }
  stateEventVersion += 1;
  inspectNeedsReconcile.value = true;
  const newState = typeof data.newState === "string" ? data.newState : "";
  const index = rows.value.findIndex(row => row.symbolicName === symbolicName);
  if (action === "removed" || action === "uninstalled" || newState === "UNINSTALLED") {
    if (index >= 0) {
      rows.value.splice(index, 1);
    }
    queueReconciliation();
    return;
  }
  if (index >= 0 && newState) {
    rows.value[index] = { ...rows.value[index], state: newState };
    queueReconciliation();
  } else if (index < 0 && action === "installed") {
    queueReconciliation();
  } else {
    // 未知模块或不带状态的事件也要对账，避免旧 HTTP 快照覆盖实时事件。
    queueReconciliation();
  }
}

/** Socket 重连或读取期间的事件触发一次对账刷新。 */
let reconcileTimer: number | undefined;

function queueReconciliation(delay = 250): void {
  if (!viewActive) return;
  reconciliationPending.value = true;
  if (reconcileTimer !== undefined) window.clearTimeout(reconcileTimer);
  reconcileTimer = window.setTimeout(() => {
    reconcileTimer = undefined;
    if (!viewActive || !reconciliationPending.value || hasPendingRead.value) return;
    reconciliationPending.value = false;
    const eventVersion = stateEventVersion;
    void reloadAll().then(() => {
      if (viewActive && eventVersion === stateEventVersion && !reconciliationPending.value && !hasPendingRead.value) {
        void refreshInspectDetail();
      }
    });
  }, delay);
}

function resumePendingReconciliation(): void {
  if (viewActive && reconciliationPending.value && !hasPendingRead.value && reconcileTimer === undefined) {
    queueReconciliation(100);
  }
}

/**
 * 接入全局 socket 的插件操作日志。
 *
 * <p>订阅的是 {@code osgi / operation-log}：后端每次写操作都广播
 * 「开始 / 成功 / 失败」三条，因此这里不需要在前端自己拼状态，
 * 也不必等操作返回后才补一条本地日志——后端没走到的分支（如超时）也能看见。</p>
 */
function bindLogChannel(): void {
  const socket = useSocketService();
  if (!socket) {
    logChannelReady.value = false;
    return;
  }
  logChannelReady.value = true;
  logChannelConnected.value = socket.connected.value;
  let wasConnected = socket.connected.value;
  stopConnectedWatch = watch(socket.connected, value => {
    logChannelConnected.value = value;
    if (value && !wasConnected) {
      stateEventVersion += 1;
      inspectNeedsReconcile.value = true;
      queueReconciliation();
    }
    wasConnected = value;
  }, { flush: "sync" });
  unsubscribeLog = socket.subscribe("osgi", "operation-log", (msg: unknown) => {
    if (!viewActive) return;
    const entry = toLogEntry(msg);
    if (entry) {
      appendLog(entry);
    }
  });
  unsubscribeState = socket.subscribe("osgi", "bundle-state", (msg: unknown) => {
    applyStateEvent(msg);
  });
}

/** 清空日志面板（只清本地展示，不影响后端） */
function clearLogs(): void {
  logs.value = [];
  expandedLogs.clear();
}

/** 完整时间戳（日期 + 时分秒），导出文件行用 */
function logTimeFull(ms: number): string {
  const date = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}:${pad(date.getSeconds())}`;
}

/**
 * 导出当前筛选后的日志为 CSV（所见即所导，带 BOM，Excel 打开不乱码）。
 */
function exportLogsCsv(): void {
  const table: Array<Array<unknown>> = [
    ["时间", "级别", "阶段", "操作", "模块", "耗时ms", "消息"],
    ...visibleLogs.value.map(item => [
      logTimeFull(item.startedAt),
      item.level,
      item.status === "start" ? "开始" : item.status === "failure" ? "失败" : "完成",
      actionText(item.action),
      item.symbolicName,
      item.duration,
      item.message,
    ]),
  ];
  downloadCsv(`osgi-log-${fileTimestamp()}.csv`, table);
  msgSuccess(`已导出 ${visibleLogs.value.length} 条日志（CSV）`);
}

/**
 * 导出当前筛选后的日志为 JSON（保留原始字段，便于程序化排查）。
 */
function exportLogsJson(): void {
  downloadTextFile(
    JSON.stringify(visibleLogs.value, null, 2),
    `osgi-log-${fileTimestamp()}.json`,
    "application/json;charset=utf-8",
  );
  msgSuccess(`已导出 ${visibleLogs.value.length} 条日志（JSON）`);
}

/**
 * 导出当前筛选后的模块清单为 CSV（所见即所导，盘点 / 汇报用）。
 */
function exportBundlesCsv(): void {
  const table: Array<Array<unknown>> = [
    ["bundleId", "符号名", "版本", "状态", "状态中文", "安装位置"],
    ...filteredRows.value.map(row => [
      row.bundleId,
      row.symbolicName,
      row.version,
      row.state,
      stateText(row.state),
      row.location,
    ]),
  ];
  downloadCsv(`osgi-bundles-${fileTimestamp()}.csv`, table);
  msgSuccess(`已导出 ${filteredRows.value.length} 个模块（CSV）`);
}

/**
 * 日志时间格式化：只显示时分秒，日期在同一小时内没有信息量。
 *
 * @param ms 毫秒时间戳
 * @return HH:mm:ss
 */
function logTime(ms: number): string {
  const date = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/**
 * 操作名中文。
 *
 * @param action 后端操作名
 * @return 展示文本
 */
function actionText(action: string): string {
  const labels: Record<string, string> = {
    install: "安装",
    update: "升级",
    start: "启动",
    stop: "停止",
    uninstall: "卸载",
    "delete-jar": "删除文件",
    list: "读取清单",
    jars: "读取目录",
    download: "下载",
    stats: "读取统计",
    services: "读取服务",
    snapshot: "读取快照",
    context: "读取上下文",
  };
  return labels[action] ?? action;
}

function pickInstall(): void {
  if (installInput.value) {
    installInput.value.value = "";
    installInput.value.click();
  }
}

function pickUpgrade(symbolicName: string): void {
  upgradeTarget.value = symbolicName;
  if (upgradeInput.value) {
    upgradeInput.value.value = "";
    upgradeInput.value.click();
  }
}

/**
 * 安装并启动单个 jar 文件，选择文件与拖放共用。
 *
 * @param file 插件 jar
 */
async function installFromFile(file: File): Promise<void> {
  // 同名文件预检：部署目录已有同名 jar 且其模块仍在框架中，提示改走「原地升级」
  const sameFile = jars.value.find(jar => jar.fileName === file.name);
  const existingRow = sameFile?.symbolicName
    ? rows.value.find(row => row.symbolicName === sameFile.symbolicName)
    : undefined;
  if (sameFile && existingRow) {
    try {
      await message.confirm(
        `部署目录已有同名文件 ${file.name}（模块 ${existingRow.symbolicName}，当前版本 v${existingRow.version}）。重新上传将替换该文件，模块版本将由 v${existingRow.version} 升级为新版本（以安装结果为准）。确认继续上传？`,
        "同名文件升级确认",
        "继续上传",
        "取消",
        "warning",
      );
    } catch {
      return;
    }
  }
  globalBusy.value = true;
  uploadingName.value = file.name;
  uploadPercent.value = 0;
  try {
    const bundle = await installBundle(file, installStart.value, percent => {
      uploadPercent.value = percent;
    });
    const prev = rows.value.find(row => row.symbolicName === bundle.symbolicName);
    if (prev && prev.version !== bundle.version) {
      msgSuccess(
        `已安装${installStart.value ? "并启动" : ""} ${bundle.symbolicName}:${bundle.version}（版本由 v${prev.version} 变更）`,
      );
    } else if (prev) {
      msgSuccess(
        `已安装${installStart.value ? "并启动" : ""} ${bundle.symbolicName}:${bundle.version}（版本未变化，仍为 v${prev.version}）`,
      );
    } else {
      msgSuccess(`已安装${installStart.value ? "并启动" : ""} ${bundle.symbolicName}:${bundle.version}`);
    }
    await reloadAll();
  } catch (error) {
    msgError(errText(error));
  } finally {
    globalBusy.value = false;
    uploadPercent.value = null;
    uploadingName.value = "";
  }
}

/**
 * 从候选文件中取出待安装的 jar：先做后缀预校验，多文件时明示取舍。
 *
 * <p>拖入 txt 等非 jar 文件应立即被前端拦下，而不是等后端解析失败；
 * dataTransfer 一次可能带来多个文件，这里只装第一个，但要把「丢了几个」说清楚。</p>
 *
 * @param files 候选文件列表
 * @return 可安装的 jar；校验不通过返回 null
 */
function pickJarFile(files: FileList | null): File | null {
  if (!files || !files.length) {
    return null;
  }
  const file = files[0];
  if (files.length > 1) {
    msgError(`一次只安装一个插件，已忽略其余 ${files.length - 1} 个文件`);
  }
  if (!file.name.toLowerCase().endsWith(".jar")) {
    msgError(`仅支持 .jar 插件包，收到的是「${file.name}」`);
    return null;
  }
  return file;
}

function onInstallFile(event: Event): void {
  const file = pickJarFile((event.target as HTMLInputElement).files);
  if (file) {
    void installFromFile(file);
  }
}

/** 拖拽到上传坞直接安装 */
function onDropInstall(event: DragEvent): void {
  const file = pickJarFile(event.dataTransfer?.files ?? null);
  if (file) {
    void installFromFile(file);
  }
}

/** 上传坞 drop 事件：落下后熄灭通电态 */
function onDockDrop(event: DragEvent): void {
  dockHot.value = false;
  onDropInstall(event);
}

async function onUpgradeFile(event: Event): Promise<void> {
  const file = (event.target as HTMLInputElement).files?.[0];
  const target = upgradeTarget.value;
  if (!file || !target) {
    return;
  }
  // 升级前备份：当前版本 jar 可先下载到本地，误升级后可用备份重装回退
  const current = rows.value.find(row => row.symbolicName === target);
  let wantBackup = false;
  try {
    wantBackup = await message.confirm(
      `升级 ${target} 前，是否先把当前版本 v${current?.version ?? "?"} 的 jar 下载到本地备份？`,
      "升级前备份",
      "先备份",
      "直接升级",
      "info",
    );
  } catch {
    wantBackup = false;
  }
  if (wantBackup) {
    try {
      await downloadBundle(target, current?.version);
    } catch (error) {
      // 备份失败不拦升级：如实告知，去留交给下一步的升级确认
      msgError(`备份下载失败：${errText(error)}`);
    }
  }
  try {
    await message.confirm(
      `用 ${file.name} 原地升级 ${target}？升级期间该插件会短暂停止。`,
      "升级插件",
      "升级",
      "取消",
      "warning",
    );
  } catch {
    return;
  }
  beginBusy(target);
  uploadingName.value = file.name;
  uploadPercent.value = 0;
  try {
    const bundle = await updateBundle(target, file, percent => {
      uploadPercent.value = percent;
    });
    msgSuccess(`已升级 ${bundle.symbolicName} 到 ${bundle.version}`);
    await reloadAll();
    // 从详情抽屉发起的升级：同步刷新抽屉，避免停留在旧版本信息
    if (inspectOpen.value && inspectName.value === target) {
      await loadInspect(target);
    }
  } catch (error) {
    msgError(errText(error));
  } finally {
    endBusy(target);
    upgradeTarget.value = "";
    uploadPercent.value = null;
    uploadingName.value = "";
  }
}

async function toggle(row: OsgiBundle): Promise<void> {
  // 系统 bundle（framework 本体）与基础设施 bundle（Gogo shell / SSHD / native 通道）
  // 都不能从这里启停：停掉它们会直接让插件运行时或远程运维通道失效。
  // 批量入口已按同一口径拦截（isBatchProtected），单个入口同样必须拦。
  if (isBatchProtected(row)) {
    msgError(`${isInfrastructure(row) ? "基础设施" : "系统"} bundle 不参与启停：${row.symbolicName}`);
    return;
  }
  beginBusy(row.symbolicName);
  try {
    if (row.state === "ACTIVE") {
      await stopBundle(row.symbolicName);
      msgSuccess(`已停止 ${row.symbolicName}`);
    } else {
      await startBundle(row.symbolicName);
      msgSuccess(`已启动 ${row.symbolicName}`);
    }
    await reloadAll();
  } catch (error) {
    msgError(errText(error));
  } finally {
    endBusy(row.symbolicName);
  }
}

async function remove(row: OsgiBundle): Promise<void> {
  // 卸载基础设施 bundle（Gogo shell / SSHD / native 通道）会直接让插件运行时或远程运维通道失效，
  // 与批量入口同口径拦截，不只依赖按钮 disabled。
  if (isBatchProtected(row)) {
    msgError(`${isInfrastructure(row) ? "基础设施" : "系统"} bundle 不参与卸载：${row.symbolicName}`);
    return;
  }
  try {
    await message.confirm(
      `确认卸载 ${row.symbolicName}？该插件提供的扩展会立即失效，jar 文件仍保留在部署目录。`,
      "卸载插件",
      "卸载",
      "取消",
      "warning",
    );
  } catch {
    return;
  }
  beginBusy(row.symbolicName);
  try {
    await uninstallBundle(row.symbolicName);
    msgSuccess(`已卸载 ${row.symbolicName}`);
    await reloadAll();
  } catch (error) {
    msgError(errText(error));
  } finally {
    endBusy(row.symbolicName);
  }
}

async function download(row: OsgiBundle): Promise<void> {
  try {
    await downloadBundle(row.symbolicName, row.version);
  } catch (error) {
    msgError(errText(error));
  }
}

/** 批量勾选的符号名集合（系统 bundle 不可选） */
const selected = ref(new Set<string>());
/** 批量操作执行中：期间禁用批量按钮与勾选 */
const batchRunning = ref(false);
/** 批量操作结果面板开关 */
const batchReportOpen = ref(false);
/** 最近一次批量操作的明细：失败项逐条展示，避免消息条截断长清单 */
const batchReport = ref<{
  label: string;
  total: number;
  ok: number;
  failures: Array<{ symbolicName: string; error: string }>;
  /** 本批操作成功的符号名（批量卸载后用于追问删除对应 jar 文件） */
  successes: string[];
  /** 卸载前记录的 符号名 → 文件名（卸载后后端不再返回 symbolicName，必须靠它定位 jar） */
  jarNames: Map<string, string>;
} | null>(null);

/** 当前筛选结果里可勾选的模块（排除系统 bundle 与基础设施 bundle） */
const selectableRows = computed(() => filteredRows.value.filter(row => !isBatchProtected(row)));

/** 是否全选（可选项非空且全部勾中） */
const allPicked = computed(
  () => selectableRows.value.length > 0 && selectableRows.value.every(row => selected.value.has(row.symbolicName)),
);

/**
 * 勾选 / 取消勾选一个模块。
 *
 * @param row bundle
 */
function togglePick(row: OsgiBundle): void {
  if (isBatchProtected(row)) {
    return;
  }
  const next = new Set(selected.value);
  if (next.has(row.symbolicName)) {
    next.delete(row.symbolicName);
  } else {
    next.add(row.symbolicName);
  }
  selected.value = next;
}

/** 全选 / 清空当前筛选结果里的可勾选模块 */
function togglePickAll(): void {
  selected.value = allPicked.value ? new Set() : new Set(selectableRows.value.map(row => row.symbolicName));
}

/** 清空勾选 */
function clearPicks(): void {
  selected.value = new Set();
}

/**
 * 批量执行启停 / 卸载。
 *
 * <p>调用后端批量端点一次提交：服务端按序逐项执行并返回逐项结果，前端只做
 * 汇总提示与一次整体刷新。相比逐个调用单插件接口，网络往返从 N 次收敛为 1 次，
 * 也消除了「逐项执行间隙里清单已变化」的竞态窗口。批量卸载不可逆，与单体
 * 卸载一样必须二次确认；确认文案把影响范围（个数与后果）写全。</p>
 *
 * @param kind 操作类型
 */
async function runBatch(kind: "start" | "stop" | "uninstall"): Promise<void> {
  const names = [...selected.value];
  if (!names.length || batchRunning.value) {
    return;
  }
  const label = kind === "start" ? "启动" : kind === "stop" ? "停止" : "卸载";
  // 防御性拦截：即使选择集被旧状态/外部事件污染，也不允许批量操作基础设施 bundle
  const blocked = names.filter(name => {
    const row = rows.value.find(item => item.symbolicName === name);
    return row ? isBatchProtected(row) : isInfrastructureName(name);
  });
  if (blocked.length > 0) {
    msgError(`基础设施 bundle 不允许批量${label}：${blocked.join("、")}`);
    clearPicks();
    return;
  }
  try {
    await message.confirm(
      `确认对 ${names.length} 个插件执行批量${label}？${
        kind === "uninstall" ? "卸载后这些插件提供的扩展会立即失效（jar 文件保留在部署目录）。" : ""
      }`,
      `批量${label}`,
      label,
      "取消",
      kind === "uninstall" ? "warning" : "info",
    );
  } catch {
    return;
  }
  batchRunning.value = true;
  names.forEach(beginBusy);
  try {
    const submit =
      kind === "start" ? batchStartBundles : kind === "stop" ? batchStopBundles : batchUninstallBundles;
    // 卸载会让后端丢失 jar 的 symbolicName（清单里变「无法识别」），
    // 删除追问必须用卸载前的 符号名 → 文件名 映射定位文件。
    const jarNames = new Map<string, string>();
    if (kind === "uninstall") {
      for (const jar of jars.value) {
        if (jar.symbolicName) jarNames.set(jar.symbolicName, jar.fileName);
      }
    }
    const result = await submit(names);
    const ok = result?.successCount ?? 0;
    const failures = (result?.items ?? []).filter(item => item.success === false);
    const failedNames = new Set(failures.map(item => item.symbolicName));
    // 仅卸载批次追问「同时删除 jar」；启停批次不涉及磁盘文件
    const successes = kind === "uninstall" ? names.filter(name => !failedNames.has(name)) : [];
    await reloadAll();
    if (!failures.length) {
      msgSuccess(`批量${label}完成：${ok} 个`);
      if (kind === "uninstall" && successes.length) {
        // 卸载只把插件摘出框架，jar 仍留在部署目录；追问是否顺手删掉文件
        await sweepUninstalledJars(successes, jarNames);
      }
    } else {
      batchReport.value = {
        label,
        total: names.length,
        ok,
        failures: failures.map(item => ({ symbolicName: item.symbolicName, error: item.error || "失败" })),
        successes,
        jarNames,
      };
      batchReportOpen.value = true;
      msgError(`批量${label}：成功 ${ok} 个，失败 ${failures.length} 个，详见结果面板`);
    }
  } catch (error) {
    msgError(errText(error));
  } finally {
    names.forEach(endBusy);
    batchRunning.value = false;
    clearPicks();
  }
}

/**
 * 字节数格式化。
 *
 * @param size 字节数，未知为 -1
 * @return 展示文本
 */
function formatSize(size: number): string {
  if (!Number.isFinite(size) || size < 0) {
    return "大小未知";
  }
  if (size < 1024) {
    return `${size} B`;
  }
  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(1)} KB`;
  }
  return `${(size / 1024 / 1024).toFixed(2)} MB`;
}

/**
 * 毫秒时间戳格式化为本地时间。
 *
 * @param ms 毫秒时间戳，未知为 0
 * @return 展示文本
 */
function formatTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) {
    return "时间未知";
  }
  const date = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}`;
}

let refreshTimer: number | undefined;

/** 搜索输入防抖：停止输入 200ms 后才应用过滤，避免逐字符全表过滤 */
watch(searchInput, value => {
  window.clearTimeout(searchTimer);
  searchTimer = window.setTimeout(() => {
    searchText.value = value;
  }, 200);
});

/** 按当前档位重启自动刷新定时器（开关切换 / 档位切换共用） */
function restartRefreshTimer(): void {
  if (refreshTimer !== undefined) {
    window.clearInterval(refreshTimer);
    refreshTimer = undefined;
  }
  if (!autoRefresh.value) {
    return;
  }
  let ticks = 0;
  refreshTimer = window.setInterval(() => {
    if (pageHidden.value) {
      return; // 页面在后台：暂停轮询，回到前台时由 visibilitychange 补刷一次
    }
    ticks += 1;
    if (ticks % 3 === 1) {
      // 每第 1/4/7… 轮全量刷新（含统计 / 快照 / 服务总线）
      void reloadAll();
    } else {
      // 其余轮次只刷易变的模块与 jar 清单；统计类低频观测数据降频跟随
      void refreshFast();
    }
  }, refreshInterval.value * 1000);
}

watch([autoRefresh, refreshInterval], () => {
  restartRefreshTimer();
});

/** 页面前后台切换：后台暂停自动刷新，回到前台立即补刷一次 */
function onPageVisibilityChange(): void {
  pageHidden.value = document.visibilityState === "hidden";
  if (!pageHidden.value && autoRefresh.value) {
    void refreshFast();
  }
}

/**
 * 全局键盘快捷键：
 * - `/` 聚焦日志搜索框；
 * - `R` 手动刷新整页数据；
 * - `Esc` 逐层关闭浮层（批量结果面板 → 模块详情抽屉）。
 *
 * <p>输入框 / 文本域 / 下拉聚焦时让路（Esc 除外），避免正常打字被劫持；
 * 修饰键组合不处理，把复杂快捷键留给系统与浏览器。</p>
 *
 * @param event 键盘事件
 */
function onGlobalKeydown(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    if (guideOpen.value) {
      guideOpen.value = false;
    } else if (recycleOpen.value) {
      recycleOpen.value = false;
    } else if (batchReportOpen.value) {
      batchReportOpen.value = false;
    } else if (inspectOpen.value) {
      inspectOpen.value = false;
    }
    return;
  }
  if (event.ctrlKey || event.altKey || event.metaKey || event.repeat) {
    return;
  }
  const target = event.target as HTMLElement | null;
  const tag = target?.tagName?.toLowerCase() ?? "";
  const typing =
    tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable === true;
  if (typing) {
    return;
  }
  if (event.key === "/") {
    event.preventDefault();
    void nextTick(() => logSearchInput.value?.focus());
  } else if (event.key === "r" || event.key === "R") {
    if (!loading.value && !globalBusy.value) {
      void reloadAll();
    }
  }
}

onMounted(() => {
  void reloadAll();
  bindLogChannel();
  document.addEventListener("visibilitychange", onPageVisibilityChange);
  window.addEventListener("keydown", onGlobalKeydown);
});

onBeforeUnmount(() => {
  viewActive = false;
  stateEventVersion += 1;
  for (const key of Object.keys(readSequences) as ReadKey[]) {
    readSequences[key] += 1;
  }
  inspectReadSeq += 1;
  if (refreshTimer !== undefined) {
    window.clearInterval(refreshTimer);
    refreshTimer = undefined;
  }
  onSvcResizeEnd();
  onArchResizeEnd();
  window.clearTimeout(searchTimer);
  window.clearTimeout(changedTimer);
  document.removeEventListener("visibilitychange", onPageVisibilityChange);
  window.removeEventListener("keydown", onGlobalKeydown);
  stopConnectedWatch?.();
  stopConnectedWatch = undefined;
  unsubscribeLog?.();
  unsubscribeLog = undefined;
  unsubscribeState?.();
  unsubscribeState = undefined;
  if (reconcileTimer !== undefined) {
    window.clearTimeout(reconcileTimer);
    reconcileTimer = undefined;
  }
  reconciliationPending.value = false;
});
</script>

<template>
  <div class="cr-page">
    <!-- 端点警示条：后端 OSGi 管理端点不可用时常驻提示（对齐生产口径） -->
    <div v-if="endpointDown" class="cr-api-warning" role="alert">
      <span aria-hidden="true">⚠</span>
      <span>{{ loadError || "OSGi 管理端点不可用，请确认后端已开启 plugin.osgi.endpoint.enabled=true" }}</span>
    </div>

    <div class="cr-grid" :class="{ 'is-log-collapsed': !logOpen }">
      <!-- ============ 左舱：框架体征 + 车辆段 ============ -->
      <aside class="cr-rail">
        <div class="cr-frame">
          <div class="cr-frame__state">
            <i
              class="cr-led"
              :class="{ 'cr-led--breath': snapshot?.frameworkActive === true && !readStates.snapshot.error }"
              :style="{ background: frameworkLedColor }"
            ></i>
            <span>{{ frameworkStatusText }}</span>
          </div>
          <div class="cr-frame__ver cr-mono">
            {{ frameworkVersionText }}
          </div>
        </div>

        <ReErrorState
          v-if="readStates.stats.error" size="compact" title="框架体征读取失败"
          :description="readErrorDescription('stats')" :loading="readStates.stats.loading"
          @retry="retryRead('stats')"
        />
        <div v-else class="cr-read-note" role="status">{{ readStateText('stats') }}</div>
        <div class="cr-meters" :aria-busy="readStates.stats.loading">
          <div v-for="m in meters" :key="m.key" class="cr-meter">
            <div class="cr-meter__top">
              <span class="cr-meter__label">{{ m.label }}</span>
              <span class="cr-meter__value cr-mono">{{ m.value }}</span>
            </div>
            <div class="cr-meter__bar">
              <i
                v-if="m.ratio !== null"
                :style="{
                  width: `${Math.round(Math.min(1, m.ratio) * 100)}%`,
                  background: m.key === 'fail' ? 'var(--status-warning)' : 'var(--brand-500)',
                }"
              ></i>
            </div>
          </div>
        </div>

        <div class="cr-section cr-trend">
          <div class="cr-section__title">
            体征趋势
            <span v-if="trendSeries" class="cr-trend__meta cr-mono">
              近 {{ trendSeries.spanMinutes }} 分钟 · {{ statHistory.length }} 点
            </span>
          </div>
          <ReErrorState
            v-if="readStates.history.error" size="compact" title="体征趋势读取失败"
            :description="readErrorDescription('history')" :loading="readStates.history.loading"
            @retry="retryRead('history')"
          />
          <div v-else class="cr-read-note" role="status">{{ readStateText('history') }}</div>
          <div v-if="historyReady && !readStates.history.error && !trendSeries" class="cr-none">暂无采样数据（默认每分钟采集一次，宿主重启后重新积累）</div>
          <template v-if="trendSeries">
            <svg
              class="cr-trend__svg"
              :viewBox="`0 0 ${TREND_W} ${TREND_H}`"
              preserveAspectRatio="none"
              role="img"
              aria-label="bundle 总数与活跃数趋势"
            >
              <line x1="0" :y1="TREND_H - 4" :x2="TREND_W" :y2="TREND_H - 4" class="cr-trend__axis" />
              <polygon :points="trendSeries.areaPts" class="cr-trend__area" />
              <polyline :points="trendSeries.totalPts" class="cr-trend__line cr-trend__line--total" />
              <polyline :points="trendSeries.activePts" class="cr-trend__line cr-trend__line--active" />
              <circle
                :cx="trendSeries.lastX"
                :cy="trendSeries.lastTotalY"
                r="3"
                fill="var(--brand-500)"
              />
              <circle
                v-if="!trendSeries.single"
                :cx="trendSeries.lastX"
                :cy="trendSeries.lastActiveY"
                r="3"
                fill="var(--status-success)"
              />
            </svg>
            <div class="cr-trend__legend">
              <span class="cr-trend__key"><i class="cr-dot" style="background: var(--brand-500)"></i>bundle 总数</span>
              <span class="cr-trend__key"><i class="cr-dot" style="background: var(--status-success)"></i>活跃数</span>
              <span class="cr-trend__peak cr-mono">峰值 {{ trendSeries.maxY }}</span>
            </div>
          </template>
        </div>

        <div class="cr-section cr-actions">
          <div class="cr-section__title">操作统计</div>
          <ReErrorState
            v-if="readStates.actions.error" size="compact" title="操作统计读取失败"
            :description="readErrorDescription('actions')" :loading="readStates.actions.loading"
            @retry="retryRead('actions')"
          />
          <div v-else class="cr-read-note" role="status">{{ readStateText('actions') }}</div>
          <div v-if="actionsReady && !readStates.actions.error && actionBars.length === 0" class="cr-none">暂无插件操作记录（上传 / 启停 / 卸载后开始累计）</div>
          <ul v-if="actionBars.length > 0" class="cr-action-stats">
            <li v-for="a in actionBars" :key="a.action" class="cr-action-stats__row">
              <span class="cr-action-stats__name cr-mono" :title="a.action">{{ a.action }}</span>
              <span class="cr-action-stats__track">
                <i class="cr-action-stats__bar" :style="{ width: `${a.percent}%` }"></i>
              </span>
              <span class="cr-action-stats__num cr-mono">{{ a.total }} 次</span>
              <span class="cr-action-stats__fail" :class="{ 'is-zero': a.failure === 0 }">败 {{ a.failure }}</span>
            </li>
          </ul>
        </div>

        <div class="cr-section">
          <div class="cr-section__title">桥接 · 验收</div>
          <ReErrorState
            v-if="readStates.snapshot.error" size="compact" title="桥接快照读取失败"
            :description="readErrorDescription('snapshot')" :loading="readStates.snapshot.loading"
            @retry="retryRead('snapshot')"
          />
          <div v-else class="cr-read-note" role="status">{{ readStateText('snapshot') }}</div>
          <div class="cr-chips">
            <span class="cr-badge" :class="{ 'is-on': snapshot?.bridgeAvailable }">
              桥接 {{ bridgeStatusText }}
            </span>
            <span class="cr-badge" :class="{ 'is-on': snapshot?.acceptanceEnabled }">
              验收 {{ acceptanceStatusText }}
            </span>
            <span class="cr-badge" :class="{ 'is-on': snapshot?.invalidateOnBundleLifecycle }">
              生命周期失效 {{ lifecycleInvalidationText }}
            </span>
          </div>
        </div>

        <div class="cr-section">
          <div class="cr-section__title">验收拒绝记录（{{ rejectedCount ?? '—' }}）</div>
          <div v-if="rejectedCount === undefined" class="cr-none">尚无拒绝记录读数</div>
          <div v-else-if="rejectedCount === 0" class="cr-none">无拒绝记录</div>
          <ul v-else class="cr-rejected">
            <li v-for="(reason, name) in snapshot?.rejected ?? {}" :key="name">
              <span class="cr-rejected__name cr-mono">{{ name }}</span>
              <span class="cr-rejected__why">{{ reason }}</span>
            </li>
          </ul>
        </div>

        <div class="cr-section">
          <div class="cr-section__title">运维</div>
          <div class="cr-ops__row">
            <span>自动刷新</span>
            <div class="cr-ops__switch">
              <el-select v-model="refreshInterval" size="small" class="cr-ops__interval" :disabled="!autoRefresh" aria-label="刷新档位">
                <ReOption v-for="s in REFRESH_OPTIONS" :key="s" :label="`${s}s`" :value="s" />
              </el-select>
              <el-switch v-model="autoRefresh" />
            </div>
          </div>
          <div class="cr-ops__row">
            <span>安装后立即启动</span>
            <el-switch v-model="installStart" aria-label="安装后立即启动" />
          </div>
          <div class="cr-ops__meta cr-mono">
            <span>{{ lastRefreshAt ? `最近刷新 ${formatTime(lastRefreshAt)}` : "尚未刷新" }}</span>
            <span v-if="pageHidden">后台暂停中</span>
          </div>
          <div class="cr-ops__btns">
            <ReButton icon="Refresh" :loading="hasPendingRead" :disabled="hasPendingRead" @click="reloadAll">手动刷新</ReButton>
            <ReButton icon="Refresh" :loading="refreshing" :disabled="refreshing || globalBusy" @click="onRefreshFramework">
              框架 Refresh
            </ReButton>
            <ReButton icon="Upload" type="primary" :disabled="globalBusy" @click="pickInstall">上传安装</ReButton>
            <ReButton icon="Guide" @click="guideOpen = true">开发说明</ReButton>
          </div>
        </div>

        <div
          class="cr-section cr-depot"
          :class="{ 'is-dock': dockHot }"
          @dragover.prevent="dockHot = true"
          @dragleave.prevent="dockHot = false"
          @drop.prevent="onDockDrop"
        >
          <div class="cr-section__title">车辆段 · 部署目录（{{ jarsReady ? filteredJars.length : '—' }}）</div>
          <div class="cr-depot__tools">
            <el-input v-model="traySearch" placeholder="搜索文件名 / 符号名" clearable size="small" />
            <ReButton
              v-if="cleanableJars.length > 0"
              size="small"
              type="danger"
              :disabled="jarBusy !== ''"
              title="清理「无法识别 / 重名副本」文件；清单失配文件仍在框架中，须先卸载"
              @click="clearAbnormalJars"
            >
              清理异常（{{ cleanableJars.length }}）
            </ReButton>
            <ReButton
              size="small"
              :type="recycleOpen ? 'primary' : 'default'"
              :disabled="jarBusy !== ''"
              title="删除的 jar 先移入部署目录 .recycle，可恢复或彻底清除"
              @click="toggleRecycle"
            >
              回收站（{{ recycleItems.length }}）
            </ReButton>
          </div>
          <div v-if="uploadPercent !== null" class="cr-depot__progress" role="status">
            <span class="cr-depot__progress-label">{{ uploadProgressLabel }}</span>
            <el-progress :percentage="uploadPercentSafe" :stroke-width="6" />
          </div>
          <ReErrorState
            v-if="readStates.jars.error" size="compact" title="部署目录读取失败"
            :description="readErrorDescription('jars')" :loading="readStates.jars.loading"
            @retry="retryRead('jars')"
          />
          <div v-else class="cr-read-note" role="status">{{ readStateText('jars') }}</div>
            <div v-if="jarsReady && !readStates.jars.error && filteredJars.length === 0" class="cr-none">{{ jars.length ? '没有匹配的 jar 文件，请调整筛选条件' : '部署目录暂无 jar 文件' }}</div>
          <ul v-if="filteredJars.length > 0" class="cr-jars">
            <li v-for="jar in filteredJars" :key="jar.fileName" class="cr-jar">
              <i class="cr-led" :style="{ background: jar.installed ? 'var(--status-success)' : 'var(--border-default)' }"></i>
              <span class="cr-jar__name cr-mono" :title="jar.symbolicName ? `${jar.fileName} — ${jar.symbolicName}` : jar.fileName">{{ jar.fileName }}</span>
              <!-- 版本与状态：部署目录常并存多个版本，必须能直接分辨 -->
              <span v-if="jar.version" class="cr-jar__ver cr-mono" :title="`版本 ${jar.version}`">v{{ jar.version }}</span>
              <span class="cr-jar__size cr-mono">{{ formatSize(jar.size) }}</span>
              <span
                v-if="jar.installed && jar.state"
                class="cr-jar__state cr-mono"
                :style="{ color: stateColor(jar.state) }"
                :title="`框架内状态：${stateText(jar.state)}`"
              >{{ stateText(jar.state) }}</span>
              <span
                v-else-if="jar.symbolicName"
                class="cr-jar__state cr-mono is-idle"
                title="文件合法但当前未安装，可直接点「安装」装进框架"
              >未安装</span>
              <span
                v-if="jarFlag(jar)"
                class="cr-jar__flag"
                :class="`is-${jarFlag(jar)!.tone}`"
                :title="jarFlag(jar)!.tip"
              >{{ jarFlag(jar)!.text }}</span>
              <!-- 已在部署目录的合法 jar 直接安装，免去重新上传 -->
              <ReButton
                v-if="!jar.installed && jar.symbolicName"
                layout="square"
                size="mini"
                icon="VideoPlay"
                type="primary"
                :tip="`把 ${jar.fileName} 装进框架（不重新上传）`"
                :loading="installingJar === jar.fileName"
                :disabled="installingJar !== '' || jarBusy === jar.fileName"
                @click="installJar(jar)"
              />
              <ReButton
                layout="square"
                size="mini"
                icon="Download"
                tip="下载备份该 jar 文件"
                :disabled="jarBusy === jar.fileName || installingJar === jar.fileName"
                @click="backupJar(jar)"
              />
              <ReButton
                layout="square"
                size="mini"
                icon="Delete"
                type="danger"
                tip="删除 jar 文件（可先下载备份；须先卸载对应插件）"
                :disabled="jar.installed || jarBusy === jar.fileName || installingJar === jar.fileName"
                @click="removeJar(jar)"
              />
            </li>
          </ul>
        </div>
      </aside>

      <!-- ============ 中舱：模块清单 + 服务总线 ============ -->
      <section class="cr-main">
        <section class="cr-focus" :class="{ 'is-collapsed': !focusOpen }" aria-label="OSGi 实时诊断">
          <div class="cr-focus__lead">
            <div class="cr-focus__eyebrow">
              <span class="cr-kicker">实时诊断</span>
              <span class="cr-mono">{{ lastRefreshAt ? formatTime(lastRefreshAt) : "等待首轮采样" }}</span>
              <!-- 折叠开关：默认折叠，把高度让给架构图与模块清单 -->
              <button
                type="button"
                class="cr-focus__toggle"
                :aria-expanded="focusOpen"
                aria-controls="osgi-focus-detail"
                :title="focusOpen ? '收起统计详情' : '展开统计详情'"
                @click="focusOpen = !focusOpen"
              >
                {{ focusOpen ? "收起" : "详情" }}
                <span class="cr-focus__toggle-caret" :class="{ 'is-open': focusOpen }" aria-hidden="true">▾</span>
              </button>
            </div>
            <!-- 折叠态：一行关键读数，仍能一眼看出框架健康度 -->
            <div v-if="!focusOpen" class="cr-focus__summary">
              <span class="cr-focus__summary-item" :class="{ 'is-alert': failedStarts.size > 0 || snapshot?.frameworkActive === false }">
                <i class="cr-led" :style="{ background: snapshot?.frameworkActive === false ? 'var(--status-error)' : 'var(--status-success)' }"></i>
                {{ frameworkStatusText }}
              </span>
              <span class="cr-focus__summary-item cr-mono">
                模块 <b>{{ stats?.totalBundles ?? (bundlesReady ? rows.length : '—') }}</b>
              </span>
              <span class="cr-focus__summary-item cr-mono">
                服务 <b>{{ serviceRegistrationCount ?? '—' }}</b>
              </span>
              <span class="cr-focus__summary-item">
                桥接 <b>{{ bridgeStatusText }}</b>
              </span>
              <span class="cr-focus__summary-item cr-mono" :class="{ 'is-alert': problemCount > 0 }">
                异常 <b>{{ problemCount }}</b>
              </span>
            </div>
            <template v-if="focusOpen">
              <h1 v-if="failedStarts.size > 0">检测到 {{ failedStarts.size }} 个启动异常</h1>
              <h1 v-else-if="snapshot?.frameworkActive === false">OSGi 框架未活跃</h1>
              <h1 v-else-if="archError">部分观测读取失败</h1>
              <h1 v-else>{{ frameworkStatusText }}</h1>
              <p v-if="failedStarts.size > 0">
                失败模块已在档案清单中标记。点击模块名可打开完整档案，点击失败原因可直接聚焦对应操作记录。
              </p>
              <p v-else-if="snapshot?.frameworkActive === false">
                当前快照显示框架未处于活跃状态，请先检查端点与宿主生命周期。
              </p>
              <p v-else-if="archError">
                读取失败的区域保留最近成功数据，可在对应区域重试；各区数据时间独立标注。
              </p>
              <p v-else-if="frameworkStatusText === 'OSGi 框架状态未知'">
                尚未取得框架活跃状态读数；下方清单、桥接和服务区域会分别显示各自的读取状态。
              </p>
              <p v-else>
                模块、桥接定义与服务登记分别读取；下方清单可打开模块档案。
              </p>
            </template>
            <div class="cr-focus__actions">
              <ReButton size="small" icon="Refresh" :loading="hasPendingRead" :disabled="hasPendingRead" @click="reloadAll">刷新快照</ReButton>
              <ReButton size="small" type="primary" :disabled="globalBusy" @click="pickInstall">上传安装</ReButton>
              <ReButton
                size="small"
                text
                :disabled="rejectedCount === undefined || rejectedCount === 0"
                @click="rejectOpen = !rejectOpen"
              >
                拒绝记录 {{ rejectedCount ?? '—' }}
              </ReButton>
            </div>
            <pre v-if="rejectOpen && rejectedCount !== undefined && rejectedCount > 0" class="cr-focus__rejected cr-mono">{{ rejectedText }}</pre>
          </div>
          <div v-if="focusOpen" id="osgi-focus-detail" class="cr-focus__signals">
            <div class="cr-signal cr-signal--primary">
              <span>模块档案</span>
              <strong class="cr-mono">{{ stats?.totalBundles ?? (bundlesReady ? rows.length : '—') }}</strong>
              <small>bundle 总数</small>
            </div>
            <div class="cr-signal">
              <span>服务映射</span>
              <strong class="cr-mono">{{ serviceRegistrationCount ?? '—' }}</strong>
              <small>当前登记</small>
            </div>
            <div class="cr-signal">
              <span>桥接状态</span>
              <strong>{{ bridgeStatusText }}</strong>
              <small>{{ snapshot?.definitionCount ?? "—" }} 个定义</small>
            </div>
            <div class="cr-signal" :class="{ 'is-alert': problemCount > 0 }">
              <span>操作时间线</span>
              <strong class="cr-mono">{{ problemCount }}</strong>
              <small>本地已接收异常 / 警告</small>
            </div>
          </div>
        </section>

        <!-- 架构预览：ReFlowGraph 实时绘制宿主 → 框架 → 模块 / 服务 → 桥接 -->
        <section class="cr-arch" aria-label="OSGi 实时架构预览">
          <div class="cr-arch__head">
            <span class="cr-arch__title">
              <span class="cr-kicker">架构预览</span>
              <strong>实时拓扑</strong>
              <span class="cr-arch__live" :class="{ 'is-off': !!archError }">
                <i
                  class="cr-led"
                  :class="{ 'cr-led--breath': archReady && !archError && !archRetrying }"
                  :style="{ background: archError ? 'var(--status-error)' : archReady ? 'var(--status-success)' : 'var(--text-tertiary)' }"
                ></i>
                {{ archRetrying ? "同步中" : archError ? "读取失败" : archReady ? "已同步" : "等待读取" }}
              </span>
            </span>
            <span
              class="cr-arch__meta cr-mono"
              title="架构图最多展开 3 个模块与 3 类服务，已选节点保持稳定；此处为完整计数"
            >
              {{ archBundleCount ?? '—' }} 模块 · {{ archServiceTypeCount ?? '—' }} 类服务 · {{ serviceRegistrationCount ?? '—' }} 条登记
              <template v-if="snapshot?.definitionCount !== undefined"> · {{ snapshot.definitionCount }} 定义</template>
            </span>
            <ReButton
              size="small"
              :icon="archOpen ? Fold : Expand"
              :aria-label="archOpen ? '收起架构预览' : '展开架构预览'"
              :aria-expanded="archOpen"
              aria-controls="osgi-arch-canvas"
              @click="toggleArch"
            >
              {{ archOpen ? "收起" : "展开" }}
            </ReButton>
          </div>
          <div v-if="archOpen" id="osgi-arch-canvas" class="cr-arch__canvas" :style="{ height: `${archHeight}px` }">
            <OsgiArchGraph
              :bundles="rows"
              :services="services"
              :snapshot="snapshot"
              :framework-version="framework?.version ?? ''"
              :loading="archRetrying"
              :bundles-ready="bundlesReady"
              :services-ready="servicesReady"
              :snapshot-ready="snapshotReady"
              :error="archError"
              :updated-at="archUpdatedAt"
              :retry-loading="archRetrying"
              @retry="retryArchitecture"
              @open-bundle="openBundleByName"
              @open-service="focusServiceType"
            />
          </div>
          <div
            v-if="archOpen"
            class="cr-arch__resizer"
            role="separator"
            aria-orientation="horizontal"
            aria-label="拖拽调整架构预览高度，双击复位"
            :title="`拖拽调整高度（当前 ${archHeight}px，双击复位）`"
            @pointerdown="onArchResizeStart"
            @dblclick="resetArchHeight"
          ></div>
        </section>

        <div class="cr-toolbar">
          <div class="cr-toolbar__identity">
            <span class="cr-kicker">模块档案</span>
            <strong>Bundle Registry</strong>
          </div>
          <el-input
            v-model="searchInput"
            placeholder="搜索符号名 / bundleId"
            clearable
            size="small"
            class="cr-search"
            :prefix-icon="Search"
          />
          <el-select v-model="filterState" size="small" class="cr-state">
            <ReOption v-for="f in lineFilters" :key="f.key" :label="f.label" :value="f.key" />
          </el-select>
          <div class="cr-sorts">
            <button
              v-for="k in SORT_OPTIONS"
              :key="k.key"
              type="button"
              class="cr-sort"
              :class="{ 'is-on': sortKey === k.key }"
              @click="sortKey = k.key"
            >
              {{ k.label }}
            </button>
          </div>
          <ReButton size="small" icon="Download" :disabled="loading || filteredRows.length === 0" @click="exportBundlesCsv">
            导出清单
          </ReButton>
        </div>

        <div v-if="selected.size > 0" class="cr-batch">
          <span>已选 <b class="cr-mono">{{ selected.size }}</b> 个模块</span>
          <ReButton size="small" :disabled="batchRunning || globalBusy" @click="runBatch('start')">批量启动</ReButton>
          <ReButton size="small" :disabled="batchRunning || globalBusy" @click="runBatch('stop')">批量停止</ReButton>
          <ReButton size="small" type="danger" :disabled="batchRunning || globalBusy" @click="runBatch('uninstall')">批量卸载</ReButton>
          <ReButton size="small" text @click="clearPicks()">取消选择</ReButton>
        </div>

        <div class="cr-head">
          <span class="cr-cb">
            <!-- 无可勾选模块时禁用并说明原因：此前点了无任何反应，像页面卡死 -->
            <el-tooltip
              :content="selectableRows.length ? '全选当前筛选结果里的可批量模块' : '当前筛选结果里没有可批量操作的模块（系统与基础设施 bundle 不参与批量）'"
              placement="top"
            >
              <input
                type="checkbox"
                :checked="allPicked"
                :disabled="selectableRows.length === 0"
                aria-label="全选模块"
                @change="togglePickAll()"
              />
            </el-tooltip>
          </span>
          <span class="cr-id">ID</span>
          <span class="cr-name">符号名</span>
          <span class="cr-ver">版本</span>
          <span class="cr-st">状态</span>
          <span class="cr-act">操作</span>
        </div>

        <ReErrorState
          v-if="readStates.bundles.error" size="compact" title="模块清单读取失败"
          :description="readErrorDescription('bundles')" :loading="readStates.bundles.loading"
          @retry="retryRead('bundles')"
        />
        <div v-else class="cr-read-note" role="status">{{ readStateText('bundles') }}</div>
        <div ref="listBody" class="cr-body" :aria-busy="readStates.bundles.loading">
          <template v-if="loading && !bundlesReady">
            <div v-for="i in 6" :key="`sk${i}`" class="cr-row">
              <span class="cr-cb"></span>
              <span class="cr-id"><i class="cr-skel" style="width: 24px"></i></span>
              <span class="cr-name"><i class="cr-skel" style="width: 60%"></i></span>
              <span class="cr-ver"><i class="cr-skel" style="width: 48px"></i></span>
              <span class="cr-st"><i class="cr-skel" style="width: 52px; height: 14px"></i></span>
              <span class="cr-act"></span>
            </div>
          </template>
          <div v-else-if="bundlesReady && !readStates.bundles.error && filteredRows.length === 0" class="cr-empty">
            <strong>{{ rows.length ? '没有匹配的模块' : '框架未返回任何模块' }}</strong>
            <span>{{ rows.length ? '调整搜索词或状态筛选后重试' : '模块清单已成功读取' }}</span>
          </div>
          <template v-else>
            <div
              v-for="row in filteredRows"
              :key="row.bundleId"
              :id="`osgi-ch-${row.bundleId}`"
              class="cr-row"
              :class="{ 'is-system': isSystem(row), 'is-infra': isInfrastructure(row), 'is-changed': changedIds.has(row.bundleId) }"
              tabindex="0"
              role="button"
              :aria-label="`${row.symbolicName} 版本 ${row.version}，状态 ${stateText(row.state)}，回车打开模块档案`"
              @keydown.enter.prevent="openInspect(row)"
              @keydown.space.prevent="openInspect(row)"
            >
              <span class="cr-cb">
                <input
                  v-if="!isBatchProtected(row)"
                  type="checkbox"
                  :checked="selected.has(row.symbolicName)"
                  :aria-label="`勾选 ${row.symbolicName}`"
                  @change="togglePick(row)"
                />
              </span>
              <span class="cr-id cr-mono">{{ row.bundleId }}</span>
              <span class="cr-name">
                <span class="cr-name__main">
                  <i
                    class="cr-led"
                    :class="{ 'cr-led--breath': row.state === 'ACTIVE' }"
                    :style="{ background: stateColor(row.state) }"
                  ></i>
                  <span class="cr-name__text is-link" title="点击查看模块详情" @click="openInspect(row)">{{ row.symbolicName }}</span>
                  <el-tooltip
                    v-if="failedStarts.has(row.symbolicName)"
                    :content="lastFailureReason(row.symbolicName) || '本会话观测到启动失败'"
                    placement="top"
                  >
                    <i
                      class="cr-name__fail"
                      title="点击聚焦该模块的失败日志"
                      @click.stop="focusModuleLogs(row.symbolicName)"
                    >!</i>
                  </el-tooltip>
                  <span
                    v-if="isInfrastructure(row) && !isSystem(row)"
                    class="cr-name__infra"
                    title="基础设施 bundle，不参与批量操作"
                  >基础设施</span>
                </span>
                <span
                  v-if="failedStarts.has(row.symbolicName)"
                  class="cr-name__reason"
                  title="点击聚焦该模块的失败日志"
                  @click.stop="focusModuleLogs(row.symbolicName)"
                >{{ lastFailureReason(row.symbolicName) || "本会话观测到启动失败" }}</span>
              </span>
              <span class="cr-ver cr-mono">{{ row.version }}</span>
              <span class="cr-st">
                <ReTag :type="stateTagType(row.state)" size="small">{{ stateText(row.state) }}</ReTag>
              </span>
              <span class="cr-act">
                <ReButton
                  layout="square"
                  size="mini"
                  :icon="row.state === 'ACTIVE' ? 'VideoPause' : 'VideoPlay'"
                  :tip="isInfrastructure(row) ? '基础设施 bundle，不参与启停' : (row.state === 'ACTIVE' ? '停止' : '启动')"
                  :disabled="isBusy(row.symbolicName) || isInfrastructure(row)"
                  @click="toggle(row)"
                />
                <ReButton
                  layout="square"
                  size="mini"
                  icon="UploadFilled"
                  :tip="isInfrastructure(row) ? '基础设施 bundle，不参与原地升级' : '原地升级（选择新版本 jar）'"
                  :disabled="isBusy(row.symbolicName) || isSystem(row) || isInfrastructure(row)"
                  @click="pickUpgrade(row.symbolicName)"
                />
                <ReButton
                  layout="square"
                  size="mini"
                  icon="Download"
                  tip="下载 jar"
                  :disabled="isBusy(row.symbolicName)"
                  @click="download(row)"
                />
                <ReButton
                  layout="square"
                  size="mini"
                  icon="Delete"
                  type="danger"
                  :tip="isInfrastructure(row) ? '基础设施 bundle，不参与卸载' : '卸载（jar 保留在部署目录）'"
                  :disabled="isBusy(row.symbolicName) || isSystem(row) || isInfrastructure(row)"
                  @click="remove(row)"
                />
              </span>
            </div>
          </template>
        </div>

        <div v-if="!bundlesReady || readStates.bundles.error" class="cr-none" role="status">{{ readStateText('bundles') }}</div>
        <div v-else-if="rows.length === 0" class="cr-none" role="status">当前没有生命周期状态可筛选</div>
        <div v-else class="cr-strip" role="group" aria-label="按生命周期状态筛选模块">
          <button
            v-for="s in stateStrip"
            :key="s.state"
            type="button"
            class="cr-strip__seg"
            :class="{ 'is-picked': filterState !== 'all' && filterState === stripFilterKey(s.state) }"
            :style="{ flex: s.count, background: stateColor(s.state) }"
            :title="`${stateText(s.state)} × ${s.count} · 点击${filterState === stripFilterKey(s.state) ? '取消' : ''}筛选`"
            :aria-label="`${stateText(s.state)} ${s.count} 个，点击筛选`"
            @click="pickStrip(s.state)"
          ></button>
        </div>

      </section>

      <!-- ============ 右舱：操作日志 / 服务总线（标签页切换，可整体折叠） ============ -->
      <aside ref="logSection" class="cr-log" :class="{ 'is-collapsed': !logOpen }">
        <!-- 折叠态：右侧竖向窄条，整条可点开；条数与异常在折叠态也能看见 -->
        <button
          v-if="!logOpen"
          type="button"
          class="cr-log__rail"
          title="展开操作日志"
          aria-label="展开操作日志"
          :aria-expanded="false"
          @click="logOpen = true"
        >
          <span class="cr-log__rail-caret" aria-hidden="true"><Expand /></span>
          <span class="cr-log__rail-title">操作日志</span>
          <span class="cr-log__rail-count cr-mono" :title="`${visibleLogs.length} 条日志`">{{ visibleLogs.length }}</span>
          <span v-if="problemCount > 0" class="cr-log__rail-problem cr-mono" :title="`${problemCount} 条异常`">
            {{ problemCount }}
          </span>
          <i
            v-if="logChannelConnected === false"
            class="cr-led cr-log__rail-offline"
            title="日志通道已断开，正在尝试重连"
            aria-label="日志通道已断开"
            style="background: var(--status-error)"
          ></i>
        </button>
        <template v-else>
          <!-- 右舱标签页：操作日志 / 服务总线（服务总线从中间底部移到这里） -->
          <ReTab
            v-model="rightTab"
            class="cr-log__tabs"
            variant="capsule"
            :tabs="rightTabs"
          />
          <template v-if="rightTab === 'log'">
          <div v-if="logChannelConnected === false" class="cr-log__offline" role="alert">
            日志通道已断开，正在尝试重连；断开期间的新日志暂无法接收
          </div>
          <!-- 从未接入通道：必须显式说明，否则「0 条」会被误读成后端没推送 -->
          <div v-else-if="!logChannelReady" class="cr-log__offline cr-log__offline--info" role="status">
            当前宿主未接入实时日志通道，操作日志不会自动推送；启停 / 安装等操作仍会真实执行并计入「操作统计」
          </div>
          <div class="cr-log__head">
            <span class="cr-log__title">操作日志</span>
            <span class="cr-log__head-right">
              <span class="cr-log__count cr-mono">
                {{ visibleLogs.length }} 条
                <template v-if="problemCount > 0">
                  · <b class="cr-log__problem">{{ problemCount }} 异常</b>
                </template>
              </span>
              <ReButton
                class="cr-log__fold"
                layout="square"
                size="mini"
                :icon="Fold"
                tip="折叠操作日志"
                @click="logOpen = false"
              />
            </span>
          </div>
          <div class="cr-log__filters">
            <el-input
              ref="logSearchInput"
              v-model="logSearch"
              size="small"
              class="cr-log__search"
              placeholder="搜索内容 / 模块（按 / 聚焦）"
              clearable
              :prefix-icon="Search"
            />
            <el-select v-model="logLevel" size="small" class="cr-log__level" aria-label="日志级别筛选">
              <ReOption label="全部级别" value="all" />
              <ReOption label="ERROR" value="ERROR" />
              <ReOption label="WARN" value="WARN" />
              <ReOption label="INFO" value="INFO" />
            </el-select>
            <el-select v-model="logAction" size="small" class="cr-log__action">
              <ReOption label="全部操作" value="all" />
              <ReOption v-for="a in logActions" :key="a" :label="a" :value="a" />
            </el-select>
            <el-select v-model="logModule" size="small" class="cr-log__module" filterable>
              <ReOption label="全部模块" value="all" />
              <ReOption v-for="m in logModules" :key="m" :label="m" :value="m" />
            </el-select>
            <label class="cr-log__only">
              <el-switch v-model="logOnlyProblem" size="small" />
              <span>仅异常</span>
            </label>
          </div>
          <div ref="logBox" class="cr-log__list" @scroll="onLogScroll">
            <div
              v-for="(l, i) in visibleLogs"
              :key="`${l.startedAt}-${i}`"
              class="cr-log__item"
              :class="[`is-${l.level.toLowerCase()}`, { 'is-open': expandedLogs.has(l) }]"
            >
              <div class="cr-log__meta">
                <span class="cr-log__time cr-mono">{{ logTime(l.startedAt) }}</span>
                <span class="cr-log__level">{{ l.level }}</span>
                <span class="cr-log__action">{{ l.action }}</span>
                <span v-if="l.duration" class="cr-log__dur cr-mono">{{ l.duration }}ms</span>
                <ReButton
                  class="cr-log__copy"
                  layout="square"
                  size="mini"
                  icon="CopyDocument"
                  tip="复制这条日志全文"
                  @click="copyLogEntry(l)"
                />
              </div>
              <div class="cr-log__msg" title="点击展开或收起全文" @click="toggleLogExpand(l)">
                {{ l.symbolicName ? `${l.symbolicName} — ` : "" }}{{ l.message }}
              </div>
            </div>
            <div v-if="visibleLogs.length === 0" class="cr-empty">暂无匹配日志</div>
          </div>
          <button v-if="!logFollow && logUnseen > 0" type="button" class="cr-log__jump" @click="resumeLogFollow">
            ↓ {{ logUnseen }} 条新日志
          </button>
          <div class="cr-log__foot">
            <ReButton size="small" icon="Download" @click="exportLogsCsv">导出 CSV</ReButton>
            <ReButton size="small" icon="Download" @click="exportLogsJson">导出 JSON</ReButton>
            <ReButton size="small" icon="Delete" type="danger" text @click="clearLogs()">清空</ReButton>
          </div>
          </template>
          <!-- 服务总线标签页：与日志共用右舱宽度，纵向铺满 -->
          <div v-else class="cr-services cr-services--panel">
            <div class="cr-services__tools">
              <el-input
                v-model="serviceSearch"
                size="small"
                class="cr-services__search"
                placeholder="搜索接口 / 实现类 / PID"
                clearable
                aria-label="搜索服务登记"
                :prefix-icon="Search"
              />
              <span class="cr-services__count cr-mono">
                {{ serviceSearch.trim() ? `${serviceGrouped.reduce((n, g) => n + g.rows.length, 0)} / ${serviceRows.length}` : serviceRows.length }} 条
              </span>
            </div>
            <ReErrorState
              v-if="readStates.services.error" size="compact" title="服务登记读取失败"
              :description="readErrorDescription('services')" :loading="readStates.services.loading"
              @retry="retryRead('services')"
            />
            <div v-else class="cr-read-note" role="status">{{ readStateText('services') }}</div>
            <div v-if="servicesReady && !readStates.services.error && serviceRows.length === 0" class="cr-none">框架尚未注册任何服务</div>
            <div
              v-else-if="servicesReady && !readStates.services.error && serviceGrouped.length === 0"
              class="cr-none"
            >没有匹配的服务，请调整搜索词</div>
            <!-- 按包分组：接口多时先定位包，再看具体接口 -->
            <div v-for="group in serviceGrouped" :key="group.pkg" class="cr-svc-group">
              <div class="cr-svc-group__head" :title="group.pkg">
                <span class="cr-svc-group__pkg cr-mono">{{ group.pkg }}</span>
                <span class="cr-svc-group__n cr-mono">{{ group.rows.length }}</span>
              </div>
              <div
                v-for="item in group.rows"
                :key="item.svc.osgiServiceId"
                class="cr-svc"
                :class="{ 'is-open': serviceOpenId === item.svc.osgiServiceId }"
                :data-osgi-svc="item.svc.osgiServiceId"
              >
                <button type="button" class="cr-svc__row" @click="toggleService(item.svc)">
                  <i class="cr-led" :style="{ background: item.effective ? 'var(--status-success)' : 'var(--border-default)' }"></i>
                  <span class="cr-svc__type cr-mono" :title="item.svc.type">{{ item.svc.type }}</span>
                  <span v-if="item.effective" class="cr-badge is-on">生效</span>
                  <span class="cr-svc__rank cr-mono">rank {{ item.svc.ranking }}</span>
                </button>
                <div v-if="serviceOpenId === item.svc.osgiServiceId" class="cr-svc__detail">
                  <div class="cr-svc__kv"><span>接口全名</span><code class="cr-mono">{{ item.svc.type }}</code></div>
                  <div class="cr-svc__kv"><span>实现类</span><code class="cr-mono">{{ item.svc.implClass || "—" }}</code></div>
                  <div class="cr-svc__kv"><span>稳定标识</span><code class="cr-mono">{{ item.svc.stableId || "—" }}</code></div>
                  <div class="cr-svc__kv"><span>服务 PID</span><code class="cr-mono">{{ item.svc.pid || "—" }}</code></div>
                  <pre class="cr-svc__props cr-mono">{{ formatProps(item.svc.properties) }}</pre>
                  <div class="cr-svc__actions">
                    <ReButton size="mini" icon="CopyDocument" @click="copyServiceType(item.svc.type)">复制接口名</ReButton>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </template>
      </aside>
    </div>

    <!-- 模块详情抽屉：基本信息 + 部署来源 + 已注册服务 + Manifest 头 -->
    <el-drawer v-model="inspectOpen" :title="inspectName || '模块详情'" size="min(480px, 100vw)" append-to-body @closed="onInspectClosed">
      <ReErrorState
        v-if="inspectError" size="compact" title="模块详情读取失败"
        :description="`${inspectError} · ${inspectReadNote}`" :loading="inspectLoading"
        @retry="retryInspect"
      />
      <div v-else class="cr-read-note" role="status">{{ inspectReadNote }}</div>
      <template v-if="inspectDetail">
        <div class="cr-drawer__actions">
          <ReButton
            size="small"
            :icon="inspectRow?.state === 'ACTIVE' ? 'VideoPause' : 'VideoPlay'"
            :tip="inspectToggleTip"
            :disabled="inspectToggleBlocked || isBusy(inspectName)"
            @click="inspectToggle"
          >
            {{ inspectRow?.state === 'ACTIVE' ? '停止' : '启动' }}
          </ReButton>
          <ReButton
            size="small" icon="UploadFilled"
            :tip="inspectProtectedContext"
            :disabled="!inspectRow || inspectIsSystem || inspectIsInfrastructure || isBusy(inspectName)"
            @click="inspectUpgrade"
          >
            升级
          </ReButton>
          <ReButton size="small" icon="Download" :disabled="!inspectRow" @click="inspectDownload">
            下载备份
          </ReButton>
          <ReButton
            size="small" icon="Delete" type="danger"
            :tip="inspectProtectedContext"
            :disabled="!inspectRow || inspectIsSystem || inspectIsInfrastructure || isBusy(inspectName)"
            @click="inspectUninstall"
          >
            卸载
          </ReButton>
        </div>
        <div class="cr-drawer__section">
          <div class="cr-drawer__title">基本信息</div>
          <div class="cr-kv"><span>bundleId</span><code class="cr-mono">{{ inspectDetail.bundleId ?? "—" }}</code></div>
          <div class="cr-kv"><span>符号名</span><code class="cr-mono">{{ inspectDetail.symbolicName || '—' }}</code></div>
          <div class="cr-kv"><span>版本</span><code class="cr-mono">{{ inspectDetail.version || '—' }}</code></div>
          <div class="cr-kv">
            <span>状态</span>
            <ReTag :type="stateTagType(inspectDetail.state ?? '')" size="small">{{ stateText(inspectDetail.state ?? "") }}</ReTag>
          </div>
          <div class="cr-kv"><span>安装位置</span><code class="cr-mono cr-kv__wrap">{{ inspectDetail.location || '—' }}</code></div>
        </div>
        <div class="cr-drawer__section">
          <div class="cr-drawer__title">
            未满足依赖
            <template v-if="inspectUnresolved.length">（{{ inspectUnresolved.length }}）</template>
          </div>
          <!-- 诊断：state 只说明「没起来」，这里说明「缺什么」 -->
          <div v-if="inspectDetail.state === 'ACTIVE'" class="cr-none">模块运行中，依赖均已满足</div>
          <div v-else-if="!inspectUnresolved.length" class="cr-none">
            未检测到未满足的依赖（可能从未解析，或依赖由宿主类加载提供）
          </div>
          <ul v-else class="cr-unresolved">
            <li v-for="(req, i) in inspectUnresolved" :key="`${req.type}-${i}`">
              <span class="cr-unresolved__why">{{ req.reason }}</span>
              <code class="cr-unresolved__ns cr-mono" :title="req.filter">{{ req.type }}</code>
            </li>
          </ul>
        </div>
        <div class="cr-drawer__section">
          <div class="cr-drawer__title">部署目录 jar</div>
          <ReErrorState
            v-if="readStates.jars.error" size="compact" title="部署目录读取失败"
            :description="readErrorDescription('jars')" :loading="readStates.jars.loading"
            @retry="retryRead('jars')"
          />
          <div v-else class="cr-read-note" role="status">{{ readStateText('jars') }}</div>
          <div v-if="inspectJar" class="cr-kv">
            <span>文件</span>
            <code class="cr-mono cr-kv__wrap">
              {{ inspectJar.fileName }}（{{ formatSize(inspectJar.size) }} · {{ formatTime(inspectJar.lastModified) }}）
            </code>
          </div>
          <div v-else-if="jarsReady" class="cr-none">部署目录中没有该符号名的 jar 文件</div>
        </div>
        <div class="cr-drawer__section">
          <div class="cr-drawer__title">已注册服务（{{ inspectDetail.registeredServiceTypes ? inspectServiceTypes.length : '—' }}）</div>
          <div v-if="!inspectDetail.registeredServiceTypes" class="cr-none">详情未提供服务登记读数</div>
          <div v-else-if="inspectServiceTypes.length === 0" class="cr-none">该模块未注册任何服务</div>
          <ul v-else class="cr-drawer__list">
            <li v-for="t in inspectServiceTypes" :key="t" class="cr-mono">{{ t }}</li>
          </ul>
        </div>
        <div class="cr-drawer__section">
          <div class="cr-drawer__title">Manifest 头（{{ inspectDetail.headers ? inspectHeaders.length : '—' }}）</div>
          <div v-if="!inspectDetail.headers" class="cr-none">详情未提供 Manifest 头</div>
          <div v-else-if="inspectHeaders.length === 0" class="cr-none">无 Manifest 头</div>
          <div v-for="g in manifestGroups.groups" :key="g.key" class="cr-manifest__group">
            <div class="cr-manifest__label">{{ g.label }}（{{ g.entries.length }}）</div>
            <div class="cr-manifest__items">
              <span
                v-for="e in g.entries"
                :key="`${g.key}-${e.name}`"
                class="cr-manifest__chip cr-mono"
                :title="e.attrs ? `${e.name};${e.attrs}` : e.name"
              >
                {{ e.name }}<i v-if="e.attrs" class="cr-manifest__attr">{{ e.attrs }}</i>
              </span>
            </div>
          </div>
          <div v-for="[k, v] in manifestGroups.others" :key="k" class="cr-kv">
            <span class="cr-mono">{{ k }}</span>
            <code class="cr-mono cr-kv__wrap">{{ v }}</code>
          </div>
        </div>
      </template>
      <div v-else-if="!inspectLoading && !inspectError" class="cr-none">未读取到模块详情</div>
    </el-drawer>

    <!-- 批量操作结果面板：失败项逐条留痕（消息条放不下长清单） -->
    <el-dialog v-model="batchReportOpen" title="批量操作结果" width="540px" append-to-body>
      <div v-if="batchReport" class="cr-report">
        <div class="cr-report__summary">
          {{ batchReport.label }} {{ batchReport.total }} 个：成功 <b class="cr-mono">{{ batchReport.ok }}</b> 个，失败
          <b class="cr-mono cr-report__fail">{{ batchReport.failures.length }}</b> 个
        </div>
        <div class="cr-report__head">
          <span>模块</span>
          <span>结果</span>
          <span>原因</span>
        </div>
        <div class="cr-report__body">
          <div v-for="f in batchReport.failures" :key="f.symbolicName" class="cr-report__row">
            <span class="cr-mono">{{ f.symbolicName }}</span>
            <span class="cr-report__fail">失败</span>
            <span class="cr-report__why">{{ f.error }}</span>
          </div>
        </div>
      </div>
      <template #footer>
        <ReButton
          v-if="batchReport?.successes.length"
          type="danger"
          :disabled="jarBusy !== ''"
          @click="deleteReportedJars"
        >
          同时删除 jar 文件（{{ batchReport.successes.length }}）
        </ReButton>
        <ReButton @click="batchReportOpen = false">关闭</ReButton>
      </template>
    </el-dialog>

    <!-- 回收站：从车辆段按钮弹出（左舱太窄，挪到弹窗里才好读文件名与删除时间） -->
    <ReDialog
      v-model="recycleOpen"
      title="回收站 · .recycle"
      width="680px"
      :footer-hidden="true"
      destroy-on-close
    >
      <div class="cr-recycle">
        <div class="cr-recycle__head">
          <span class="cr-recycle__title">已删除的 jar（{{ recycleItems.length }}）</span>
          <span class="cr-recycle__hint">恢复后重新进入热部署扫描；彻底删除不可恢复</span>
          <!-- 操作按钮统一右对齐（AGENTS.md 十六） -->
          <div class="cr-recycle__actions">
            <ReButton
              v-if="selectedRecycle.size > 0"
              size="mini"
              type="danger"
              icon="Delete"
              :disabled="recycleBusy !== ''"
              @click="purgeSelectedRecycle"
            >
              彻底删除所选（{{ selectedRecycle.size }}）
            </ReButton>
            <ReButton
              size="mini"
              icon="Refresh"
              :loading="recycleLoading"
              :disabled="recycleLoading || recycleBusy !== ''"
              @click="loadRecycleJars"
            >
              刷新
            </ReButton>
          </div>
        </div>
        <div class="cr-recycle__search">
          <el-input
            v-model="recycleSearch"
            size="small"
            placeholder="搜索文件名 / 符号名"
            clearable
            aria-label="搜索回收站"
            :prefix-icon="Search"
          />
          <span class="cr-recycle__count cr-mono">
            {{ filteredRecycleItems.length }} / {{ recycleItems.length }}
          </span>
        </div>
        <div v-if="recycleLoading && recycleItems.length === 0" class="cr-recycle__loading">
          <i v-for="n in 3" :key="n" class="cr-skel" style="height: 34px"></i>
        </div>
        <div v-else-if="recycleItems.length === 0" class="cr-none">
          回收站是空的。删除部署目录里的 jar 时会先移入 .recycle，可在这里恢复。
        </div>
        <div v-else-if="filteredRecycleItems.length === 0" class="cr-none">
          没有匹配的文件，请调整搜索词
        </div>
        <ul v-else class="cr-recycle__list">
          <li v-for="item in filteredRecycleItems" :key="item.fileName" class="cr-recycle__item">
            <input
              type="checkbox"
              class="cr-recycle__cb"
              :checked="selectedRecycle.has(item.fileName)"
              :aria-label="`选择 ${item.originalName}`"
              @change="toggleRecyclePick(item)"
            />
            <i class="cr-led" :style="{ background: 'var(--status-warning)' }"></i>
            <span class="cr-jar__name cr-mono" :title="item.fileName">{{ item.originalName }}</span>
            <span class="cr-jar__size cr-mono">{{ formatSize(item.size) }}</span>
            <span class="cr-recycle__meta">
              <span v-if="item.symbolicName" class="cr-mono">
                {{ item.symbolicName }}{{ item.version ? ` ${item.version}` : "" }}
              </span>
              <span>{{ formatTime(item.deletedAt) }} 删除</span>
            </span>
            <ReButton
              size="mini"
              icon="RefreshLeft"
              tip="恢复到部署目录"
              :disabled="recycleBusy !== ''"
              @click="restoreRecycleItem(item)"
            >
              恢复
            </ReButton>
            <ReButton
              size="mini"
              icon="Delete"
              type="danger"
              tip="彻底删除（不可恢复）"
              :disabled="recycleBusy !== ''"
              @click="purgeRecycleItem(item)"
            >
              彻底删除
            </ReButton>
          </li>
        </ul>
      </div>
    </ReDialog>

    <!-- 开发说明：插件实现四步 + 示例 jar，抽屉比弹窗更适合放长文档与代码块 -->
    <ReDrawer
      v-model="guideOpen"
      title="插件开发说明"
      size="720px"
      footer-hidden
    >
      <div class="cr-guide">
        <div class="cr-guide__lead">
          <p>
            一个插件就是一个标准 OSGi bundle：打包成 jar 丢进部署目录（或点「上传安装」）即可被发现。
            下面是最小可用插件的完整四步，跟着做就能得到一个能被本页识别的插件。
          </p>
          <div class="cr-guide__demo">
            <span>
              不想从零写？先下载示例 jar（<code class="cr-mono">demo.jar</code>），点「上传安装」装进来，
              看它出现在模块档案里。示例启动后会在 OSGi 框架注册 <code class="cr-mono">GreetingService</code>；
              当前服务总线只展示宿主可识别的接口，自带接口的注册可通过 <code class="cr-mono">/osgi/stats</code>
              的 <code class="cr-mono">registeredServiceTypes</code> 核对。
            </span>
            <a class="cr-guide__dl" :href="demoJarHref" download="demo.jar">
              <ReButton size="small" icon="Download">下载 demo.jar</ReButton>
            </a>
          </div>
        </div>

        <section class="cr-guide__step">
          <h3>① 定义服务接口（示例 bundle 自带并导出）</h3>
          <p>
            下载的示例把 <code class="cr-mono">demo.api</code> 放在 bundle 内，通过
            <code class="cr-mono">Export-Package</code> 导出，因此可直接安装。
            接入宿主已有契约时，才改为导入宿主已导出的接口包，并从插件中排除该契约的重复类。
            要引用 chua 契约类型时依赖 <code class="cr-mono">com.chua:utils-support-osgi-bundle-starter</code>（
            <code class="cr-mono">provided</code> 作用域），<b>不要</b>依赖
            <code class="cr-mono">spring-support-osgi-starter</code> 或
            <code class="cr-mono">utils-support-osgi-starter</code>，否则 Felix、SSHD、Spring 装配会被整包拖进插件。
          </p>
          <pre class="cr-guide__code cr-mono">package demo.api;

public interface GreetingService {
    String greet(String name);
}</pre>
        </section>

        <section class="cr-guide__step">
          <h3>② 写 Activator：start 注册服务，stop 注销</h3>
          <p>
            <code class="cr-mono">service.ranking</code> 决定宿主按类型取服务时取谁（取最高者）。
            <code class="cr-mono">stop</code> 里必须注销，否则卸载后框架里会残留失效服务。
          </p>
          <pre class="cr-guide__code cr-mono">package demo.impl;

import demo.api.GreetingService;
import org.osgi.framework.BundleActivator;
import org.osgi.framework.BundleContext;
import org.osgi.framework.ServiceRegistration;

import java.util.Hashtable;

public class DemoActivator implements BundleActivator {

    private ServiceRegistration&lt;GreetingService&gt; registration;

    @Override
    public void start(BundleContext context) {
        Hashtable&lt;String, Object&gt; props = new Hashtable&lt;&gt;();
        props.put("service.ranking", 100);
        registration = context.registerService(
                GreetingService.class,
                name -&gt; "你好，" + name + "，这是 demo 插件",
                props);
    }

    @Override
    public void stop(BundleContext context) {
        if (registration != null) {
            registration.unregister();
            registration = null;
        }
    }
}</pre>
        </section>

        <section class="cr-guide__step">
          <h3>③ 写 MANIFEST.MF：四个头缺一不可</h3>
          <p>
            <code class="cr-mono">Bundle-SymbolicName</code> 与
            <code class="cr-mono">Bundle-Version</code> 决定模块在档案里的身份，
            <code class="cr-mono">Bundle-Activator</code> 是启动入口，
            <code class="cr-mono">Import-Package</code> 声明要借用的宿主包（缺了接口包就会解析失败）。
          </p>
          <pre class="cr-guide__code cr-mono">Manifest-Version: 1.0
Bundle-ManifestVersion: 2
Bundle-SymbolicName: demo.greeting;singleton:=true
Bundle-Version: 1.0.0
Bundle-Name: Demo Greeting Plugin
Bundle-Activator: demo.impl.DemoActivator
Export-Package: demo.api;version="1.0.0"
Import-Package: org.osgi.framework
Require-Capability: osgi.ee;filter:="(&amp;(osgi.ee=JavaSE)(version=17))"</pre>
        </section>

        <section class="cr-guide__step">
          <h3>④ 打包并安装</h3>
          <p>
            用 <code class="cr-mono">jar --create --file demo.jar --manifest MANIFEST.MF -C classes .</code>
            打包，然后回到本页点「上传安装」或直接把 jar 拖到「车辆段 · 部署目录」区域。
            装好后模块档案里会多出 <code class="cr-mono">demo.greeting</code>，
            服务总线里会多一条 <code class="cr-mono">demo.api.GreetingService</code> 登记。
          </p>
        </section>

        <section class="cr-guide__step">
          <h3>可选：让宿主按 @Spi 索引发现插件实现</h3>
          <p>
            除 OSGi 服务外，插件还可以按 chua 的 <code class="cr-mono">@Spi</code> 扩展点被宿主发现：
            实现类标 <code class="cr-mono">@Spi("名字")</code>，并在 jar 内加一行索引
            <code class="cr-mono">META-INF/extensions/&lt;接口全限定名&gt;</code>，内容是实现类的全限定名。
            <b>不标 @Spi 时索引照读、实现被静默丢弃</b>，这是最常见的「bundle 已 ACTIVE 但注册表里没有」的原因。
          </p>
          <pre class="cr-guide__code cr-mono">META-INF/extensions/demo.api.GreetingService
demo.impl.DefaultGreetingService</pre>
        </section>
      </div>
    </ReDrawer>

    <!-- 隐藏文件入口：安装 / 升级共用（拖拽安装走同一处理链） -->
    <input ref="installInput" type="file" accept=".jar" hidden @change="onInstallFile" />
    <input ref="upgradeInput" type="file" accept=".jar" hidden @change="onUpgradeFile" />
  </div>
</template>

<style scoped>
/* ===== 页面地基（自包含，不依赖 lab-base.css；颜色全部取自 koi 设计令牌） ===== */
.cr-page {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--bg-page);
  color: var(--text-primary);
  min-height: 300px;
  box-sizing: border-box;
}

.cr-mono {
  font-family: ui-monospace, "Cascadia Mono", Consolas, "Courier New", monospace;
  font-variant-numeric: tabular-nums;
}

.cr-api-warning {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
  padding: 8px 14px;
  border: 1px solid var(--status-error-border);
  background: var(--status-error-bg);
  color: var(--status-error-text);
  border-radius: var(--radius-md);
  font-size: 13px;
}

.cr-grid {
  display: grid;
  grid-template-columns: minmax(220px, 242px) minmax(0, 1fr) minmax(300px, 340px);
  gap: 10px;
  align-items: stretch;
  flex: 1;
  min-height: 0;
}
/* 日志舱折叠：右列收成窄条，中舱自动吃掉空间 */
.cr-grid.is-log-collapsed {
  grid-template-columns: minmax(220px, 242px) minmax(0, 1fr) 44px;
}

/* 三舱共同的面板底 */
.cr-rail,
.cr-main,
.cr-log {
  min-width: 0;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
}

/* 状态 LED */
.cr-led {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}
.cr-led--breath {
  animation: cr-breathe 1.6s ease-in-out infinite;
}
@keyframes cr-breathe {
  0%,
  100% {
    box-shadow: var(--pulse-online-glow-in);
  }
  50% {
    box-shadow: var(--pulse-online-glow-out);
  }
}

/* 小徽标 */
.cr-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 18px;
  padding: 0 7px;
  border-radius: 9px;
  font-size: 11px;
  line-height: 1;
  border: 1px solid var(--border-default);
  background: var(--bg-fill);
  color: var(--text-tertiary);
  white-space: nowrap;
}
.cr-badge.is-on {
  background: var(--sev-p3-bg);
  color: var(--sev-p3-text);
  border-color: var(--sev-p3-border);
}

/* 空态 */
.cr-empty {
  padding: 42px 16px;
  text-align: center;
  color: var(--text-tertiary);
  font-size: 13px;
}
.cr-empty strong {
  display: block;
  font-size: 15px;
  color: var(--text-secondary);
  margin-bottom: 6px;
  font-weight: 600;
}

/* 骨架屏 */
.cr-skel {
  display: block;
  height: 12px;
  border-radius: var(--radius-sm);
  background: linear-gradient(90deg, var(--bg-fill) 25%, var(--bg-hover) 50%, var(--bg-fill) 75%);
  background-size: 200% 100%;
  animation: cr-shimmer 1.4s ease-in-out infinite;
}
@keyframes cr-shimmer {
  0% {
    background-position: 200% 0;
  }
  100% {
    background-position: -200% 0;
  }
}

/* ===== 左舱 ===== */
.cr-rail {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 14px;
  min-height: 0;
  overflow-y: auto;
}
.cr-frame {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--border-subtle);
}
.cr-frame__state {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
  font-size: 14px;
}
.cr-frame__ver {
  font-size: 12px;
  color: var(--text-tertiary);
}
.cr-meters {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.cr-meter__top {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--text-secondary);
  margin-bottom: 4px;
}
.cr-meter__value {
  color: var(--text-primary);
  font-weight: 600;
}
.cr-meter__bar {
  height: 4px;
  border-radius: 2px;
  background: var(--bg-fill);
  overflow: hidden;
}
.cr-meter__bar i {
  display: block;
  height: 100%;
  border-radius: 2px;
  transition: width 0.4s var(--ease-out);
}
.cr-section__title {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
  color: var(--text-tertiary);
  margin-bottom: 8px;
}
.cr-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.cr-none {
  font-size: 12px;
  color: var(--text-tertiary);
}
.cr-read-note {
  color: var(--text-tertiary);
  font-size: 11px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
/* ---- 体征趋势（内联 SVG 折线） ---- */
.cr-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  margin-right: 4px;
  vertical-align: middle;
}
.cr-trend__meta {
  font-weight: 400;
  letter-spacing: 0;
  margin-left: 6px;
  color: var(--text-tertiary);
}
.cr-trend__svg {
  display: block;
  width: 100%;
  height: 96px;
}
.cr-trend__axis {
  stroke: var(--border-subtle);
  stroke-width: 1;
}
.cr-trend__area {
  fill: var(--brand-500);
  fill-opacity: 0.12;
  stroke: none;
}
.cr-trend__line {
  fill: none;
  stroke-width: 2;
  stroke-linejoin: round;
  stroke-linecap: round;
}
.cr-trend__line--total {
  stroke: var(--brand-500);
}
.cr-trend__line--active {
  stroke: var(--status-success);
}
.cr-trend__legend {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 6px;
  font-size: 11px;
  color: var(--text-tertiary);
}
.cr-trend__key {
  display: inline-flex;
  align-items: center;
}
.cr-trend__peak {
  margin-left: auto;
}
/* ---- 操作统计（横向条形） ---- */
.cr-action-stats {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.cr-action-stats__row {
  display: grid;
  grid-template-columns: 88px 1fr auto auto;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}
.cr-action-stats__name {
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cr-action-stats__track {
  display: block;
  height: 8px;
  border-radius: 4px;
  background: var(--bg-fill);
  overflow: hidden;
}
.cr-action-stats__bar {
  display: block;
  height: 100%;
  border-radius: 4px;
  background: var(--brand-500);
  transition: width 0.4s var(--ease-out);
}
.cr-action-stats__num {
  color: var(--text-secondary);
}
.cr-action-stats__fail {
  color: var(--status-error);
  min-width: 34px;
  text-align: right;
}
.cr-action-stats__fail.is-zero {
  color: var(--text-tertiary);
  opacity: 0.6;
}
.cr-rejected {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cr-rejected li {
  padding: 8px 10px;
  border: 1px solid var(--sev-p1-border);
  background: var(--sev-p1-bg);
  border-radius: var(--radius-sm);
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.cr-rejected__name {
  font-size: 11px;
  font-weight: 600;
  color: var(--sev-p1-text);
  word-break: break-all;
}
.cr-rejected__why {
  font-size: 12px;
  color: var(--text-secondary);
}
.cr-ops__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
  color: var(--text-secondary);
}
.cr-ops__btns {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 10px;
}
.cr-ops__btns > * {
  flex: 1 1 180px;
  min-width: 0;
}
.cr-ops__btns :deep(.el-button) {
  width: 100%;
  margin-left: 0;
}
.cr-ops__switch {
  display: flex;
  align-items: center;
  gap: 8px;
}
.cr-ops__interval {
  width: 76px;
}
.cr-ops__meta {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
  margin-top: 8px;
  font-size: 12px;
  color: var(--text-tertiary);
}

/* 模块详情抽屉（append-to-body，内容元素仍带 scoped 属性） */
.cr-drawer__section {
  margin-bottom: 18px;
}
.cr-drawer__title {
  margin-bottom: 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}
.cr-drawer__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
  margin-bottom: 18px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--border-subtle);
}
.cr-drawer__actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.cr-kv {
  display: flex;
  align-items: baseline;
  gap: 10px;
  padding: 3px 0;
  font-size: 12.5px;
}
.cr-kv > span:first-child {
  flex: 0 0 84px;
  color: var(--text-secondary);
}
.cr-kv code {
  font-family: inherit;
}
.cr-kv__wrap {
  word-break: break-all;
  white-space: pre-wrap;
}
.cr-drawer__list {
  margin: 0;
  padding: 0;
  list-style: none;
}
.cr-drawer__list li {
  padding: 3px 0;
  font-size: 12.5px;
  word-break: break-all;
}

/* 车辆段（拖拽投放下通电高亮） */
.cr-depot {
  /* 左栏是 flex 列 + overflow:auto，本区块必须禁止被压缩：
     min-height:0 + flex-shrink:1 会在上方区块占满高度时把整块压成 0px，
     部署目录连标题都看不见（实测 rail 677px 时 height=0）。 */
  flex: 0 0 auto;
  min-height: 0;
}
.cr-depot.is-dock {
  outline: 2px dashed var(--brand-400);
  outline-offset: -2px;
  border-radius: var(--radius-md);
  background: var(--brand-50);
}
.cr-depot__tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}
.cr-depot__tools .el-input {
  flex: 1 1 100%;
  min-width: 0;
}
.cr-depot__progress {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0 0 8px;
  padding: 6px 8px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: var(--brand-50);
}
.cr-depot__progress-label {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: var(--text-secondary);
}
.cr-depot__progress .el-progress {
  flex: 1;
  min-width: 0;
}
.cr-jars {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 220px;
  overflow-y: auto;
}
.cr-jar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 6px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
}
.cr-jar__name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: var(--text-secondary);
}
.cr-jar__size {
  flex-shrink: 0;
  font-size: 10px;
  color: var(--text-tertiary);
}
/* 版本：部署目录常并存多版本，留出固定宽度避免行内跳动 */
.cr-jar__ver {
  flex-shrink: 0;
  font-size: 10px;
  color: var(--text-secondary);
  font-variant-numeric: tabular-nums;
}
/* 状态：已安装按生命周期配色，未安装用弱化色 */
.cr-jar__state {
  flex-shrink: 0;
  font-size: 10px;
  white-space: nowrap;
}
.cr-jar__state.is-idle {
  color: var(--text-tertiary);
}
.cr-jar__flag {
  flex-shrink: 0;
  font-size: 10px;
  line-height: 1;
  padding: 2px 5px;
  border-radius: 8px;
  border: 1px solid var(--border-default);
  background: var(--bg-fill);
  color: var(--text-secondary);
}
.cr-jar__flag.is-warning {
  background: var(--sev-p2-bg);
  color: var(--sev-p2-text);
  border-color: var(--sev-p2-border);
}
.cr-jar__flag.is-danger {
  background: var(--sev-p1-bg);
  color: var(--sev-p1-text);
  border-color: var(--sev-p1-border);
}

/* 回收站弹窗（.recycle 内的已删 jar） */
.cr-recycle {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cr-recycle__head {
  display: flex;
  align-items: center;
  gap: 8px;
}
/* 操作按钮统一右对齐（AGENTS.md 十六） */
.cr-recycle__actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}
.cr-recycle__search {
  display: flex;
  align-items: center;
  gap: 8px;
}
.cr-recycle__count {
  flex-shrink: 0;
  font-size: 10.5px;
  color: var(--text-tertiary);
}
.cr-recycle__cb {
  flex-shrink: 0;
  margin: 0;
}
.cr-recycle__title {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-secondary);
}
.cr-recycle__hint {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: var(--text-tertiary);
}
.cr-recycle__loading {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.cr-recycle__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 52vh;
  overflow-y: auto;
}
.cr-recycle__item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
}
.cr-recycle__item .cr-jar__name {
  flex: 1;
  min-width: 0;
}
.cr-recycle__meta {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  font-size: 10px;
  line-height: 1.2;
  color: var(--text-tertiary);
}

/* 开发说明抽屉 */
.cr-guide {
  display: flex;
  flex-direction: column;
  gap: 18px;
  padding: 18px 24px 28px;
  font-size: 13px;
  line-height: 1.7;
  color: var(--text-secondary);
}
.cr-guide__lead {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.cr-guide p {
  margin: 0;
}
.cr-guide__demo {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 12px 14px;
  border: 1px dashed var(--border-default);
  border-radius: var(--radius-md);
  background: var(--bg-fill);
}
.cr-guide__demo > span {
  flex: 1;
  min-width: 0;
}
.cr-guide__dl {
  flex-shrink: 0;
  text-decoration: none;
}
.cr-guide__step {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cr-guide__step h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}
.cr-guide code {
  padding: 1px 5px;
  border-radius: var(--radius-sm);
  background: var(--bg-fill);
  color: var(--text-primary);
  font-size: 12px;
}
.cr-guide__code {
  margin: 0;
  padding: 12px 14px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-fill);
  color: var(--text-primary);
  font-size: 12px;
  line-height: 1.6;
  overflow-x: auto;
  white-space: pre;
}

/* ===== 中舱 ===== */
.cr-main {
  display: flex;
  flex-direction: column;
  min-height: 0;
  /* 高度不足（如 1600×900 笔记本上架构预览占 340px）时，中舱整体滚动而不是把
     模块清单压成 0 高——压扁会让模块行与批量工具条一起消失。 */
  overflow-y: auto;
  overflow-x: hidden;
}
.cr-focus {
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(230px, 0.9fr);
  gap: 18px;
  padding: 16px 16px 15px 18px;
  border-bottom: 1px solid var(--border-subtle);
  border-left: 3px solid var(--brand-500);
  background: var(--bg-elevated);
}
/* 折叠态：单列，只留一行关键读数，把高度让给架构图与模块清单 */
.cr-focus.is-collapsed {
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
  padding: 10px 16px 10px 18px;
}
.cr-focus__toggle {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin-left: 4px;
  padding: 1px 6px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-tertiary);
  font-size: 10.5px;
  line-height: 1.5;
  cursor: pointer;
  transition: color 0.15s var(--ease-out), border-color 0.15s var(--ease-out);
}
.cr-focus__toggle:hover {
  color: var(--brand-500);
  border-color: var(--brand-500);
}
.cr-focus__toggle:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}
.cr-focus__toggle-caret {
  display: inline-block;
  transition: transform 0.18s var(--ease-out);
}
.cr-focus__toggle-caret.is-open {
  transform: rotate(180deg);
}
/* 折叠态的一行读数 */
.cr-focus__summary {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px 16px;
  margin: 6px 0 0;
  font-size: 12px;
  color: var(--text-secondary);
}
.cr-focus__summary-item {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  white-space: nowrap;
}
.cr-focus__summary-item b {
  color: var(--text-primary);
  font-weight: 600;
}
.cr-focus__summary-item.is-alert,
.cr-focus__summary-item.is-alert b {
  color: var(--status-error);
}
.cr-focus__summary .cr-led {
  align-self: center;
}
.cr-focus__lead {
  min-width: 0;
}
.cr-focus__eyebrow,
.cr-toolbar__identity {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--text-tertiary);
  font-size: 11px;
}
.cr-focus__eyebrow .cr-mono {
  margin-left: auto;
  font-size: 10px;
}
.cr-kicker {
  color: var(--brand-500);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}
.cr-focus h1 {
  margin: 7px 0 5px;
  color: var(--text-primary);
  font-size: 20px;
  line-height: 1.25;
  letter-spacing: -0.02em;
}
.cr-focus p {
  max-width: 600px;
  margin: 0;
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1.65;
}
.cr-focus__actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  margin-top: 12px;
}
.cr-focus__actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.cr-focus__rejected {
  max-height: 96px;
  margin: 10px 0 0;
  padding: 8px 10px;
  overflow: auto;
  border: 1px solid var(--sev-p1-border);
  border-radius: var(--radius-sm);
  background: var(--sev-p1-bg);
  color: var(--sev-p1-text);
  font-size: 10px;
  white-space: pre-wrap;
}
.cr-focus__signals {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 7px;
  align-content: center;
  min-width: 0;
}
.cr-signal {
  display: flex;
  min-width: 0;
  min-height: 62px;
  flex-direction: column;
  justify-content: center;
  gap: 3px;
  padding: 9px 10px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: var(--bg-container);
}
.cr-signal span,
.cr-signal small {
  overflow: hidden;
  color: var(--text-tertiary);
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cr-signal strong {
  color: var(--text-primary);
  font-size: 17px;
  line-height: 1.1;
}
.cr-signal--primary strong {
  color: var(--brand-500);
}
.cr-signal.is-alert {
  border-color: var(--sev-p2-border);
  background: var(--sev-p2-bg);
}
.cr-signal.is-alert strong {
  color: var(--sev-p2-text);
}
/* 架构预览：诊断头与模块工具条之间的实时拓扑带 */
.cr-arch {
  flex: 0 0 auto;
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-container);
}
.cr-arch__head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 14px;
  background: var(--bg-elevated);
  color: var(--text-secondary);
  font-size: 12px;
}
.cr-arch__title {
  display: flex;
  flex: 0 0 auto;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}
.cr-arch__title strong {
  color: var(--text-primary);
  font-size: 12px;
  font-weight: 650;
  white-space: nowrap;
}
.cr-arch__live {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--text-tertiary);
  font-size: 10px;
  white-space: nowrap;
}
.cr-arch__live .cr-led {
  width: 6px;
  height: 6px;
}
.cr-arch__live.is-off {
  color: var(--status-error-text);
}
.cr-arch__meta {
  margin-left: auto;
  overflow: hidden;
  color: var(--text-tertiary);
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cr-arch__canvas {
  position: relative;
  min-height: 0;
  max-height: 56vh;
  border-top: 1px solid var(--border-subtle);
}
.cr-arch__resizer {
  height: 6px;
  margin: 0 14px;
  border-radius: 3px;
  background: var(--border-subtle);
  cursor: ns-resize;
  touch-action: none;
  transition: background 0.15s var(--ease-out);
}
.cr-arch__resizer:hover,
.cr-arch__resizer:active {
  background: var(--brand-500);
}

.cr-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 14px;
  border-bottom: 1px solid var(--border-subtle);
  flex-wrap: wrap;
}
.cr-toolbar__identity {
  flex: 0 0 auto;
  align-items: baseline;
  flex-direction: column;
  gap: 2px;
  margin-right: 4px;
}
.cr-toolbar__identity strong {
  color: var(--text-primary);
  font-size: 12px;
  font-weight: 650;
}
.cr-search {
  flex: 1 1 180px;
  width: auto;
  min-width: 150px;
}
.cr-state {
  width: 128px;
}
.cr-sorts {
  display: flex;
  gap: 4px;
  margin-left: auto;
}
.cr-sort {
  height: 24px;
  padding: 0 8px;
  font-size: 12px;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-tertiary);
  cursor: pointer;
}
.cr-sort:hover {
  color: var(--brand-500);
}
.cr-sort.is-on {
  color: var(--brand-500);
  border-color: var(--brand-400);
  background: var(--brand-50);
}
.cr-batch {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  font-size: 13px;
  color: var(--text-secondary);
  background: var(--brand-50);
  border-bottom: 1px solid var(--border-subtle);
}
.cr-head,
.cr-row {
  display: grid;
  grid-template-columns: 34px 52px minmax(0, 1fr) 110px 92px 156px;
  align-items: center;
  gap: 8px;
  padding: 0 14px;
}
.cr-head {
  height: 36px;
  font-size: 11px;
  color: var(--text-tertiary);
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-elevated);
}
.cr-body {
  flex: 1 1 auto;
  /* 空间被上方区块挤占时保底显示若干行，超出由自身滚动；配合 .cr-main 的整舱滚动，
     模块清单在小视口下也不会塌成 0 高（实测 1584×849 时曾被压成 0）。 */
  min-height: 180px;
  overflow-y: auto;
}
.cr-row {
  height: 42px;
  border-bottom: 1px solid var(--border-subtle);
  transition: background-color 0.15s var(--ease-out);
}
.cr-row:hover {
  background: var(--bg-hover);
}
.cr-row.is-system {
  background: var(--bg-fill);
}
/* 轮询/操作导致状态变化的行：短暂高亮提示（2s 后随 changedIds 清空自动消退） */
.cr-row.is-changed {
  animation: cr-row-changed 2s var(--ease-out);
}
@keyframes cr-row-changed {
  0%,
  40% {
    background: var(--brand-50);
  }
  100% {
    background: transparent;
  }
}
.cr-cb {
  display: flex;
  align-items: center;
}
.cr-id {
  color: var(--text-tertiary);
  font-size: 12px;
}
.cr-name {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  min-width: 0;
  font-size: 13px;
}
.cr-name__main {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.cr-name__reason {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 100%;
  font-size: 11px;
  line-height: 1.3;
  color: var(--status-error);
  cursor: pointer;
}
.cr-name__reason:hover {
  text-decoration: underline;
}
.cr-name__text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cr-name__text.is-link {
  cursor: pointer;
}
.cr-name__text.is-link:hover {
  color: var(--brand-500);
  text-decoration: underline;
}
.cr-name__infra {
  flex-shrink: 0;
  padding: 0 6px;
  border: 1px solid var(--border-default);
  border-radius: 999px;
  color: var(--text-tertiary);
  font-size: 10px;
  line-height: 16px;
  white-space: nowrap;
}
.cr-name__fail {
  flex-shrink: 0;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--status-error);
  color: var(--text-inverse);
  font-size: 10px;
  font-style: normal;
  font-weight: 700;
  line-height: 14px;
  text-align: center;
  cursor: pointer;
  transition: transform var(--ease-out);
}
.cr-name__fail:hover {
  transform: scale(1.15);
}
.cr-ver {
  font-size: 12px;
  color: var(--text-secondary);
}
.cr-act {
  display: flex;
  gap: 4px;
  justify-content: flex-end;
}
.cr-strip {
  display: flex;
  height: 6px;
}
.cr-strip__seg {
  min-width: 4px;
  padding: 0;
  border: none;
  cursor: pointer;
  transition: filter 0.15s var(--ease-out);
}
.cr-strip__seg:hover {
  filter: brightness(1.2);
}
.cr-strip__seg:focus-visible,
.cr-strip__seg.is-picked {
  outline: 2px solid var(--brand-500);
  outline-offset: 1px;
}

/* 服务总线 */
.cr-services {
  border-top: 1px solid var(--border-subtle);
}
.cr-services__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 9px 14px;
  border: none;
  background: var(--bg-elevated);
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.cr-services__head:hover {
  color: var(--brand-500);
}
.cr-services__arrow {
  font-style: normal;
  transition: transform 0.2s var(--ease-out);
}
.cr-services__arrow.is-open {
  transform: rotate(180deg);
}
.cr-services__body {
  height: 178px;
  overflow-y: auto;
  padding: 8px 14px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
/* 服务总线高度分隔条：向上拖增大展开区，双击复位 */
.cr-services__resizer {
  height: 6px;
  margin: 0 14px;
  border-radius: 3px;
  background: var(--border-subtle);
  cursor: ns-resize;
  touch-action: none;
  transition: background 0.15s var(--ease-out);
}
.cr-services__resizer:hover,
.cr-services__resizer:active {
  background: var(--brand-500);
}
.cr-svc {
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
}
.cr-svc__row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 6px 8px;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  font-size: 12px;
  cursor: pointer;
  text-align: left;
}
.cr-svc__row:hover {
  color: var(--brand-500);
}
.cr-svc__type {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cr-svc__rank {
  flex-shrink: 0;
  font-size: 10px;
  color: var(--text-tertiary);
}
.cr-svc__detail {
  padding: 6px 10px 8px;
  border-top: 1px dashed var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.cr-svc__kv {
  display: flex;
  gap: 8px;
  font-size: 11px;
  color: var(--text-tertiary);
}
.cr-svc__kv span {
  flex-shrink: 0;
}
.cr-svc__kv code {
  word-break: break-all;
  color: var(--text-secondary);
}
.cr-svc__props {
  margin: 4px 0 0;
  padding: 6px 8px;
  border-radius: var(--radius-sm);
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-size: 11px;
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 120px;
  overflow-y: auto;
}
/* 服务总线工具栏：搜索在左、计数在右，操作按钮右对齐 */
.cr-services__tools {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 2px 6px;
}
.cr-services__search {
  flex: 1;
  min-width: 0;
}
.cr-services__count {
  flex-shrink: 0;
  font-size: 10.5px;
  color: var(--text-tertiary);
}
/* 服务按包分组：包头吸顶，便于长列表里定位 */
.cr-svc-group + .cr-svc-group {
  margin-top: 4px;
}
.cr-svc-group__head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 3px 2px;
  border-bottom: 1px dashed var(--border-subtle);
  color: var(--text-tertiary);
}
.cr-svc-group__pkg {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 10.5px;
  color: var(--text-secondary);
}
.cr-svc-group__n {
  margin-left: auto;
  flex-shrink: 0;
  font-size: 10px;
}
/* 详情底部操作：统一右对齐（AGENTS.md 十六） */
.cr-svc__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 6px;
}
/* 未满足依赖：说明在前、命名空间在后 */
.cr-unresolved {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.cr-unresolved li {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 8px;
  border: 1px solid var(--sev-p2-border);
  border-radius: var(--radius-sm);
  background: var(--sev-p2-bg);
}
.cr-unresolved__why {
  font-size: 12px;
  color: var(--sev-p2-text);
}
.cr-unresolved__ns {
  font-size: 10.5px;
  color: var(--text-tertiary);
  word-break: break-all;
}

/* ===== 右舱 ===== */
.cr-log {
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}
/* 右舱标签页（操作日志 / 服务总线）：固定在顶部，内容面板吃满剩余高度 */
.cr-log__tabs {
  flex: 0 0 auto;
  padding: 6px 8px 0;
}
/* 服务总线面板：与日志共用右舱宽度，纵向铺满并内部滚动 */
.cr-services--panel {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
  overflow-y: auto;
  padding: 6px 10px 10px;
  border-top: none;
}
.cr-services--panel .cr-services__tools {
  flex: 0 0 auto;
}
/* 折叠态：右舱收成约 44px 的竖向窄条 */
.cr-log.is-collapsed {
  padding: 0;
}
.cr-log__rail {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  width: 100%;
  height: 100%;
  padding: 12px 0;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
}
.cr-log__rail:hover {
  color: var(--brand-500);
  background: var(--bg-fill);
}
.cr-log__rail:focus-visible {
  outline: 2px solid var(--brand-500);
  outline-offset: -2px;
}
.cr-log__rail-caret {
  display: inline-flex;
  font-size: 14px;
}
.cr-log__rail-caret svg {
  width: 1em;
  height: 1em;
}
.cr-log__rail-title {
  writing-mode: vertical-rl;
  letter-spacing: 2px;
  font-size: 12px;
  font-weight: 600;
}
.cr-log__rail-count {
  font-size: 11px;
  color: var(--text-tertiary);
}
.cr-log__rail-problem {
  font-size: 11px;
  font-weight: 600;
  color: var(--status-error);
}
.cr-log__rail-offline {
  margin-top: auto;
}
.cr-log__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px;
  border-bottom: 1px solid var(--border-subtle);
}
.cr-log__head-right {
  display: flex;
  align-items: center;
  gap: 8px;
}
.cr-log__title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
}
.cr-log__count {
  font-size: 12px;
  color: var(--text-tertiary);
}
.cr-log__problem {
  color: var(--status-error);
  font-weight: 600;
}
/* 日志通道断线横幅：socket 断开期间常驻提示，重连成功后自动消失 */
.cr-log__offline {
  padding: 6px 14px;
  font-size: 12px;
  color: var(--status-warning);
  background: var(--sev-p2-bg);
  border-bottom: 1px solid var(--border-subtle);
}
/* 从未接入通道：属「能力未开启」而非故障，用中性信息色，不与断线告警混色 */
.cr-log__offline--info {
  color: var(--text-secondary);
  background: var(--bg-fill);
  line-height: 1.5;
}
.cr-log__filters {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--border-subtle);
}
.cr-log__search {
  grid-column: 1 / -1;
  width: 100%;
  min-width: 0;
}
.cr-log__filters .cr-log__level,
.cr-log__filters .cr-log__action,
.cr-log__module {
  width: 100%;
  min-width: 0;
}
.cr-log__only {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-secondary);
  white-space: nowrap;
}
.cr-log__list {
  position: relative;
  flex: 1;
  overflow-y: auto;
  padding: 10px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.cr-log__list::before {
  position: absolute;
  top: 15px;
  bottom: 15px;
  left: 20px;
  width: 1px;
  background: var(--border-subtle);
  content: "";
}
.cr-log__item {
  position: relative;
  z-index: 1;
  padding: 8px 10px;
  margin-left: 7px;
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  border-left: 3px solid var(--border-default);
  box-shadow: var(--shadow-sm);
}
.cr-log__item.is-warn {
  border-left-color: var(--status-warning);
  background: var(--sev-p2-bg);
}
.cr-log__item.is-error {
  border-left-color: var(--status-error);
  background: var(--status-error-bg);
}
.cr-log__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  color: var(--text-tertiary);
}
.cr-log__level {
  font-weight: 700;
}
.cr-log__item.is-warn .cr-log__level {
  color: var(--status-warning);
}
.cr-log__item.is-error .cr-log__level {
  color: var(--status-error);
}
.cr-log__action {
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.cr-log__dur {
  margin-left: auto;
}
.cr-log__msg {
  margin-top: 4px;
  font-size: 12px;
  color: var(--text-secondary);
  word-break: break-all;
  cursor: pointer;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}
.cr-log__item.is-open .cr-log__msg {
  display: block;
  cursor: text;
}
.cr-log__copy {
  flex-shrink: 0;
  opacity: 0;
  transition: opacity 0.15s var(--ease-out);
}
.cr-log__item:hover .cr-log__copy,
.cr-log__copy:focus-visible {
  opacity: 1;
}
.cr-log__foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 10px 14px;
  border-top: 1px solid var(--border-subtle);
}
.cr-log__foot :deep(.el-button + .el-button) {
  margin-left: 0;
}

/* 详情抽屉：Manifest 清单类头的分组条目（导入 / 导出 / 依赖拆成小片，不再整串糊在一起） */
.cr-manifest__group {
  margin-bottom: 10px;
}
.cr-manifest__label {
  margin-bottom: 6px;
  font-size: 12px;
  color: var(--text-tertiary);
}
.cr-manifest__items {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.cr-manifest__chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  padding: 2px 8px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cr-manifest__attr {
  font-style: normal;
  color: var(--text-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 暂停跟随期间浮出的「新日志」入口（悬于底部操作条上方） */
.cr-log__jump {
  position: absolute;
  bottom: 58px;
  left: 50%;
  z-index: 5;
  height: 26px;
  padding: 0 14px;
  border: none;
  border-radius: 13px;
  background: var(--brand-500);
  color: var(--text-inverse);
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;
  transform: translateX(-50%);
  box-shadow: var(--shadow-sm);
}
.cr-log__jump:hover {
  background: var(--brand-400);
}

/* 批量操作结果面板 */
.cr-report__summary {
  margin-bottom: 12px;
  font-size: 13px;
  color: var(--text-secondary);
}
.cr-report__fail {
  color: var(--status-error);
  font-weight: 600;
}
.cr-report__head,
.cr-report__row {
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) 52px minmax(0, 2fr);
  gap: 8px;
  align-items: center;
  padding: 6px 8px;
  font-size: 12.5px;
}
.cr-report__head {
  font-size: 11px;
  color: var(--text-tertiary);
  background: var(--bg-elevated);
  border-bottom: 1px solid var(--border-subtle);
}
.cr-report__body {
  max-height: 320px;
  overflow-y: auto;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
}
.cr-report__row {
  border-bottom: 1px solid var(--border-subtle);
}
.cr-report__row:last-child {
  border-bottom: none;
}
.cr-report__why {
  color: var(--text-secondary);
  word-break: break-all;
}

/* ===== 响应式 ===== */
@media (max-width: 1400px) {
  /* 窄屏退回自然文档流：整页滚动比三舱各自内滚更符合小屏习惯 */
  .cr-page {
    height: auto;
  }
  .cr-grid {
    grid-template-columns: minmax(0, 1fr) 300px;
  }
  .cr-grid.is-log-collapsed {
    grid-template-columns: minmax(0, 1fr) 44px;
  }
  .cr-rail {
    grid-column: 1 / -1;
    order: 3;
  }
}
@media (max-width: 900px) {
  .cr-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .cr-grid.is-log-collapsed {
    grid-template-columns: minmax(0, 1fr);
  }
  .cr-focus {
    grid-template-columns: minmax(0, 1fr);
  }
  .cr-focus__signals {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
  .cr-log {
    min-height: 360px;
  }
  /* 单列下折叠态是一条横条，不必撑到 360px */
  .cr-log.is-collapsed {
    min-height: 0;
  }
  .cr-log__rail {
    flex-direction: row;
    justify-content: center;
    gap: 8px;
    padding: 10px 14px;
  }
  .cr-log__rail-title {
    writing-mode: horizontal-tb;
    letter-spacing: 0;
  }
  .cr-log__rail-offline {
    margin-top: 0;
  }
  .cr-head,
  .cr-row {
    grid-template-columns: 30px minmax(0, 1fr) 88px 148px;
  }
  .cr-id,
  .cr-ver {
    display: none;
  }
}

@media (max-width: 520px) {
  .cr-page {
    padding: 8px;
  }
  .cr-focus__signals {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .cr-focus__eyebrow {
    align-items: flex-start;
    flex-direction: column;
  }
  .cr-focus__eyebrow .cr-mono {
    margin-left: 0;
  }
  .cr-toolbar__identity {
    width: 100%;
  }
  .cr-sorts {
    margin-left: 0;
    flex-wrap: wrap;
    max-width: 100%;
  }
  .cr-head,
  .cr-row {
    grid-template-columns: 24px minmax(0, 1fr) auto;
  }
  .cr-head .cr-act {
    display: none;
  }
  .cr-row {
    height: auto;
    min-height: 42px;
    row-gap: 8px;
    padding-block: 10px;
  }
  .cr-row .cr-act {
    grid-column: 2 / -1;
    flex-wrap: wrap;
  }
  .cr-name__text {
    white-space: normal;
    overflow-wrap: anywhere;
  }
}

@media (prefers-reduced-motion: reduce) {
  .cr-page *,
  .cr-page *::before,
  .cr-page *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
}
</style>
