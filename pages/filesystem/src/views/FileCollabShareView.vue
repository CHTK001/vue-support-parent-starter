<!--
  协同分享只读视图 —— 全屏展示，无返回栏（按分享需求「全屏显示，不再有返回」）。

  路由：/file-collabs/share/:id
  能力：加载协同文档 → 按类型渲染只读内容（excel/word 由 office-engine 只读渲染，
        text 直接渲染快照）。页面不提供返回按钮，浏览器后退可离开。
-->

<template>
  <div v-if="!doc && !errorText" class="cs-loading">
    <ReLoader :loading="true" text="正在打开分享文档…" fullscreen />
  </div>
  <div v-else-if="!doc" class="cs-error">
    <span>{{ errorText || "文档不存在或已删除" }}</span>
  </div>
  <div v-else class="cs-page">
    <div class="cs-bar">
      <span class="cs-title" v-html="collabIcon(doc)"></span>
      <span class="cs-name">{{ doc.fileName }}</span>
      <span class="cs-meta">{{ doc.path || "根目录" }} · {{ visibilityLabel(doc) }} · v{{ doc.version }}</span>
    </div>
    <div class="cs-body" v-if="contentReady">
      <FileCollabEditor
        v-if="doc.type === 'excel' || doc.type === 'word'"
        :key="doc.id"
        :collab-id="doc.id"
        :file-name="doc.fileName"
        :doc-type="doc.type"
        readonly
        :initial-snapshot="doc.snapshot"
        :initial-version="doc.version"
        :initial-hub-seq="hubSeqPromise"
      />
      <pre v-else class="cs-text">{{ doc.snapshot }}</pre>
    </div>
    <div v-else class="cs-body cs-body-loading">
      <ReLoader :loading="true" text="正在加载文档内容…" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { defineAsyncComponent, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import ReLoader from "@repo/ui/re-loader";
import { getFileCollab, getFileCollabHubState, type FileCollabInfo } from "../api/filestorageApi";
import { consumePrefetchedCollab, consumePrefetchedHubSeq } from "../utils/collabOpenPrefetch";
import { fileSvg } from "../utils/fileKind";

// 只读分享页按类型异步加载：office-engine 仅 excel/word 文档才拉取，
// text 文档直接渲染 <pre> 快照，不加载编辑器 chunk。
// 编辑器替换点：接 MROffice 等新引擎只需换掉这行 loader，只读协同协议不变。
const FileCollabEditor = defineAsyncComponent(() => import("../components/collab/FileCollabEditor.vue"));

const route = useRoute();
const doc = ref<FileCollabInfo | null>(null);
const loading = ref(true);
const errorText = ref("");
/** 详情是否已到（含快照）。元数据先到时为 false：只渲标题栏，正文区继续加载。 */
const contentReady = ref(false);
/** office 文档提前发起的 hub 序号请求；与编辑器 chunk 下载并行 */
const hubSeqPromise = ref<Promise<number> | null>(null);

function collabIcon(c: FileCollabInfo): string {
  const lower = (c.fileName || "").toLowerCase();
  if (c.type === "text" || lower.endsWith(".txt") || lower.endsWith(".md")) return fileSvg("a.txt", false);
  return fileSvg(c.fileName || "file.txt", false);
}

function visibilityLabel(c: FileCollabInfo): string {
  return c.visibility === "PUBLIC" ? "公开" : `私有（${c.allowedUserIds?.length ?? 0} 人）`;
}

/** 加载请求序号：后发请求覆盖先发，避免旧文档慢响应覆盖新文档 */
let loadToken = 0;

onMounted(() => {
  void loadDoc(route.params.id);
});

// 同一标签页内 /share/:id 参数变化时复用组件：重新加载并靠 :key 重建 office 编辑器
watch(() => route.params.id, (id) => {
  void loadDoc(id);
});

/**
 * 加载（或切换）只读分享文档。
 *
 * @param rawId 路由参数中的文档号
 */
async function loadDoc(rawId: unknown): Promise<void> {
  const id = String(rawId ?? "");
  const token = ++loadToken;
  doc.value = null;
  hubSeqPromise.value = null;
  contentReady.value = false;
  errorText.value = "";
  if (!id) {
    loading.value = false;
    return;
  }
  loading.value = true;
  const detailRequest = consumePrefetchedCollab(id) ?? getFileCollab(id);
  // 优先用启动期预取（轻量入口 boot 阶段已与详情并行发出）；未命中才现发
  hubSeqPromise.value = consumePrefetchedHubSeq(id)
    ?? getFileCollabHubState(id)
      .then((state) => state.snapshotSeq ?? 0)
      .catch(() => 0);
  // 元数据先行：详情一到先渲标题栏，loading 保持 true 直到快照就绪再挂编辑器
  try {
    const detail = await detailRequest;
    if (token !== loadToken) return;
    doc.value = detail;
    contentReady.value = true;
  } catch (e) {
    if (token !== loadToken) return;
    errorText.value = (e as Error)?.message ?? "";
    doc.value = null;
  } finally {
    if (token === loadToken) {
      loading.value = false;
    }
  }
}
</script>

<style scoped>
.cs-loading, .cs-error {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--el-bg-color-page, #f5f7fa);
  color: var(--text-secondary, var(--el-text-color-secondary, #909399));
}
.cs-page {
  position: fixed;
  inset: 0;
  display: flex;
  flex-direction: column;
  background: var(--el-bg-color-page, #f5f7fa);
}
.cs-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 18px;
  background: var(--el-bg-color, #fff);
  border-bottom: 1px solid var(--border-subtle, var(--el-border-color-lighter, #e8ebf0));
}
.cs-title { display: inline-flex; }
.cs-title :deep(svg) { width: 22px; height: 22px; }
.cs-name { font-weight: 600; color: var(--text-primary, var(--el-text-color-primary, #303133)); }
.cs-meta {
  margin-left: auto;
  font-size: 12px;
  color: var(--text-secondary, var(--el-text-color-secondary, #909399));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cs-body {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}
.cs-body > * { flex: 1; min-width: 0; }
.cs-html {
  flex: 1;
  overflow-y: auto;
  padding: 20px 28px;
  background: #fff;
  line-height: 1.7;
  color: var(--text-primary, var(--el-text-color-primary, #303133));
}
.cs-text {
  margin: 0;
  flex: 1;
  overflow-y: auto;
  padding: 20px 28px;
  background: #fff;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: var(--font-mono, "JetBrains Mono", Consolas, monospace);
  font-size: 13px;
  color: var(--text-primary, var(--el-text-color-primary, #303133));
}
</style>