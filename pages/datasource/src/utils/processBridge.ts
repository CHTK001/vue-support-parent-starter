/**
 * 数据中心的「后台任务流」桥接（备份 / 恢复、数据库复制）
 *
 * <p><b>为什么要有这一层</b>：这两条进度流原本由页面自己订阅，页面一卸载连接就断，
 * 全局过程浮层里的卡片会停在最后一帧。这里把订阅提到模块级（应用内单例）：
 * 页面只挂监听，连接由桥持有 —— 任务没结束时即使离开页面，卡片仍然按真实帧推进。</p>
 *
 * <p><b>单一连接</b>：桥是这两条 SSE 的唯一订阅者，页面通过 {@link attachBackupListener} /
 * {@link attachCopyListener} 收帧，避免同一页签为同一个端点开两条长连接。</p>
 *
 * <p><b>空闲收敛</b>：任务终态且没有页面监听时，延迟关闭连接（{@link IDLE_CLOSE_MS}），
 * 下次任务由页面调用 {@code ensure*} 重新建连；不会因为「看过一次备份」就常驻一条空流。</p>
 *
 * <p><b>帧 → 任务字段的翻译在 {@code processBridgeMapping.ts}</b>（纯函数、可离线探针），
 * 本文件只管连接与生命周期。</p>
 *
 * @author CH
 * @since 4.0.0.51
 */
import { reactive } from "vue";
import { publishProcessTask, finishProcessTask, type ProcessTaskPatch } from "@repo/utils";
import { subscribeBackupStream, type BackupProgressEvent } from "../api/databaseBackupApi";
import { subscribeDbCopyTasks, type DbCopyTaskSnapshot } from "../api/dbManageApi";
import { backupTaskIdFor, mapBackupFrame, mapCopySnapshot } from "./processBridgeMapping";

/** 空闲多久后关闭连接（终态且无监听者时） */
export const IDLE_CLOSE_MS = 20000;

type LinkState = "connecting" | "connected" | "reconnecting" | "closed";

/* ==================== 备份 / 恢复桥 ==================== */

/** 备份流状态（页面据它显示「实时已连接」等徽标） */
export const backupLink = reactive<{ state: LinkState }>({ state: "closed" });

const backupListeners = new Set<(frame: BackupProgressEvent) => void>();
let backupHandle: { close(): void } | null = null;
let backupId = "";
let backupFinished = false;
let backupTitle = "数据库备份";
let backupIdleTimer: ReturnType<typeof setTimeout> | null = null;

/** 更新备份卡片标题（库名 / 目标名，页面在帧里带上） */
export function setBackupTaskTitle(title: string): void {
  if (title) {
    backupTitle = title;
  }
}

/** 清掉空闲关闭定时器 */
function clearBackupIdle(): void {
  if (backupIdleTimer) {
    clearTimeout(backupIdleTimer);
    backupIdleTimer = null;
  }
}

/** 终态且没人监听时，延迟关闭连接 */
function scheduleBackupIdleClose(): void {
  clearBackupIdle();
  if (!backupFinished || backupListeners.size > 0) {
    return;
  }
  backupIdleTimer = setTimeout(closeBackupBridge, IDLE_CLOSE_MS);
}

/** 关闭备份桥（空闲收敛 / 应用卸载时调用） */
export function closeBackupBridge(): void {
  clearBackupIdle();
  backupHandle?.close();
  backupHandle = null;
  backupLink.state = "closed";
}

/**
 * 确保备份进度桥已建立（幂等）。
 *
 * <p>页面在「将要跑备份」时调用：既可以是打开页面时，也可以是点「立即备份」前；
 * 桥已存在时不会重复建连。</p>
 */
export function ensureBackupProcessBridge(): void {
  clearBackupIdle();
  if (backupHandle) {
    return;
  }
  backupLink.state = "connecting";
  backupHandle = subscribeBackupStream({
    onProgress: frame => {
      // 用「上一帧是否已终态」决定要不要换新 id，避免新任务接着旧 id 走
      backupId = backupTaskIdFor(frame, backupId, backupFinished);
      backupFinished = frame.phase === "SUCCESS" || frame.phase === "FAILURE";
      publishProcessTask(mapBackupFrame(frame, backupTitle, backupId));
      backupListeners.forEach(listener => listener(frame));
      scheduleBackupIdleClose();
    },
    onOpen: () => {
      backupLink.state = "connected";
    },
    onError: () => {
      backupLink.state = "reconnecting";
    },
    onClose: () => {
      backupLink.state = "closed";
      backupHandle = null;
    },
  });
}

/** 挂一个收帧监听（页面面板用）；返回取消函数 */
export function attachBackupListener(listener: (frame: BackupProgressEvent) => void): () => void {
  clearBackupIdle();
  backupListeners.add(listener);
  return () => {
    backupListeners.delete(listener);
    if (backupListeners.size === 0) {
      scheduleBackupIdleClose();
    }
  };
}

/* ==================== 数据库复制桥 ==================== */

/** 复制流状态 */
export const copyLink = reactive<{ state: LinkState }>({ state: "closed" });

interface CopyListener {
  onReady?: (tasks: DbCopyTaskSnapshot[]) => void;
  onTask?: (task: DbCopyTaskSnapshot) => void;
  onError?: (message: string) => void;
}

const copyListeners = new Set<CopyListener>();
let copyHandle: { close(): void } | null = null;
let copyIdleTimer: ReturnType<typeof setTimeout> | null = null;
/** 桥上见过但还没结束的任务（全部结束且无人监听时收敛连接） */
const copyBusyIds = new Set<string>();

/** 清掉复制空闲关闭定时器 */
function clearCopyIdle(): void {
  if (copyIdleTimer) {
    clearTimeout(copyIdleTimer);
    copyIdleTimer = null;
  }
}

/** 全部任务结束且没人监听时，延迟关闭连接 */
function scheduleCopyIdleClose(): void {
  clearCopyIdle();
  if (copyBusyIds.size > 0 || copyListeners.size > 0) {
    return;
  }
  copyIdleTimer = setTimeout(closeCopyBridge, IDLE_CLOSE_MS);
}

/** 关闭复制桥 */
export function closeCopyBridge(): void {
  clearCopyIdle();
  copyHandle?.close();
  copyHandle = null;
  copyLink.state = "closed";
}

/** 发布一条复制快照并维护「还有几个在跑」 */
function applyCopySnapshot(snap: DbCopyTaskSnapshot): void {
  publishProcessTask(mapCopySnapshot(snap));
  const finished = snap.finished === true || (!!snap.status && snap.status !== "RUNNING");
  if (finished) {
    copyBusyIds.delete(snap.taskId);
  } else {
    copyBusyIds.add(snap.taskId);
  }
  copyListeners.forEach(listener => listener.onTask?.(snap));
  scheduleCopyIdleClose();
}

/** 确保复制进度桥已建立（幂等） */
export function ensureDbCopyProcessBridge(): void {
  clearCopyIdle();
  if (copyHandle) {
    return;
  }
  copyLink.state = "connecting";
  copyHandle = subscribeDbCopyTasks({
    onReady: tasks => {
      copyLink.state = "connected";
      // ready 会返回台账里的历史任务。历史终态不应污染当前浮层；保留所有运行中任务，
      // 若没有运行中任务才保留最后一条终态，供刚切页时看到真实结论。
      const active = tasks.filter(snap => !(snap.finished === true || (snap.status && snap.status !== "RUNNING")));
      const visible = active.length ? active : tasks.length ? [tasks[tasks.length - 1]] : [];
      visible.forEach(snap => applyCopySnapshot(snap));
      copyListeners.forEach(listener => listener.onReady?.(tasks));
    },
    onTask: task => {
      copyLink.state = "connected";
      applyCopySnapshot(task);
    },
    onError: message => {
      copyLink.state = "reconnecting";
      copyListeners.forEach(listener => listener.onError?.(message));
    },
  });
}

/** 挂一个复制快照监听；返回取消函数 */
export function attachCopyListener(listener: CopyListener): () => void {
  clearCopyIdle();
  copyListeners.add(listener);
  return () => {
    copyListeners.delete(listener);
    if (copyListeners.size === 0) {
      scheduleCopyIdleClose();
    }
  };
}

/* ==================== 同步中心接入位 ==================== */

/**
 * 同步中心（数据同步）的任务发布入口。
 *
 * <p>该页面目前只有 REST 台账 + 前端本地「运行中」标记，**后端没有实时进度流**，
 * 因此这里先不建连接、不编造进度：卡片只给「执行中」的不确定动画，结束用真实结果收口。</p>
 *
 * @param patch 任务字段补丁（`taskId` 必填）
 */
export function publishSyncProcessTask(patch: ProcessTaskPatch): void {
  publishProcessTask(patch);
}

/** 同步任务结束：用真实结果收口（成功/失败与耗时、读写行数都由后端返回） */
export function finishSyncProcessTask(taskId: string, success: boolean, message: string): void {
  finishProcessTask(taskId, success, message);
}

/** 任务被用户关掉或结束后从全局层移除（同步中心接流时同样用它收口） */
export function dropProcessTask(taskId: string): void {
  removeProcessTask(taskId);
}
