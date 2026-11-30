/**
 * 协同文档的共享自动保存。
 *
 * <p><b>为什么单独抽出来</b>：excel / word（office-engine）与 text（textarea）
 * 三套编辑器的「什么时候存、存失败怎么办、保存期间又改了怎么办」完全一样，
 * 之前各自在组件里写了一份，两边的脏标记语义已经开始分叉（text 版在请求成功后
 * 无条件清脏，保存期间的新输入会被吞掉）。这里只保留一份调度与状态机，
 * 具体「怎么把文档变成快照并发给后端」由各编辑器通过 {@link CollabAutosaveOptions.save}
 * 注入。</p>
 *
 * <p><b>编辑器无关</b>：本 composable 不认识任何引擎 API，也不碰 DOM。将来接入
 * MROffice（.mrdoc/.mrsheet）时只需实现同样的 {@code save(ctx)}，其余逻辑零改动。</p>
 *
 * <p><b>状态机</b>：saved → dirty（首次编辑）→ saving（真正发请求）→ saved / dirty。
 * 保存失败或版本冲突进 conflict 并<b>暂停自动重试</b>（不断重发只会一直撞版本），
 * 由用户手动刷新解锁（刷新会拉到服务端最新版并调用 {@link UseCollabAutosave.reset}）。</p>
 *
 * <p><b>序号确认</b>：每次编辑自增 {@code seq}。保存开始时记下当时的 seq，
 * 请求成功后只有「当前 seq ≤ 已覆盖 seq」才清脏 —— 保存期间用户又敲了字，
 * 这一版就落后了，必须补排一次，否则那几笔改动再也不会被写上去。</p>
 */

import { computed, ref, type ComputedRef, type Ref } from "vue";
import { nextAutoSaveDelay, shouldPollCollab } from "../utils/collabAutosave";

/** 保存状态：已同步 / 有未保存改动 / 保存中 / 冲突 */
export type CollabSaveState = "saved" | "dirty" | "saving" | "conflict";

/** 一次保存的上下文 */
export interface CollabSaveContext {
  /** 本次保存开始时的编辑序号（失败时可用于诊断） */
  seqAtStart: number;
  /** 是否由自动保存触发（false = 用户主动点保存 / 卸载补存） */
  auto: boolean;
}

/** 自动保存选项 */
export interface CollabAutosaveOptions {
  /**
   * 真正执行一次保存。
   *
   * <p>成功返回即视为已写入；抛错视为失败或版本冲突，状态转 conflict 并暂停重试。
   * 编辑器需要在此函数内完成「取当前文档字节 → 调保存接口 → 更新版本号」。</p>
   *
   * <p>返回 {@code false} 表示<b>本次没有真正写入</b>（例如协同批次还没定序、
   * 稍后再存更安全）：控制器会保持脏标记并补排一次，不当作失败也不清脏。</p>
   */
  save: (ctx: CollabSaveContext) => Promise<void | boolean>;
  /** 只读模式判定（只读时不标脏、不自动保存） */
  isReadonly?: () => boolean;
  /** 「已同步」状态要展示的文案（默认「已同步」），通常带上版本号 */
  savedText?: () => string;
  /** 空闲延迟（毫秒），默认取 {@link COLLAB_AUTOSAVE_DELAY_MS} */
  delayMs?: number;
  /** 连续编辑时的最长等待（毫秒），默认取 {@link COLLAB_AUTOSAVE_MAX_WAIT_MS} */
  maxWaitMs?: number;
  /** 「保存期间又有新编辑」时的补排延迟（毫秒），默认 {@link COLLAB_AUTOSAVE_MIN_DELAY_MS} */
  retryDelayMs?: number;
  /** 保存结束（成功或失败）后回调，用于在编辑器侧收尾（如重绘引擎状态） */
  onSettled?: (state: CollabSaveState) => void;
}

/** {@link useCollabAutosave} 的返回值 */
export interface UseCollabAutosave {
  /** 是否有未保存改动（响应式，供轮询门禁与 UI 使用） */
  dirty: Ref<boolean>;
  /** 是否正在保存 */
  saving: Ref<boolean>;
  /** 当前保存状态 */
  state: Ref<CollabSaveState>;
  /** 状态文案（直接绑定到 UI） */
  statusText: ComputedRef<string>;
  /** 当前编辑序号 */
  seq: Ref<number>;
  /** 标脏并安排一次自动保存 */
  markDirty: () => void;
  /** 确认「已覆盖到 seq」：只有当前序号不超过它才清脏，否则补排一次 */
  confirmSaved: (seq: number) => void;
  /** 安排一次延迟保存（不传延时按空闲 + 最长等待算） */
  schedule: (delay?: number) => void;
  /** 立即保存；auto = true 时无脏改动直接返回 */
  saveNow: (auto?: boolean) => Promise<void>;
  /** 卸载前补存（会等待请求完成，失败静默） */
  flushOnUnmount: () => Promise<void>;
  /** 重置脏标记与序号（拉取了新版本 / 用户放弃本地改动后调用） */
  reset: () => void;
  /** 停止一切定时器（卸载时调用，之后不再自动保存） */
  stop: () => void;
  /** 轮询门禁：页面可见、不在保存、没有未保存改动 */
  canPoll: (visible: boolean) => boolean;
}

/**
 * 创建一份协同自动保存控制器。
 *
 * @param options 保存实现与节流参数
 * @returns 控制器句柄
 */
export function useCollabAutosave(options: CollabAutosaveOptions): UseCollabAutosave {
  const delayMs = options.delayMs;
  const maxWaitMs = options.maxWaitMs;
  const retryDelayMs = options.retryDelayMs ?? 200;

  const dirty = ref(false);
  const saving = ref(false);
  const state = ref<CollabSaveState>("saved");
  const seq = ref(0);

  /** 已成功写入服务端的编辑序号（单调递增） */
  let savedSeq = 0;
  /** 本轮「首次变脏」的时刻：自动保存最长等待以它为起点 */
  let dirtySince = 0;
  /** 自动保存定时器 */
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** 已停止（组件卸载） */
  let stopped = false;
  /** 保存期间又被要求保存：结束后补一次 */
  let pendingAgain = false;

  const statusText = computed(() => {
    switch (state.value) {
      case "saving":
        return "保存中…";
      case "dirty":
        return "有未保存改动";
      case "conflict":
        return "保存冲突，请刷新";
      default:
        return options.savedText?.() ?? "已同步";
    }
  });

  function isReadonly(): boolean {
    return options.isReadonly?.() === true;
  }

  function cancelTimer(): void {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }

  /** 安排一次自动保存（连续编辑不断顺延，最长 maxWaitMs 强制写一次） */
  function schedule(delay?: number): void {
    if (stopped || isReadonly() || state.value === "conflict") return;
    cancelTimer();
    timer = setTimeout(() => {
      timer = null;
      // 自动保存失败已转 conflict，不再往上抛（这里没有调用方能接住）
      void saveNow(true).catch(() => undefined);
    }, delay ?? nextAutoSaveDelay(dirtySince, Date.now(), delayMs, maxWaitMs));
  }

  function markDirty(): void {
    if (stopped || isReadonly()) return;
    const now = Date.now();
    seq.value += 1;
    if (!dirty.value) {
      dirty.value = true;
      dirtySince = now;
    }
    if (state.value !== "saving" && state.value !== "conflict") {
      state.value = "dirty";
    }
    schedule();
  }

  function confirmSaved(savedTo: number): void {
    if (savedTo > savedSeq) savedSeq = savedTo;
    if (seq.value <= savedSeq) {
      dirty.value = false;
      dirtySince = 0;
      if (state.value !== "conflict") state.value = "saved";
      return;
    }
    // 保存期间又改了：这一版已落后，保持脏并补排一次
    dirty.value = true;
    if (state.value === "saving") state.value = "dirty";
    schedule(retryDelayMs);
  }

  /** 真正执行一次保存（不做「已卸载/只读」门禁，卸载补存要用） */
  async function runSave(auto: boolean): Promise<void> {
    if (auto && !dirty.value) return;
    if (saving.value) {
      // 已有一次保存在飞：等它结束后补一次，别把这次改动漏掉
      pendingAgain = true;
      return;
    }
    cancelTimer();
    const seqAtStart = seq.value;
    saving.value = true;
    state.value = "saving";
    try {
      const written = await options.save({ seqAtStart, auto });
      if (written === false) {
        // 本次没有真正写入（协同批次未定序等）：保持脏并补排一次，不算失败
        dirty.value = true;
        if (state.value === "saving") state.value = "dirty";
        schedule(retryDelayMs);
        return;
      }
      confirmSaved(seqAtStart);
    } catch (e) {
      state.value = "conflict";
      throw e;
    } finally {
      saving.value = false;
      options.onSettled?.(state.value);
      if (pendingAgain) {
        pendingAgain = false;
        if (dirty.value) schedule(retryDelayMs);
      }
    }
  }

  /** 立即保存；auto = true 时无脏改动直接返回，失败向上抛（用户手动保存要能看到） */
  async function saveNow(auto = false): Promise<void> {
    if (stopped || isReadonly()) return;
    await runSave(auto);
  }

  async function flushOnUnmount(): Promise<void> {
    stop();
    if (isReadonly() || !dirty.value) return;
    try {
      // 已 stop（定时器全清），这里只能直接跑一次保存，不能再走 saveNow 的门禁
      await runSave(false);
    } catch {
      // 组件已不可见，补存失败也无处提示，静默放弃
    }
  }

  function reset(): void {
    cancelTimer();
    dirty.value = false;
    dirtySince = 0;
    seq.value = 0;
    savedSeq = 0;
    pendingAgain = false;
    state.value = "saved";
  }

  function stop(): void {
    stopped = true;
    cancelTimer();
  }

  function canPoll(visible: boolean): boolean {
    return shouldPollCollab(visible, saving.value, dirty.value);
  }

  return {
    dirty,
    saving,
    state,
    statusText,
    seq,
    markDirty,
    confirmSaved,
    schedule,
    saveNow,
    flushOnUnmount,
    reset,
    stop,
    canPoll,
  };
}
