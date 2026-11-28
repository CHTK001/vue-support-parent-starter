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
 * <p>视觉：KPI 4 卡（紧凑档横排）+ 配置/操作条 + 任务进度面板 + 历史表（吃满剩余高度）。
 * 样式只用 koi/Element Plus 变量（--el-*、--brand-*、--metric-*），不写死品牌色；
 * 根类名避开 UnoCSS 工具类（不能叫 px，见 ProxyView 同款注释）。</p>
 *
 * @author CH
 * @since 4.0.0
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import type { Component } from "vue";
import { Coin, Files, Monitor, Timer } from "@element-plus/icons-vue";
import { formatBytes, formatDateTime } from "@repo/utils";
import { message } from "@repo/core";
import ReStatCard from "@repo/ui/re-stat-card";
import { ReAlert, ReOption } from "@repo/ui/re-kit";
import ReButton from "@repo/ui/re-button";
import ReTag from "@repo/ui/re-tag";
import ReEmpty from "@repo/ui/re-empty";
import ReDialog from "@repo/ui/re-dialog";
import ReInput from "@repo/ui/re-input";
import ReSwitch from "@repo/ui/re-switch";
import ReTable from "@repo/ui/re-table";
import {
  deleteDatabaseBackupFiles,
  fetchBackupConfig,
  fetchBackupHistory,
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
  BackupVerifyResult,
} from "../../api/databaseBackupApi";

// ==================== 状态 ====================

const loaded = ref(false);
const loading = ref(false);
const starting = ref(false);
const config = ref<BackupConfig>({});
const status = ref<BackupStatus>({});
const history = ref<BackupHistoryRow[]>([]);

/** SSE 连接态：connecting → connected / reconnecting → closed */
const sseState = ref<"connecting" | "connected" | "reconnecting" | "closed">("connecting");
let sseClient: { close: () => void } | null = null;

/** SSE 收到的最新进度帧 */
const lastEvent = ref<BackupProgressEvent | null>(null);

/**
 * 进度视图：SSE 最新帧优先，其次落到 GET /status 的末次事件快照
 * （页面刚加载、或 SSE 断线期间，快照保证进度面板不失明）。
 */
const progress = computed<BackupProgressEvent>(() => ({ ...status.value, ...(lastEvent.value ?? {}) }));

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

/** 历史表中成功的次数（KPI 卡描述） */
const successCount = computed(() => history.value.filter(isSuccess).length);

/** 最近一次成功备份的开始时间（KPI 卡描述） */
const lastSuccessAt = computed(() => {
  let best = "";
  for (const r of history.value) {
    if (isSuccess(r) && (r.startTime || "") > best) best = r.startTime || "";
  }
  return best;
});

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
 * 从历史行推导默认恢复脚本：{backupPath}/database-{dbName}-{yyyyMMddHHmmss}.sql
 * （文件名规则与 utils DatabaseBackupStrategy 的 TS_FMT/FILE_PREFIX 同口径）。
 * 时间戳取 startTime 的纯数字；推导值允许在弹窗里手改。
 * @param row 历史行
 */
function deriveScriptFile(row: BackupHistoryRow): string {
  const dir = (row.backupPath || "").replace(/[\\/]+$/, "");
  const ts = (row.startTime || "").replace(/\D/g, "").slice(0, 14);
  const db = row.dbName || "db";
  return `${dir}/database-${db}-${ts}.sql`;
}

// ==================== KPI ====================

interface BackupKpi {
  key: string;
  title: string;
  value: string | number;
  desc: string;
  icon: Component;
  iconColor: string;
}

const kpis = computed<BackupKpi[]>(() => [
  {
    key: "state",
    title: "运行状态",
    value: running.value ? "执行中" : config.value.enabled ? "空闲" : "未启用",
    desc: running.value
      ? `${TYPE_TEXT[progress.value.type ?? ""] ?? "任务"} · ${phaseText(progress.value.phase)}`
      : config.value.enabled
        ? "可发起备份 / 恢复"
        : "备份开关未开启",
    icon: Monitor,
    iconColor: running.value
      ? "var(--el-color-primary)"
      : config.value.enabled
        ? "var(--el-color-success)"
        : "var(--el-color-warning)",
  },
  {
    key: "db",
    title: "目标数据库",
    value: config.value.dbName || "—",
    desc: config.value.jdbcUrl || "连接信息未解析",
    icon: Coin,
    iconColor: "var(--brand-500, var(--el-color-primary))",
  },
  {
    key: "retention",
    title: "保留策略",
    value: config.value.retentionDays != null ? `${config.value.retentionDays} 天` : "—",
    desc: `已留 ${history.value.length < 50 ? history.value.length : "50+"} 份${
      config.value.maxBackupCount != null ? ` · 上限 ${config.value.maxBackupCount} 份` : " · 按保留天数清理"
    }`,
    icon: Timer,
    iconColor: "var(--metric-disk, var(--el-color-warning))",
  },
  {
    key: "history",
    title: "历史备份",
    value: history.value.length,
    desc: `成功 ${successCount.value} 次${lastSuccessAt.value ? ` · 最近 ${formatDateTime(lastSuccessAt.value)}` : ""}`,
    icon: Files,
    iconColor: "var(--metric-cpu, var(--el-color-primary))",
  },
]);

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

/** 拉取配置（含 running 快照） */
async function loadConfig(): Promise<void> {
  try {
    config.value = (await fetchBackupConfig()) ?? {};
  } catch (e) {
    message.error(`加载备份配置失败: ${errText(e)}`);
  }
}

/** 拉取任务状态快照（末次事件 + SSE 订阅数） */
async function loadStatus(): Promise<void> {
  try {
    status.value = (await fetchBackupStatus()) ?? {};
  } catch (e) {
    message.error(`加载任务状态失败: ${errText(e)}`);
  }
}

/** 拉取备份历史 */
async function loadHistory(): Promise<void> {
  loading.value = true;
  try {
    history.value = (await fetchBackupHistory(50)) ?? [];
  } catch (e) {
    message.error(`加载备份历史失败: ${errText(e)}`);
  } finally {
    loading.value = false;
  }
}

/** 刷新全部（刷新按钮） */
async function refreshAll(): Promise<void> {
  await Promise.all([loadConfig(), loadStatus(), loadHistory()]);
  loaded.value = true;
}

// ==================== SSE ====================

/**
 * 处理一条进度帧：更新面板；终态弹提示并刷新历史与状态。
 * @param e 进度载荷
 */
function onProgressEvent(e: BackupProgressEvent): void {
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
  void loadStatus();
}

// ==================== 断线兜底与离开提醒 ====================

/** SSE 断线且任务在跑时，轮询 /status 兜底刷新进度；重连成功后自动停止 */
let statusPollTimer: ReturnType<typeof setInterval> | null = null;

function syncStatusPolling(): void {
  const need = running.value && sseState.value !== "connected";
  if (need && statusPollTimer == null) {
    statusPollTimer = setInterval(() => void loadStatus(), 3000);
  } else if (!need && statusPollTimer != null) {
    clearInterval(statusPollTimer);
    statusPollTimer = null;
  }
}

watch([running, sseState], syncStatusPolling, { immediate: true });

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
  starting.value = true;
  try {
    await triggerDatabaseBackup();
    message.success("备份任务已提交，进度见下方进度面板");
    await loadStatus();
  } catch (e) {
    message.error(`发起备份失败: ${errText(e)}`);
  } finally {
    starting.value = false;
  }
}

// ==================== 恢复弹窗 ====================

const restoreVisible = ref(false);
const restoring = ref(false);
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
    });
    message.success("恢复任务已提交，进度见上方进度面板");
    restoreVisible.value = false;
    await loadStatus();
  } catch (e) {
    message.error(`发起恢复失败: ${errText(e)}`);
  } finally {
    restoring.value = false;
  }
}

// ==================== 预检弹窗 ====================

const preflightVisible = ref(false);
const preflighting = ref(false);
const preflightForm = reactive({
  scriptFile: "",
  /** true=试运行（事务内执行后回滚）；false=只读预检 */
  dryRun: false,
  verifyChecksum: true,
});
const preflightResult = ref<BackupPreflightResult | null>(null);

/**
 * 打开预检弹窗
 * @param row 历史行
 */
function openPreflight(row: BackupHistoryRow): void {
  preflightForm.scriptFile = deriveScriptFile(row);
  preflightForm.dryRun = false;
  preflightForm.verifyChecksum = true;
  preflightResult.value = null;
  preflightVisible.value = true;
}

/** 提交预检（不写库；dryRun 时后端在事务内执行后回滚） */
async function submitPreflight(): Promise<void> {
  if (!preflightForm.scriptFile.trim()) {
    message.warning("请填写待预检的脚本文件路径（.sql 或 .zip）");
    return;
  }
  preflighting.value = true;
  try {
    preflightResult.value = await preflightDatabaseRestore({
      scriptFile: preflightForm.scriptFile.trim(),
      dryRun: preflightForm.dryRun,
      verifyChecksum: preflightForm.verifyChecksum,
    });
  } catch (e) {
    message.error(`预检失败: ${errText(e)}`);
  } finally {
    preflighting.value = false;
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

/**
 * 校验该行备份产物（按 manifest 核对字节数与 SHA-256），结果落弹窗面板可追查
 * @param row 历史行
 */
async function verifyRow(row: BackupHistoryRow): Promise<void> {
  const target = relTarget(row);
  verifyTarget.value = target;
  verifyResult.value = null;
  verifyVisible.value = true;
  try {
    const r = await verifyDatabaseBackup(target);
    verifyResult.value = r;
    if (r.success) {
      message.success(`校验通过：${r.filesChecked ?? 0} 个文件与清单一致`);
    } else {
      message.error(`校验未通过（${r.filesChecked ?? 0} 个文件），详见结果面板`);
    }
  } catch (e) {
    verifyVisible.value = false;
    message.error(`校验失败: ${errText(e)}`);
  }
}

/**
 * 删除该行备份目录下的全部产物文件（后端白名单：database-* 与 manifest.json）
 * @param row 历史行
 */
async function removeRow(row: BackupHistoryRow): Promise<void> {
  const target = relTarget(row);
  try {
    await message.confirm(`删除备份「${target}」目录下的全部产物文件？该操作不可恢复`, "删除确认");
  } catch {
    return;
  }
  try {
    const removed = await deleteDatabaseBackupFiles(target);
    message.success(`已删除 ${removed ?? 0} 个文件`);
    await loadHistory();
  } catch (e) {
    message.error(`删除失败: ${errText(e)}`);
  }
}

// ==================== 生命周期 ====================

onMounted(async () => {
  await refreshAll();
  // 进度实时流：建连后由 ready 帧确认通道，进度帧事件名 progress
  sseClient = subscribeBackupStream({
    onProgress: onProgressEvent,
    onOpen: () => {
      sseState.value = "connected";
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
      v-if="loaded && !config.enabled"
      class="dbb-disabled"
      type="warning"
      :closable="false"
      show-icon
      title="备份中心未启用（plugin.monitor.database-backup.enabled=false）"
      description="请在后端配置中开启 database-backup 开关后重启服务；本页仅展示配置与历史。"
    />

    <!-- KPI 4 卡：状态 / 数据库 / 保留策略 / 历史 -->
    <section class="dbb-kpis">
      <ReStatCard
        v-for="k in kpis"
        :key="k.key"
        size="compact"
        :title="k.title"
        :value="k.value"
        :desc="k.desc"
        :icon="k.icon"
        :icon-color="k.iconColor"
      />
    </section>

    <!-- 配置与操作条：目录 / 实例（脱敏） + 能力开关徽标 + SSE 连接态 + 立即备份 -->
    <section class="dbb-panel dbb-config">
      <div class="dbb-config__info">
        <div class="dbb-config__row">
          <span class="dbb-config__label">备份目录</span>
          <span class="dbb-mono">{{ config.backupDir || "—" }}</span>
        </div>
        <div class="dbb-config__row">
          <span class="dbb-config__label">目标实例</span>
          <span class="dbb-mono">{{ config.jdbcUrl || "—" }}</span>
        </div>
        <div class="dbb-config__badges">
          <ReTag size="small" effect="plain" :type="config.consistentSnapshot ? 'success' : 'info'">
            一致性快照：{{ config.consistentSnapshot ? "开" : "关" }}
          </ReTag>
          <ReTag size="small" effect="plain" :type="config.writeManifest ? 'success' : 'info'">
            manifest 清单：{{ config.writeManifest ? "开" : "关" }}
          </ReTag>
          <ReTag size="small" effect="plain" type="info">保留 {{ config.retentionDays ?? "—" }} 天</ReTag>
        </div>
      </div>
      <div class="dbb-config__ops">
        <span class="dbb-sse" :class="`is-${sseState}`">
          <i class="dbb-sse__dot"></i>{{ sseText }}<template v-if="sseSubscribers > 0">&nbsp;· {{ sseSubscribers }} 订阅</template>
        </span>
        <ReButton icon="RefreshRight" layout="square" title="刷新配置与历史" :loading="loading" @click="refreshAll" />
        <ReButton
          icon="VideoPlay"
          type="primary"
          :loading="starting"
          :disabled="!config.enabled || running"
          @click="startBackup"
        >立即备份</ReButton>
      </div>
    </section>

    <!-- 任务进度面板：有任务在跑或存在末次事件快照时展示 -->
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
      <!-- 历史工具条：筛选排序 + 关键字搜索 + CSV 导出（纯前端加工已加载的真实数据） -->
      <div v-if="history.length" class="dbb-toolbar">
        <el-select v-model="filterStatus" class="dbb-toolbar__select" size="small">
          <ReOption label="全部状态" value="all" />
          <ReOption label="仅成功" value="success" />
          <ReOption label="仅失败" value="failure" />
        </el-select>
        <el-select v-model="filterOrder" class="dbb-toolbar__select" size="small">
          <ReOption label="最新优先" value="timeDesc" />
          <ReOption label="最久优先" value="timeAsc" />
          <ReOption label="耗时最长" value="costDesc" />
        </el-select>
        <ReInput v-model="filterKeyword" class="dbb-toolbar__search" placeholder="搜索库名 / 备份目录 / 错误" clearable />
        <span class="dbb-toolbar__count dbb-muted">{{ filteredHistory.length }} / {{ history.length }} 条</span>
        <ReButton icon="Download" :disabled="!filteredHistory.length" @click="exportHistoryCsv">导出 CSV</ReButton>
      </div>
      <div v-if="!filteredHistory.length && !loading" class="dbb-table-empty">
        <ReEmpty
          :description="history.length ? '没有符合筛选条件的备份记录' : '暂无备份历史，点击「立即备份」生成一次逻辑备份'"
          :image-size="80"
        />
      </div>
      <ReTable
        v-else
        :data="filteredHistory"
        :loading="loading"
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
            <ReButton icon="Document" layout="square" title="校验产物（SHA-256）" class="dbb-op" @click="verifyRow(row)" />
            <ReButton icon="Search" layout="square" title="恢复预检" class="dbb-op" @click="openPreflight(row)" />
            <ReButton icon="RefreshLeft" layout="square" title="恢复" class="dbb-op" @click="openRestore(row)" />
            <ReButton
              v-if="!isSuccess(row)"
              icon="RefreshRight"
              layout="square"
              type="primary"
              title="重试备份（重新发起一次备份任务）"
              class="dbb-op"
              :disabled="!config.enabled || running"
              @click="startBackup"
            />
            <ReButton icon="Delete" layout="square" type="danger" title="删除产物文件" class="dbb-op" @click="removeRow(row)" />
          </div>
        </template>
      </ReTable>
    </section>

    <!-- 恢复弹窗：危险操作，必须勾选风险确认（confirm=true） -->
    <ReDialog v-model="restoreVisible" title="恢复数据库" width="min(560px, 92vw)" :close-on-click-modal="false">
      <div class="dbb-form">
        <div class="dbb-form__item">
          <label class="dbb-form__label">脚本文件（.sql 或 .zip）</label>
          <ReInput v-model="restoreForm.scriptFile" placeholder="备份脚本绝对路径，可按默认值修改" clearable />
        </div>
        <div class="dbb-form__switches">
          <label class="dbb-switch-line">
            <ReSwitch v-model="restoreForm.dropBeforeCreate" />
            <span>恢复前先 DROP 同名表（dropBeforeCreate）</span>
          </label>
          <label class="dbb-switch-line">
            <ReSwitch v-model="restoreForm.continueOnError" />
            <span>单条语句失败后继续（continueOnError）</span>
          </label>
          <label class="dbb-switch-line">
            <ReSwitch v-model="restoreForm.skipEmptyCheck" />
            <span>跳过「目标库非空」检查（skipEmptyCheck）</span>
          </label>
          <label class="dbb-switch-line">
            <ReSwitch v-model="restoreForm.verifyChecksum" />
            <span>校验 manifest SHA-256（verifyChecksum）</span>
          </label>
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
        <ReButton @click="restoreVisible = false">取消</ReButton>
        <ReButton type="danger" :loading="restoring" :disabled="!restoreForm.confirmAck" @click="submitRestore">确认恢复</ReButton>
      </template>
    </ReDialog>

    <!-- 预检弹窗：只读预检 / 试运行，不写库 -->
    <ReDialog v-model="preflightVisible" title="恢复预检" width="min(560px, 92vw)" :close-on-click-modal="false">
      <div class="dbb-form">
        <div class="dbb-form__item">
          <label class="dbb-form__label">脚本文件（.sql 或 .zip）</label>
          <ReInput v-model="preflightForm.scriptFile" placeholder="备份脚本绝对路径，可按默认值修改" clearable />
        </div>
        <div class="dbb-form__switches">
          <label class="dbb-switch-line">
            <ReSwitch v-model="preflightForm.dryRun" />
            <span>试运行（事务内执行后回滚，dryRun）</span>
          </label>
          <label class="dbb-switch-line">
            <ReSwitch v-model="preflightForm.verifyChecksum" />
            <span>校验 manifest SHA-256（verifyChecksum）</span>
          </label>
        </div>
        <div v-if="preflightResult" class="dbb-preflight">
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
        <ReButton type="primary" :loading="preflighting" @click="submitPreflight">开始预检</ReButton>
      </template>
    </ReDialog>

    <!-- 校验结果弹窗：核对数 / 错误 / 警告面板化，便于追查 -->
    <ReDialog v-model="verifyVisible" title="产物校验结果" width="min(520px, 92vw)">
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
        <p v-else class="dbb-muted">正在校验…</p>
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
   布局：整页 flex 列（KPI / 配置条 / 进度 固定高，表格卡 flex:1 吃满剩余高度）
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

/* ---------- KPI 卡（ReStatCard 紧凑档横排） ---------- */
.dbb-kpis {
  flex: none;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 12px;
}

/* ---------- 通用面板 ---------- */
.dbb-panel {
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-xl, 16px);
  box-shadow: var(--el-box-shadow-light, var(--shadow-sm));
}

/* ---------- 配置与操作条 ---------- */
.dbb-config {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  padding: 12px 16px;
}
.dbb-config__info {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.dbb-config__row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 13px;
}
.dbb-config__label {
  flex: none;
  width: 60px;
  color: var(--el-text-color-secondary);
}
.dbb-config__row .dbb-mono {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dbb-config__badges {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.dbb-config__ops {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-left: 12px;
  border-left: 1px solid var(--el-border-color-lighter);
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
.dbb-form__item {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.dbb-form__label {
  font-size: 13px;
  color: var(--el-text-color-primary);
}
.dbb-form__switches {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dbb-switch-line {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  color: var(--el-text-color-regular);
  cursor: pointer;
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
  .dbb-config__ops {
    padding-left: 0;
    border-left: none;
  }
}
</style>
