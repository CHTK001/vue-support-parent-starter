/**
 * 数据中心后台任务的「帧 → 任务字段」纯映射
 *
 * <p>与 SSE 接线（{@code processBridge.ts}）分开：这里只做数据翻译，不建连接、不读页面状态，
 * 因此可以在 Node 里直接跑离线探针验证口径（百分比、任务 id、终态结论）。</p>
 *
 * @author CH
 * @since 4.0.0.51
 */
import type { ProcessTaskPatch } from "@repo/utils";
import type { BackupProgressEvent } from "../api/databaseBackupApi";
import type { DbCopyTaskSnapshot } from "../api/dbManageApi";

const BACKUP_PHASE_TEXT: Record<string, string> = {
  SUBMITTED: "已提交",
  START: "开始",
  TABLE: "导出表",
  PROGRESS: "执行中",
  SUCCESS: "成功",
  FAILURE: "失败",
};

/** 备份阶段中文文案（未知阶段原样返回） */
export function backupPhaseText(phase?: string): string {
  return (phase && BACKUP_PHASE_TEXT[phase]) || phase || "运行中";
}

/** 备份/恢复进度百分比：备份按表数、恢复按文件数推进；终态 100 */
export function backupPercentOf(frame: BackupProgressEvent): number {
  if (frame.phase === "SUCCESS" || frame.phase === "FAILURE") {
    return 100;
  }
  if (frame.type === "restore") {
    const total = frame.filesTotal ?? 0;
    const done = frame.filesDone ?? 0;
    return total > 0 ? Math.min(99, Math.round((done / total) * 100)) : 0;
  }
  const total = frame.totalTables ?? 0;
  const done = frame.finishedTables ?? 0;
  return total > 0 ? Math.min(99, Math.round((done / total) * 100)) : 0;
}

/** 进度明细一行（备份 / 恢复字段不同） */
export function backupDetailOf(frame: BackupProgressEvent): string {
  if (frame.type === "restore") {
    const parts = [
      `文件 ${frame.filesDone ?? 0}/${frame.filesTotal ?? 0}`,
      `执行 ${frame.statementsExecuted ?? 0} / 处理 ${frame.statementsProcessed ?? 0} / 跳过 ${frame.statementsSkipped ?? 0} 条`,
    ];
    if (frame.currentFile) parts.push(`当前 ${frame.currentFile}`);
    if (frame.dryRun) parts.push("试运行（事务内回滚）");
    return parts.join(" · ");
  }
  const parts = [
    `表 ${frame.finishedTables ?? 0}/${frame.totalTables ?? 0}`,
    `累计 ${frame.totalRows ?? 0} 行`,
  ];
  if (frame.table) parts.push(`当前 ${frame.table}（${frame.tableRows ?? 0} 行）`);
  return parts.join(" · ");
}

/** 终态结论（只拼后端真给过的字段，不臆造） */
export function backupResultOf(frame: BackupProgressEvent): string {
  if (frame.phase === "FAILURE") {
    return frame.errorMessage || "任务失败";
  }
  if (frame.phase !== "SUCCESS") {
    return "";
  }
  if (frame.type === "restore") {
    const skipped = frame.skippedStatements ? `，跳过 ${frame.skippedStatements} 条` : "";
    return `执行 ${frame.statements ?? 0} 条语句${skipped}`;
  }
  return `${frame.fileCount ?? 0} 个文件`;
}

/**
 * 备份任务 id：一次任务一个 id。
 *
 * <p>帧里的 {@code time} 每帧都会变，不能拿它当 id（否则每帧换一张卡片）。
 * 遇到 {@code SUBMITTED}（新任务起点）、上次任务已终态、或没有当前 id 时换新。</p>
 *
 * @param frame 当前帧
 * @param current 桥上记录的当前 id
 * @param finished 桥上记录的当前任务是否已结束
 * @param now 生成新 id 时的时间戳（探针可注入，避免依赖真实时钟）
 */
export function backupTaskIdFor(
  frame: BackupProgressEvent,
  current: string,
  finished: boolean,
  now: number = Date.now(),
): string {
  if (!current || finished || frame.phase === "SUBMITTED") {
    return `backup:${frame.type ?? "backup"}:${now}`;
  }
  return current;
}

/** 备份帧 → 任务字段（浮层发布口径） */
export function mapBackupFrame(frame: BackupProgressEvent, title: string, taskId: string): ProcessTaskPatch {
  const finished = frame.phase === "SUCCESS" || frame.phase === "FAILURE";
  const result = backupResultOf(frame);
  const logs: string[] = [];
  if (frame.time) logs.push(`${frame.time} · ${backupPhaseText(frame.phase)}`);
  logs.push(backupDetailOf(frame));
  if (frame.message) logs.push(frame.message);
  if (frame.errorMessage) logs.push(`[错误] ${frame.errorMessage}`);
  if (finished && result) logs.push(`[结果] ${result}`);
  return {
    taskId,
    title,
    operation: frame.type === "restore" ? "restore" : "backup",
    phase: backupPhaseText(frame.phase),
    currentStep: finished
      ? `${backupPhaseText(frame.phase)}${result ? " · " + result : ""}`
      : backupDetailOf(frame),
    progress: backupPercentOf(frame),
    logs,
    finished,
    success: frame.phase === "SUCCESS",
    message: result,
  };
}

/** 复制步骤状态中文（后端只给枚举，浮层日志用可读文案） */
const COPY_STEP_TEXT: Record<string, string> = {
  WAIT: "待执行",
  RUNNING: "进行中",
  SUCCESS: "已完成",
  SKIPPED: "已跳过",
  ERROR: "失败",
  CANCELLED: "已取消",
};

/** 复制任务快照 → 任务字段 */
export function mapCopySnapshot(snap: DbCopyTaskSnapshot): ProcessTaskPatch {
  const finished = snap.finished === true || (!!snap.status && snap.status !== "RUNNING");
  const steps = snap.steps ?? [];
  const logs = snap.details?.length
    ? [...snap.details]
    : steps.map(step => {
        const label = COPY_STEP_TEXT[step.status ?? ""] || step.status || "";
        return `[${step.title}] ${label}${step.detail ? " · " + step.detail : ""}`;
      });
  const raw = snap.percentage;
  const progress = typeof raw === "number" && !Number.isNaN(raw) ? Math.max(0, Math.min(100, Math.round(raw))) : 0;
  return {
    taskId: snap.taskId,
    title: snap.subtitle || snap.title || "复制表",
    operation: "copy",
    phase: snap.status || "RUNNING",
    currentStep: snap.currentDescription || snap.currentTitle || (finished ? "已结束" : "准备中"),
    progress,
    logs,
    finished,
    success: snap.status === "SUCCESS",
    message: snap.message || "",
  };
}
