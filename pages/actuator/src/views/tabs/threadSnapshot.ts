/**
 * 线程快照纯逻辑：原始快照映射、行文案与两次快照对比。
 *
 * <p>页面只负责响应式状态与表格编排；这里不依赖 Vue，可独立单测。
 * 对比语义保持与拆分前一致：首帧只建基线，第二次成功快照起才出差异；
 * 失败清场后的空数据不参与对比（由页面在调用前拦截）。</p>
 *
 * @author CH
 * @since 4.0.0.52
 */

/** 表格行（完整栈与表格行同一引用，不额外发请求） */
export interface ThreadRow {
  name: string;
  state: string;
  daemon: boolean;
  blockedCount: number;
  blockedTime: number;
  waitedCount: number;
  waitedTime: number;
  top: string;
  stack: string[];
}

/** Actuator 原始线程结构（只取本页要用的字段） */
export interface RawThread {
  threadName?: string;
  threadState?: string;
  daemon?: boolean;
  blockedCount?: number;
  blockedTime?: number;
  waitedCount?: number;
  waitedTime?: number;
  stackTrace?: { className?: string; methodName?: string; fileName?: string; lineNumber?: number }[];
}

/** 一次对比结果 */
export interface ThreadDiff {
  /** 新出现的线程名 */
  added: string[];
  /** 已消失的线程数（只给计数，明细不挡筛选） */
  removedCount: number;
  /** 状态翻转的线程 */
  flipped: { name: string; from: string; to: string }[];
  /** 连续两次快照都处于 BLOCKED 的线程（锁等待 / 死锁前兆） */
  stillBlocked: string[];
}

/** 一帧栈的可读文本：`类.方法 (文件:行号)`，缺文件时只给行号 */
export function frameText(el: { className?: string; methodName?: string; fileName?: string; lineNumber?: number } | undefined): string {
  if (!el) return "";
  const cls = el.className ?? "";
  const method = el.methodName ? `.${el.methodName}` : "";
  const at = el.lineNumber != null ? `(${el.fileName ?? ""}${el.fileName ? ":" : ""}${el.lineNumber})` : "";
  return cls + method + (at ? ` ${at}` : "");
}

/** 原始快照 → 表格行（只做映射，不过滤）：状态 chips 的计数也来自这里 */
export function mapThreadRows(threads: readonly RawThread[] | undefined): ThreadRow[] {
  return (threads ?? []).map((thread) => {
    const stack = thread?.stackTrace ?? [];
    return {
      name: String(thread?.threadName ?? "-"),
      state: String(thread?.threadState ?? "-"),
      daemon: thread?.daemon === true,
      blockedCount: Number(thread?.blockedCount ?? 0),
      blockedTime: Number(thread?.blockedTime ?? 0),
      waitedCount: Number(thread?.waitedCount ?? 0),
      waitedTime: Number(thread?.waitedTime ?? 0),
      top: (stack[0]?.className ?? "") + (stack[0]?.methodName ? "." + stack[0].methodName : ""),
      stack: stack.map((el) => frameText(el)),
    };
  });
}

/**
 * 两次快照对比：新增 / 消失 / 状态翻转 / 持续阻塞。
 *
 * <p>基线为空数组时返回 {@code null}，表示首帧只建基线、不出差异。</p>
 */
export function diffThreadSnapshots(previous: readonly ThreadRow[], current: readonly ThreadRow[]): ThreadDiff | null {
  if (!previous.length) return null;
  const prev = new Map(previous.map((row) => [row.name, row]));
  const curr = new Map(current.map((row) => [row.name, row]));
  const added = current.filter((row) => !prev.has(row.name)).map((row) => row.name);
  let removedCount = 0;
  const flipped: ThreadDiff["flipped"] = [];
  const stillBlocked: string[] = [];
  prev.forEach((oldRow, name) => {
    const newRow = curr.get(name);
    if (!newRow) {
      removedCount += 1;
      return;
    }
    if (oldRow.state !== newRow.state) flipped.push({ name, from: oldRow.state, to: newRow.state });
    if (oldRow.state === "BLOCKED" && newRow.state === "BLOCKED") stillBlocked.push(name);
  });
  return { added, removedCount, flipped, stillBlocked };
}

/** 差异集合（行内标签查表用） */
export function diffSetsOf(diff: ThreadDiff | null): { added: Set<string>; flipped: Set<string>; blocked: Set<string> } {
  return {
    added: new Set(diff?.added ?? []),
    flipped: new Set(diff?.flipped.map((item) => item.name) ?? []),
    blocked: new Set(diff?.stillBlocked ?? []),
  };
}

/** 行内差异标签类型（空串 = 无） */
export function rowDiffTagOf(name: string, sets: { added: Set<string>; flipped: Set<string>; blocked: Set<string> }): string {
  if (sets.added.has(name)) return "added";
  if (sets.flipped.has(name)) return "flipped";
  if (sets.blocked.has(name)) return "blocked";
  return "";
}

/** 行内差异标签文案 */
export function rowDiffTagTextOf(name: string, sets: { added: Set<string>; flipped: Set<string>; blocked: Set<string> }): string {
  const tag = rowDiffTagOf(name, sets);
  if (tag === "added") return "新增";
  if (tag === "flipped") return "状态翻转";
  if (tag === "blocked") return "持续阻塞";
  return "";
}

/** 线程状态 → 标签配色 */
export function threadStateType(state: string): "success" | "warning" | "danger" | "info" {
  if (state === "RUNNABLE") return "success";
  if (state === "BLOCKED") return "danger";
  if (state === "WAITING" || state === "TIMED_WAITING") return "warning";
  return "info";
}

/** 状态列：宽 row → 字符串状态再取配色 */
export function threadStateTypeOfRow(row: Record<string, unknown>): "success" | "warning" | "danger" | "info" {
  return threadStateType(String(row.state ?? "-"));
}

/** 阻塞列：`N次/Mms` 文案（表格宽行与抽屉行共用） */
export function blockedText(row: Record<string, unknown> | ThreadRow): string {
  const count = Number(row.blockedCount ?? 0);
  return count ? `${count}次/${Number(row.blockedTime ?? 0)}ms` : "-";
}

/** 等待列：`N次/Mms` 文案（表格宽行与抽屉行共用） */
export function waitedText(row: Record<string, unknown> | ThreadRow): string {
  const count = Number(row.waitedCount ?? 0);
  return count ? `${count}次/${Number(row.waitedTime ?? 0)}ms` : "-";
}
