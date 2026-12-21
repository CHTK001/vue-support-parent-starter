<script setup lang="ts">
/**
 * ReLayoutMapCode —— 编辑区（行号 + 代码 + 右侧缩略图）。
 *
 * <p>复刻 Winc 编辑区几何：代码 12px、行高 18（`ViewFonts` 同比）、行号栏普通行次要灰、
 * 当前行行号更亮；当前行只留极淡底（对齐 `current_line`），没有左竖条。缩进参考线按
 * 每级一条竖线绘制（Winc `draw_tree_indent_guides` 同口径）。</p>
 *
 * <p>语法着色：宿主传 `segments` 时逐段上色；未传时走注入的 `highlighter` 提供者
 * （见 `./highlight.ts` 的内置轻量提供者）。组件只消费分段结果，规则由提供者实现。
 * 颜色一律走 `--ws-syntax-*` 令牌，明暗主题自动跟随。</p>
 *
 * <p>右侧缩略图按分段词元真投影：每行在缩略图里占固定行高，词元按原文字符数比例
 * 画成色段、按缩进右移；可见行窗口用半透明框标出，拖动/点击即滚动。</p>
 *
 * <p>选区：点击选行、Shift+点击扩展、方向键移动、Shift+方向扩展选区；选区底色走
 * `--ws-selected`，失焦时降为 `--ws-selected-unfocused`。可编辑模式为只读以外的
 * 文本域式编辑：宿主传 `editable` 时键盘直写并通过 `input` 回传全文行数组，
 * 光标以单字符竖线绘制在当前列。</p>
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { builtinHighlightProvider } from "./highlight";
import type { ReLayoutCodeLine, ReLayoutCodeSelection, ReLayoutHighlightProvider, ReLayoutMapLine, ReLayoutToken, ReLayoutTokenKind } from "./types";

defineOptions({ name: "ReLayoutMapCode", inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    /** 代码行（字符串或分段行） */
    lines?: (string | ReLayoutCodeLine)[];
    /** 当前行（1 起，v-model:activeLine） */
    activeLine?: number;
    /** 当前列（1 起，v-model:activeColumn）；未传时点击行首 */
    activeColumn?: number;
    /** 是否显示行号 */
    showLineNumbers?: boolean;
    /** 是否显示右侧缩略图 */
    minimap?: boolean;
    /** 缩略图宽度（px） */
    minimapWidth?: number;
    /** 每行在缩略图里的高度（px），Winc 为 2 */
    minimapRowHeight?: number;
    /** 代码字体大小（px），Winc 默认 12 */
    fontSize?: number;
    /** 行高（px），Winc 默认 18（12 × 20/13 取整） */
    lineHeight?: number;
    /** 语言名（透传给高亮提供者）；未传提供者时内置轻量词法按语言分词 */
    language?: string;
    /** 高亮提供者（插件）；未传用内置轻量提供者。组件只消费其分段结果。 */
    highlighter?: ReLayoutHighlightProvider;
    /** 是否可编辑（键盘直写，input 回传全文） */
    editable?: boolean;
    /** 是否启用行窗口化渲染；行数较少时自动全量渲染 */
    virtualize?: boolean;
    /** 窗口化时视口外多渲染的行数 */
    virtualOverscan?: number;
  }>(),
  {
    lines: () => [],
    activeLine: 1,
    activeColumn: 1,
    showLineNumbers: true,
    minimap: true,
    minimapWidth: 56,
    minimapRowHeight: 2,
    fontSize: 12,
    lineHeight: 18,
    language: "java",
    editable: false,
    virtualize: true,
    virtualOverscan: 12,
  },
);

const emit = defineEmits<{
  (e: "update:activeLine", line: number): void;
  (e: "update:activeColumn", column: number): void;
  (e: "select-line", line: number, column: number): void;
  (e: "selection-change", selection: ReLayoutCodeSelection): void;
  (e: "scroll", payload: { top: number; firstLine: number }): void;
  (e: "input", lines: string[]): void;
  /** 代码区右键：给出命中的行列与指针坐标，菜单由宿主渲染 */
  (e: "contextmenu", payload: { line: number; column: number; x: number; y: number }): void;
}>();

function normalize(line: string | ReLayoutCodeLine): ReLayoutCodeLine {
  return typeof line === "string" ? { text: line } : line;
}

const rows = computed(() => props.lines.map(normalize));

/** 每行最终分段：宿主 segments 优先，否则走高亮提供者（块注释跨行状态由提供者负责） */
const asyncTokens = ref<ReLayoutToken[][] | null>(null);
let asyncSeq = 0;

watch(
  () => [props.lines, props.language, props.highlighter] as const,
  () => {
    const provider = props.highlighter;
    if (!provider?.tokenizeLinesAsync || !props.language) { asyncTokens.value = null; return; }
    const texts = (props.lines ?? []).map((line) => (typeof line === "string" ? line : line.text));
    const seq = ++asyncSeq;
    provider.tokenizeLinesAsync([...texts], props.language).then((res) => {
      if (seq === asyncSeq) asyncTokens.value = res;
    }).catch(() => { if (seq === asyncSeq) asyncTokens.value = null; });
  },
  { deep: true, immediate: true },
);

const rowTokens = computed<ReLayoutToken[][]>(() => {
  const texts = rows.value.map((row) => row.text);
  const provider = props.highlighter ?? builtinHighlightProvider;
  const asyncRes = asyncTokens.value && asyncTokens.value.length === texts.length ? asyncTokens.value : null;
  if (asyncRes) return rows.value.map((row, index) => row.segments?.length ? row.segments : asyncRes[index]!);
  const auto = props.language ? provider.tokenizeLines(texts, props.language) : texts.map((text) => [[text || " ", "text"] as ReLayoutToken]);
  return rows.value.map((row, index) => row.segments?.length ? row.segments : auto[index]!);
});

/* ---------- 编辑区内查找（Ctrl/Cmd+F）与同词/括号高亮 ---------- */

const findOpen = ref(false);
const findQuery = ref("");
const findMatchIndex = ref(-1);
const findInputEl = ref<HTMLInputElement | null>(null);

interface FindMatch { line: number; column: number; length: number }

const findMatches = computed<FindMatch[]>(() => {
  const q = findQuery.value;
  if (!q) return [];
  const out: FindMatch[] = [];
  rows.value.forEach((row, li) => {
    let from = 0;
    for (;;) {
      const at = row.text.indexOf(q, from);
      if (at < 0) break;
      out.push({ line: li + 1, column: at + 1, length: q.length });
      from = at + Math.max(1, q.length);
    }
  });
  return out;
});

const findStatusText = computed(() => {
  if (!findQuery.value) return "";
  if (!findMatches.value.length) return "无结果";
  const idx = findMatchIndex.value >= 0 ? findMatchIndex.value + 1 : 1;
  return `${idx}/${findMatches.value.length}`;
});

function goFindMatch(delta: number): void {
  const list = findMatches.value;
  if (!list.length) return;
  const next = ((findMatchIndex.value + delta) % list.length + list.length) % list.length;
  findMatchIndex.value = next;
  const m = list[next]!;
  setCursor(m.line, m.column);
}

/**
 * 输入查找词：立即选中第一个命中并把光标移过去（VS Code 口径）。
 *
 * <p>之前的实现把索引重置成 -1，而状态行在 -1 时显示「1/N」，于是第一次点「下一个匹配」
 * 只是落到第 1 个命中、界面不变，用户读成「下一个没用」；Enter 同理。</p>
 */
function onFindInput(): void {
  const list = findMatches.value;
  if (!list.length) {
    findMatchIndex.value = -1;
    return;
  }
  findMatchIndex.value = 0;
  const m = list[0]!;
  setCursor(m.line, m.column);
}

function openFind(): void {
  findOpen.value = true;
  const sel = selectionText();
  if (sel && !findQuery.value) findQuery.value = sel;
  nextTick(() => { findInputEl.value?.focus(); findInputEl.value?.select(); });
}

function closeFind(): void {
  findOpen.value = false;
}

// 宿主的右键菜单/快捷键要能程序化打开查找条（编辑器菜单「查找」）
defineExpose({ openFind, closeFind });

function selectionText(): string {
  const sel = selection.value as ReLayoutCodeSelection & { startLine: number; startColumn: number; endLine: number; endColumn: number };
  if (sel.startLine === sel.endLine) return (rows.value[sel.startLine - 1]?.text ?? "").slice(sel.startColumn - 1, sel.endColumn - 1);
  const first = (rows.value[sel.startLine - 1]?.text ?? "").slice(sel.startColumn - 1);
  const last = (rows.value[sel.endLine - 1]?.text ?? "").slice(0, sel.endColumn - 1);
  const mid = rows.value.slice(sel.startLine, sel.endLine - 1).map((r) => r.text);
  return [first, ...mid, last].join("\n");
}

/** 光标处词（同词高亮）：标识符词元 */
const wordAtCursor = computed(() => {
  const text = rows.value[props.activeLine - 1]?.text ?? "";
  const col0 = Math.max(0, props.activeColumn - 1);
  const isWord = (c: string) => /[A-Za-z0-9_$]/.test(c);
  if (col0 >= text.length || !isWord(text[col0] ?? "")) return "";
  let s = col0; while (s > 0 && isWord(text[s - 1]!)) s -= 1;
  let e = col0; while (e < text.length && isWord(text[e]!)) e += 1;
  const w = text.slice(s, e);
  return w.length >= 2 ? w : "";
});

/** 括号配对：光标在括号上或紧挨括号时算出配对落点 */
const bracketPair = computed(() => {
  const text = rows.value[props.activeLine - 1]?.text ?? "";
  const col0 = props.activeColumn - 1;
  const opens: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
  const closes: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
  const pick = (idx: number) => {
    const ch = text[idx] ?? "";
    if (opens[ch]) return { at: idx, open: ch, close: opens[ch]! };
    if (closes[ch]) return { at: idx, open: closes[ch]!, close: ch };
    return null;
  };
  const hit = pick(col0) ?? pick(col0 - 1);
  if (!hit) return null;
  const isOpen = opens[hit.open] === hit.close && text[hit.at] === hit.open;
  let depth = 0;
  if (isOpen) {
    for (let i = hit.at; i < text.length; i += 1) {
      const c = text[i]!;
      if (c === hit.open) depth += 1;
      else if (c === hit.close) { depth -= 1; if (depth === 0) return { from: hit.at + 1, to: i + 1 }; }
    }
  } else {
    for (let i = hit.at; i >= 0; i -= 1) {
      const c = text[i]!;
      if (c === hit.close) depth += 1;
      else if (c === hit.open) { depth -= 1; if (depth === 0) return { from: i + 1, to: hit.at + 1 }; }
    }
  }
  return null;
});

/** 某行内的命中区间列表（查找 + 同词 + 括号），供字符级底纹 */
function rangesInLine(line: number): { start: number; end: number; kind: string }[] {
  const out: { start: number; end: number; kind: string }[] = [];
  const text = rows.value[line - 1]?.text ?? "";
  for (const m of findMatches.value) if (m.line === line) out.push({ start: m.column, end: m.column + m.length, kind: "find" });
  const w = wordAtCursor.value;
  if (w && !findQuery.value) {
    let from = 0;
    for (;;) { const at = text.indexOf(w, from); if (at < 0) break; out.push({ start: at + 1, end: at + 1 + w.length, kind: "word" }); from = at + w.length; }
  }
  const bp = bracketPair.value;
  if (bp && line === props.activeLine) out.push({ start: bp.from, end: bp.to, kind: "bracket" });
  return out;
}

/* ---------- 光标与选区 ---------- */

const anchor = ref<{ line: number; column: number } | null>(null);
const focused = ref(false);

const selection = computed<ReLayoutCodeSelection>(() => {
  const a = anchor.value ?? { line: props.activeLine, column: props.activeColumn };
  const f = { line: props.activeLine, column: props.activeColumn };
  const [start, end] = comparePos(a, f) <= 0 ? [a, f] : [f, a];
  return { anchorLine: a.line, anchorColumn: a.column, focusLine: f.line, focusColumn: f.column, ...{ startLine: start.line, startColumn: start.column, endLine: end.line, endColumn: end.column } } as ReLayoutCodeSelection & { startLine: number; startColumn: number; endLine: number; endColumn: number };
});

function comparePos(a: { line: number; column: number }, b: { line: number; column: number }): number {
  return a.line === b.line ? a.column - b.column : a.line - b.line;
}

function clampPos(line: number, column: number): { line: number; column: number } {
  const maxLine = Math.max(1, rows.value.length);
  const nextLine = Math.min(maxLine, Math.max(1, line));
  const text = rows.value[nextLine - 1]?.text ?? "";
  return { line: nextLine, column: Math.min(Math.max(1, column), text.length + 1) };
}

function setCursor(line: number, column: number, extend = false): void {
  const pos = clampPos(line, column);
  if (!extend) anchor.value = { ...pos };
  else if (!anchor.value) anchor.value = { line: props.activeLine, column: props.activeColumn };
  if (pos.line !== props.activeLine) emit("update:activeLine", pos.line);
  if (pos.column !== props.activeColumn) emit("update:activeColumn", pos.column);
  emit("select-line", pos.line, pos.column);
  emit("selection-change", selection.value);
}

function columnAtPoint(event: MouseEvent, lineIndex: number): number {
  const target = (event.target as HTMLElement).closest<HTMLElement>("[data-char]");
  if (target?.dataset.char !== undefined) {
    const base = Number(target.dataset.offset ?? 0);
    const rect = target.getBoundingClientRect();
    const ratio = rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0;
    const chars = Math.max(1, Math.round(ratio * (target.dataset.char.length || 1)));
    return base + chars;
  }
  const text = rows.value[lineIndex]?.text ?? "";
  return text.length + 1;
}

function onLineClick(event: MouseEvent, index: number): void {
  const column = columnAtPoint(event, index);
  setCursor(index + 1, column, event.shiftKey);
}

/**
 * 代码区右键：先把光标移到命中的行列（VS Code 行为），再把坐标交给宿主弹菜单。
 */
function onCodeContextmenu(event: MouseEvent): void {
  event.preventDefault();
  const lineEl = (event.target as HTMLElement | null)?.closest<HTMLElement>(".re-layout-map__line");
  let line = props.activeLine;
  let column = props.activeColumn;
  if (lineEl) {
    line = Number(lineEl.dataset.line ?? 0) || line;
    column = columnAtPoint(event, line - 1);
    setCursor(line, column);
  }
  emit("contextmenu", { line, column, x: event.clientX, y: event.clientY });
}

/* ---------- 拖拽选择：按下后跨行拖动即扩展选区 ---------- */

const dragSelecting = ref(false);

function onLinePointerDown(event: PointerEvent, index: number): void {
  if (event.button !== 0) return;
  dragSelecting.value = true;
  onLineClick(event as unknown as MouseEvent, index);
  const up = () => {
    dragSelecting.value = false;
    window.removeEventListener("pointerup", up);
  };
  window.addEventListener("pointerup", up);
}

function onLinePointerEnter(index: number): void {
  if (!dragSelecting.value) return;
  const text = rows.value[index]?.text ?? "";
  setCursor(index + 1, text.length + 1, true);
}

function onKeydown(event: KeyboardEvent): void {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
    event.preventDefault();
    openFind();
    return;
  }
  if (event.key === "Escape" && findOpen.value) {
    event.preventDefault();
    closeFind();
    scrollEl.value?.focus();
    return;
  }
  const pos = { line: props.activeLine, column: props.activeColumn };
  const extend = event.shiftKey;
  if (event.key === "ArrowDown") {
    event.preventDefault();
    setCursor(pos.line + 1, pos.column, extend);
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    setCursor(pos.line - 1, pos.column, extend);
  } else if (event.key === "ArrowRight") {
    event.preventDefault();
    setCursor(pos.line, pos.column + 1, extend);
  } else if (event.key === "ArrowLeft") {
    event.preventDefault();
    setCursor(pos.line, pos.column - 1, extend);
  } else if (event.key === "Home") {
    event.preventDefault();
    setCursor(pos.line, 1, extend);
  } else if (event.key === "End") {
    event.preventDefault();
    const text = rows.value[pos.line - 1]?.text ?? "";
    setCursor(pos.line, text.length + 1, extend);
  } else if (event.key === "Enter" && props.editable) {
    event.preventDefault();
    insertText("\n");
  } else if (event.key === "Backspace" && props.editable) {
    event.preventDefault();
    backspace();
  } else if (props.editable && event.key.length === 1 && !event.ctrlKey && !event.metaKey) {
    event.preventDefault();
    insertText(event.key);
  }
}

/* ---------- 可编辑直写 ---------- */

function plainLines(): string[] {
  return rows.value.map((row) => row.text);
}

function replaceSelection(text: string): string[] {
  const sel = selection.value as ReLayoutCodeSelection & { startLine: number; startColumn: number; endLine: number; endColumn: number };
  const lines = plainLines();
  const before = (lines[sel.startLine - 1] ?? "").slice(0, sel.startColumn - 1);
  const after = (lines[sel.endLine - 1] ?? "").slice(sel.endColumn - 1);
  const merged = before + text + after;
  const next = [...lines.slice(0, sel.startLine - 1), ...merged.split("\n"), ...lines.slice(sel.endLine)];
  if (!next.length) next.push("");
  return next;
}

function insertText(text: string): void {
  const next = replaceSelection(text);
  emit("input", next);
  const sel = selection.value as ReLayoutCodeSelection & { startLine: number; startColumn: number };
  const insertedLines = text.split("\n");
  const line = sel.startLine + insertedLines.length - 1;
  const column = insertedLines.length === 1 ? sel.startColumn + text.length : insertedLines[insertedLines.length - 1]!.length + 1;
  nextTick(() => setCursor(line, column));
}

function backspace(): void {
  const sel = selection.value as ReLayoutCodeSelection & { startLine: number; startColumn: number; endLine: number; endColumn: number };
  const hasSelection = sel.startLine !== sel.endLine || sel.startColumn !== sel.endColumn;
  if (hasSelection) {
    emit("input", replaceSelection(""));
    nextTick(() => setCursor(sel.startLine, sel.startColumn));
    return;
  }
  const { line, column } = clampPos(props.activeLine, props.activeColumn);
  if (column > 1) {
    const lines = plainLines();
    lines[line - 1] = (lines[line - 1] ?? "").slice(0, column - 2) + (lines[line - 1] ?? "").slice(column - 1);
    emit("input", lines);
    nextTick(() => setCursor(line, column - 1));
  } else if (line > 1) {
    const lines = plainLines();
    const prevLength = (lines[line - 2] ?? "").length;
    lines[line - 2] = (lines[line - 2] ?? "") + (lines[line - 1] ?? "");
    lines.splice(line - 1, 1);
    emit("input", lines);
    nextTick(() => setCursor(line - 1, prevLength + 1));
  }
}

/** 选区在某一行的命中区间（列，1 基含头不含尾） */
function rangeInLine(line: number): { start: number; end: number } | null {
  const sel = selection.value as ReLayoutCodeSelection & { startLine: number; startColumn: number; endLine: number; endColumn: number };
  if (line < sel.startLine || line > sel.endLine) return null;
  if (sel.startLine === sel.endLine && sel.startColumn === sel.endColumn) return null;
  const textLength = (rows.value[line - 1]?.text ?? "").length + 1;
  return {
    start: line === sel.startLine ? sel.startColumn : 1,
    end: line === sel.endLine ? sel.endColumn : textLength,
  };
}

function onFocus(): void {
  focused.value = true;
}

function onBlur(): void {
  focused.value = false;
}

/* ---------- 缩进参考线 ---------- */

function indentLevels(text: string): number {
  const match = /^[ \t]*/.exec(text)?.[0] ?? "";
  return match.replace(/\t/g, "    ").length / 4;
}

/* ---------- 滚动与缩略图窗口 ---------- */

const scrollEl = ref<HTMLElement | null>(null);
const scrollTop = ref(0);
const viewportH = ref(0);

/** 行窗口化：仅渲染视口附近行，上下用等高占位维持总高与滚动范围 */
const VIRTUAL_THRESHOLD = 200;

/**
 * 可见行窗口只认实际滚动位置（scrollTop）。程序化跳行由 revealCursor 先把滚动位置
 * 移到光标行再同步 scrollTop，窗口随之重算——窗口不单独以光标行为准，
 * 否则行会被顶到占位区与滚动位置脱节、落在视口外白屏。
 */
const visibleRange = computed(() => {
  const total = rows.value.length;
  if (!props.virtualize || total <= VIRTUAL_THRESHOLD) return { start: 0, end: total };
  const overscan = Math.max(0, props.virtualOverscan);
  const first = Math.max(0, Math.floor(scrollTop.value / props.lineHeight) - overscan);
  const viewLines = Math.ceil((viewportH.value || props.lineHeight) / props.lineHeight) + overscan * 2;
  const end = Math.min(total, first + viewLines);
  return { start: first, end };
});

const visibleRows = computed(() =>
  rows.value.slice(visibleRange.value.start, visibleRange.value.end).map((row, offset) => {
    const index = visibleRange.value.start + offset;
    return { row, index, line: index + 1 };
  }),
);

const topSpacerH = computed(() => visibleRange.value.start * props.lineHeight);
const bottomSpacerH = computed(() => Math.max(0, rows.value.length - visibleRange.value.end) * props.lineHeight);

function onScroll(): void {
  const el = scrollEl.value;
  if (!el) return;
  scrollTop.value = el.scrollTop;
  viewportH.value = el.clientHeight;
  emit("scroll", { top: el.scrollTop, firstLine: Math.floor(el.scrollTop / props.lineHeight) + 1 });
}

function syncScrollTop(): void {
  const el = scrollEl.value;
  if (!el) return;
  scrollTop.value = el.scrollTop;
  viewportH.value = el.clientHeight;
}

/** 把光标行滚进视口并同步滚动状态。DOM 更新后调用：此时占位总高已就绪，scrollTop 不会被截断。 */
function revealCursor(): void {
  const el = scrollEl.value;
  if (!el || !props.activeLine) return;
  const top = (props.activeLine - 1) * props.lineHeight;
  const bottom = top + props.lineHeight;
  // 必须先按光标行同步窗口并等 DOM 落盘，再滚——总高未就绪时 scrollTop 会被浏览器截断。
  scrollTop.value = top;
  viewportH.value = el.clientHeight;
  nextTick(() => {
    const target = el;
    if (top < target.scrollTop) target.scrollTop = top;
    else if (bottom > target.scrollTop + target.clientHeight) target.scrollTop = bottom - target.clientHeight;
    syncScrollTop();
  });
}

watch(
  () => [props.activeLine, props.activeColumn],
  () => {
    nextTick(() => {
      revealCursor();
      requestAnimationFrame(() => revealCursor());
      const el = scrollEl.value;
      if (!el) return;
      const lineEl = el.querySelector<HTMLElement>(`[data-line="${props.activeLine}"] .re-layout-map__text`);
      if (!lineEl) return;
      const caretX = charWidth() * Math.max(0, props.activeColumn - 1);
      const viewW = el.clientWidth;
      if (caretX < el.scrollLeft) el.scrollLeft = caretX;
      else if (caretX > el.scrollLeft + viewW - 80) el.scrollLeft = caretX - viewW + 80;
    });
  },
);

/**
 * 单字符 advance 与行内起始内缩（px）。
 *
 * <p>原来直接按 {@code fontSize * 0.6} 估算并把内缩写死成 70px：一旦真实字体 advance
 * 不是 0.6em、或行号槽实际宽度不是 70px，光标与选区就会整体跑偏（真实事故：`<code>` 被
 * 全局 `code{font-family:…}` 改成比例字体，12px 下实际 advance≈5.4px、内缩 52px，
 * 公式按 7.2px / 70px 算，第 10 列就偏约 18px，用户看到「选中错位」）。
 * 这里一律量真实 DOM：字符宽度取一个真实字符 span，内缩取首字符相对行左缘的距离。</p>
 */
const measuredCharWidth = ref(0);
const measuredLineInset = ref(0);

function charWidth(): number {
  return measuredCharWidth.value > 0 ? measuredCharWidth.value : props.fontSize * 0.6;
}

function lineInset(): number {
  return measuredLineInset.value > 0 ? measuredLineInset.value : props.showLineNumbers ? 70 : 8;
}

function measureGlyphMetrics(): void {
  const line = scrollEl.value?.querySelector<HTMLElement>(".re-layout-map__line");
  const ch = line?.querySelector<HTMLElement>(".re-layout-map__char");
  if (!line || !ch) return;
  const w = ch.getBoundingClientRect().width;
  const inset = ch.getBoundingClientRect().left - line.getBoundingClientRect().left;
  if (w > 0) measuredCharWidth.value = Math.round(w * 100) / 100;
  if (inset >= 0) measuredLineInset.value = Math.round(inset * 100) / 100;
}

/** 缩略图词元投影：每行按字符比例切段，缩进单独占宽 */
const mapLines = computed<ReLayoutMapLine[]>(() =>
  rows.value.map((row, index) => {
    const tokens = rowTokens.value[index] ?? [];
    const indentChars = /^[ \t]*/.exec(row.text)?.[0].replace(/\t/g, "    ").length ?? 0;
    const total = Math.max(1, row.text.length);
    return {
      indent: Math.min(0.6, indentChars / (total + indentChars || 1)),
      tokens: tokens.map(([text, kind]) => ({ width: text.replace(/\t/g, "    ").length / total, kind })),
    };
  }),
);

/**
 * 缩略图纵向步高：内容比容器高时按比例压缩到容器内（VS Code 的缩略图是整份文件都画出来），
 * 内容不足容器高时保持基础步高（2px），不再让长文件被裁掉一半。
 */
const mapRowH = computed(() => {
  const base = props.minimapRowHeight;
  const lines = Math.max(1, rows.value.length);
  const h = viewportH.value || 0;
  const content = lines * base;
  // 长文件要真的压进容器（否则末行会画到容器外）；下限放到 0.05px，靠亚像素排布保持连续
  return h > 0 && content > h ? Math.max(0.05, h / lines) : base;
});

const mapTotalH = computed(() => Math.max(1, rows.value.length) * mapRowH.value);

const mapWindow = computed(() => {
  const content = Math.max(1, rows.value.length * props.lineHeight);
  const total = mapTotalH.value;
  const view = viewportH.value || content;
  const ratio = total / content;
  const h = Math.max(2, Math.min(total, view * ratio));
  const y = Math.min(Math.max(0, total - h), Math.max(0, scrollTop.value * ratio));
  return { y, h };
});

/* 拖动缩略图窗口滚动 */
const dragging = ref(false);
let dragOffset = 0;

function onMapPointer(event: PointerEvent): void {
  const el = event.currentTarget as HTMLElement;
  el.setPointerCapture(event.pointerId);
  const rect = el.getBoundingClientRect();
  const ratio = rect.height > 0 ? (event.clientY - rect.top) / rect.height : 0;
  const y = ratio * mapTotalH.value;
  dragOffset = y - mapWindow.value.y;
  dragging.value = true;
  const contentH = rows.value.length * props.lineHeight;
  const maxScroll = Math.max(0, contentH - (scrollEl.value?.clientHeight || 0));
  // scrollToMapY 期望缩略图 Y（内部再乘 mapScale 得 scrollTop）。
  // 点击比例直接映射到可滚动范围，内部换算后即落到 ratio * maxScroll，贴边即到顶/到底。
  const mapScale = mapTotalH.value > 0 ? contentH / mapTotalH.value : 1;
  scrollToMapY((ratio * maxScroll) / (mapScale || 1));
}

function onMapMove(event: PointerEvent): void {
  if (!dragging.value) return;
  const el = scrollEl.value;
  if (!el) return;
  const map = el.parentElement?.querySelector(".re-layout-map__map");
  if (!map) return;
  const rect = map.getBoundingClientRect();
  const y = ((event.clientY - rect.top) / rect.height) * mapTotalH.value;
  scrollToMapY(y - dragOffset);
}

function scrollToMapY(y: number): void {
  const el = scrollEl.value;
  if (!el) return;
  const contentH = rows.value.length * props.lineHeight;
  const scale = mapTotalH.value > 0 ? contentH / mapTotalH.value : 1;
  const top = Math.max(0, Math.min(contentH - el.clientHeight, y * scale));
  el.scrollTop = top;
  scrollTop.value = top;
}

function onMapUp(): void {
  dragging.value = false;
}

onBeforeUnmount(() => {
  dragging.value = false;
});

onMounted(() => {
  const el = scrollEl.value;
  if (el) viewportH.value = el.clientHeight;
  nextTick(measureGlyphMetrics);
});

// 字号/字体或行内容变化后重新量字符 advance 与行内内缩（否则光标与选区沿用旧值会跑偏）
watch(
  [() => props.fontSize, () => rows.value.length],
  () => nextTick(measureGlyphMetrics),
);

function segmentClass(semantic: string): string {
  return `is-${semantic}`;
}

function tokenKind(token: ReLayoutToken): ReLayoutTokenKind {
  return token[1];
}

/** token 在行内的起始列（1 基）：逐个累加前序 token 长度 */
function tokenStart(lineIndex: number, tokenIndex: number): number {
  const tokens = rowTokens.value[lineIndex] ?? [];
  let col = 1;
  for (let i = 0; i < tokenIndex; i += 1) col += (tokens[i]?.[0] ?? "").length;
  return col;
}

/** 字符级底纹：全局列命中查找/同词/括号区间时给对应类 */
function charRangeClass(line: number, column: number): string {
  for (const r of rangesInLine(line)) {
    if (column >= r.start && column < r.end) return `is-${r.kind}`;
  }
  return "";
}
</script>

<template>
  <div class="re-layout-map" :class="{ 'is-editable': editable, 'is-focused': focused }">
    <div v-if="findOpen" class="re-layout-map__find" @keydown.stop>
      <input ref="findInputEl" v-model="findQuery" class="re-layout-map__find-input" type="text" placeholder="查找" aria-label="在编辑区内查找" @input="onFindInput" @keydown.enter.prevent="goFindMatch($event.shiftKey ? -1 : 1)" @keydown.escape.prevent="closeFind" />
      <span class="re-layout-map__find-status" aria-live="polite">{{ findStatusText }}</span>
      <button type="button" class="re-layout-map__find-btn" :disabled="!findMatches.length" aria-label="上一个匹配" @click="goFindMatch(-1)">↑</button>
      <button type="button" class="re-layout-map__find-btn" :disabled="!findMatches.length" aria-label="下一个匹配" @click="goFindMatch(1)">↓</button>
      <button type="button" class="re-layout-map__find-btn" aria-label="关闭查找" @click="closeFind">×</button>
    </div>
    <div
      ref="scrollEl"
      class="re-layout-map__scroll"
      tabindex="0"
      role="textbox"
      :aria-readonly="!editable"
      :aria-multiline="true"
      aria-label="代码编辑区"
      @contextmenu="onCodeContextmenu"
      @scroll="onScroll"
      @keydown="onKeydown"
      @focus="onFocus"
      @blur="onBlur"
    >
      <div
        class="re-layout-map__code"
        :style="{ fontSize: `${fontSize}px`, lineHeight: `${lineHeight}px` }"
      >
        <div v-if="topSpacerH" class="re-layout-map__spacer" :style="{ height: `${topSpacerH}px` }" aria-hidden="true" />
        <div
          v-for="{ row, index } in visibleRows"
          :key="index"
          class="re-layout-map__line"
          :class="{ 'is-active': index + 1 === activeLine }"
          :data-line="index + 1"
          @pointerdown="onLinePointerDown($event, index)"
          @pointerenter="onLinePointerEnter(index)"
        >
          <span v-if="showLineNumbers" class="re-layout-map__no" aria-hidden="true">{{ index + 1 }}</span>
          <span
            v-for="level in Math.floor(indentLevels(row.text))"
            :key="level"
            class="re-layout-map__guide"
            aria-hidden="true"
            :style="{ left: `${lineInset() + (level - 1) * 4 * charWidth()}px` }"
          />
          <code class="re-layout-map__text">
            <template v-for="([text, kind], tokenIndex) in rowTokens[index]" :key="tokenIndex">
              <span
                v-for="(ch, charIndex) in text.split('')"
                :key="charIndex"
                :class="[segmentClass(kind), charRangeClass(index + 1, tokenStart(index, tokenIndex) + charIndex + 1)]"
                :data-char="ch"
                :data-offset="tokenStart(index, tokenIndex) + charIndex + 1"
                class="re-layout-map__char"
              >{{ ch }}</span>
            </template>
            <span v-if="!row.text" data-char=" " data-offset="1" class="re-layout-map__char"> </span>
          </code>
          <span
            v-if="index + 1 === activeLine"
            class="re-layout-map__caret"
            aria-hidden="true"
            :style="{ left: `${lineInset() + Math.max(0, activeColumn - 1) * charWidth()}px` }"
          />
          <span
            v-if="rangeInLine(index + 1)"
            class="re-layout-map__selection"
            aria-hidden="true"
            :style="{
              left: `${lineInset() + Math.max(0, (rangeInLine(index + 1)?.start ?? 1) - 1) * charWidth()}px`,
              width: `${Math.max(0, ((rangeInLine(index + 1)?.end ?? 1) - (rangeInLine(index + 1)?.start ?? 1)) * charWidth())}px`,
            }"
          />
        </div>
        <div v-if="bottomSpacerH" class="re-layout-map__spacer" :style="{ height: `${bottomSpacerH}px` }" aria-hidden="true" />
        <p v-if="!rows.length" class="re-layout-map__empty">没有内容</p>
      </div>
    </div>

    <div v-if="minimap" class="re-layout-map__map-wrap" :style="{ width: `${minimapWidth}px` }">
      <div
        class="re-layout-map__map"
        role="scrollbar"
        aria-label="代码缩略图（拖动滚动）"
        :style="{ '--rlm-map-row-h': `${mapRowH}px` }"
        aria-valuemin="0"
        :aria-valuemax="rows.length"
        :aria-valuenow="Math.floor(scrollTop / lineHeight) + 1"
        :aria-valuetext="`第 ${Math.floor(scrollTop / lineHeight) + 1} 行`"
        @pointerdown="onMapPointer"
        @pointermove="onMapMove"
        @pointerup="onMapUp"
        @pointercancel="onMapUp"
      >
        <span
          v-for="(line, index) in mapLines"
          :key="index"
          class="re-layout-map__map-row"
          :style="{ top: `${index * mapRowH}px` }"
        >
          <span v-if="line.indent > 0" class="re-layout-map__map-indent" :style="{ width: `${line.indent * 100}%` }" />
          <span
            v-for="(token, tokenIndex) in line.tokens"
            :key="tokenIndex"
            class="re-layout-map__band"
            :class="`is-${token.kind}`"
            :style="{ width: `${token.width * 100}%` }"
          />
        </span>
        <span
          class="re-layout-map__viewport"
          :style="{ top: `${mapWindow.y}px`, height: `${mapWindow.h}px` }"
          aria-hidden="true"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.re-layout-map {
  position: relative;
  display: flex;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  color: var(--ws-text, var(--text-primary));
  background: var(--el-card-bg-color, var(--ws-card));
}

.re-layout-map__scroll {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: auto;
  outline: none;
  scrollbar-width: none;
}

.re-layout-map__scroll::-webkit-scrollbar {
  width: 0;
  height: 0;
}

.re-layout-map__scroll:hover {
  scrollbar-width: thin;
  scrollbar-color: var(--scroll-thumb) transparent;
}

.re-layout-map__scroll:hover::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}

.re-layout-map__scroll:focus-visible {
  box-shadow: inset 0 0 0 2px var(--ws-accent, var(--brand-500));
}

.re-layout-map__code {
  position: relative;
  min-width: max-content;
  padding: 10px 0;
  font-family: var(--font-family-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
}

.re-layout-map__spacer {
  flex: none;
  width: 100%;
  pointer-events: none;
}

.re-layout-map__line {
  position: relative;
  display: flex;
  align-items: baseline;
  height: 18px;
  padding-right: 16px;
  cursor: text;
}

.re-layout-map__line:hover {
  background: var(--ws-hover, var(--bg-hover));
}

/* 当前行：Winc 是极淡底（浅色 #F5F8FE、深色白 3%），没有左竖条 */
.re-layout-map__line.is-active {
  background: var(--ws-current-line, color-mix(in srgb, var(--ws-accent, var(--brand-500)) 6%, transparent));
  box-shadow: none;
}

.re-layout-map__no {
  flex: none;
  width: 52px;
  padding-right: 18px;
  color: var(--text-tertiary);
  text-align: right;
  user-select: none;
  font-variant-numeric: tabular-nums;
}

.re-layout-map__line.is-active .re-layout-map__no {
  color: var(--text-secondary);
}

/* 缩进参考线：每级一条，与树同口径 */
.re-layout-map__guide {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  background: var(--ws-separator, var(--border-subtle));
  pointer-events: none;
}

.re-layout-map__text {
  position: relative;
  z-index: 1;
  /* 代码区必须等宽：koi 全局 `* { font-family: var(--font-family-base) }` 会给每个元素单独
     声明 sans，`inherit` 只会继承到同样被改过的父级，所以这里显式取等宽令牌。
     (真实事故：12px 下 advance 变成 5.4px、行号"1 0"拉开，光标/选区按 0.6em 算整体跑偏) */
  font-family: var(--font-family-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  white-space: pre;
  color: var(--ws-syntax-text, var(--ws-text, var(--text-primary)));
}

/* 行号与逐字符 span 同样要吃等宽栈（它们各自被全局 * 规则改成了 sans） */
.re-layout-map__no,
.re-layout-map__char {
  font-family: var(--font-family-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
}

.re-layout-map__char {
  display: inline-block;
}

.re-layout-map__char.is-find {
  background: var(--ws-search-match, color-mix(in srgb, var(--ws-accent, var(--brand-500)) 18%, transparent));
  border-radius: 2px;
}

.re-layout-map__char.is-word {
  background: color-mix(in srgb, var(--ws-accent, var(--brand-500)) 12%, transparent);
  border-radius: 2px;
}

.re-layout-map__char.is-bracket {
  background: color-mix(in srgb, var(--ws-accent, var(--brand-500)) 22%, transparent);
  border-radius: 2px;
}

.re-layout-map__find {
  position: absolute;
  top: 8px;
  right: 64px;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: 2px;
  height: 28px;
  padding: 0 4px 0 8px;
  background: var(--ws-popup, var(--bg-container));
  border: 1px solid var(--ws-separator, var(--border-default));
  border-radius: 6px;
  box-shadow: var(--shadow-overlay, 0 6px 18px rgba(0, 0, 0, 0.14));
}

.re-layout-map__find-input {
  width: 160px;
  height: 22px;
  padding: 0 6px;
  color: var(--ws-text, var(--text-primary));
  font: inherit;
  font-size: 12px;
  background: transparent;
  border: 0;
  outline: none;
}

.re-layout-map__find-input::placeholder {
  color: var(--ws-text-dim, var(--text-tertiary));
  font-weight: 400;
}

.re-layout-map__find-status {
  min-width: 44px;
  color: var(--ws-text-dim, var(--text-tertiary));
  font-size: 12px;
  text-align: center;
  white-space: nowrap;
}

.re-layout-map__find-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  color: var(--ws-text-muted, var(--text-secondary));
  font: inherit;
  font-size: 13px;
  background: transparent;
  border: 0;
  border-radius: 6px;
  cursor: pointer;
}

.re-layout-map__find-btn:hover:not(:disabled) {
  background: var(--ws-hover, var(--bg-hover));
  color: var(--ws-text, var(--text-primary));
}

.re-layout-map__find-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.re-layout-map__text .is-keyword {
  color: var(--ws-syntax-keyword, var(--ws-text, var(--text-primary)));
}

.re-layout-map__text .is-function {
  color: var(--ws-syntax-function, var(--ws-accent, var(--brand-500)));
}

.re-layout-map__text .is-builtin {
  color: var(--ws-syntax-builtin, var(--ws-text-muted, var(--text-secondary)));
}

.re-layout-map__text .is-property {
  color: var(--ws-syntax-property, var(--ws-text-muted, var(--text-secondary)));
}

.re-layout-map__text .is-string {
  color: var(--ws-git-added, var(--status-success));
}

.re-layout-map__text .is-number {
  color: var(--ws-accent, var(--brand-500));
}

.re-layout-map__text .is-comment {
  color: var(--ws-text-dim, var(--text-tertiary));
}

.re-layout-map__text .is-decorator {
  color: var(--ws-file-xml, var(--status-warning));
}

.re-layout-map__caret {
  position: absolute;
  top: 2px;
  bottom: 2px;
  width: 1px;
  background: var(--ws-text, var(--text-primary));
  pointer-events: none;
}

.re-layout-map__selection {
  position: absolute;
  top: 1px;
  bottom: 1px;
  border-radius: 2px;
  background: var(--ws-selected-unfocused, var(--bg-elevated));
  pointer-events: none;
}

.re-layout-map.is-focused .re-layout-map__selection {
  background: var(--ws-selected, var(--bg-elevated));
}

.re-layout-map__empty {
  margin: 24px 12px;
  color: var(--ws-text-dim, var(--text-tertiary));
  font-size: 12px;
  text-align: center;
}

/* ---------- 缩略图（词元投影） ---------- */
.re-layout-map__map-wrap {
  position: relative;
  flex: none;
  min-height: 0;
  overflow: hidden;
  border-left: 1px solid var(--ws-separator, var(--border-subtle));
  background: var(--el-card-bg-color, var(--ws-card));
}

.re-layout-map__map {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 100%;
  cursor: ns-resize;
  touch-action: none;
}

.re-layout-map__map-row {
  position: absolute;
  left: 6px;
  right: 6px;
  display: flex;
  align-items: center;
  /* 行高跟随缩放（长文件压缩到 <2px 时不再互相重叠） */
  height: max(1px, var(--rlm-map-row-h, 2px));
  pointer-events: none;
}

.re-layout-map__map-indent {
  flex: none;
  height: 100%;
}

.re-layout-map__band {
  flex: none;
  height: 1px;
  border-radius: 1px;
  background: var(--ws-file-plain, var(--text-tertiary));
}

.re-layout-map__band.is-keyword {
  background: var(--ws-syntax-keyword, var(--ws-file-plain));
}

.re-layout-map__band.is-function {
  background: var(--ws-syntax-function, var(--ws-accent));
}

.re-layout-map__band.is-builtin {
  background: var(--ws-syntax-builtin, var(--ws-file-plain));
}

.re-layout-map__band.is-string {
  background: var(--ws-git-added, var(--status-success));
}

.re-layout-map__band.is-number {
  background: var(--ws-accent, var(--brand-500));
}

.re-layout-map__band.is-comment {
  background: var(--ws-text-dim, var(--text-tertiary));
}

.re-layout-map__viewport {
  position: absolute;
  left: 2px;
  right: 2px;
  border: 1px solid var(--ws-accent, var(--brand-500));
  border-radius: 4px;
  background: color-mix(in srgb, var(--ws-accent, var(--brand-500)) 10%, transparent);
  pointer-events: none;
}
</style>
