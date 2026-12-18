<!--
  共享文本编辑器 —— Yjs 协同（Y.Text）+ 快照落库。

  <p><b>协同模型</b>：每份文本文档一个 Yjs 房间（{@code koi-shared-doc-<id>}），
  内容在 {@code Y.Text("content")} 里。多人同时输入由 Yjs 的 CRDT 合并，
  不再有「谁后保存谁覆盖谁」的问题；在线成员来自 awareness。</p>

  <p><b>落库</b>：Yjs 只做实时同步，不是业务库。自动保存仍按原来的快照链路
  （版本乐观锁 + SSE 推送）把 Y.Text 的当前内容写成服务端快照，历史版本、
  分享链接、下载都继续可用。</p>

  <p><b>初始化</b>：房间为空时用打开时拿到的快照做一次种子（Y.Map 里的
  {@code seeded} 标记保证多个客户端只种一次）。</p>

  <p><b>离线</b>：y-websocket 断开时输入仍然生效（本地 Y.Doc），快照自动保存照常；
  状态栏会提示「协同未连接」。</p>

  @author Buffy
  @since 2026/12/18（Yjs 协同改造，替换快照式 textarea）
-->

<template>
  <div class="tc-editor" data-testid="tc-collab-editor">
    <div class="tc-editor-bar">
      <span class="tc-editor-title">{{ fileName }}</span>
      <span class="tc-editor-status" :class="saveState">{{ saveStatusText }}</span>
      <span
        class="tc-editor-hub"
        :class="`hub-${presenceState}`"
        :data-conn="presenceState"
        :data-peers="peers.length"
        data-testid="tc-collab-presence"
        :title="presenceTitle"
      >
        <i class="tc-editor-hub-dot" aria-hidden="true" />
        {{ presenceText }}
      </span>
      <span v-if="peers.length" class="tc-editor-peers" aria-label="在线协作者">
        <span
          v-for="p in peers"
          :key="p.clientId"
          class="tc-editor-peer"
          :style="{ background: p.color }"
          :title="p.name"
        >{{ p.name.slice(-2) }}</span>
      </span>
      <span class="tc-editor-ver">版本 v{{ currentVersion }}</span>
      <div class="tc-editor-actions">
        <!-- 显式传 false：@click 会把 MouseEvent 当第一参数传进来，而第一参数是
             silent —— 直接写 @click="refreshSnapshot" 会让「手动刷新」被当成静默，
             冲突提示与成功提示都不会出现。第三参数 force：冲突后本地是脏的，
             必须放弃本地内容才能拉回服务端版本，否则永远解不开 conflict。 -->
        <ReButton size="small" text @click="refreshSnapshot(false, undefined, true)">刷新</ReButton>
        <ReButton size="small" :loading="saving" type="primary" @click="onSaveClick">保存</ReButton>
      </div>
    </div>
    <div class="tc-editor-body">
      <textarea
        ref="areaRef"
        :value="text"
        class="tc-editor-area"
        spellcheck="false"
        placeholder="在此输入协作内容…"
        @input="onInput"
      />
      <span class="tc-editor-count">{{ text.length }} 字符</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import * as Y from "yjs";
import { message } from "@repo/core";
import {
  getFileCollab,
  getFileCollabVersion,
  saveFileCollabSnapshot,
  subscribeFileCollab,
} from "../../api/filestorageApi";
import { useCollabAutosave, type CollabSaveContext } from "../../composables/useCollabAutosave";
import { useCollabRoom } from "../../composables/useCollabRoom";
import { SPACE_ROOM, docRoomName } from "../../utils/collabRoom";
import ReButton from "@repo/ui/re-button";

const props = defineProps<{
  /** 协同文档号 */
  collabId: string;
  /** 展示文件名 */
  fileName: string;
}>();

const initialSnapshot = defineModel<string>("initialSnapshot", { default: "" });
const initialVersion = defineModel<number>("initialVersion", { default: 0 });

/** 文本内容（= Y.Text 的镜像，供 textarea 渲染） */
const text = ref(initialSnapshot.value);
/** 当前已落库的版本号（乐观锁基准） */
const currentVersion = ref(initialVersion.value);
/** textarea 元素（光标位置保持用） */
const areaRef = ref<HTMLTextAreaElement | null>(null);

/** 文档房间：内容是 Y.Text，成员是同一份文档的在线协作者 */
const docRoom = useCollabRoom(docRoomName(props.collabId));
/** 共享空间房间：只用来广播「我正在编辑哪份文件」 */
useCollabRoom(SPACE_ROOM, { docId: props.collabId, mode: "editing" });

/** 在线成员（不含自己） */
const peers = computed(() => docRoom.peers.value);

/** 连接状态文案 */
const presenceState = computed(() => docRoom.status.value);
const presenceText = computed(() => {
  if (presenceState.value === "connected") {
    return peers.value.length ? `协同在线 · ${peers.value.length + 1} 人` : "协同在线";
  }
  if (presenceState.value === "connecting") return "协同连接中…";
  return "协同未连接 · 快照仍会保存";
});
const presenceTitle = computed(() =>
  peers.value.length ? `在线：${peers.value.map((p) => p.name).join("、")}` : "当前只有你在编辑",
);

/** 协同文本文档（未连接/未挂载时为空） */
let ytext: Y.Text | null = null;
/** 房间文档（种子标记用） */
let ydoc: Y.Doc | null = null;
/** 正在把远端内容写回 textarea（避免 input 事件反向覆盖） */
let disposed = false;

/** 文本变化观察器 */
const onRemoteText = (): void => {
  if (!ytext || disposed) return;
  const next = ytext.toString();
  if (next === text.value) return;
  const el = areaRef.value;
  const caret = el?.selectionStart ?? 0;
  text.value = next;
  void nextTick(() => {
    if (!el || document.activeElement !== el) return;
    const pos = Math.min(caret, next.length);
    el.setSelectionRange(pos, pos);
  });
};

/**
 * 用空房间初始化内容（只种一次）。
 *
 * <p>{@code seeded} 写在房间的 {@code meta} 里；多个客户端同时打开时只有第一个
 * 事务能写进去，后来的客户端直接读 Y.Text 的合并结果。</p>
 */
function seedIfEmpty(): void {
  if (!ytext || !ydoc) return;
  if (ytext.length > 0) return;
  const initial = initialSnapshot.value ?? "";
  if (!initial) return;
  const meta = ydoc.getMap("meta");
  ydoc.transact(() => {
    if (meta.get("seeded")) return;
    meta.set("seeded", true);
    ytext?.insert(0, initial);
  });
}

/**
 * 本地输入：把差异写进 Y.Text（保留远端并发输入）。
 *
 * <p>整段覆盖会把同时到达的远端内容冲掉，所以按「公共前缀 + 公共后缀」只替换中间段。</p>
 */
function onInput(e: Event): void {
  const el = e.target as HTMLTextAreaElement;
  const next = el.value;
  const caret = el.selectionStart ?? next.length;
  if (!ytext) {
    text.value = next;
    markDirty();
    return;
  }
  const prev = ytext.toString();
  if (next === prev) {
    text.value = next;
    return;
  }
  let start = 0;
  while (start < prev.length && start < next.length && prev[start] === next[start]) start += 1;
  let endPrev = prev.length;
  let endNext = next.length;
  while (endPrev > start && endNext > start && prev[endPrev - 1] === next[endNext - 1]) {
    endPrev -= 1;
    endNext -= 1;
  }
  ytext.doc?.transact(() => {
    if (endPrev > start) ytext?.delete(start, endPrev - start);
    const inserted = next.slice(start, endNext);
    if (inserted) ytext?.insert(start, inserted);
  });
  text.value = next;
  void nextTick(() => {
    if (document.activeElement === el) el.setSelectionRange(caret, caret);
  });
  markDirty();
}

/**
 * 把当前 Y.Text 内容写进协同服务（版本乐观锁）。
 *
 * <p>多人同时自动保存时会撞版本：撞了先读最新版本再重试，内容取的是 Yjs
 * 合并后的结果，重试不会丢别人的输入。</p>
 *
 * @param ctx 保存上下文（是否自动触发，决定要不要弹「已保存」）
 */
async function save(ctx: CollabSaveContext): Promise<void> {
  const value = text.value;
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const updated = await saveFileCollabSnapshot(props.collabId, value, currentVersion.value);
      currentVersion.value = updated.version;
      if (!ctx.auto) message.success("已保存");
      return;
    } catch (e) {
      lastError = e;
      try {
        const latest = await getFileCollabVersion(props.collabId);
        if (latest.version !== currentVersion.value) {
          currentVersion.value = latest.version;
          continue;
        }
      } catch {
        // 版本探针也失败：直接走失败分支，由控制器转 conflict
      }
      break;
    }
  }
  if (!disposed) {
    message.warning(lastError instanceof Error ? lastError.message : "保存失败（可能与他人冲突）");
  }
  throw lastError instanceof Error ? lastError : new Error("保存失败");
}

const {
  dirty,
  saving,
  state: saveState,
  statusText: saveStatusText,
  markDirty,
  saveNow,
  flushOnUnmount,
  reset,
  canPoll,
} = useCollabAutosave({
  save,
  savedText: () => `已同步 · v${currentVersion.value}`,
});

/** 用户点「保存」：走控制器（重复保存有门禁，失败已在 save 内提示） */
function onSaveClick(): void {
  void saveNow(false).catch(() => undefined);
}

/**
 * 拉服务端最新快照并整体替换房间内容（只用于版本回退）。
 *
 * @param silent       静默模式（轮询/SSE 触发时不打扰用户）
 * @param knownVersion 已知的最新版本（SSE 推送里带了版本号，省掉一次版本探针）
 * @param force        用户主动刷新 / 回退：放弃本地未保存内容
 */
async function refreshSnapshot(silent = false, knownVersion?: number, force = false): Promise<void> {
  try {
    const version = knownVersion ?? (await getFileCollabVersion(props.collabId)).version;
    if (version === currentVersion.value) {
      return;
    }
    if (dirty.value && !force) {
      if (!silent) {
        message.warning("本地有未保存改动，为避免覆盖他人内容请先保存或放弃本地改动");
      }
      return;
    }
    const latest = await getFileCollab(props.collabId);
    const next = latest.snapshot ?? "";
    // 整体替换：先清空再写入同一个事务；闭包里必须用局部变量，否则 TS 不认空值收窄
    const roomDoc = ydoc;
    const roomText = ytext;
    if (roomDoc && roomText) {
      roomDoc.transact(() => {
        if (roomText.length > 0) roomText.delete(0, roomText.length);
        if (next) roomText.insert(0, next);
        roomDoc.getMap("meta").set("seeded", true);
      });
    }
    text.value = next;
    currentVersion.value = latest.version;
    reset();
    if (!silent) message.success(`已刷新到他人保存的版本 v${latest.version}`);
  } catch (e) {
    if (!silent) message.error(e instanceof Error ? e.message : "刷新内容失败");
  }
}

/** SSE 变更订阅的取消函数（卸载时调用） */
let unsubscribe: (() => void) | null = null;

onMounted(() => {
  const handle = docRoom.room.value;
  if (!handle) return;
  ydoc = handle.doc;
  ytext = handle.doc.getText("content");
  ytext.observe(onRemoteText);

  /**
   * 空房间才用快照种内容。
   *
   * <p>y-websocket 的 {@code synced} 事件只在收到 sync step2 时触发，而**房间的第一个
   * 客户端**（服务端本来就没有状态）往往只收到 step1、永远等不到 step2；所以不能
   * 只靠 {@code synced}，还要在连接建立后与一个短宽限期各试一次。</p>
   */
  const trySeed = (): void => {
    if (disposed || !ytext || !ydoc) return;
    if (ytext.length === 0) seedIfEmpty();
    if (ytext.length > 0) text.value = ytext.toString();
  };
  handle.provider.on("synced", (isSynced: boolean) => {
    if (isSynced) trySeed();
  });
  handle.provider.on("status", (event: { status: string }) => {
    if (event.status === "connected") window.setTimeout(trySeed, 400);
  });
  // 宽限期：服务不可达时也要能把快照铺进编辑器（联网后再与远端合并）
  const seedTimer = window.setTimeout(trySeed, 800);

  if (ytext.length === 0) {
    text.value = initialSnapshot.value;
  } else {
    text.value = ytext.toString();
  }

  // 版本回退没有对应的实时操作帧，只能整段重拉；普通保存由 Yjs 同步，不再拉快照
  unsubscribe = subscribeFileCollab(props.collabId, (change) => {
    if (disposed) return;
    if (change.kind !== "restore") return;
    message.warning("文档已被回退到历史版本，正在重新加载…");
    void refreshSnapshot(false, change.version, true);
  });
  // 兜底：SSE 断连时靠轮询发现版本回退
  const timer = setInterval(() => {
    if (disposed || !canPoll(document.visibilityState === "visible")) return;
    void refreshSnapshot(true);
  }, 15000);
  onBeforeUnmount(() => {
    clearInterval(timer);
    clearTimeout(seedTimer);
  });
});

onBeforeUnmount(async () => {
  disposed = true;
  try {
    ytext?.unobserve(onRemoteText);
  } catch {
    // 房间可能已被销毁
  }
  ytext = null;
  ydoc = null;
  if (unsubscribe) {
    unsubscribe();
    unsubscribe = null;
  }
  await flushOnUnmount();
});
</script>

<style scoped>
.tc-editor {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 480px;
  overflow: hidden;
  border-radius: var(--radius-md, 10px);
  border: 1px solid var(--border-subtle, var(--el-border-color-lighter, #e8ebf0));
  background: var(--el-bg-color, #fff);
}
.tc-editor-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border-subtle, var(--el-border-color-lighter, #e8ebf0));
  flex-wrap: wrap;
}
.tc-editor-title {
  font-weight: 600;
  font-size: 14px;
  color: var(--text-primary, var(--el-text-color-primary, #303133));
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tc-editor-status {
  font-size: 12px;
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--brand-500, #409eff);
  color: #fff;
}
.tc-editor-status.saving { background: var(--metric-cpu, #409eff); }
.tc-editor-status.dirty { background: var(--status-warning, #e6a23c); }
.tc-editor-status.conflict { background: var(--status-error, #f56c6c); }
.tc-editor-hub {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-secondary, var(--el-text-color-secondary, #909399));
}
.tc-editor-hub-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--pulse-offline, #c0c4cc);
}
.hub-connected .tc-editor-hub-dot { background: var(--pulse-online, #67c23a); }
.hub-connecting .tc-editor-hub-dot { background: var(--pulse-unknown, #e6a23c); }
.tc-editor-peers { display: inline-flex; gap: 3px; }
.tc-editor-peer {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  color: var(--text-inverse, #fff);
  font-size: 10px;
  line-height: 20px;
  text-align: center;
  font-weight: 600;
}
.tc-editor-ver {
  font-size: 12px;
  color: var(--text-secondary, var(--el-text-color-secondary, #909399));
  font-variant-numeric: tabular-nums;
  margin-left: auto;
}
.tc-editor-actions { display: flex; align-items: center; gap: 4px; }
.tc-editor-body {
  flex: 1;
  min-height: 0;
  display: flex;
  position: relative;
}
.tc-editor-area {
  flex: 1;
  min-height: 0;
  resize: none;
  border: 0;
  outline: none;
  padding: 16px 20px 28px;
  font-family: var(--font-mono, "JetBrains Mono", Consolas, monospace);
  font-size: 13px;
  line-height: 1.7;
  color: var(--text-primary, var(--el-text-color-primary, #303133));
  background: var(--el-bg-color, #fff);
  white-space: pre-wrap;
  word-break: break-word;
}
.tc-editor-count {
  position: absolute;
  right: 12px;
  bottom: 8px;
  font-size: 11px;
  color: var(--text-tertiary, var(--el-text-color-placeholder, #a8abb2));
  background: var(--el-bg-color, #fff);
  padding: 0 4px;
}
</style>
