<script setup lang="ts">
/**
 * ReSettingsDialog —— 设置弹窗（左侧导航 + 右侧分组设置行）。
 *
 * <p>对应 VS Code / Winc 设置面板的版式：左栏「搜索 + 图标导航」，右栏
 * 「面包屑 + 分组卡片 + 设置行」。设置行复用 {@link ReSettingRow}，
 * 内置 switch / select / text / number 控件，也可用 `#row` 插槽整体接管某一行。</p>
 *
 * <pre>
 *   &lt;ReSettingsDialog v-model="open" v-model:active="page" :sections="sections"
 *     @update:row="onRow" @reset-row="onReset" /&gt;
 * </pre>
 *
 * <p>数据由宿主维护：`update:row` 只报告「哪个分区的哪一行变成了什么值」，
 * 不直接改 props；`reset-row` 同理。搜索会按分区名 / 行标题 / 行说明过滤，
 * 导航里只留下有命中的分区。</p>
 */
import { computed, nextTick, ref, watch } from "vue";
import ReDialog from "../ReDialog";
import ReIcon from "../ReIcon";
import ReInput from "../ReInput";
import ReSettingRow from "./ReSettingRow.vue";
import type { ReSettingRowItem, ReSettingsSection } from "./types";

defineOptions({ name: "ReSettingsDialog" });

const props = withDefaults(
  defineProps<{
    /** 显隐（v-model） */
    modelValue?: boolean;
    /** 弹窗标题（也作为面包屑首段） */
    title?: string;
    /** 设置分区：导航一项 = 右侧一屏 */
    sections?: ReSettingsSection[];
    /** 当前分区 id（v-model:active） */
    active?: string;
    /** 弹窗宽度 */
    width?: number | string;
    /** 正文高度（px，上限仍受视口约束） */
    bodyHeight?: number;
    /** 是否显示导航搜索框 */
    searchable?: boolean;
    /** 搜索占位 */
    searchPlaceholder?: string;
    /** 无命中时的提示 */
    emptyText?: string;
  }>(),
  {
    modelValue: false,
    title: "设置",
    sections: () => [],
    active: "",
    width: 880,
    bodyHeight: 520,
    searchable: true,
    searchPlaceholder: "搜索设置",
    emptyText: "没有匹配的设置项",
  },
);

const emit = defineEmits<{
  (e: "update:modelValue", value: boolean): void;
  (e: "update:active", value: string): void;
  /** 某个分区的某一行值变化 */
  (e: "update:row", payload: { sectionId: string; rowId: string; value: boolean | string | number }): void;
  /** 点击了某一行的「恢复默认」 */
  (e: "reset-row", payload: { sectionId: string; rowId: string }): void;
}>();

/* ---------- 搜索过滤 ---------- */

const keyword = ref("");

const normalizedKeyword = computed(() => keyword.value.trim().toLowerCase());

function textMatches(text?: string): boolean {
  const kw = normalizedKeyword.value;
  if (!kw) return true;
  return (text ?? "").toLowerCase().includes(kw);
}

function rowVisible(row: ReSettingRowItem): boolean {
  return row.visible !== false;
}

function rowMatches(row: ReSettingRowItem): boolean {
  return textMatches(row.label) || textMatches(row.description) || textMatches(row.tip);
}

/** 过滤后的分区：搜索时只保留有命中的分区，命中分区只保留命中的行 */
const filteredSections = computed(() => {
  const kw = normalizedKeyword.value;
  return props.sections
    .map((section) => {
      const selfMatch = !kw || textMatches(section.label);
      const groups = section.groups
        .map((group) => {
          const rows = group.rows.filter(
            (row) => rowVisible(row) && (!kw || selfMatch || rowMatches(row)),
          );
          return { ...group, rows };
        })
        .filter((group) => group.rows.length > 0);
      return { section, groups, matched: groups.length > 0 };
    })
    .filter((entry) => entry.matched);
});

/** 当前生效的分区 id */
const activeId = ref(props.active || props.sections[0]?.id || "");

watch(
  () => props.active,
  (next) => {
    if (next && next !== activeId.value) activeId.value = next;
  },
);

watch(
  () => props.sections,
  (list) => {
    if (!list.some((section) => section.id === activeId.value)) activeId.value = list[0]?.id ?? "";
  },
  { deep: false },
);

watch(activeId, (next) => emit("update:active", next));

/** 搜索收窄后若当前分区被过滤掉，跳到第一个仍可见的分区 */
watch(
  () => filteredSections.value.map((entry) => entry.section.id).join("|"),
  () => {
    if (!filteredSections.value.some((entry) => entry.section.id === activeId.value)) {
      activeId.value = filteredSections.value[0]?.section.id ?? activeId.value;
    }
  },
  { immediate: true },
);

/** 当前分区（含过滤后的行） */
const currentEntry = computed(() => filteredSections.value.find((entry) => entry.section.id === activeId.value));

function selectSection(id: string): void {
  if (id !== activeId.value) activeId.value = id;
}

/** 导航键盘：上下移动并聚焦到目标项 */
function onNavKeydown(event: KeyboardEvent, index: number): void {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const list = filteredSections.value;
  if (!list.length) return;
  event.preventDefault();
  const step = event.key === "ArrowDown" ? 1 : -1;
  const next = (index + step + list.length) % list.length;
  selectSection(list[next].section.id);
  const host = (event.currentTarget as HTMLElement | null)?.parentElement;
  void nextTick(() => {
    host?.querySelectorAll<HTMLElement>(".re-settings__nav-item")[next]?.focus();
  });
}

/* ---------- 行事件 ---------- */

/**
 * 本地草稿值。
 *
 * <p>宿主接了 `update:row` 时由宿主持久化；没接时点击也应立即反映在界面上，
 * 所以改动先落在本地草稿。`sections` 整体变化（重新拉取配置）时草稿清空，
 * 以新的数据为准。</p>
 */
const rowOverrides = ref(new Map<string, boolean | string | number>());

watch(
  () => props.sections,
  () => {
    rowOverrides.value = new Map();
  },
);

/** 行的当前生效值：草稿优先，否则用数据里的 value */
function rowValue(row: ReSettingRowItem): boolean | string | number | undefined {
  return rowOverrides.value.has(row.id) ? rowOverrides.value.get(row.id) : row.value;
}

function onRowUpdate(row: ReSettingRowItem, value: boolean | string | number): void {
  const next = new Map(rowOverrides.value);
  next.set(row.id, value);
  rowOverrides.value = next;
  emit("update:row", { sectionId: activeId.value, rowId: row.id, value });
}

function onRowReset(row: ReSettingRowItem): void {
  const next = new Map(rowOverrides.value);
  next.delete(row.id);
  rowOverrides.value = next;
  emit("reset-row", { sectionId: activeId.value, rowId: row.id });
}
</script>

<template>
  <ReDialog
    :model-value="modelValue"
    v-bind="$attrs"
    class="re-settings-dialog"
    :title="title"
    :width="width"
    @update:model-value="(v: boolean) => emit('update:modelValue', v)"
  >
    <template v-if="$slots.footer" #footer="scope">
      <slot name="footer" v-bind="scope" />
    </template>
    <div
      class="re-settings"
      :style="{ '--re-settings-body-height': `${bodyHeight}px` }"
    >
      <aside class="re-settings__nav">
        <div v-if="searchable" class="re-settings__search">
          <ReInput
            v-model="keyword"
            :placeholder="searchPlaceholder"
            prefix-icon="Search"
            size="small"
            clearable
            aria-label="搜索设置"
          />
        </div>
        <nav
          class="re-settings__nav-list"
          :aria-label="title"
        >
          <button
            v-for="(entry, index) in filteredSections"
            :key="entry.section.id"
            type="button"
            class="re-settings__nav-item"
            :class="{ 'is-active': entry.section.id === activeId }"
            :aria-current="entry.section.id === activeId ? 'page' : undefined"
            :title="entry.section.title"
            :tabindex="entry.section.id === activeId ? 0 : -1"
            @click="selectSection(entry.section.id)"
            @keydown="(event: KeyboardEvent) => onNavKeydown(event, index)"
          >
            <ReIcon v-if="entry.section.icon" :name="entry.section.icon" :size="16" class="re-settings__nav-icon" />
            <span class="re-settings__nav-label">{{ entry.section.label }}</span>
          </button>
        </nav>
        <div v-if="$slots['nav-extra']" class="re-settings__nav-extra">
          <slot name="nav-extra" />
        </div>
      </aside>

      <section class="re-settings__main">
        <header v-if="currentEntry" class="re-settings__crumb">
          <span class="re-settings__crumb-text">
            {{ title }}
            <span class="re-settings__crumb-sep" aria-hidden="true">›</span>
            {{ currentEntry.section.label }}
          </span>
        </header>

        <div class="re-settings__body">
          <template v-if="currentEntry">
            <section
              v-for="(group, groupIndex) in currentEntry.groups"
              :key="`${group.title}-${groupIndex}`"
              class="re-settings__group"
            >
              <h3 class="re-settings__group-title">{{ group.title }}</h3>
              <p v-if="group.description" class="re-settings__group-desc">{{ group.description }}</p>
              <div class="re-settings__rows">
                <template v-for="row in group.rows" :key="row.id">
                  <slot
                    name="row"
                    :row="row"
                    :section="currentEntry.section"
                    :update="(value: boolean | string | number) => onRowUpdate(row, value)"
                    :reset="() => onRowReset(row)"
                  >
                    <ReSettingRow
                      :label="row.label"
                      :description="row.description"
                      :tip="row.tip"
                      :control="row.control"
                      :model-value="rowValue(row)"
                      :options="row.options"
                      :placeholder="row.placeholder"
                      :clearable="row.clearable"
                      :min="row.min"
                      :max="row.max"
                      :step="row.step"
                      :disabled="row.disabled"
                      :resettable="row.resettable"
                      :reset-text="row.resetText"
                      :danger="row.danger"
                      @update:model-value="(value: boolean | string | number) => onRowUpdate(row, value)"
                      @reset="onRowReset(row)"
                    />
                  </slot>
                </template>
              </div>
            </section>
          </template>
          <p v-else class="re-settings__empty">{{ emptyText }}</p>
        </div>
      </section>
    </div>
  </ReDialog>
</template>

<style scoped>
.re-settings {
  display: flex;
  height: min(var(--re-settings-body-height, 520px), 68vh);
  min-height: 260px;
  overflow: hidden;
  background: var(--bg-container);
}

/* ---------- 左导航 ---------- */
.re-settings__nav {
  display: flex;
  flex: none;
  flex-direction: column;
  width: 192px;
  min-height: 0;
  padding: 12px 8px;
  background: var(--bg-fill);
  border-right: 1px solid var(--border-subtle);
}

.re-settings__search {
  flex: none;
  padding: 0 4px 10px;
}

.re-settings__nav-list {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-height: 0;
  overflow: auto;
}

.re-settings__nav-item {
  display: flex;
  align-items: center;
  flex: none;
  gap: 9px;
  width: 100%;
  height: 34px;
  padding: 0 10px;
  color: var(--text-secondary);
  font-size: 13px;
  text-align: left;
  background: transparent;
  border: 0;
  border-radius: var(--radius-md, 8px);
  cursor: pointer;
  transition: background var(--duration-fast, 0.15s) ease, color var(--duration-fast, 0.15s) ease;
}

.re-settings__nav-item:hover {
  color: var(--text-primary);
  background: var(--bg-hover);
}

.re-settings__nav-item.is-active {
  color: var(--text-primary);
  font-weight: 500;
  background: var(--bg-container);
}

.re-settings__nav-icon {
  flex: none;
  color: var(--text-secondary);
}

.re-settings__nav-item.is-active .re-settings__nav-icon {
  color: var(--brand-500);
}

.re-settings__nav-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.re-settings__nav-extra {
  flex: none;
  padding: 10px 4px 0;
  border-top: 1px solid var(--border-subtle);
}

/* ---------- 右侧内容 ---------- */
.re-settings__main {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.re-settings__crumb {
  flex: none;
  padding: 14px 24px 6px;
  color: var(--text-tertiary);
  font-size: 12px;
}

.re-settings__crumb-sep {
  padding: 0 4px;
  color: var(--text-tertiary);
}

.re-settings__body {
  flex: 1;
  min-height: 0;
  padding: 4px 24px 20px;
  overflow: auto;
}

.re-settings__group {
  padding: 6px 0 8px;
}

.re-settings__group + .re-settings__group {
  margin-top: 6px;
  border-top: 1px solid var(--border-subtle);
}

.re-settings__group-title {
  margin: 8px 0 2px;
  padding: 0 16px;
  color: var(--text-primary);
  font-size: 13px;
  font-weight: 600;
}

.re-settings__group-desc {
  margin: 0 0 4px;
  padding: 0 16px;
  color: var(--text-secondary);
  font-size: 12px;
}

.re-settings__rows {
  display: flex;
  flex-direction: column;
}

.re-settings__empty {
  margin: 48px 0;
  color: var(--text-tertiary);
  font-size: 13px;
  text-align: center;
}
</style>

<style>
/* 设置弹窗正文吃满：koi 弹窗壳默认的正文留白在这里由 .re-settings 自己接管 */
.el-dialog.re-settings-dialog > .el-dialog__body {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
  padding: 0 !important;
  border-top: 0;
}

.el-dialog.re-settings-dialog .dialog-content-wrapper {
  height: 100%;
  min-height: 0;
  padding: 0 !important;
  overflow: hidden;
}
</style>
