<template>
  <ElPopover
    v-model:visible="isOpen"
    :width="popoverWidthReal"
    popper-class="re-select-modern__popper"
    placement="bottom-start"
    :offset="8"
    :fallback-placements="['top-start', 'top-end', 'bottom-end']"
    :persistent="false"
    :disabled="disabled"
    trigger="click"
  >
    <template #reference>
      <button
        ref="triggerRef"
        type="button"
        class="re-select-modern__trigger"
        :class="[
          `re-select-modern__trigger--${controlSize}`,
          {
            'is-open': isOpen,
            'is-compact': compact,
            'is-selected': hasSelection,
            'is-disabled': disabled,
          },
        ]"
        :disabled="disabled"
        :aria-haspopup="true"
        :aria-expanded="isOpen"
        @keydown="onTriggerKeydown"
      >
        <span v-if="$slots.trigger" class="re-select-modern__trigger-leading">
          <slot name="trigger" />
        </span>
        <ReIcon
          v-else-if="triggerIconName"
          :name="triggerIconName"
          :size="triggerIconSize"
          class="re-select-modern__trigger-avatar"
          :class="{ 'is-new': triggerSwapping }"
        />
        <span class="re-select-modern__trigger-text" :class="{ 'is-new': triggerSwapping }">
          <span class="re-select-modern__trigger-label" :class="{ 'is-placeholder': !hasSelection }">
            {{ triggerLabel || placeholder }}
          </span>
          <span v-if="triggerDescription" class="re-select-modern__trigger-desc">{{ triggerDescription }}</span>
        </span>
        <svg
          class="re-select-modern__arrow"
          :class="{ 'is-up': isOpen }"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          width="14"
          height="14"
          aria-hidden="true"
        >
          <polyline points="6 9 10 13 14 9" />
        </svg>
      </button>
    </template>

    <div class="re-select-modern__dropdown">
      <slot name="header" />

      <div v-if="title || (multiple && selectedCount)" class="re-select-modern__head">
        <span v-if="title" class="re-select-modern__title">{{ title }}</span>
        <span v-else class="re-select-modern__title">已选</span>
        <span v-if="multiple && selectedCount" class="re-select-modern__count" :aria-label="`已选 ${selectedCount} 项`">{{ selectedCount }}</span>
      </div>

      <div v-if="multiple && bulkActions" class="re-select-modern__bulk">
        <button type="button" class="re-select-modern__bulk-btn" @click="selectAll">全选</button>
        <span class="re-select-modern__bulk-sep" aria-hidden="true"></span>
        <button type="button" class="re-select-modern__bulk-btn" @click="invertSelection">反选</button>
      </div>

      <div v-if="filterable" class="re-select-modern__search">
        <ReIcon name="Search" :size="14" class="re-select-modern__search-icon" />
        <input
          ref="searchInputRef"
          v-model="searchText"
          class="re-select-modern__search-input"
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-autocomplete="list"
          :aria-controls="listboxId"
          :aria-activedescendant="actDescendant"
          :placeholder="placeholder"
          @keydown="onSearchKeydown"
        />
        <kbd class="re-select-modern__search-kbd" aria-hidden="true">{{ kbdHint }}</kbd>
      </div>

      <!-- 结果计数/空结果（#429 口径：搜索词非空时以 role=status 播报） -->
      <div v-if="filterable && searchText.trim()" class="re-select-modern__result-summary" role="status">
        {{ resultSummary }}
      </div>

      <!-- 最近区（#027 口径：搜索词为空时显示；选中即记历史由父层负责，这里只上抛事件） -->
      <div
        v-if="historyVisible && !searchText.trim()"
        class="re-select-modern__history"
      >
        <div class="re-select-modern__history-head">
          <span>{{ historyLabel }}</span>
          <button
            type="button"
            class="re-select-modern__history-clear"
            :disabled="disabled"
            @mousedown.prevent
            @click.stop="emit('clear-history')"
          >
            清空
          </button>
        </div>
        <div class="re-select-modern__history-list" role="listbox" :aria-label="historyLabel">
          <button
            v-for="opt in historyOptions"
            :key="`hist-${opt.value}`"
            type="button"
            role="option"
            :aria-selected="isSelected(opt)"
            class="re-select-modern__history-item"
            :class="{
              'is-selected': isSelected(opt),
              'is-disabled': opt.disabled,
            }"
            :disabled="disabled || opt.disabled"
            @mousedown.prevent
            @click.stop="emit('pick-history', opt)"
          >
            <ReStateIcon
              v-if="hasOptionIcon(opt)"
              class="re-select-modern__option-icon"
              :active="isSelected(opt)"
              :icon="(opt.icon as string) || undefined"
              :active-icon="(opt.activeIcon as string) || undefined"
              :inactive-icon="(opt.inactiveIcon as string) || undefined"
              :preset="(opt.preset as string) || undefined"
              :size="20"
            />
            <span v-else-if="opt.image" class="re-select-modern__option-icon">
              <img :src="opt.image" alt="" />
            </span>
            <span class="re-select-modern__history-label">{{ opt.label }}</span>
            <span
              class="re-select-modern__history-remove"
              role="button"
              tabindex="-1"
              :aria-label="`移除最近：${opt.label}`"
              :title="`移除：${opt.label}`"
              @mousedown.prevent
              @click.stop="emit('remove-history', opt.value as string | number)"
            >
              ×
            </span>
          </button>
        </div>
      </div>

      <!-- 创建行（#473 口径：搜索词无完全相等项时置顶，Enter/点击建项；重复建已存在值由父层 bump） -->
      <button
        v-if="createCandidateLocal && !loading"
        type="button"
        class="re-select-modern__create-row"
        :class="{ 'is-bump': createBump }"
        :disabled="disabled"
        @mousedown.prevent
        @click.stop="emit('create-item', createCandidateLocal)"
      >
        <span class="re-select-modern__create-plus" aria-hidden="true">+</span>
        <span class="re-select-modern__create-text">新建「{{ createCandidateLocal }}」</span>
        <kbd class="re-select-modern__create-kbd">Enter</kbd>
      </button>

      <div v-if="loading" class="re-select-modern__loading">
        <span class="re-select-modern__spinner" aria-hidden="true"></span>
        <span>加载中…</span>
      </div>

      <div
        v-else-if="groupedOptions.length"
        :id="listboxId"
        class="re-select-modern__list"
        role="listbox"
        :aria-label="title || placeholder"
      >
        <template v-for="(group, gIdx) in groupedOptions" :key="gIdx">
          <div v-if="group.label" class="re-select-modern__group-title">{{ group.label }}</div>
          <div
            v-for="opt in group.items"
            :key="String(opt.value)"
            :id="optionDomId(opt.value)"
            :data-value="String(opt.value)"
            role="option"
            :aria-selected="isSelected(opt)"
            class="re-select-modern__option"
            :class="{
              'is-selected': isSelected(opt),
              'is-act': actValue !== undefined && String(actValue) === String(opt.value),
              'is-disabled': opt.disabled,
              'is-premium': Boolean(opt.premium),
            }"
            :style="{ '--i': optionIndexMap.get(opt.value) ?? 0 }"
            :title="opt.tip"
            @mouseenter="actValue = opt.value"
            @click="toggle(opt)"
          >
            <slot name="option" :opt="opt" :selected="isSelected(opt)" :toggle="toggle">
              <span v-if="opt.image" class="re-select-modern__option-icon">
                <img :src="opt.image" alt="" />
              </span>
              <ReStateIcon
                v-else-if="hasOptionIcon(opt)"
                class="re-select-modern__option-icon"
                :active="isSelected(opt)"
                :icon="(opt.icon as string) || undefined"
                :active-icon="(opt.activeIcon as string) || undefined"
                :inactive-icon="(opt.inactiveIcon as string) || undefined"
                :preset="(opt.preset as string) || undefined"
                :size="20"
              />
              <ReIcon
                v-else-if="opt.icon"
                :name="opt.icon as string"
                :size="20"
                class="re-select-modern__option-icon"
              />

              <div class="re-select-modern__option-body">
                <div class="re-select-modern__option-main">
                  <span class="re-select-modern__option-label" v-html="highlight(opt.label)"></span>
                  <span v-if="opt.tag" class="re-select-modern__option-tag" :style="tagStyle(opt)">
                    {{ opt.tag }}
                  </span>
                  <span v-else-if="opt.premium" class="re-select-modern__option-tag re-select-modern__option-tag--premium">
                    高级
                  </span>
                  <span v-if="opt.meta" class="re-select-modern__option-meta-right">{{ opt.meta }}</span>
                </div>
                <div v-if="opt.description || opt.consumption" class="re-select-modern__option-meta">
                  <span v-if="opt.description" class="re-select-modern__option-desc">{{ opt.description }}</span>
                  <span v-if="opt.consumption" class="re-select-modern__option-consumption">
                    {{ opt.consumption }}
                  </span>
                </div>
              </div>

              <span v-if="isSelected(opt)" class="re-select-modern__check" aria-hidden="true">
                <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="2 6 5 9 10 3" />
                </svg>
              </span>
            </slot>
          </div>
        </template>
      </div>

      <div v-else class="re-select-modern__empty">
        <ReIcon name="Box" :size="28" />
        <span>{{ emptyText }}</span>
      </div>

      <slot name="footer" />
    </div>
  </ElPopover>
</template>

<script setup lang="ts">
/**
 * ModernLayout —— ReSelect 的富面板布局（唯一的现代化布局）
 *
 * 结构：底部固定触发栏（圆角描边控件）+ 点击后浮出的面板。
 * 面板内纵向排列选项条目：图标 / 标签 / 标签 chip / 描述 / 消耗 / 对勾；
 * 搜索、分组、最近（recent）、新建项与批量选择都在这一层。
 *
 * 视觉口径（koi 令牌，随 html.dark 自动切换）：
 *   - 颜色只走 {@code --bg-*} / {@code --border-*} / {@code --text-*} / {@code --brand-*} / {@code --status-*}，
 *     不写死 hex / rgb；品牌浅底用 {@code color-mix(--brand-500 n%, transparent)} 派生；
 *   - 圆角走 {@code --radius-lg}（触发栏）与 {@code --radius-xl}（面板），阴影走 {@code --shadow-sm} / {@code --shadow-overlay}；
 *   - 触发栏为卡片式：1px 描边 + 顶部内高光 + 极淡投影，展开/聚焦换品牌描边 + {@code --focus-ring}；
 *     单选且选项带 description 时回显两行（主标题 + 说明），高度升到 {@code --control-height-lg}；
 *   - 悬停用条目自身底色 {@code --bg-hover}，选中态 9% 品牌浅底 + 品牌色文字 + 右侧对勾；
 *   - 图标位统一为圆角方块 {@code --radius-md}，选中后转 {@code --brand-100} 底，与 square 布局同一语言。
 *
 * 选项支持「两态图标」：{@code activeIcon} / {@code inactiveIcon} / {@code preset}
 * 任一非空即走 {@link ReStateIcon} 的动画切换，{@code icon} 作为兜底。
 *
 * 用法：
 *   <ReSelect
 *     layout="modern"
 *     title="模型"
 *     :data="[
 *       { label: 'Seedream 4.5', value: 'sd45', description: '旗舰出图', tag: '升级', premium: true, consumption: '专业出图・4 倍消耗' },
 *       { label: 'GPT-4o', value: 'gpt4o', description: '通用推理' },
 *     ]"
 *     v-model="selected"
 *   />
 */
import { computed, ref, watch, onMounted, onBeforeUnmount, nextTick } from "vue";
import { ElPopover } from "element-plus";
import ReIcon from "../../ReIcon";
import ReStateIcon from "../../ReStateIcon/StateIcon.vue";
import "../../shared/re-surface.css";
import type { ReSelectSize } from "../types";

defineOptions({ name: "ReSelectModern", inheritAttrs: true });

interface ModernOption {
  label: string;
  value: string | number;
  disabled?: boolean;
  /** 左侧图标名（Element Plus / Iconify / HTTP 图床 URL） */
  icon?: string;
  /** 选中态图标名（两态图标，缺省回退到 icon） */
  activeIcon?: string;
  /** 未选中态图标名（两态图标，缺省回退到 icon） */
  inactiveIcon?: string;
  /** 内置图标集名（sunmoon / check / star / bell / arrow / anim） */
  preset?: string;
  /** 左侧图片地址（HTTP URL，优先于 icon 显示） */
  image?: string;
  /** 悬停提示 */
  tip?: string;
  description?: string;
  tag?: string;
  tagColor?: string;
  premium?: boolean;
  consumption?: string;
  group?: string;
  /** 行内右侧元数据（如"Designer"、"4.2 MB"），与标签同一强，靠 margin-left:auto 贴右 */
  meta?: string;
  [key: string]: unknown;
}

const props = withDefaults(
  defineProps<{
    options?: ModernOption[];
    multiple?: boolean;
    disabled?: boolean;
    loading?: boolean;
    filterable?: boolean;
    placeholder?: string;
    /** 面板顶部分类标题 */
    title?: string;
    /** 面板宽度（缺省随触发栏实测宽度） */
    popoverWidth?: number;
    /** 紧凑模式：触发栏宽度自适应选中文字 */
    compact?: boolean;
    /** 多选时是否显示全选 / 反选 */
    bulkActions?: boolean;
    /** 最近历史项（由父层 ReSelect 解析 id 并回显 label，这里只负责展示与上抛事件） */
    historyOptions?: ModernOption[];
    /** 最近区标题（默认「最近」） */
    historyLabel?: string;
    /** 最近区是否可见（启用 + 有key + 有可回显项 + 非搜索态由父层判定） */
    historyVisible?: boolean;
    /** 是否允许创建（allow-create；候选文本由本组件按内部搜索词计算） */
    allowCreate?: boolean;
    /** 创建行 bump 反馈（重复建已存在值时父层置真，这里只做一帧动画） */
    createBump?: boolean;
    /**
     * 控件尺寸档位（small / default / large / mini）。
     *
     * 命名带 control 前缀是为了与 Square 布局里的「图标尺寸 size(number)」区分开：
     * 两者都叫 size 时语义完全不同，透传时极易串味。
     */
    controlSize?: ReSelectSize;
    /**
     * 触发栏图标：字符串=图标名；true=显示当前选中项的图标；false=不显示。
     */
    triggerIcon?: boolean | string;
    /** 空数据文案 */
    emptyText?: string;
  }>(),
  {
    options: () => [],
    multiple: false,
    disabled: false,
    loading: false,
    filterable: false,
    placeholder: "请选择",
    title: "",
    popoverWidth: 300,
    compact: false,
    bulkActions: false,
    historyOptions: () => [],
    historyLabel: "最近",
    historyVisible: false,
    allowCreate: false,
    createBump: false,
    controlSize: "default",
    triggerIcon: true,
    emptyText: "暂无匹配选项",
  },
);

const emit = defineEmits<{
  (e: "pick-history", opt: ModernOption): void;
  (e: "remove-history", value: string | number): void;
  (e: "clear-history"): void;
  (e: "create-item", text: string): void;
  /** 搜索词同步到父层（与 el 布局 keyword 同口径，历史区可见性/远程参数统一判定） */
  (e: "search-change", text: string): void;
}>();

const modelValue = defineModel<string | number | (string | number)[] | null>({ default: "" });

const isOpen = ref(false);
const searchText = ref("");
const searchInputRef = ref<HTMLInputElement | null>(null);
/** 触发栏内容切换动画开关（#430 的 is-new swap）：单选关闭后短暂置真 */
const triggerSwapping = ref(false);

/** 搜索快捷键提示：mac 显示 ⌘K，其余显示 Ctrl K（#429 的 .u429-kb 同口径） */
const kbdHint = computed<string>(() =>
  /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent || "") ? "⌘K" : "Ctrl K",
);

/* ===== 宽度自适应：popover 与触发栏同宽 ===== */
const triggerRef = ref<HTMLElement | null>(null);
const measuredWidth = ref(0);
const popoverWidthReal = computed(() => (measuredWidth.value > 0 ? measuredWidth.value : props.popoverWidth));
let resizeObserver: ResizeObserver | null = null;

function measureTriggerWidth() {
  if (triggerRef.value) {
    measuredWidth.value = triggerRef.value.getBoundingClientRect().width;
  }
}

onMounted(() => {
  measureTriggerWidth();
  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(() => measureTriggerWidth());
    if (triggerRef.value) resizeObserver.observe(triggerRef.value);
  }
});

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  resizeObserver = null;
});

watch(isOpen, (v) => {
  if (v) {
    nextTick(() => measureTriggerWidth());
    searchText.value = "";
  }
});

/* ===== 选中状态 ===== */
const selectedSet = computed<Set<string | number>>(() => {
  if (Array.isArray(modelValue.value)) return new Set(modelValue.value);
  if (modelValue.value !== "" && modelValue.value != null) return new Set([modelValue.value]);
  return new Set();
});

const hasSelection = computed<boolean>(() => selectedSet.value.size > 0);

const selectedCount = computed<number>(() => {
  if (Array.isArray(modelValue.value)) return modelValue.value.length;
  return hasSelection.value ? 1 : 0;
});

function isSelected(opt: ModernOption): boolean {
  return selectedSet.value.has(opt.value);
}

/* ===== 键盘导航（#430 口径：act 态与 selected 态分离，列表 role=listbox） ===== */
const listboxId = `re-select-modern-list-${Math.random().toString(36).slice(2, 8)}`;
const actValue = ref<string | number | undefined>(undefined);
const actDescendant = computed<string>(() =>
  actValue.value !== undefined ? optionDomId(actValue.value) : "",
);

function optionDomId(value: string | number): string {
  return `${listboxId}-${String(value).replace(/[^\w-]/g, "_")}`;
}

/** 扁平可导航项（搜索过滤后、去掉禁用项） */
const navigableOptions = computed<ModernOption[]>(() => {
  const out: ModernOption[] = [];
  for (const g of groupedOptions.value) {
    for (const o of g.items) if (!o.disabled) out.push(o);
  }
  return out;
});

/** 打开时 act 落到当前选中项（无选中则首项）；搜索时落到首项 */
function resetAct(): void {
  const list = navigableOptions.value;
  if (!list.length) {
    actValue.value = undefined;
    return;
  }
  const sel = selectedOption.value;
  const hit = sel ? list.find((o) => o.value === sel.value) : undefined;
  actValue.value = (hit ?? list[0]).value;
}

watch(isOpen, (v) => {
  if (v) void nextTick(resetAct);
  // 重新打开时清掉上次的延迟关闭（触发栏二次点击以打开为准）
  if (v && closeTimer) {
    clearTimeout(closeTimer);
    closeTimer = null;
  }
});

watch(searchText, (v) => {
  emit("search-change", v);
  if (isOpen.value) resetAct();
});

// act 移动后把对应行滚进视口（长列表键盘导航不丢行）
watch(actValue, (v) => {
  if (v === undefined || !isOpen.value) return;
  void nextTick(() => {
    const el = document.getElementById(optionDomId(v));
    el?.scrollIntoView({ block: "nearest" });
  });
});

let closeTimer: ReturnType<typeof setTimeout> | null = null;

function toggle(opt: ModernOption) {
  if (props.disabled || opt.disabled) return;
  if (!props.multiple) {
    modelValue.value = opt.value;
    // #430 口径：选中后延迟 380ms 收起，让对勾弹入与触发栏内容 swap 看得见；
    // reduced-motion 时立即收起。期间再次点击触发栏以最后一次打开为准（清定时器）。
    if (closeTimer) clearTimeout(closeTimer);
    const delay = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 380;
    closeTimer = setTimeout(() => {
      isOpen.value = false;
      closeTimer = null;
      if (delay > 0) {
        triggerSwapping.value = true;
        void nextTick(() => {
          setTimeout(() => {
            triggerSwapping.value = false;
          }, 500);
        });
      }
    }, delay);
    return;
  }
  const cur = Array.isArray(modelValue.value) ? [...modelValue.value] : [];
  const idx = cur.indexOf(opt.value);
  if (idx >= 0) cur.splice(idx, 1);
  else cur.push(opt.value);
  modelValue.value = cur;
}

function selectAll() {
  if (props.disabled) return;
  modelValue.value = props.options.filter((o) => !o.disabled).map((o) => o.value);
}

function invertSelection() {
  if (props.disabled) return;
  const curSet = new Set(Array.isArray(modelValue.value) ? modelValue.value : []);
  modelValue.value = props.options
    .filter((o) => (o.disabled ? curSet.has(o.value) : !curSet.has(o.value)))
    .map((o) => o.value);
}

/* ===== 触发栏图标 ===== */
const selectedOption = computed<ModernOption | undefined>(() => {
  const v = modelValue.value;
  if (Array.isArray(v) || v === "" || v == null) return undefined;
  return props.options.find((o) => o.value === v);
});

/** 触发栏图标名：字符串直接用；true 时取选中项的图标；false 时不显示 */
const triggerIconName = computed<string>(() => {
  if (typeof props.triggerIcon === "string") return props.triggerIcon;
  if (!props.triggerIcon) return "";
  return (selectedOption.value?.icon as string | undefined) ?? "";
});

const triggerIconSize = computed(() => (props.controlSize === "large" ? 18 : 16));

/* ===== 选项图标判定 ===== */
function hasOptionIcon(opt: ModernOption): boolean {
  return Boolean(
    (opt.icon as string | undefined) ||
      (opt.activeIcon as string | undefined) ||
      (opt.inactiveIcon as string | undefined) ||
      (opt.preset as string | undefined),
  );
}

/** 标签配色：显式 tagColor 优先，否则走主色令牌（暗色自动跟随） */
function tagStyle(opt: ModernOption): Record<string, string> {
  const color = opt.tagColor as string | undefined;
  if (!color) return {};
  return {
    color,
    borderColor: color,
    background: `color-mix(in srgb, ${color} 12%, transparent)`,
  };
}

/* ===== 搜索过滤 ===== */
const filteredOptions = computed(() => {
  if (!searchText.value) return props.options;
  const kw = searchText.value.toLowerCase();
  return props.options.filter(
    (o) => o.label.toLowerCase().includes(kw) || (o.description ?? "").toLowerCase().includes(kw),
  );
});

/* ===== 分组 ===== */
const groupedOptions = computed(() => {
  const opts = filteredOptions.value;
  if (!opts.length) return [];
  const hasGroup = opts.some((o) => o.group);
  if (!hasGroup) return [{ label: "", items: opts }];
  const map = new Map<string, ModernOption[]>();
  const order: string[] = [];
  for (const o of opts) {
    const g = o.group ?? "";
    if (!map.has(g)) {
      map.set(g, []);
      order.push(g);
    }
    map.get(g)!.push(o);
  }
  return order.map((g) => ({ label: g, items: map.get(g)! }));
});

/**
 * 选项的扁平序号：翻卡入场动画用它做 40ms 步进延迟（--i）。
 *
 * 分组渲染下 v-for 的内层下标会在每组重置，直接用会一口气全弹出来；
 * 这里按最终渲染顺序铺平，保证跨分组也是连续阶梯。
 */
const optionIndexMap = computed<Map<string | number, number>>(() => {
  const m = new Map<string | number, number>();
  let i = 0;
  for (const g of groupedOptions.value) {
    for (const o of g.items) m.set(o.value, i++);
  }
  return m;
});

/* ===== 触发栏回显 ===== */
const triggerLabel = computed(() => {
  const list = props.options;
  const v = modelValue.value;
  if (v === null || v === undefined || v === "") return "";
  if (Array.isArray(v)) {
    return v
      .map((val) => list.find((o) => o.value === val)?.label ?? "")
      .filter(Boolean)
      .join("、");
  }
  const found = list.find((o) => o.value === v);
  return found ? found.label : "";
});

/**
 * 触发栏副标题：单选时取选中项的 description（卡片式两行回显）。
 *
 * 只在非 small/mini 档显示 —— 小尺寸控件的行高容不下第二行，
 * 而 description 属于「富选项」数据，本来就只出现在 modern 布局。
 */
const triggerDescription = computed<string>(() => {
  if (props.multiple) return "";
  if (props.controlSize === "small" || props.controlSize === "mini") return "";
  return (selectedOption.value?.description as string | undefined) ?? "";
});

/**
 * 本地创建候选：内部搜索词非空、未与现有选项 label 完全相等、且 allowCreate 开启时可建。
 * 父层 keyword 对卡片路径不生效（搜索词在子组件内），故这里按 options 自行比较。
 */
const createCandidateLocal = computed<string>(() => {
  const kw = searchText.value.trim();
  if (!props.allowCreate || !kw) return "";
  return props.options.some((o) => o.label === kw) ? "" : kw;
});

/**
 * 搜索框键盘：↑↓ 移动 act、Enter 选中 act 项（无 act 且有创建候选时建项）、Esc 关闭还焦点。
 * 输入法组字期间（isComposing / keyCode 229）不拦截，避免吞掉拼音上屏。
 */
function onSearchKeydown(e: KeyboardEvent): void {
  if (e.isComposing || e.keyCode === 229) return;
  const list = navigableOptions.value;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    if (!list.length) return;
    e.preventDefault();
    const dir = e.key === "ArrowDown" ? 1 : -1;
    const idx = actValue.value !== undefined
      ? list.findIndex((o) => String(o.value) === String(actValue.value))
      : -1;
    const next = list[(idx + dir + list.length) % list.length];
    if (next) actValue.value = next.value;
    return;
  }
  if (e.key === "Enter") {
    const target = actValue.value !== undefined
      ? list.find((o) => String(o.value) === String(actValue.value))
      : undefined;
    if (target) {
      e.preventDefault();
      toggle(target);
    } else if (createCandidateLocal.value) {
      e.preventDefault();
      emit("create-item", createCandidateLocal.value);
    }
    return;
  }
  if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    isOpen.value = false;
    triggerRef.value?.focus();
  }
}

onBeforeUnmount(() => {
  if (closeTimer) clearTimeout(closeTimer);
  closeTimer = null;
});

/**
 * 关键词高亮（#429 的 hl 同口径）：把选项 label 里命中当前搜索词的部分包成 <mark>，
 * 其余部分 HTML 转义后原样输出。搜索词为空时原样输出（也转义，label 来自数据源）。
 */
function highlight(label: string): string {
  const esc = (s: string) =>
    s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[c]);
  const kw = searchText.value.trim().toLowerCase();
  if (!kw) return esc(label);
  const idx = label.toLowerCase().indexOf(kw);
  if (idx < 0) return esc(label);
  return (
    esc(label.slice(0, idx)) + "<mark>" + esc(label.slice(idx, idx + kw.length)) + "</mark>" + esc(label.slice(idx + kw.length))
  );
}

/** 结果计数/空结果播报（#429 的 T.count / T.none 同口径）：搜索词非空时显示 */
const resultSummary = computed<string>(() => {
  const n = navigableOptions.value.length;
  return n ? `${n} 条结果` : props.emptyText || "暂无匹配选项";
});

/**
 * 触发栏 Ctrl / ⌘ + K：打开面板并把焦点放进搜索框（#429 的 Ctrl K 快捷入口）。
 * 重复按下时聚焦回搜索框；未开启 filterable 时不接管（搜索框不存在）。
 */
function onTriggerKeydown(e: KeyboardEvent): void {
  if (e.isComposing || e.keyCode === 229) return;
  if (!((e.metaKey || e.ctrlKey) && (e.key === "k" || e.key === "K"))) return;
  if (!props.filterable || props.disabled) return;
  e.preventDefault();
  isOpen.value = true;
  void nextTick(() => {
    searchInputRef.value?.focus();
  });
}
</script>

<style scoped>
/* ============================================================
 * 触发栏（底部固定控件）
 * ============================================================ */
.re-select-modern__trigger {
  display: inline-flex;
  align-items: center;
  gap: 11px;
  width: 100%;
  box-sizing: border-box;
  padding: 0 14px 0 10px;
  min-height: 52px;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-lg);
  background: var(--bg-container);
  color: var(--text-primary);
  font: inherit;
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  user-select: none;
  outline: none;
  /* 顶部内高光 + 外投影：卡片浮在页面上的体积感，不靠实色边框划界 */
  box-shadow:
    inset 0 1px 0 color-mix(in srgb, var(--text-inverse) 6%, transparent),
    var(--shadow-sm);
  /* 按下回弹走 spring 曲线（与 #430 的 .u430-tr 同参数），其余状态走 --ease-out */
  transition:
    border-color var(--duration-fast) var(--ease-out),
    background-color var(--duration-fast) var(--ease-out),
    box-shadow var(--duration-fast) var(--ease-out),
    color var(--duration-fast) var(--ease-out),
    transform 0.45s cubic-bezier(0.34, 1.7, 0.5, 1);
}
.re-select-modern__trigger:active:not(.is-disabled) {
  transform: scale(0.96);
  transition: transform 0.1s var(--ease-out);
}

/* 尺寸档：modern 布局按触发栏高度分档（52 / 40 / 56 / 32），与 #430 的五十二基准对齐 */
.re-select-modern__trigger--small {
  min-height: 40px;
  padding: 0 10px 0 8px;
  font-size: var(--font-size-small);
  border-radius: var(--radius-md);
  gap: 9px;
}
.re-select-modern__trigger--default {
  min-height: 52px;
}
.re-select-modern__trigger--large {
  min-height: 56px;
  padding: 0 16px 0 12px;
  font-size: 15px;
  border-radius: var(--radius-lg);
}
.re-select-modern__trigger--mini {
  min-height: 32px;
  padding: 0 8px 0 6px;
  font-size: var(--font-size-small);
  border-radius: var(--radius-sm);
  gap: 7px;
}

.re-select-modern__trigger.is-compact {
  width: auto;
  min-width: 0;
}

.re-select-modern__trigger:hover:not(.is-disabled) {
  border-color: color-mix(in srgb, var(--brand-500) 34%, var(--border-default));
}

.re-select-modern__trigger.is-open {
  border-color: var(--brand-500);
}
/* 键盘聚焦才给光环；展开态（鼠标）只换 1px 品牌描边，
   否则 1px 边框外再叠 3px 内环，整条触发栏看起来像粗边框。 */
.re-select-modern__trigger:focus-visible {
  border-color: var(--brand-500);
  box-shadow:
    inset 0 1px 0 color-mix(in srgb, var(--text-inverse) 6%, transparent),
    var(--focus-ring);
}

.re-select-modern__trigger.is-selected {
  color: var(--text-primary);
}

.re-select-modern__trigger.is-disabled {
  cursor: not-allowed;
  background: var(--bg-fill);
  border-color: var(--border-subtle);
  color: var(--text-tertiary);
  box-shadow: none;
}

.re-select-modern__trigger-leading {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--text-tertiary);
}

/* 触发栏图标位：30px 圆形品牌浅底（与 #430 的头像位同规格） */
.re-select-modern__trigger-avatar {
  flex: none;
  display: inline-grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: var(--brand-100);
  color: var(--brand-600);
}
.re-select-modern__trigger--small .re-select-modern__trigger-avatar,
.re-select-modern__trigger--mini .re-select-modern__trigger-avatar {
  width: 24px;
  height: 24px;
}
.re-select-modern__trigger--large .re-select-modern__trigger-avatar {
  width: 34px;
  height: 34px;
}

.re-select-modern__trigger-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.re-select-modern__trigger-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-primary);
  font-size: 14px;
  font-weight: 650;
  letter-spacing: -0.01em;
  line-height: 1.25;
}
.re-select-modern__trigger--small .re-select-modern__trigger-label,
.re-select-modern__trigger--mini .re-select-modern__trigger-label {
  font-size: var(--font-size-small);
}
.re-select-modern__trigger-label.is-placeholder {
  color: var(--text-tertiary);
  /* 角色、岗位等空选择器的提示不应与已选数据争夺视觉层级。 */
  font-weight: 400;
}

.re-select-modern__trigger-desc {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-tertiary);
  font-size: 11.5px;
  font-weight: 400;
  line-height: 1.2;
}

.re-select-modern__arrow {
  flex: none;
  color: var(--text-tertiary);
  /* 箭头翻转带一点过冲回弹，和卡片的按下回弹同一手感 */
  transition: transform 0.45s cubic-bezier(0.3, 1.5, 0.5, 1);
}
.re-select-modern__arrow.is-up {
  transform: rotate(180deg);
}

/* 触发栏内容切换动画（#430 的 .is-new swap：新值自下方 8px 上滑淡入） */
.re-select-modern__trigger-text.is-new {
  animation: re-select-modern-swap 0.5s cubic-bezier(0.3, 1.5, 0.5, 1);
}
.re-select-modern__trigger-avatar.is-new {
  animation: re-select-modern-swap 0.5s cubic-bezier(0.3, 1.5, 0.5, 1);
}
@keyframes re-select-modern-swap {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
}

/* ============================================================
 * 悬浮面板
 * ============================================================ */
.re-select-modern__dropdown {
  display: flex;
  flex-direction: column;
  max-height: 420px;
  background: var(--bg-container);
  overflow: hidden;
}

/* 面板头部：标题 + 已选计数 */
.re-select-modern__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 14px 14px 8px;
  flex-shrink: 0;
}
.re-select-modern__title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
  letter-spacing: 0.2px;
}
.re-select-modern__count {
  flex: none;
  min-width: 20px;
  height: 20px;
  padding: 0 6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-inverse);
  background: var(--brand-500);
  border-radius: 9999px;
}

/* 批量操作 */
.re-select-modern__bulk {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 14px 8px;
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}
.re-select-modern__bulk-btn {
  padding: 0;
  border: none;
  background: transparent;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  color: var(--brand-600);
  cursor: pointer;
  user-select: none;
  transition: opacity var(--duration-fast) var(--ease-out);
}
.re-select-modern__bulk-btn:hover {
  opacity: 0.75;
}
.re-select-modern__bulk-sep {
  width: 1px;
  height: 12px;
  background: var(--border-default);
}

/* 搜索：整行浅底容器，图标与输入框同处一块（对齐卡片式下拉的搜索条） */
.re-select-modern__search {
  display: flex;
  align-items: center;
  gap: 8px;
  height: var(--control-height-md);
  margin: 2px 2px 4px;
  padding: 0 10px;
  border-radius: var(--radius-md);
  background: var(--bg-fill);
  flex-shrink: 0;
  transition: box-shadow var(--duration-fast) var(--ease-out);
}
.re-select-modern__search:focus-within {
  box-shadow: var(--focus-ring);
}
.re-select-modern__search-icon {
  flex: none;
  color: var(--text-tertiary);
}
.re-select-modern__search-input {
  flex: 1;
  min-width: 0;
  height: 100%;
  box-sizing: border-box;
  border: 0;
  background: none;
  color: var(--text-primary);
  font: inherit;
  font-size: var(--font-size-small);
  outline: none;
}
.re-select-modern__search-input::placeholder {
  color: var(--text-tertiary);
}
/* 搜索快捷键 hint（#429 的 .u429-kb 同口径） */
.re-select-modern__search-kbd {
  flex: none;
  min-width: 26px;
  height: 18px;
  padding: 0 6px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-default);
  background: var(--bg-container);
  display: inline-grid;
  place-items: center;
  font-family: inherit;
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1;
  color: var(--text-tertiary);
}

/* 结果计数行（#429 的 T.count / T.none 同口径） */
.re-select-modern__result-summary {
  flex-shrink: 0;
  padding: 0 4px 6px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-tertiary);
}

/* Loading */
.re-select-modern__loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 30px 16px;
  color: var(--text-tertiary);
  font-size: var(--font-size-small);
}
.re-select-modern__spinner {
  width: 18px;
  height: 18px;
  border: 2px solid color-mix(in srgb, var(--brand-500) 25%, transparent);
  border-top-color: var(--brand-500);
  border-radius: 50%;
  animation: re-select-modern-spin 0.8s linear infinite;
}
@keyframes re-select-modern-spin {
  to {
    transform: rotate(360deg);
  }
}

/* 选项列表 */
.re-select-modern__list {
  overflow-y: auto;
  padding: 0;
  flex: 1;
  min-height: 0;
}

/* 分组标题 */
.re-select-modern__group-title {
  padding: 8px 10px 4px;
  font-size: 10.5px;
  font-weight: 700;
  color: var(--text-tertiary);
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

/* ================== 选项条目 ================== */
.re-select-modern__option {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  margin: 3px 0;
  padding: 4px 10px 4px 8px;
  border-radius: var(--radius-md);
  background: transparent;
  cursor: pointer;
  user-select: none;
  /* 翻卡入场：按扁平序号 40ms 步进；列表很长时最多叠到第 6 项，避免末项等太久 */
  animation: re-select-modern-row 0.5s cubic-bezier(0.3, 1.4, 0.5, 1) both;
  animation-delay: calc(min(var(--i, 0), 6) * 40ms + 60ms);
  transition:
    background-color var(--duration-fast) var(--ease-out),
    box-shadow var(--duration-fast) var(--ease-out);
}
@keyframes re-select-modern-row {
  from {
    opacity: 0;
    transform: translateY(-8px);
  }
}
.re-select-modern__option:hover:not(.is-disabled) {
  background: var(--bg-hover);
}
.re-select-modern__option.is-selected {
  background: color-mix(in srgb, var(--brand-500) 9%, transparent);
  box-shadow: none;
}
.re-select-modern__option.is-premium {
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--status-warning) 40%, transparent);
}
.re-select-modern__option.is-premium.is-selected {
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--status-warning) 45%, transparent);
}
.re-select-modern__option.is-disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

/* 图标位：26px 圆形，选中后转品牌浅底（与 square 布局同一语言） */
.re-select-modern__option-icon {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--bg-fill);
  color: var(--text-tertiary);
  overflow: hidden;
}
.re-select-modern__option-icon :deep(img) {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.re-select-modern__option.is-selected .re-select-modern__option-icon {
  background: var(--brand-100);
  color: var(--brand-600);
}

/* 选项主体 */
.re-select-modern__option-body {
  flex: 1;
  min-width: 0;
}
.re-select-modern__option-main {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.re-select-modern__option-label {
  font-size: 13px;
  font-weight: 550;
  color: var(--text-primary);
  line-height: 1.25;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* 关键词高亮（#429 的 mark 同口径：不加底色，只加粗 + 品牌色） */
.re-select-modern__option-label mark {
  background: none;
  color: var(--brand-600);
  font-weight: 700;
}
.re-select-modern__option.is-selected .re-select-modern__option-label {
  color: var(--brand-600);
  font-weight: 650;
}
.re-select-modern__option.is-selected .re-select-modern__option-label mark {
  color: var(--brand-700, var(--brand-600));
}

/* 行内右侧元数据（与标签同一行，贴右；#429 的 .u429-m 同口径） */
.re-select-modern__option-meta-right {
  flex: none;
  margin-left: auto;
  font-size: var(--font-size-small);
  color: var(--text-tertiary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 45%;
}

/* 标签 chip：默认品牌浅底，显式 tagColor 时由内联 style 覆盖 */
.re-select-modern__option-tag {
  flex: none;
  display: inline-flex;
  align-items: center;
  height: 18px;
  padding: 0 6px;
  border-radius: var(--radius-sm);
  border: 1px solid transparent;
  background: color-mix(in srgb, var(--brand-500) 12%, transparent);
  color: var(--brand-600);
  font-size: 10.5px;
  font-weight: 700;
  line-height: 1;
}
.re-select-modern__option-tag--premium {
  border-color: transparent;
  background: color-mix(in srgb, var(--status-warning) 16%, transparent);
  color: color-mix(in srgb, var(--status-warning) 62%, var(--text-primary));
}

/* 次级信息行：描述 + 消耗 */
.re-select-modern__option-meta {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 1px;
  min-width: 0;
}
.re-select-modern__option-desc {
  flex: 1;
  min-width: 0;
  font-size: var(--font-size-small);
  color: var(--text-tertiary);
  line-height: 1.2;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.re-select-modern__option-consumption {
  flex: none;
  font-size: var(--font-size-small);
  font-weight: 600;
  color: color-mix(in srgb, var(--status-warning) 62%, var(--text-primary));
  font-variant-numeric: tabular-nums;
}

/* 选中对勾：品牌色描边对勾，出现时缩放弹入（#430 的 .u430-ck 同参数） */
.re-select-modern__check {
  flex: none;
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  color: var(--brand-500);
  opacity: 0;
  transform: scale(0.2) rotate(-30deg);
  transition:
    opacity var(--duration-fast) var(--ease-out),
    transform 0.2s var(--ease-out);
}
.re-select-modern__option.is-selected .re-select-modern__check {
  opacity: 1;
  transform: none;
  transition:
    opacity var(--duration-fast) var(--ease-out),
    transform 0.55s cubic-bezier(0.3, 1.9, 0.5, 1);
}
.re-select-modern__check svg {
  width: 18px;
  height: 18px;
  stroke-width: 2.6;
}

/* ===== 最近区（#027 口径：标题小写距 + 行式历史项，与组标题同一语言） ===== */
.re-select-modern__history {
  flex-shrink: 0;
  padding: 2px 10px 6px;
  border-bottom: 1px solid var(--border-subtle);
  margin-bottom: 6px;
}
.re-select-modern__history-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 2px 6px;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: var(--text-tertiary);
}
.re-select-modern__history-clear {
  border: 0;
  background: none;
  padding: 0 2px;
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  color: var(--text-tertiary);
  cursor: pointer;
}
.re-select-modern__history-clear:hover:not(:disabled) {
  color: var(--brand-600);
}
.re-select-modern__history-clear:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}
.re-select-modern__history-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.re-select-modern__history-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 40px;
  padding: 4px 10px 4px 8px;
  border: 0;
  border-radius: var(--radius-md);
  background: transparent;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.re-select-modern__history-item:hover:not(.is-disabled) {
  background: var(--bg-hover);
}
.re-select-modern__history-item.is-selected {
  background: color-mix(in srgb, var(--brand-500) 9%, transparent);
}
.re-select-modern__history-item.is-disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.re-select-modern__history-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  font-weight: 550;
  color: var(--text-primary);
}
.re-select-modern__history-item.is-selected .re-select-modern__history-label {
  color: var(--brand-600);
  font-weight: 650;
}
.re-select-modern__history-remove {
  flex: none;
  display: inline-grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  color: var(--text-tertiary);
  font-size: 14px;
  line-height: 1;
  opacity: 0;
}
.re-select-modern__history-item:hover .re-select-modern__history-remove,
.re-select-modern__history-item:focus-visible .re-select-modern__history-remove {
  opacity: 1;
}
.re-select-modern__history-remove:hover {
  background: var(--bg-fill);
  color: var(--text-primary);
}

/* ===== 创建行（#473 口径：品牌浅底条 + 圆形加号 + kbd 提示） ===== */
.re-select-modern__create-row {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  width: calc(100% - 20px);
  min-height: 40px;
  margin: 2px 10px 8px;
  padding: 4px 10px;
  border: 0;
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--brand-500) 7%, transparent);
  font: inherit;
  font-size: 13px;
  font-weight: 550;
  color: var(--brand-600);
  text-align: left;
  cursor: pointer;
}
.re-select-modern__create-row:hover:not(:disabled) {
  background: color-mix(in srgb, var(--brand-500) 12%, transparent);
}
.re-select-modern__create-row:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}
.re-select-modern__create-row.is-bump {
  animation: re-select-modern-create-bump 0.45s cubic-bezier(0.34, 1.7, 0.5, 1);
}
@keyframes re-select-modern-create-bump {
  40% { transform: scale(1.03); }
}
.re-select-modern__create-plus {
  flex: none;
  display: inline-grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: var(--brand-500);
  color: var(--text-inverse);
  font-size: 14px;
  font-weight: 700;
  line-height: 1;
}
.re-select-modern__create-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.re-select-modern__create-kbd {
  flex: none;
  padding: 1px 6px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-default);
  background: var(--bg-container);
  font-family: inherit;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-tertiary);
}

/* 键盘 act 态（#430 的 is-act：与 selected 分离的浅灰底） */
.re-select-modern__option.is-act {
  background: color-mix(in srgb, var(--brand-500) 6%, transparent);
}

/* 空状态 */
.re-select-modern__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 30px 16px 34px;
  color: var(--text-tertiary);
  font-size: var(--font-size-small);
}

/* 滚动条 */
.re-select-modern__list::-webkit-scrollbar {
  width: 6px;
}
.re-select-modern__list::-webkit-scrollbar-track {
  background: transparent;
}
.re-select-modern__list::-webkit-scrollbar-thumb {
  background: var(--scroll-thumb);
  border-radius: 3px;
}
.re-select-modern__list::-webkit-scrollbar-thumb:hover {
  background: var(--scroll-thumb-hover);
}

/* ================== 减少动效 ================== */
@media (prefers-reduced-motion: reduce) {
  .re-select-modern__trigger,
  .re-select-modern__arrow,
  .re-select-modern__search-input,
  .re-select-modern__check {
    transition: none;
  }
  .re-select-modern__trigger:active:not(.is-disabled) {
    transform: none;
  }
  .re-select-modern__option {
    animation: none;
  }
  .re-select-modern__create-row.is-bump {
    animation: none;
  }
  .re-select-modern__trigger-text.is-new,
  .re-select-modern__trigger-avatar.is-new {
    animation: none;
  }
  .re-select-modern__spinner {
    animation-duration: 1.6s;
  }
}
</style>

<style>
/* ===== Popover 弹窗（teleport 到 body，必须非 scoped） =====
   外壳只定圆角 + 边框 + 投影，全部走 koi 令牌（--radius-xl / --border-default /
   --shadow-overlay 均定义在 :root / html.dark，teleport 后依然可解析）。 */
.re-select-modern__popper {
  padding: 0 !important;
  border-radius: var(--radius-xl) !important;
  border: 1px solid var(--border-default) !important;
  max-width: calc(100vw - 32px);
  box-shadow: var(--shadow-overlay) !important;
  overflow: hidden;
}
.re-select-modern__popper .el-popover__title {
  display: none;
}
</style>
