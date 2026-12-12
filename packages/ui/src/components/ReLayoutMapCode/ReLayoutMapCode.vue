<script setup lang="ts">
/**
 * ReLayoutMapCode —— 编辑区（行号 + 代码 + 右侧缩略图）。
 *
 * <p>复刻 Winc 编辑区几何：代码 12px、行高 18（`ViewFonts` 同比）、行号栏普通行 `--ws-*` 灰、
 * 当前行行号更亮，先前误加的左竖条与行底色随之去掉；当前行只留极淡底（对齐 `current_line`）。</p>
 *
 * <p>右侧缩略图按 Winc `MINIMAP_ROW=2` 的比例表达：每逻辑行在缩略图里占 2px，用色带
 * 长度/透明度表达缩进与内容密度，可见行窗口用半透明框标出，拖动即滚动。</p>
 *
 * <p>语法着色只吃宿主给的 `segments`（[文本, 语义]），颜色走 `--ws-syntax-*` 令牌；
 * 没给分段时整行用正文色。不在此内置解析器。</p>
 */
import { computed, onBeforeUnmount, ref, watch } from "vue";
import type { ReLayoutCodeLine, ReLayoutMapLine } from "./types";

defineOptions({ name: "ReLayoutMapCode", inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    /** 代码行（每项一行文本或分段） */
    lines?: (string | ReLayoutCodeLine)[];
    /** 当前行（1 起，v-model:activeLine） */
    activeLine?: number;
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
    /** 是否可编辑（为 true 时整区 contenteditable 并回写） */
    editable?: boolean;
  }>(),
  {
    lines: () => [],
    activeLine: 1,
    showLineNumbers: true,
    minimap: true,
    minimapWidth: 72,
    minimapRowHeight: 2,
    fontSize: 12,
    lineHeight: 18,
    editable: false,
  },
);

const emit = defineEmits<{
  (e: "update:activeLine", line: number): void;
  (e: "select-line", line: number): void;
  (e: "scroll", payload: { top: number; firstLine: number }): void;
  (e: "input", lines: string[]): void;
}>();

function normalize(line: string | ReLayoutCodeLine): ReLayoutCodeLine {
  return typeof line === "string" ? { text: line } : line;
}

const rows = computed(() => props.lines.map(normalize));

/* ---------- 点击选行 / 键盘 ---------- */

function selectLine(index: number): void {
  const line = index + 1;
  if (line !== props.activeLine) emit("update:activeLine", line);
  emit("select-line", line);
}

function onKeydown(event: KeyboardEvent): void {
  const index = Math.max(0, props.activeLine - 1);
  if (event.key === "ArrowDown") {
    event.preventDefault();
    selectLine(Math.min(rows.value.length - 1, index + 1));
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    selectLine(Math.max(0, index - 1));
  } else if (event.key === "Home") {
    event.preventDefault();
    selectLine(0);
  } else if (event.key === "End") {
    event.preventDefault();
    selectLine(rows.value.length - 1);
  }
}

/* ---------- 滚动与缩略图窗口 ---------- */

const scrollEl = ref<HTMLElement | null>(null);
const scrollTop = ref(0);
const viewportH = ref(0);

function onScroll(): void {
  const el = scrollEl.value;
  if (!el) return;
  scrollTop.value = el.scrollTop;
  viewportH.value = el.clientHeight;
  emit("scroll", { top: el.scrollTop, firstLine: Math.floor(el.scrollTop / props.lineHeight) + 1 });
}

watch(
  () => props.activeLine,
  (line) => {
    const el = scrollEl.value;
    if (!el || !line) return;
    const top = (line - 1) * props.lineHeight;
    const bottom = top + props.lineHeight;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (bottom > el.scrollTop + el.clientHeight) el.scrollTop = bottom - el.clientHeight;
  },
);

/** 缩略图每一行的色带：按缩进与长度估算宽度，空行更淡 */
const mapLines = computed<ReLayoutMapLine[]>(() =>
  rows.value.map((row) => {
    const text = row.text;
    if (!text.trim()) return { width: 0.08, alpha: 0.25, kind: "text" };
    const indent = text.length - text.trimStart().length;
    const width = Math.min(1, 0.18 + (text.trim().length * 0.012) + indent * 0.02);
    const kind = row.segments?.find(([, semantic]) => semantic && semantic !== "text")?.[1] ?? "text";
    return { width, alpha: 0.55, kind };
  }),
);

const mapTotalH = computed(() => Math.max(1, rows.value.length) * props.minimapRowHeight);

const mapWindow = computed(() => {
  const total = mapTotalH.value;
  const view = viewportH.value || total;
  const scale = total > 0 ? view / (rows.value.length * props.lineHeight || view) : 1;
  const h = Math.max(props.minimapRowHeight, Math.min(total, view * scale));
  const y = Math.min(total - h, Math.max(0, scrollTop.value * scale));
  return { y, h };
});

/* 拖动缩略图窗口滚动 */
const dragging = ref(false);
let dragOffset = 0;

function onMapPointer(event: PointerEvent): void {
  const el = event.currentTarget as HTMLElement;
  el.setPointerCapture(event.pointerId);
  const rect = el.getBoundingClientRect();
  const y = ((event.clientY - rect.top) / rect.height) * mapTotalH.value;
  dragOffset = y - mapWindow.value.y;
  dragging.value = true;
  scrollToMapY(y);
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

/* ---------- 可编辑 ---------- */

function onInput(event: Event): void {
  if (!props.editable) return;
  const text = (event.target as HTMLElement).innerText.replace(/\u00a0/g, " ");
  emit("input", text.split(/\r\n|\r|\n/));
}

function segmentClass(semantic: string): string {
  return `is-${semantic}`;
}
</script>

<template>
  <div class="re-layout-map" :class="{ 'is-editable': editable }">
    <div
      ref="scrollEl"
      class="re-layout-map__scroll"
      :tabindex="editable ? -1 : 0"
      role="textbox"
      :aria-readonly="!editable"
      aria-label="代码编辑区"
      @scroll="onScroll"
      @keydown="onKeydown"
    >
      <div
        class="re-layout-map__code"
        :contenteditable="editable ? 'true' : undefined"
        :style="{ fontSize: `${fontSize}px`, lineHeight: `${lineHeight}px` }"
        @input="onInput"
      >
        <div
          v-for="(row, index) in rows"
          :key="index"
          class="re-layout-map__line"
          :class="{ 'is-active': index + 1 === activeLine }"
          :data-line="index + 1"
          @click="selectLine(index)"
        >
          <span v-if="showLineNumbers" class="re-layout-map__no" aria-hidden="true">{{ index + 1 }}</span>
          <code class="re-layout-map__text"><template v-if="row.segments?.length"><span v-for="([text, semantic], i) in row.segments" :key="i" :class="segmentClass(semantic)">{{ text }}</span></template><template v-else>{{ row.text || " " }}</template></code>
        </div>
        <p v-if="!rows.length" class="re-layout-map__empty">没有内容</p>
      </div>
    </div>

    <div v-if="minimap" class="re-layout-map__map-wrap" :style="{ width: `${minimapWidth}px` }">
      <div
        class="re-layout-map__map"
        role="scrollbar"
        aria-label="代码缩略图（拖动滚动）"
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
          class="re-layout-map__band"
          :class="`is-${line.kind ?? 'text'}`"
          :style="{
            top: `${index * minimapRowHeight}px`,
            width: `${line.width * 100}%`,
            opacity: line.alpha,
          }"
        />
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
  display: flex;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-card, var(--bg-container));
}

.re-layout-map__scroll {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: auto;
  outline: none;
}

.re-layout-map__code {
  min-width: max-content;
  padding: 10px 0;
  font-family: var(--font-family-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
}

.re-layout-map__line {
  display: flex;
  align-items: baseline;
  height: 18px;
  padding-right: 16px;
  cursor: text;
}

.re-layout-map__line:hover {
  background: var(--ws-hover, var(--bg-hover));
}

/* 当前行：Winc 是极淡蓝底，没有左竖条（此前误加的品牌竖条已去掉） */
.re-layout-map__line.is-active {
  background: color-mix(in srgb, var(--ws-accent, var(--brand-500)) 6%, transparent);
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

.re-layout-map__text {
  white-space: pre;
  color: var(--ws-syntax-text, var(--ws-text, var(--text-primary)));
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

.re-layout-map__empty {
  margin: 24px 12px;
  color: var(--ws-text-dim, var(--text-tertiary));
  font-size: 12px;
  text-align: center;
}

/* ---------- 缩略图 ---------- */
.re-layout-map__map-wrap {
  position: relative;
  flex: none;
  min-height: 0;
  overflow: hidden;
  border-left: 1px solid var(--ws-separator, var(--border-subtle));
  background: var(--ws-card, var(--bg-container));
}

.re-layout-map__map {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 100%;
  cursor: ns-resize;
  touch-action: none;
}

.re-layout-map__band {
  position: absolute;
  left: 6px;
  height: 1px;
  border-radius: 1px;
  background: var(--ws-file-plain, var(--text-tertiary));
  pointer-events: none;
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
