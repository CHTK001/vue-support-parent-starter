<script setup lang="ts">
/**
 * 数据库备份中心 —— 逻辑备份 / 恢复 / 校验一体化操作台。
 *
 * <p>后端契约：{@code DatabaseBackupController}（/ms/datasource/database-backup/*，
 * 后端同时兼容历史路径 /ms/monitor/database-backup/*）。
 * 备份与恢复是异步任务：触发接口立即返回，进度经 SSE（/stream，事件名 progress）
 * 实时推送到本页进度面板；历史落 ms_backup_history 表，本页只消费不加工。</p>
 *
 * <p>恢复与删除是危险操作：恢复必须显式勾选风险确认（confirm=true 才会被后端接受）；
 * 删除仅允许清理备份目录内 database-* 与 manifest.json（白名单由后端把关），
 * 前端删除时只传相对路径（backupPath 去掉 backupDir 前缀）。</p>
 *
 * <p>视觉：左侧目标选择与备份控制，右侧任务进度与历史表；目标切换会联动配置、历史、备份、
 * 恢复与预检请求。样式只用 koi/Element Plus 变量（--el-*、--brand-*、--metric-*），
 * 不写死品牌色；根类名避开 UnoCSS 工具类（不能叫 px，见 ProxyView 同款注释）。</p>
 *
 * @author CH
 * @since 4.0.0
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { InfoFilled } from "@element-plus/icons-vue";
import { formatBytes, formatDateTime } from "@repo/utils/modules/format";
import { message } from "@repo/core";
import { ReAlert, ReOption } from "@repo/ui/re-kit";
import ReButton from "@repo/ui/re-button";
import ReTag from "@repo/ui/re-tag";
import ReEmpty from "@repo/ui/re-empty";
import ReErrorState from "@repo/ui/re-error-state";
import ReSkeleton from "@repo/ui/re-skeleton";
import ReDialog from "@repo/ui/re-dialog";
import ReDrawer from "@repo/ui/re-drawer";
import ReBadge from "@repo/ui/re-badge";
import ReRailSplit, { readRailWidth } from "@repo/ui/re-rail-split";
import ReProgressDialog from "@repo/ui/re-progress-dialog";
import {
  dismissProcessTask as dismissGlobalProcessTask,
  isProcessHostMounted,
} from "@repo/utils";
import {
  attachBackupListener,
  backupLink,
  ensureBackupProcessBridge,
  setBackupTaskTitle,
} from "../../utils/processBridge";
import { ReProgressCell } from "@repo/ui/re-progress";
import ReFilePicker from "@repo/ui/re-file-picker";
import type { FilePickerItem } from "@repo/ui/re-file-picker";
import ReInput from "@repo/ui/re-input";
import ReInputNumber from "@repo/ui/re-input-number";
import ReSelect from "@repo/ui/re-select";
import ReSegmented from "@repo/ui/re-segmented";
import BackupHistoryTable from "./BackupHistoryTable.vue";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";
import DatasourceOperLogPanel from "../../metrics/DatasourceOperLogPanel.vue";
import { fetchDataSources, fetchDatasourceTableInfos } from "../../api";
import type { CollectTable } from "../../api";
import { isJdbcFamilyType } from "../../jdbcTypes";
import {
  APP_DATABASE_BACKUP,
  cancelDatabaseBackup,
  deleteDatabaseBackupFiles,
  detectDatabaseTool,
  downloadDatabaseTool,
  enqueueDatabaseBackup,
  fetchBackupConfig,
  fetchBackupDirs,
  fetchBackupHistory,
  fetchBackupHistoryPage,
  fetchBackupHistoryStats,
  purgeUnavailableBackupHistory,
  fetchBackupQueue,
  fetchBackupQueueSettings,
  fetchBackupTargets,
  fetchBackupStatus,
  retryDatabaseBackupTables,
  fetchDatabaseToolDownload,
  fetchDatabaseTools,
  fetchRetryableQueue,
  mergeDatabaseBackup,
  preflightDatabaseRestore,
  previewDatabaseRestoreScript,
  retryDatabaseBackup,
  saveBackupDir,
  saveBackupRetention,
  fetchBackupPlans,
  saveBackupPlan,
  deleteBackupPlan,
  setBackupPlanEnabled,
  triggerBackupPlan,
  saveBackupQueueSettings,
  saveDatabaseTool,
  triggerDatabaseBackup,
  triggerDatabaseRestore,
  verifyDatabaseBackup,
} from "../../api/databaseBackupApi";
import type {
  BackupConfig,
  BackupHistoryRow,
  BackupHistoryStats,
  BackupPlanRow,
  BackupScriptPreviewRow,
  BackupPreflightResult,
  BackupProgressEvent,
  BackupQueueItem,
  BackupQueueSettings,
  BackupStatus,
  BackupTarget,
  BackupVerifyResult,
  DatabaseToolDownloadStatus,
  DatabaseToolView,
} from "../../api/databaseBackupApi";

// ReTable / ReDialog 的公共入口已是异步外壳，模板按数据与弹窗可见性触发重组件加载。

// ==================== 状态 ====================

const loading = ref(true);
const configReady = ref(false);
const configError = ref("");
const historyLoading = ref(true);
const historyError = ref("");
const statusLoading = ref(true);
const statusError = ref("");
let statusPending: Promise<void> | null = null;
const refreshingAll = ref(false);
const starting = ref(false);
/** 备份内容：full = 结构 + 数据，schema = 仅表结构 */
const scopeMode = ref<"full" | "schema">("full");
/**
 * 备份范围：all = 整库（含全部表），tables = 只备份勾选的表。
 *
 * <p>范围决定「数据表」按钮：整库时按钮显示「全部表」并禁用，切到选表时才可打开选表弹窗；
 * 两个方向的切换会同步已选清单（整库清空选择、切回选表恢复上次选择），避免按钮状态与实际
 * 备份范围脱节。</p>
 */
const rangeMode = ref<"all" | "tables">("all");
/** 选表范围下记住的已选表：切到整库时暂存，切回选表恢复 */
const rememberedTables = ref<string[]>([]);
/** 表选择弹窗 */
const tablesVisible = ref(false);
const tablesLoading = ref(false);
const tableOptions = ref<CollectTable[]>([]);
const selectedTables = ref<string[]>([]);
const tableKeyword = ref("");
const RANGE_OPTIONS = [
  { label: "整库", value: "all" },
  { label: "选表", value: "tables" },
];
const SCOPE_OPTIONS = [
  { label: "结构+数据", value: "full" },
  { label: "仅表结构", value: "schema" },
];
/** 中断恢复策略：按表续跑（B）/ 整任务重跑（A） */
const resumeMode = ref<"RESUME" | "RESTART">("RESUME");
const RESUME_OPTIONS = [
  { label: "按表续跑", value: "RESUME" },
  { label: "整任务重跑", value: "RESTART" },
];
/** 备份队列 */
const queue = ref<BackupQueueItem[]>([]);
const queueLoading = ref(false);
/** 近期失败/取消的队列任务：从队列视图消失后仍可在此重试 */
const retryQueue = ref<BackupQueueItem[]>([]);
/** 正在重试的任务 ID（防重复点击） */
const retryingTaskId = ref<number | null>(null);
/** 队列抽屉：入口是备份记录标题栏的图标按钮（含排队/执行中数量徽标） */
const queueDrawerVisible = ref(false);
/** 操作日志抽屉：入口是备份记录标题栏的图标按钮（数据源操作时间线 + 备份动作）。 */
const operLogVisible = ref(false);
/** 备份计划抽屉：入口是备份记录标题栏的日历图标（到点只往现有队列入队）。 */
const planDrawerVisible = ref(false);
const backupPlans = ref<BackupPlanRow[]>([]);
const plansLoading = ref(false);
const planSaving = ref(false);
const planForm = reactive({
  id: null as number | null,
  name: "",
  cron: "",
  enabled: true,
});
/**
 * 左侧控制栏宽度：交给 ReRailSplit 拖拽 / 双击复位 / ←→ 微调，
 * 宽度偏好写入 localStorage 后刷新保持（沿用数据源页同一把尺）。
 */
const railWidth = ref(readRailWidth("datasource.backup.rail.width.v1", 288, 250, 440));
/** 有排队/执行中的任务时轮询队列进度 */
let queueTimer: ReturnType<typeof setInterval> | null = null;
const targets = ref<BackupTarget[]>([]);
const selectedTargetId = ref<string>(APP_DATABASE_BACKUP);
const config = ref<BackupConfig>({});
const status = ref<BackupStatus>({});
const history = ref<BackupHistoryRow[]>([]);
const BOOLEAN_OPTIONS = [
  { label: "开", value: true },
  { label: "关", value: false },
];

const selectedTarget = computed(
  () => targets.value.find((target) => target.id === selectedTargetId.value) ?? null,
);
const selectedDatasourceId = computed(() => selectedTarget.value?.datasourceId ?? null);
const selectedTargetAvailable = computed(
  () => !!selectedTarget.value && selectedTarget.value.available !== false,
);
/** 左栏「恢复数据库」入口可用性：当前选中目标是否支持恢复（决定按钮 disabled） */
const selectedRestoreAvailable = computed(
  () => selectedTargetAvailable.value && selectedTarget.value?.restoreSupported !== false,
);
/** 后端可备份目标（连接信息不可解析的目标不展示） */
const backupTargets = computed(() => targets.value.filter((target) => target.available !== false));
/** 行内预检/恢复可用性与左栏「当前选中目标可恢复」一致（目标定位由记录本身决定，弹窗里可换） */
const restoreRowActionAvailable = computed(() => selectedRestoreAvailable.value);
/** 主按钮禁用原因：只给用户一句可行动的原因，不把配置/状态/目标三类失败混成一个灰按钮。 */
const backupActionBlockReason = computed(() => {
  if (loading.value || refreshingAll.value) return "正在加载备份配置，请稍候";
  if (!configReady.value) return "备份目标配置尚未加载成功，请先重试加载";
  if (statusLoading.value) return "正在加载任务状态，请稍候";
  if (statusError.value) return "任务状态不可用，修复后才能发起备份";
  if (!config.value.enabled) return "备份中心未启用，请在后端配置中开启";
  if (!selectedTargetAvailable.value) return "当前备份目标不可用，请重新选择目标";
  if (tableSelectionMissing.value) return "未选择数据表，请先勾选要备份的表";
  return "";
});
const restoreActionBlockReason = computed(() => {
  if (backupActionBlockReason.value) return backupActionBlockReason.value;
  if (!selectedRestoreAvailable.value) return "当前备份目标不支持恢复";
  return "";
});

// ==================== 客户端工具配置 / 在线下载 ====================

const toolsVisible = ref(false);
const toolsLoading = ref(false);
const toolsFailed = ref(false);
const tools = ref<DatabaseToolView[]>([]);
const toolDrafts = reactive<Record<string, { binDir: string }>>({});
const toolBusy = reactive<Record<string, boolean>>({});
const toolDownloads = reactive<Record<string, DatabaseToolDownloadStatus>>({});
let toolPollTimer: number | undefined;

/** 把工具配置同步到可编辑草稿。 */
function syncToolDrafts(list: DatabaseToolView[]): void {
  for (const tool of list) {
    toolDrafts[tool.product] = {
      binDir: tool.binDir ?? "",
    };
  }
}

/** 加载每库客户端工具配置与状态。 */
async function loadTools(): Promise<void> {
  toolsLoading.value = true;
  toolsFailed.value = false;
  try {
    const list = await fetchDatabaseTools();
    tools.value = list;
    syncToolDrafts(list);
  } catch (e) {
    toolsFailed.value = true;
    if (viewAlive) message.error(`加载客户端工具失败: ${errText(e)}`);
  } finally {
    toolsLoading.value = false;
  }
}

/** 打开客户端工具配置弹窗。 */
function openTools(): void {
  toolsVisible.value = true;
  void loadTools();
}

/** 用最新视图替换单行。 */
function replaceTool(next: DatabaseToolView): void {
  tools.value = tools.value.map((tool) => (tool.product === next.product ? next : tool));
  syncToolDrafts(tools.value);
}

/**
 * 保存工具配置。
 *
 * <p>只提交可编辑字段（bin 目录 / 版本）；下载来源与 {@code toolMode} 都是服务端
 * 推导的能力位，不随保存提交。保存后以接口回读结果重新渲染，并校验能力位
 * 没被破坏——避免「界面提示已保存、实际 downloadable 已丢失」的静默降级。</p>
 *
 * @param tool 工具行
 */
async function saveTool(tool: DatabaseToolView): Promise<void> {
  const draft = toolDrafts[tool.product];
  if (!draft) return;
  toolBusy[tool.product] = true;
  try {
    const before = tool.downloadable === true;
    const saved = await saveDatabaseTool(tool.product, {
      binDir: draft.binDir.trim(),
      version: tool.version,
    });
    replaceTool(saved);
    if (before && saved.downloadable === false) {
      message.warning(`${tool.label} 工具配置已保存，但能力矩阵异常（在线下载不可用），请检查服务端配置`);
    } else {
      message.success(`${tool.label} 工具配置已保存`);
    }
  } catch (e) {
    message.error(`保存工具配置失败: ${errText(e)}`);
  } finally {
    toolBusy[tool.product] = false;
  }
}

/** 检测工具是否可用并读取版本。 */
async function detectTool(tool: DatabaseToolView): Promise<void> {
  toolBusy[tool.product] = true;
  try {
    const detected = await detectDatabaseTool(tool.product);
    replaceTool(detected);
    message.success(detected.available ? `${tool.label} 已检测到客户端` : `${tool.label} 未检测到客户端`);
  } catch (e) {
    message.error(`检测工具失败: ${errText(e)}`);
  } finally {
    toolBusy[tool.product] = false;
  }
}

/** 启动在线下载（仅 portable 工具）。 */
async function downloadTool(tool: DatabaseToolView): Promise<void> {
  const draft = toolDrafts[tool.product];
  if (!draft || !tool.downloadable) {
    message.warning("当前数据库工具没有可用的官方压缩包直链");
    return;
  }
  toolBusy[tool.product] = true;
  try {
    const id = await downloadDatabaseTool(tool.product);
    toolDownloads[tool.product] = {
      id,
      product: tool.product,
      url: tool.officialUrl ?? "",
      state: "RUNNING",
      totalBytes: -1,
      downloadedBytes: 0,
      message: "正在下载",
    };
    startToolPolling();
  } catch (e) {
    message.error(`启动下载失败: ${errText(e)}`);
  } finally {
    toolBusy[tool.product] = false;
  }
}

/** 下载按钮内的真实字节进度；总量未知时使用不确定进度条。 */
function toolDownloadProgress(tool: DatabaseToolView): number | undefined {
  const task = toolDownloads[tool.product];
  if (!task || task.state !== "RUNNING") return undefined;
  if (task.totalBytes <= 0) return -1;
  return Math.max(0, Math.min(100, Math.round(task.downloadedBytes / task.totalBytes * 100)));
}

/** 下载按钮文案与后端真实状态同步，避免普通 el 布局吞掉 ReButton 的 progress prop。 */
function toolDownloadLabel(tool: DatabaseToolView): string {
  const task = toolDownloads[tool.product];
  if (!task || task.state === "FAILURE" || task.state === "SUCCESS") return task ? "重新下载" : "下载";
  if (task.state !== "RUNNING") return "下载";
  if (task.totalBytes > 0) {
    return `下载中 ${Math.round(task.downloadedBytes / task.totalBytes * 100)}%`;
  }
  return "下载中…";
}

/** 开始轮询下载进度。 */
function startToolPolling(): void {
  if (toolPollTimer != null) return;
  toolPollTimer = window.setInterval(() => { void pollToolDownloads(); }, 1000);
}

/** 轮询所有运行中的下载任务。 */
async function pollToolDownloads(): Promise<void> {
  const running = Object.values(toolDownloads).filter((task) => task.state === "RUNNING");
  if (!running.length) {
    stopToolPolling();
    return;
  }
  for (const task of running) {
    try {
      const next = await fetchDatabaseToolDownload(task.id);
      toolDownloads[task.product] = next;
      if (next.state !== "RUNNING") {
        if (next.state === "SUCCESS") {
          message.success(`${task.product} 工具下载完成`);
          await loadTools();
        } else {
          message.error(`${task.product} 工具下载失败: ${next.message || "未知错误"}`);
        }
      }
    } catch {
      // 轮询失败下一轮重试
    }
  }
}

/** 停止轮询。 */
function stopToolPolling(): void {
  if (toolPollTimer != null) {
    window.clearInterval(toolPollTimer);
    toolPollTimer = undefined;
  }
}

onBeforeUnmount(stopToolPolling);
watch(toolsVisible, (visible) => {
  if (!visible) stopToolPolling();
});

// ==================== 备份目录配置 ====================

/** 目录配置弹窗 */
const dirConfigVisible = ref(false);
/** 目录选择器（ReFilePicker） */
const dirPickerVisible = ref(false);
/** 待保存的目录（弹窗内草稿，保存成功才落到 config） */
const dirDraft = ref("");
/** 保存中（防重复提交） */
const dirSaving = ref(false);
/** 保留策略草稿（与目录同一弹窗保存；后端落盘后回读生效值） */
const retentionDraft = ref(30);
const maxCountDraft = ref(0);

/** 打开目录配置弹窗：草稿从当前生效目录与保留值开始 */
function openDirConfig(): void {
  dirDraft.value = config.value.backupDir || config.value.defaultBackupDir || "";
  retentionDraft.value = config.value.retentionDays ?? 30;
  maxCountDraft.value = config.value.maxBackupCount ?? 0;
  dirConfigVisible.value = true;
}

/**
 * ReFilePicker 的远端 loader：只返回子目录。
 *
 * <p>备份目录在服务器上（不是浏览器本机），所以必须走后端目录浏览接口，
 * 不能用本地文件系统 API。</p>
 */
async function loadBackupDirs(path: string): Promise<FilePickerItem[]> {
  const listing = await fetchBackupDirs(path);
  return (listing.items || []).map((item) => ({ key: item.key, name: item.name, isDir: true }));
}

/** 选择器确认：把选中的目录写进草稿 */
function onDirPicked(items: FilePickerItem[]): void {
  const picked = items?.[0]?.key;
  if (picked) dirDraft.value = picked;
  dirPickerVisible.value = false;
}

/** 恢复为启动配置/默认目录（只改草稿，保存后才生效） */
function useDefaultDir(): void {
  dirDraft.value = config.value.defaultBackupDir || "";
}

/** 保存备份目录：真实 PUT，成功后刷新配置与历史 */
async function saveDirConfig(): Promise<void> {
  if (dirSaving.value) return;
  const path = dirDraft.value.trim();
  if (!path) {
    message.warning("请选择或输入备份目录");
    return;
  }
  dirSaving.value = true;
  try {
    const next = await saveBackupDir(path);
    if (!viewAlive) return;
    // 保留策略与目录同一弹窗保存；改保留不改目录口径，保存后回读生效值再提示
    const saved = await saveBackupRetention(retentionDraft.value, maxCountDraft.value);
    if (!viewAlive) return;
    config.value = { ...next, retentionDays: saved.retentionDays, maxBackupCount: saved.maxBackupCount };
    dirConfigVisible.value = false;
    message.success(`备份目录已切换为 ${next.backupDir || path} · 保留 ${saved.retentionDays} 天`);
    retentionDraft.value = saved.retentionDays;
    maxCountDraft.value = saved.maxBackupCount;
    // 根目录变了，历史记录属于另一个目录，这里必须整表重查（不是静默更新）
    historyPageNum.value = 1;
    await refreshAll();
  } catch (e) {
    message.error(`保存备份目录失败: ${errText(e)}`);
  } finally {
    dirSaving.value = false;
  }
}

const historyScopeAvailable = computed(
  () => (selectedDatasourceId.value ?? 0) > 0 || !!(config.value.dbName || selectedTarget.value?.dbName),
);

/**
 * 目标显示名（带库名）。
 *
 * <p>恢复/预检弹窗必须让用户看清「恢复到哪个库」，只显示数据源名称在两个数据源
 * 指向同名库时不构成有效区分。</p>
 */
function targetLabel(targetId: string): string {
  const target = targets.value.find((item: BackupTarget) => item.id === targetId);
  if (!target) return "—";
  return target.dbName ? `${target.name}（${target.dbName}）` : target.name;
}

/**
 * 按备份记录自带的数据源 ID / 库名定位目标。
 *
 * <p>优先数据源 ID（精确）；旧记录没有该列时按库名找。找不到就返回 null ——
 * 调用方必须明确拒绝，不能回落成「当前左栏选择」，否则会把记录恢复到别的库。</p>
 */
function resolveRecordTarget(datasourceId?: number | null, dbName?: string | null): BackupTarget | null {
  if (datasourceId != null) {
    const byId = targets.value.find((item: BackupTarget) => (item.datasourceId ?? null) === datasourceId);
    if (byId) return byId;
  }
  const name = (dbName || "").trim();
  if (name) {
    return targets.value.find((item: BackupTarget) => (item.dbName || "").trim() === name) || null;
  }
  return null;
}

/** 解析历史记录里的选表 JSON；缺失或非法返回空数组（=整库）。 */
function recordTables(row: BackupHistoryRow): string[] {
  const raw = row.backupTables;
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

/** SSE 连接态：connecting → connected / reconnecting → closed */
/** 备份进度流状态由模块级桥维护（页面切走后连接仍在，全局卡片继续按真实帧更新） */
const sseState = computed(() => backupLink.state);

/** SSE 收到的最新进度帧 */
const lastEvent = ref<BackupProgressEvent | null>(null);

/**
 * 进度视图：SSE 最新帧优先，其次落到 GET /status 的末次事件快照
 * （页面刚加载、或 SSE 断线期间，快照保证进度面板不失明）。
 */
function progressTime(event?: BackupProgressEvent | null): number {
  if (!event?.time) return Number.NaN;
  const parsed = Date.parse(event.time.replace(" ", "T"));
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

/**
 * 合并 SSE 与状态快照时以服务端时间为准。
 *
 * <p>终态事件广播时任务仍可能暂时带有 {@code running=true}，而随后
 * {@code /status} 会在 {@code finishTask()} 后返回 {@code running=false}。
 * 若无条件让 SSE 覆盖快照，页面会在任务已结束后继续显示「进行中」。</p>
 */
const progress = computed<BackupProgressEvent>(() => {
  const snapshot = status.value;
  const event = lastEvent.value;
  if (!event) return { ...snapshot };

  const snapshotTime = progressTime(snapshot);
  const eventTime = progressTime(event);
  if (Number.isFinite(snapshotTime) && Number.isFinite(eventTime)) {
    if (snapshotTime > eventTime) return { ...snapshot };
    if (eventTime > snapshotTime) return { ...snapshot, ...event };
    if (snapshotTime === eventTime && snapshot.phase === event.phase) {
      return { ...event, ...snapshot };
    }
  }
  if (snapshot.phase === event.phase && snapshot.running === false) {
    return { ...event, ...snapshot };
  }
  return { ...snapshot, ...event };
});

/** 是否有备份/恢复任务在执行 */
const running = computed(() => progress.value.running === true);

const sseSubscribers = computed(() => status.value.sseSubscribers ?? 0);

const sseText = computed(
  () => ({ connecting: "连接中", connected: "实时已连接", reconnecting: "重连中", closed: "已断开" })[sseState.value],
);

// ==================== 文案与派生 ====================

const PHASE_TEXT: Record<string, string> = {
  SUBMITTED: "已提交",
  START: "开始",
  TABLE: "导出表",
  PROGRESS: "执行中",
  SUCCESS: "已完成",
  FAILURE: "失败",
};

function phaseText(phase?: string): string {
  return (phase && PHASE_TEXT[phase]) || phase || "—";
}

/**
 * 历史行是否成功（兼容后端 tinyint 落成 1/0 或 true/false 两种形态）
 * @param row 历史行
 */
function isSuccess(row: BackupHistoryRow): boolean {
  return (row.success as unknown) === 1 || (row.success as unknown) === true;
}

/**
 * 「进度」列：历史行没有运行时百分比，按最近一次执行结果给完成度。
 *
 * <p>成功=100%、失败=中断(0%)；悬停明细补文件数 / 大小 / 耗时 / 自动校验 / 产物可用性，
 * 这些正是「这次备份到底做到哪一步」的可核对证据。</p>
 */
function backupProgress(row: BackupHistoryRow): { progress: number; status: "success" | "failed"; label: string } {
  return isSuccess(row)
    ? { progress: 1, status: "success", label: "完成" }
    : { progress: 0, status: "failed", label: "中断" };
}

/** 「进度」悬浮明细 */
function backupProgressDetails(row: BackupHistoryRow): Array<{ label: string; value: string }> {
  const verify = row.verifyStatus === "PASS" ? "通过" : row.verifyStatus === "FAIL" ? "失败" : "未校验";
  return [
    { label: "文件数", value: row.fileCount == null ? "" : `${row.fileCount} 个` },
    { label: "总大小", value: row.totalSizeBytes ? formatBytes(row.totalSizeBytes) : "" },
    { label: "耗时", value: row.durationMillis ? durationText(row.durationMillis) : "" },
    { label: "自动校验", value: verify },
    { label: "产物状态", value: row.available === false ? "已清理（不可恢复）" : "可恢复" },
    { label: "结束时间", value: row.endTime ? formatDateTime(row.endTime) : "" },
    { label: "错误信息", value: row.errorMessage || "" },
  ];
}

// ==================== 历史筛选 / 排序 / 导出 ====================

/** 历史分页：当前页（从 1 起） */
const historyPageNum = ref(1);
/** 历史分页：每页条数 */
const historyPageSize = ref(20);
/** 历史过滤后的总条数（服务端返回，用于分页器） */
const historyTotal = ref(0);
/** 历史关键字（服务端检索：库名 / 备份目录 / 错误信息） */
const historyKeyword = ref("");
/** 最近一次真正用于查询的关键字：清空输入框后工具条据此继续显示，避免搜索入口消失 */
const historyAppliedKeyword = ref("");
/** 批量清理失效记录进行中 */
const purgingStale = ref(false);
/** 历史表筛选：状态（服务端过滤，切换时重置页码并重查） */
const filterStatus = ref<"all" | "success" | "failure">("all");
/** 历史表排序：最新 / 最久 / 耗时最长（服务端排序） */
const filterOrder = ref<"timeDesc" | "timeAsc" | "costDesc">("timeDesc");
/** 历史范围筛选：全部 / 整库 / 选表 */
const filterScope = ref<"all" | "database" | "table">("all");
/** 历史导出内容筛选：全部 / 含数据 / 仅结构 */
const filterIncludeData = ref<"all" | "data" | "schema">("all");
/** 当前页中产物已不存在（available=false）的记录数：只决定按钮可用性，实际清理范围为全库 */
const unavailableCount = computed(() => history.value.filter((r) => r.available === false).length);
/**
 * 历史统计带读数（同范围：总数/成功/失败/成功率/总大小/最近失败）。
 *
 * <p>取数失败时保留上次成功读数并标「已过期」，不把失败渲染成 0——
 * 0 会被读成「确实没有备份」，而失败只是「这次没取到」。</p>
 */
const historyStats = ref<BackupHistoryStats | null>(null);
const historyStatsStale = ref(false);
const historyStatsLoading = ref(false);
let historyStatsRequestId = 0;
const historyStatsRateText = computed(() =>
  historyStats.value?.successRate == null ? "暂无数据" : `${Math.round(historyStats.value.successRate * 100)}%`,
);
const historyStatsWarn = computed(
  () => historyStats.value != null && historyStats.value.total >= 3 && (historyStats.value.successRate ?? 1) < 0.8,
);
/** 近 7 日成功率文案：无样本显示占位，不冒充 0% */
const historyWeekRateText = computed(() =>
  historyStats.value?.weekSuccessRate == null ? "暂无数据" : `${Math.round(historyStats.value.weekSuccessRate * 100)}%`,
);
/** 平均耗时文案：无样本显示占位，不渲染成 0ms */
const historyAvgDurationText = computed(() =>
  historyStats.value?.avgDurationMs == null ? "暂无数据" : durationText(Math.round(historyStats.value.avgDurationMs)),
);
/** 统计带下钻：点失败数/Top 库名直接灌进历史筛选（状态+关键字），回到第 1 页服务端重查 */
function drillFailure(dbName?: string): void {
  filterStatus.value = "failure";
  if (dbName) historyKeyword.value = dbName;
  historyPageNum.value = 1;
  void loadHistory();
}
/**
 * 历史行（服务端已按状态/范围/排序过滤并分页；前端不再二次过滤，
 * 否则翻到第 2 页后「仅失败」会把已加载页外的失败行全藏掉）。
 */
const filteredHistory = computed<BackupHistoryRow[]>(() => history.value);

/** 拉取历史统计（与历史同范围）；静默刷新失败只标过期，不弹错、不清零。 */
async function loadHistoryStats(options?: { silent?: boolean }): Promise<void> {
  if (!viewAlive || !configReady.value) return;
  const silent = options?.silent === true;
  const requestTargetId = selectedTargetId.value;
  const requestId = ++historyStatsRequestId;
  const target = selectedTarget.value;
  const datasourceId = target?.datasourceId ?? null;
  const dbName = config.value.dbName || target?.dbName;
  if (!silent) historyStatsLoading.value = true;
  try {
    const stats = await fetchBackupHistoryStats({ datasourceId, dbName: dbName || undefined });
    if (viewAlive && requestId === historyStatsRequestId && requestTargetId === selectedTargetId.value) {
      historyStats.value = stats;
      historyStatsStale.value = false;
    }
  } catch {
    if (viewAlive && requestId === historyStatsRequestId && requestTargetId === selectedTargetId.value) {
      // 有旧读数才标过期；从未成功过就保持 null（统计带显示「暂无数据」）
      if (historyStats.value) historyStatsStale.value = true;
    }
  } finally {
    if (!silent && viewAlive && requestId === historyStatsRequestId) historyStatsLoading.value = false;
  }
}

/** 状态/排序/范围筛选切换：回到第 1 页并按新条件服务端重查。 */
function onHistoryFilterChange(): void {
  historyPageNum.value = 1;
  void loadHistory();
}

/** 历史行范围文案：整库 / 选表 N 张 / 缺失按整库兜底（与重试口径一致）。 */
function rowScopeText(row: BackupHistoryRow): string {
  const tables = recordTables(row);
  if (row.backupScope === "table" || (row.backupScope == null && tables.length)) {
    return tables.length ? `选表 ${tables.length} 张` : "选表";
  }
  return "整库";
}

/** 历史行导出内容文案：含数据 / 仅结构；旧行缺失时按含数据兜底（与重试口径一致）。 */
function rowIncludeText(row: BackupHistoryRow): string {
  return row.includeData === 0 ? "仅结构" : "结构+数据";
}

/** 历史行触发方式：队列任务落库时 recordId 形如 queue-<任务ID>-<时间>，其余为手动触发 */
function rowTriggerText(row: BackupHistoryRow): string {
  return (row.recordId || "").startsWith("queue-") ? "队列" : "手动";
}

/** 已勾选的历史行（批量动作只作用于当前页可见勾选，跨页不累积） */
const selectedHistoryRows = ref<BackupHistoryRow[]>([]);
const batchBusy = ref(false);

function onHistorySelectionChange(rows: Record<string, unknown>[]): void {
  selectedHistoryRows.value = rows as unknown as BackupHistoryRow[];
}

const batchVerifiableRows = computed(() => selectedHistoryRows.value.filter((r) => r.available !== false));
const batchDeletableRows = computed(() => selectedHistoryRows.value);

/**
 * 批量校验产物：逐条走既有 verify 接口（只读，不写库），汇总成功/失败数。
 * 校验是只读操作，不弹逐条 toast，结果以汇总提示 + 操作日志为准（后端已逐条落 BACKUP_VERIFY）。
 */
async function batchVerify(): Promise<void> {
  if (batchBusy.value || !batchVerifiableRows.value.length) return;
  batchBusy.value = true;
  let ok = 0;
  let fail = 0;
  try {
    for (const row of batchVerifiableRows.value) {
      try {
        const r = await verifyDatabaseBackup(relTarget(row));
        if (r.success) ok++;
        else fail++;
      } catch {
        fail++;
      }
    }
    if (ok && !fail) message.success(`批量校验完成：${ok} 条通过`);
    else if (fail && !ok) message.error(`批量校验完成：${fail} 条未通过`);
    else message.warning(`批量校验完成：${ok} 条通过，${fail} 条未通过`);
    await loadHistoryStats({ silent: true });
  } finally {
    batchBusy.value = false;
  }
}

/**
 * 批量删除产物：复用既有删除接口逐条执行（后端白名单与归属日志不变），
 * 确认后逐条删、汇总计数；成功后本地摘行 + 静默回查，不整表重挂。
 */
async function batchDelete(): Promise<void> {
  if (batchBusy.value || !batchDeletableRows.value.length) return;
  const rows = [...batchDeletableRows.value];
  try {
    await message.confirm(`将删除已选 ${rows.length} 条备份的产物文件？该操作不可恢复`, "批量删除确认");
  } catch {
    return;
  }
  batchBusy.value = true;
  let removedFiles = 0;
  let removedRows = 0;
  let fail = 0;
  try {
    for (const row of rows) {
      try {
        removedFiles += (await deleteDatabaseBackupFiles(relTarget(row))) ?? 0;
        removedRows++;
      } catch {
        fail++;
      }
    }
    if (removedRows) {
      const ids = new Set(rows.slice(0, removedRows).map((r) => r.id));
      history.value = history.value.filter((r) => !ids.has(r.id));
      historyTotal.value = Math.max(0, historyTotal.value - removedRows);
      selectedHistoryRows.value = [];
    }
    if (fail) message.warning(`批量删除完成：成功 ${removedRows} 条（${removedFiles} 个文件），失败 ${fail} 条`);
    else message.success(`批量删除完成：${removedRows} 条（${removedFiles} 个文件）`);
    await loadHistory({ silent: true });
    await loadHistoryStats({ silent: true });
  } finally {
    batchBusy.value = false;
  }
}

/** 把若干历史行写成 CSV 下载（带 BOM，Excel 打开不乱码；只含已加载的真实数据） */
function downloadHistoryCsv(rows: BackupHistoryRow[], label: string): void {
  if (!rows.length) {
    message.warning("当前筛选结果为空，无可导出数据");
    return;
  }
  const esc = (v: unknown): string => {
    const s = v == null ? "" : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ["状态", "数据库", "范围", "导出内容", "备份模式", "备份目录", "文件数", "大小(字节)", "耗时(毫秒)", "开始时间", "错误"];
  const body = rows.map((r) =>
    [
      isSuccess(r) ? "成功" : "失败",
      r.dbName ?? "",
      rowScopeText(r),
      rowIncludeText(r),
      r.backupMode ?? "",
      r.backupPath ?? "",
      r.fileCount ?? 0,
      r.totalSizeBytes ?? 0,
      r.durationMillis ?? "",
      r.startTime ?? "",
      r.errorMessage ?? "",
    ]
      .map(esc)
      .join(","),
  );
  const blob = new Blob(["\uFEFF", [head.join(","), ...body].join("\r\n")], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `backup-history-${Date.now()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  message.success(`已导出 ${label} ${rows.length} 条备份记录`);
}

/** 导出当前页筛选结果（默认口径：已加载的真实数据，与分页器总数对应） */
function exportHistoryCsv(): void {
  downloadHistoryCsv(filteredHistory.value, "当前页");
}

/** 导出当前筛选的全部记录（服务端分页拉全，与后端总数一致；封顶 500 条防误拉整库） */
async function exportAllHistoryCsv(): Promise<void> {
  const target = selectedTarget.value;
  const datasourceId = target?.datasourceId ?? null;
  const dbName = config.value.dbName || target?.dbName;
  const keyword = historyAppliedKeyword.value.trim();
  try {
    const page = await fetchBackupHistoryPage({
      pageSize: 500,
      pageNum: 1,
      datasourceId,
      dbName: dbName || undefined,
      keyword: keyword || undefined,
      status: filterStatus.value,
      scope: filterScope.value === "all" ? undefined : filterScope.value,
      includeData: filterIncludeData.value === "all" ? undefined : filterIncludeData.value === "data",
      order: filterOrder.value,
    });
    downloadHistoryCsv(page?.records ?? [], "当前筛选全部");
  } catch (e) {
    message.error(`导出全部失败: ${errText(e)}`);
  }
}

/** 导出已勾选行（批量勾选优先于筛选口径，只导勾选的真实行） */
function exportSelectedHistoryCsv(): void {
  downloadHistoryCsv(selectedHistoryRows.value, "已勾选");
}

/** 关键字检索（服务端）：重置到第一页再查 */
function applyHistorySearch(): void {
  historyPageNum.value = 1;
  void loadHistory();
}

/** 切换页码 */
function onHistoryPageChange(page: number): void {
  historyPageNum.value = page;
  void loadHistory();
}

/** 切换每页条数：回到第一页 */
function onHistorySizeChange(size: number): void {
  historyPageSize.value = size;
  historyPageNum.value = 1;
  void loadHistory();
}

/** 批量清理失效记录（产物已不存在） */
async function purgeStale(): Promise<void> {
  if (purgingStale.value) return;
  try {
    await message.confirm(
      `将删除所有「产物已不存在」的历史记录（只删记录，不动磁盘上仍存在的产物）。是否继续？`,
      "清理失效记录",
    );
  } catch {
    return;
  }
  purgingStale.value = true;
  try {
    const removed = await purgeUnavailableBackupHistory();
    message.success(`已清理 ${removed ?? 0} 条失效记录`);
    // 静默更新：本地先把「产物已不存在」的行摘掉，再后台校准总数；
    // 不切骨架，避免整张表重挂。
    const keep = history.value.filter((r) => r.available !== false);
    if (keep.length !== history.value.length) {
      historyTotal.value = Math.max(0, historyTotal.value - (history.value.length - keep.length));
      history.value = keep;
    }
    historyPageNum.value = 1;
    await loadHistory({ silent: true });
  } catch (e) {
    message.error(`清理失败: ${errText(e)}`);
  } finally {
    purgingStale.value = false;
  }
}

/**
 * 复制文本到剪贴板（clipboard API 不可用时回退 execCommand）
 * @param text 文本
 */
async function copyText(text: string): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    message.success("已复制完整路径");
  } catch {
    message.error("复制失败，请手动复制");
  }
}

/**
 * 点击备份目录单元格：复制完整路径
 * @param row 历史行
 */
function copyRowPath(row: BackupHistoryRow): void {
  if (row.backupPath) void copyText(row.backupPath);
}

/**
 * 相对时间副文案（如「3 小时前」），帮助快速定位最近一次备份
 * @param ts 时间字符串
 */
function relativeTime(ts?: string): string {
  if (!ts) return "";
  const t = new Date(ts.replace(" ", "T")).getTime();
  if (!Number.isFinite(t)) return "";
  const diff = Date.now() - t;
  if (diff < 0) return "";
  const m = Math.floor(diff / 60000);
  if (m < 1) return "刚刚";
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时前`;
  return `${Math.floor(h / 24)} 天前`;
}

/**
 * 把异常还原成可读文案（拦截器以 {code,msg} 纯对象 reject，业务提示在 msg 上）
 * @param e 异常
 */
function errText(e: unknown): string {
  const err = e as {
    msg?: string;
    message?: string;
    code?: string;
    status?: number;
    response?: { status?: number; data?: { msg?: string; message?: string } };
  };
  const status = err?.status ?? err?.response?.status;
  const bodyMsg = err?.response?.data?.msg ?? err?.response?.data?.message;
  const rawMsg = bodyMsg || err?.msg || err?.message || "";
  const msg = /^[A-Za-z]*Error$/.test(rawMsg.trim()) ? "" : rawMsg.trim();
  if (msg) return status && !msg.includes(String(status)) ? `${msg}（HTTP ${status}）` : msg;
  if (status === 502 || status === 503 || status === 504) return `服务暂时不可用（HTTP ${status}），请确认对应后端服务已启动`;
  if (status) return `请求失败（HTTP ${status}）`;
  if (err?.code === "ERR_NETWORK") return "网络连接失败，请确认对应后端服务已启动";
  if (err?.code === "ECONNABORTED" || err?.code === "ETIMEDOUT" || err?.code === "ERR_TIMEOUT") return "请求超时，请稍后重试";
  return "操作失败，请稍后重试";
}

/**
 * 耗时可读文案
 * @param ms 毫秒
 */
function durationText(ms?: number | null): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 1000) return `${ms} ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)} s`;
  const m = Math.floor(s / 60);
  return `${m}m ${Math.round(s - m * 60)}s`;
}

/**
 * 备份目录的相对路径（verify/delete 的 target 口径）：
 * backupPath 去掉 backupDir 前缀，如 `2026-11-24`。
 * 后端按相对路径在备份根目录内解析并做白名单校验，页面不传绝对路径。
 * @param row 历史行
 */
function relTarget(row: BackupHistoryRow): string {
  const p = row.backupPath || "";
  const root = config.value.backupDir || "";
  if (root && p.startsWith(root)) {
    return p.slice(root.length).replace(/^[\\/]+/, "");
  }
  // 兜底：取最后一段（日期目录名），保证仍指向备份根内的一级目录
  const segs = p.split(/[\\/]/).filter(Boolean);
  return segs.length ? segs[segs.length - 1] : p;
}

/**
 * 把后端时间压成文件名里的 yyyyMMddHHmmss。
 *
 * <p>旧批次脚本名形如 {@code database-monitordb-20261202073120.sql}，
 * 后缀是备份开始时间（startTime），不能用落库时间 createTime（会晚 1~2 分钟）。</p>
 *
 * @param value 后端时间字符串（ISO 或 yyyy-MM-dd HH:mm:ss）
 * @returns 14 位时间戳；无法解析返回空串
 */
function compactTimestamp(value?: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})/.exec(value || "");
  return m ? `${m[1]}${m[2]}${m[3]}${m[4]}${m[5]}${m[6]}` : "";
}

/**
 * 从历史行推导可恢复的脚本路径。
 *
 * <p>三种目录形态：</p>
 * <ul>
 *   <li>backupPath 直接是 .sql/.zip：原样返回；</li>
 *   <li>新批次 database-yyyy-MM-dd-&lt;ts&gt;-*：目录内固定 database.sql；</li>
 *   <li>旧批次 yyyy-MM-dd：目录内 database-&lt;db&gt;-&lt;yyyyMMddHHmmss&gt;.sql（时间取 startTime）。</li>
 * </ul>
 *
 * @param row 历史行
 * @returns 推导出的脚本绝对路径；无法确定返回空串
 */
function deriveScriptFile(row: BackupHistoryRow): string {
  const dir = (row.backupPath || "").replace(/[\\/]+$/, "");
  if (!dir) return "";
  if (/\.(sql|zip)$/i.test(dir)) return dir;
  const batchName = dir.split(/[\\/]/).pop() || "";
  if (/^database-\d{4}-\d{2}-\d{2}-\d{14,23}-/.test(batchName)) return `${dir}/database.sql`;
  const stamp = compactTimestamp(row.startTime);
  const db = (row.dbName || "").trim().replace(/[\\/:*?"<>|]/g, "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(batchName) && stamp && db) {
    return `${dir}/database-${db}-${stamp}.sql`;
  }
  return "";
}

/** 预检/恢复的脚本下拉候选：按备份历史推导，最新一个成功批次标记为「默认」。 */
const scriptFileOptions = computed<Array<{ label: string; value: string }>>(() => {
  const out: Array<{ label: string; value: string }> = [];
  const seen = new Set<string>();
  let markedDefault = false;
  for (const row of history.value) {
    // 产物已被清理的记录不能作为恢复脚本候选：选中后预检/恢复只会报「备份不存在」
    if (row.available === false) continue;
    const value = deriveScriptFile(row);
    if (!value || seen.has(value)) continue;
    seen.add(value);
    const ok = row.success !== 0;
    const prefix = !markedDefault && ok ? "默认 · " : row.success === 0 ? "失败 · " : "";
    if (!markedDefault && ok) markedDefault = true;
    const name = value.split(/[\\/]/).pop() || value;
    const when = (row.startTime || row.createTime || "").replace("T", " ").slice(0, 19);
    out.push({
      value,
      label: `${prefix}${when ? when + " · " : ""}${row.dbName || "默认库"} · ${name}`,
    });
    if (out.length >= 30) break;
  }
  return out;
});

// ==================== 进度面板 ====================

/** 进度条百分比：备份按表数、恢复按文件数推进；终态直接 100/异常 */
const progressPercent = computed<number>(() => {
  const p = progress.value;
  if (p.phase === "SUCCESS") return 100;
  if (p.phase === "FAILURE") return 100;
  if (p.type === "restore") {
    const total = p.filesTotal ?? 0;
    const done = p.filesDone ?? 0;
    return total > 0 ? Math.min(99, Math.round((done / total) * 100)) : 0;
  }
  const total = p.totalTables ?? 0;
  const fin = p.finishedTables ?? 0;
  return total > 0 ? Math.min(99, Math.round((fin / total) * 100)) : 0;
});

/** 进度明细一行文案（备份 / 恢复字段不同） */
const progressDetail = computed<string>(() => {
  const p = progress.value;
  if (p.type === "restore") {
    const parts = [
      `文件 ${p.filesDone ?? 0}/${p.filesTotal ?? 0}`,
      `执行 ${p.statementsExecuted ?? 0} / 处理 ${p.statementsProcessed ?? 0} / 跳过 ${p.statementsSkipped ?? 0} 条`,
    ];
    if (p.currentFile) parts.push(`当前 ${p.currentFile}`);
    if (p.dryRun) parts.push("试运行（事务内回滚）");
    return parts.join(" · ");
  }
  const parts = [
    `表 ${p.finishedTables ?? 0}/${p.totalTables ?? 0}`,
    `累计 ${p.totalRows ?? 0} 行`,
  ];
  if (p.table) parts.push(`当前 ${p.table}（${p.tableRows ?? 0} 行）`);
  return parts.join(" · ");
});

/** 剩余时间估算：按 SSE 帧推进速度线性外推（仅任务运行中有意义） */
const etaText = ref("");
let etaFirstAt = 0;
let etaLastDone = 0;

/**
 * 由最新进度帧更新 ETA；终态帧清零，新任务（完成数回退）自动重新计时
 * @param p 进度载荷
 */
function updateEta(p: BackupProgressEvent): void {
  if (p.phase === "SUCCESS" || p.phase === "FAILURE") {
    etaText.value = "";
    etaFirstAt = 0;
    etaLastDone = 0;
    return;
  }
  const total = p.type === "restore" ? p.filesTotal ?? 0 : p.totalTables ?? 0;
  const done = p.type === "restore" ? p.filesDone ?? 0 : p.finishedTables ?? 0;
  const now = Date.now();
  if (!etaFirstAt || done < etaLastDone) etaFirstAt = now;
  etaLastDone = done;
  if (total > 0 && done > 0 && done < total) {
    etaText.value = `预计剩余 ${durationText((now - etaFirstAt) / done * (total - done))}`;
  } else {
    etaText.value = total > 0 && done >= total ? "即将完成" : "";
  }
}

/**
 * 进度浮层（ReProcessTask）所需的任务数据形状。
 *
 * <p>与组件的 {@code ProcessTaskData} 结构一致；组件没有导出该类型，
 * 这里按契约声明一份，字段改动时两处同步。</p>
 */
interface BackupProcessTask {
  taskId: string;
  title: string;
  operation: string;
  phase: string;
  currentStep: string;
  progress: number;
  logs: string[];
  finished: boolean;
  success: boolean;
  message: string;
}

/**
 * 本次会话是否真的产生过任务。
 *
 * <p>{@code /status} 会带回上一次任务的终态快照；若直接据此渲染浮层，
 * 打开页面就会弹出一个「最近一次备份」的浮窗，挡住右下角内容。
 * 只有 SSE 收到帧、或 running 变真（本页面触发的任务）才置位。</p>
 */
const processSeen = ref(false);
/** 已被用户关闭的浮层任务 ID：同一个任务不再自动弹出，新任务重新出现 */
const dismissedProcessId = ref("");

watch(
  running,
  (value) => {
    if (value) processSeen.value = true;
  },
  { immediate: true },
);

const processTaskId = computed(() => {
  const p = progress.value;
  return `${p.type ?? "backup"}:${p.time ?? p.phase ?? ""}`;
});

/** 终态结论：只用后端真实返回的字段拼，缺失就留空，不臆造结果 */
const processResultText = computed<string>(() => {
  const p = progress.value;
  if (p.phase === "FAILURE") return p.errorMessage || "任务失败";
  if (p.phase !== "SUCCESS") return "";
  if (p.type === "restore") {
    const skipped = p.skippedStatements ? `，跳过 ${p.skippedStatements} 条` : "";
    return `执行 ${p.statements ?? 0} 条语句${skipped}`;
  }
  const size = p.totalSize != null ? `，共 ${formatBytes(p.totalSize)}` : "";
  return `${p.fileCount ?? 0} 个文件${size}`;
});

/**
 * 喂给 ReProcessTask 的任务列表：同一时刻只有一个备份/恢复任务。
 *
 * <p>终端区只放后端真的给过的信息（阶段时间、进度明细、ETA、过程说明、错误、终态结论），
 * 没有流水时也不会留一块空黑框。</p>
 */
const processTasks = computed<BackupProcessTask[]>(() => {
  const p = progress.value;
  if (!processSeen.value || !p.phase) return [];
  if (processTaskId.value === dismissedProcessId.value) return [];
  const finished = p.phase === "SUCCESS" || p.phase === "FAILURE";
  const logs: string[] = [];
  if (p.time) logs.push(`${p.time} · ${phaseText(p.phase)}`);
  logs.push(progressDetail.value);
  if (etaText.value) logs.push(etaText.value);
  if (p.message) logs.push(p.message);
  if (p.errorMessage) logs.push(`[错误] ${p.errorMessage}`);
  if (finished && processResultText.value) logs.push(`[结果] ${processResultText.value}`);
  return [
    {
      taskId: processTaskId.value,
      title: config.value.dbName || selectedTarget.value?.name || "当前目标",
      operation: p.type === "restore" ? "restore" : "backup",
      phase: phaseText(p.phase),
      currentStep: finished
        ? `${phaseText(p.phase)}${processResultText.value ? " · " + processResultText.value : ""}`
        : progressDetail.value,
      progress: progressPercent.value,
      logs,
      finished,
      success: p.phase === "SUCCESS",
      message: processResultText.value,
    },
  ];
});

/** 关闭进度浮层：只记住这一次任务，任务再次推进不会把浮层重新顶出来 */
function dismissProcessTask(taskId?: string): void {
  dismissedProcessId.value = taskId || processTaskId.value;
  // 同步告诉全局中心：宿主里那张卡片也别再被后续帧顶回来
  dismissGlobalProcessTask(dismissedProcessId.value);
}

/** 宿主是否已挂载全局过程浮层（挂了就不再渲染本页的一张，避免叠两层卡片） */
const processHostMounted = computed(() => isProcessHostMounted());

// ==================== 数据加载 ====================

/** 拉取任务状态快照（末次事件 + SSE 订阅数） */
async function loadStatus(fresh = false): Promise<void> {
  if (statusPending) {
    await statusPending;
    // 终态与提交回读必须发生在旧请求完成后；轮询则复用在途请求。
    if (!fresh || !viewAlive) return;
  }
  if (!viewAlive) return;
  if (statusPending) return statusPending;
  statusPending = fetchStatusSnapshot().finally(() => { statusPending = null; });
  return statusPending;
}

async function fetchStatusSnapshot(): Promise<void> {
  const requestId = ++statusRequestId;
  statusLoading.value = true;
  statusError.value = "";
  try {
    const snapshot = (await fetchBackupStatus()) ?? {};
    if (viewAlive && requestId === statusRequestId) status.value = snapshot;
  } catch (e) {
    if (viewAlive && requestId === statusRequestId) statusError.value = `加载任务状态失败: ${errText(e)}`;
  } finally {
    if (viewAlive && requestId === statusRequestId) statusLoading.value = false;
  }
}

/** 按当前目标加载配置与历史；历史契约以 dbName 精确过滤，不假设历史表有 datasource_id 列。 */
async function loadTargetData(): Promise<void> {
  const requestTargetId = selectedTargetId.value;
  const target = selectedTarget.value;
  const datasourceId = target?.datasourceId ?? null;
  const requestId = ++targetRequestId;
  ++verifyRequestId;
  verifyVisible.value = false;
  config.value = {};
  configReady.value = false;
  configError.value = "";
  history.value = [];
  historyError.value = "";
  historyLoading.value = true;
  loading.value = true;
  try {
    const nextConfig = (await fetchBackupConfig(datasourceId)) ?? {};
    if (!viewAlive || requestId !== targetRequestId || requestTargetId !== selectedTargetId.value) return;
    config.value = nextConfig;
    configReady.value = true;
    // 历史依赖目标配置，但不再拖住配置区和备份操作区的显示。
    void loadHistory();
  } catch (e) {
    if (viewAlive && requestId === targetRequestId) {
      configError.value = `加载目标配置失败: ${errText(e)}`;
      historyError.value = "目标配置尚未加载，请重试加载目标";
      historyLoading.value = false;
    }
  } finally {
    if (viewAlive && requestId === targetRequestId) loading.value = false;
  }
}

let targetRequestId = 0;
let historyRequestId = 0;
let statusRequestId = 0;

/**
 * 加载备份目标。
 *
 * <p>旧后端没有 /targets 时，用真实数据源台账补出可选 JDBC 目标，
 * 归属仍是数据源中心，不在页面里伪造备份能力。</p>
 */
async function loadBackupTargets(): Promise<BackupTarget[]> {
  try {
    return (await fetchBackupTargets()) ?? [];
  } catch (error) {
    const text = errText(error);
    if (!/404|S0503C0000|资源不存在/.test(text)) throw error;
    const rows = await fetchDataSources();
    const defaults: BackupTarget = {
      id: APP_DATABASE_BACKUP,
      name: "应用主库",
      type: "default",
      defaultTarget: true,
      available: true,
    };
    const jdbc = (rows ?? [])
      .filter(row => row.id != null && row.status !== 0 && isJdbcFamilyType(row.type))
      .map<BackupTarget>(row => ({
        id: String(row.id),
        datasourceId: row.id,
        name: row.name,
        type: row.type,
        dbName: row.database && !row.database.startsWith("jdbc:") ? row.database : undefined,
        jdbcUrl: row.jdbcUrl ?? undefined,
        available: !!(row.jdbcUrl || row.database),
      }));
    return [defaults, ...jdbc];
  }
}

/** 刷新全部（刷新按钮） */
async function refreshAll(): Promise<void> {
  if (refreshingAll.value) return;
  refreshingAll.value = true;
  configReady.value = false;
  configError.value = "";
  loading.value = true;
  historyLoading.value = true;
  historyError.value = "";
  ++targetRequestId;
  ++historyRequestId;
  void loadStatus();
  try {
    try {
      const nextTargets = await loadBackupTargets();
      if (!viewAlive) return;
      targets.value = nextTargets;
      if (!backupTargets.value.some((target) => target.id === selectedTargetId.value)) {
        selectedTargetId.value =
          backupTargets.value.find((target) => target.defaultTarget)?.id ??
          backupTargets.value[0]?.id ??
          APP_DATABASE_BACKUP;
      }
    } catch (e) {
      if (!viewAlive) return;
      configError.value = `加载备份目标失败: ${errText(e)}`;
      loading.value = false;
      historyLoading.value = false;
      historyError.value = "备份目标尚未加载，请重试加载目标";
      return;
    }
    await loadTargetData();
  } finally {
    refreshingAll.value = false;
  }
}

/**
 * 刷新当前目标的历史记录。
 *
 * @param options.silent 静默刷新：不切骨架、不重挂表格，只在后台把数据替换掉。
 *                       删除/清理这类「行已经没了」的操作必须走静默刷新——
 *                       否则 historyLoading 一置真，模板会用整块骨架替掉 ReTable，
 *                       用户看到的是「整张表刷了一遍」（表头、列宽、滚动位置全丢）。
 */
async function loadHistory(options?: { silent?: boolean }): Promise<void> {
  // SSE 终态可能早于配置响应；等配置确定范围后再查历史。
  if (!viewAlive || !configReady.value) return;
  const silent = options?.silent === true;
  const requestTargetId = selectedTargetId.value;
  const requestVersion = targetRequestId;
  const requestId = ++historyRequestId;
  const target = selectedTarget.value;
  const datasourceId = target?.datasourceId ?? null;
  const dbName = config.value.dbName || target?.dbName;
  if (!silent) historyLoading.value = true;
  historyError.value = "";
  if (!(datasourceId != null && datasourceId > 0) && !dbName) {
    history.value = [];
    historyTotal.value = 0;
    historyAppliedKeyword.value = "";
    historyStats.value = null;
    historyStatsStale.value = false;
    historyLoading.value = false;
    return;
  }
  try {
    // 服务端分页 + 服务端关键字检索：历史表随备份增长，固定取 50 条会让
    // 超出的记录不可见也不可删，且前端过滤在未加载数据上会给出错误的「没有」。
    const keyword = historyKeyword.value.trim();
    // 记录「本次查询真正用到的关键字」：清空输入框后工具条仍要留在屏幕上（否则搜索框和
    // 「搜索」按钮一起消失，用户只能刷新页面才能恢复全部记录）。工具条的 v-if 读它，
    // 而不是读输入框的实时值。
    historyAppliedKeyword.value = keyword;
    const page = await fetchBackupHistoryPage({
      pageSize: historyPageSize.value,
      pageNum: historyPageNum.value,
      datasourceId,
      dbName: dbName || undefined,
      keyword: keyword || undefined,
      status: filterStatus.value,
      scope: filterScope.value === "all" ? undefined : filterScope.value,
      includeData: filterIncludeData.value === "all" ? undefined : filterIncludeData.value === "data",
      order: filterOrder.value,
    });
    if (
      viewAlive && requestId === historyRequestId &&
      requestVersion === targetRequestId &&
      requestTargetId === selectedTargetId.value
    ) {
      history.value = page?.records ?? [];
      historyTotal.value = Number(page?.total ?? 0);
      selectedHistoryRows.value = [];
    }
  } catch (e) {
    if (
      viewAlive && requestId === historyRequestId &&
      requestVersion === targetRequestId &&
      requestTargetId === selectedTargetId.value
    ) {
      historyError.value = `加载备份记录失败: ${errText(e)}`;
    }
  } finally {
    // 统计带与历史同范围：历史落定后顺带刷新（筛选/排序不改变统计口径，静默失败只标过期）
    void loadHistoryStats({ silent });
    // 只要仍是最后一次 loadHistory 请求就复位骨架：targetRequestId 变化代表目标已切换，
    // 由新的 loadTargetData 接管 loading；旧请求若因版本不一致而不复位，会让骨架永久卡住
    // （实测 historyLoading 停在 true，表格一直不渲染）。静默刷新从未置真，不参与复位。
    if (!silent && viewAlive && requestId === historyRequestId) historyLoading.value = false;
  }
}

// ==================== SSE ====================

/**
 * 处理一条进度帧：更新面板；终态弹提示并刷新历史与状态。
 * @param e 进度载荷
 */
function onProgressEvent(e: BackupProgressEvent): void {
  // 全局卡片标题跟着当前目标走（桥按帧发布，页面切走后仍保留最后一次标题）
  setBackupTaskTitle(config.value.dbName || selectedTarget.value?.name || "数据库备份");
  if (!viewAlive) return;
  lastEvent.value = e;
  // 有真实进度帧 = 本页面确实在跑一个任务（区别于 /status 带回的历史快照）
  processSeen.value = true;
  updateEta(e);
  if (e.phase !== "SUCCESS" && e.phase !== "FAILURE") return;
  if (e.type === "restore") {
    if (e.success) {
      const extra = e.skippedStatements ? `，跳过 ${e.skippedStatements} 条` : "";
      message.success(`恢复完成：执行 ${e.statements ?? 0} 条语句${extra}`);
    } else {
      message.error(`恢复失败：${e.errorMessage || "未知错误"}`);
    }
  } else {
    if (e.success) {
      const size = e.totalSize != null ? `，共 ${formatBytes(e.totalSize)}` : "";
      message.success(`备份完成：${e.fileCount ?? 0} 个文件${size}`);
    } else {
      message.error(`备份失败：${e.errorMessage || "未知错误"}`);
    }
  }
  // 任务终态：新记录落库，静默补进列表即可，不切骨架（用户在盯着进度浮层）
  void loadHistory({ silent: true });
  void loadStatus(true);
}

// ==================== 断线兜底与离开提醒 ====================

/** 断线时补查进度；终态仍标记运行时继续回读，直到服务端释放任务锁。 */
let statusPollTimer: ReturnType<typeof setInterval> | null = null;
let viewAlive = false;

function syncStatusPolling(): void {
  const terminal = progress.value.phase === "SUCCESS" || progress.value.phase === "FAILURE";
  const need = viewAlive && running.value && (sseState.value !== "connected" || terminal);
  if (need && statusPollTimer == null) {
    statusPollTimer = setInterval(() => void loadStatus(), 3000);
  } else if (!need && statusPollTimer != null) {
    clearInterval(statusPollTimer);
    statusPollTimer = null;
  }
}

watch([running, sseState, () => progress.value.phase], syncStatusPolling, { immediate: true });

/** 任务进行中提醒勿刷新/关闭页面（服务端任务不受影响，保护前端观测窗口） */
function onBeforeUnload(e: BeforeUnloadEvent): void {
  if (running.value) {
    e.preventDefault();
    e.returnValue = "";
  }
}

watch(running, (v) => {
  if (v) window.addEventListener("beforeunload", onBeforeUnload);
  else window.removeEventListener("beforeunload", onBeforeUnload);
});

// ==================== 发起备份 ====================

/** 表清单筛选：按表名或表注释过滤，未输入时显示全部 */
const filteredTables = computed(() => {
  const kw = tableKeyword.value.trim().toLowerCase();
  if (!kw) return tableOptions.value;
  return tableOptions.value.filter(
    (t) => t.name.toLowerCase().includes(kw) || (t.comment ?? "").toLowerCase().includes(kw),
  );
});

/** 整库范围的表数量文案（无表时给「0 张表」而不是空白） */
const totalTableText = computed(() => `${tableOptions.value.length} 张表`);

/** 数据表按钮文案：由备份范围决定，整库恒为「全部表」 */
const scopeText = computed(() => {
  if (rangeMode.value === "all") {
    return tableOptions.value.length ? `全部表（${totalTableText.value}）` : "全部表";
  }
  return selectedTables.value.length ? `已选 ${selectedTables.value.length} 张表` : "请选择表";
});

/** 数据表按钮是否可用：整库时不可点（范围已包含全部表），选表时需目标可用且未在跑 */
const tableButtonDisabled = computed(() => rangeMode.value === "all" || !selectedTargetAvailable.value || running.value);

/** 选表范围是否还没选任何表：用于禁用提交，避免「选了选表却静默备份整库」 */
const tableSelectionMissing = computed(() => rangeMode.value === "tables" && selectedTables.value.length === 0);

/** 实际提交给后端的表清单：整库恒为空数组（后端按整库）*/
const submitTables = computed(() => (rangeMode.value === "tables" ? selectedTables.value : []));

/** 范围切换时同步已选清单：整库清空并暂存，切回选表恢复 */
watch(rangeMode, (mode, previous) => {
  if (mode === "all") {
    rememberedTables.value = [...selectedTables.value];
    selectedTables.value = [];
    return;
  }
  if (previous === "all") {
    selectedTables.value = [...rememberedTables.value];
  }
});

/** 切换目标后清空选表与分页：不同库的表清单/历史不能沿用 */
watch(selectedTargetId, () => {
  selectedTables.value = [];
  rememberedTables.value = [];
  tableOptions.value = [];
  tablesVisible.value = false;
  tableKeyword.value = "";
  // 换目标后历史是另一批记录，必须回到第一页并清空关键字与筛选
  historyPageNum.value = 1;
  historyKeyword.value = "";
  historyAppliedKeyword.value = "";
  filterStatus.value = "all";
  filterScope.value = "all";
  filterIncludeData.value = "all";
  filterOrder.value = "timeDesc";
  selectedHistoryRows.value = [];
});

/** 打开选表弹窗，按真实数据源拉取表清单（含表注释与表类型） */
async function openTablePicker(): Promise<void> {
  if (tableButtonDisabled.value) return;
  tablesVisible.value = true;
  tableKeyword.value = "";
  // 默认目标（datasourceId 为空）同样可选表：/table-infos 不带 datasource 即应用主库
  tablesLoading.value = true;
  try {
    tableOptions.value = await fetchDatasourceTableInfos(selectedDatasourceId.value);
  } catch (e) {
    tableOptions.value = [];
    if (viewAlive) message.error(`加载表清单失败: ${errText(e)}`);
  } finally {
    tablesLoading.value = false;
  }
}

/** 全选当前筛选结果（不覆盖已选中的其它表） */
function selectAllTables(): void {
  selectedTables.value = Array.from(
    new Set([...selectedTables.value, ...filteredTables.value.map((t) => t.name)]),
  );
}

/** 清空已选表 = 回到整库备份（范围与选择一起变，避免「清空了却还是选表范围」）
 *
 * <p>范围回到整库后数据表按钮即禁用，选表弹窗继续开着只会让人以为还能勾，
 * 所以一并关闭弹窗，让界面与「整库备份」状态一致。</p>
 */
function clearSelectedTables(): void {
  selectedTables.value = [];
  rememberedTables.value = [];
  rangeMode.value = "all";
  tablesVisible.value = false;
}

// ==================== 备份队列 ====================

/**
 * 队列状态文案。
 *
 * <p>队列只保留未完成的任务：{@code PENDING} = 未开始，{@code RUNNING} = 进行中。
 * 已完成（成功/失败/取消）的任务不再出现在队列里，而是作为一条备份记录落在「备份记录」列表。</p>
 */
function queueStatusText(status?: string | null): string {
  const map: Record<string, string> = {
    PENDING: "未开始",
    RUNNING: "进行中",
    FAILED: "失败",
    CANCELLED: "已取消",
  };
  return (status && map[status]) || status || "—";
}

/** 队列状态色 */
function queueStatusType(status?: string | null): "success" | "warning" | "danger" | "info" {
  if (status === "RUNNING") return "warning";
  if (status === "FAILED" || status === "CANCELLED") return "danger";
  return "info";
}

/** 队列任务范围文案：选表数 + 仅结构标记 */
function queueScope(task: BackupQueueItem["task"]): string {
  const raw = task.taskTables;
  let tables: string[] = [];
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as string[];
      tables = Array.isArray(parsed) ? parsed : [];
    } catch {
      tables = [];
    }
  }
  const scope = tables.length ? `${tables.length} 张表` : "全部表";
  return task.taskIncludeData === 0 ? `${scope} · 仅结构` : scope;
}

/** ReTable 统一宽类型入口（补 taskId 供 row-key 与列插槽使用，与原 el-table 同一份队列数据） */
const queueRows = computed<Array<Record<string, unknown>>>(
  () => queue.value.map((row) => ({ ...(row as unknown as Record<string, unknown>), taskId: row.task.id })) as unknown as Array<Record<string, unknown>>
);
const retryQueueRows = computed<Array<Record<string, unknown>>>(
  () => retryQueue.value.map((row) => ({ ...(row as unknown as Record<string, unknown>), taskId: row.task.id })) as unknown as Array<Record<string, unknown>>
);

/** 队列列定义与原 el-table 逐列对齐（# 列展示任务 table.id） */
const queueColumns: ReTableColumn[] = [
  { prop: "taskId", label: "#", slot: "taskId", width: 64 },
  { prop: "taskStatus", label: "状态", slot: "taskStatus", width: 96 },
  { prop: "scope", label: "范围", slot: "scope", minWidth: 150 },
  { prop: "progress", label: "进度", slot: "progress", width: 120 },
  { prop: "resumeMode", label: "恢复策略", slot: "resumeMode", width: 110 },
  { prop: "actions", label: "操作", slot: "actions", width: 150 },
];

/** 最近失败/取消队列列定义与原 el-table 逐列对齐 */
const retryQueueColumns: ReTableColumn[] = [
  { prop: "taskId", label: "#", slot: "taskId", width: 64 },
  { prop: "taskStatus", label: "状态", slot: "taskStatus", width: 96 },
  { prop: "scope", label: "范围", slot: "scope", minWidth: 130 },
  { prop: "progress", label: "进度", slot: "progress", width: 110 },
  { prop: "taskError", label: "错误", slot: "taskError", minWidth: 160 },
  { prop: "actions", label: "操作", slot: "actions", width: 76, align: "center" },
];

/** 排队中 / 进行中的任务数：队列图标入口的徽标，0 时隐藏 */
const activeQueueCount = computed(
  () => queue.value.filter((row) => row.task.taskStatus === "PENDING" || row.task.taskStatus === "RUNNING").length,
);

/** 拉取队列（失败保留旧列表，不把队列渲染成空） */
async function loadQueue(): Promise<void> {
  queueLoading.value = true;
  try {
    // 未完成任务与「可重试的失败任务」一起拉，抽屉同时展示两段
    const [active, retryable] = await Promise.all([
      fetchBackupQueue(20),
      fetchRetryableQueue(10).catch(() => [] as BackupQueueItem[]),
    ]);
    queue.value = active ?? [];
    retryQueue.value = retryable ?? [];
  } catch {
    // 队列是辅助信息，失败时不弹错打断主流程
  } finally {
    queueLoading.value = false;
  }
}

/**
 * 重试失败/取消的队列任务（按任务自身的续跑/重跑策略重置）。
 *
 * @param id 任务 ID
 */
async function retryQueueTask(id: number): Promise<void> {
  if (retryingTaskId.value === id) return;
  retryingTaskId.value = id;
  try {
    const ok = await retryDatabaseBackup(id);
    if (!ok) {
      message.warning("该任务当前不可重试（可能已在执行或已成功）");
      return;
    }
    message.success("已重新加入队列");
    await Promise.all([loadQueue(), loadHistory({ silent: true })]);
  } catch (e) {
    message.error(`重试失败: ${errText(e)}`);
  } finally {
    retryingTaskId.value = null;
  }
}

/** 同一页面只允许一个备份浮层：打开新浮层前先关闭其他浮层，避免抽屉与恢复弹窗叠层遮挡 */
function closeOtherBackupOverlays(except: "queue" | "operLog" | "restore" | "preflight" | "plan"): void {
  if (except !== "queue") queueDrawerVisible.value = false;
  if (except !== "operLog") operLogVisible.value = false;
  if (except !== "restore") restoreVisible.value = false;
  if (except !== "preflight") preflightVisible.value = false;
  if (except !== "plan") planDrawerVisible.value = false;
}

/** 打开操作日志抽屉：先关闭队列与恢复相关浮层 */
function openOperLogDrawer(): void {
  closeOtherBackupOverlays("operLog");
  operLogVisible.value = true;
}

/** 拉取计划列表（失败保留上次读数，不把计划渲染成空）。 */
async function loadPlans(): Promise<void> {
  plansLoading.value = true;
  try {
    backupPlans.value = (await fetchBackupPlans()) ?? [];
  } catch {
    // 计划是辅助入口，失败时不弹错打断主流程
  } finally {
    plansLoading.value = false;
  }
}

/** 打开计划抽屉：先关闭其他浮层，再拉最新计划。 */
async function openPlanDrawer(): Promise<void> {
  closeOtherBackupOverlays("plan");
  planDrawerVisible.value = true;
  await loadPlans();
}

/** 以左栏当前目标/范围预填新建计划（不另起一套参数口径）。 */
function startNewPlan(): void {
  planForm.id = null;
  planForm.name = "";
  planForm.cron = "";
  planForm.enabled = true;
}

/** 编辑计划：回填名称/cron/启停，目标与范围仍沿用计划自身台账（保存时一并带上）。 */
function editPlan(plan: BackupPlanRow): void {
  planForm.id = plan.id;
  planForm.name = plan.planName || "";
  planForm.cron = plan.planCron || "";
  planForm.enabled = (plan.planEnabled ?? 1) !== 0;
}

/** 保存计划（cron 非法由后端拒绝；成功后以回读渲染下次运行时间）。 */
async function savePlan(): Promise<void> {
  if (planSaving.value) return;
  const name = planForm.name.trim();
  const cron = planForm.cron.trim();
  if (!name) {
    message.warning("请填写计划名称");
    return;
  }
  if (cron && cron.split(/\s+/).length !== 6) {
    message.warning("cron 须为 6 段表达式（秒 分 时 日 月 周），留空表示仅手动触发");
    return;
  }
  planSaving.value = true;
  try {
    const existing = planForm.id != null ? backupPlans.value.find((p) => p.id === planForm.id) : undefined;
    const saved = await saveBackupPlan({
      id: planForm.id,
      name,
      datasourceId: existing?.planDatasourceId ?? selectedDatasourceId.value,
      tables: existing ? recordTablesFromPlan(existing) : submitTables.value,
      includeData: existing ? existing.planIncludeData !== 0 : scopeMode.value === "full",
      resumeMode: existing?.planResumeMode === "RESTART" ? "RESTART" : resumeMode.value,
      cron: cron || null,
      enabled: planForm.enabled,
    });
    if (!viewAlive) return;
    message.success(`计划已保存：${saved.planName || name}`);
    planForm.id = saved.id;
    await loadPlans();
  } catch (e) {
    if (viewAlive) message.error(`保存计划失败: ${errText(e)}`);
  } finally {
    planSaving.value = false;
  }
}

/** 从计划台账的选表 JSON 读表名（编辑回填用；解析失败按整库）。 */
function recordTablesFromPlan(plan: BackupPlanRow): string[] {
  const raw = plan.planTables;
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as string[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** 启停计划（启用时后端按 cron 重算下次运行时间）。 */
async function togglePlanEnabled(plan: BackupPlanRow): Promise<void> {
  const next = (plan.planEnabled ?? 1) === 0;
  try {
    const ok = await setBackupPlanEnabled(plan.id, next);
    if (!ok) {
      message.warning("计划不存在或已删除，请刷新后重试");
      return;
    }
    message.success(next ? "计划已启用" : "计划已停用");
    await loadPlans();
  } catch (e) {
    message.error(`启停计划失败: ${errText(e)}`);
  }
}

/** 手动触发一次计划（停用计划也可手动跑，立即往现有队列入队）。 */
async function triggerPlanNow(plan: BackupPlanRow): Promise<void> {
  try {
    const taskId = await triggerBackupPlan(plan.id);
    message.success(`已入队 #${taskId}`);
    await Promise.all([loadPlans(), loadQueue(), loadHistory({ silent: true })]);
  } catch (e) {
    message.error(`触发计划失败: ${errText(e)}`);
  }
}

/** 删除计划（已入队任务与历史记录不受影响；先确认）。 */
async function removePlan(plan: BackupPlanRow): Promise<void> {
  try {
    await message.confirm(`确定删除计划「${plan.planName || plan.id}」？已入队的任务与备份记录不受影响。`, "删除备份计划");
  } catch {
    return;
  }
  try {
    const ok = await deleteBackupPlan(plan.id);
    if (!ok) {
      message.warning("计划不存在或已删除，请刷新后重试");
      return;
    }
    message.success("计划已删除");
    if (planForm.id === plan.id) startNewPlan();
    await loadPlans();
  } catch (e) {
    message.error(`删除计划失败: ${errText(e)}`);
  }
}

/** 打开队列抽屉：每次打开都拉一次最新任务，避免看到旧快照 */
async function openQueueDrawer(): Promise<void> {
  closeOtherBackupOverlays("queue");
  queueDrawerVisible.value = true;
  await Promise.all([loadQueue(), loadQueueSettings()]);
}

// ==================== 队列调度配置 ====================

/** 队列调度配置：默认串行立即执行（上一个完成后立刻开始下一个） */
const queueSettings = ref<BackupQueueSettings>({ mode: "IMMEDIATE", intervalSeconds: 0 });
const queueSettingsLoading = ref(false);
const queueSettingsSaving = ref(false);
/** 间隔执行时的秒数草稿（切到间隔执行时用它，保存后才写回后端） */
const queueIntervalDraft = ref<number>(60);
const QUEUE_MODE_OPTIONS = [
  { label: "立即执行", value: "IMMEDIATE" },
  { label: "间隔执行", value: "INTERVAL" },
];

/** 调度策略文案 */
const queueSettingsText = computed(() =>
  queueSettings.value.mode === "INTERVAL"
    ? `每个任务结束后等待 ${queueSettings.value.intervalSeconds} 秒再执行下一个`
    : "上一个任务完成后立即执行下一个",
);

/** 读取队列调度配置（失败保留当前值，不把配置渲染成空） */
async function loadQueueSettings(): Promise<void> {
  queueSettingsLoading.value = true;
  try {
    const settings = await fetchBackupQueueSettings();
    if (settings) {
      queueSettings.value = {
        mode: settings.mode === "INTERVAL" ? "INTERVAL" : "IMMEDIATE",
        intervalSeconds: settings.intervalSeconds ?? 0,
      };
      if (queueSettings.value.mode === "INTERVAL" && queueSettings.value.intervalSeconds > 0) {
        queueIntervalDraft.value = queueSettings.value.intervalSeconds;
      }
    }
  } catch {
    // 旧后端没有 /queue/settings 时保持默认（立即执行），不阻断队列查看
  } finally {
    queueSettingsLoading.value = false;
  }
}

/** 保存队列调度配置：以接口回读为准，非法值由后端归一 */
async function persistQueueSettings(mode: "IMMEDIATE" | "INTERVAL"): Promise<void> {
  if (queueSettingsSaving.value) return;
  const interval = mode === "INTERVAL" ? Math.max(1, Math.floor(queueIntervalDraft.value || 0)) : 0;
  queueSettingsSaving.value = true;
  try {
    const saved = await saveBackupQueueSettings({ mode, intervalSeconds: interval });
    if (saved) {
      queueSettings.value = {
        mode: saved.mode === "INTERVAL" ? "INTERVAL" : "IMMEDIATE",
        intervalSeconds: saved.intervalSeconds ?? 0,
      };
      if (queueSettings.value.mode === "INTERVAL" && queueSettings.value.intervalSeconds > 0) {
        queueIntervalDraft.value = queueSettings.value.intervalSeconds;
      }
    }
    message.success(`队列调度已更新：${queueSettingsText.value}`);
  } catch (e) {
    message.error(`保存队列调度失败: ${errText(e)}`);
    void loadQueueSettings();
  } finally {
    queueSettingsSaving.value = false;
  }
}

/** 切换调度策略（立即执行直接保存；间隔执行先按草稿秒数保存） */
function onQueueModeChange(mode: string | number | boolean): void {
  void persistQueueSettings(mode === "INTERVAL" ? "INTERVAL" : "IMMEDIATE");
}

/** 修改间隔秒数（输入框 change 或回车提交时保存，避免每敲一个数字都打接口） */
function applyQueueInterval(value?: number | undefined): void {
  if (queueSettings.value.mode !== "INTERVAL") return;
  if (typeof value === "number" && Number.isFinite(value)) {
    queueIntervalDraft.value = value;
  }
  void persistQueueSettings("INTERVAL");
}

// 有 PENDING/RUNNING 任务时每 5s 刷新队列进度；任务全部收口后停轮询并刷新备份记录
// （完成的队列项会从队列消失、作为一条记录落到「备份记录」，所以收口时必须回读历史）
watch(
  queue,
  (rows) => {
    const active = rows.some((row) => row.task.taskStatus === "PENDING" || row.task.taskStatus === "RUNNING");
    if (active && queueTimer == null) {
      queueTimer = setInterval(() => void loadQueue(), 5000);
    } else if (!active && queueTimer != null) {
      clearInterval(queueTimer);
      queueTimer = null;
      // 队列收口 = 后台完成，记录是「新增」而不是用户翻页，静默补进列表
      void loadHistory({ silent: true });
    }
  },
  { deep: true },
);

/** 加入备份队列（落表持久化；与立即备份共用单任务锁） */
async function enqueueBackup(): Promise<void> {
  // 队列允许在已有任务执行时继续入队，只挡「正在提交」与未就绪状态
  if (starting.value || loading.value || !configReady.value || !selectedTargetAvailable.value || !config.value.enabled) return;
  if (tableSelectionMissing.value) {
    message.warning("已选择「选表」范围，请先勾选要备份的表");
    return;
  }
  starting.value = true;
  try {
    const taskId = await enqueueDatabaseBackup({
      datasourceId: selectedDatasourceId.value,
      tables: submitTables.value,
      includeData: scopeMode.value === "full",
      scope: submitTables.value.length ? "table" : "database",
      mode: "auto",
      resumeMode: resumeMode.value,
    });
    if (!viewAlive) return;
    message.success(`已加入备份队列${taskId != null ? ` #${taskId}` : ""}（${scopeText.value} · ${resumeMode.value === "RESUME" ? "按表续跑" : "整任务重跑"}）`);
    // 队列任务由后台唤醒立即开跑；先刷新一次以便徽标与抽屉立刻反映新任务
    await Promise.all([loadQueue(), loadHistory({ silent: true })]);
  } catch (e) {
    if (viewAlive) message.error(`加入队列失败: ${errText(e)}`);
  } finally {
    starting.value = false;
  }
}

/** 队列行展开状态（按任务 ID 记展开与否，刷新列表不丢展开态） */
const expandedQueueTasks = ref<Set<number>>(new Set());

function toggleQueueExpand(id: number): void {
  const next = new Set(expandedQueueTasks.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  expandedQueueTasks.value = next;
}

/** 按表重试在途表名（防重复点击；整任务重试共用 retryingTaskId 之外的独立锁） */
const retryingTableKey = ref("");

/** 只重试展开行里点名的失败表（其余表状态不动；后端拒绝时明确提示不静默整任务重跑）。 */
async function retryQueueTables(taskId: number, tables: string[]): Promise<void> {
  const key = `${taskId}:${tables.join(",")}`;
  if (retryingTableKey.value === key || !tables.length) return;
  retryingTableKey.value = key;
  try {
    const ok = await retryDatabaseBackupTables(taskId, tables);
    if (!ok) {
      message.warning("该表当前不可单独重试（可能已完成或不在失败态）");
      return;
    }
    message.success(`已重新排队 ${tables.length} 张失败表`);
    await Promise.all([loadQueue(), loadHistory({ silent: true })]);
  } catch (e) {
    message.error(`按表重试失败: ${errText(e)}`);
  } finally {
    retryingTableKey.value = "";
  }
}

/** 队列行展开明细：范围、策略、进度计数与最近产物路径（均为行数据回显，不另起请求） */
function queueDetailText(row: BackupQueueItem): string {
  const t = row.task;
  const parts = [
    queueScope(t),
    t.taskResumeMode === "RESTART" ? "整任务重跑" : "按表续跑",
    `已完成 ${row.done}/${row.total}`,
  ];
  if (row.failed) parts.push(`失败 ${row.failed}`);
  if (row.pending) parts.push(`待执行 ${row.pending}`);
  if (t.taskAttempt != null && t.taskAttempt > 0) parts.push(`已尝试 ${t.taskAttempt} 次`);
  if (t.taskError) parts.push(`错误：${t.taskError}`);
  if (t.taskBackupPath) parts.push(`最近产物：${t.taskBackupPath}`);
  return parts.join(" · ");
}

/** 取消尚未开始的队列任务（危险动作先确认，取消零请求） */
async function cancelQueueTask(id: number): Promise<void> {
  try {
    await message.confirm("将取消该队列任务（尚未开始执行的部分不会再跑）。是否继续？", "取消队列任务");
  } catch {
    return;
  }
  try {
    await cancelDatabaseBackup(id);
    message.success("已取消");
    await loadQueue();
  } catch (e) {
    message.error(`取消失败: ${errText(e)}`);
  }
}

/** 合并队列任务的已完成表脚本，并带入现有恢复弹窗（各表为独立快照） */
async function mergeQueueTask(task: BackupQueueItem["task"]): Promise<void> {
  try {
    const res = await mergeDatabaseBackup(task.id);
    openRestoreWithScript(res.scriptFile, task.taskDatasourceId ?? null, null);
    // 合并脚本没有 manifest，关闭 SHA-256 校验避免预检必失败
    restoreForm.verifyChecksum = false;
    message.success(`已合并 ${res.tables} 张表（${formatBytes(res.bytes)}），请确认目标后执行恢复`);
  } catch (e) {
    message.error(`合并失败: ${errText(e)}`);
  }
}

/** 立即备份（后端单任务锁，并发触发会报「已有任务在执行中」） */
async function startBackup(): Promise<void> {
  if (starting.value || loading.value || refreshingAll.value || !configReady.value || statusLoading.value || statusError.value || !selectedTargetAvailable.value || !config.value.enabled || running.value) return;
  if (tableSelectionMissing.value) {
    message.warning("已选择「选表」范围，请先勾选要备份的表");
    return;
  }
  starting.value = true;
  try {
    await triggerDatabaseBackup(selectedDatasourceId.value, {
      tables: submitTables.value,
      includeData: scopeMode.value === "full",
      scope: submitTables.value.length ? "table" : "database",
      mode: "auto",
    });
    if (!viewAlive) return;
    message.success(`备份任务已提交（${scopeText.value}${scopeMode.value === "schema" ? " · 仅表结构" : ""}），进度见右下角任务浮层`);
    await loadStatus(true);
  } catch (e) {
    if (viewAlive) message.error(`发起备份失败: ${errText(e)}`);
  } finally {
    starting.value = false;
  }
}

/**
 * 按历史记录重试备份。
 *
 * <p>重试是「原样重放」：目标、范围、选表、结构/数据与模式都取该记录自己的元数据，
 * 不再复用左栏当前选择 —— 用户切过目标后点旧记录的重试，按当前选择跑会备份错库。
 * 旧记录没有元数据时按库名匹配目标；连目标都匹配不到就明确拒绝，不猜。</p>
 *
 * @param row 历史记录
 */
async function retryRowBackup(row: BackupHistoryRow): Promise<void> {
  if (starting.value || running.value || refreshingAll.value || !configReady.value || !config.value.enabled) return;
  const target = resolveRecordTarget(row.datasourceId, row.dbName);
  if (!target) {
    message.error(`找不到该记录的数据源（${row.dbName || "未知库"}），请确认目标仍存在后重试`);
    return;
  }
  if (target.available === false) {
    message.error(`目标「${target.name}」当前不可用，无法重试`);
    return;
  }
  const tables = recordTables(row);
  const scope: "database" | "table" = row.backupScope === "table" || row.backupScope === "database"
    ? row.backupScope
    : tables.length ? "table" : "database";
  const includeData = row.includeData !== 0;
  const mode: "auto" | "native" | "jdbc" = row.backupMode === "native" || row.backupMode === "jdbc"
    ? row.backupMode
    : "auto";
  if (!row.backupScope) message.warning("该记录缺少范围信息，按整库重试");
  starting.value = true;
  try {
    await triggerDatabaseBackup(target.datasourceId ?? null, { tables, includeData, scope, mode });
    if (!viewAlive) return;
    message.success(`已按记录重试：${target.name}${tables.length ? ` · 选表 ${tables.length} 张` : " · 整库"}${includeData ? "" : " · 仅结构"}`);
    await loadStatus(true);
  } catch (e) {
    if (viewAlive) message.error(`重试备份失败: ${errText(e)}`);
  } finally {
    starting.value = false;
  }
}

// ==================== 恢复弹窗 ====================

const restoreVisible = ref(false);
const restoring = ref(false);
const restoreTargetId = ref(APP_DATABASE_BACKUP);
/** 恢复目标切换时同步 datasourceId（v-model 只写 id 字符串，这一步把对应数字 ID 带上） */
function onRestoreTargetChange(value: string | number | (string | number)[] | null): void {
  const id = value == null ? null : String(value);
  if (!id) return;
  const target = targets.value.find((item: BackupTarget) => item.id === id);
  restoreTargetId.value = id;
  restoreDatasourceId.value = target?.datasourceId ?? null;
}
const restoreDatasourceId = ref<number | null>(null);
const restoreForm = reactive({
  scriptFile: "",
  dropBeforeCreate: false,
  continueOnError: false,
  skipEmptyCheck: false,
  verifyChecksum: true,
  /** 目标库不存在时先建库（仅 MySQL 族；后端按安全字符校验库名） */
  createDatabaseIfNotExists: false,
  /** 新库名（为空沿用连接串原库名） */
  newDatabaseName: "",
  /** UI 上的风险确认勾选；提交时映射为 confirm=true */
  confirmAck: false,
});
/** 恢复脚本语句预览（只读，不执行；空数组表示未预览或无可预览语句） */
const restorePreview = ref<BackupScriptPreviewRow[]>([]);
const restorePreviewLoading = ref(false);
const restorePreviewError = ref("");

/** 拉取恢复脚本前 5 条语句预览（仅 .sql；失败只在弹窗内提示，不挡恢复提交）。 */
async function loadRestorePreview(): Promise<void> {
  const target = restoreForm.scriptFile.trim();
  restorePreview.value = [];
  restorePreviewError.value = "";
  if (!target || !target.toLowerCase().endsWith(".sql")) return;
  restorePreviewLoading.value = true;
  try {
    restorePreview.value = await previewDatabaseRestoreScript(target, 5);
  } catch (e) {
    restorePreviewError.value = `预览失败：${errText(e)}`;
  } finally {
    restorePreviewLoading.value = false;
  }
}

/** ReSelect 允许自由输入与清空，统一收敛为字符串表单值。 */
function toStringValue(value: unknown): string {
  if (value == null) return "";
  return typeof value === "string" ? value : String(value);
}

/** 恢复脚本下拉：历史备份候选 + 允许直接输入绝对路径。 */
const restoreScript = computed<string | number | (string | number)[] | null>({
  get: () => restoreForm.scriptFile,
  set: (value) => {
    restoreForm.scriptFile = toStringValue(value);
  },
});

/**
 * 以指定脚本打开恢复弹窗（预检通过后可一键带入 / 队列合并脚本带入）。
 *
 * <p>目标按记录自带的数据源 ID 或库名解析；两者都没有时（例如左栏「恢复数据库」入口）
 * 才回落到当前选择。始终不让「当前左栏选择」顶替记录的目标 —— 否则会把 A 库脚本
 * 恢复进 B 库。</p>
 *
 * @param scriptFile   恢复脚本路径
 * @param datasourceId 记录所属数据源 ID（可选）
 * @param dbName       记录所属库名（旧记录无 ID 时按库名匹配）
 */
function openRestoreWithScript(scriptFile: string, datasourceId?: number | null, dbName?: string | null): void {
  if (refreshingAll.value) return;
  const target = resolveRecordTarget(datasourceId ?? null, dbName ?? null) || selectedTarget.value;
  if (!target) {
    message.error("找不到恢复目标数据源，请先在左栏选择目标");
    return;
  }
  closeOtherBackupOverlays("restore");
  restoreTargetId.value = target.id;
  restoreDatasourceId.value = target.datasourceId ?? null;
  restoreForm.scriptFile = scriptFile;
  restoreForm.dropBeforeCreate = false;
  restoreForm.continueOnError = false;
  restoreForm.skipEmptyCheck = false;
  restoreForm.verifyChecksum = true;
  restoreForm.createDatabaseIfNotExists = false;
  restoreForm.newDatabaseName = "";
  restoreForm.confirmAck = false;
  restorePreview.value = [];
  restorePreviewError.value = "";
  restoreVisible.value = true;
  void loadRestorePreview();
}

/**
 * 打开恢复弹窗（默认脚本取该行备份目录下按命名规则推导的 .sql）
 * @param row 历史行
 */
function openRestore(row: BackupHistoryRow): void {
  const target = resolveRecordTarget(row.datasourceId, row.dbName);
  if (!target) {
    message.error(`找不到该记录的数据源（${row.dbName || "未知库"}），无法恢复`);
    return;
  }
  openRestoreWithScript(
    deriveScriptFile(row) || "",
    target.datasourceId ?? null,
    target.dbName,
  );
}

/** dropBeforeCreate + skipEmptyCheck 同开 = 清库重建，页面动态升级警告 */
const restoreExtremeRisk = computed(() => restoreForm.dropBeforeCreate && restoreForm.skipEmptyCheck);
/** 恢复弹窗所选目标当前是否可恢复（目标下拉的 disabled 口径保持一致） */
const restoreTargetAvailable = computed(
  () => targets.value.some((item) => item.id === restoreTargetId.value && item.available !== false && item.restoreSupported !== false),
);

/** 提交恢复（confirm 必须为 true，后端才接受） */
async function submitRestore(): Promise<void> {
  if (restoring.value) return;
  const target = targets.value.find((item: BackupTarget) => item.id === restoreTargetId.value);
  if (!target || target.available === false || target.restoreSupported === false) {
    message.warning("恢复目标不存在或当前不可用，请关闭窗口后重新打开");
    return;
  }
  if (!restoreForm.scriptFile.trim()) {
    message.warning("请填写待恢复的脚本文件路径（.sql 或 .zip）");
    return;
  }
  if (!restoreForm.confirmAck) {
    message.warning("恢复会写入目标库，请先勾选风险确认");
    return;
  }
  restoring.value = true;
  try {
    await triggerDatabaseRestore({
      scriptFile: restoreForm.scriptFile.trim(),
      dropBeforeCreate: restoreForm.dropBeforeCreate,
      continueOnError: restoreForm.continueOnError,
      skipEmptyCheck: restoreForm.skipEmptyCheck,
      verifyChecksum: restoreForm.verifyChecksum,
      confirm: true,
      datasourceId: restoreDatasourceId.value,
      createDatabaseIfNotExists: restoreForm.createDatabaseIfNotExists,
      newDatabaseName: restoreForm.newDatabaseName.trim() || undefined,
    });
    if (!viewAlive) return;
    message.success("恢复任务已提交，进度见右下角任务浮层");
    restoreVisible.value = false;
    await loadStatus(true);
  } catch (e) {
    if (viewAlive) message.error(`发起恢复失败: ${errText(e)}`);
  } finally {
    restoring.value = false;
  }
}

// ==================== 预检弹窗 ====================

const preflightVisible = ref(false);
const preflighting = ref(false);
const preflightTargetId = ref(APP_DATABASE_BACKUP);
/** 预检目标切换时同步 datasourceId（v-model 只写 id 字符串，这一步把对应数字 ID 带上） */
function onPreflightTargetChange(value: string | number | (string | number)[] | null): void {
  const id = value == null ? null : String(value);
  if (!id) return;
  const target = targets.value.find((item: BackupTarget) => item.id === id);
  preflightTargetId.value = id;
  preflightDatasourceId.value = target?.datasourceId ?? null;
  preflightResult.value = null;
  preflightError.value = "";
}
const preflightDatasourceId = ref<number | null>(null);
const preflightForm = reactive({
  scriptFile: "",
  /** true=试运行（事务内执行后回滚）；false=只读预检 */
  dryRun: false,
  verifyChecksum: true,
});
/** 预检脚本下拉：历史备份候选 + 允许直接输入绝对路径。 */
const preflightScript = computed<string | number | (string | number)[] | null>({
  get: () => preflightForm.scriptFile,
  set: (value) => {
    preflightForm.scriptFile = toStringValue(value);
  },
});
const preflightResult = ref<BackupPreflightResult | null>(null);
/** 预检被后端拒绝时的可读原因：只弹 toast 的话用户关掉就再也看不到，必须留在弹窗内 */
const preflightError = ref("");
let preflightRequestId = 0;

watch(preflightForm, () => { preflightResult.value = null; preflightError.value = ""; }, { flush: "sync" });

watch(preflightVisible, (visible) => {
  if (!visible) {
    ++preflightRequestId;
  }
}, { flush: "sync" });

/**
 * 打开预检弹窗
 * @param row 历史行
 */
function openPreflight(row: BackupHistoryRow): void {
  if (refreshingAll.value) return;
  const target = resolveRecordTarget(row.datasourceId, row.dbName);
  if (!target) {
    message.error(`找不到该记录的数据源（${row.dbName || "未知库"}），无法预检`);
    return;
  }
  closeOtherBackupOverlays("preflight");
  preflightTargetId.value = target.id;
  preflightDatasourceId.value = target.datasourceId ?? null;
  preflightForm.scriptFile = deriveScriptFile(row) || "";
  preflightForm.dryRun = false;
  preflightForm.verifyChecksum = true;
  preflightResult.value = null;
  preflightVisible.value = true;
}

/** 提交预检（不写库；dryRun 时后端在事务内执行后回滚） */
async function submitPreflight(): Promise<void> {
  if (preflighting.value) return;
  const target = targets.value.find((item: BackupTarget) => item.id === preflightTargetId.value);
  if (!target || target.available === false || target.restoreSupported === false) {
    message.warning("预检目标不存在或当前不可用，请关闭窗口后重新打开");
    return;
  }
  if (!preflightForm.scriptFile.trim()) {
    message.warning("请填写待预检的脚本文件路径（.sql 或 .zip）");
    return;
  }
  preflighting.value = true;
  const requestId = ++preflightRequestId;
  const requestTargetId = preflightTargetId.value;
  preflightResult.value = null;
  preflightError.value = "";
  try {
    const result = await preflightDatabaseRestore({
      scriptFile: preflightForm.scriptFile.trim(),
      dryRun: preflightForm.dryRun,
      verifyChecksum: preflightForm.verifyChecksum,
      datasourceId: preflightDatasourceId.value,
    });
    if (viewAlive && requestId === preflightRequestId && requestTargetId === preflightTargetId.value) {
      preflightResult.value = result;
    }
  } catch (e) {
    if (viewAlive && requestId === preflightRequestId && requestTargetId === preflightTargetId.value) {
      // 弹窗内保留原因（如「备份不存在」），不依赖会被自动关闭的 toast
      preflightError.value = `预检未执行：${errText(e)}`;
      message.error(`预检失败: ${errText(e)}`);
    }
  } finally {
    if (viewAlive) preflighting.value = false;
  }
}

/** 预检通过后，把当前脚本一键带入恢复弹窗（免去手工抄路径） */
function carryToRestore(): void {
  const sf = preflightForm.scriptFile.trim();
  if (!sf) return;
  const target = targets.value.find((item: BackupTarget) => item.id === preflightTargetId.value);
  if (!target) return;
  preflightVisible.value = false;
  openRestoreWithScript(sf, target.datasourceId ?? null, target.dbName);
}

// ==================== 行内操作：校验 / 删除 ====================

/** 校验结果弹窗状态 */
const verifyVisible = ref(false);
const verifyTarget = ref("");
const verifyResult = ref<BackupVerifyResult | null>(null);
let verifyRequestId = 0;

watch(verifyVisible, (visible) => {
  if (!visible) ++verifyRequestId;
}, { flush: "sync" });

/**
 * 校验该行备份产物（按 manifest 核对字节数与 SHA-256），结果落弹窗面板可追查
 * @param row 历史行
 */
async function verifyRow(row: BackupHistoryRow): Promise<void> {
  const target = relTarget(row);
  const requestTargetId = selectedTargetId.value;
  const requestId = ++verifyRequestId;
  verifyTarget.value = target;
  verifyResult.value = null;
  verifyVisible.value = true;
  try {
    const r = await verifyDatabaseBackup(target);
    if (!viewAlive || requestId !== verifyRequestId || requestTargetId !== selectedTargetId.value) return;
    verifyResult.value = r;
    if (r.success) {
      message.success(`校验通过：${r.filesChecked ?? 0} 个文件与清单一致`);
    } else {
      message.error(`校验未通过（${r.filesChecked ?? 0} 个文件），详见结果面板`);
    }
  } catch (e) {
    if (!viewAlive || requestId !== verifyRequestId || requestTargetId !== selectedTargetId.value) return;
    verifyVisible.value = false;
    message.error(`校验失败: ${errText(e)}`);
  }
}

/**
 * 删除该行备份目录下的全部产物文件（后端白名单：database-* 与 manifest.json）
 * @param row 历史行
 */
const deleting = ref(false);

async function removeRow(row: BackupHistoryRow): Promise<void> {
  if (deleting.value) return;
  deleting.value = true;
  const target = relTarget(row);
  try {
    try {
      await message.confirm(`删除备份「${target}」目录下的全部产物文件？该操作不可恢复`, "删除确认");
    } catch {
      return;
    }
    if (!viewAlive) return;
    const removed = await deleteDatabaseBackupFiles(target);
    if (!viewAlive) return;
    message.success(`已删除 ${removed ?? 0} 个文件`);
    // 静默更新：先把这一行从当前页摘掉（用户立刻看到行消失），再后台回查校准总数与
    // 产物可用状态。不回查的话行数会与实际不符；切骨架重查则是「整张表刷一遍」，
    // 表头/列宽/滚动位置全丢——两者都不可接受。
    const index = history.value.findIndex((r) => r.id === row.id);
    if (index >= 0) {
      history.value.splice(index, 1);
      historyTotal.value = Math.max(0, historyTotal.value - 1);
    }
    await loadHistory({ silent: true });
  } catch (e) {
    if (viewAlive) message.error(`删除失败: ${errText(e)}`);
  } finally {
    deleting.value = false;
  }
}

// ==================== 生命周期 ====================

onMounted(() => {
  viewAlive = true;
  void loadQueue();
  void loadQueueSettings();
  // 首屏关键数据先取：SSE 是长连接，会长期占用同域一条 HTTP/1.1 连接；
  // 若与 targets/config/history 同时发起，浏览器连接池被占满后首屏请求会排队
  // （实测 /targets 从 2.5s 恶化到 40s，撞上 30s 超时后页面停在「正在加载」）。
  // 因此先等 refreshAll 落定，再单独建立进度通道。
  void refreshAll().finally(() => {
    if (viewAlive) startProgressStream();
  });
});

/** 本页的收帧监听（连接归模块级桥持有，页面卸载只摘监听，不拆连接） */
let detachBackupListener: (() => void) | null = null;

/**
 * 挂上进度监听并确保模块级桥已建连。
 *
 * <p>连接归桥持有：页面切走后任务没结束，全局卡片仍按真实帧推进；
 * 页面只负责把自己的面板监听挂上去（卸载即摘）。</p>
 */
function startProgressStream(): void {
  if (!viewAlive) return;
  ensureBackupProcessBridge();
  if (!detachBackupListener) {
    detachBackupListener = attachBackupListener(onProgressEvent);
  }
}

/** 摘掉本页监听（不动桥的连接） */
function stopProgressStream(): void {
  detachBackupListener?.();
  detachBackupListener = null;
}

/** 桥重连成功（含页面回来后的重连）：补拉一次任务快照 */
watch(
  () => backupLink.state,
  (state) => {
    if (state === "connected" && viewAlive) {
      void loadStatus(true);
    }
  },
);

/** 页面隐藏时摘监听（桥继续跑，保证全局卡片仍实时）；回到前台再挂上 */
function onVisibilityChange(): void {
  if (document.visibilityState === "hidden") {
    stopProgressStream();
    return;
  }
  if (viewAlive) startProgressStream();
}
document.addEventListener("visibilitychange", onVisibilityChange);

onBeforeUnmount(() => {
  viewAlive = false;
  document.removeEventListener("visibilitychange", onVisibilityChange);
  ++targetRequestId;
  ++historyRequestId;
  ++verifyRequestId;
  ++preflightRequestId;
  ++statusRequestId;
  stopProgressStream();
  if (queueTimer != null) {
    clearInterval(queueTimer);
    queueTimer = null;
  }
  if (statusPollTimer != null) {
    clearInterval(statusPollTimer);
    statusPollTimer = null;
  }
  window.removeEventListener("beforeunload", onBeforeUnload);
});
</script>

<template>
  <div class="dbb-page">
    <!-- 未启用提示：后端 enabled=false 时整页只读，操作按钮全部禁用 -->
    <ReAlert
      v-if="configReady && !config.enabled"
      class="dbb-disabled"
      type="warning"
      :closable="false"
      show-icon
      title="备份中心未启用（plugin.monitor.database-backup.enabled=false）"
      description="请在后端配置中开启 database-backup 开关后重启服务；本页仅展示配置与历史。"
    />

    <div class="dbb-workspace">
      <!-- 左栏宽度由 ReRailSplit 拖拽控制并持久化（双击复位、聚焦后 ←/→ 微调） -->
      <aside class="dbb-panel dbb-control" :style="{ width: `${railWidth}px` }" aria-label="备份目标与操作">
        <div class="dbb-control__field">
          <label class="dbb-form__label" for="dbb-target">备份目标数据源</label>
          <el-select
            id="dbb-target"
            v-model="selectedTargetId"
            class="dbb-target-select"
            aria-label="备份目标数据源"
            :loading="refreshingAll && !targets.length"
            :disabled="refreshingAll || restoreVisible || preflightVisible"
            @change="loadTargetData"
          >
            <ReOption
              v-for="target in backupTargets"
              :key="target.id"
              :label="`${target.name}${target.dbName ? ` · ${target.dbName}` : ''}${target.product ? ` · ${target.product}` : ''}`"
              :value="target.id"
              :disabled="target.available === false"
            />
          </el-select>
          <p v-if="selectedTarget?.capabilityNote" class="dbb-target-note">{{ selectedTarget.capabilityNote }}</p>
          <ReButton size="small" icon="Setting" class="dbb-tool-open" @click="openTools">客户端工具</ReButton>
        </div>

        <ReAlert
          v-if="selectedTarget && !selectedTargetAvailable"
          type="warning"
          :closable="false"
          show-icon
          title="当前目标不可用"
          description="该数据源没有可解析的 JDBC 连接，备份、恢复和预检操作已禁用。"
        />

        <ReErrorState
          v-if="configError"
          type="error"
          size="compact"
          title="备份目标加载失败"
          :description="configError"
          retry-text="重新加载"
          :loading="refreshingAll"
          @retry="refreshAll"
        />
        <div class="dbb-control__details" :aria-busy="loading">
          <div class="dbb-control__detail">
            <span class="dbb-control__label">数据库</span>
            <strong :class="{ 'dbb-loading': loading }">{{ loading ? "正在加载…" : configReady ? config.dbName || selectedTarget?.dbName || "未解析" : "—" }}</strong>
          </div>
          <div class="dbb-control__detail">
            <span class="dbb-control__label">目标实例</span>
            <span class="dbb-mono" :class="{ 'dbb-loading': loading }" :title="configReady ? config.jdbcUrl || selectedTarget?.jdbcUrl || '' : ''">
              {{ loading ? "正在加载…" : configReady ? config.jdbcUrl || selectedTarget?.jdbcUrl || "连接信息未解析" : "—" }}
            </span>
          </div>
          <div class="dbb-control__detail">
            <span class="dbb-control__label">备份目录</span>
            <span class="dbb-mono" :class="{ 'dbb-loading': loading }" :title="configReady ? config.backupDir || '' : ''">{{ loading ? "正在加载…" : configReady ? config.backupDir || "—" : "—" }}</span>
          </div>
        </div>

        <div v-if="configReady" class="dbb-control__badges">
          <ReTag size="small" effect="plain" :type="config.consistentSnapshot ? 'success' : 'info'">
            一致性快照 {{ config.consistentSnapshot ? "开" : "关" }}
          </ReTag>
          <ReTag size="small" effect="plain" :type="config.writeManifest ? 'success' : 'info'">
            manifest {{ config.writeManifest ? "开" : "关" }}
          </ReTag>
          <ReTag size="small" effect="plain" type="info">
            保留 {{ config.retentionDays ?? "—" }} 天
            <template v-if="config.maxBackupCount != null">· 上限 {{ config.maxBackupCount }} 份</template>
          </ReTag>
        </div>

        <div class="dbb-control__actions">
          <div class="dbb-scope">
            <div class="dbb-scope__row">
              <span class="dbb-control__label">备份范围</span>
              <ReSegmented v-model="rangeMode" :options="RANGE_OPTIONS" size="small" :disabled="running" aria-label="备份范围" />
            </div>
            <div class="dbb-scope__row">
              <span class="dbb-control__label">数据表</span>
              <ReButton
                icon="Grid"
                size="small"
                :disabled="tableButtonDisabled"
                :tip="rangeMode === 'all' ? '整库备份包含全部表；切到「选表」后可按表勾选' : '打开表清单，按表勾选备份范围'"
                @click="openTablePicker"
              >
                {{ scopeText }}
              </ReButton>
            </div>
            <div class="dbb-scope__row">
              <span class="dbb-control__label">导出内容</span>
              <ReSegmented v-model="scopeMode" :options="SCOPE_OPTIONS" size="small" :disabled="running" aria-label="导出内容" />
            </div>
            <div class="dbb-scope__row">
              <span class="dbb-control__label">中断恢复</span>
              <ReSegmented v-model="resumeMode" :options="RESUME_OPTIONS" size="small" aria-label="中断恢复策略" />
            </div>
          </div>
          <p v-if="backupActionBlockReason" class="dbb-action-block-reason" role="status">{{ backupActionBlockReason }}</p>
          <ReButton
            icon="FolderAdd"
            :loading="starting"
            :disabled="loading || refreshingAll || !configReady || statusLoading || !!statusError || !config.enabled || !selectedTargetAvailable || tableSelectionMissing"
            :tip="backupActionBlockReason || undefined"
            @click="enqueueBackup"
          >加入队列</ReButton>
          <ReButton
            icon="VideoPlay"
            type="primary"
            :loading="starting"
            :disabled="loading || refreshingAll || !configReady || statusLoading || !!statusError || !config.enabled || running || !selectedTargetAvailable || tableSelectionMissing"
            :tip="backupActionBlockReason || undefined"
            @click="startBackup"
          >立即备份</ReButton>
          <ReButton
            icon="RefreshLeft"
            :disabled="loading || refreshingAll || !configReady || statusLoading || !!statusError || running || !selectedRestoreAvailable"
            :tip="restoreActionBlockReason || undefined"
            @click="openRestoreWithScript('')"
          >恢复数据库</ReButton>
        </div>
        <div class="dbb-control__footer">
          <span class="dbb-sse" :class="`is-${sseState}`" role="status" aria-live="polite">
            <i class="dbb-sse__dot"></i>
            {{ sseText }}<template v-if="sseSubscribers > 0"> · {{ sseSubscribers }} 个订阅</template>
          </span>
          <ReButton
            icon="Setting"
            size="small"
            class="dbb-dir-config"
            tip="配置备份根目录"
            :disabled="running"
            @click="openDirConfig"
          >配置</ReButton>
        </div>
      </aside>

      <ReRailSplit
        v-model:width="railWidth"
        class="dbb-rail-split"
        storage-key="datasource.backup.rail.width.v1"
        :min="250"
        :max="440"
        :default-width="288"
        :right-min="560"
        label="拖拽调整备份控制栏宽度"
      />

      <div class="dbb-main" role="region" aria-label="备份任务与历史">
        <!-- 任务进度放在右下角 ReProcessTask 浮层里展示，主栏顶部不再常驻进度条，
             把纵向空间留给备份记录表。仅「任务状态加载失败」时在主栏顶部留一条
             就地重试的提示，避免失败被静默吞掉。 -->
        <ReErrorState
          v-if="statusError"
          type="server"
          size="compact"
          title="任务状态加载失败"
          :description="statusError"
          retry-text="重新加载"
          :loading="statusLoading"
          @retry="loadStatus()"
        />

        <!-- 备份记录：备份队列已收进标题栏的图标入口（ReDrawer），主栏只保留记录表 -->
        <section class="dbb-panel dbb-table-card">
          <div class="dbb-table-head">
            <div>
              <h2 class="dbb-table-head__title">备份记录</h2>
              <p class="dbb-table-head__desc">
                {{ selectedTarget?.name || "当前目标" }} · {{ loading ? "正在加载数据库信息…" : config.dbName || selectedTarget?.dbName || "数据库名未解析" }}
              </p>
            </div>
            <div class="dbb-table-head__aside">
              <span v-if="!historyLoading && !historyError" class="dbb-toolbar__count dbb-muted">{{ filteredHistory.length }} / {{ history.length }} 条</span>
              <ReButton
                icon="Tickets"
                layout="square"
                tip="操作日志（备份/恢复与数据源操作）"
                class="dbb-queue-entry"
                @click="openOperLogDrawer"
              />
              <ReBadge :value="activeQueueCount" :max="99" type="warning" :hidden="activeQueueCount === 0">
                <ReButton
                  icon="Tickets"
                  layout="square"
                  tip="备份队列"
                  class="dbb-queue-entry"
                  @click="openQueueDrawer"
                />
              </ReBadge>
              <ReButton
                icon="Calendar"
                layout="square"
                tip="备份计划（到点入队）"
                class="dbb-queue-entry"
                @click="openPlanDrawer"
              />
            </div>
          </div>
          <!-- 历史统计带：同范围聚合（总数/成功率/大小/最近失败）；取数失败保留上次读数并标过期 -->
          <div
            v-if="!historyLoading && !historyError && configReady"
            class="dbb-stats"
            :class="{ 'dbb-stats--warn': historyStatsWarn, 'dbb-stats--stale': historyStatsStale }"
            role="status"
            aria-label="备份历史统计"
          >
            <template v-if="historyStats">
              <span class="dbb-stats__item">共 <b>{{ historyStats.total }}</b> 条</span>
              <span class="dbb-stats__item">成功 <b>{{ historyStats.success }}</b> · 失败
                <button type="button" class="dbb-stats__link" :title="`只看失败（${historyStats.failure} 条）`" @click="drillFailure()"><b>{{ historyStats.failure }}</b></button>
              </span>
              <span class="dbb-stats__item">成功率 <b>{{ historyStatsRateText }}</b></span>
              <span class="dbb-stats__item">近7日 <b>{{ historyWeekRateText }}</b>（{{ historyStats.weekSuccess ?? 0 }}/{{ historyStats.weekTotal ?? 0 }}）</span>
              <span class="dbb-stats__item">平均耗时 <b>{{ historyAvgDurationText }}</b></span>
              <span class="dbb-stats__item">产物总量 <b>{{ formatBytes(historyStats.totalBytes) }}</b></span>
              <span v-if="historyStats.lastFailureAt" class="dbb-stats__item dbb-stats__fail" :title="historyStats.lastFailureMsg || ''">
                最近失败 {{ formatDateTime(historyStats.lastFailureAt) }}
              </span>
              <span v-else-if="historyStats.total > 0" class="dbb-stats__item">暂无失败</span>
              <span v-if="historyStats.failureTop?.length" class="dbb-stats__item">
                失败Top：
                <button
                  v-for="top in historyStats.failureTop"
                  :key="top.dbName"
                  type="button"
                  class="dbb-stats__link"
                  :title="`只看 ${top.dbName} 的失败（${top.failure} 条）`"
                  @click="drillFailure(top.dbName)"
                >{{ top.dbName }} {{ top.failure }}</button>
              </span>
              <span v-if="historyStatsStale" class="dbb-stats__stale">统计已过期，点「重新加载」刷新</span>
            </template>
            <template v-else>
              <span class="dbb-stats__item">{{ historyStatsLoading ? "统计加载中…" : "统计暂无数据" }}</span>
            </template>
          </div>
          <!-- 历史工具条：状态/范围/内容筛选 + 排序（服务端）+ 关键字检索 + 批量动作 + 清理/导出
               检索无命中时 history/total 都为 0，但工具条必须保留（否则用户无法清空关键字恢复，
               只能刷新页面）；有失效记录时也保留（此时才能点「清理失效记录」） -->
          <div
            v-if="!historyLoading && !historyError && (history.length || historyTotal || historyKeyword.trim() || historyAppliedKeyword || unavailableCount > 0)"
            class="dbb-toolbar"
          >
            <el-select v-model="filterStatus" class="dbb-toolbar__select" size="small" aria-label="按备份状态筛选" @change="onHistoryFilterChange">
              <ReOption label="全部状态" value="all" />
              <ReOption label="仅成功" value="success" />
              <ReOption label="仅失败" value="failure" />
            </el-select>
            <el-select v-model="filterScope" class="dbb-toolbar__select" size="small" aria-label="按备份范围筛选" @change="onHistoryFilterChange">
              <ReOption label="全部范围" value="all" />
              <ReOption label="整库" value="database" />
              <ReOption label="选表" value="table" />
            </el-select>
            <el-select v-model="filterIncludeData" class="dbb-toolbar__select" size="small" aria-label="按导出内容筛选" @change="onHistoryFilterChange">
              <ReOption label="全部内容" value="all" />
              <ReOption label="结构+数据" value="data" />
              <ReOption label="仅结构" value="schema" />
            </el-select>
            <el-select v-model="filterOrder" class="dbb-toolbar__select" size="small" aria-label="备份记录排序" @change="onHistoryFilterChange">
              <ReOption label="最新优先" value="timeDesc" />
              <ReOption label="最久优先" value="timeAsc" />
              <ReOption label="耗时最长" value="costDesc" />
            </el-select>
            <span class="dbb-toolbar__search">
              <ReInput
                v-model="historyKeyword"
                placeholder="搜索库名 / 备份目录 / 错误（服务端检索）"
                clearable
                @keyup.enter="applyHistorySearch"
                @clear="applyHistorySearch"
              />
            </span>
            <ReButton icon="Search" @click="applyHistorySearch">搜索</ReButton>
            <ReButton
              icon="CircleCheck"
              type="primary"
              plain
              :loading="batchBusy"
              :disabled="!batchVerifiableRows.length"
              :tip="!selectedHistoryRows.length ? '先勾选要校验的行' : batchVerifiableRows.length ? `校验已选 ${batchVerifiableRows.length} 条产物（SHA-256）` : '已选行产物均已不存在，无法校验'"
              @click="batchVerify"
            >批量校验<template v-if="selectedHistoryRows.length">（{{ selectedHistoryRows.length }}）</template></ReButton>
            <ReButton
              icon="Delete"
              type="danger"
              plain
              :loading="batchBusy"
              :disabled="!batchDeletableRows.length"
              :tip="!selectedHistoryRows.length ? '先勾选要删除的行' : `删除已选 ${batchDeletableRows.length} 条产物文件`"
              @click="batchDelete"
            >批量删除<template v-if="selectedHistoryRows.length">（{{ selectedHistoryRows.length }}）</template></ReButton>
            <ReButton
              icon="Delete"
              type="danger"
              plain
              :loading="purgingStale"
              :disabled="unavailableCount === 0"
              :tip="unavailableCount === 0 ? '当前页没有产物已不存在的记录' : `清理全部 ${unavailableCount} 条失效记录（本页可见数；只删记录，不动磁盘产物）`"
              @click="purgeStale"
            >清理失效记录</ReButton>
            <el-dropdown trigger="click" @command="(cmd: string) => { if (cmd === 'all') void exportAllHistoryCsv(); else if (cmd === 'selected') exportSelectedHistoryCsv(); else exportHistoryCsv(); }">
              <ReButton icon="Download" :disabled="!filteredHistory.length">导出 CSV</ReButton>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item command="page">当前页（{{ filteredHistory.length }} 条）</el-dropdown-item>
                  <el-dropdown-item command="all">当前筛选全部（{{ historyTotal }} 条）</el-dropdown-item>
                  <el-dropdown-item command="selected" :disabled="!selectedHistoryRows.length">已勾选（{{ selectedHistoryRows.length }} 条）</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </div>
          <!-- 历史首次加载：骨架行占住表格区域，避免空态/表头闪烁 -->
          <div v-if="historyLoading" class="dbb-table-skeleton" role="status" aria-busy="true" aria-label="正在加载备份记录">
            <ReSkeleton loading animated :rows="6" />
          </div>
          <ReErrorState
            v-else-if="historyError"
            type="error"
            size="compact"
            title="备份记录加载失败"
            :description="historyError"
            retry-text="重新加载"
            :loading="historyLoading"
            @retry="configReady ? loadHistory() : refreshAll()"
          />
          <div v-else-if="!filteredHistory.length" class="dbb-table-empty">
            <ReEmpty
              :description="!historyScopeAvailable
                ? '未解析目标库名，无法安全筛选该目标的历史记录'
                : history.length ? '没有符合筛选条件的备份记录' : '暂无备份记录，点击「立即备份」生成一次逻辑备份'"
              :image-size="80"
            />
          </div>
          <BackupHistoryTable
            v-else
            :data="filteredHistory"
            :loading="historyLoading"
            :columns="[
              { prop: 'success', label: '状态', width: 80, slot: 'success' },
              { prop: 'dbName', label: '数据库', width: 120 },
              { prop: 'progress', label: '进度', width: 128, slot: 'progress' },
              { prop: 'backupScope', label: '范围', width: 90, slot: 'scope' },
              { prop: 'includeData', label: '导出内容', width: 100, slot: 'includeData' },
              { prop: 'trigger', label: '触发', width: 70, slot: 'trigger' },
              { prop: 'operator', label: '操作人', width: 80, slot: 'operator' },
              { prop: 'verifyStatus', label: '自动校验', width: 100, slot: 'verifyStatus' },
              { prop: 'backupPath', label: '备份目录', width: 180, slot: 'backupPath' },
              { prop: 'fileCount', label: '文件数', width: 80 },
              { prop: 'totalSizeBytes', label: '大小', width: 90, slot: 'size' },
              { prop: 'durationMillis', label: '耗时', width: 90, slot: 'duration' },
              { prop: 'startTime', label: '开始时间', width: 150, slot: 'startTime' },
              { prop: 'errorMessage', label: '错误', width: 180, slot: 'error' },
              { prop: 'actions', label: '操作', width: 200, slot: 'actions' },
            ]"
            size="default"
            :border="false"
            :stripe="false"
            row-key="id"
            :config="{ selection: { enable: true, dragSelect: false } }"
            table-id="db-backup-history"
            class="dbb-table"
            @selection-change="onHistorySelectionChange"
          >
            <template #col-success="{ row }">
              <ReTag size="small" :type="isSuccess(row) ? 'success' : 'danger'" effect="plain">
                {{ isSuccess(row) ? "成功" : "失败" }}
              </ReTag>
            </template>
            <template #col-scope="{ row }">
              <span>{{ rowScopeText(row) }}</span>
            </template>
            <template #col-includeData="{ row }">
              <span>{{ rowIncludeText(row) }}</span>
            </template>
            <template #col-trigger="{ row }">
              <ReTag size="small" effect="plain" :type="rowTriggerText(row) === '队列' ? 'info' : 'primary'">{{ rowTriggerText(row) }}</ReTag>
            </template>
            <template #col-operator="{ row }">
              <span>{{ row.operator || "—" }}</span>
            </template>
            <template #col-verifyStatus="{ row }">
              <ReTag v-if="row.verifyStatus === 'PASS'" size="small" effect="plain" type="success">已校验</ReTag>
              <ReTag v-else-if="row.verifyStatus === 'FAIL'" size="small" effect="plain" type="danger">校验失败</ReTag>
              <span v-else class="dbb-dash">—</span>
            </template>
            <template #col-backupPath="{ row }">
              <span
                class="dbb-mono dbb-path"
                :title="`${row.backupPath || ''}（点击复制完整路径）`"
                @click="copyRowPath(row)"
              >{{ relTarget(row) }}</span>
              <ReTag v-if="row.available === false" size="small" type="info" effect="plain" class="dbb-path-gone">产物已清理</ReTag>
            </template>
            <template #col-size="{ row }">
              <span>{{ formatBytes(row.totalSizeBytes) }}</span>
            </template>
            <template #col-duration="{ row }">
              <span>{{ durationText(row.durationMillis) }}</span>
            </template>
            <template #col-progress="{ row }">
              <ReProgressCell
                :progress="backupProgress(row).progress"
                :status="backupProgress(row).status"
                :label="backupProgress(row).label"
                title="最近一次备份"
                :details="backupProgressDetails(row)"
                aria-label="备份完成进度"
              />
            </template>
            <template #col-startTime="{ row }">
              <div class="dbb-time">
                <span class="dbb-mono">{{ row.startTime ? formatDateTime(row.startTime) : "—" }}</span>
                <span v-if="relativeTime(row.startTime)" class="dbb-time__rel">{{ relativeTime(row.startTime) }}</span>
              </div>
            </template>
            <template #col-error="{ row }">
              <span v-if="row.errorMessage" class="dbb-error dbb-error--cell" :title="row.errorMessage">{{ row.errorMessage }}</span>
              <span v-else class="dbb-dash">—</span>
            </template>
            <template #col-actions="{ row }">
              <div class="dbb-ops">
                <ReButton icon="Document" layout="square" :title="row.available === false ? '产物已不存在，无法校验' : '校验产物（SHA-256）'" aria-label="校验产物（SHA-256）" class="dbb-op" :disabled="refreshingAll || row.available === false" @click="verifyRow(row)" />
                <ReButton icon="Search" layout="square" :title="row.available === false ? '产物已被清理，无法预检' : '恢复预检'" aria-label="恢复预检" class="dbb-op" :disabled="refreshingAll || !restoreRowActionAvailable || row.available === false" @click="openPreflight(row)" />
                <ReButton icon="RefreshLeft" layout="square" :title="row.available === false ? '产物已被清理，无法恢复' : '恢复'" aria-label="恢复" class="dbb-op" :disabled="refreshingAll || !restoreRowActionAvailable || row.available === false" @click="openRestore(row)" />
                <ReButton
                  v-if="!isSuccess(row)"
                  icon="RefreshRight"
                  layout="square"
                  type="primary"
                  title="按该记录的目标与范围重试备份"
                  aria-label="按该记录重试备份"
                  class="dbb-op"
                  :disabled="refreshingAll || !configReady || !config.enabled || running"
                  @click="retryRowBackup(row)"
                />
                 <ReButton icon="Delete" layout="square" type="danger" title="删除产物文件" aria-label="删除产物文件" class="dbb-op" :disabled="refreshingAll || deleting" @click="removeRow(row)" />
              </div>
            </template>
          </BackupHistoryTable>
          <!-- 服务端分页器：历史可能远超单页，必须能翻页 -->
          <div v-if="historyTotal > historyPageSize" class="dbb-pager">
            <el-pagination
              background
              layout="total, sizes, prev, pager, next"
              :total="historyTotal"
              :current-page="historyPageNum"
              :page-size="historyPageSize"
              :page-sizes="[20, 50, 100]"
              @current-change="onHistoryPageChange"
              @size-change="onHistorySizeChange"
            />
          </div>
        </section>
      </div>
    </div>

    <!-- 客户端工具：按数据库族配置 bin 目录、检测版本、在线下载 portable 客户端 -->
    <ReDialog v-if="toolsVisible" v-model="toolsVisible" title="数据库客户端工具" width="min(780px, 94vw)" :close-on-click-modal="false">
      <div class="dbb-tools">
        <p class="dbb-muted">原生备份优先使用客户端工具；未安装时自动回落 JDBC。MySQL / PostgreSQL 支持下载 zip 后自动解压，SQL Server / Oracle 需手工安装。</p>
        <p v-if="toolsLoading" class="dbb-loading" role="status" aria-busy="true">正在加载工具配置…</p>
        <p v-else-if="toolsFailed" class="dbb-tools__empty" role="status">
          客户端工具清单加载失败（后端不可用或接口未提供）。
          <ReButton size="small" @click="loadTools()">重试</ReButton>
        </p>
        <p v-else-if="!tools.length" class="dbb-tools__empty" role="status">
          后端未返回客户端工具清单。
          <ReButton size="small" @click="loadTools()">重试</ReButton>
        </p>
        <div v-for="tool in tools" :key="tool.product" class="dbb-tool">
          <div class="dbb-tool__head">
            <b>{{ tool.label }}</b>
            <ReTag size="small" effect="plain" :type="tool.available ? 'success' : 'info'">
              {{ tool.available ? "已就绪" : "未检测到" }}
            </ReTag>
            <span v-if="tool.version" class="dbb-muted dbb-tool__version">{{ tool.version }}</span>
            <span class="dbb-muted dbb-tool__note">{{ tool.note }}</span>
            <a v-if="tool.officialUrl" class="dbb-tool__source" :href="tool.officialUrl" target="_blank" rel="noopener noreferrer">官方来源</a>
          </div>
          <template v-if="toolDrafts[tool.product] && tool.toolMode !== 'none'">
            <div class="dbb-tool__body">
              <ReInput v-model="toolDrafts[tool.product].binDir" placeholder="客户端 bin 目录（留空走 PATH）" clearable />
              <div class="dbb-tool__actions">
                <ReButton
                  v-if="tool.downloadable"
                  size="small"
                  :loading="toolBusy[tool.product]"
                  :progress="toolDownloadProgress(tool)"
                  :disabled="toolBusy[tool.product] || toolDownloads[tool.product]?.state === 'RUNNING' || !tool.downloadable"
                  @click="downloadTool(tool)"
                >{{ toolDownloadLabel(tool) }}</ReButton>
                <ReButton size="small" :loading="toolBusy[tool.product]" @click="saveTool(tool)">保存</ReButton>
                <ReButton size="small" :loading="toolBusy[tool.product]" @click="detectTool(tool)">检测</ReButton>
              </div>
              <div v-if="toolDownloads[tool.product]?.state === 'RUNNING'" class="dbb-tool__progress">
                下载中… {{ toolDownloads[tool.product].totalBytes > 0 ? Math.round(toolDownloads[tool.product].downloadedBytes / toolDownloads[tool.product].totalBytes * 100) : '—' }}%
                · {{ Math.round((toolDownloads[tool.product].downloadedBytes || 0) / 1048576) }} MB
                <span v-if="toolDownloads[tool.product].totalBytes > 0"> / {{ Math.round(toolDownloads[tool.product].totalBytes / 1048576) }} MB</span>
              </div>
            </div>
          </template>
          <p v-else class="dbb-muted">文件型数据库，无需外部客户端工具。</p>
        </div>
      </div>
      <template #footer>
        <ReButton @click="toolsVisible = false">关闭</ReButton>
      </template>
    </ReDialog>

    <!-- 恢复弹窗：危险操作，必须勾选风险确认（confirm=true） -->
    <ReDialog v-if="restoreVisible" v-model="restoreVisible" title="恢复数据库" width="min(560px, 92vw)" :close-on-click-modal="false" :close-on-press-escape="!restoring" :show-close="!restoring">
      <div class="dbb-form">
        <p class="dbb-target-note">目标数据源：{{ targetLabel(restoreTargetId) }}</p>
        <div class="dbb-form__item">
          <label class="dbb-form__label" for="dbb-restore-target">恢复目标数据源</label>
          <ReSelect
            id="dbb-restore-target"
            v-model="restoreTargetId"
            class="dbb-target-select"
            aria-label="恢复目标数据源"
            :disabled="restoring"
            @update:model-value="onRestoreTargetChange"
          >
            <ReOption
              v-for="target in backupTargets"
              :key="target.id"
              :label="`${target.name}${target.dbName ? ` · ${target.dbName}` : ''}${target.product ? ` · ${target.product}` : ''}`"
              :value="target.id"
              :disabled="target.available === false || target.restoreSupported === false"
            />
          </ReSelect>
        </div>
        <div class="dbb-form__item">
          <label class="dbb-form__label dbb-form__label--tip">
            脚本文件（.sql 或 .zip）
            <el-tooltip content="可从历史备份中选择，或输入备份目录内的 .sql/.zip 绝对路径" :trigger="['hover', 'focus', 'click']">
              <button type="button" class="dbb-input-tip" aria-label="脚本路径说明">
                <InfoFilled aria-hidden="true" focusable="false" />
              </button>
            </el-tooltip>
          </label>
          <ReSelect
            v-model="restoreScript"
            class="dbb-script-picker"
            :options="scriptFileOptions"
            placeholder="选择历史备份脚本，或直接输入绝对路径"
            filterable
            allow-create
            clearable
          />
        </div>
        <div class="dbb-form__switches">
          <div class="dbb-switch-line">
            <span>恢复前先 DROP 同名表（dropBeforeCreate）</span>
            <ReSegmented v-model="restoreForm.dropBeforeCreate" :options="BOOLEAN_OPTIONS" size="small" aria-label="恢复前先 DROP 同名表" />
          </div>
          <div class="dbb-switch-line">
            <span>单条语句失败后继续（continueOnError）</span>
            <ReSegmented v-model="restoreForm.continueOnError" :options="BOOLEAN_OPTIONS" size="small" aria-label="单条语句失败后继续" />
          </div>
          <div class="dbb-switch-line">
            <span>跳过「目标库非空」检查（skipEmptyCheck）</span>
            <ReSegmented v-model="restoreForm.skipEmptyCheck" :options="BOOLEAN_OPTIONS" size="small" aria-label="跳过目标库非空检查" />
          </div>
          <div class="dbb-switch-line">
            <span>校验 manifest SHA-256（verifyChecksum）</span>
            <ReSegmented v-model="restoreForm.verifyChecksum" :options="BOOLEAN_OPTIONS" size="small" aria-label="校验 manifest SHA-256" />
          </div>
          <div class="dbb-switch-line">
            <span>目标库不存在时先建库（仅 MySQL 族）</span>
            <ReSegmented v-model="restoreForm.createDatabaseIfNotExists" :options="BOOLEAN_OPTIONS" size="small" aria-label="目标库不存在时先建库" />
          </div>
        </div>
        <div v-if="restoreForm.createDatabaseIfNotExists" class="dbb-form__item">
          <label class="dbb-form__label" for="dbb-restore-new-db">新库名</label>
          <ReInput
            id="dbb-restore-new-db"
            v-model="restoreForm.newDatabaseName"
            placeholder="留空沿用目标库名；字母开头，仅字母数字下划线"
            clearable
          />
        </div>
        <div v-if="restorePreviewLoading || restorePreview.length || restorePreviewError" class="dbb-restore-preview" role="status">
          <p class="dbb-muted">脚本前 5 条语句预览（只读，不执行）：</p>
          <p v-if="restorePreviewLoading">正在预览…</p>
          <p v-else-if="restorePreviewError" class="dbb-error">{{ restorePreviewError }}</p>
          <ol v-else class="dbb-restore-preview__list">
            <li v-for="row in restorePreview" :key="row.index" class="dbb-restore-preview__item">
              <span class="dbb-mono">{{ row.index }}.</span> {{ row.preview }}
            </li>
          </ol>
        </div>
        <ReAlert
          :type="restoreExtremeRisk ? 'error' : 'warning'"
          :closable="false"
          show-icon
          :title="restoreExtremeRisk
            ? '高危组合：DROP 重建 + 跳过空库检查将清空目标库后按脚本重建，目标库现有数据会全部丢失！'
            : '恢复会向目标库写入数据，可能覆盖现有表结构；请确认脚本来源可信。'"
        />
        <p class="dbb-write-line" role="status">
          将写入：目标库 <b>{{ targetLabel(restoreTargetId) }}</b> · 脚本文件 <b>{{ restoreForm.scriptFile.trim() ? "已选" : "未选" }}</b> ·
          {{ restoreForm.dropBeforeCreate ? "先 DROP 同名表" : "不 DROP 同名表" }} ·
          {{ restoreForm.skipEmptyCheck ? "跳过空库检查" : "空库检查开" }}
        </p>
        <label class="dbb-risk" :class="{ 'dbb-risk--hot': restoreExtremeRisk }">
          <el-checkbox v-model="restoreForm.confirmAck">我已知晓上述风险，确认执行恢复</el-checkbox>
        </label>
      </div>
      <template #footer>
        <ReButton :disabled="restoring" @click="restoreVisible = false">取消</ReButton>
        <ReButton type="danger" :loading="restoring" :disabled="!restoreForm.confirmAck || !restoreTargetAvailable" @click="submitRestore">确认恢复</ReButton>
      </template>
    </ReDialog>

    <!-- 预检弹窗：只读预检 / 试运行，不写库 -->
    <ReDialog v-if="preflightVisible" v-model="preflightVisible" title="恢复预检" width="min(560px, 92vw)" :close-on-click-modal="false">
      <div class="dbb-form">
        <p class="dbb-target-note">目标数据源：{{ targetLabel(preflightTargetId) }}</p>
        <div class="dbb-form__item">
          <label class="dbb-form__label" for="dbb-preflight-target">预检目标数据源</label>
          <ReSelect
            id="dbb-preflight-target"
            v-model="preflightTargetId"
            class="dbb-target-select"
            aria-label="预检目标数据源"
            :disabled="preflighting"
            @update:model-value="onPreflightTargetChange"
          >
            <ReOption
              v-for="target in backupTargets"
              :key="target.id"
              :label="`${target.name}${target.dbName ? ` · ${target.dbName}` : ''}${target.product ? ` · ${target.product}` : ''}`"
              :value="target.id"
              :disabled="target.available === false || target.restoreSupported === false"
            />
          </ReSelect>
        </div>
        <div class="dbb-form__item">
          <label class="dbb-form__label dbb-form__label--tip">
            脚本文件（.sql 或 .zip）
            <el-tooltip content="可从历史备份中选择，或输入备份目录内的 .sql/.zip 绝对路径" :trigger="['hover', 'focus', 'click']">
              <button type="button" class="dbb-input-tip" aria-label="脚本路径说明">
                <InfoFilled aria-hidden="true" focusable="false" />
              </button>
            </el-tooltip>
          </label>
          <ReSelect
            v-model="preflightScript"
            class="dbb-script-picker"
            :options="scriptFileOptions"
            placeholder="选择历史备份脚本，或直接输入绝对路径"
            filterable
            allow-create
            clearable
            :disabled="preflighting"
          />
        </div>
        <div class="dbb-form__switches">
          <div class="dbb-switch-line">
            <span>试运行（事务内执行后回滚，dryRun）</span>
            <ReSegmented v-model="preflightForm.dryRun" :options="BOOLEAN_OPTIONS" :disabled="preflighting" size="small" aria-label="试运行（事务内执行后回滚）" />
          </div>
          <div class="dbb-switch-line">
            <span>校验 manifest SHA-256（verifyChecksum）</span>
            <ReSegmented v-model="preflightForm.verifyChecksum" :options="BOOLEAN_OPTIONS" :disabled="preflighting" size="small" aria-label="校验 manifest SHA-256" />
          </div>
        </div>
        <p v-if="preflighting" class="dbb-loading" role="status" aria-busy="true">正在预检…</p>
        <p v-else-if="preflightError" class="dbb-error" role="alert">{{ preflightError }}</p>
        <div v-else-if="preflightResult" class="dbb-preflight">
          <div class="dbb-preflight__head">
            <ReTag size="small" :type="preflightResult.success ? 'success' : 'danger'">
              {{ preflightResult.success ? "预检通过" : "预检未通过" }}
            </ReTag>
            <span class="dbb-muted">
              模式 {{ preflightResult.mode || "—" }} · 语句 {{ preflightResult.statementCount ?? 0 }} 条 ·
              文件 {{ preflightResult.filesChecked ?? 0 }} 个 · 耗时 {{ durationText(preflightResult.durationMillis) }}
            </span>
          </div>
          <ul class="dbb-checks">
            <li v-for="(c, i) in preflightResult.checks ?? []" :key="i" class="dbb-checks__item">
              <ReTag size="small" effect="plain" :type="c.passed ? 'success' : 'danger'">{{ c.passed ? "通过" : "未过" }}</ReTag>
              <span class="dbb-checks__name">{{ c.name }}</span>
              <span class="dbb-checks__msg">{{ c.message }}</span>
            </li>
          </ul>
          <p v-if="preflightResult.errorMessage" class="dbb-error">{{ preflightResult.errorMessage }}</p>
        </div>
      </div>
      <template #footer>
        <ReButton @click="preflightVisible = false">关闭</ReButton>
        <ReButton v-if="preflightResult?.success" icon="Position" @click="carryToRestore">带入恢复</ReButton>
        <ReButton type="primary" :loading="preflighting" :disabled="!selectedTargetAvailable" @click="submitPreflight">开始预检</ReButton>
      </template>
    </ReDialog>

    <!-- 校验结果弹窗：核对数 / 错误 / 警告面板化，便于追查 -->
    <ReDialog v-if="verifyVisible" v-model="verifyVisible" title="产物校验结果" width="min(520px, 92vw)">
      <div class="dbb-verify">
        <p class="dbb-muted dbb-verify__target">目标：{{ verifyTarget }}</p>
        <template v-if="verifyResult">
          <div class="dbb-verify__head">
            <ReTag size="small" :type="verifyResult.success ? 'success' : 'danger'" effect="plain">
              {{ verifyResult.success ? "校验通过" : "校验未通过" }}
            </ReTag>
            <span class="dbb-muted">核对 {{ verifyResult.filesChecked ?? 0 }} 个文件</span>
          </div>
          <div v-if="verifyResult.errors?.length" class="dbb-verify__sec">
            <p class="dbb-verify__cap">错误（{{ verifyResult.errors.length }}）</p>
            <ul class="dbb-checks">
              <li v-for="(e, i) in verifyResult.errors" :key="`e${i}`" class="dbb-checks__item">
                <ReTag size="small" effect="plain" type="danger">错误</ReTag>
                <span class="dbb-checks__msg">{{ e }}</span>
              </li>
            </ul>
          </div>
          <div v-if="verifyResult.warnings?.length" class="dbb-verify__sec">
            <p class="dbb-verify__cap">警告（{{ verifyResult.warnings.length }}）</p>
            <ul class="dbb-checks">
              <li v-for="(w, i) in verifyResult.warnings" :key="`w${i}`" class="dbb-checks__item">
                <ReTag size="small" effect="plain" type="warning">警告</ReTag>
                <span class="dbb-checks__msg">{{ w }}</span>
              </li>
            </ul>
          </div>
          <p v-if="verifyResult.success && !verifyResult.warnings?.length" class="dbb-muted">
            全部产物与 manifest 清单一致（字节数与 SHA-256），无警告。
          </p>
        </template>
        <p v-else class="dbb-loading" role="status" aria-busy="true">正在校验…</p>
      </div>
      <template #footer>
        <ReButton @click="verifyVisible = false">关闭</ReButton>
      </template>
    </ReDialog>

    <!-- 选表弹窗：只备份勾选的表；每条显示表注释 subtitle 与提示，整库项给出表数量 -->
    <ReDialog v-if="tablesVisible" v-model="tablesVisible" title="选择要备份的表" width="min(760px, 94vw)" :close-on-click-modal="false">
      <div class="dbb-tables">
        <div class="dbb-tables__all">
          <span class="dbb-tables__all-name">全部表</span>
          <span class="dbb-muted">
            共 {{ tableOptions.length }} 张表 · 整库备份包含该库全部表（含后续新增），按表勾选时只备份勾选项
          </span>
          <el-tooltip
            placement="top"
            :trigger="['hover', 'focus', 'click']"
            content="整库备份：备份该库全部表，新增的表下次备份也会包含；切到「选表」并勾选后只备份勾选的表。"
          >
            <el-icon class="dbb-tables__tip" tabindex="0" aria-label="全部表说明"><InfoFilled /></el-icon>
          </el-tooltip>
        </div>
        <div class="dbb-tables__bar">
          <ReInput v-model="tableKeyword" placeholder="搜索表名或表注释" clearable />
          <ReButton size="small" :disabled="tablesLoading || !filteredTables.length" @click="selectAllTables">全选</ReButton>
          <ReButton size="small" :disabled="!selectedTables.length" @click="clearSelectedTables">清空</ReButton>
          <span class="dbb-muted">已选 {{ selectedTables.length }} 张{{ selectedTables.length ? "" : "（空 = 全部表）" }}</span>
        </div>
        <div v-loading="tablesLoading" class="dbb-tables__list">
          <el-checkbox-group v-model="selectedTables" class="dbb-tables__group">
            <el-checkbox v-for="t in filteredTables" :key="t.name" :value="t.name" class="dbb-table-item">
              <span class="dbb-table-item__body">
                <span class="dbb-table-item__name">{{ t.name }}</span>
                <span class="dbb-table-item__sub" :title="t.comment || ''">{{ t.comment || "无表注释" }}</span>
              </span>
              <el-tooltip
                v-if="t.comment"
                placement="top"
                :trigger="['hover', 'focus', 'click']"
                :content="`${t.name}：${t.comment}`"
              >
                <el-icon class="dbb-tables__tip" tabindex="0" :aria-label="`${t.name} 表注释`"><InfoFilled /></el-icon>
              </el-tooltip>
              <ReTag v-if="t.type" size="small" effect="plain" type="info">{{ t.type }}</ReTag>
            </el-checkbox>
          </el-checkbox-group>
          <ReEmpty v-if="!tablesLoading && !filteredTables.length" description="没有匹配的表" :image-size="60" />
        </div>
      </div>
      <template #footer>
        <ReButton @click="tablesVisible = false">取消</ReButton>
        <ReButton type="primary" @click="tablesVisible = false">确定</ReButton>
      </template>
    </ReDialog>

    <!-- 备份计划抽屉：到点只往现有队列入队，不另起执行引擎；新建计划沿用左栏当前目标与范围 -->
    <ReDrawer v-model="planDrawerVisible" title="备份计划" :size="720" :footer-hidden="true">
      <div class="dbb-plan-panel">
        <div class="dbb-queue-panel__head">
          <p class="dbb-table-head__desc">计划到点只入队一次，执行仍走备份队列；cron 留空表示仅手动触发。</p>
          <ReButton icon="Refresh" :loading="plansLoading" @click="loadPlans">刷新</ReButton>
        </div>
        <div class="dbb-plan-form">
          <ReInput v-model="planForm.name" placeholder="计划名称（必填）" clearable aria-label="计划名称" />
          <ReInput v-model="planForm.cron" class="dbb-plan-cron" placeholder="cron（6 段，留空仅手动），如 0 0 2 * * *" clearable aria-label="计划 cron 表达式" />
          <ReSegmented v-model="planForm.enabled" :options="BOOLEAN_OPTIONS" size="small" aria-label="计划启用" />
          <ReButton type="primary" :loading="planSaving" @click="savePlan">{{ planForm.id ? "更新计划" : "新建计划" }}</ReButton>
          <ReButton v-if="planForm.id" @click="startNewPlan">取消编辑</ReButton>
        </div>
        <p class="dbb-muted">新建计划沿用左栏当前目标、范围与导出内容；编辑时沿用计划自身台账。</p>
        <div v-if="plansLoading" class="dbb-table-skeleton" role="status" aria-busy="true" aria-label="正在加载备份计划">
          <ReSkeleton loading animated :rows="3" />
        </div>
        <ReEmpty v-else-if="!backupPlans.length" description="暂无备份计划，新建后到点自动入队" :image-size="80" />
        <div v-else class="dbb-plan-list">
          <div v-for="plan in backupPlans" :key="plan.id" class="dbb-plan-item">
            <div class="dbb-plan-item__main">
              <span class="dbb-plan-item__name">{{ plan.planName || `#${plan.id}` }}</span>
              <ReTag size="small" effect="plain" :type="(plan.planEnabled ?? 1) !== 0 ? 'success' : 'info'">{{ (plan.planEnabled ?? 1) !== 0 ? "已启用" : "已停用" }}</ReTag>
              <span class="dbb-muted">{{ plan.planCron || "仅手动触发" }}</span>
              <span v-if="plan.planNextRunAt" class="dbb-muted">下次 {{ formatDateTime(plan.planNextRunAt) }}</span>
              <span v-if="plan.planLastTaskId" class="dbb-muted">最近任务 #{{ plan.planLastTaskId }}</span>
            </div>
            <div class="dbb-plan-item__ops">
              <ReButton layout="square" type="primary" icon="VideoPlay" tip="手动触发一次" aria-label="手动触发计划" @click="triggerPlanNow(plan)" />
              <ReButton layout="square" icon="Edit" tip="编辑计划" aria-label="编辑计划" @click="editPlan(plan)" />
              <ReButton layout="square" :icon="(plan.planEnabled ?? 1) !== 0 ? 'SwitchButton' : 'VideoPlay'" :tip="(plan.planEnabled ?? 1) !== 0 ? '停用计划' : '启用计划'" :aria-label="(plan.planEnabled ?? 1) !== 0 ? '停用计划' : '启用计划'" @click="togglePlanEnabled(plan)" />
              <ReButton layout="square" type="danger" icon="Delete" tip="删除计划" aria-label="删除计划" @click="removePlan(plan)" />
            </div>
          </div>
        </div>
      </div>
    </ReDrawer>

    <!-- 备份队列抽屉：入口是「备份记录」标题栏的队列图标（含未开始/进行中数量徽标）。
         队列只保留未开始与进行中的任务；已完成的任务作为一条备份记录落在「备份记录」里。 -->
    <ReDrawer v-model="queueDrawerVisible" title="备份队列" :size="820" :footer-hidden="true">
      <div class="dbb-queue-panel">
        <div class="dbb-queue-panel__head">
          <p class="dbb-table-head__desc">
            只显示未开始与进行中的任务 · 上一个任务完成后按下方的调度策略继续 · 已完成的结果在「备份记录」里查看
          </p>
          <ReButton icon="Refresh" :loading="queueLoading" @click="loadQueue">刷新</ReButton>
        </div>
        <div class="dbb-queue-panel__settings">
          <div class="dbb-queue-panel__row">
            <span class="dbb-control__label">调度策略</span>
            <ReSegmented
              :model-value="queueSettings.mode"
              :options="QUEUE_MODE_OPTIONS"
              size="small"
              :disabled="queueSettingsLoading || queueSettingsSaving"
              aria-label="队列调度策略"
              @update:model-value="onQueueModeChange"
            />
            <template v-if="queueSettings.mode === 'INTERVAL'">
              <span class="dbb-control__label dbb-queue-panel__gap">间隔</span>
              <ReInputNumber
                v-model="queueIntervalDraft"
                :min="1"
                :max="86400"
                :step="1"
                size="small"
                aria-label="队列间隔秒数"
                @change="applyQueueInterval"
              />
              <span class="dbb-muted">秒</span>
            </template>
            <span class="dbb-muted dbb-queue-panel__hint">{{ queueSettingsText }}</span>
          </div>
        </div>
        <ReTable
          :data="queueRows"
          :columns="queueColumns"
          :loading="queueLoading"
          :pagination="false"
          :toolbar="false"
          :virtual-scroll="true"
          :layout-table="{ fill: false, height: 360 }"
          :settings="{ size: 'small' }"
          row-key="taskId"
          class="dbb-queue-table"
          table-id="database-backup-queue"
          empty-text="队列为空（没有未开始或进行中的任务）"
        >
          <template #col-taskId="{ row }">{{ (row as unknown as BackupQueueItem).task.id }}</template>
          <template #col-taskStatus="{ row }">
            <ReTag size="small" :type="queueStatusType((row as unknown as BackupQueueItem).task.taskStatus)">{{ queueStatusText((row as unknown as BackupQueueItem).task.taskStatus) }}</ReTag>
          </template>
          <template #col-scope="{ row }">{{ queueScope((row as unknown as BackupQueueItem).task) }}</template>
          <template #col-progress="{ row }">
            <button
              type="button"
              class="dbb-queue-progress"
              :aria-expanded="expandedQueueTasks.has((row as unknown as BackupQueueItem).task.id)"
              :title="expandedQueueTasks.has((row as unknown as BackupQueueItem).task.id) ? '收起明细' : '展开明细'"
              @click="toggleQueueExpand((row as unknown as BackupQueueItem).task.id)"
            >
              {{ (row as unknown as BackupQueueItem).done }}/{{ (row as unknown as BackupQueueItem).total }}
              <span v-if="(row as unknown as BackupQueueItem).failed" class="dbb-error">（失败 {{ (row as unknown as BackupQueueItem).failed }}）</span>
              <span class="dbb-queue-progress__caret">{{ expandedQueueTasks.has((row as unknown as BackupQueueItem).task.id) ? "▾" : "▸" }}</span>
            </button>
            <div v-if="expandedQueueTasks.has((row as unknown as BackupQueueItem).task.id)" class="dbb-queue-detail" role="status">
              {{ queueDetailText(row as unknown as BackupQueueItem) }}
              <div v-if="(row as unknown as BackupQueueItem).failedTables?.length" class="dbb-queue-detail__tables">
                <div v-for="ft in (row as unknown as BackupQueueItem).failedTables" :key="ft.tableName" class="dbb-queue-detail__table">
                  <span class="dbb-mono" :title="ft.error || ''">{{ ft.tableName }}</span>
                  <ReButton
                    layout="square"
                    type="primary"
                    icon="RefreshRight"
                    tip="只重试这张失败表"
                    :aria-label="`只重试失败表 ${ft.tableName}`"
                    :loading="retryingTableKey === `${(row as unknown as BackupQueueItem).task.id}:${ft.tableName}`"
                    @click="retryQueueTables((row as unknown as BackupQueueItem).task.id, [ft.tableName])"
                  />
                </div>
              </div>
            </div>
          </template>
          <template #col-resumeMode="{ row }">{{ (row as unknown as BackupQueueItem).task.taskResumeMode === "RESTART" ? "整任务重跑" : "按表续跑" }}</template>
          <template #col-actions="{ row }">
            <ReButton v-if="(row as unknown as BackupQueueItem).done > 0" layout="square" type="primary" icon="MergeCellsHorizontal" tip="合并恢复" aria-label="合并恢复" @click="mergeQueueTask((row as unknown as BackupQueueItem).task)" />
            <ReButton v-if="(row as unknown as BackupQueueItem).task.taskStatus === 'PENDING'" layout="square" type="danger" icon="Delete" tip="取消任务" aria-label="取消任务" @click="cancelQueueTask((row as unknown as BackupQueueItem).task.id)" />
            <span v-if="(row as unknown as BackupQueueItem).task.taskStatus === 'RUNNING'" class="dbb-muted">进行中…</span>
          </template>
        </ReTable>

        <!-- 失败 / 取消的任务已退出队列视图，只留一条备份记录；这里单独列出并给出重试入口，
             否则用户找不到「重试」，只能整条重来。 -->
        <div v-if="retryQueue.length" class="dbb-queue-panel__retry">
          <p class="dbb-queue-panel__sub">最近失败 / 已取消（{{ retryQueue.length }}）· 可重试，按任务自身的续跑或重跑策略重置</p>
          <ReTable
            :data="retryQueueRows"
            :columns="retryQueueColumns"
            :loading="queueLoading"
            :pagination="false"
            :toolbar="false"
            :virtual-scroll="true"
            :layout-table="{ fill: false, height: 300 }"
            :settings="{ size: 'small' }"
            row-key="taskId"
            class="dbb-queue-table dbb-queue-table--retry"
            table-id="database-backup-retry-queue"
            empty-text="暂无失败或已取消任务"
          >
            <template #col-taskId="{ row }">{{ (row as unknown as BackupQueueItem).task.id }}</template>
            <template #col-taskStatus="{ row }">
              <ReTag size="small" type="danger" effect="plain">{{ queueStatusText((row as unknown as BackupQueueItem).task.taskStatus) }}</ReTag>
            </template>
            <template #col-scope="{ row }">{{ queueScope((row as unknown as BackupQueueItem).task) }}</template>
            <template #col-progress="{ row }">{{ (row as unknown as BackupQueueItem).done }}/{{ (row as unknown as BackupQueueItem).total }}</template>
            <template #col-taskError="{ row }">
              <span v-if="(row as unknown as BackupQueueItem).task.taskError" class="dbb-error dbb-error--cell" :title="(row as unknown as BackupQueueItem).task.taskError ?? undefined">{{ (row as unknown as BackupQueueItem).task.taskError }}</span>
              <span v-else class="dbb-dash">—</span>
            </template>
            <template #col-actions="{ row }">
              <ReButton
                layout="square"
                type="primary"
                icon="RefreshRight"
                tip="重试"
                aria-label="重试"
                :loading="retryingTaskId === (row as unknown as BackupQueueItem).task.id"
                @click="retryQueueTask((row as unknown as BackupQueueItem).task.id)"
              />
            </template>
          </ReTable>
        </div>
      </div>
    </ReDrawer>

    <!-- 操作日志抽屉：操作时间线 + 本页备份动作（BACKUP/RESTORE/校验/删除）。
         宿主默认主库以 datasource_id=0 哨兵存放，面板只在 id 为 undefined 时跳过加载；
         因此这里把无数据源的目标传成 0，默认库日志也能看到。 -->
    <ReDrawer v-model="operLogVisible" title="操作日志" :size="820" :footer-hidden="true">
      <div class="dbb-oplog-panel">
        <p class="dbb-table-head__desc">
          {{ selectedTarget?.name || "当前目标" }} · 与数据源操作（新建/修改/测试/控制台）同源
        </p>
        <DatasourceOperLogPanel :datasource-id="selectedDatasourceId ?? 0" />
      </div>
    </ReDrawer>

    <!-- 备份目录配置：当前目录 + 服务器目录选择器（备份产物落在服务器磁盘） -->
    <ReDialog
      v-if="dirConfigVisible"
      v-model="dirConfigVisible"
      title="备份配置"
      width="min(560px, 92vw)"
      :close-on-click-modal="!dirSaving"
    >
      <div class="dbb-form">
        <div class="dbb-form__item">
          <label class="dbb-form__label">备份根目录</label>
          <p class="dbb-target-note">
            备份产物写入服务器本机磁盘，所有批次目录与队列配置文件都在此目录下。
          </p>
          <div class="dbb-dir-row">
            <ReInput
              v-model="dirDraft"
              class="dbb-dir-input"
              placeholder="绝对路径，例如 D:\\backup\\database"
              clearable
            />
            <ReButton icon="FolderOpened" @click="dirPickerVisible = true">浏览…</ReButton>
            <ReButton icon="RefreshLeft" :disabled="!config.defaultBackupDir" @click="useDefaultDir">默认目录</ReButton>
          </div>
          <p v-if="config.defaultBackupDir" class="dbb-muted dbb-dir-hint">
            未配置时使用：<span class="dbb-mono">{{ config.defaultBackupDir }}</span>
          </p>
          <p v-if="config.backupDirOverridden" class="dbb-muted dbb-dir-hint">
            当前目录已被页面配置覆盖（启动配置里是 <span class="dbb-mono">{{ config.defaultBackupDir }}</span>）。
          </p>
        </div>
        <div class="dbb-form__item">
          <label class="dbb-form__label" for="dbb-retention-days">保留策略</label>
          <div class="dbb-dir-row">
            <ReInputNumber v-model="retentionDraft" :min="1" :max="3650" :step="1" aria-label="保留天数" />
            <span class="dbb-muted">天</span>
            <ReInputNumber v-model="maxCountDraft" :min="0" :max="100000" :step="1" aria-label="最大备份份数，0 表示不限" />
            <span class="dbb-muted">份上限（0 不限）</span>
          </div>
          <p class="dbb-muted dbb-dir-hint">超过保留天数或份数的旧批次会被清理；当前生效：保留 {{ config.retentionDays ?? "—" }} 天 · 上限 {{ config.maxBackupCount ?? "—" }} 份。</p>
        </div>
      </div>
      <template #footer>
        <ReButton @click="dirConfigVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="dirSaving" @click="saveDirConfig">保存</ReButton>
      </template>
    </ReDialog>

    <!-- 服务器目录选择器：只列目录，选中即回填目录草稿 -->
    <ReFilePicker
      v-if="dirPickerVisible"
      v-model="dirPickerVisible"
      title="选择备份根目录"
      :loader="loadBackupDirs"
      :initial-path="dirDraft || config.backupDir || ''"
      directory-mode
      :context-menu="false"
      @select="onDirPicked"
    />

    <!-- 备份/恢复进度：宿主未装全局过程浮层时由本页兜底渲染（宿主装了则由 ProcessHost 统一显示，
         页面切走也能继续看到）；组件负责最小化、终端流水、成功/失败留档。 -->
    <Teleport to="body">
      <ReProgressDialog
        v-if="!processHostMounted && processTasks.length"
        layout="floating"
        :tasks="processTasks"
        @close="dismissProcessTask"
      />
    </Teleport>
  </div>
</template>

<style scoped>
/* ============================================================
   数据库备份中心样式
   布局：左侧目标与操作控制，右侧进度与历史表；表格卡吃满剩余高度。
   ============================================================ */
/*
 * 根容器：注意类名**不能**叫 `dbb` 以外的 UnoCSS 工具类名（尤其禁用 `px`），
 * 子元素统一 `dbb-` 前缀 + 字母后缀，不会与 UnoCSS 生成规则冲突（同 ProxyView 口径）。
 */
.dbb-page {
  display: flex;
  flex-direction: column;
  gap: 14px;
  /* 撑满外壳主区，表格卡的 flex:1 才有确定高度基准 */
  height: 100%;
  min-height: 0;
  color: var(--el-text-color-primary);
}

.dbb-disabled {
  flex: none;
}

.dbb-loading {
  color: var(--el-text-color-secondary);
  animation: dbb-loading-pulse 1.4s var(--ease-out) infinite alternate;
}
@keyframes dbb-loading-pulse {
  from { opacity: 0.45; }
  to { opacity: 1; }
}
@media (prefers-reduced-motion: reduce) {
  .dbb-loading { animation: none; }
}

/* 左右两栏：左栏宽度由 ReRailSplit 拖拽（v-model:width）控制，
   11px 的手柄宽度本身就是栏间距，因此这里 gap 为 0。 */
.dbb-workspace {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: stretch;
  gap: 0;
}

/* ---------- 通用面板 ---------- */
.dbb-panel {
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-xl, 16px);
  box-shadow: var(--el-box-shadow-light, var(--shadow-sm));
}

/* ---------- 左侧数据源与备份控制 ---------- */
.dbb-control {
  /* 宽度由 railWidth 决定（ReRailSplit），flex-basis:auto 才会采用绑定的 width */
  flex: 0 0 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 16px;
  padding: 16px;
}
.dbb-table-head__title {
  margin: 0;
  color: var(--el-text-color-primary);
  font-size: 16px;
  font-weight: 650;
}
.dbb-control__field {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.dbb-target-select {
  width: 100%;
}
.dbb-control__details {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px 0;
  border-top: 1px solid var(--el-border-color-lighter);
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.dbb-control__detail {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  font-size: 13px;
}
.dbb-control__detail strong {
  font-weight: 600;
}
.dbb-control__detail .dbb-mono {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dbb-control__label {
  color: var(--el-text-color-secondary);
}
.dbb-control__badges {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
}
/* 动作区两列等宽网格：加入队列 / 立即备份各占一列，「恢复数据库」独占一行铺满，
   三者左右边缘严格对齐。原写法用 flex + `:last-child { flex: 1 }` 会把最后一个按钮
   拉成整行，与上方两个按钮宽度对不上。 */
.dbb-control__actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: center;
  gap: 8px;
}
/* 备份范围四行整块占满一行，不参与两列分配 */
.dbb-control__actions > .dbb-scope {
  grid-column: 1 / -1;
}
.dbb-action-block-reason {
  grid-column: 1 / -1;
  margin: 0;
  color: var(--sev-p2-text, var(--status-warning));
  font-size: 12px;
  line-height: 1.5;
}
/* 末尾单独成行的动作铺满两列（与上一行同宽对齐） */
.dbb-control__actions > button:last-child {
  grid-column: 1 / -1;
}
/* Element Plus 给相邻按钮加的 12px 左边距会把网格单元内的按钮压窄、右移，
   这里在网格里统一清零，三个按钮才能各自铺满所在列。 */
.dbb-control__actions > button.el-button + button.el-button {
  margin-left: 0;
}
/* 备份范围：整行展示，避免和「立即备份」按钮挤在一行 */
.dbb-scope {
  flex: 1 1 100%;
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 6px;
}
.dbb-scope__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.dbb-tables {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dbb-tables__bar {
  display: flex;
  align-items: center;
  gap: 8px;
}
.dbb-tables__bar :deep(.el-input) {
  flex: 1 1 auto;
  min-width: 160px;
}
/* 整库项：表数量 + 说明，与逐表勾选区分开 */
.dbb-tables__all {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border: 1px dashed var(--el-border-color);
  border-radius: 6px;
  background: var(--el-fill-color-lighter);
  font-size: 12.5px;
  line-height: 1.5;
}
.dbb-tables__all-name {
  flex: none;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.dbb-tables__all .dbb-muted {
  flex: 1 1 auto;
  min-width: 0;
}
/* 表注释提示图标：只读信息，键盘可聚焦 */
.dbb-tables__tip {
  flex: none;
  font-size: 14px;
  color: var(--el-text-color-placeholder);
  cursor: help;
}
.dbb-tables__tip:hover,
.dbb-tables__tip:focus-visible {
  color: var(--el-color-primary);
}
.dbb-tables__list {
  max-height: 380px;
  min-height: 120px;
  overflow: auto;
  padding: 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
}
.dbb-tables__list :deep(.el-checkbox-group) {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 2px 12px;
}
/* 每张表：表名 + 表注释 subtitle，注释过长省略并保留 title */
.dbb-tables__list :deep(.dbb-table-item) {
  align-items: flex-start;
  height: auto;
  margin-right: 0;
  padding: 4px 0;
}
.dbb-tables__list :deep(.dbb-table-item .el-checkbox__label) {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding-left: 8px;
  line-height: 1.4;
}
.dbb-table-item__body {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.dbb-table-item__name {
  font-family: var(--el-font-family-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 12.5px;
  color: var(--el-text-color-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dbb-table-item__sub {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dbb-queue-table {
  margin-top: 8px;
}
/* 失败/取消任务段：与主队列拉开，标题比正文弱一级 */
.dbb-queue-panel__retry {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 4px;
  padding-top: 10px;
  border-top: 1px solid var(--el-border-color-lighter);
}
.dbb-queue-panel__sub {
  margin: 0;
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
}
.dbb-queue-table--retry {
  margin-top: 2px;
}
/* 队列抽屉：说明、调度配置与表格从上到下排，表格占满剩余高度 */
.dbb-queue-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  height: 100%;
  min-height: 0;
}
.dbb-queue-panel__head {
  flex: none;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
.dbb-queue-panel__head .dbb-table-head__desc {
  margin: 0;
}
/* 调度配置行：策略分段 + 间隔输入 + 口径说明 */
.dbb-queue-panel__settings {
  flex: none;
  padding: 8px 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background: var(--el-fill-color-lighter);
}
.dbb-queue-panel__row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.dbb-queue-panel__gap {
  margin-left: 4px;
}
.dbb-queue-panel__row :deep(.rm-number),
.dbb-queue-panel__row :deep(.el-input-number) {
  width: 108px;
}
.dbb-queue-panel__hint {
  flex: 1 1 220px;
  min-width: 0;
}
.dbb-main {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  min-height: 0;
}

/* SSE 连接态徽标（圆点 + 文案，颜色走 koi 语义色） */
.dbb-sse {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
}
/* 左侧栏底部：SSE 状态在左、目录配置入口在右，贴到栏底 */
.dbb-control__footer {
  margin-top: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 4px;
}
.dbb-dir-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.dbb-dir-input {
  flex: 1 1 auto;
  min-width: 0;
}
.dbb-dir-hint {
  margin: 6px 0 0;
  font-size: 12px;
  line-height: 1.6;
}
.dbb-sse__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--el-text-color-placeholder);
}
.dbb-sse.is-connected .dbb-sse__dot {
  background: var(--el-color-success);
  box-shadow: 0 0 0 3px var(--el-color-success-light-8);
}
.dbb-sse.is-connecting .dbb-sse__dot,
.dbb-sse.is-reconnecting .dbb-sse__dot {
  background: var(--el-color-warning);
}
.dbb-sse.is-closed .dbb-sse__dot {
  background: var(--el-color-danger);
}

/* ---------- 历史表卡 ---------- */
.dbb-table-card {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 6px 8px 8px;
}
.dbb-table-head {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px;
}
.dbb-table-head__desc {
  margin: 4px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
/* 标题栏右侧：记录条数 + 备份队列图标入口，同一基线 */
.dbb-table-head__aside {
  display: flex;
  align-items: center;
  gap: 10px;
}
.dbb-table-head__aside .dbb-toolbar__count {
  margin-left: 0;
}
.dbb-table-empty {
  flex: 1;
  display: grid;
  place-items: center;
}

/* 历史首屏骨架：占住表格区域，行骨架按真实表格行距排布 */
.dbb-table-skeleton {
  flex: 1;
  min-height: 0;
  padding: 4px 8px 8px;
  overflow: hidden;
}
.dbb-table-skeleton :deep(.el-skeleton) {
  --el-skeleton-animation-bg-color: var(--bg-fill);
  --el-skeleton-animation-to-color: var(--bg-hover);
}
.dbb-table-skeleton :deep(.el-skeleton__p) {
  height: 14px;
  margin-top: 16px;
}

/* 历史工具条：筛选 / 排序 / 搜索 / 搜索 / 清理 / 导出（固定单行，窄窗口横向滚动，
   不换行把按钮挤到第二行） */
.dbb-toolbar {
  flex: none;
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 8px;
  padding: 6px 8px 10px;
  overflow-x: auto;
  overflow-y: hidden;
}
/* 固定件不参与压缩，唯一可伸缩的是关键字搜索框 */
.dbb-toolbar > * {
  flex: 0 0 auto;
}
.dbb-toolbar__select {
  flex: 0 0 116px;
  width: 116px;
}
/* 关键字搜索：ReInput 根是 display:contents（不产生盒子），尺寸必须挂在外层 span 上，
   否则内层 .el-input 会被工具条压成 0 宽、用户点不进也打不了字（2026-12-16 实测修复） */
.dbb-toolbar__search {
  flex: 1 1 200px;
  min-width: 132px;
  display: block;
}
.dbb-toolbar__search > .re-input {
  display: contents;
}
.dbb-toolbar__search .el-input {
  width: 100%;
}
.dbb-toolbar__count {
  margin-left: auto;
}
/* 历史统计带：与工具条同卡，单行平铺；成功率低时整带转警告色，读数过期时只压暗不清空 */
.dbb-stats {
  flex: none;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 16px;
  padding: 6px 8px 2px;
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
}
.dbb-stats--warn {
  color: var(--el-color-warning);
}
.dbb-stats--stale {
  opacity: 0.65;
}
.dbb-stats__item b {
  color: var(--el-text-color-primary);
  font-weight: 600;
}
.dbb-stats--warn .dbb-stats__item b {
  color: inherit;
}
.dbb-stats__fail {
  color: var(--el-color-danger);
}
.dbb-stats__stale {
  margin-left: auto;
  color: var(--el-text-color-placeholder);
  font-size: 12px;
}
/* 统计带下钻链接：与统计数值同色，点击直接灌进筛选 */
.dbb-stats__link {
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.dbb-stats__link:hover {
  color: var(--el-color-primary);
}
/* 恢复弹窗底部写入行：确认前常驻复述目标与关键开关 */
.dbb-write-line {
  margin: 0;
  padding: 8px 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background: var(--el-fill-color-lighter);
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--el-text-color-regular);
}
.dbb-write-line b {
  color: var(--el-text-color-primary);
  font-weight: 600;
}
/* 队列进度展开：进度格可点展开，明细一行回显 */
.dbb-queue-progress {
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.dbb-queue-progress__caret {
  margin-left: 2px;
  color: var(--el-text-color-placeholder);
  font-size: 10px;
}
.dbb-queue-detail {
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
  word-break: break-all;
}
.dbb-queue-detail__tables {
  margin-top: 6px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.dbb-plan-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 4px 2px;
}
.dbb-plan-form {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.dbb-plan-cron {
  flex: 1 1 260px;
  min-width: 180px;
}
.dbb-plan-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dbb-plan-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background: var(--el-fill-color-lighter);
}
.dbb-plan-item__main {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 10px;
  min-width: 0;
}
.dbb-plan-item__name {
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.dbb-plan-item__ops {
  display: flex;
  flex: none;
  gap: 6px;
}
.dbb-restore-preview {
  padding: 8px 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background: var(--el-fill-color-lighter);
}
.dbb-restore-preview__list {
  margin: 6px 0 0;
  padding-left: 18px;
  font-size: 12.5px;
  line-height: 1.7;
}
.dbb-restore-preview__item {
  word-break: break-all;
}
.dbb-queue-detail__table {
  display: flex;
  align-items: center;
  gap: 6px;
}
.dbb-table-card :deep(.re-table) {
  padding: 0;
  background: transparent;
}
.dbb-table-card :deep(.el-table) {
  --el-table-header-bg-color: var(--el-bg-color) !important;
}

/* ---------- 通用小件 ---------- */
.dbb-mono {
  font-family: var(--el-font-family-mono, ui-monospace, Consolas, 'Courier New', monospace);
  font-size: 12.5px;
}
.dbb-path {
  color: var(--el-text-color-regular);
  cursor: pointer;
}
.dbb-path:hover {
  color: var(--el-color-primary);
}
/* 产物被清理的标记：紧跟路径之后，不抢主信息 */
.dbb-path-gone {
  margin-left: 6px;
  vertical-align: middle;
}
/* 历史分页器：右对齐，与表格留白一致 */
.dbb-pager {
  display: flex;
  justify-content: flex-end;
  padding: 10px 4px 2px;
}
.dbb-time {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.dbb-time__rel {
  font-size: 11.5px;
  color: var(--el-text-color-placeholder);
}
.dbb-dash {
  color: var(--el-text-color-placeholder);
}
.dbb-muted {
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
}
.dbb-error {
  margin: 0;
  font-size: 12.5px;
  color: var(--el-color-danger);
}
.dbb-error--cell {
  display: inline-block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: bottom;
}

/* 行内操作按钮组 */
.dbb-ops {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

/* ---------- 弹窗表单 ---------- */
.dbb-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.dbb-target-note {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 12.5px;
}
.dbb-form__item {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.dbb-form__label {
  font-size: 13px;
  color: var(--el-text-color-primary);
}
.dbb-form__label--tip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.dbb-script-picker {
  width: 100%;
}

/* ---------- 客户端工具配置 ---------- */
.dbb-tool-open {
  margin-top: 6px;
  align-self: flex-start;
}
.dbb-tools {
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-height: 62vh;
  overflow: auto;
}
.dbb-tools__empty {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0;
  padding: 12px 14px;
  border: 1px dashed var(--border-subtle);
  border-radius: 10px;
  color: var(--text-tertiary);
}
.dbb-tool {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--border-subtle);
  border-radius: 10px;
}
.dbb-tool__head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.dbb-tool__version,
.dbb-tool__note {
  font-size: 12px;
}
.dbb-tool__source {
  flex: 0 0 auto;
  font-size: 12px;
  color: var(--brand-600);
  text-decoration: none;
}
.dbb-tool__source:hover { text-decoration: underline; }
.dbb-tool__body {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dbb-tool__download {
  display: flex;
  align-items: center;
  gap: 8px;
}
.dbb-tool__download > *:first-child {
  flex: 1;
}
.dbb-tool__actions {
  display: flex;
  gap: 8px;
}
.dbb-tool__progress {
  font-size: 12px;
  color: var(--text-secondary);
}
.dbb-input-tip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  padding: 2px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--el-text-color-secondary);
  cursor: pointer;
}
.dbb-input-tip:hover,
.dbb-input-tip:focus-visible {
  color: var(--el-color-primary);
}
.dbb-input-tip > svg {
  display: block;
  width: 14px;
  height: 14px;
}
.dbb-input-tip:focus-visible {
  box-shadow: var(--focus-ring);
}
.dbb-form__switches {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dbb-switch-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 13px;
  color: var(--el-text-color-regular);
}
.dbb-risk {
  display: block;
  padding: 8px 10px;
  border-radius: var(--el-radius-base, 8px);
  background: var(--el-color-warning-light-9);
}
/* 高危组合（DROP 重建 + 跳过空库检查）：底色升级为错误色 */
.dbb-risk--hot {
  background: var(--el-color-danger-light-9);
}

/* 预检结果块 */
.dbb-preflight {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-base, 8px);
  background: var(--el-fill-color-light, transparent);
}
.dbb-preflight__head {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.dbb-checks {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.dbb-checks__item {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 12.5px;
}
.dbb-checks__name {
  flex: none;
  font-weight: 600;
}
.dbb-checks__msg {
  color: var(--el-text-color-secondary);
  min-width: 0;
}

/* 校验结果弹窗 */
.dbb-verify {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dbb-verify__target {
  margin: 0;
  word-break: break-all;
}
.dbb-verify__head {
  display: flex;
  align-items: center;
  gap: 10px;
}
.dbb-verify__sec {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.dbb-verify__cap {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
}

@media (max-width: 900px) {
  .dbb-page {
    height: auto;
    min-height: 100%;
  }
  /* 窄屏放弃拖拽分栏：手柄隐藏，左栏与主栏纵向堆叠 */
  .dbb-workspace {
    flex-direction: column;
    gap: 14px;
  }
  .dbb-control {
    width: auto !important;
  }
  .dbb-rail-split {
    display: none;
  }
  .dbb-main {
    min-height: 400px;
  }
  .dbb-control__badges {
    flex-direction: row;
    flex-wrap: wrap;
  }
}
</style>
