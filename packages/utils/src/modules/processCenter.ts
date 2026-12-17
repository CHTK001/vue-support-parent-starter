/**
 * 全局过程任务中心（跨页面共享）
 *
 * <p><b>为什么放在 utils</b>：长任务的进度浮层（{@code ReProgressDialog layout="floating"}）
 * 由宿主挂一次、所有页面共用。发布方分散在多个页面包里（发布管理、软件安装、备份中心、
 * 数据库复制……），把任务状态放在某一个页面包里会让别的页面反向依赖它；放到底层工具箱，
 * 谁都能发布、宿主只负责渲染。</p>
 *
 * <p><b>一条任务 = 一份 patch 流</b>：发布方不需要理解浮层，只按 {@link ProcessTaskPatch}
 * 推送字段（进度、当前步骤、日志、终态），终端/最小化/拖拽等交互由组件自己管。
 * 同一 {@code taskId} 重复发布是幂等的（断线重连、SSE 补帧都会重复投递）。</p>
 *
 * <p><b>状态挂 globalThis</b>：同一页面可能被独立入口与路由 chunk 各实例化一次模块，
 * 不挂全局会出现「写了任务但宿主读不到」。这与 {@code pages/server/utils/processTasks}
 * 的历史做法一致。</p>
 *
 * <p><b>关闭 ≠ 忘掉</b>：用户点掉浮层后，仍在跑的流还会继续投递；被点掉的任务 id 进
 * {@link dismissProcessTask} 的忽略表，晚到的帧不会把它重新顶出来（新任务 id 不受影响）。</p>
 *
 * @author CH
 * @since 4.0.0.51
 */
import { reactive } from "vue";

/** 浮层上的一个业务动作（取消 / 重试 / 查看目标…），由发布方按任务注册 */
export interface ProcessTaskAction {
  /** 动作标识（同一任务内唯一） */
  key: string;
  /** 按钮文案 */
  label: string;
  /** 视觉语气：主要 / 危险 / 次要 */
  tone?: "primary" | "danger" | "default";
  /** 是否暂时不可点（例如取消请求在途） */
  disabled?: () => boolean;
  /** 点击执行；抛错由调用方自己提示，浮层不吞业务错误 */
  run?: () => void | Promise<void>;
}

/** 浮层任务（字段与 {@code ReProgressDialog} 的 floating 任务契约一致） */
export interface ProcessTask {
  /** 任务标识（发布方保证稳定；同一任务的所有帧共用） */
  taskId: string;
  /** 标题（一般是业务对象名：库名 / 项目名 / 主机名） */
  title: string;
  /** 操作类型，用于标题前缀与默认文案（backup / restore / copy / install…） */
  operation: string;
  /** 阶段（后端阶段名，原样展示） */
  phase: string;
  /** 当前步骤文案 */
  currentStep: string;
  /** 进度 0~100 */
  progress: number;
  /** 终端流水（最新一帧可整段替换） */
  logs: string[];
  /** 是否结束 */
  finished: boolean;
  /** 是否成功 */
  success: boolean;
  /** 终态结论 / 失败原因 */
  message: string;
  /** 开始时间戳（浮层按它排序） */
  startedAt: number;
  /** 业务动作（可空） */
  actions: ProcessTaskAction[];
}

/** 发布一帧时允许携带的字段（全部可选，只覆盖给出的） */
export interface ProcessTaskPatch {
  /** 任务标识；缺省时用 {@link publishProcessTask} 的第二参兜底 */
  taskId?: string;
  title?: string;
  operation?: string;
  phase?: string;
  currentStep?: string;
  progress?: number;
  /** 追加一行流水 */
  log?: string;
  /** 整段替换流水（发布方自己拼好了完整窗口时用） */
  logs?: string[];
  finished?: boolean;
  success?: boolean;
  message?: string;
}

/** 单任务流水上限，防止长任务把内存吃满 */
const MAX_LOGS = 800;

interface ProcessCenterState {
  tasks: ProcessTask[];
  dismissed: Set<string>;
  /** 宿主挂载计数；用 reactive 包一层，页面可响应式判断是否要回退自己的浮层 */
  host: { count: number };
}

function state(): ProcessCenterState {
  const g = globalThis as unknown as { __CHUA_PROCESS_CENTER__?: ProcessCenterState };
  if (!g.__CHUA_PROCESS_CENTER__) {
    g.__CHUA_PROCESS_CENTER__ = {
      tasks: reactive<ProcessTask[]>([]),
      dismissed: new Set<string>(),
      host: reactive({ count: 0 }),
    };
  }
  return g.__CHUA_PROCESS_CENTER__;
}

/** 全部任务（宿主与页面回退都从这里渲染） */
export function getProcessTasks(): ProcessTask[] {
  return state().tasks;
}

/**
 * 宿主是否已挂载全局浮层。
 *
 * <p>页面在宿主里不必自己再渲染一份浮层（会叠两个卡片）；宿主没装（例如裁剪过的应用）
 * 时页面回退到自己的 {@code ReProgressDialog}，功能不丢。</p>
 */
export function isProcessHostMounted(): boolean {
  return state().host.count > 0;
}

/** 宿主挂载 / 卸载时登记（组件 onMounted / onUnmounted 成对调用） */
export function markProcessHostMounted(mounted: boolean): void {
  const s = state();
  s.host.count = Math.max(0, s.host.count + (mounted ? 1 : -1));
}

/**
 * 发布一帧任务状态。
 *
 * @param patch 字段补丁
 * @param fallbackTaskId 补丁里没带 taskId 时使用的标识
 * @returns 任务对象；被用户关掉的 id 返回 undefined（不复活）
 */
export function publishProcessTask(patch: ProcessTaskPatch, fallbackTaskId?: string): ProcessTask | undefined {
  const taskId = patch.taskId || fallbackTaskId || "";
  if (!taskId) {
    return undefined;
  }
  const s = state();
  if (s.dismissed.has(taskId)) {
    return undefined;
  }
  let task = s.tasks.find(t => t.taskId === taskId);
  if (!task) {
    task = reactive<ProcessTask>({
      taskId,
      title: patch.title || taskId,
      operation: patch.operation || "task",
      phase: patch.phase || "RUNNING",
      currentStep: patch.currentStep || "准备中",
      progress: clampProgress(patch.progress),
      logs: [],
      finished: false,
      success: false,
      message: "",
      startedAt: Date.now(),
      actions: [],
    });
    s.tasks.push(task);
  }
  if (patch.title) {
    task.title = patch.title;
  }
  if (patch.operation) {
    task.operation = patch.operation;
  }
  if (patch.phase) {
    task.phase = patch.phase;
  }
  if (patch.currentStep) {
    task.currentStep = patch.currentStep;
  }
  if (typeof patch.progress === "number") {
    task.progress = clampProgress(patch.progress);
  }
  if (patch.logs) {
    task.logs.splice(0, task.logs.length, ...patch.logs.slice(-MAX_LOGS));
  } else if (patch.log) {
    task.logs.push(patch.log);
    if (task.logs.length > MAX_LOGS) {
      task.logs.splice(0, task.logs.length - MAX_LOGS);
    }
  }
  if (typeof patch.message === "string") {
    task.message = patch.message;
  }
  if (patch.finished) {
    task.finished = true;
    task.success = patch.success === true;
    if (task.success) {
      task.progress = 100;
    }
  } else if (typeof patch.success === "boolean") {
    task.success = patch.success;
  }
  return task;
}

/**
 * 结束任务（终态一帧写清，省掉发布方自己拼 finished/success/message）。
 *
 * @param taskId 任务标识
 * @param success 是否成功
 * @param message 结论 / 失败原因
 */
export function finishProcessTask(taskId: string, success: boolean, message = ""): ProcessTask | undefined {
  return publishProcessTask({ taskId, finished: true, success, message, progress: success ? 100 : undefined });
}

/**
 * 替换某任务的动作列表（重试/取消/查看目标等由发布方定义）。
 *
 * @param taskId 任务标识
 * @param actions 动作列表；空数组即清空
 */
export function setProcessTaskActions(taskId: string, actions: ProcessTaskAction[]): void {
  const task = getProcessTasks().find(t => t.taskId === taskId);
  if (task) {
    task.actions = actions;
  }
}

/** 移除任务（已结束或无需再看的任务） */
export function removeProcessTask(taskId: string): void {
  const s = state();
  const index = s.tasks.findIndex(t => t.taskId === taskId);
  if (index >= 0) {
    s.tasks.splice(index, 1);
  }
  s.dismissed.delete(taskId);
}

/**
 * 用户关掉浮层：移除并**记住**该 id，后续流继续投递也不会把它重新顶出来。
 *
 * @param taskId 任务标识
 */
export function dismissProcessTask(taskId: string): void {
  const s = state();
  const index = s.tasks.findIndex(t => t.taskId === taskId);
  if (index >= 0) {
    s.tasks.splice(index, 1);
  }
  if (taskId) {
    s.dismissed.add(taskId);
  }
}

/** 清掉某任务的忽略标记（同一 id 重新开跑时用） */
export function clearProcessTaskDismissed(taskId: string): void {
  state().dismissed.delete(taskId);
}

/** 进度夹到 0~100，避免后端算出 101 把轨道顶穿 */
function clampProgress(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round(value)));
}
