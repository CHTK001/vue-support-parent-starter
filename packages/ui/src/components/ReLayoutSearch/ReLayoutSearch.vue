<script setup lang="ts">
/**
 * ReLayoutSearch —— 侧栏全局搜索面板（Winc 版式）。
 *
 * <p>复刻 Winc `workspace/panel.rs` 的几何：展开替换箭头、查找框（Aa/ab/.* 开关 + 过滤）、
 * 替换行（全部替换）、「包含/排除」过滤行、结果统计行与文件分组结果。图标按钮常驻显示
 * （Winc 工具是 24px 描边图标、静止即字色），结果行悬停出现「替换此行 / 移除此行」。</p>
 *
 * <p>数据由宿主提供（`files`），本组件只管展示与事件：`pick`（点匹配行）、`replace`（点替换此行）、
 * `replace-all`（全部替换）、`dismiss`（移除此行）。搜索执行本身不在组件内发请求。</p>
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import ReIcon from "../ReIcon";
import ReInput from "../ReInput";
import ReLayoutStrokeIcon, { STROKE_ICON_NAMES } from "../ReLayoutStrokeIcon/ReLayoutStrokeIcon.vue";
import type { ReLayoutSearchFile, ReLayoutSearchMatch } from "./types";

defineOptions({ name: "ReLayoutSearch", inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    /** 查找词（v-model:query） */
    query?: string;
    /** 替换词（v-model:replace） */
    replace?: string;
    /** 包含掩码（v-model:include） */
    include?: string;
    /** 排除掩码（v-model:exclude） */
    exclude?: string;
    /** 搜索结果（按文件分组） */
    files?: ReLayoutSearchFile[];
    /** 是否区分大小写 */
    caseSensitive?: boolean;
    /** 是否全字匹配 */
    wholeWord?: boolean;
    /** 是否正则 */
    useRegex?: boolean;
    /** 是否也搜索被忽略的文件 */
    includeIgnored?: boolean;
    /** 是否只在打开的文件中搜索 */
    openFilesOnly?: boolean;
    /** 是否应用文件掩码 */
    applyMask?: boolean;
    /** 是否展开过虑行（包含/排除） */
    showFilters?: boolean;
    /** 是否已在搜索中 */
    searching?: boolean;
    /** 结果总数文案（如「128 个结果，分布在 6 个文件」），未传则按 files 计算 */
    summary?: string;
    /** 查找输入框占位 */
    placeholder?: string;
    /** 历史搜索词（下拉可选；宿主持有，本组件只展示与回传） */
    history?: string[];
    /** 结果布局：tree（按文件分组，默认）/ list（平铺全部匹配） */
    viewMode?: "tree" | "list";
  }>(),
  {
    query: "",
    replace: "",
    include: "",
    exclude: "",
    files: () => [],
    caseSensitive: false,
    wholeWord: false,
    useRegex: false,
    includeIgnored: false,
    openFilesOnly: false,
    applyMask: true,
    showFilters: false,
    searching: false,
    summary: "",
    placeholder: "搜索",
    history: () => [],
    viewMode: "tree",
  },
);

const emit = defineEmits<{
  (e: "update:query", value: string): void;
  (e: "update:replace", value: string): void;
  (e: "update:include", value: string): void;
  (e: "update:exclude", value: string): void;
  (e: "update:caseSensitive", value: boolean): void;
  (e: "update:wholeWord", value: boolean): void;
  (e: "update:useRegex", value: boolean): void;
  (e: "update:includeIgnored", value: boolean): void;
  (e: "update:openFilesOnly", value: boolean): void;
  (e: "update:applyMask", value: boolean): void;
  (e: "update:showFilters", value: boolean): void;
  (e: "search", query: string): void;
  (e: "history-pick", query: string): void;
  (e: "update:viewMode", mode: "tree" | "list"): void;
  (e: "pick", file: ReLayoutSearchFile, match: ReLayoutSearchMatch): void;
  (e: "replace", file: ReLayoutSearchFile, match: ReLayoutSearchMatch): void;
  (e: "replace-all"): void;
  (e: "dismiss", file: ReLayoutSearchFile, match: ReLayoutSearchMatch): void;
  (e: "refresh"): void;
  (e: "clear"): void;
}>();

const replaceOpen = ref(false);
const collapsed = ref<Set<string>>(new Set());
const historyOpen = ref(false);
const localHistory = ref<string[]>([]);

/** 键盘选择：当前高亮的匹配行（跨文件顺序） */
const activeRow = ref(-1);
const flatVisibleMatches = computed(() =>
  props.files
    .filter((file) => !collapsed.value.has(file.id))
    .flatMap((file) => file.matches.map((match) => ({ file, match }))),
);

function moveActiveRow(step: number): void {
  const total = activeMatches.value.length;
  if (!total) return;
  const base = activeRow.value < 0 ? (step > 0 ? -1 : 0) : activeRow.value;
  activeRow.value = ((base + step) % total + total) % total;
  nextTick(() => {
    const rows = [...document.querySelectorAll<HTMLElement>(".re-layout-search__row")];
    rows.forEach((row, index) => row.classList.toggle("is-keyboard-active", index === activeRow.value));
    rows[activeRow.value]?.scrollIntoView({ block: "nearest" });
  });
}

const rootEl = ref<HTMLElement | null>(null);

function onRootKeydown(event: KeyboardEvent): void {
  const key = event.key;
  if (key === "ArrowDown" || key === "ArrowUp") {
    if (!activeMatches.value.length) return;
    event.preventDefault();
    moveActiveRow(key === "ArrowDown" ? 1 : -1);
    return;
  }
  if (key === "Enter") {
    const hit = activeMatches.value[activeRow.value];
    if (hit) {
      event.preventDefault();
      event.stopPropagation();
      emit("pick", hit.file, hit.match);
      return;
    }
    submitSearch();
  }
}

onMounted(() => rootEl.value?.addEventListener("keydown", onRootKeydown, true));
onBeforeUnmount(() => rootEl.value?.removeEventListener("keydown", onRootKeydown, true));

/** 行在视觉顺序里的序号（与 flatVisibleMatches 一致），用于高亮比对 */
function rowFlatIndex(file: ReLayoutSearchFile, match: ReLayoutSearchMatch, matchIndexInFile: number): number {
  let offset = 0;
  for (const item of props.files) {
    if (item.id === file.id) return offset + matchIndexInFile;
    if (!collapsed.value.has(item.id)) offset += item.matches.length;
  }
  return -1;
}

const visibleHistory = computed(() => (props.history?.length ? props.history : localHistory.value));

function submitSearch(): void {
  const term = props.query.trim();
  if (term && !props.history?.length) {
    localHistory.value = [term, ...localHistory.value.filter((item) => item !== term)].slice(0, 8);
  }
  // 提交后收起历史下拉：下拉是绝对定位在输入框下方，展开时会盖住替换/过滤行，
  // 之前的实现把它在提交时打开，导致紧接着的过滤开关点不到。
  historyOpen.value = false;
  emit("search", props.query);
}

const flatMatches = computed(() =>
  props.files.flatMap((file) => file.matches.map((match) => ({ file, match }))),
);

/**
 * 键盘选择当前生效的匹配序列。
 *
 * <p>树形模式下被折叠的文件不参与（与渲染出的行一致）；列表模式把全部匹配平铺渲染，
 * 折叠状态不影响行，因此必须用完整序列，否则高亮索引会与行序对不上。</p>
 */
const activeMatches = computed(() => (props.viewMode === "list" ? flatMatches.value : flatVisibleMatches.value));

function pickFlat(item: { file: ReLayoutSearchFile; match: ReLayoutSearchMatch }): void {
  emit("pick", item.file, item.match);
}

function pickHistory(term: string): void {
  historyOpen.value = false;
  emit("history-pick", term);
}

function toggleViewMode(): void {
  emit("update:viewMode", props.viewMode === "tree" ? "list" : "tree");
}

const totalMatches = computed(() => props.files.reduce((sum, file) => sum + file.matches.length, 0));
const summaryText = computed(() => {
  if (props.summary) return props.summary;
  if (!props.query.trim()) return "";
  return `${totalMatches.value} 个结果，分布在 ${props.files.length} 个文件`;
});

function toggle(id: keyof typeof props & string, next: boolean): void {
  emit(`update:${id}` as never, next as never);
}

type TextKind = "query" | "replace" | "include" | "exclude";

function emitText(kind: TextKind, value: string): void {
  if (kind === "query") emit("update:query", value);
  else if (kind === "replace") emit("update:replace", value);
  else if (kind === "include") emit("update:include", value);
  else emit("update:exclude", value);
}

function onTextInput(kind: TextKind, value: string | number | null | undefined): void {
  emitText(kind, String(value ?? ""));
}

function isCollapsed(id: string): boolean {
  return collapsed.value.has(id);
}

function toggleFile(id: string): void {
  const next = new Set(collapsed.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  collapsed.value = next;
}

function segments(match: ReLayoutSearchMatch): [string, string, string] {
  const q = props.query;
  let start = match.start;
  let length = match.length;
  if (start === undefined || length === undefined) {
    const haystack = props.caseSensitive ? match.text : match.text.toLowerCase();
    const needle = props.caseSensitive ? q : q.toLowerCase();
    const found = needle ? haystack.indexOf(needle) : -1;
    start = found < 0 ? 0 : found;
    length = found < 0 ? 0 : needle.length;
  }
  return [match.text.slice(0, start), match.text.slice(start, start + length), match.text.slice(start + length)];
}
</script>

<template>
  <div ref="rootEl" v-bind="$attrs" class="re-layout-search">
    <!-- 工具行：刷新 / 清除 / 在对话框打开 / 列表·树形 / 全部折叠 -->
    <div class="re-layout-search__tools">
      <button type="button" class="re-layout-search__tool" title="重新搜索" aria-label="重新搜索" @click="emit('refresh')">
        <ReIcon name="Refresh" :size="14" />
      </button>
      <button type="button" class="re-layout-search__tool" title="清除搜索结果" aria-label="清除搜索结果" @click="emit('clear')">
        <ReIcon name="Close" :size="14" />
      </button>
      <span class="re-layout-search__spacer" />
      <button type="button" class="re-layout-search__tool" :title="viewMode === 'tree' ? '切换到列表' : '切换到树形'" aria-label="切换结果布局" @click="toggleViewMode">
        <ReIcon :name="viewMode === 'tree' ? 'List' : 'Files'" :size="14" />
      </button>
      <button type="button" class="re-layout-search__tool" :title="collapsed.size ? '全部展开' : '全部折叠'" :aria-label="collapsed.size ? '全部展开' : '全部折叠'" @click="collapsed = collapsed.size ? new Set() : new Set(files.map((f) => f.id))">
        <ReIcon name="ArrowDown" :size="14" />
      </button>
    </div>

    <!-- 查找框：展开替换箭头 + 输入 + Aa/ab/.* + 过滤 -->
    <div class="re-layout-search__field">
      <button
        type="button"
        class="re-layout-search__expand"
        :class="{ 'is-open': replaceOpen }"
        :title="replaceOpen ? '收起替换' : '展开替换'"
        :aria-expanded="replaceOpen"
        aria-label="展开替换"
        @click="replaceOpen = !replaceOpen"
      >
        <ReIcon name="ArrowRight" :size="12" />
      </button>
      <ReInput
        :model-value="query"
        class="re-layout-search__input"
        size="small"
        :placeholder="placeholder"
        aria-label="查找"
        @update:model-value="(value: string | number | null | undefined) => onTextInput('query', value)"
        @focus="historyOpen = visibleHistory.length > 0"
        @blur="historyOpen = false"
      />
      <div v-if="historyOpen && visibleHistory.length" class="re-layout-search__history" role="listbox" aria-label="搜索历史">
        <button
          v-for="term in visibleHistory"
          :key="term"
          type="button"
          class="re-layout-search__history-item"
          role="option"
          @mousedown.prevent="pickHistory(term)"
        >{{ term }}</button>
      </div>
      <button
        type="button"
        class="re-layout-search__toggle"
        :class="{ 'is-on': caseSensitive }"
        title="区分大小写"
        aria-label="区分大小写"
        :aria-pressed="caseSensitive"
        @click="toggle('caseSensitive', !caseSensitive)"
      >Aa</button>
      <button
        type="button"
        class="re-layout-search__toggle"
        :class="{ 'is-on': wholeWord }"
        title="全字匹配"
        aria-label="全字匹配"
        :aria-pressed="wholeWord"
        @click="toggle('wholeWord', !wholeWord)"
      >ab</button>
      <button
        type="button"
        class="re-layout-search__toggle"
        :class="{ 'is-on': useRegex }"
        title="使用正则表达式"
        aria-label="使用正则表达式"
        :aria-pressed="useRegex"
        @click="toggle('useRegex', !useRegex)"
      >.*</button>
      <button
        type="button"
        class="re-layout-search__toggle re-layout-search__details"
        :class="{ 'is-on': showFilters }"
        title="过滤（包含 / 排除）"
        aria-label="展开过滤"
        :aria-expanded="showFilters"
        @click="toggle('showFilters', !showFilters)"
      >
        <ReIcon name="Filter" :size="13" />
      </button>
    </div>

    <!-- 替换行 -->
    <div v-if="replaceOpen" class="re-layout-search__field">
      <span class="re-layout-search__field-pad" aria-hidden="true" />
      <ReInput
        :model-value="replace"
        class="re-layout-search__input"
        size="small"
        placeholder="替换"
        aria-label="替换"
        @update:model-value="(value: string | number | null | undefined) => onTextInput('replace', value)"
      />
      <button
        type="button"
        class="re-layout-search__toggle re-layout-search__replace-all"
        title="全部替换"
        aria-label="全部替换"
        @click="emit('replace-all')"
      >
        <ReIcon name="Check" :size="13" />
      </button>
    </div>

    <!-- 过滤行：包含 / 排除 -->
    <template v-if="showFilters">
      <div class="re-layout-search__field">
        <span class="re-layout-search__field-pad" aria-hidden="true" />
        <ReInput
          :model-value="include"
          class="re-layout-search__input"
          size="small"
          placeholder="包含（如 **/*.java）"
          aria-label="包含文件掩码"
          @update:model-value="(value: string | number | null | undefined) => onTextInput('include', value)"
        />
        <button
          type="button"
          class="re-layout-search__toggle"
          :class="{ 'is-on': applyMask }"
          title="应用文件掩码"
          aria-label="应用文件掩码"
          :aria-pressed="applyMask"
          @click="toggle('applyMask', !applyMask)"
        >
          <ReIcon name="Document" :size="13" />
        </button>
        <button
          type="button"
          class="re-layout-search__toggle"
          :class="{ 'is-on': openFilesOnly }"
          title="只在打开的文件中搜索"
          aria-label="只在打开的文件中搜索"
          :aria-pressed="openFilesOnly"
          @click="toggle('openFilesOnly', !openFilesOnly)"
        >
          <ReIcon name="Files" :size="13" />
        </button>
      </div>
      <div class="re-layout-search__field">
        <span class="re-layout-search__field-pad" aria-hidden="true" />
        <ReInput
          :model-value="exclude"
          class="re-layout-search__input"
          size="small"
          placeholder="排除（如 **/target/**）"
          aria-label="排除文件掩码"
          @update:model-value="(value: string | number | null | undefined) => onTextInput('exclude', value)"
        />
        <button
          type="button"
          class="re-layout-search__toggle"
          :class="{ 'is-on': includeIgnored }"
          title="也搜索被忽略的文件"
          aria-label="也搜索被忽略的文件"
          :aria-pressed="includeIgnored"
          @click="toggle('includeIgnored', !includeIgnored)"
        >
          <ReIcon name="View" :size="13" />
        </button>
      </div>
    </template>

    <!-- 结果统计 -->
    <div v-if="summaryText" class="re-layout-search__summary">{{ summaryText }}</div>
    <div v-else-if="searching" class="re-layout-search__summary">搜索中…</div>

    <!-- 结果列表 -->
    <div class="re-layout-search__results">
      <slot name="results" v-bind="{ files, query }">
        <p v-if="!files.length" class="re-layout-search__empty">
          {{ query.trim() ? "没有结果" : "输入关键词开始搜索" }}
        </p>
        <template v-else-if="viewMode === 'list'">
          <div
            v-for="(item, flatIndex) in flatMatches"
            :key="`${item.file.id}:${item.match.line}:${flatIndex}`"
            class="re-layout-search__row"
            :class="{ 'is-keyboard-active': activeRow === flatIndex }"
            role="button"
            tabindex="0"
            :title="`${item.file.label}:${item.match.line}`"
            @click="pickFlat(item)"
            @keydown.enter.prevent="pickFlat(item)"
          >
            <span class="re-layout-search__line-no">{{ item.match.line }}</span>
            <span class="re-layout-search__preview"><span>{{ segments(item.match)[0] }}</span><mark class="re-layout-search__hit">{{ segments(item.match)[1] }}</mark><span>{{ segments(item.match)[2] }}</span></span>
            <span class="re-layout-search__row-file">{{ item.file.label }}</span>
            <span class="re-layout-search__row-actions" @click.stop>
              <button
                v-if="replaceOpen"
                type="button"
                class="re-layout-search__row-action"
                title="替换此行"
                aria-label="替换此行"
                @click="emit('replace', item.file, item.match)"
              >
                <ReIcon name="Check" :size="12" />
              </button>
              <button
                type="button"
                class="re-layout-search__row-action"
                title="从结果中移除此行"
                aria-label="从结果中移除此行"
                @click="emit('dismiss', item.file, item.match)"
              >
                <ReIcon name="Close" :size="12" />
              </button>
            </span>
          </div>
        </template>
        <template v-for="file in files" v-else :key="file.id">
          <button
            type="button"
            class="re-layout-search__file"
            :aria-expanded="!isCollapsed(file.id)"
            @click="toggleFile(file.id)"
          >
            <ReIcon :name="isCollapsed(file.id) ? 'ArrowRight' : 'ArrowDown'" :size="11" class="re-layout-search__chevron" />
            <ReLayoutStrokeIcon v-if="file.icon && STROKE_ICON_NAMES.has(file.icon)" :name="file.icon" :width="12" :height="15" class="re-layout-search__file-icon" />
            <ReIcon v-else-if="file.icon" :name="file.icon" :size="14" class="re-layout-search__file-icon" />
            <span class="re-layout-search__file-label" :title="file.label">{{ file.label }}</span>
            <span class="re-layout-search__file-count">{{ file.matches.length }}</span>
          </button>
          <template v-if="!isCollapsed(file.id)">
            <div
              v-for="(match, index) in file.matches"
              :key="`${file.id}:${match.line}:${index}`"
              class="re-layout-search__row"
              :class="{ 'is-keyboard-active': activeRow === rowFlatIndex(file, match, index) }"
              role="button"
              tabindex="0"
              :title="match.text"
              @click="emit('pick', file, match)"
              @keydown.enter.prevent="emit('pick', file, match)"
            >
              <span class="re-layout-search__line-no">{{ match.line }}</span>
              <span class="re-layout-search__preview"><span>{{ segments(match)[0] }}</span><mark class="re-layout-search__hit">{{ segments(match)[1] }}</mark><span>{{ segments(match)[2] }}</span></span>
              <span class="re-layout-search__row-actions" @click.stop>
                <button
                  v-if="replaceOpen"
                  type="button"
                  class="re-layout-search__row-action"
                  title="替换此行"
                  aria-label="替换此行"
                  @click="emit('replace', file, match)"
                >
                  <ReIcon name="Check" :size="12" />
                </button>
                <button
                  type="button"
                  class="re-layout-search__row-action"
                  title="从结果中移除此行"
                  aria-label="从结果中移除此行"
                  @click="emit('dismiss', file, match)"
                >
                  <ReIcon name="Close" :size="12" />
                </button>
              </span>
            </div>
          </template>
        </template>
      </slot>
    </div>
  </div>
</template>

<style scoped>
.re-layout-search {
  display: flex;
  flex-direction: column;
  gap: 8px;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  padding: 0 0 8px;
  color: var(--ws-text, var(--text-primary));
  font-size: 13px;
  user-select: none;
}

.re-layout-search__tools {
  display: flex;
  align-items: center;
  flex: none;
  height: 32px;
  padding: 0 8px;
}

.re-layout-search__spacer {
  flex: 1;
  min-width: 0;
}

.re-layout-search__tool {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 24px;
  height: 24px;
  margin-left: 2px;
  padding: 0;
  color: var(--ws-text-muted, var(--text-secondary));
  background: transparent;
  border: 0;
  border-radius: 6px;
  cursor: pointer;
}

.re-layout-search__tool:hover {
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-hover, var(--bg-hover));
}

.re-layout-search__field {
  position: relative;
  display: flex;
  align-items: center;
  flex: none;
  gap: 2px;
  height: 24px;
  margin: 0 8px;
}

.re-layout-search__history {
  position: absolute;
  top: calc(100% + 2px);
  left: 24px;
  right: 0;
  z-index: 20;
  max-height: 180px;
  padding: 4px;
  overflow: auto;
  background: var(--ws-popup, var(--bg-container));
  border: 1px solid var(--ws-separator, var(--border-default));
  border-radius: 8px;
  box-shadow: var(--shadow-overlay, 0 8px 24px rgba(0, 0, 0, 0.18));
}

.re-layout-search__history-item {
  display: block;
  width: 100%;
  height: 28px;
  padding: 0 8px;
  overflow: hidden;
  color: var(--ws-text, var(--text-primary));
  font: inherit;
  font-size: 12px;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
  background: transparent;
  border: 0;
  border-radius: 6px;
  cursor: pointer;
}

.re-layout-search__history-item:hover {
  background: var(--ws-hover, var(--bg-hover));
}

.re-layout-search__row-file {
  flex: none;
  max-width: 120px;
  overflow: hidden;
  color: var(--ws-text-dim, var(--text-tertiary));
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.re-layout-search__expand {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 20px;
  height: 20px;
  margin-left: 2px;
  padding: 0;
  color: var(--ws-text-muted, var(--text-secondary));
  background: transparent;
  border: 0;
  border-radius: 6px;
  cursor: pointer;
  transition: transform var(--duration-fast, 0.12s) ease;
}

.re-layout-search__expand.is-open {
  transform: rotate(90deg);
}

.re-layout-search__expand:hover {
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-hover, var(--bg-hover));
}

.re-layout-search__field-pad {
  flex: none;
  width: 24px;
}

.re-layout-search__input {
  flex: 1;
  min-width: 0;
}

.re-layout-search__toggle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 20px;
  height: 20px;
  padding: 0;
  color: var(--ws-text-muted, var(--text-secondary));
  font-size: 11px;
  line-height: 1;
  background: transparent;
  border: 0;
  border-radius: 6px;
  cursor: pointer;
}

.re-layout-search__field > .re-layout-search__toggle:last-child {
  margin-right: 2px;
}

.re-layout-search__toggle:hover {
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-hover, var(--bg-hover));
}

.re-layout-search__toggle.is-on {
  color: var(--ws-accent, var(--brand-500));
  background: var(--ws-selected-unfocused, var(--bg-elevated));
}

.re-layout-search__summary {
  flex: none;
  height: 24px;
  padding-left: 24px;
  color: var(--ws-text-muted, var(--text-secondary));
  font-size: 12px;
  line-height: 24px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.re-layout-search__results {
  flex: 1;
  min-height: 0;
  overflow: auto;
}

.re-layout-search__empty {
  margin: 24px 12px;
  color: var(--ws-text-dim, var(--text-tertiary));
  font-size: 12px;
  text-align: center;
}

.re-layout-search__file {
  display: flex;
  align-items: center;
  gap: 2px;
  width: 100%;
  height: 24px;
  padding: 0 4px 0 8px;
  color: var(--ws-text, var(--text-primary));
  font-size: 13px;
  text-align: left;
  background: transparent;
  border-radius: 6px;
  cursor: pointer;
}

.re-layout-search__file:hover {
  background: var(--ws-hover, var(--bg-hover));
}

.re-layout-search__chevron {
  flex: none;
  color: var(--ws-text-dim, var(--text-tertiary));
}

.re-layout-search__file-icon {
  flex: none;
  margin-left: 2px;
  color: var(--ws-file-plain, var(--text-secondary));
}

.re-layout-search__file-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.re-layout-search__file-count {
  flex: none;
  padding-right: 4px;
  color: var(--ws-text-dim, var(--text-tertiary));
  font-size: 11px;
}

.re-layout-search__row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 24px;
  margin: 0 8px 0 8px;
  padding: 0 6px 0 20px;
  border-radius: 6px;
  cursor: pointer;
}

.re-layout-search__row:hover {
  background: var(--ws-hover, var(--bg-hover));
}

/* ↑↓ 键盘选择：当前行 inset 品牌色细环（与鼠标悬停区分） */
.re-layout-search__row.is-keyboard-active {
  background: var(--ws-hover, var(--bg-hover));
  box-shadow: inset 0 0 0 1px var(--ws-accent, var(--brand-500));
}

.re-layout-search__line-no {
  flex: none;
  width: 28px;
  color: var(--ws-text-dim, var(--text-tertiary));
  font-size: 12px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.re-layout-search__preview {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: var(--ws-text-muted, var(--text-secondary));
  font-size: 12px;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.re-layout-search__hit {
  padding: 0 1px;
  color: inherit;
  background: var(--ws-search-match, color-mix(in srgb, var(--ws-git-added, var(--status-success)) 28%, transparent));
  border-radius: 3px;
}

.re-layout-search__row-actions {
  display: none;
  align-items: center;
  flex: none;
  gap: 2px;
}

.re-layout-search__row:hover .re-layout-search__row-actions {
  display: inline-flex;
}

.re-layout-search__row-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  color: var(--ws-text-muted, var(--text-secondary));
  background: var(--el-card-bg-color, var(--ws-card));
  border: 0;
  border-radius: 6px;
  cursor: pointer;
}

.re-layout-search__row-action:hover {
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-hover, var(--bg-hover));
}
</style>
