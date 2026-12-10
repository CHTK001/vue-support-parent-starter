<script setup lang="ts">
/**
 * 选择列弹窗（复刻 Argus「选择列」）。
 *
 * <p>左侧按分类列出全部列，带说明与「全选」；右侧是已选列的显示顺序，可拖动排序。
 * 固定列（名称）不可取消，始终留在顺序列表里。</p>
 *
 * <p>所有改动先在草稿里进行，点「确定」才写回父级并持久化；点「取消」或关闭窗口不生效。</p>
 *
 * @author CH
 * @since 4.0.0.58
 */
import { computed, ref, watch } from "vue";
import ReDialog from "@repo/ui/re-dialog";
import ReButton from "@repo/ui/re-button";
import ReInput from "@repo/ui/re-input";
import {
  PROCESS_COLUMNS,
  PROCESS_COLUMN_BY_ID,
  PROCESS_COLUMN_CATEGORIES,
  defaultProcessColumns,
  type ProcessColumnCategory,
  type ProcessColumnId,
} from "./processColumns";

const props = withDefaults(defineProps<{
  modelValue: boolean;
  /** 父级当前启用的列（含顺序） */
  columns: ProcessColumnId[];
}>(), { columns: () => [] });

const emit = defineEmits<{
  "update:modelValue": [value: boolean];
  /** 确定后回写列与顺序 */
  confirm: [columns: ProcessColumnId[]];
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit("update:modelValue", v),
});

/** 草稿：本次弹窗里勾选并排好序的列 */
const draft = ref<ProcessColumnId[]>([]);
const keyword = ref("");
const activeTab = ref<ProcessColumnCategory | "all">("all");
/** 拖动中的列（右侧顺序列表） */
const dragId = ref<ProcessColumnId | null>(null);

watch(() => props.modelValue, (open) => {
  if (!open) return;
  // 打开时从父级复制一份，保证取消能回到原状
  const known = props.columns.filter(id => PROCESS_COLUMN_BY_ID[id]);
  const fixed = PROCESS_COLUMNS.filter(c => c.fixed).map(c => c.id);
  const merged = [...fixed, ...known.filter(id => !fixed.includes(id))];
  draft.value = merged;
  keyword.value = "";
  activeTab.value = "all";
});

/** 搜索与分类过滤后的分组 */
const groups = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return PROCESS_COLUMN_CATEGORIES
    .filter(c => c.key !== "all")
    .filter(c => activeTab.value === "all" || c.key === activeTab.value)
    .map(c => {
      const items = PROCESS_COLUMNS.filter(col =>
        col.category === c.key
        && (!kw || col.label.toLowerCase().includes(kw) || col.desc.toLowerCase().includes(kw)));
      const selectable = items.filter(i => !i.fixed);
      const selected = selectable.filter(i => draft.value.includes(i.id)).length;
      return { key: c.key, label: c.label, items, selected, selectable: selectable.length };
    })
    .filter(g => g.items.length > 0);
});

/** 已选列按草稿顺序 */
const ordered = computed(() =>
  draft.value
    .map(id => PROCESS_COLUMN_BY_ID[id])
    .filter((c): c is NonNullable<typeof c> => !!c));

function isOn(id: ProcessColumnId): boolean {
  return draft.value.includes(id);
}

function toggle(id: ProcessColumnId): void {
  const def = PROCESS_COLUMN_BY_ID[id];
  if (def?.fixed) return;
  draft.value = isOn(id) ? draft.value.filter(x => x !== id) : [...draft.value, id];
}

/** 整组全选 / 取消全选 */
function toggleGroup(ids: ProcessColumnId[]): void {
  const selectable = ids.filter(id => !PROCESS_COLUMN_BY_ID[id]?.fixed);
  const allOn = selectable.every(id => isOn(id));
  if (allOn) {
    draft.value = draft.value.filter(id => !selectable.includes(id));
  } else {
    const add = selectable.filter(id => !isOn(id));
    draft.value = [...draft.value, ...add];
  }
}

function resetDefault(): void {
  draft.value = defaultProcessColumns();
}

function onDragStart(id: ProcessColumnId): void {
  dragId.value = id;
}

function onDrop(targetId: ProcessColumnId): void {
  const from = dragId.value;
  dragId.value = null;
  if (!from || from === targetId) return;
  const list = [...draft.value];
  const fromIdx = list.indexOf(from);
  const toIdx = list.indexOf(targetId);
  if (fromIdx < 0 || toIdx < 0) return;
  list.splice(fromIdx, 1);
  list.splice(toIdx, 0, from);
  draft.value = list;
}

function confirm(): void {
  emit("confirm", [...draft.value]);
  visible.value = false;
}

function cancel(): void {
  visible.value = false;
}

/** 分类显示名 */
function categoryLabel(id: ProcessColumnId): string {
  const cat = PROCESS_COLUMN_BY_ID[id]?.category;
  return PROCESS_COLUMN_CATEGORIES.find(c => c.key === cat)?.label ?? "";
}
</script>

<template>
  <ReDialog v-model="visible" title="选择列" width="960px" top="8vh" footer-hidden destroy-on-close>
    <div class="cc">
      <p class="cc-hint">拖动右侧列表项或表头可调整列顺序。</p>

      <ReInput v-model="keyword" class="cc-search" placeholder="搜索列名或说明" clearable prefix-icon="Search" />

      <div class="cc-tabs" role="tablist">
        <button
          v-for="tab in PROCESS_COLUMN_CATEGORIES"
          :key="tab.key"
          type="button"
          role="tab"
          :aria-selected="activeTab === tab.key"
          :class="['cc-tab', { on: activeTab === tab.key }]"
          @click="activeTab = tab.key"
        >{{ tab.label }}</button>
      </div>

      <div class="cc-body">
        <!-- 左：全部列 -->
        <div class="cc-list" role="group" aria-label="可选列">
          <div v-for="g in groups" :key="g.key" class="cc-group">
            <div class="cc-group__head">
              <span class="cc-group__name">{{ g.label }}</span>
              <span class="cc-group__count">{{ g.selected }}/{{ g.selectable }}</span>
              <button type="button" class="cc-group__all" @click="toggleGroup(g.items.map(i => i.id))">
                {{ g.selectable > 0 && g.selected === g.selectable ? '取消全选' : '全选' }}
              </button>
            </div>
            <label
              v-for="col in g.items"
              :key="col.id"
              :class="['cc-item', { off: !isOn(col.id), fixed: col.fixed }]"
              :title="col.desc"
            >
              <input
                type="checkbox"
                :checked="isOn(col.id)"
                :disabled="col.fixed"
                @change="toggle(col.id)"
              />
              <span class="cc-item__text">
                <b>{{ col.label }}</b>
                <small>{{ col.desc }}</small>
              </span>
            </label>
          </div>
          <p v-if="!groups.length" class="cc-empty">没有匹配的列</p>
        </div>

        <!-- 右：显示顺序 -->
        <aside class="cc-order" aria-label="显示顺序">
          <div class="cc-order__head">
            <span>显示顺序</span>
            <small>已选 {{ ordered.length }} 列</small>
          </div>
          <ul class="cc-order__list">
            <li
              v-for="col in ordered"
              :key="col.id"
              class="cc-order__item"
              :class="{ fixed: col.fixed, dragging: dragId === col.id }"
              draggable="true"
              @dragstart="onDragStart(col.id)"
              @dragover.prevent
              @drop.prevent="onDrop(col.id)"
            >
              <span class="cc-order__grip" aria-hidden="true">⋮⋮</span>
              <b>{{ col.label }}</b>
              <small>{{ col.fixed ? '固定' : categoryLabel(col.id) }}</small>
            </li>
          </ul>
        </aside>
      </div>

      <footer class="cc-foot">
        <ReButton icon="RefreshLeft" @click="resetDefault">恢复默认列</ReButton>
        <div class="cc-foot__right">
          <ReButton @click="cancel">取消</ReButton>
          <ReButton type="primary" @click="confirm">确定</ReButton>
        </div>
      </footer>
    </div>
  </ReDialog>
</template>

<style scoped>
.cc { display: flex; flex-direction: column; gap: var(--space-3); min-height: 0; }
.cc-hint { margin: 0; color: var(--text-tertiary); font-size: var(--font-size-caption); }
.cc-search { width: 100%; }
.cc-tabs { display: flex; gap: var(--space-1); border-bottom: 1px solid var(--border-default); padding-bottom: var(--space-2); flex-wrap: wrap; }
.cc-tab { padding: var(--space-2) var(--space-4); border: 1px solid transparent; border-radius: var(--radius-md); color: var(--text-secondary); background: transparent; font: inherit; font-size: var(--font-size-small); cursor: pointer; }
.cc-tab:hover { background: var(--bg-hover); }
.cc-tab.on { color: var(--brand-600); background: var(--brand-50); border-color: var(--brand-100); font-weight: 600; }
.cc-body { display: grid; grid-template-columns: minmax(0, 1fr) 240px; gap: var(--space-4); height: min(420px, 46vh); min-height: 0; }
.cc-list { overflow: auto; padding-right: var(--space-2); }
.cc-group + .cc-group { margin-top: var(--space-4); }
.cc-group__head { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-1) 0 var(--space-2); border-bottom: 1px solid var(--border-subtle); }
.cc-group__name { font-size: var(--font-size-caption); font-weight: 600; color: var(--text-secondary); }
.cc-group__count { margin-left: auto; font-size: var(--font-size-caption); color: var(--text-tertiary); font-variant-numeric: tabular-nums; }
.cc-group__all { border: 0; padding: 0 var(--space-1); background: transparent; color: var(--brand-600); font: inherit; font-size: var(--font-size-caption); cursor: pointer; }
.cc-item { display: flex; gap: var(--space-2); padding: var(--space-2); border-radius: var(--radius-sm); cursor: pointer; }
.cc-item:hover { background: var(--bg-hover); }
.cc-item.fixed { cursor: default; opacity: .85; }
.cc-item input { margin-top: 3px; accent-color: var(--brand-500); }
.cc-item__text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.cc-item__text b { font-weight: 550; color: var(--text-primary); font-size: var(--font-size-small); }
.cc-item__text small { color: var(--text-tertiary); font-size: var(--font-size-caption); line-height: 1.6; }
.cc-item.off .cc-item__text b { color: var(--text-secondary); }
.cc-empty { margin: var(--space-6) 0; text-align: center; color: var(--text-tertiary); font-size: var(--font-size-small); }
.cc-order { display: flex; flex-direction: column; min-height: 0; border: 1px solid var(--border-default); border-radius: var(--radius-md); background: var(--bg-container); }
.cc-order__head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--space-2); padding: var(--space-3); border-bottom: 1px solid var(--border-subtle); font-size: var(--font-size-small); color: var(--text-secondary); }
.cc-order__head small { color: var(--text-tertiary); font-size: var(--font-size-caption); }
.cc-order__list { list-style: none; margin: 0; padding: var(--space-1); overflow: auto; }
.cc-order__item { display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; align-items: center; gap: var(--space-2); padding: var(--space-2); border-radius: var(--radius-sm); cursor: grab; }
.cc-order__item:hover { background: var(--bg-hover); }
.cc-order__item.dragging { opacity: .5; }
.cc-order__item.fixed { cursor: default; }
.cc-order__grip { color: var(--text-tertiary); font-size: 10px; letter-spacing: -2px; }
.cc-order__item b { font-weight: 500; font-size: var(--font-size-small); color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cc-order__item small { color: var(--text-tertiary); font-size: var(--font-size-caption); }
.cc-foot { display: flex; align-items: center; justify-content: space-between; padding-top: var(--space-3); border-top: 1px solid var(--border-default); }
.cc-foot__right { display: flex; gap: var(--space-2); }
@media (max-width: 860px) {
  .cc-body { grid-template-columns: minmax(0, 1fr); height: auto; }
  .cc-order { max-height: 220px; }
}
</style>
