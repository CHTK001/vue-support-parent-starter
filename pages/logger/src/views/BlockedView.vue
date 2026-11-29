<script setup lang="ts">
/**
 * SDK 频控管理：只展示服务端仍处于封锁期的持久化状态。
 * 解除动作必须由管理员真实调用后端，不在前端修改或伪造状态。
 */
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref } from "vue";
import { message } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import ReTime from "@repo/ui/re-time";
import { fetchBlockedTraces, unblockTrace, type LoggerBlockedEntry } from "../api/logger";

const rows = ref<LoggerBlockedEntry[]>([]);
const loading = ref(false);
const loadError = ref(false);
const actionKey = ref("");
const keyword = ref("");
const scope = ref<"app" | "user">("app");
const value = ref("");

const columns: ReTableColumn[] = [
  { prop: "app", label: "应用", minWidth: 180 },
  { prop: "userId", label: "用户", minWidth: 180, showOverflowTooltip: true },
  { prop: "category", label: "类别", width: 120 },
  { prop: "blockedUntil", label: "封锁到期", width: 190 },
  { prop: "actions", label: "操作", width: 220 },
];

const filteredRows = computed(() => {
  const query = keyword.value.trim().toLowerCase();
  if (!query) return rows.value;
  return rows.value.filter((row) =>
    [row.app, row.userId, row.category].some((item) => String(item ?? "").toLowerCase().includes(query)),
  );
});

function actionId(targetScope: "app" | "user", target: string): string {
  return `${targetScope}:${target}`;
}

let loadSequence = 0;
let loadController: AbortController | null = null;
let actionController: AbortController | null = null;
let active = true;
let actionSequence = 0;

async function load(): Promise<void> {
  if (!active) return;
  const sequence = ++loadSequence;
  loadController?.abort();
  loadController = typeof AbortController === "function" ? new AbortController() : null;
  loading.value = true;
  loadError.value = false;
  try {
    const nextRows = (await fetchBlockedTraces(loadController?.signal)) ?? [];
    if (sequence === loadSequence) rows.value = nextRows;
  } catch {
    if (sequence === loadSequence) loadError.value = true;
  } finally {
    if (sequence === loadSequence) {
      loading.value = false;
      loadController = null;
    }
  }
}

async function unblock(targetScope: "app" | "user", target: string): Promise<number | undefined> {
  const normalized = target.trim();
  if (!active || !normalized || actionKey.value) return undefined;
  const sequence = ++actionSequence;
  const key = actionId(targetScope, normalized);
  actionKey.value = key;
  try {
    await message.confirm(
      `解除${targetScope === "app" ? "应用" : "用户"}「${normalized}」当前有效的 SDK 封锁？仅重置仍处于封锁期的频控记录。`,
      "解除 SDK 封锁",
      "解除",
      "取消",
      "warning",
    );
  } catch {
    if (sequence === actionSequence) actionKey.value = "";
    return undefined;
  }
  if (!active || sequence !== actionSequence) return undefined;
  actionController?.abort();
  actionController = typeof AbortController === "function" ? new AbortController() : null;
  try {
    const count = await unblockTrace(targetScope, normalized, actionController?.signal);
    if (!active || sequence !== actionSequence) return undefined;
    message.success(count > 0 ? `已解除 ${count} 条封锁记录` : "未找到仍处于封锁期的记录");
    await load();
    return count;
  } catch {
    // logger HTTP 层已提示真实后端错误；事件处理器不再产生未处理 rejection。
    return undefined;
  } finally {
    if (sequence === actionSequence) {
      actionKey.value = "";
      actionController = null;
    }
  }
}

async function unblockForm(): Promise<void> {
  const count = await unblock(scope.value, value.value);
  if (active && count !== undefined) value.value = "";
}

onMounted(load);
function cancelPending(): void {
  active = false;
  ++loadSequence;
  ++actionSequence;
  loadController?.abort();
  actionController?.abort();
  loadController = null;
  actionController = null;
  actionKey.value = "";
  loading.value = false;
}
onBeforeUnmount(cancelPending);
onDeactivated(cancelPending);
onActivated(() => {
  if (active) return;
  active = true;
  void load();
});
</script>

<template>
  <div class="blocked-view logger-scope">
    <div class="blocked-toolbar">
      <div class="blocked-toolbar__title">
        <strong>SDK 封锁管理</strong>
        <ReTag type="warning" size="small" effect="light">仅管理员</ReTag>
      </div>
      <div class="blocked-toolbar__actions">
        <select v-model="scope" class="blocked-select" aria-label="解除范围">
          <option value="app">按应用</option>
          <option value="user">按用户</option>
        </select>
        <input v-model="value" class="blocked-input" :placeholder="scope === 'app' ? '应用名' : '用户 ID'" aria-label="解除目标" @keyup.enter="unblockForm" />
        <ReButton type="primary" size="small" :disabled="!value.trim() || !!actionKey" @click="unblockForm">解除封锁</ReButton>
        <ReButton size="small" :loading="loading" @click="load">刷新</ReButton>
      </div>
    </div>

     <div class="blocked-note">
       最多显示 500 条当前封锁记录。解除后，已经本地暂停的 SDK 仍需等待暂停期结束或刷新页面。
       <input v-model="keyword" class="blocked-input blocked-input--search" placeholder="过滤应用 / 用户 / 类别" aria-label="过滤封锁记录" />
     </div>
     <div v-if="loadError" class="blocked-error" role="alert">
       <span>封锁记录加载失败，当前仍保留已有数据。</span>
       <ReButton size="small" @click="load">重试</ReButton>
     </div>

    <ReTable
      :columns="columns"
      :data="filteredRows"
      :loading="loading"
      :layout-table="{ minHeight: 0 }"
      :config="{ pagination: { hideOnSinglePage: true, hideWhenEmpty: true } }"
    >
      <template #col-app="{ row }">
        <span class="blocked-primary">{{ row.app || "-" }}</span>
      </template>
      <template #col-userId="{ row }">
        <span class="blocked-mono">{{ row.userId || "-" }}</span>
      </template>
      <template #col-category="{ row }">
        <ReTag size="small" effect="plain">{{ row.category || "-" }}</ReTag>
      </template>
      <template #col-blockedUntil="{ row }">
        <ReTime :value="row.blockedUntil" format="YYYY-MM-DD HH:mm:ss" relative placeholder="-" />
      </template>
      <template #col-actions="{ row }">
        <div class="blocked-row-actions">
          <ReButton
            v-if="row.app"
            size="small"
            plain
             :loading="actionKey === actionId('app', row.app)"
             :disabled="!!actionKey"
            @click="unblock('app', row.app)"
          >
            解除应用
          </ReButton>
          <ReButton
            v-if="row.userId"
            size="small"
            plain
             :loading="actionKey === actionId('user', row.userId)"
             :disabled="!!actionKey"
            @click="unblock('user', row.userId)"
          >
            解除用户
          </ReButton>
        </div>
      </template>
       <template #empty>
         <div class="blocked-empty">
           <strong>{{ loading ? "正在加载封锁记录" : loadError ? "封锁记录加载失败" : keyword.trim() ? "没有匹配的封锁记录" : "当前没有处于封锁期的 SDK 身份" }}</strong>
           <span>{{ loading ? "请稍候。" : loadError ? "保留已有数据未清空，请重试。" : "频控记录会在服务端超限后显示。" }}</span>
           <ReButton v-if="loadError" size="small" @click="load">重试</ReButton>
         </div>
       </template>
    </ReTable>
  </div>
</template>

<style scoped>
.blocked-view {
  display: flex;
  min-height: 100%;
  flex-direction: column;
  gap: 12px;
}

.blocked-toolbar,
.blocked-note {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.blocked-toolbar__title,
.blocked-toolbar__actions,
.blocked-row-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.blocked-toolbar__title {
  color: var(--text-primary);
}

.blocked-note {
  color: var(--text-secondary);
  font-size: 12px;
}

.blocked-input,
.blocked-select {
  box-sizing: border-box;
  height: 32px;
  border: 1px solid var(--border-light);
  border-radius: var(--el-border-radius-base);
  background: var(--bg-card);
  color: var(--text-primary);
  padding: 0 10px;
  outline: none;
}

.blocked-input:focus,
.blocked-select:focus {
  border-color: var(--brand-500);
  box-shadow: var(--focus-ring);
}

.blocked-input--search {
  min-width: 220px;
  margin-left: auto;
}

.blocked-primary {
  color: var(--text-primary);
  font-weight: 600;
}

.blocked-mono {
  color: var(--text-secondary);
  font-family: var(--font-mono);
}

.blocked-empty {
  display: grid;
  gap: 4px;
  justify-items: center;
  padding: 28px 12px;
  color: var(--text-secondary);
}

.blocked-empty span {
  color: var(--text-muted);
  font-size: 12px;
}

.blocked-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--border-light);
  border-radius: var(--el-border-radius-base);
  background: var(--bg-card);
  color: var(--text-secondary);
}

@media (max-width: 720px) {
  .blocked-toolbar__actions,
  .blocked-input--search {
    width: 100%;
  }

  .blocked-input--search {
    margin-left: 0;
  }
}
</style>
