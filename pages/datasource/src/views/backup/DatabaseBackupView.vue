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
import { message } from "@repo/core/msg";
import { ReAlert, ReOption } from "@repo/ui/re-kit";
import ReButton from "@repo/ui/re-button";
import ReTag from "@repo/ui/re-tag";
import ReEmpty from "@repo/ui/re-empty";
import ReErrorState from "@repo/ui/re-error-state";
import ReDialog from "@repo/ui/re-dialog";
import ReInput from "@repo/ui/re-input";
import ReSegmented from "@repo/ui/re-segmented";
import BackupHistoryTable from "./BackupHistoryTable.vue";
import { fetchDataSources } from "../../api";
import { isJdbcFamilyType } from "../../jdbcTypes";
import {
  APP_DATABASE_BACKUP,
  deleteDatabaseBackupFiles,
  fetchBackupConfig,
  fetchBackupHistory,
  fetchBackupTargets,
  fetchBackupStatus,
  preflightDatabaseRestore,
  subscribeBackupStream,
  triggerDatabaseBackup,
  triggerDatabaseRestore,
  verifyDatabaseBackup,
} from "../../api/databaseBackupApi";
import type {
  BackupConfig,
  BackupHistoryRow,
  BackupPreflightResult,
  BackupProgressEvent,
  BackupStatus,
  BackupTarget,
  BackupVerifyResult,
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
const historyScopeAvailable = computed(
  () => (selectedDatasourceId.value ?? 0) > 0 || !!(config.value.dbName || selectedTarget.value?.dbName),
);

/** 返回指定目标标识的显示名称。 */
function targetName(targetId: string): string {
  return targets.value.find((target: BackupTarget) => target.id === targetId)?.name || "—";
}

/** SSE 连接态：connecting → connected / reconnecting → closed */
const sseState = ref<"connecting" | "connected" | "reconnecting" | "closed">("connecting");
let sseClient: { close: () => void } | null = null;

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

const TYPE_TEXT: Record<string, string> = { backup: "备份", restore: "恢复" };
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

// ==================== 历史筛选 / 排序 / 导出 ====================

/** 历史表筛选：状态 */
const filterStatus = ref<"all" | "success" | "failure">("all");
/** 历史表排序：最新 / 最久 / 耗时最长 */
const filterOrder = ref<"timeDesc" | "timeAsc" | "costDesc">("timeDesc");
/** 历史表关键字：匹配库名 / 备份目录 / 错误信息 */
const filterKeyword = ref("");

/** 筛选排序后的历史数据（纯前端加工，只消费已加载的真实记录） */
const filteredHistory = computed<BackupHistoryRow[]>(() => {
  const kw = filterKeyword.value.trim().toLowerCase();
  const rows = history.value.filter((r) => {
    if (filterStatus.value === "success" && !isSuccess(r)) return false;
    if (filterStatus.value === "failure" && isSuccess(r)) return false;
    if (!kw) return true;
    return (
      (r.dbName || "").toLowerCase().includes(kw) ||
      (r.backupPath || "").toLowerCase().includes(kw) ||
      (r.errorMessage || "").toLowerCase().includes(kw)
    );
  });
  const sorted = [...rows];
  if (filterOrder.value === "timeAsc") sorted.reverse();
  else if (filterOrder.value === "costDesc")
    sorted.sort((a, b) => (b.durationMillis ?? 0) - (a.durationMillis ?? 0));
  return sorted;
});

/** 导出当前筛选结果为 CSV（带 BOM，Excel 打开不乱码；只含已加载的真实数据） */
function exportHistoryCsv(): void {
  const rows = filteredHistory.value;
  if (!rows.length) {
    message.warning("当前筛选结果为空，无可导出数据");
    return;
  }
  const esc = (v: unknown): string => {
    const s = v == null ? "" : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ["状态", "数据库", "备份目录", "文件数", "大小(字节)", "耗时(毫秒)", "开始时间", "错误"];
  const body = rows.map((r) =>
    [
      isSuccess(r) ? "成功" : "失败",
      r.dbName ?? "",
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
  message.success(`已导出 ${rows.length} 条备份历史`);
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
  const err = e as { msg?: string; message?: string };
  return err?.msg || err?.message || String(e);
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
 * 新批次使用固定脚本名 database.sql；归档路径直接作为恢复来源。
 * 旧日期目录无法确定具体脚本，留空交由用户填写真实路径，避免猜测文件名。
 * @param row 历史行
 */
function deriveScriptFile(row: BackupHistoryRow): string {
  const dir = (row.backupPath || "").replace(/[\\/]+$/, "");
  if (/\.(sql|zip)$/i.test(dir)) return dir;
  const batchName = dir.split(/[\\/]/).pop() || "";
  return /^database-\d{4}-\d{2}-\d{2}-\d{14,23}-/.test(batchName) ? `${dir}/database.sql` : "";
}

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

const progressStatus = computed<"success" | "exception" | undefined>(() => {
  if (progress.value.phase === "SUCCESS") return "success";
  if (progress.value.phase === "FAILURE") return "exception";
  return undefined;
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
      if (!targets.value.some((target) => target.id === selectedTargetId.value)) {
        selectedTargetId.value =
          targets.value.find((target) => target.defaultTarget)?.id ??
          targets.value[0]?.id ??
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

/** SSE 终态后刷新当前目标历史。 */
async function loadHistory(): Promise<void> {
  // SSE 终态可能早于配置响应；等配置确定范围后再查历史。
  if (!viewAlive || !configReady.value) return;
  const requestTargetId = selectedTargetId.value;
  const requestVersion = targetRequestId;
  const requestId = ++historyRequestId;
  const target = selectedTarget.value;
  const datasourceId = target?.datasourceId ?? null;
  const dbName = config.value.dbName || target?.dbName;
  historyLoading.value = true;
  historyError.value = "";
  if (!(datasourceId != null && datasourceId > 0) && !dbName) {
    history.value = [];
    historyLoading.value = false;
    return;
  }
  try {
    const rows = await fetchBackupHistory({
      limit: 50,
      datasourceId,
      dbName: dbName || undefined,
    });
    if (
      viewAlive && requestId === historyRequestId &&
      requestVersion === targetRequestId &&
      requestTargetId === selectedTargetId.value
    ) {
      history.value = rows ?? [];
    }
  } catch (e) {
    if (
      viewAlive && requestId === historyRequestId &&
      requestVersion === targetRequestId &&
      requestTargetId === selectedTargetId.value
    ) {
      historyError.value = `加载备份历史失败: ${errText(e)}`;
    }
  } finally {
    if (viewAlive && requestId === historyRequestId && requestVersion === targetRequestId) historyLoading.value = false;
  }
}

// ==================== SSE ====================

/**
 * 处理一条进度帧：更新面板；终态弹提示并刷新历史与状态。
 * @param e 进度载荷
 */
function onProgressEvent(e: BackupProgressEvent): void {
  if (!viewAlive) return;
  lastEvent.value = e;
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
  void loadHistory();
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

/** 立即备份（后端单任务锁，并发触发会报「已有任务在执行中」） */
async function startBackup(): Promise<void> {
  if (starting.value || loading.value || refreshingAll.value || !configReady.value || statusLoading.value || statusError.value || !selectedTargetAvailable.value || !config.value.enabled || running.value) return;
  starting.value = true;
  try {
    await triggerDatabaseBackup(selectedDatasourceId.value);
    if (!viewAlive) return;
    message.success("备份任务已提交，进度见下方进度面板");
    await loadStatus(true);
  } catch (e) {
    if (viewAlive) message.error(`发起备份失败: ${errText(e)}`);
  } finally {
    starting.value = false;
  }
}

// ==================== 恢复弹窗 ====================

const restoreVisible = ref(false);
const restoring = ref(false);
const restoreTargetId = ref(APP_DATABASE_BACKUP);
const restoreDatasourceId = ref<number | null>(null);
const restoreForm = reactive({
  scriptFile: "",
  dropBeforeCreate: false,
  continueOnError: false,
  skipEmptyCheck: false,
  verifyChecksum: true,
  /** UI 上的风险确认勾选；提交时映射为 confirm=true */
  confirmAck: false,
});

/**
 * 以指定脚本打开恢复弹窗（预检通过后可一键带入）
 * @param scriptFile 恢复脚本路径
 */
function openRestoreWithScript(scriptFile: string): void {
  if (refreshingAll.value || !selectedTargetAvailable.value) return;
  restoreTargetId.value = selectedTargetId.value;
  restoreDatasourceId.value = selectedDatasourceId.value;
  restoreForm.scriptFile = scriptFile;
  restoreForm.dropBeforeCreate = false;
  restoreForm.continueOnError = false;
  restoreForm.skipEmptyCheck = false;
  restoreForm.verifyChecksum = true;
  restoreForm.confirmAck = false;
  restoreVisible.value = true;
}

/**
 * 打开恢复弹窗（默认脚本取该行备份目录下按命名规则推导的 .sql）
 * @param row 历史行
 */
function openRestore(row: BackupHistoryRow): void {
  openRestoreWithScript(deriveScriptFile(row));
}

/** dropBeforeCreate + skipEmptyCheck 同开 = 清库重建，页面动态升级警告 */
const restoreExtremeRisk = computed(() => restoreForm.dropBeforeCreate && restoreForm.skipEmptyCheck);

/** 提交恢复（confirm 必须为 true，后端才接受） */
async function submitRestore(): Promise<void> {
  if (restoring.value) return;
  if (restoreTargetId.value !== selectedTargetId.value) {
    message.warning("备份目标已变化，请关闭恢复窗口后重新打开");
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
    });
    if (!viewAlive) return;
    message.success("恢复任务已提交，进度见上方进度面板");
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
const preflightDatasourceId = ref<number | null>(null);
const preflightForm = reactive({
  scriptFile: "",
  /** true=试运行（事务内执行后回滚）；false=只读预检 */
  dryRun: false,
  verifyChecksum: true,
});
const preflightResult = ref<BackupPreflightResult | null>(null);
let preflightRequestId = 0;

watch(preflightForm, () => { preflightResult.value = null; }, { flush: "sync" });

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
  if (refreshingAll.value || !selectedTargetAvailable.value) return;
  preflightTargetId.value = selectedTargetId.value;
  preflightDatasourceId.value = selectedDatasourceId.value;
  preflightForm.scriptFile = deriveScriptFile(row);
  preflightForm.dryRun = false;
  preflightForm.verifyChecksum = true;
  preflightResult.value = null;
  preflightVisible.value = true;
}

/** 提交预检（不写库；dryRun 时后端在事务内执行后回滚） */
async function submitPreflight(): Promise<void> {
  if (preflighting.value) return;
  if (preflightTargetId.value !== selectedTargetId.value) {
    message.warning("备份目标已变化，请关闭预检窗口后重新打开");
    return;
  }
  if (!preflightForm.scriptFile.trim()) {
    message.warning("请填写待预检的脚本文件路径（.sql 或 .zip）");
    return;
  }
  preflighting.value = true;
  const requestId = ++preflightRequestId;
  const requestTargetId = selectedTargetId.value;
  preflightResult.value = null;
  try {
    const result = await preflightDatabaseRestore({
      scriptFile: preflightForm.scriptFile.trim(),
      dryRun: preflightForm.dryRun,
      verifyChecksum: preflightForm.verifyChecksum,
      datasourceId: preflightDatasourceId.value,
    });
    if (viewAlive && requestId === preflightRequestId && requestTargetId === selectedTargetId.value) {
      preflightResult.value = result;
    }
  } catch (e) {
    if (viewAlive && requestId === preflightRequestId && requestTargetId === selectedTargetId.value) {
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
  preflightVisible.value = false;
  openRestoreWithScript(sf);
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
    await loadHistory();
  } catch (e) {
    if (viewAlive) message.error(`删除失败: ${errText(e)}`);
  } finally {
    deleting.value = false;
  }
}

// ==================== 生命周期 ====================

onMounted(() => {
  viewAlive = true;
  void refreshAll();
  // 进度实时流：建连后由 ready 帧确认通道，进度帧事件名 progress
  sseClient = subscribeBackupStream({
    onProgress: onProgressEvent,
    onOpen: () => {
      if (!viewAlive) return;
      sseState.value = "connected";
      void loadStatus(true);
    },
    onError: () => {
      if (sseState.value !== "closed") sseState.value = "reconnecting";
    },
    onClose: () => {
      sseState.value = "closed";
    },
  });
});

onBeforeUnmount(() => {
  viewAlive = false;
  ++targetRequestId;
  ++historyRequestId;
  ++verifyRequestId;
  ++preflightRequestId;
  ++statusRequestId;
  sseClient?.close();
  sseClient = null;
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
      <aside class="dbb-panel dbb-control" aria-label="备份目标与操作">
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
              v-for="target in targets"
              :key="target.id"
              :label="`${target.name}${target.dbName ? ` · ${target.dbName}` : ''}`"
              :value="target.id"
              :disabled="target.available === false"
            />
          </el-select>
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
          <ReButton
            icon="VideoPlay"
            type="primary"
            :loading="starting"
            :disabled="loading || refreshingAll || !configReady || statusLoading || !!statusError || !config.enabled || running || !selectedTargetAvailable"
            @click="startBackup"
          >立即备份</ReButton>
        </div>
        <span class="dbb-sse" :class="`is-${sseState}`" role="status" aria-live="polite">
          <i class="dbb-sse__dot"></i>
          {{ sseText }}<template v-if="sseSubscribers > 0"> · {{ sseSubscribers }} 个订阅</template>
        </span>
      </aside>

      <div class="dbb-main" role="region" aria-label="备份任务与历史">
        <!-- 任务进度面板：有任务在跑或存在末次事件快照时展示 -->
        <div v-if="statusLoading && !progress.phase" class="dbb-loading" role="status" aria-busy="true">正在加载任务状态…</div>
        <ReErrorState
          v-else-if="statusError"
          type="server"
          size="compact"
          title="任务状态加载失败"
          :description="statusError"
          retry-text="重新加载"
          :loading="statusLoading"
          @retry="loadStatus()"
        />
        <section v-if="progress.phase" class="dbb-panel dbb-progress">
          <div class="dbb-progress__head">
            <ReTag size="small" :type="progress.phase === 'FAILURE' ? 'danger' : progress.phase === 'SUCCESS' ? 'success' : 'primary'">
              {{ TYPE_TEXT[progress.type ?? ""] || "任务" }}{{ running ? "进行中" : "· 最近一次" }}
            </ReTag>
            <span class="dbb-progress__phase">{{ phaseText(progress.phase) }}</span>
            <span class="dbb-progress__pct dbb-mono">{{ progressPercent }}%</span>
            <span v-if="etaText" class="dbb-progress__eta">{{ etaText }}</span>
            <span class="dbb-progress__time">{{ progress.time || "" }}</span>
          </div>
          <el-progress
            class="dbb-progress__bar"
            :percentage="progressPercent"
            :stroke-width="8"
            :status="progressStatus"
          />
          <div class="dbb-progress__detail">{{ progressDetail }}</div>
          <p v-if="progress.message" class="dbb-progress__msg">{{ progress.message }}</p>
          <p v-if="progress.errorMessage" class="dbb-error">{{ progress.errorMessage }}</p>
        </section>

        <!-- 备份历史表 -->
        <section class="dbb-panel dbb-table-card">
          <div class="dbb-table-head">
            <div>
              <h2 class="dbb-table-head__title">备份历史</h2>
              <p class="dbb-table-head__desc">
                {{ selectedTarget?.name || "当前目标" }} · {{ loading ? "正在加载数据库信息…" : config.dbName || selectedTarget?.dbName || "数据库名未解析" }}
              </p>
            </div>
            <span v-if="!historyLoading && !historyError" class="dbb-toolbar__count dbb-muted">{{ filteredHistory.length }} / {{ history.length }} 条</span>
          </div>
          <!-- 历史工具条：筛选排序 + 关键字搜索 + CSV 导出（纯前端加工已加载的真实数据） -->
          <div v-if="!historyLoading && !historyError && history.length" class="dbb-toolbar">
            <el-select v-model="filterStatus" class="dbb-toolbar__select" size="small" aria-label="按备份状态筛选">
              <ReOption label="全部状态" value="all" />
              <ReOption label="仅成功" value="success" />
              <ReOption label="仅失败" value="failure" />
            </el-select>
            <el-select v-model="filterOrder" class="dbb-toolbar__select" size="small" aria-label="备份历史排序">
              <ReOption label="最新优先" value="timeDesc" />
              <ReOption label="最久优先" value="timeAsc" />
              <ReOption label="耗时最长" value="costDesc" />
            </el-select>
            <ReInput v-model="filterKeyword" class="dbb-toolbar__search" placeholder="搜索库名 / 备份目录 / 错误" clearable />
            <ReButton icon="Download" :disabled="!filteredHistory.length" @click="exportHistoryCsv">导出 CSV</ReButton>
          </div>
          <div v-if="historyLoading" class="dbb-table-empty dbb-loading" role="status" aria-busy="true">正在加载备份历史…</div>
          <ReErrorState
            v-else-if="historyError"
            type="error"
            size="compact"
            title="备份历史加载失败"
            :description="historyError"
            retry-text="重新加载"
            :loading="historyLoading"
            @retry="configReady ? loadHistory() : refreshAll()"
          />
          <div v-else-if="!filteredHistory.length" class="dbb-table-empty">
            <ReEmpty
              :description="!historyScopeAvailable
                ? '未解析目标库名，无法安全筛选该目标的历史记录'
                : history.length ? '没有符合筛选条件的备份记录' : '暂无备份历史，点击「立即备份」生成一次逻辑备份'"
              :image-size="80"
            />
          </div>
          <BackupHistoryTable
            v-else
            :data="filteredHistory"
            :loading="historyLoading"
            :columns="[
              { prop: 'success', label: '状态', width: 90, slot: 'success' },
              { prop: 'dbName', label: '数据库', width: 140 },
              { prop: 'backupPath', label: '备份目录', minWidth: 220, slot: 'backupPath' },
              { prop: 'fileCount', label: '文件数', width: 90 },
              { prop: 'totalSizeBytes', label: '大小', width: 110, slot: 'size' },
              { prop: 'durationMillis', label: '耗时', width: 110, slot: 'duration' },
              { prop: 'startTime', label: '开始时间', width: 170, slot: 'startTime' },
              { prop: 'errorMessage', label: '错误', minWidth: 160, slot: 'error' },
              { prop: 'actions', label: '操作', width: 230, slot: 'actions' },
            ]"
            size="default"
            :border="false"
            :stripe="false"
            table-id="db-backup-history"
            class="dbb-table"
          >
            <template #col-success="{ row }">
              <ReTag size="small" :type="isSuccess(row) ? 'success' : 'danger'" effect="plain">
                {{ isSuccess(row) ? "成功" : "失败" }}
              </ReTag>
            </template>
            <template #col-backupPath="{ row }">
              <span
                class="dbb-mono dbb-path"
                :title="`${row.backupPath || ''}（点击复制完整路径）`"
                @click="copyRowPath(row)"
              >{{ relTarget(row) }}</span>
            </template>
            <template #col-size="{ row }">
              <span>{{ formatBytes(row.totalSizeBytes) }}</span>
            </template>
            <template #col-duration="{ row }">
              <span>{{ durationText(row.durationMillis) }}</span>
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
                <ReButton icon="Document" layout="square" title="校验产物（SHA-256）" aria-label="校验产物（SHA-256）" class="dbb-op" :disabled="refreshingAll" @click="verifyRow(row)" />
                <ReButton icon="Search" layout="square" title="恢复预检" aria-label="恢复预检" class="dbb-op" :disabled="refreshingAll || !selectedTargetAvailable" @click="openPreflight(row)" />
                <ReButton icon="RefreshLeft" layout="square" title="恢复" aria-label="恢复" class="dbb-op" :disabled="refreshingAll || !selectedTargetAvailable" @click="openRestore(row)" />
                <ReButton
                  v-if="!isSuccess(row)"
                  icon="RefreshRight"
                  layout="square"
                  type="primary"
                  title="重试备份（重新发起一次备份任务）"
                  aria-label="重试备份"
                  class="dbb-op"
                  :disabled="loading || refreshingAll || !configReady || statusLoading || !!statusError || !config.enabled || running || !selectedTargetAvailable"
                  @click="startBackup"
                />
                 <ReButton icon="Delete" layout="square" type="danger" title="删除产物文件" aria-label="删除产物文件" class="dbb-op" :disabled="refreshingAll || deleting" @click="removeRow(row)" />
              </div>
            </template>
          </BackupHistoryTable>
        </section>
      </div>
    </div>

    <!-- 恢复弹窗：危险操作，必须勾选风险确认（confirm=true） -->
    <ReDialog v-if="restoreVisible" v-model="restoreVisible" title="恢复数据库" width="min(560px, 92vw)" :close-on-click-modal="false" :close-on-press-escape="!restoring" :show-close="!restoring">
      <div class="dbb-form">
        <p class="dbb-target-note">目标数据源：{{ targetName(restoreTargetId) }}</p>
        <div class="dbb-form__item">
          <label class="dbb-form__label">脚本文件（.sql 或 .zip）</label>
          <ReInput v-model="restoreForm.scriptFile" placeholder="备份脚本绝对路径" clearable>
            <template #suffix>
              <el-tooltip content="备份脚本绝对路径，可按默认值修改" :trigger="['hover', 'focus', 'click']">
                <button type="button" class="dbb-input-tip" aria-label="脚本路径说明">
                  <InfoFilled aria-hidden="true" focusable="false" />
                </button>
              </el-tooltip>
            </template>
          </ReInput>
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
        </div>
        <ReAlert
          :type="restoreExtremeRisk ? 'error' : 'warning'"
          :closable="false"
          show-icon
          :title="restoreExtremeRisk
            ? '高危组合：DROP 重建 + 跳过空库检查将清空目标库后按脚本重建，目标库现有数据会全部丢失！'
            : '恢复会向目标库写入数据，可能覆盖现有表结构；请确认脚本来源可信。'"
        />
        <label class="dbb-risk" :class="{ 'dbb-risk--hot': restoreExtremeRisk }">
          <el-checkbox v-model="restoreForm.confirmAck">我已知晓上述风险，确认执行恢复</el-checkbox>
        </label>
      </div>
      <template #footer>
        <ReButton :disabled="restoring" @click="restoreVisible = false">取消</ReButton>
        <ReButton type="danger" :loading="restoring" :disabled="!restoreForm.confirmAck || !selectedTargetAvailable" @click="submitRestore">确认恢复</ReButton>
      </template>
    </ReDialog>

    <!-- 预检弹窗：只读预检 / 试运行，不写库 -->
    <ReDialog v-if="preflightVisible" v-model="preflightVisible" title="恢复预检" width="min(560px, 92vw)" :close-on-click-modal="false">
      <div class="dbb-form">
        <p class="dbb-target-note">目标数据源：{{ targetName(preflightTargetId) }}</p>
        <div class="dbb-form__item">
          <label class="dbb-form__label">脚本文件（.sql 或 .zip）</label>
          <ReInput v-model="preflightForm.scriptFile" placeholder="备份脚本绝对路径" :disabled="preflighting" clearable>
            <template #suffix>
              <el-tooltip content="备份脚本绝对路径，可按默认值修改" :trigger="['hover', 'focus', 'click']">
                <button type="button" class="dbb-input-tip" aria-label="脚本路径说明">
                  <InfoFilled aria-hidden="true" focusable="false" />
                </button>
              </el-tooltip>
            </template>
          </ReInput>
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

.dbb-workspace {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(250px, 310px) minmax(0, 1fr);
  gap: 14px;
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
.dbb-control__actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.dbb-control__actions > *:last-child {
  flex: 1;
}
.dbb-main {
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

/* ---------- 任务进度面板 ---------- */
.dbb-progress {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 16px;
}
.dbb-progress__head {
  display: flex;
  align-items: center;
  gap: 10px;
}
.dbb-progress__phase {
  font-size: 13px;
  font-weight: 600;
}
.dbb-progress__pct {
  font-size: 13px;
  font-weight: 700;
  color: var(--el-color-primary);
}
.dbb-progress__eta {
  font-size: 12.5px;
  color: var(--el-color-warning);
}
.dbb-progress__time {
  margin-left: auto;
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
}
.dbb-progress__detail {
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
}
.dbb-progress__msg {
  margin: 0;
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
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
.dbb-table-empty {
  flex: 1;
  display: grid;
  place-items: center;
}

/* 历史工具条：筛选 / 排序 / 搜索 / 计数 / 导出（flex gap 排布，不叠组件边距） */
.dbb-toolbar {
  flex: none;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 6px 8px 10px;
}
.dbb-toolbar__select {
  width: 128px;
}
.dbb-toolbar__search {
  width: 220px;
}
.dbb-toolbar__count {
  margin-left: auto;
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
  .dbb-workspace {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(400px, 1fr);
  }
  .dbb-control__badges {
    flex-direction: row;
    flex-wrap: wrap;
  }
}
</style>
