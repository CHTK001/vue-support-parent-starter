<!--
  协同文本编辑器 —— 纯文本协同编辑（快照式，type = text）。

  快照 = 纯文本字符串；版本乐观锁 + SSE 推送 + 15s 轮询兜底（与 Word/Excel 编辑器同契约）。
  简单 textarea，右下角显示字符数。

  <p><b>自动保存</b>：调度与脏标记由 {@code composables/useCollabAutosave.ts} 统一提供
  （excel / word / text 共用一份），本组件只负责「把 textarea 内容发给后端」。</p>
-->

<template>
  <div class="tc-editor">
    <div class="tc-editor-bar">
      <span class="tc-editor-title">{{ fileName }}</span>
      <span class="tc-editor-status" :class="saveState">{{ saveStatusText }}</span>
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
        v-model="text"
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
import { onBeforeUnmount, onMounted, ref } from "vue";
import { message } from "@repo/core";
import {
  getFileCollab,
  getFileCollabVersion,
  saveFileCollabSnapshot,
  subscribeFileCollab,
} from "../../api/filestorageApi";
import { useCollabAutosave, type CollabSaveContext } from "../../composables/useCollabAutosave";
import ReButton from "@repo/ui/re-button";

const props = defineProps<{
  /** 协同文档号 */
  collabId: string;
  /** 展示文件名 */
  fileName: string;
}>();

const initialSnapshot = defineModel<string>("initialSnapshot", { default: "" });
const initialVersion = defineModel<number>("initialVersion", { default: 0 });

const text = ref(initialSnapshot.value);
const currentVersion = ref(initialVersion.value);

let pollTimer: ReturnType<typeof setInterval> | null = null;
let disposed = false;

/**
 * 把当前 textarea 内容写进协同服务。
 *
 * <p>调度、脏标记与重试都在 {@link useCollabAutosave} 里，这里只负责这一件事；
 * 失败向上抛，由控制器转 conflict 并暂停自动重试。</p>
 *
 * @param ctx 保存上下文（是否自动触发，决定要不要弹「已保存」）
 */
async function save(ctx: CollabSaveContext): Promise<void> {
  try {
    const updated = await saveFileCollabSnapshot(props.collabId, text.value, currentVersion.value);
    currentVersion.value = updated.version;
    if (!ctx.auto) message.success("已保存");
  } catch (e) {
    if (!disposed) {
      message.warning(e instanceof Error ? e.message : "保存失败（可能与他人冲突）");
    }
    throw e;
  }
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

/** 输入即标脏（顺带安排一次延迟保存） */
function onInput(): void {
  markDirty();
}

/** 用户点「保存」：走控制器（重复保存有门禁，失败已在 save 内提示） */
function onSaveClick(): void {
  void saveNow(false).catch(() => undefined);
}

/**
 * 拉最新内容并重放。
 *
 * @param silent       静默模式（轮询/SSE 触发时不打扰用户）
 * @param knownVersion 已知的最新版本（SSE 推送里带了版本号，省掉一次版本探针）
 * @param force        版本回退推送：服务端内容已被整体替换，本地未保存改动按放弃处理
 */
async function refreshSnapshot(silent = false, knownVersion?: number, force = false): Promise<void> {
  try {
    // 有版本提示（SSE）就直接用，否则先只问版本号：没变就结束，不拉全文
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
    if (latest.version === currentVersion.value) {
      currentVersion.value = latest.version;
      return;
    }
    text.value = latest.snapshot ?? "";
    currentVersion.value = latest.version;
    // 内容整体换成服务端版本，本地脏标记与编辑序号一起归零
    reset();
    if (!silent) message.success(`已刷新到他人保存的版本 v${latest.version}`);
  } catch (e) {
    if (!silent) message.error(e instanceof Error ? e.message : "刷新内容失败");
  }
}

/** SSE 变更订阅的取消函数（卸载时调用） */
let unsubscribe: (() => void) | null = null;

onMounted(() => {
  // 主通道：SSE 变更推送 —— 别人一保存就立刻知道（不用等轮询）
  unsubscribe = subscribeFileCollab(props.collabId, (change) => {
    if (disposed || change.version <= currentVersion.value) {
      return;
    }
    // 版本回退是服务端把内容整体换掉，没有对应的实时操作帧：
    // 必须强制重拉，否则 live 会话会一直显示被回退前的旧内容。
    if (change.kind === "restore") {
      message.warning("文档已被回退到历史版本，正在重新加载…");
      void refreshSnapshot(false, change.version, true);
      return;
    }
    void refreshSnapshot(true, change.version);
  });
  // 兜底通道：SSE 断连/被代理掐断时，每 15s 问一次版本号（几十字节）
  pollTimer = setInterval(() => {
    if (disposed || !canPoll(document.visibilityState === "visible")) {
      return;
    }
    void refreshSnapshot(true);
  }, 15000);
});

onBeforeUnmount(async () => {
  disposed = true;
  if (pollTimer) clearInterval(pollTimer);
  if (unsubscribe) {
    unsubscribe();
    unsubscribe = null;
  }
  // 离开前把未落盘的改动补一次：flushOnUnmount 会停掉定时器后直接跑一次保存
  // 并等它写完，避免用户直接关标签页/切路由丢内容。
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
  width: 100%;
  border: 0;
  outline: 0;
  resize: none;
  padding: 16px 20px;
  font-size: 14px;
  line-height: 1.7;
  color: var(--text-primary, var(--el-text-color-primary, #303133));
  background: var(--el-bg-color, #fff);
  font-family: var(--font-sans, "Helvetica Neue", Arial, "PingFang SC", "Microsoft YaHei", sans-serif);
}
.tc-editor-area::placeholder { color: var(--text-tertiary, var(--el-text-color-placeholder, #c0c4cc)); }
.tc-editor-count {
  position: absolute;
  right: 10px;
  bottom: 8px;
  font-size: 12px;
  color: var(--text-tertiary, var(--el-text-color-placeholder, #c0c4cc));
  pointer-events: none;
}
</style>