<script setup lang="ts">
// @ts-nocheck

// @ts-nocheck
/**
 * ReIconSelect —— 图标选择器
 *
 * 支持多个图标库（默认 ep / ri / mdi），可通过 props 注入自定义集合。
 * v-model 绑定值为 "prefix:name"，如 "ri:home-line"。
 *
 * 用法：
 *   <ReIconSelect v-model="icon" />
 *   <ReIconSelect v-model="icon" :tabs="[{label:'业务',prefix:'biz:'}]" :icons="{ 'biz:': ['user','role'] }" />
 */
import { computed, ref, watch } from "vue";
import { ElInput, ElPopover, ElTabs, ElTabPane, ElPagination, ElButton, ElScrollbar, ElEmpty } from "element-plus";
import {
  CHART_TAB_PREFIX,
  COLORFUL_TAB_PREFIX,
  chartIcons,
  defaultIconSets,
  defaultIconTabs,
  type IconSelectTab,
} from "../../../ReIcon/iconData";
import { ANIMATED_ICON_PREFIX } from "../../../ReIcon/animated/registry";
import { isColorfulIconName } from "../../../ReIcon/colorful/names";
import ReIcon from "../../../ReIcon/theme/default/ReIcon.vue";

defineOptions({ name: "ReIconSelect", inheritAttrs: true });

const props = withDefaults(
  defineProps<{
    /** 每页显示的图标数量 */
    pageSize?: number;
    /** 图标库 tabs */
    tabs?: IconSelectTab[];
    /** prefix → 图标名列表 */
    icons?: Record<string, string[]>;
    /** 占位文本 */
    placeholder?: string;
    /** popover 宽度 */
    popoverWidth?: number;
    /** popover 内容高度 */
    popoverHeight?: number;
  }>(),
  {
    pageSize: 35,
    tabs: () => defaultIconTabs,
    icons: () => defaultIconSets,
    placeholder: "请选择图标",
    popoverWidth: 350,
    popoverHeight: 220,
  },
);

const model = defineModel<string>({ default: "" });

/** 当前激活的 prefix */
const currentPrefix = ref<string>("ep:");

/** 搜索关键词 */
const filterValue = ref<string>("");

/** 当前页 */
const currentPage = ref<number>(1);

/** 解析初始值（首次打开 popover 时定位图标所在页） */
function parseValue(): void {
  const v = model.value;
  if (!v) {
    currentPrefix.value = props.tabs[0]?.prefix ?? "ep:";
    return;
  }
  // 彩色品牌图标名本身是 `logos:mysql` 这种完整名，落到「彩色」页签；
  // 调用方注入了自定义 tabs/图标集时没有这个页签，就按原逻辑拆前缀
  if (isColorfulIconName(v) && props.icons[COLORFUL_TAB_PREFIX]) {
    currentPrefix.value = COLORFUL_TAB_PREFIX;
    return;
  }
  if (chartIcons.includes(v) && props.icons[CHART_TAB_PREFIX]) {
    currentPrefix.value = CHART_TAB_PREFIX;
    return;
  }
  const idx = v.indexOf(":");
  if (idx > 0) {
    currentPrefix.value = v.substring(0, idx + 1);
  }
}

/** 当前 prefix 下的全部图标名 */
const currentList = computed<string[]>(() => props.icons[currentPrefix.value] ?? []);

/** 过滤 + 分页后的当前页图标 */
const pageList = computed<string[]>(() => {
  const kw = filterValue.value.trim().toLowerCase();
  const filtered = kw
    ? currentList.value.filter((i) => i.toLowerCase().includes(kw))
    : currentList.value;
  const start = (currentPage.value - 1) * props.pageSize;
  return filtered.slice(start, start + props.pageSize);
});

/** 过滤后总条数 */
const filteredTotal = computed<number>(() => {
  const kw = filterValue.value.trim().toLowerCase();
  return kw
    ? currentList.value.filter((i) => i.toLowerCase().includes(kw)).length
    : currentList.value.length;
});

/** 选中样式 */
function iconItemStyle(name: string): Record<string, string> | undefined {
  if (model.value === resolveIconName(name)) {
    return {
      borderColor: "var(--el-color-primary)",
      color: "var(--el-color-primary)",
    };
  }
  return undefined;
}

/**
 * 把列表项还原成完整图标名。
 * 动画（`anim:`）与彩色品牌（`color:`）页签的列表项本身就是完整名
 * （`anim:<lib>:<icon>` / `logos:mysql`），其它前缀仍是 `prefix + 短名`。
 */
function resolveIconName(name: string): string {
  const prefix = currentPrefix.value;
  return prefix === ANIMATED_ICON_PREFIX || prefix === COLORFUL_TAB_PREFIX || prefix === CHART_TAB_PREFIX
    ? name
    : prefix + name;
}

function onChangeIcon(name: string): void {
  model.value = resolveIconName(name);
}

function onClear(): void {
  model.value = "";
}

function onBeforeEnter(): void {
  parseValue();
  if (!model.value) {
    currentPage.value = 1;
    return;
  }
  const name = isColorfulIconName(model.value) || currentPrefix.value === CHART_TAB_PREFIX
    ? model.value
    : model.value.substring(model.value.indexOf(":") + 1);
  const idx = currentList.value.findIndex((i) => i === name);
  if (idx >= 0) {
    currentPage.value = Math.ceil((idx + 1) / props.pageSize);
  } else {
    currentPage.value = 1;
  }
}

function onAfterLeave(): void {
  filterValue.value = "";
}

function onTabChange(prefix: string): void {
  currentPrefix.value = prefix;
  currentPage.value = 1;
}

watch(filterValue, () => {
  currentPage.value = 1;
});
</script>

<template>
  <ElInput
    v-model="model"
    readonly
    :placeholder="placeholder"
    clearable
    @clear="onClear"
  >
    <template #append>
      <ElPopover
        :width="popoverWidth"
        trigger="click"
        popper-class="re-icon-select-popper"
        @before-enter="onBeforeEnter"
        @after-leave="onAfterLeave"
      >
        <template #reference>
          <button
            type="button"
            class="re-icon-select__trigger"
            aria-label="选择图标"
          >
            <ReIcon
              v-if="model"
              :name="model"
              :size="16"
            />
            <span v-else class="re-icon-select__placeholder">图标</span>
          </button>
        </template>

        <ElInput
          v-model="filterValue"
          class="re-icon-select__search"
          placeholder="搜索图标"
          clearable
        />

        <ElTabs
          class="re-icon-select__tabs"
          :model-value="currentPrefix"
          @tab-change="onTabChange"
        >
          <ElTabPane
            v-for="tab in tabs"
            :key="tab.prefix"
            :label="tab.label"
            :name="tab.prefix"
          >
            <ElScrollbar :height="popoverHeight">
              <ul class="re-icon-select__grid">
                <li
                  v-for="name in pageList"
                  :key="name"
                  :title="name"
                  class="re-icon-select__item"
                  :style="iconItemStyle(name)"
                  @click="onChangeIcon(name)"
                >
                  <ReIcon
                    :name="resolveIconName(name)"
                    :size="20"
                  />
                </li>
              </ul>
              <ElEmpty
                v-if="pageList.length === 0"
                :description="`${filterValue} 图标不存在`"
                :image-size="60"
              />
            </ElScrollbar>
          </ElTabPane>
        </ElTabs>

        <div class="re-icon-select__footer">
          <ElPagination
            class="re-icon-select__pager"
            :total="filteredTotal"
            :current-page="currentPage"
            :page-size="pageSize"
            :pager-count="5"
            layout="pager"
            background

            @current-change="(p: number) => (currentPage = p)"
          />
          <ElButton
            type="danger"

            text
            bg
            @click="onClear"
          >清空</ElButton>
        </div>
      </ElPopover>
    </template>
  </ElInput>
</template>

<style scoped>
.re-icon-select__trigger {
  width: 40px;
  height: 32px;
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 0;
  background: transparent;
  border: 0;
  outline: none;
  cursor: pointer;
  color: inherit;
}
.re-icon-select__placeholder {
  color: var(--el-text-color-placeholder);
  font-size: 12px;
}
.re-icon-select__search {
  padding: 8px;
}
.re-icon-select__tabs {
  min-width: 0;
}
.re-icon-select__tabs :deep(.el-tabs__header) {
  margin: 0 8px;
}
.re-icon-select__tabs :deep(.el-tabs__nav-wrap) {
  min-width: 0;
  overflow-x: auto;
  overflow-y: hidden;
}
.re-icon-select__tabs :deep(.el-tabs__nav) {
  min-width: max-content;
}
.re-icon-select__tabs :deep(.el-tabs__item) {
  height: 34px;
  line-height: 34px;
  padding: 0 10px;
  white-space: nowrap;
}
.re-icon-select__tabs :deep(.el-tabs__content) {
  overflow: hidden;
}
.re-icon-select__grid {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 8px;
  margin: 0;
  list-style: none;
}
.re-icon-select__item {
  width: 32px;
  height: 32px;
  display: flex;
  justify-content: center;
  align-items: center;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
  cursor: pointer;
  transition: all 0.2s;
}
.re-icon-select__item:hover {
  border-color: var(--el-color-primary);
  color: var(--el-color-primary);
  transform: scale(1.05);
}
.re-icon-select__item:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: -2px;
}
.re-icon-select__footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-top: 1px solid var(--el-border-color-lighter);
  padding: 8px;
}
.re-icon-select__pager {
  flex: 1;
}

/* Teleported popper 需要非 scoped 样式，否则窄屏时宽度与内边距会丢失。 */
</style>

<style>
.re-icon-select-popper.el-popper {
  box-sizing: border-box;
  max-width: calc(100vw - 24px);
}
.re-icon-select-popper .el-tabs__nav-wrap {
  overflow-x: auto;
  overflow-y: hidden;
}
</style>
