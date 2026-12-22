/**
 * 服务编排的实时进度动画引擎（星轨 / 蓝图两种布局共用）。
 *
 * 数据全部来自真实运行态：
 *  - 实时帧（SSE `/v2/datalake/stream` / Socket / `/metrics` 兜底）经 `ingest()` 进入；
 *  - 相邻两帧的计数增量（received / delivered / failed / dropped / eventTotal）驱动一轮「经过」动画；
 *  - 节点状态优先级：失败（红）> 有异常（黄）> 进行中（橙）/ 已经过（绿）。
 *
 * 失败与异常只落在有真实依据的节点上，不随机编造：
 *  - 采集器：`runtime.collectors[i].running === false` → 失败；其 `status.failed/failureCount`、
 *    `status.dropped/skippedCount` 累计 > 0 或 `status.queueDepth` 高水位 → 有异常；
 *    本帧失败/丢弃增量精确落到对应采集器（找不到逐采集器明细时才回落到全部采集器）；
 *    服务 `degraded` 且无法逐项定位时，同样回落到采集器；
 *  - 处理节点：`/v2/datalake/stages` 返回 `available === false`（如未装配 ChatClient 的 ai 段）→ 有异常；
 *  - Sink：未注册/未启用 → 有异常；
 *  - 订阅客户端：已禁用 → 有异常；
 *  - 其余健康节点在本轮「经过」时先橙（进行中）后绿（已经过）。
 */
import { computed, onScopeDispose, ref, type ComputedRef, type Ref } from "vue";
import type { DatalakeStage, DlServiceRuntime } from "../types/datalake";
import type { StageItem, StageModel, StageNodeState, StageNodeStates } from "../utils/flowStage";

export type FlowProgressPhase = "idle" | "sweeping" | "hold";
export type FlowProgressTone = "idle" | "running" | "passed" | "failed" | "warn";

export interface FlowProgressInfo {
  phase: FlowProgressPhase;
  /** 当前步（1 起；idle 时为 0） */
  sweepIndex: number;
  total: number;
  percent: number;
  currentId: string | null;
  currentLabel: string;
  passed: number;
  failed: number;
  warn: number;
  cycle: number;
  message: string;
  tone: FlowProgressTone;
  running: boolean;
}

export interface FlowProgressHandle {
  states: ComputedRef<StageNodeStates>;
  info: ComputedRef<FlowProgressInfo>;
  ingest: (next: DlServiceRuntime | null | undefined) => void;
  reset: () => void;
}

/** 单节点推进节奏 / 完成保持时长 */
const STEP_MS = 640;
const HOLD_MS = 1600;
/** 队列高水位阈值（后端队列容量口径 16 格） */
const QUEUE_WARN = 12;

type RuntimeCollector = NonNullable<DlServiceRuntime["collectors"]>[number];

interface TriggerSignal {
  failed: string[];
  warn: string[];
}

interface SweepState {
  index: number;
  total: number;
  failedNow: string[];
  warnNow: string[];
  hold: boolean;
  cycle: number;
}

function readStatusNumber(status: Record<string, unknown> | undefined, keys: string[]): number {
  if (!status) return 0;
  for (const key of keys) {
    const value = status[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  }
  return 0;
}

interface CollectorSig {
  running: boolean;
  failed: number;
  dropped: number;
  queueDepth: number;
}

function collectorSig(row: RuntimeCollector | undefined): CollectorSig {
  const status = row?.status as Record<string, unknown> | undefined;
  return {
    running: row?.running !== false,
    failed: readStatusNumber(status, ["failed", "failureCount"]),
    dropped: readStatusNumber(status, ["dropped", "skippedCount"]),
    queueDepth: readStatusNumber(status, ["queueDepth"]),
  };
}

function nonNegative(value: number): number {
  return value > 0 ? value : 0;
}

function uniq(list: string[]): string[] {
  return [...new Set(list.filter(Boolean))];
}

/**
 * 创建实时进度引擎。
 *
 * @param model        舞台模型（真实服务 + 管线 DSL + Sink + 订阅）
 * @param stageCatalog `/v2/datalake/stages` 返回的 SPI 注册表（用于判断实现可用性）
 */
export function useFlowProgress(
  model: Ref<StageModel>,
  stageCatalog: Ref<DatalakeStage[]>,
): FlowProgressHandle {
  const latest = ref<DlServiceRuntime | null>(null);
  const sweep = ref<SweepState | null>(null);
  let previous: DlServiceRuntime | null = null;
  let pending: TriggerSignal | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cycleSeq = 0;

  const pathNodes = computed<StageItem[]>(() => {
    const m = model.value;
    return [...m.collectors, ...m.stageItems, ...m.sinks, ...m.subscribers].filter((item) => !item.placeholder);
  });

  const stageMeta = computed(() => {
    const map = new Map<string, boolean | undefined>();
    for (const row of stageCatalog.value ?? []) {
      if (row.stage && row.type) map.set(`${row.stage}:${row.type}`, row.available);
    }
    return map;
  });

  /** 不随扫描进度消失的真实健康/异常状态 */
  const baseStates = computed<StageNodeStates>(() => {
    const out: StageNodeStates = {};
    const rt = latest.value;
    if (!rt) return out;
    const m = model.value;
    const running = Boolean(rt.running);
    const rows = rt.collectors ?? [];
    m.collectors.forEach((item, index) => {
      if (item.placeholder) return;
      const row = rows[index];
      if (!row) return;
      const sig = collectorSig(row);
      if (running && !sig.running) {
        out[item.id] = "failed";
        return;
      }
      if (sig.failed > 0 || sig.dropped > 0 || sig.queueDepth >= QUEUE_WARN) {
        out[item.id] = "warn";
      }
    });
    for (const item of m.stageItems) {
      if (item.placeholder || !item.stage) continue;
      const available = stageMeta.value.get(`${item.stage}:${item.label}`);
      if (available === false) out[item.id] = "warn";
    }
    for (const item of m.sinks) {
      if (!item.placeholder && !item.enabled) out[item.id] = "warn";
    }
    for (const item of m.subscribers) {
      if (!item.placeholder && !item.enabled) out[item.id] = "warn";
    }
    return out;
  });

  const states = computed<StageNodeStates>(() => {
    const out: StageNodeStates = { ...baseStates.value };
    const sw = sweep.value;
    if (!sw) return out;
    for (const id of sw.failedNow) out[id] = "failed";
    for (const id of sw.warnNow) {
      if (out[id] !== "failed") out[id] = "warn";
    }
    const path = pathNodes.value;
    if (sw.hold) {
      path.forEach((node) => {
        if (!out[node.id]) out[node.id] = "passed";
      });
    } else {
      const current = Math.min(sw.index, Math.max(0, path.length - 1));
      path.forEach((node, index) => {
        if (out[node.id]) return;
        if (index < current) out[node.id] = "passed";
        else if (index === current) out[node.id] = "active";
      });
    }
    return out;
  });

  const info = computed<FlowProgressInfo>(() => {
    const rt = latest.value;
    const sw = sweep.value;
    const path = pathNodes.value;
    const total = path.length;
    const running = Boolean(rt?.running);
    const snapshot = states.value;
    const counts = { passed: 0, failed: 0, warn: 0 };
    for (const node of path) {
      const s = snapshot[node.id];
      if (s === "passed") counts.passed += 1;
      else if (s === "failed") counts.failed += 1;
      else if (s === "warn") counts.warn += 1;
    }
    if (sw) {
      if (sw.hold) {
        const tone: FlowProgressTone = counts.failed > 0 ? "failed" : counts.warn > 0 ? "warn" : "passed";
        const message = counts.failed > 0
          ? `本轮失败 · ${counts.failed} 个节点`
          : counts.warn > 0
            ? `本轮完成 · ${counts.warn} 个节点异常`
            : `本轮经过 · ${total} 个节点`;
        return {
          phase: "hold", sweepIndex: total, total, percent: 100, currentId: null, currentLabel: "",
          passed: counts.passed, failed: counts.failed, warn: counts.warn, cycle: sw.cycle, message, tone, running,
        };
      }
      const index = Math.min(sw.index, Math.max(0, total - 1));
      const node = path[index];
      const state = node ? snapshot[node.id] : undefined;
      const tone: FlowProgressTone = state === "failed" ? "failed" : state === "warn" ? "warn" : "running";
      const message = node
        ? state === "failed"
          ? `失败 · ${node.label}`
          : state === "warn"
            ? `有异常 · ${node.label}`
            : `正在经过 · ${node.label}`
        : "等待节点";
      return {
        phase: "sweeping", sweepIndex: index + 1, total, percent: total > 0 ? Math.round(((index + 1) / total) * 100) : 0,
        currentId: node?.id ?? null, currentLabel: node?.label ?? "",
        passed: counts.passed, failed: counts.failed, warn: counts.warn, cycle: sw.cycle, message, tone, running,
      };
    }
    const message = !running ? "服务已停止 · 无实时流量" : "运行中 · 等待新流量";
    return {
      phase: "idle", sweepIndex: 0, total, percent: 0, currentId: null, currentLabel: "",
      passed: counts.passed, failed: counts.failed, warn: counts.warn, cycle: cycleSeq, message, tone: "idle", running,
    };
  });

  function clearTimer(): void {
    if (timer) {
      clearTimeout(timer);
      timer = undefined;
    }
  }

  function clearSweep(): void {
    clearTimer();
    sweep.value = null;
    pending = null;
  }

  function schedule(ms: number): void {
    clearTimer();
    timer = setTimeout(tick, ms);
  }

  function tick(): void {
    const sw = sweep.value;
    if (!sw) return;
    const path = pathNodes.value;
    if (!path.length) {
      clearSweep();
      return;
    }
    if (sw.hold) {
      sweep.value = null;
      if (pending) {
        const next = pending;
        pending = null;
        startSweep(next);
      }
      return;
    }
    if (sw.index < path.length - 1) {
      sweep.value = { ...sw, index: sw.index + 1 };
      schedule(STEP_MS);
      return;
    }
    sweep.value = { ...sw, hold: true };
    schedule(HOLD_MS);
  }

  function startSweep(signal: TriggerSignal): void {
    const total = pathNodes.value.length;
    if (!total) return;
    clearTimer();
    cycleSeq += 1;
    console.debug("[progress] startSweep", cycleSeq, "failedNow", signal.failed.join(","), "warnNow", signal.warn.join(","));
    sweep.value = {
      index: 0,
      total,
      failedNow: uniq(signal.failed),
      warnNow: uniq(signal.warn),
      hold: false,
      cycle: cycleSeq,
    };
    schedule(STEP_MS);
  }

  function trigger(signal: TriggerSignal): void {
    const sw = sweep.value;
    if (!sw || sw.hold) {
      startSweep(signal);
      return;
    }
    // 扫描进行中又来新帧：合并成下一轮（失败/异常信号不丢）
    pending = pending
      ? { failed: uniq([...pending.failed, ...signal.failed]), warn: uniq([...pending.warn, ...signal.warn]) }
      : { failed: [...signal.failed], warn: [...signal.warn] };
  }

  function buildSignal(before: DlServiceRuntime, next: DlServiceRuntime): { signal: TriggerSignal; traffic: boolean } {
    const m = model.value;
    const collectors = m.collectors.filter((item) => !item.placeholder);
    const dFailed = nonNegative((next.failed ?? 0) - (before.failed ?? 0));
    const dDropped = nonNegative((next.dropped ?? 0) - (before.dropped ?? 0));
    const dReceived = nonNegative((next.received ?? 0) - (before.received ?? 0));
    const dDelivered = nonNegative((next.delivered ?? 0) - (before.delivered ?? 0));
    const dEventTotal = nonNegative((next.eventTotal ?? 0) - (before.eventTotal ?? 0));
    const lastEventBump = (next.lastEventAt ?? 0) > (before.lastEventAt ?? 0);
    const traffic = dFailed + dDropped + dReceived + dDelivered + dEventTotal > 0 || lastEventBump;

    const beforeRows = before.collectors ?? [];
    const nextRows = next.collectors ?? [];
    const failedIndexes: number[] = [];
    const warnIndexes: number[] = [];
    const count = Math.max(beforeRows.length, nextRows.length);
    for (let i = 0; i < count; i += 1) {
      const prevSig = collectorSig(beforeRows[i]);
      const nextSig = collectorSig(nextRows[i]);
      if (nextSig.failed > prevSig.failed || (i >= beforeRows.length && nextSig.failed > 0)) failedIndexes.push(i);
      if (nextSig.dropped > prevSig.dropped || (i >= beforeRows.length && nextSig.dropped > 0) || nextSig.queueDepth >= QUEUE_WARN) warnIndexes.push(i);
    }
    const failed = failedIndexes.map((i) => collectors[i]?.id ?? "").filter(Boolean);
    const warn = warnIndexes.map((i) => collectors[i]?.id ?? "").filter(Boolean);
    // 聚合失败/丢弃有增量、但逐采集器明细缺失（旧采集器只报总数）时，归到全部采集器，不丢信号
    if (dFailed > 0 && failed.length === 0) failed.push(...collectors.map((item) => item.id));
    if (dDropped > 0 && warn.length === 0) warn.push(...collectors.map((item) => item.id));
    return { signal: { failed: uniq(failed), warn: uniq(warn) }, traffic };
  }

  function countersReset(before: DlServiceRuntime, next: DlServiceRuntime): boolean {
    return (next.received ?? 0) < (before.received ?? 0)
      || (next.delivered ?? 0) < (before.delivered ?? 0)
      || (next.failed ?? 0) < (before.failed ?? 0)
      || (next.dropped ?? 0) < (before.dropped ?? 0)
      || (next.eventTotal ?? 0) < (before.eventTotal ?? 0);
  }

  function ingest(next: DlServiceRuntime | null | undefined): void {
    if (!next) {
      previous = null;
      latest.value = null;
      clearSweep();
      return;
    }
    latest.value = next;
    if (!next.running) {
      previous = next;
      clearSweep();
      return;
    }
    const before = previous;
    previous = next;
    if (!before) {
      // 首帧：有历史计数或队列积压时先跑一轮，避免静默页面没有任何进度反馈
      const activity = (next.received ?? 0) + (next.delivered ?? 0) + (next.failed ?? 0) + (next.dropped ?? 0) + (next.queueDepth ?? 0);
      if (activity > 0) startSweep({ failed: [], warn: [] });
      return;
    }
    if (countersReset(before, next)) { console.debug("[progress] reset", before.failed, next.failed); return; }
    const { signal, traffic } = buildSignal(before, next);
    console.debug("[progress] ingest", before.failed, "->", next.failed, "traffic", traffic, "failed", signal.failed.join(","), "warn", signal.warn.join(","), "running", Boolean(sweep.value), "hold", Boolean(sweep.value?.hold));
    if (traffic) trigger(signal);
  }

  function reset(): void {
    previous = null;
    latest.value = null;
    clearSweep();
    cycleSeq = 0;
  }

  onScopeDispose(clearTimer);

  return { states, info, ingest, reset };
}
