<script setup lang="ts">
/**
 * ReTable 视图模式（layout="view"）
 *
 * 与卡片模式的区别：视图模式按「行」渲染（一条一整块横向信息），
 * 适合主机列表、告警列表这类"一行要看完关键信息"的场景；
 * 卡片模式按「卡片」渲染（多列栅格 + 封面），适合图文混排。
 *
 * 两种模式都提供默认模板，并支持插槽整体替换：
 *   - 默认模板：未传 #view 时按 columns（可被 layout.fields 覆盖）渲染
 *     标题 / 副标题 / 标签 chip / 「标签 值」字段流
 *   - #view 插槽：调用方完全接管单条视图的 DOM
 *
 * 能力：checkbox 选择、右键菜单、空态占位。
 *
 * <p>长列表虚拟化（@tanstack/vue-virtual）：行按 minHeight 契约渲染、
 * 实际高度随内容变化，只渲染视口 ± overscan 的行，估计高度由 measureElement
 * 实测纠偏。超过阈值（48 行）才启用，未达阈值行为与虚拟化引入前一致。</p>
 */
import { computed, onBeforeUnmount, ref, watch, type PropType } from "vue";
import { ElCheckbox, ElEmpty } from "element-plus";
import { useVirtualizer, type VirtualItem } from "@tanstack/vue-virtual";
import type { ReTableColumn, ReTableContextMenuItem, ReTableContextMenuContext, ReViewField, ReViewLayoutProps } from "./types";
import ReEmpty from "../ReEmpty/ReEmpty.vue";
import ReRibbon from "../ReRibbon/ReRibbon.vue";

defineOptions({ name: "ReTableView" });

const props = withDefaults(
  defineProps<{
    /** 行数据 */
    rows?: Array<Record<string, unknown>>;
    /** 列定义（未传 layout.fields 时用它推导字段） */
    columns?: ReTableColumn[];
    /** 视图模式专属属性 */
    layout?: ReViewLayoutProps;
    /** 行 key 字段 */
    rowKey?: string;
    /** 是否显示 checkbox */
    selectable?: boolean;
    /** 选中交互形态：checkbox（默认，勾选框+全选栏）/ ribbon（右上角绸带点击切换） */
    selectMode?: "checkbox" | "ribbon";
    /** 外部选中行 key 集合（主组件持有跨页选中时按它同步，清空勾选也走这里） */
    selectedRowKeys?: string[];
    /** 右键菜单项（有值才接管右键） */
    contextMenu?: ReTableContextMenuItem[];
    /** 空数据提示文字 */
    emptyText?: string;
    /** 序号起始偏移（分页场景由主组件传 (page-1)*pageSize） */
    indexOffset?: number;
  }>(),
  {
    rows: () => [],
    columns: () => [],
    layout: () => ({}),
    rowKey: "id",
    selectable: false,
    selectMode: "checkbox",
    selectedRowKeys: undefined,
    contextMenu: () => [],
    emptyText: "暂无数据",
    indexOffset: 0,
  },
);

const emit = defineEmits<{
  (e: "row-click", row: Record<string, unknown>): void;
  (e: "selection-change", rows: Record<string, unknown>[]): void;
  (e: "context-menu", ctx: ReTableContextMenuContext): void;
  (e: "scroll-bottom"): void;
}>();

/** 选中行 key 集合 */
const selectedKeys = ref<Set<string>>(new Set());

/**
 * 外部选中集合同步（主组件持有跨页选中）。
 *
 * <p>ReTable 的勾选真相在它自己的 selectedRowsMap 里：批量提交后调用
 * `tableRef.clearSelection()` 只清得掉那份 map，视图层的 checkbox 若不同步就会
 * 留成「已勾但不计入批量」的假状态。因此 selectedRowKeys 有值即按它为唯一真相。</p>
 */
watch(
  () => props.selectedRowKeys,
  (keys) => {
    if (!keys) return;
    selectedKeys.value = new Set(keys.map((k) => String(k)));
  },
  { immediate: true },
);

/** 行 key 取值（rowKey 为空时退回索引） */
function keyOfRow(row: Record<string, unknown>, index: number): string {
  const raw = props.rowKey ? row[props.rowKey] : undefined;
  return raw == null ? `#${index}` : String(raw);
}

/** 是否选中 */
function isRowSelected(row: Record<string, unknown>, index: number): boolean {
  return selectedKeys.value.has(keyOfRow(row, index));
}

/** 切换单行选中 */
function toggleRow(row: Record<string, unknown>, index: number, val?: boolean): void {
  const key = keyOfRow(row, index);
  const next = val ?? !selectedKeys.value.has(key);
  if (next) selectedKeys.value.add(key);
  else selectedKeys.value.delete(key);
  emitSelection();
}

/** 全选状态 */
const isAllSelected = computed(() => props.rows.length > 0 && props.rows.every((row, i) => isRowSelected(row, i)));

/** 半选状态 */
const isIndeterminate = computed(() => {
  const count = props.rows.filter((row, i) => isRowSelected(row, i)).length;
  return count > 0 && count < props.rows.length;
});

/** 已选数量 */
const selectedCount = computed(() => props.rows.filter((row, i) => isRowSelected(row, i)).length);

/** 切换全选 */
function onToggleAll(val: boolean): void {
  selectedKeys.value = new Set();
  if (val) props.rows.forEach((row, i) => selectedKeys.value.add(keyOfRow(row, i)));
  emitSelection();
}

/** 抛出选中行 */
function emitSelection(): void {
  emit(
    "selection-change",
    props.rows.filter((row, i) => isRowSelected(row, i)),
  );
}

/** 空数据判定 */
const isEmpty = computed(() => props.rows.length === 0);

/** 滚动触底：发射 scroll-bottom（供父级滚动分页消费） */
const SCROLL_BOTTOM_GAP = 40;
function onListScroll(e: Event): void {
  const el = e.target as HTMLElement;
  if (!el) return;
  if (el.scrollTop + el.clientHeight >= el.scrollHeight - SCROLL_BOTTOM_GAP) {
    emit("scroll-bottom");
  }
}

/**
 * 视图模式虚拟化（@tanstack/vue-virtual）。
 *
 * <p>按「行」做单轴窗口化：行按 layout.minHeight 契约渲染、实际高度随内容
 * 变化，只渲染视口 ± overscan 的行，估计高度由 measureElement 实测纠偏。
 * 超过阈值（48 行）才启用，未达阈值保持全量渲染（行为与虚拟化引入前一致）。</p>
 */
const VIEW_VIRTUAL_GT = 48;
const listRef = ref<HTMLElement | null>(null);

/**
 * 列表可用高度：仅在有实测高度时才虚拟化。
 *
 * <p>父容器尚未布局（高度 0）而行数已超阈值时，虚拟化窗口算出来是空数组，
 * 列表会整片空白——此时退回全量渲染，等高度真正有了再启用虚拟化。</p>
 */
const listHeight = ref(0);
let listObserver: ResizeObserver | null = null;

const virtualActive = computed(() => props.rows.length > VIEW_VIRTUAL_GT && listHeight.value > 0);

watch(
  listRef,
  (el) => {
    listObserver?.disconnect();
    listObserver = null;
    listHeight.value = el ? el.clientHeight : 0;
    if (el && typeof ResizeObserver === "function") {
      listObserver = new ResizeObserver(() => {
        listHeight.value = el.clientHeight;
      });
      listObserver.observe(el);
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  listObserver?.disconnect();
  listObserver = null;
});

const virtualizer = useVirtualizer(
  computed(() => ({
    count: props.rows.length,
    getScrollElement: () => listRef.value,
    estimateSize: () => props.layout.minHeight ?? 72,
    overscan: 2,
  })),
);

interface VisibleRow {
  row: Record<string, unknown>;
  /** 全局行下标（序号 / 右键菜单 / #view 插槽 index 沿用原语义） */
  index: number;
  /** 虚拟化时行的绝对定位样式；全量渲染时为 null */
  pos: Record<string, string> | null;
}

const visibleRows = computed<VisibleRow[]>(() => {
  if (!virtualActive.value) {
    return props.rows.map((row, index) => ({ row, index, pos: null }));
  }
  const items = virtualizer.value.getVirtualItems();
  // 虚拟化还没测出行（容器刚布局、首帧测量未完成）时退回全量渲染：
  // 否则「有数据但一行都不显示」会把整张列表变成空白。
  if (items.length === 0 && props.rows.length > 0) {
    return props.rows.map((row, index) => ({ row, index, pos: null }));
  }
  return items
    .map((item: VirtualItem) => ({
      row: props.rows[item.index] ?? {},
      index: item.index,
      pos: {
        position: "absolute",
        top: "0",
        left: "0",
        right: "0",
        width: "100%",
        transform: `translateY(${item.start}px)`,
      },
    }));
});

/** 渲染字段：未传 layout.fields 时用 columns 推导（跳过隐藏列） */
const fields = computed<ReViewField[]>(() => {
  const custom = props.layout.fields;
  const base: ReViewField[] =
    custom && custom.length > 0
      ? custom
      : (props.columns ?? [])
          .filter((c) => !c.hidden)
          .map((c) => ({ prop: c.prop, label: c.label }));
  const order = props.layout.fieldOrder;
  if (!order || order.length === 0) return base;
  const map = new Map(base.map((f) => [f.prop, f] as const));
  return order.map((p) => map.get(p)).filter((f): f is ReViewField => Boolean(f)).concat(base.filter((f) => !order.includes(f.prop)));
});

/** 主标题字段：显式 title 优先；否则第一个"有值"的非标签字段（跳过空列） */
const titleField = computed<ReViewField | undefined>(() => {
  const explicit = fields.value.find((f) => f.title);
  if (explicit) return explicit;
  return fields.value.find((f) => f.type !== "tag" && !isBlank(f));
});

/** 字段在该行为空（渲染会变成 "-"） */
function isBlank(field: ReViewField): boolean {
  // 无行数据时无法判断，按"有列即可"处理，交由模板渲染
  if (!props.rows.length) return false;
  return props.rows.every((row) => {
    const v = row[field.prop];
    return v == null || v === "";
  });
}

/** 副标题字段 */
const descField = computed<ReViewField | undefined>(() => fields.value.find((f) => f.desc));

/** 标签 chip 字段 */
const tagFields = computed<ReViewField[]>(() => fields.value.filter((f) => f.tag || f.type === "tag"));

/** 信息流字段（去掉标题/副标题/标签） */
const bodyFields = computed<ReViewField[]>(() =>
  fields.value.filter((f) => f !== titleField.value && f !== descField.value && !tagFields.value.includes(f)),
);

/** 字段值渲染（支持 layout.fields.render） */
function renderValue(row: Record<string, unknown>, field: ReViewField): string {
  const value = row[field.prop];
  if (field.render) return field.render(row, value);
  if (value == null || value === "") return "-";
  return String(value);
}

/** chip 文本（标签字段的值为空时回退标签名） */
function renderTag(row: Record<string, unknown>, field: ReViewField): string {
  const value = row[field.prop];
  if (value == null || value === "") return field.label ?? "";
  return String(value);
}

/** 单行点击 */
function onRowClick(row: Record<string, unknown>): void {
  emit("row-click", row);
}

/** 单行右键（无菜单配置时不拦截默认行为） */
function onRowContextmenu(row: Record<string, unknown>, index: number, event: MouseEvent): void {
  if (!props.contextMenu || props.contextMenu.length === 0) return;
  event.preventDefault();
  emit("context-menu", { row, rowIndex: index, event });
}

/** 序号文本 */
function indexText(index: number): string {
  return String((props.layout.indexStart ?? 1) + props.indexOffset + index).padStart(2, "0");
}
/** 虚拟列表 measureElement 的 ref 包装：Vue 的 ref 回调要求 VNodeRef，这里收敛为 Element。 */
const measureVirtualItem = (el: unknown) => {
  if (virtualActive.value && el) virtualizer.value.measureElement(el as Element);
};
</script>

<template>
  <div class="re-table__view-layout" :class="{ 're-table__view-layout--empty': isEmpty }">
    <!-- 全选栏：仅 checkbox 模式（ribbon 模式改为逐行右上角绸带点击切换） -->
    <div v-if="selectable && selectMode === 'checkbox' && !isEmpty" class="re-table__view-select-all">
      <ElCheckbox :model-value="isAllSelected" :indeterminate="isIndeterminate" @change="(v: any) => onToggleAll(!!v)">
        全选 ({{ selectedCount }}/{{ rows.length }})
      </ElCheckbox>
    </div>

    <!-- 空数据：占满可用高度，与表格空态视觉一致 -->
    <div v-if="isEmpty" class="re-table__view-empty">
      <ReEmpty layout="plot" :description="emptyText" />
    </div>

    <div v-else ref="listRef" class="re-table__view-list" @scroll="onListScroll">
      <!-- 虚拟化时撑出真实总高，行绝对定位落位；全量渲染时无外层高度约束。
           flex:none 不能省：列表容器是纵向 flex，占位 wrapper 若按默认
           flex-shrink:1 会被压缩到容器高度，滚动范围塌陷（实测 3600px 占位
           被压到 486px，50 行只能滚 162px）。 -->
      <div
        :style="
          virtualActive
            ? { height: `${virtualizer.getTotalSize()}px`, position: 'relative', flex: 'none' }
            : undefined
        "
      >
        <div
          v-for="item in visibleRows"
          :key="keyOfRow(item.row, item.index)"
          :ref="virtualActive ? measureVirtualItem : undefined"
          class="re-table__view-item"
          :class="{ 're-table__view-item--selected': isRowSelected(item.row, item.index) }"
          :style="[
            {
              minHeight: `${layout.minHeight ?? 72}px`,
              borderRadius: `${layout.radius ?? 12}px`,
              background: layout.background ?? 'var(--el-bg-color-overlay)',
              cursor: layout.hoverable === false ? 'default' : 'pointer',
            },
            item.pos,
          ]"
          @click="onRowClick(item.row)"
          @contextmenu="(e: MouseEvent) => onRowContextmenu(item.row, item.index, e)"
        >
          <!-- 序号 -->
          <span v-if="layout.showIndex !== false" class="re-table__view-index">{{ indexText(item.index) }}</span>

          <!-- 选择：checkbox 形态（ribbon 形态见下方右上角绸带） -->
          <ElCheckbox
            v-if="selectable && selectMode === 'checkbox'"
            class="re-table__view-check"
            :model-value="isRowSelected(item.row, item.index)"
            @click.stop
            @change="(v: any) => toggleRow(item.row, item.index, !!v)"
          />

          <!-- 选择：ribbon 形态——右上角绸带（外观）+ 覆盖命中区（ReRibbon 本体 pointer-events:none，点不动） -->
          <div v-if="selectable && selectMode === 'ribbon'" class="re-table__view-ribbon">
            <ReRibbon
              :text="isRowSelected(item.row, item.index) ? '已选' : '选择'"
              :type="isRowSelected(item.row, item.index) ? 'success' : 'info'"
              size="small"
              position="top-right"
              :folded="false"
            />
            <button
              type="button"
              class="re-table__view-ribbon-hit"
              :aria-label="isRowSelected(item.row, item.index) ? '取消选择' : '选择该行'"
              :aria-pressed="isRowSelected(item.row, item.index)"
              @click.stop="toggleRow(item.row, item.index)"
            />
          </div>

          <!-- 主体：默认模板 或 #view 插槽整体替换 -->
          <div class="re-table__view-body">
            <slot
              name="view"
              :row="item.row"
              :index="item.index"
              :selected="isRowSelected(item.row, item.index)"
              :toggle="(v?: boolean) => toggleRow(item.row, item.index, v)"
              :fields="bodyFields"
              :title-field="titleField"
              :desc-field="descField"
              :tag-fields="tagFields"
              :render="renderValue"
            >
              <div class="re-table__view-head">
                <span v-if="titleField" class="re-table__view-title">{{ renderValue(item.row, titleField) }}</span>
                <span v-if="descField" class="re-table__view-desc">{{ renderValue(item.row, descField) }}</span>
                <span v-if="tagFields.length" class="re-table__view-tags">
                  <span v-for="f in tagFields" :key="f.prop" class="re-table__view-tag">{{ renderTag(item.row, f) }}</span>
                </span>
              </div>
              <div v-if="bodyFields.length" class="re-table__view-fields">
                <span v-for="f in bodyFields" :key="f.prop" class="re-table__view-field" :style="f.width ? { width: `${f.width}px` } : undefined">
                  <span v-if="f.label" class="re-table__view-field-label">{{ f.label }}</span>
                  <span class="re-table__view-field-value" :class="{ 'is-time': f.type === 'time' }">{{ renderValue(item.row, f) }}</span>
                </span>
              </div>
            </slot>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style>
/* ============ 视图模式（layout="view"） ============ */
.re-table__view-layout {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
}
.re-table__view-layout--empty {
  justify-content: center;
}
.re-table__view-select-all {
  display: flex;
  align-items: center;
  padding: 0 2px 8px;
}
.re-table__view-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 1;
  min-height: 320px;
}
/* 空态图按 ReEmpty 自己的设计尺寸渲染：宽 100%（窄容器自适应）、上限 336px，
   高度由 hairline 的 aspect-ratio: 5/4 锁死，flex 居中。
   ⚠ 这里**不要**再写 `--re-empty-figure-width: 100%` + `height: 100%`：
   --re-empty-aspect-ratio 在 ReEmpty / hairline 里没有任何消费方（hairline 固定
   aspect-ratio: 5/4），只把宽度放开到容器宽的效果是「高度 = 宽度 × 4/5」——
   1100px 宽的空块会把图画成 1100×880，整页被撑高、图溢出可视区
   （2026-11-27 logger 检索页实测：空态图被放大到约一千像素高）。 */
.re-table__view-empty > .re-empty__figure {
  max-height: 100%;
}
.re-table__view-list {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  overflow: auto;
  padding-right: 2px;
  min-height: 0;
}
.re-table__view-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  border: 1px solid var(--el-border-color-lighter);
  box-shadow: 0 1px 2px rgb(0 0 0 / 3%);
  transition:
    border-color var(--rt-duration, 200ms) var(--rt-ease, ease),
    box-shadow var(--rt-duration, 200ms) var(--rt-ease, ease),
    background-color var(--rt-duration, 200ms) var(--rt-ease, ease),
    transform var(--rt-duration, 200ms) var(--rt-ease, ease);
}
.re-table__view-item:hover {
  border-color: color-mix(in srgb, var(--el-color-primary) 42%, var(--el-border-color));
  box-shadow: 0 8px 20px -12px rgb(0 0 0 / 32%);
  transform: translateY(-1px);
}
.re-table__view-item--selected {
  border-color: color-mix(in srgb, var(--el-color-primary) 55%, var(--el-border-color));
  background: color-mix(in srgb, var(--el-color-primary) 6%, var(--el-bg-color-overlay));
}
/* 选中态只由行内 checkbox + 底色表达，不再画左缘主色竖条（绸带感）：勾选框才是唯一
   可点入口，竖条会让人以为「点了行就变绸带」而不是勾选。 */
.re-table__view-item--selected:hover {
  transform: translateY(-1px);
}
.re-table__view-index {
  flex: none;
  width: 26px;
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.5px;
  color: var(--el-text-color-placeholder);
}
.re-table__view-check {
  flex: none;
}
/* ribbon 形态：绸带贴右上角（外观）+ 覆盖命中区（ReRibbon 本体 pointer-events:none，点不动） */
.re-table__view-item > .re-table__view-ribbon {
  position: absolute;
  top: 0;
  right: 0;
  width: 76px;
  height: 30px;
  overflow: visible;
  z-index: 2;
}
.re-table__view-ribbon-hit {
  position: absolute;
  inset: 0;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
}
.re-table__view-ribbon-hit:focus-visible {
  outline: none;
  box-shadow: inset 0 0 0 2px var(--el-color-primary);
}
.re-table__view-item:has(> .re-table__view-ribbon) {
  padding-right: 76px;
}
.re-table__view-body {
  flex: 1;
  min-width: 0;
}
.re-table__view-head {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.re-table__view-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 100%;
}
.re-table__view-item:hover .re-table__view-title {
  color: var(--el-color-primary);
}
.re-table__view-desc {
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.re-table__view-tags {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}
.re-table__view-tag {
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 12px;
  line-height: 18px;
  color: var(--el-color-primary);
  background: color-mix(in srgb, var(--el-color-primary) 12%, transparent);
  border: 1px solid color-mix(in srgb, var(--el-color-primary) 26%, transparent);
}
.re-table__view-fields {
  display: flex;
  align-items: center;
  gap: 8px 18px;
  flex-wrap: wrap;
  margin-top: 6px;
}
.re-table__view-field {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  min-width: 0;
}
.re-table__view-field-label {
  color: var(--el-text-color-placeholder);
  flex: none;
}
.re-table__view-field-value {
  color: var(--el-text-color-regular);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.re-table__view-field-value.is-time {
  font-variant-numeric: tabular-nums;
}

@media (prefers-reduced-motion: reduce) {
  .re-table__view-item {
    transition: none;
  }
  .re-table__view-item:hover,
  .re-table__view-item--selected:hover {
    transform: none;
  }
}
</style>
