<!--
  协同文档全屏编辑视图 —— 新浏览器标签页打开，顶部无返回，专注编辑。

  路由：/file-collabs/edit/:id
  能力：加载协同文档 → 按类型进入可编辑编辑器（excel=xlsx / word=docx，统一由
        office-engine 渲染；text=纯文本）。页面不提供返回按钮，关闭标签页即离开；
        保存由各编辑器内部定时异步完成。
-->

<template>
  <div v-if="!doc && !errorText" class="ce-loading">
    <ReLoader :loading="true" text="正在打开协同文档…" fullscreen />
  </div>
  <div v-else-if="!doc" class="ce-error">
    <span>{{ errorText || "文档不存在或已删除" }}</span>
  </div>
  <div v-else class="ce-page">
    <div class="ce-bar">
      <span class="ce-icon" v-html="collabIcon(doc)"></span>
      <span class="ce-name">{{ doc.fileName }}</span>
      <span class="ce-meta">{{ doc.path || "根目录" }} · v{{ doc.version }} · 自动保存</span>
    </div>
    <div class="ce-body" v-if="contentReady">
      <FileCollabEditor
        v-if="doc.type === 'excel' || doc.type === 'word'"
        :key="doc.id"
        :collab-id="doc.id"
        :file-name="doc.fileName"
        :doc-type="doc.type"
        :initial-snapshot="snapshot"
        :initial-version="version"
        :initial-hub-seq="hubSeqPromise"
      />
      <TextCollabEditor
        v-else
        :key="doc.id"
        :collab-id="doc.id"
        :file-name="doc.fileName"
        :initial-snapshot="snapshot"
        :initial-version="version"
      />
    </div>
    <div v-else class="ce-body ce-body-loading">
      <ReLoader :loading="true" text="正在加载文档内容…" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { defineAsyncComponent, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import ReLoader from "@repo/ui/re-loader";
import TextCollabEditor from "../components/collab/TextCollabEditor.vue";
import { fileSvg } from "../utils/fileKind";
import { getFileCollab, getFileCollabHubState, type FileCollabInfo } from "../api/filestorageApi";
import { consumePrefetchedCollab, consumePrefetchedHubSeq } from "../utils/collabOpenPrefetch";

// office-engine 重依赖仍按类型异步加载；text 编辑器本身很轻，静态随视图一起加载，
// 少一次动态 import 往返（它不引入 office-engine，纯文本路径依旧零引擎 chunk）。
// 编辑器替换点：接入 MROffice 等新引擎只需换掉下方 loader，自动保存
// （useCollabAutosave）、快照备份与协同协议都不依赖具体编辑器实现。
const FileCollabEditor = defineAsyncComponent(() => import("../components/collab/FileCollabEditor.vue"));

const route = useRoute();
const doc = ref<FileCollabInfo | null>(null);
const loading = ref(true);
const errorText = ref("");
const snapshot = ref("");
const version = ref(0);
/** 详情是否已到（含快照）。元数据先到时为 false：只渲标题栏，正文区继续加载。 */
const contentReady = ref(false);
/** office 文档提前发起的 hub 序号请求；与编辑器 chunk 下载并行 */
const hubSeqPromise = ref<Promise<number> | null>(null);

// 详情请求发起的同时立即发出 hub 态（与编辑器 chunk 并行，不等详情返回）；
// office 文档用得到，text 文档拿到的 Promise 不被使用，无额外等待。
function fireHubState(id: string): Promise<number> {
  return consumePrefetchedHubSeq(id)
    ?? getFileCollabHubState(id)
      .then((state) => state.snapshotSeq ?? 0)
      .catch(() => 0);
}

function collabIcon(c: FileCollabInfo): string {
  const lower = (c.fileName || "").toLowerCase();
  if (c.type === "text" || lower.endsWith(".txt") || lower.endsWith(".md")) return fileSvg("a.txt", false);
  return fileSvg(c.fileName || "file.txt", false);
}

/** 加载请求序号：后发请求覆盖先发，避免旧文档的慢响应覆盖新文档 */
let loadToken = 0;

onMounted(() => {
  void loadDoc(route.params.id);
});

// 同一标签页内 /edit/:id 参数变化时组件会被复用：必须重新加载并靠 :key 重建编辑器
watch(() => route.params.id, (id) => {
  void loadDoc(id);
});

/**
 * 加载（或切换）协同文档。
 *
 * @param rawId 路由参数中的文档号
 */
async function loadDoc(rawId: unknown): Promise<void> {
  const id = String(rawId ?? "");
  const token = ++loadToken;
  doc.value = null;
  snapshot.value = "";
  version.value = 0;
  hubSeqPromise.value = null;
  contentReady.value = false;
  errorText.value = "";
  if (!id) {
    errorText.value = "缺少文档标识";
    loading.value = false;
    return;
  }
  loading.value = true;
  const detailRequest = consumePrefetchedCollab(id) ?? getFileCollab(id);
  hubSeqPromise.value = fireHubState(id);
  // 元数据先行：详情一到先渲标题栏，编辑器等快照就绪再挂。
  // 标题栏需要 canWrite 判定：无权限时不渲染标题栏，直接走错误态。
  try {
    const detail = await detailRequest;
    if (token !== loadToken) return;
    if (detail.canWrite === false) {
      errorText.value = "当前账号没有该协同文档的编辑权限";
      doc.value = null;
      return;
    }
    doc.value = detail;
    snapshot.value = detail.snapshot ?? "";
    version.value = detail.version ?? 0;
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
.ce-loading,
.ce-error {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--el-bg-color-page);
  color: var(--text-secondary, var(--el-text-color-secondary));
}
.ce-page {
  position: fixed;
  inset: 0;
  display: flex;
  flex-direction: column;
  background: var(--el-bg-color-page);
}
.ce-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 18px;
  background: var(--el-bg-color);
  border-bottom: 1px solid var(--border-subtle, var(--el-border-color-lighter));
}
.ce-icon { display: inline-flex; }
.ce-icon :deep(svg) { width: 22px; height: 22px; }
.ce-name { font-weight: 600; color: var(--text-primary, var(--el-text-color-primary)); }
.ce-meta {
  margin-left: auto;
  font-size: 12px;
  color: var(--text-secondary, var(--el-text-color-secondary));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ce-body {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}
.ce-body > * { flex: 1; min-width: 0; }
</style>
