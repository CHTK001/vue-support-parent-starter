<script setup lang="ts">
/**
 * ReRailColumns —— 多栏（2~4 栏）主从布局容器。
 *
 * <p>{@link ReRailSplit} 只负责「一条手柄 + 宽度」，页面要三栏就得自己写两套
 * grid + 两个宽度 ref + 两次持久化。这个容器把那套重复搬进来：</p>
 * <ul>
 *   <li>按 {@link ReRailColumn} 声明栏目：固定宽度 / `flex` 吃剩余 / 最小最大宽度；</li>
 *   <li>栏与栏之间自动插一条 ReRailSplit（拖拽、双击复位、键盘微调、宽度持久化都复用它）；</li>
 *   <li>每栏一个插槽 `#col-<key>`，栏内放 ReTabs / ReTable / 详情都行，容器不管内容；</li>
 *   <li>`hideBelow` 按视口宽度隐藏次要栏，`stackAt` 到窄屏时整组改为上下堆叠（手柄自动收起）。</li>
 * </ul>
 *
 * <pre>
 *   &lt;ReRailColumns
 *     :columns="[
 *       { key: 'rail', width: 268, min: 200, max: 560, label: '拖拽调整列表宽度' },
 *       { key: 'main', flex: true, min: 420 },
 *       { key: 'detail', width: 320, min: 240, max: 520, hideBelow: 860, hidden: !detailOpen },
 *     ]"
 *     storage-key="assets.columns.v1"
 *     :width-keys="{ rail: 'assets.rail.width.v1' }"
 *   &gt;
 *     &lt;template #col-rail&gt;…列表…&lt;/template&gt;
 *     &lt;template #col-main&gt;…ReTabs + ReTable…&lt;/template&gt;
 *     &lt;template #col-detail&gt;…详情（原 ReDrawer 内容）…&lt;/template&gt;
 *   &lt;/ReRailColumns&gt;
 * </pre>
 *
 * <p>宽度以本容器为准：栏内的内容不要自己再写 `width`，也不要在页面里另拼
 * grid / mousedown 拖拽（那会重新丢宽度持久化与键盘微调）。</p>
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import ReRailSplit from '../ReRailSplit/ReRailSplit.vue';
import { readRailWidth } from '../ReRailSplit/readRailWidth';
import type { ReRailColumn } from './types';

const props = withDefaults(
  defineProps<{
    /** 栏目声明（顺序即渲染顺序） */
    columns: ReRailColumn[];
    /** 各栏宽度（px，v-model:widths）；只作为双向回写用，容器自己也持久化 */
    widths?: Record<string, number>;
    /** 每栏自定义持久化键（覆盖 `storageKey.<key>`；用来沿用旧页面的宽度偏好） */
    widthKeys?: Record<string, string>;
    /** 宽度偏好前缀；每栏落到 `<storageKey>.<key>` */
    storageKey?: string;
    /** 手柄形态：`bar` 常显竖条（默认），`line` 为发丝线 */
    variant?: 'bar' | 'line';
    /** 视口宽度不超过该值时整组改为上下堆叠；0 表示不堆叠 */
    stackAt?: number;
  }>(),
  {
    columns: () => [],
    widths: () => ({}),
    widthKeys: () => ({}),
    storageKey: '',
    variant: 'bar',
    stackAt: 0
  }
);

const emit = defineEmits<{
  (e: 'update:widths', value: Record<string, number>): void;
  (e: 'resize-start'): void;
  (e: 'resize-end', value: Record<string, number>): void;
}>();

const DEFAULT_MIN = 180;
const DEFAULT_MAX = 640;
const DEFAULT_WIDTH = 240;

/** 视口宽度（`hideBelow` / `stackAt` 用；挂载前按窗口宽兜底，避免首帧闪一下被隐藏的栏） */
const viewportWidth = ref(typeof window === 'undefined' ? 0 : window.innerWidth);
/** 容器自身宽度（算拖拽上限用；比视口宽度更准） */
const containerWidth = ref(0);

const rootEl = ref<HTMLElement | null>(null);
let resizeObserver: ResizeObserver | null = null;

function onViewportResize(): void {
  viewportWidth.value = window.innerWidth;
}

onMounted(() => {
  window.addEventListener('resize', onViewportResize, { passive: true });
  if (typeof ResizeObserver !== 'undefined' && rootEl.value) {
    resizeObserver = new ResizeObserver((entries) => {
      containerWidth.value = Math.round(entries[0]?.contentRect.width ?? 0);
    });
    resizeObserver.observe(rootEl.value);
  } else {
    containerWidth.value = rootEl.value?.clientWidth ?? 0;
  }
  // 首帧容器宽度还没量出来时，先按窗口宽兜底，避免拖拽上限被算成 min
  if (!containerWidth.value) containerWidth.value = window.innerWidth;
});

onBeforeUnmount(() => {
  window.removeEventListener('resize', onViewportResize);
  resizeObserver?.disconnect();
  resizeObserver = null;
});

/** 各栏当前宽度（px）；`flex` 栏目不进这张表 */
const widths = reactive<Record<string, number>>({});

function columnStorageKey(col: ReRailColumn): string {
  const custom = props.widthKeys[col.key];
  if (custom) return custom;
  return props.storageKey ? `${props.storageKey}.${col.key}` : '';
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 首次进入时的宽度：显式 width → 记忆值 → 默认值 */
function resolveInitial(col: ReRailColumn): number {
  const min = col.min ?? DEFAULT_MIN;
  const max = col.max ?? DEFAULT_MAX;
  const fallback = col.width ?? DEFAULT_WIDTH;
  const key = columnStorageKey(col);
  return key ? readRailWidth(key, fallback, min, max) : clamp(fallback, min, max);
}

/** 为新增栏目补宽度并吸收外部 v-model 的值（不覆盖用户正在拖的那一栏） */
function syncWidths(): void {
  for (const col of props.columns) {
    if (col.flex) continue;
    if (typeof widths[col.key] !== 'number') widths[col.key] = resolveInitial(col);
  }
  for (const [key, value] of Object.entries(props.widths)) {
    if (typeof value !== 'number' || widths[key] === value) continue;
    const col = props.columns.find((item) => item.key === key);
    if (!col || col.flex) continue;
    widths[key] = clamp(value, col.min ?? DEFAULT_MIN, col.max ?? DEFAULT_MAX);
  }
}

syncWidths();

watch(
  () => props.columns.map((col) => `${col.key}:${col.flex ? 1 : 0}`).join('|'),
  () => syncWidths()
);

watch(
  () => props.widths,
  () => syncWidths(),
  { deep: true }
);

/** 某栏当前的渲染宽度 */
function widthOf(col: ReRailColumn): number {
  // 不可拖拽的栏目按声明宽度固定（折叠成 44px 的主机栏），不读记忆值
  if (col.resizable === false) return col.width ?? col.min ?? DEFAULT_WIDTH;
  return widths[col.key] ?? resolveInitial(col);
}

function columnStyle(col: ReRailColumn): Record<string, string> {
  // 堆叠模式交给 CSS（每栏 100%），不再写行内宽度
  if (isStacked.value) return {};
  if (col.flex) {
    return { flex: '1 1 0%', minWidth: `${col.min ?? 240}px` };
  }
  return { flex: '0 0 auto', width: `${widthOf(col)}px` };
}

interface HandleSpec {
  /** 手柄左边的栏目 key，用来定位插入点 */
  leftKey: string;
  targetKey: string;
  reverse: boolean;
  width: number;
  min: number;
  max: number;
  defaultWidth: number;
  storageKey: string;
  label: string;
}

function columnByKey(key: string): ReRailColumn | undefined {
  return props.columns.find((col) => col.key === key);
}

/** 一栏是否真的渲染（`hidden` / `hideBelow` 都算隐藏） */
function isVisible(col: ReRailColumn): boolean {
  if (col.hidden) return false;
  if (col.hideBelow && viewportWidth.value > 0 && viewportWidth.value < col.hideBelow) return false;
  return true;
}

const visibleColumns = computed(() => props.columns.filter(isVisible));

/** 窄屏改为上下堆叠 */
const isStacked = computed(() => props.stackAt > 0 && viewportWidth.value > 0 && viewportWidth.value <= props.stackAt);

/**
 * 每条手柄调整哪一栏。
 *
 * <p>优先调整左栏；左栏是 `flex` 或不可拖拽时改为调整右栏（手柄反向，
 * 往右拖 = 右栏变宽）。两侧都不可拖时不出手柄。</p>
 */
const handles = computed<HandleSpec[]>(() => {
  const cols = visibleColumns.value;
  if (isStacked.value) return [];
  const fixed = cols.filter((col) => !col.flex && col.resizable !== false);
  const fixedTotal = fixed.reduce((sum, col) => sum + widthOf(col), 0);
  const flexColumn = cols.find((col) => col.flex);
  const flexMin = flexColumn?.min ?? 240;
  const list: HandleSpec[] = [];

  for (let index = 0; index < cols.length - 1; index += 1) {
    const left = cols[index];
    const right = cols[index + 1];
    let target: ReRailColumn | undefined;
    let reverse = false;
    if (!left.flex && left.resizable !== false) {
      target = left;
      reverse = false;
    } else if (!right.flex && right.resizable !== false) {
      target = right;
      reverse = true;
    }
    if (!target) continue;

    const min = target.min ?? DEFAULT_MIN;
    // 上限 = 容器宽度 - 其它固定栏 - flex 栏的最小宽度
    const occupied = fixedTotal - widthOf(target) + flexMin;
    const room = Math.max(min, (containerWidth.value || 0) - occupied);
    list.push({
      leftKey: left.key,
      targetKey: target.key,
      reverse,
      width: widthOf(target),
      min,
      max: Math.min(target.max ?? DEFAULT_MAX, room),
      defaultWidth: target.width ?? DEFAULT_WIDTH,
      storageKey: columnStorageKey(target),
      label: target.label ?? '拖拽调整分栏宽度'
    });
  }
  return list;
});

function handleAt(leftKey: string): HandleSpec | undefined {
  return handles.value.find((item) => item.leftKey === leftKey);
}

/** 拖拽中间态：只更新宽度表并回写 v-model，落盘由 ReRailSplit 负责 */
function onWidth(spec: HandleSpec, value: number): void {
  const col = columnByKey(spec.targetKey);
  if (!col || col.resizable === false) return;
  const next = Math.round(clamp(value, spec.min, spec.max));
  if (widths[col.key] === next) return;
  widths[col.key] = next;
  emit('update:widths', { ...widths });
}

function onResizeEnd(spec: HandleSpec, value: number): void {
  onWidth(spec, value);
  emit('resize-end', { ...widths });
}

defineExpose({
  /** 某栏当前宽度（px）；`flex` 栏返回 0 */
  widthOf,
  /** 直接改某栏宽度（业务侧联动时用，例如折叠按钮把左栏改到 44） */
  setColumnWidth(key: string, value: number): void {
    const col = columnByKey(key);
    if (!col) return;
    const spec = handles.value.find((item) => item.targetKey === key);
    if (spec) onWidth(spec, value);
    else if (col.resizable !== false) {
      widths[key] = Math.round(clamp(value, col.min ?? DEFAULT_MIN, col.max ?? DEFAULT_MAX));
      emit('update:widths', { ...widths });
    }
  }
});
</script>

<template>
  <div
    ref="rootEl"
    class="re-rail-columns"
    :class="{
      're-rail-columns--stacked': isStacked,
      [`re-rail-columns--variant-${variant}`]: true
    }"
  >
    <template v-for="(col, index) in visibleColumns" :key="col.key">
      <section
        class="re-rail-columns__col"
        :class="`re-rail-columns__col--${col.key}`"
        :data-column="col.key"
        :aria-label="col.label"
        :style="columnStyle(col)"
      >
        <slot :name="`col-${col.key}`" :column="col" :index="index" />
      </section>

      <ReRailSplit
        v-if="handleAt(col.key)"
        class="re-rail-columns__split"
        :width="handleAt(col.key)!.width"
        :min="handleAt(col.key)!.min"
        :max="handleAt(col.key)!.max"
        :default-width="handleAt(col.key)!.defaultWidth"
        :storage-key="handleAt(col.key)!.storageKey"
        :reverse="handleAt(col.key)!.reverse"
        :variant="variant"
        :right-min="0"
        :label="handleAt(col.key)!.label"
        :title="`${handleAt(col.key)!.label}（双击复位）`"
        @update:width="(value: number) => onWidth(handleAt(col.key)!, value)"
        @resize-start="emit('resize-start')"
        @resize-end="(value: number) => onResizeEnd(handleAt(col.key)!, value)"
      />
    </template>
  </div>
</template>

<style scoped>
.re-rail-columns {
  display: flex;
  flex: 1 1 auto;
  align-items: stretch;
  width: 100%;
  min-width: 0;
  min-height: 0;
}

.re-rail-columns__col {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

/* 窄屏堆叠：每栏占满宽度，手柄由模板收起 */
.re-rail-columns--stacked {
  flex-direction: column;
}

.re-rail-columns--stacked .re-rail-columns__col {
  flex: 1 1 auto;
  width: 100%;
  min-width: 0;
}

.re-rail-columns__split {
  flex: none;
}
</style>
