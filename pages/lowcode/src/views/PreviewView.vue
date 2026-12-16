<script setup lang="ts">
/**
 * 已发布页面预览。
 *
 * 只读已发布快照（`/v2/lowcode/render/{code}`）：编辑中的草稿不会出现在这里，
 * 因此预览结果与线上一致。未发布或页面不存在时给出明确文案，不渲染空白页。
 */
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import ReButton from "@repo/ui/re-button";
import ReErrorState from "@repo/ui/re-error-state";
import ReSkeleton from "@repo/ui/re-skeleton";
import { ArrowLeft } from "@element-plus/icons-vue";
import NodeRenderer from "../components/NodeRenderer.vue";
import { renderPageByCode } from "../api/lowcodeApi";
import { parseSchema } from "../utils/schema";
import type { LowcodeRenderResult, LowcodeSchema } from "../types";

defineOptions({ name: "LowcodePreview" });

const route = useRoute();
const router = useRouter();
const code = computed(() => String(route.params.code ?? ""));

const result = ref<LowcodeRenderResult | null>(null);
const schema = ref<LowcodeSchema | null>(null);
const loading = ref(true);
const error = ref("");

function errorText(value: unknown): string {
  return value instanceof Error ? value.message : String(value);
}

async function load(): Promise<void> {
  loading.value = true;
  error.value = "";
  try {
    const published = await renderPageByCode(code.value);
    result.value = published;
    schema.value = parseSchema(published.schema);
  } catch (failed) {
    error.value = errorText(failed);
  } finally {
    loading.value = false;
  }
}

function back(): void {
  void router.push("/lowcode/pages");
}

onMounted(() => {
  void load();
});
</script>

<template>
  <div class="lc-preview">
    <div class="lc-preview__bar">
      <ReButton layout="square" :icon="ArrowLeft" tip="返回页面列表" aria-label="返回页面列表" @click="back"/>
      <div class="lc-preview__meta">
        <strong>{{ result?.name || code }}</strong>
        <span v-if="result">{{ result.code }} · 发布 v{{ result.version }}</span>
        <span class="lc-preview__badge">只读 · 已发布快照</span>
      </div>
    </div>

    <ReSkeleton v-if="loading" :rows="8" loading animated/>
    <ReErrorState
      v-else-if="error"
      type="empty"
      title="无法渲染页面"
      :description="error"
      retry-text="重试"
      @retry="load"
    />
    <div v-else-if="schema" class="lc-preview__stage">
      <div class="lc-preview__page">
        <NodeRenderer v-for="node in schema.items" :key="node.id" :node="node"/>
        <p v-if="!schema.items.length" class="lc-preview__empty">该页面暂无内容</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.lc-preview {
  display: flex;
  flex-direction: column;
  gap: 12px;
  flex: 1 1 auto;
  min-height: 0;
}
.lc-preview__bar {
  display: flex;
  align-items: center;
  gap: 10px;
}
.lc-preview__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 10px;
  color: var(--text-tertiary);
  font-size: 12px;
}
.lc-preview__meta strong {
  color: var(--text-primary);
  font-size: 16px;
}
.lc-preview__badge {
  padding: 1px 8px;
  color: var(--brand-600);
  background: var(--brand-50);
  border-radius: 999px;
}
.lc-preview__stage {
  overflow: auto;
  padding: 24px;
  background: var(--bg-fill);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md, 8px);
}
.lc-preview__page {
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-width: 420px;
  min-height: 320px;
  margin: 0 auto;
  padding: 20px;
  background: var(--bg-container);
  border-radius: var(--radius-lg, 12px);
  box-shadow: var(--shadow-sm);
}
.lc-preview__empty {
  margin: 40px 0;
  color: var(--text-tertiary);
  font-size: 13px;
  text-align: center;
}
</style>
