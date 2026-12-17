/**
 * 发布管理 / 软件安装的过程任务桥接
 *
 * <p><b>任务状态本身已下沉到 {@code @repo/utils} 的 processCenter</b>：备份中心、数据库复制等
 * 页面走各自的后端流，也发布到同一个中心，宿主的 {@code ProcessHost} 只渲染一份浮层。
 * 本文件只负责「订阅」——把发布管理 SSE（{@code project-task}）与软件安装 socket 帧
 * 翻译成任务字段：</p>
 * <ul>
 *   <li>订阅发布管理全局 SSE，按 taskId 更新步骤/进度/日志/结果</li>
 *   <li>拿到 taskId 先拉一次任务快照（GET /ms/server/release/task/{taskId}）实现断点续传</li>
 *   <li>不定时轮询：只在 SSE 重连后对未完成任务补拉一次快照，补齐断线期间丢掉的帧</li>
 * </ul>
 *
 * @author CH
 * @since 4.0.0.42
 */
import { getGlobalSocketService } from "@repo/core";
import {
  clearProcessTaskDismissed,
  getProcessTasks,
  http,
  publishProcessTask,
  removeProcessTask,
  unwrapResult,
  type ProcessTask,
} from "@repo/utils";
import { releaseSse, type ProjectTaskPush } from "../services/releaseRealtime";
import {
  INSTALL_EVENT,
  INSTALL_MODULE,
  frameFingerprint,
  parseInstallProgress,
  type InstallProgressFrame,
} from "./installProgress";

/** 任务列表（中心里的同一份数组；保留本文件导出，历史调用方无需改动） */
export { getProcessTasks };
export type { ProcessTask };

/** 单任务保留日志上限（与中心一致，仅用于快照裁剪） */
const MAX_LOGS = 800;

const g = globalThis as any;

/** 任务事件是否已经绑定（挂 globalThis 去重，防止多实例重复订阅） */
function isRealtimeBound(): boolean {
  return !!g.__PROCESS_RELEASE_BOUND__;
}
function markRealtimeBound(): void {
  g.__PROCESS_RELEASE_BOUND__ = true;
}

/** 绑定发布管理全局 SSE 的任务事件（全局仅一次） */
function bindRealtime(): void {
  if (isRealtimeBound()) {
    return;
  }
  markRealtimeBound();
  releaseSse.onProjectTask((frame: ProjectTaskPush) => {
    const task = getProcessTasks().find(t => t.taskId === frame.taskId);
    if (!task) {
      return;
    }
    applyMessage(task, frame);
    if (task.finished) {
      clearCatchUp(task.taskId);
      releaseConnection(task.taskId);
    }
  });

  // SSE（重新）连接成功：对未完成任务各补拉一次快照，补齐断线期间丢掉的帧
  releaseSse.onStatus((status) => {
    if (status !== "connected") {
      return;
    }
    getProcessTasks().forEach(t => {
      if (!t.finished) {
        void fetchSnapshot(t);
      }
    });
  });
}

/** 跟踪中的任务持有的 SSE 连接（任务结束即释放，避免长时间空跑长连接） */
function heldTaskIds(): Set<string> {
  return g.__PROCESS_SSE_HOLDERS__ ?? (g.__PROCESS_SSE_HOLDERS__ = new Set<string>());
}

/** 为任务持有发布管理 SSE 连接（重复调用无副作用） */
function holdConnection(taskId: string): void {
  const held = heldTaskIds();
  if (held.has(taskId)) {
    return;
  }
  held.add(taskId);
  releaseSse.open();
}

/** 释放任务持有的 SSE 连接（任务结束 / 被移除） */
function releaseConnection(taskId: string): void {
  const held = heldTaskIds();
  if (!held.delete(taskId)) {
    return;
  }
  releaseSse.close();
}

/** 一次性兜底等待（毫秒）：略大于远端单步常见间隔 */
const CATCH_UP_DELAY_MS = 1500;

/** 任务一次性兜底定时器句柄 */
const catchUpTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** 取消某任务的一次性兜底定时器 */
function clearCatchUp(taskId: string): void {
  const handle = catchUpTimers.get(taskId);
  if (handle !== undefined) {
    clearTimeout(handle);
    catchUpTimers.delete(taskId);
  }
}

/** 安排一次性兜底快照拉取（由 socket 帧 / 连接事件触发，非定时轮询） */
function scheduleCatchUp(task: ProcessTask): void {
  clearCatchUp(task.taskId);
  const handle = setTimeout(() => {
    catchUpTimers.delete(task.taskId);
    if (!task.finished) {
      void fetchSnapshot(task);
    }
  }, CATCH_UP_DELAY_MS);
  catchUpTimers.set(task.taskId, handle);
}

/** 正在进行中的快照请求（避免并发重复请求） */
const snapshotInflight = new Set<string>();

/** 应用一帧任务消息（SSE {@code project-task}） */
function applyMessage(task: ProcessTask, data: any): void {
  const complete = data.phase === "COMPLETE";
  const error = data.phase === "ERROR";
  publishProcessTask({
    taskId: task.taskId,
    phase: typeof data.phase === "string" ? data.phase : undefined,
    currentStep: complete ? "完成" : data.currentStep || undefined,
    progress: complete ? 100 : typeof data.progress === "number" ? data.progress : undefined,
    log: data.phase === "LOG" && typeof data.line === "string" ? data.line : undefined,
    finished: complete || error ? true : undefined,
    success: complete ? true : error ? false : undefined,
    message: complete
      ? data.message || "操作成功"
      : error
        ? data.message || "执行失败"
        : undefined,
  });
}

/** 拉取任务快照（断点续传） */
async function fetchSnapshot(task: ProcessTask): Promise<void> {
  if (snapshotInflight.has(task.taskId)) {
    return;
  }
  snapshotInflight.add(task.taskId);
  try {
    const res = await http().get(`/ms/server/release/task/${encodeURIComponent(task.taskId)}`);
    const snap = unwrapResult<any>(res);
    if (!snap) {
      return;
    }
    publishProcessTask({
      taskId: task.taskId,
      phase: typeof snap.phase === "string" ? snap.phase : undefined,
      currentStep: snap.currentStep || undefined,
      progress: typeof snap.progress === "number" ? snap.progress : undefined,
      logs: Array.isArray(snap.logs) ? snap.logs.slice(-MAX_LOGS) : undefined,
      finished: snap.finished ? true : undefined,
      success: snap.finished ? !!snap.success : undefined,
      message: snap.message || undefined,
    });
    if (task.finished) {
      clearCatchUp(task.taskId);
      releaseConnection(task.taskId);
    }
  } catch {
    /* 快照拉取失败不影响实时跟踪 */
  } finally {
    snapshotInflight.delete(task.taskId);
  }
}

/**
 * 注册并跟踪一个任务
 *
 * @param taskId 任务ID
 * @param title 任务标题
 * @param operation 操作类型
 * @returns 任务状态对象
 */
export function trackTask(taskId: string, title: string, operation: string): ProcessTask {
  bindRealtime();
  // 任务在跑期间持有发布管理 SSE 连接；任务结束后释放（页面常驻持有另计）
  holdConnection(taskId);
  // 同一 id 重新开跑（重试/重发）时清掉上一次的忽略标记，否则发布会被静默丢弃
  clearProcessTaskDismissed(taskId);
  const task = publishProcessTask({ taskId, title, operation, phase: "START", currentStep: "准备中" }, taskId)!;
  void fetchSnapshot(task);
  // 覆盖「任务在订阅就绪前已跑完」的快速任务：首帧事件尚未到达也能兜底补齐
  scheduleCatchUp(task);
  return task;
}

/** 移除任务 */
export function removeTask(taskId: string): void {
  clearCatchUp(taskId);
  releaseConnection(taskId);
  // 指纹一并清掉：任务关掉后同一帧重投要能重新建出任务
  installFingerprints().delete(taskId);
  removeProcessTask(taskId);
}

// ==================== 软件安装进度（socket，与发布管理 SSE 无关） ====================

/** 安装进度去重指纹表（taskId → 帧指纹），挂 globalThis 做多实例去重 */
function installFingerprints(): Map<string, string> {
  return g.__PROCESS_INSTALL_FINGERPRINTS__ ?? (g.__PROCESS_INSTALL_FINGERPRINTS__ = new Map<string, string>());
}

/** 应用一帧安装进度（归一结果直接落到浮层字段） */
function applyInstallFrame(frame: InstallProgressFrame): void {
  const prints = installFingerprints();
  const fingerprint = frameFingerprint(frame);
  // 后端同一帧会同时 broadcast + sendToUser，发起人会收到两份：内容一致就跳过
  if (prints.get(frame.taskId) === fingerprint) {
    return;
  }
  prints.set(frame.taskId, fingerprint);

  publishProcessTask({
    taskId: frame.taskId,
    title: frame.title,
    operation: frame.operation,
    phase: frame.finished ? (frame.success ? "COMPLETE" : "ERROR") : "STEP",
    currentStep: frame.statusText || frame.operationText,
    progress: frame.finished && frame.success ? 100 : frame.progress,
    log: frame.message ? `[${frame.statusText || frame.operationText}] ${frame.message}` : undefined,
    finished: frame.finished ? true : undefined,
    success: frame.finished ? frame.success : undefined,
    message: frame.finished
      ? frame.message || frame.statusText || (frame.success ? "操作成功" : "操作失败")
      : undefined,
  });
}

/**
 * 确保软件安装进度订阅已建立（全局仅一次）。
 *
 * <p>安装进度由软件模块经全局 socket 广播（与发布管理的 SSE 是两条独立通道），
 * 重复调用只会订阅一次，避免每帧被处理两遍。</p>
 */
export function ensureInstallProgressSubscription(): void {
  const socket = getGlobalSocketService();
  if (!socket) {
    return;
  }
  // 存的是实例本身：换了 socket 实例（重连/切环境）要重新订阅
  if (g.__PROCESS_INSTALL_SOCKET__ === socket) {
    return;
  }
  g.__PROCESS_INSTALL_SOCKET__ = socket;
  socket.subscribe(INSTALL_MODULE, INSTALL_EVENT, (msg: unknown) => {
    const frame = parseInstallProgress(msg);
    if (!frame) {
      return;
    }
    applyInstallFrame(frame);
  });
}
