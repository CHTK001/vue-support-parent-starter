<script setup lang="ts">
/**
 * 低代码设计器。
 *
 * 三栏：物料面板 / 画布 / 属性面板。物料点击即插入到选中容器（无选中插根级），
 * 支持同级上移下移、删除、JSON 直改；保存写草稿，发布冻结快照。
 */
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { message, msgError, msgSuccess } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReInput from "@repo/ui/re-input";
import ReInputNumber from "@repo/ui/re-input-number";
import ReSelect from "@repo/ui/re-select";
import ReSwitch from "@repo/ui/re-switch";
import ReSegmented from "@repo/ui/re-segmented";
import ReErrorState from "@repo/ui/re-error-state";
import ReSkeleton from "@repo/ui/re-skeleton";
import ReTag from "@repo/ui/re-tag";
import ReDialog from "@repo/ui/re-dialog";
import { ArrowDown, ArrowLeft, ArrowUp, Delete, Promotion, View } from "@element-plus/icons-vue";
import NodeRenderer from "../components/NodeRenderer.vue";
import { MATERIALS, materialLabel } from "../materials";
import type { LowcodePage, LowcodePageType, LowcodePageVersion, LowcodeRetention, LowcodeSchema } from "../types";
import {
  appendNode,
  countNodes,
  createNode,
  findNode,
  moveNode,
  parseSchema,
  propBool,
  propNumber,
  propText,
  removeNode,
  updateNodeProps,
} from "../utils/schema";
import { getPage, getRetention, listVersions, LowcodeError, publishPage, rollbackPage, updatePage } from "../api/lowcodeApi";

defineOptions({ name: "LowcodeDesigner" });

const route = useRoute();
const router = useRouter();

const pageId = computed(() => String(route.params.id ?? ""));
const page = ref<LowcodePage | null>(null);
const schema = ref<LowcodeSchema>({ type: "page", items: [] });
const selectedId = ref("");
const loading = ref(true);
const loadError = ref("");
const notEnabled = ref(false);
const saving = ref(false);
const publishing = ref(false);
const dirty = ref(false);
const mode = ref<"visual" | "json">("visual");
const jsonDraft = ref("");
const historyOpen = ref(false);
const historyLoading = ref(false);
const versions = ref<LowcodePageVersion[]>([]);
const retention = ref<LowcodeRetention | null>(null);

/** 保留策略文案（0 表示不限制） */
const retentionText = computed(() => {
  if (!retention.value) return "";
  const count = retention.value.maxVersionsPerPage > 0 ? `最近 ${retention.value.maxVersionsPerPage} 个版本` : "不限条数";
  const days = retention.value.maxAgeDays > 0 ? `保留 ${retention.value.maxAgeDays} 天` : "不限时间";
  return `${count} / ${days}`;
});

const categories = ["布局", "基础", "表单"] as const;

const selected = computed(() => (selectedId.value ? findNode(schema.value, selectedId.value)?.node ?? null : null));
const selectedMaterial = computed(() => MATERIALS.find((item) => item.type === selected.value?.type) ?? null);
const nodeCount = computed(() => countNodes(schema.value));

/** 页面状态标签 */
const statusText = computed(() => {
  if (!page.value) return "";
  if (page.value.status === "PUBLISHED" && !dirty.value) return "已发布";
  return page.value.publishedVersion ? "有未发布改动" : "草稿";
});

/** 未保存提示 */
function markDirty(): void {
  dirty.value = true;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = "";
  try {
    const detail = await getPage(pageId.value);
    page.value = detail;
    schema.value = parseSchema(detail.schema);
    jsonDraft.value = JSON.stringify(schema.value, null, 2);
    dirty.value = false;
  } catch (error) {
    if (error instanceof LowcodeError && error.status === 404) {
      notEnabled.value = true;
    } else {
      loadError.value = errorText(error);
    }
  } finally {
    loading.value = false;
  }
}

function addMaterial(type: string): void {
  schema.value = appendNode(schema.value, createNode(type), selectedId.value || undefined);
  markDirty();
}

function selectNode(id: string): void {
  selectedId.value = id;
}

function clearSelection(): void {
  selectedId.value = "";
}

function removeSelected(): void {
  if (!selectedId.value) return;
  schema.value = removeNode(schema.value, selectedId.value);
  selectedId.value = "";
  markDirty();
}

function moveSelected(offset: -1 | 1): void {
  if (!selectedId.value) return;
  schema.value = moveNode(schema.value, selectedId.value, offset);
  markDirty();
}

function updateProp(key: string, value: unknown): void {
  if (!selectedId.value) return;
  schema.value = updateNodeProps(schema.value, selectedId.value, { [key]: value });
  markDirty();
}

function fieldValue(key: string): unknown {
  return selected.value?.props?.[key];
}

function setFieldValue(key: string, value: unknown): void {
  updateProp(key, value);
}

function readText(key: string): string {
  return propText(selected.value?.props, key, "");
}

function readNumber(key: string, fallback: number): number {
  return propNumber(selected.value?.props, key, fallback);
}

function readBool(key: string, fallback = false): boolean {
  return propBool(selected.value?.props, key, fallback);
}

function switchMode(next: "visual" | "json"): void {
  if (next === "json") {
    jsonDraft.value = JSON.stringify(schema.value, null, 2);
  }
  mode.value = next;
}

function applyJson(): void {
  try {
    schema.value = parseSchema(jsonDraft.value);
    selectedId.value = "";
    markDirty();
    msgSuccess("已应用 JSON，记得保存");
  } catch (error) {
    msgError(errorText(error));
  }
}

/** 时间格式化 */
function fmtTime(ts: number): string {
  if (!ts) return "-";
  const d = new Date(ts);
  const p = (v: number) => String(v).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 打开发布历史 */
async function openHistory(): Promise<void> {
  historyOpen.value = true;
  historyLoading.value = true;
  try {
    versions.value = await listVersions(pageId.value);
  } catch (error) {
    msgError(errorText(error));
  } finally {
    historyLoading.value = false;
  }
  try {
    retention.value = await getRetention();
  } catch {
    retention.value = null;
  }
}

/** 回滚到指定发布版本（只改草稿，需再发布才生效） */
async function rollbackTo(version: LowcodePageVersion): Promise<void> {
  try {
    await message.confirm(
      `把 v${version.versionNo} 的内容写回草稿？线上内容在再次发布前不变。`,
      "回滚到发布版本",
      "回滚",
    );
  } catch {
    return;
  }
  try {
    const rolled = await rollbackPage(pageId.value, version.versionNo);
    page.value = rolled;
    schema.value = parseSchema(rolled.schema);
    selectedId.value = "";
    dirty.value = true;
    jsonDraft.value = JSON.stringify(schema.value, null, 2);
    historyOpen.value = false;
    msgSuccess(`已回滚到 v${version.versionNo}，草稿已更新，发布后生效`);
  } catch (error) {
    msgError(errorText(error));
  }
}

async function save(silent = false): Promise<boolean> {
  if (!page.value) return false;
  saving.value = true;
  try {
    const updated = await updatePage(page.value.id, {
      name: page.value.name,
      type: page.value.type as LowcodePageType,
      schema: JSON.stringify(schema.value),
    });
    page.value = updated;
    dirty.value = false;
    if (!silent) msgSuccess("已保存草稿");
    return true;
  } catch (error) {
    msgError(errorText(error));
    return false;
  } finally {
    saving.value = false;
  }
}

async function publish(): Promise<void> {
  if (!page.value) return;
  try {
    await message.confirm(
      `发布后将立即使用当前草稿对外提供渲染（修订 v${(page.value.version ?? 0) + (dirty.value ? 1 : 0)}），继续？`,
      "发布页面",
      "保存并发布",
    );
  } catch {
    return;
  }
  publishing.value = true;
  try {
    if (dirty.value && !(await save(true))) return;
    const published = await publishPage(page.value.id);
    page.value = published;
    msgSuccess("已发布");
  } catch (error) {
    msgError(errorText(error));
  } finally {
    publishing.value = false;
  }
}

function preview(): void {
  if (!page.value?.publishedVersion) {
    msgError("页面尚未发布，发布后可预览");
    return;
  }
  void router.push(`/lowcode/preview/${page.value.code}`);
}

function back(): void {
  void router.push("/lowcode/pages");
}

onMounted(() => {
  void load();
});
</script>

<template>
  <div class="lc-designer">
    <ReErrorState
      v-if="notEnabled"
      type="empty"
      title="低代码模块未启用"
      description="后端未装配 spring-support-lowcode-starter，无法读取页面"
    />
    <ReErrorState
      v-else-if="loadError"
      title="页面加载失败"
      :description="loadError"
      retry-text="重试"
      @retry="load"
    />
    <ReSkeleton v-else-if="loading" :rows="8" loading animated/>
    <template v-else-if="page">
      <div class="lc-designer__header">
        <div class="lc-designer__title-wrap">
          <ReButton layout="square" :icon="ArrowLeft" tip="返回列表" aria-label="返回列表" @click="back"/>
          <div>
            <h2 class="lc-designer__title">{{ page.name }}</h2>
            <p class="lc-designer__subtitle">
              <span>{{ page.code }}</span>
              <ReTag :type="page.publishedVersion ? 'success' : 'info'" effect="plain">{{ statusText }}</ReTag>
              <span>草稿 v{{ page.version }}</span>
              <span v-if="page.publishedVersion">发布 v{{ page.publishedVersion }}</span>
              <span>{{ nodeCount }} 个节点</span>
            </p>
          </div>
        </div>
        <div class="lc-designer__actions">
          <ReSegmented
            :model-value="mode"
            :options="[{ label: '可视化', value: 'visual' }, { label: 'JSON', value: 'json' }]"
            aria-label="编辑模式"
            @update:model-value="(value: string | number | boolean) => switchMode(value as 'visual' | 'json')"
          />
          <ReButton layout="square" icon="Clock" tip="发布历史" aria-label="发布历史" @click="openHistory"/>
          <ReButton layout="square" :icon="View" tip="预览" aria-label="预览" @click="preview"/>
          <ReButton layout="modern" :disabled="saving" @click="save()">保存草稿</ReButton>
          <ReButton layout="modern" type="primary" :icon="Promotion" :loading="publishing" @click="publish">发布</ReButton>
        </div>
      </div>

      <div v-if="mode === 'visual'" class="lc-designer__body">
        <aside class="lc-palette">
          <div v-for="group in categories" :key="group" class="lc-palette__group">
            <p class="lc-palette__title">{{ group }}</p>
            <div class="lc-palette__items">
              <button
                v-for="material in MATERIALS.filter((item) => item.category === group)"
                :key="material.type"
                type="button"
                class="lc-palette__item"
                :aria-label="`添加${material.label}`"
                @click="addMaterial(material.type)"
              >
                <span class="lc-palette__label">{{ material.label }}</span>
                <span class="lc-palette__plus">+</span>
              </button>
            </div>
          </div>
        </aside>

        <section class="lc-canvas-wrap" @click="clearSelection">
          <div class="lc-canvas">
            <div class="lc-canvas__page-title">{{ page.name }}</div>
            <NodeRenderer
              v-for="node in schema.items"
              :key="node.id"
              :node="node"
              design
              :selected-id="selectedId"
              @select="selectNode"
            />
            <p v-if="!schema.items.length" class="lc-canvas__empty">
              从左侧物料开始搭建：点击物料即插入页面
            </p>
          </div>
        </section>

        <aside class="lc-inspector">
          <template v-if="selected && selectedMaterial">
            <div class="lc-inspector__head">
              <h3>{{ materialLabel(selected.type) }}</h3>
              <span class="lc-inspector__id">{{ selected.id }}</span>
            </div>
            <div class="lc-inspector__fields">
              <label v-for="field in selectedMaterial.fields" :key="field.key" class="lc-inspector__field">
                <span>{{ field.label }}</span>
                <ReInput
                  v-if="field.control === 'text'"
                  :model-value="readText(field.key)"
                  :placeholder="field.placeholder || ''"
                  :aria-label="field.label"
                  @update:model-value="(value: string | number | null | undefined) => setFieldValue(field.key, value == null ? '' : String(value))"
                />
                <ReInput
                  v-else-if="field.control === 'textarea'"
                  type="textarea"
                  :rows="4"
                  :model-value="readText(field.key)"
                  :aria-label="field.label"
                  @update:model-value="(value: string | number | null | undefined) => setFieldValue(field.key, value == null ? '' : String(value))"
                />
                <ReInputNumber
                  v-else-if="field.control === 'number'"
                  :model-value="readNumber(field.key, Number(field.min ?? 0))"
                  :min="field.min"
                  :max="field.max"
                  :aria-label="field.label"
                  @update:model-value="(value: number | null | undefined) => setFieldValue(field.key, value ?? 0)"
                />
                <ReSwitch
                  v-else-if="field.control === 'switch'"
                  :model-value="readBool(field.key)"
                  :aria-label="field.label"
                  @update:model-value="(value: boolean | string | number) => setFieldValue(field.key, Boolean(value))"
                />
                <ReSelect
                  v-else-if="field.control === 'select'"
                  :model-value="String(fieldValue(field.key) ?? '')"
                  :options="field.options ?? []"
                  :aria-label="field.label"
                  @update:model-value="(value: unknown) => setFieldValue(field.key, String(value ?? ''))"
                />
              </label>
            </div>
            <div class="lc-inspector__actions">
              <ReButton layout="square" :icon="ArrowUp" tip="上移" aria-label="上移" @click="moveSelected(-1)"/>
              <ReButton layout="square" :icon="ArrowDown" tip="下移" aria-label="下移" @click="moveSelected(1)"/>
              <ReButton layout="square" type="danger" :icon="Delete" tip="删除节点" aria-label="删除节点" @click="removeSelected"/>
            </div>
          </template>
          <div v-else class="lc-inspector__hint">
            <p>未选中节点</p>
            <p>点击画布中的节点编辑属性；选中容器后新增物料会插入容器内。</p>
          </div>
        </aside>
      </div>

      <div v-else class="lc-json">
        <div class="lc-json__bar">
          <span>直接编辑 schema（根节点必须是 type=page 的对象）</span>
          <ReButton layout="modern" type="primary" @click="applyJson">应用 JSON</ReButton>
        </div>
        <textarea v-model="jsonDraft" class="lc-json__editor" spellcheck="false" aria-label="schema JSON"/>
      </div>
    </template>

    <ReDialog v-model="historyOpen" title="发布历史" width="560" layout="modern">
      <div class="lc-history">
        <p v-if="retentionText" class="lc-history__hint">
          保留策略：{{ retentionText }}；当前发布版本始终保留。
        </p>
        <p v-if="historyLoading" class="lc-history__hint">正在读取发布记录…</p>
        <p v-else-if="!versions.length" class="lc-history__hint">还没有发布记录，先发布一次再回滚</p>
        <div v-for="item in versions" :key="item.id" class="lc-history__row">
          <div class="lc-history__meta">
            <strong>v{{ item.versionNo }}</strong>
            <span>{{ item.name || "未命名" }}</span>
            <span>{{ fmtTime(item.gmtCreate) }}</span>
          </div>
          <ReButton layout="modern" type="warning" @click="rollbackTo(item)">回滚到此版本</ReButton>
        </div>
      </div>
    </ReDialog>
  </div>
</template>

<style scoped>
.lc-designer {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  flex: 1 1 auto;
}
.lc-designer__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}
.lc-designer__title-wrap {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}
.lc-designer__title {
  margin: 0;
  color: var(--text-primary);
  font-size: 18px;
  font-weight: 600;
}
.lc-designer__subtitle {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin: 4px 0 0;
  color: var(--text-tertiary);
  font-size: 12px;
}
.lc-designer__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}
.lc-designer__body {
  display: grid;
  flex: 1 1 auto;
  grid-template-columns: 190px minmax(0, 1fr) 300px;
  gap: 12px;
  min-height: 0;
}
.lc-palette {
  overflow-y: auto;
  padding: 12px;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md, 8px);
}
.lc-palette__group + .lc-palette__group {
  margin-top: 12px;
}
.lc-palette__title {
  margin: 0 0 6px;
  color: var(--text-tertiary);
  font-size: 11px;
  letter-spacing: 0.06em;
}
.lc-palette__items {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.lc-palette__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 10px;
  color: var(--text-primary);
  font-size: 13px;
  text-align: left;
  background: var(--bg-hover);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm, 6px);
  cursor: pointer;
}
.lc-palette__item:hover {
  border-color: var(--brand-500);
}
.lc-palette__plus {
  color: var(--brand-500);
}
.lc-canvas-wrap {
  overflow: auto;
  padding: 20px;
  background: var(--bg-fill);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md, 8px);
}
.lc-canvas {
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-width: 420px;
  min-height: 100%;
  margin: 0 auto;
  padding: 20px;
  background: var(--bg-container);
  border-radius: var(--radius-lg, 12px);
  box-shadow: var(--shadow-sm);
}
.lc-canvas__page-title {
  color: var(--text-secondary);
  font-size: 15px;
  font-weight: 600;
}
.lc-canvas__empty {
  margin: 24px 0;
  color: var(--text-tertiary);
  font-size: 13px;
  text-align: center;
}
.lc-inspector {
  display: flex;
  flex-direction: column;
  gap: 12px;
  overflow-y: auto;
  padding: 12px;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md, 8px);
}
.lc-inspector__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.lc-inspector__head h3 {
  margin: 0;
  color: var(--text-primary);
  font-size: 14px;
}
.lc-inspector__id {
  color: var(--text-tertiary);
  font-size: 11px;
}
.lc-inspector__fields {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.lc-inspector__field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  color: var(--text-secondary);
  font-size: 12px;
}
.lc-inspector__actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
  margin-top: auto;
  padding-top: 8px;
}
.lc-inspector__hint {
  color: var(--text-tertiary);
  font-size: 12px;
  line-height: 1.7;
}
.lc-json {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
}
.lc-json__bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  color: var(--text-tertiary);
  font-size: 12px;
}
.lc-json__editor {
  flex: 1 1 auto;
  min-height: 320px;
  padding: 14px;
  color: var(--text-primary);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 13px;
  line-height: 1.6;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md, 8px);
  resize: vertical;
}
@media (max-width: 1200px) {
  .lc-designer__body {
    grid-template-columns: 1fr;
  }
}
.lc-history {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 420px;
  overflow-y: auto;
}
.lc-history__hint {
  margin: 0;
  color: var(--text-tertiary);
  font-size: 13px;
}
.lc-history__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  background: var(--bg-hover);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm, 6px);
}
.lc-history__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px;
  color: var(--text-tertiary);
  font-size: 12px;
}
.lc-history__meta strong {
  color: var(--text-primary);
  font-size: 14px;
}
</style>
