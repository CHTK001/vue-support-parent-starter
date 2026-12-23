<!--
  OAuth 凭据中心（页面包 @pages/oauth）

  左：卡组列表（种类页签 + 状态筛选 + 排序 + 关键词 + 批量）
  中：三视图（总览便当 / 轨道 / 时间轴）
  右：检视

  三视图共用 utils/credential.ts 的状态推导（badgeOf / summarize），不各算一套。
-->
<template>
  <div class="oc-wrap">
   <div class="oc-canvas">
    <!-- 顶部数字带（唯一顶条，无页头） -->
    <div class="oc-band" role="status" aria-live="polite">
      <div class="oc-band__counts" role="group" aria-label="按状态筛选">
        <button type="button" class="oc-band__item oc-band__item--total" :class="{ 'is-on': filter.status === 'ALL' }" :aria-pressed="filter.status === 'ALL' ? 'true' : 'false'" @click="pickStatus('ALL')">
          <strong>{{ counts.total }}</strong> 条凭据
        </button>
        <button type="button" class="oc-band__item" :class="{ 'is-on': filter.status === 'ok' }" :aria-pressed="filter.status === 'ok' ? 'true' : 'false'" @click="pickStatus('ok')"><strong>{{ counts.ok }}</strong> 可用</button>
        <button type="button" class="oc-band__item oc-band__item--soon" :class="{ 'is-on': filter.status === 'soon' }" :aria-pressed="filter.status === 'soon' ? 'true' : 'false'" @click="pickStatus('soon')"><strong>{{ counts.soon }}</strong> 即将到期</button>
        <button type="button" class="oc-band__item oc-band__item--expired" :class="{ 'is-on': filter.status === 'expired' }" :aria-pressed="filter.status === 'expired' ? 'true' : 'false'" @click="pickStatus('expired')"><strong>{{ counts.expired }}</strong> 已过期</button>
        <button type="button" class="oc-band__item oc-band__item--quota" :class="{ 'is-on': filter.status === 'quota' }" :aria-pressed="filter.status === 'quota' ? 'true' : 'false'" @click="pickStatus('quota')"><strong>{{ counts.quota }}</strong> 额度用尽</button>
        <button type="button" class="oc-band__item oc-band__item--off" :class="{ 'is-on': filter.status === 'off' }" :aria-pressed="filter.status === 'off' ? 'true' : 'false'" @click="pickStatus('off')"><strong>{{ counts.off }}</strong> 已停用</button>
      </div>
      <div class="oc-band__right">
        <span v-if="realtimeOn" class="oc-band__live" :title="liveTitle" role="status">
          <span class="oc-band__live-dot" aria-hidden="true" />
          实时<span v-if="realtimeStats"> · 活跃用户 {{ realtimeStats.activeOwners }}</span>
        </span>
        <span class="oc-band__time">{{ loadedText }}</span>
        <button type="button" class="oc-band__refresh" aria-label="刷新凭据列表" @click="reloadNow">
          <span aria-hidden="true">{{ refreshing ? "刷新中…" : "刷新" }}</span>
        </button>
      </div>
    </div>

    <div class="oc-island">
    <ReRailColumns
      class="oc"
      :columns="ocColumns"
      storage-key="oauth.columns.v1"
      :width-keys="{ rail: 'oauth.rail.width.v1', insp: 'oauth.insp.width.v1' }"
      :stack-at="1280"
    >
      <template #col-rail>
      <!-- 左：卡组 -->
      <section class="oc__rail" aria-label="凭据列表">
        <div class="oc__head">
          <span class="oc__head-title">
            <ReIcon name="Key" :size="15" />
            密钥
          </span>
          <button type="button" class="oc__create" @click="openCreate">+ 签发凭据</button>
        </div>

        <div class="oc__tools">
          <div class="oc__search">
            <ReIcon name="Search" :size="13" class="oc__search-icon" aria-hidden="true" />
            <input v-model="filter.keyword" type="search" placeholder="搜索名称 / Key / 备注" aria-label="搜索凭据" />
          </div>
          <select v-model="sortBy" class="oc__sort" aria-label="排序方式">
            <option v-for="s in SORT_OPTIONS" :key="s.value" :value="s.value">{{ s.label }}</option>
          </select>
          <button type="button" class="oc__tool" @click="toggleMultiMode">
            {{ multiMode ? "退出多选" : "批量操作" }}
          </button>
        </div>

        <div class="oc__filters" role="group" aria-label="状态筛选">
          <button
            v-for="s in STATUS_OPTIONS"
            :key="s.value"
            type="button"
            class="oc__sf"
            :class="{ 'is-on': filter.status === s.value }"
            :aria-pressed="filter.status === s.value ? 'true' : 'false'"
            @click="filter.status = s.value; clearRevealed()"
          >
            {{ s.label }}
          </button>
        </div>

        <!-- 批量操作条（多选态才出现） -->
        <div v-if="multiMode" class="oc__bulk" role="toolbar" aria-label="批量操作">
          <span class="oc__bulk-count">已选 {{ picked.size }} 条</span>
          <button type="button" class="oc__bulk-btn" @click="runBulk('disable')">停用</button>
          <button type="button" class="oc__bulk-btn" @click="runBulk('reset')">重置额度</button>
          <button type="button" class="oc__bulk-btn oc__bulk-btn--danger" @click="runBulk('delete')">删除</button>
          <button type="button" class="oc__bulk-btn oc__bulk-btn--ghost" @click="clearPicked">清空</button>
        </div>

        <!-- 单类失败提示 -->
        <div v-if="partialErrors.length" class="oc__partial">
          <span>{{ failedKindText }} 加载失败</span>
          <button type="button" class="oc__partial-retry" @click="retryFailed">重试</button>
        </div>

        <!-- 列表主体：骨架 / 失败 / 空态 / 真实行 -->
        <div class="oc__list" ref="listEl">
          <template v-if="!bootstrapped">
            <div v-for="i in 5" :key="i" class="oc__skrow" aria-hidden="true">
              <span class="oc__skbar" />
              <span class="oc__skbar oc__skbar--short" />
            </div>
          </template>
          <div v-else-if="listError && !rows.length" class="oc__empty"><p>{{ listError }}</p><button type="button" @click="reloadNow">重试</button></div>
          <div v-else-if="!rows.length" class="oc__empty">
            <p>还没有凭据</p>
            <p class="oc__empty-sub">点击上方「+ 签发凭据」创建第一个 AppKey 或 AK/SK</p>
          </div>
          <div v-else-if="!visibleRows.length" class="oc__empty">
            <p>没有匹配的凭据</p>
            <p class="oc__empty-sub">试试调整筛选条件或搜索关键词</p>
          </div>
          <template v-else>
            <CredentialRowItem
              v-for="row in pagedRows"
              :key="row.id"
              :row="row"
              :active="row.id === activeId"
              :multi-mode="multiMode"
              :picked="picked.has(row.id)"
              @pick="onPick"
              @copy="copyIdent"
              @action="onRowAction"
            />
            <!-- 触底增量加载：骨架 + 观察哨兵；到底显示「已加载全部 N 条」 -->
            <div v-if="loadingMore" class="oc__more-loading" aria-hidden="true">
              <span class="oc__skbar" />
              <span class="oc__skbar oc__skbar--short" />
            </div>
            <div
              ref="listSentinel"
              class="oc__sentinel"
              :aria-label="hasMore ? '继续滚动加载更多' : '已加载全部凭据'"
            >
              <span v-if="!hasMore" class="oc__more-done">已加载全部 {{ visibleRows.length }} 条</span>
            </div>
          </template>
        </div>

        <!-- 种类切换（底部段，对齐 Infisical 的底部环境切换） -->
        <div class="oc__tabs" role="tablist">
          <button
            v-for="t in KIND_TABS"
            :key="t.value"
            type="button"
            role="tab"
            class="oc__tab"
            :class="{ 'is-on': filter.kind === t.value }"
            :aria-selected="filter.kind === t.value ? 'true' : 'false'"
            @click="switchKind(t.value)"
          >
            {{ t.label }}<span class="oc__tab-num">{{ kindCounts[t.value] }}</span>
          </button>
        </div>
      </section>
      </template>

      <template #col-main>
      <section class="oc__main" aria-label="凭据总览">
        <div class="oc__switch" role="tablist" aria-label="视图切换" @keydown="onSwitchKey">
          <button
            v-for="(v, i) in VIEWS"
            :key="v.value"
            type="button"
            role="tab"
            class="oc__switch-btn"
            :class="{ 'is-on': currentView === v.value }"
            :aria-selected="currentView === v.value ? 'true' : 'false'"
            :tabindex="currentView === v.value ? 0 : -1"
            @click="currentView = v.value"
          >
            {{ v.label }}
          </button>
          <button
            type="button"
            class="oc__collapse"
            :class="{ 'is-on': inspectorOpen }"
            :aria-pressed="inspectorOpen ? 'true' : 'false'"
            :title="inspectorOpen ? '折叠检视栏' : '展开检视栏'"
            @click="toggleInspector"
          >
            {{ inspectorOpen ? '折叠检视' : '展开检视' }}
          </button>
        </div>

        <div class="oc__view">
          <!-- 总览便当 -->
          <template v-if="currentView === 'overview'">
            <div class="oc__bento">
              <CredentialHealth :counts="counts" />
              <ExpiryWindow :rows="rows" @pick="onPick" />
            </div>
            <div class="oc__policy">
              <div class="oc__policy-head">
                <span class="oc__policy-title">服务端策略</span>
                <span class="oc__policy-off">服务端策略未解锁</span>
              </div>
              <div class="oc__policy-line">
                <input v-model="adminToken" type="password" class="oc__policy-token" placeholder="X-OAuth-Admin-Token" aria-label="OAuth 管理令牌" />
                <button type="button" class="oc__policy-read" @click="readPolicy">读取策略</button>
              </div>
              <p v-if="policyError" class="oc__policy-err">{{ policyError }}</p>
            </div>
          </template>

          <!-- 轨道：降级占位（源码事故后最小重建，轨道视图待恢复） -->
          <template v-else-if="currentView === 'orbit'">
            <OrbitView :rows="rows" :active-id="activeId" @pick="onPick" />
          </template>

          <!-- 时间轴 -->
           <template v-else>
            <TimelineView :rows="rows" :active-id="activeId" @pick="onPick" />
          </template>
        </div>
      </section>
      </template>

      <template #col-insp>
      <!-- 右：检视 -->
      <CredentialInspector
        :row="activeRow"
        :revealed="revealed"
        @rotate="askRotate"
        @edit="openEdit"
        @toggle-status="askToggleStatus"
        @remove="askRemove"
        @reset-quota="askResetQuota"
      />
      </template>
    </ReRailColumns>
    </div>
   </div>

   <CredentialFormDialog
      v-model="formVisible"
      :source="editing"
      :submitting="submitting"
      @submit="onSubmit"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { confirmThen, message } from "@repo/core";
import ReIcon from "@repo/ui/re-icon";
import ReRailColumns from "@repo/ui/re-rail-columns";
import type { ReRailColumn } from "@repo/ui/re-rail-columns";

import CredentialRowItem from "./../components/CredentialRowItem.vue";
import CredentialInspector from "./../components/CredentialInspector.vue";
import CredentialFormDialog from "./../components/CredentialFormDialog.vue";
import CredentialHealth from "./../components/CredentialHealth.vue";
import ExpiryWindow from "./../components/ExpiryWindow.vue";
import OrbitView from "./../components/OrbitView.vue";
import TimelineView from "./../components/TimelineView.vue";
import {
  STATUS_OPTIONS,
  SORT_OPTIONS,
  KIND_TABS,
  useCredentials,
  errorText,
  type KindFilter,
  type StatusFilter,
} from "./../composables/useCredentials";
import { relativeTime } from "./../utils/credential";
import { useOAuthRealtime, toStats, type OAuthCredentialStats } from "./../composables/useOAuthRealtime";
import { adminRequest, type CredentialKind, type CredentialPayload, type CredentialRow } from "./../api/oauthApi";

const {
  rows,
  visibleRows,
  pagedRows,
  hasMore,
  loadingMore,
  loadMore,
  counts,
  kindCounts,
  loading,
  bootstrapped,
  loadedAt,
  listError,
  partialErrors,
  filter,
  sortBy,
  revealed,
  reload,
  retryFailed,
  clearRevealed,
  create,
  update,
  rotate,
  remove,
  resetCallCount,
  toggleStatus,
  runBatch,
} = useCredentials();

const refreshing = computed(() => loading.value);

/** 原生 click 事件不能直接把 MouseEvent 当成 reload 的 options。 */
function reloadNow(): void {
  void reload();
}

/** 单类失败提示文案（AppKey / AK/SK 中文名） */
const failedKindText = computed(() =>
  partialErrors.value
    .map((e) => (e.kind === "APPKEY" ? "AppKey" : "AK/SK"))
    .join(" / "),
);

const loadedText = computed(() => {
  if (!loadedAt.value) return bootstrapped.value ? "尚未成功加载" : "加载中…";
  return `更新于 ${relativeTime(loadedAt.value)}`;
});

/**
 * 实时推送（SSE + Socket 双全局）。
 *
 * <p>变更事件静默重载列表（400ms 防抖，避免批量操作连发）；
 * 统计事件直接更新数字带旁的活跃用户读数。</p>
 */
const realtimeStats = ref<OAuthCredentialStats | null>(null);
const realtimeOn = ref(false);
let realtimeTimer: ReturnType<typeof setTimeout> | null = null;

const liveTitle = computed(() => {
  const s = realtimeStats.value;
  if (!s) return "实时通道已连接";
  return `实时通道已连接 · 归属用户 ${s.owners} 个 · 近 5 分钟活跃 ${s.activeOwners} 个 · 累计调用 ${s.callCountSum} 次`;
});

/**
 * 上一次统计的总数（用于判断「确实发生了增删」）。
 *
 * <p>不能直接拿 stats.total 与 rows.length 比较：stats 是后端全量（不过滤 owner），
 * rows 只含当前用户可见的行，两者天然可能不等，会导致每轮心跳都触发刷新、列表闪烁。</p>
 */
const prevStatsTotal = ref<number | null>(null);

useOAuthRealtime((kind, data) => {
  if (kind === "connected") {
    // 通道建连成功即点亮「实时」标记（不依赖是否有数据变化）
    realtimeOn.value = true;
    return;
  }
  realtimeOn.value = true;
  if (kind === "stats") {
    const s = toStats(data);
    realtimeStats.value = s;
    // 兜底：统计总数相对上一轮发生变化 = 确实增删了 → 静默刷新。
    // stats 有 10 秒强制心跳，用它做最终一致性，不依赖 credential-changed 单条事件。
    if (prevStatsTotal.value !== null && prevStatsTotal.value !== s.total) {
      void reload({ silent: true });
    }
    prevStatsTotal.value = s.total;
    return;
  }
  if (realtimeTimer) clearTimeout(realtimeTimer);
  realtimeTimer = setTimeout(() => {
    realtimeTimer = null;
    void reload({ silent: true });
  }, 400);
});

/** 视图页签 */
const VIEWS = [
  { value: "overview", label: "总览" },
  { value: "orbit", label: "轨道" },
  { value: "timeline", label: "时间轴" },
] as const;

const currentView = ref<(typeof VIEWS)[number]["value"]>("overview");

const switchRef = ref<HTMLElement | null>(null);
function onSwitchKey(e: KeyboardEvent): void {
  const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
  if (!keys.includes(e.key)) return;
  e.preventDefault();
  const idx = VIEWS.findIndex((v) => v.value === currentView.value);
  let next = idx;
  if (e.key === "ArrowLeft") next = (idx + VIEWS.length - 1) % VIEWS.length;
  else if (e.key === "ArrowRight") next = (idx + 1) % VIEWS.length;
  else if (e.key === "Home") next = 0;
  else next = VIEWS.length - 1;
  currentView.value = VIEWS[next].value;
}

/** 选中行（按 id 从 rows 实时查，改名 / 刷新自动同步） */
const activeId = ref("");
const activeRow = computed<CredentialRow | null>(() => rows.value.find((r) => r.id === activeId.value) ?? null);

/** 每次选中都清空一次性明文：即使点回同一条也不能让明文复活 */
function onPick(row: CredentialRow): void {
  if (multiMode.value) {
    togglePicked(row.id);
    return;
  }
  clearRevealed();
  activeId.value = row.id;
}

/** 行内复制标识（AppKey / AK），不必先点开检视 */
async function copyIdent(row: CredentialRow): Promise<void> {
  try {
    await navigator.clipboard.writeText(row.appKey || "");
    message.success("标识已复制");
  } catch {
    message.error("复制失败，请手动选择文本");
  }
}

/** 种类切换 */
function switchKind(kind: KindFilter): void {
  filter.kind = kind;
  clearRevealed();
}

/** 数字带点击：直接按该状态筛选（顶条是最自然的入口，少一步操作） */
function pickStatus(status: StatusFilter): void {
  filter.status = status;
  clearRevealed();
}

/**
 * 三栏布局交给 ReRailColumns（列表 | 总览 | 检视）：拖拽调宽、双击复位、键盘微调、
 * 宽度持久化、窄屏堆叠（stack-at）都在容器内完成，页面不再自拼 grid / 监听 resize。
 * 右侧检视栏支持折叠：hidden 时整栏与其手柄一并收起，主区吃满剩余宽度。
 */
const INSP_OPEN_KEY = "oauth:inspector-open";
const inspectorOpen = ref(localStorage.getItem(INSP_OPEN_KEY) !== "0");
function toggleInspector(): void {
  inspectorOpen.value = !inspectorOpen.value;
  try {
    localStorage.setItem(INSP_OPEN_KEY, inspectorOpen.value ? "1" : "0");
  } catch {
    /* 隐私模式等写入失败忽略 */
  }
}

const ocColumns = computed<ReRailColumn[]>(() => [
  { key: "rail", width: 320, min: 240, max: 560, label: "拖拽调整凭据列表宽度" },
  { key: "main", flex: true, min: 420 },
  {
    key: "insp",
    width: 360,
    min: 280,
    max: 560,
    hidden: !inspectorOpen.value,
    label: "拖拽调整检视栏宽度",
  },
]);

/** 多选与批量 */
const multiMode = ref(false);
const picked = reactive(new Set<string>());

function toggleMultiMode(): void {
  multiMode.value = !multiMode.value;
  if (!multiMode.value) picked.clear();
}
function togglePicked(id: string): void {
  if (picked.has(id)) picked.delete(id);
  else picked.add(id);
}
function clearPicked(): void {
  picked.clear();
}

async function runBulk(action: "disable" | "reset" | "delete"): Promise<void> {
  const targets = visibleRows.value.filter((r) => picked.has(r.id));
  if (!targets.length) {
    message.info("请先勾选要处理的凭据");
    return;
  }
  const label = action === "disable" ? "停用" : action === "reset" ? "重置额度" : "删除";
  const ok = await confirmThen(message.confirm, `确定对选中的 ${targets.length} 条凭据执行「${label}」？`, `批量${label}`);
  if (!ok) return;
  await runBatch(targets, action, async (row) => {
    if (action === "delete") await remove(row);
  });
  picked.clear();
  multiMode.value = false;
}

/** 表单弹窗 */
const formVisible = ref(false);
const editing = ref<CredentialRow | null>(null);
const submitting = ref(false);

function openCreate(): void {
  editing.value = null;
  formVisible.value = true;
}
function openEdit(row: CredentialRow): void {
  editing.value = row;
  formVisible.value = true;
}

async function onSubmit(payload: { kind: CredentialKind; data: CredentialPayload }): Promise<void> {
  if (submitting.value) return;
  submitting.value = true;
  try {
    if (editing.value) {
      await update(editing.value.id, editing.value.kind, payload.data);
      message.success("凭据已更新");
    } else {
      const result = await create(payload.kind, payload.data);
      activeId.value = result.id;
      message.success(`${payload.kind === "APPKEY" ? "AppKey" : "AK/SK"} 已签发，密钥只显示这一次`);
    }
    formVisible.value = false;
  } catch (e) {
    message.error(errorText(e, "保存失败"));
  } finally {
    submitting.value = false;
  }
}

async function askToggleStatus(row: CredentialRow): Promise<void> {
  const next = row.status === 1 ? "停用" : "启用";
  const ok = await confirmThen(
    message.confirm,
    `${next}后该凭据${row.status === 1 ? "立即不可用" : "立即恢复可用"}。「${row.name || "未命名凭据"}」确定${next}？`,
    `${next}确认`,
  );
  if (!ok) return;
  try {
    await toggleStatus(row);
    message.success(`已${next}`);
  } catch (e) {
    message.error(errorText(e, `${next}失败`));
  }
}

async function askRotate(row: CredentialRow): Promise<void> {
  const ok = await confirmThen(
    message.confirm,
    `轮换后旧的 ${row.kind === "APPKEY" ? "Secret" : "SK"} 立即失效，调用方需要同步更新。确定轮换「${row.name || "未命名凭据"}」？`,
    "轮换确认",
  );
  if (!ok) return;
  try {
    await rotate(row);
    activeId.value = row.id;
    message.success("已轮换，新密钥只显示这一次");
  } catch (e) {
    message.error(errorText(e, "轮换失败"));
  }
}

async function askResetQuota(row: CredentialRow): Promise<void> {
  const ok = await confirmThen(
    message.confirm,
    `将「${row.name || "未命名凭据"}」的已用调用次数清零？上限与密钥不变。`,
    "重置额度",
  );
  if (!ok) return;
  try {
    await resetCallCount(row);
    message.success("已重置调用次数");
  } catch (e) {
    message.error(errorText(e, "重置失败"));
  }
}

async function askRemove(row: CredentialRow): Promise<void> {
  const ok = await confirmThen(
    message.confirm,
    `删除为逻辑删除，该凭据立即不可用。「${row.name || "未命名凭据"}」确定删除？`,
    "删除确认",
  );
  if (!ok) return;
  try {
    await remove(row);
    if (activeId.value === row.id) activeId.value = "";
    message.success("已删除");
  } catch (e) {
    message.error(errorText(e, "删除失败"));
  }
}

/** 行尾「…」更多菜单的动作路由（与右侧检视同一套操作） */
type RowMenuAction = "edit" | "rotate" | "toggle" | "reset" | "delete" | "copy";
function onRowAction(payload: { row: CredentialRow; action: RowMenuAction }): void {
  const { row, action } = payload;
  if (action === "edit") openEdit(row);
  else if (action === "rotate") void askRotate(row);
  else if (action === "toggle") void askToggleStatus(row);
  else if (action === "reset") void askResetQuota(row);
  else if (action === "delete") void askRemove(row);
  else if (action === "copy") void copyIdent(row);
}

/** 服务端策略（管理令牌，原生 fetch） */
const adminToken = ref("");
const policyError = ref("");
async function readPolicy(): Promise<void> {
  policyError.value = "";
  if (!adminToken.value.trim()) {
    policyError.value = "请先填写管理令牌";
    return;
  }
  try {
    await adminRequest("/status", adminToken.value.trim());
  } catch (e) {
    policyError.value = errorText(e, "服务端策略读取失败");
  }
}

/** 筛选（含状态）变化即收起一次性明文 */
watch(
  () => [filter.kind, filter.status, filter.keyword, sortBy.value],
  () => clearRevealed(),
);

/* 滚动加载：观察列表底部哨兵，进入视口且还有未渲染行时放开下一批。
   根用 .oc__list 自身（overflow 容器），rootMargin 提前 48px 触发更跟手。 */
const listEl = ref<HTMLElement | null>(null);
const listSentinel = ref<HTMLElement | null>(null);
let listIO: IntersectionObserver | null = null;
function attachListObserver(): void {
  listIO?.disconnect();
  listIO = null;
  const target = listSentinel.value;
  const root = listEl.value;
  if (!target || !root || typeof IntersectionObserver === "undefined") return;
  listIO = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) loadMore();
    },
    { root, rootMargin: "0px 0px 48px 0px" },
  );
  listIO.observe(target);
}
// 哨兵是条件渲染的（bootstrapped + 有行才存在），这些依赖变化后重新挂观察
watch([listSentinel, listEl, hasMore, bootstrapped], () => {
  void nextTick(attachListObserver);
});

onMounted(() => {
  void reload();
  void nextTick(attachListObserver);
});

onBeforeUnmount(() => {
  listIO?.disconnect();
  listIO = null;
  if (realtimeTimer) {
    clearTimeout(realtimeTimer);
    realtimeTimer = null;
  }
});
</script>

<style scoped>
/* 外壳与邮箱管理（MailxWorkbench）一致：
   .oc-wrap = .mx-page（渐变画布；最外层不自加 padding，遵守 AGENTS 2026-12-21）；
   .oc-canvas = .mx-canvas（padding:10 + gap:10 顶出画布留白，让内容浮起为圆角岛）。
   颜色全部走 koi 令牌（color-mix + var），不写 hex 字面量。 */
.oc-wrap {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background:
    radial-gradient(900px 480px at 6% -12%, color-mix(in srgb, var(--brand-500) 26%, transparent), transparent 68%),
    radial-gradient(760px 420px at 104% -6%, color-mix(in srgb, var(--brand-500) 18%, transparent), transparent 62%),
    color-mix(in srgb, var(--brand-500) 16%, var(--bg-page));
}

.oc-canvas {
  display: flex;
  flex-direction: column;
  flex: 1;
  gap: 10px;
  min-height: 0;
  padding: 10px;
}

.oc-band {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 16px;
  border: 1px solid var(--border-subtle);
  border-radius: 16px;
  background: var(--bg-container);
  box-shadow: var(--shadow-sm);
  overflow: hidden;
}

.oc-band__counts {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 14px;
  font-size: 12px;
  color: var(--text-secondary);
}

.oc-band__item {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  padding: 4px 11px;
  border: 1px solid var(--border-subtle);
  border-radius: 999px;
  background: var(--bg-elevated);
  font-family: inherit;
  font-size: 12px;
  line-height: 1.2;
  color: var(--text-secondary);
  cursor: pointer;
  transition:
    border-color 0.15s var(--ease-out),
    background 0.15s var(--ease-out),
    color 0.15s var(--ease-out);
}

.oc-band__item:hover {
  border-color: var(--brand-400);
  color: var(--text-primary);
}

.oc-band__item.is-on {
  border-color: var(--brand-500);
  background: var(--brand-50);
  color: var(--brand-600);
}

.oc-band__item:focus-visible {
  outline: none;
  box-shadow: inset var(--focus-ring);
}

.oc-band__item--total strong {
  font-size: 18px;
  color: var(--text-primary);
}

.oc-band__item strong {
  font-weight: 600;
  color: var(--text-primary);
}

.oc-band__item--soon strong {
  color: var(--sev-p3-text);
}

.oc-band__item--expired strong {
  color: var(--sev-p1-text);
}

.oc-band__item--quota strong {
  color: var(--sev-p2-text);
}

.oc-band__right {
  display: flex;
  align-items: center;
  gap: 10px;
}

.oc-band__time {
  font-size: 11px;
  color: var(--text-tertiary);
}

.oc-band__live {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--bg-fill);
  font-size: 11px;
  color: var(--text-secondary);
}

.oc-band__live-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--pulse-online);
  box-shadow: var(--pulse-online-glow-in);
  animation: oc-live-pulse 2s var(--ease-out) infinite;
}

@keyframes oc-live-pulse {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.35;
  }
}

@media (prefers-reduced-motion: reduce) {
  .oc-band__live-dot {
    animation: none;
  }
}

.oc-band__refresh {
  padding: 3px 10px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  font-size: 12px;
  color: var(--text-secondary);
  cursor: pointer;
}

.oc-band__refresh:hover {
  border-color: var(--brand-500);
  color: var(--brand-600);
}

/* 三栏交给 ReRailColumns（拖拽调宽 / 双击复位 / 键盘微调 / 宽度记忆 / 窄屏堆叠），
   这里不再自定义 grid；只保证容器在 .oc-canvas 列里吃满剩余高度。
   与邮箱工作台一致：一个白色圆角岛（.mx-island）里放 列表（品牌 6% 混白）+ 主区 + 检视。 */
.oc-island {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  border: 1px solid var(--border-subtle);
  border-radius: 16px;
  background: var(--bg-container);
  box-shadow: var(--shadow-lg);
  overflow: hidden;
}

.oc {
  flex: 1;
  min-height: 0;
}

/* 栏内卡片必须显式 flex 撑满 ReRailColumns 列高，否则按内容排、下半截留白。 */
.oc__rail {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
  padding: 10px 10px 8px;
  border-right: 1px solid var(--border-subtle);
  background: color-mix(in srgb, var(--brand-500) 6%, var(--bg-container));
  overflow: hidden;
}

/* 列表头：密钥标题 + 右上「+ 签发凭据」（对齐 Infisical 的「密钥 / + 添加密钥」） */
.oc__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 2px 0;
}

.oc__head-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  font-weight: 700;
  color: var(--text-primary);
}

.oc__tabs {
  display: flex;
  gap: 4px;
  margin-top: auto;
  padding: 3px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-container);
}

.oc__tab {
  flex: 1;
  padding: 5px 8px;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  font-size: 12px;
  color: var(--text-secondary);
  cursor: pointer;
}

.oc__tab.is-on {
  background: var(--bg-elevated);
  color: var(--text-primary);
  font-weight: 600;

}

.oc__tab-num {
  margin-left: 4px;
  font-size: 11px;
  color: var(--text-tertiary);
}

.oc__tools {
  display: flex;
  gap: 6px;
}

.oc__search {
  position: relative;
  display: flex;
  flex: 1;
  align-items: center;
  min-width: 0;
}

.oc__search-icon {
  position: absolute;
  left: 8px;
  color: var(--text-tertiary);
  pointer-events: none;
}

.oc__search input {
  width: 100%;
  padding: 5px 9px 5px 26px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: var(--bg-container);
  font-size: 12px;
  color: var(--text-primary);
}

.oc__search input:focus-visible {
  outline: none;
  border-color: var(--brand-500);
}

.oc__sort {
  flex: 0 0 auto;
  padding: 5px 6px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  font-size: 12px;
  color: var(--text-secondary);
}

.oc__tool {
  flex: 0 0 auto;
  padding: 5px 9px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  font-size: 12px;
  color: var(--text-secondary);
  cursor: pointer;
}

.oc__filters {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.oc__sf {
  padding: 2px 9px;
  border: 1px solid var(--border-subtle);
  border-radius: 999px;
  background: transparent;
  font-size: 11px;
  color: var(--text-tertiary);
  cursor: pointer;
}

.oc__sf.is-on {
  border-color: var(--brand-500);
  background: var(--brand-50);
  color: var(--brand-600);
}

.oc__bulk {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 9px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-md);
  background: var(--bg-fill);
}

.oc__bulk-count {
  font-size: 11px;
  color: var(--text-secondary);
}

.oc__bulk-btn {
  padding: 2px 8px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  font-size: 11px;
  color: var(--text-secondary);
  cursor: pointer;
}

.oc__bulk-btn--danger {
  color: var(--sev-p1-text);
  border-color: var(--sev-p1-border);
}

.oc__bulk-btn--ghost {
  border-color: transparent;
  background: transparent;
}

.oc__partial {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 9px;
  border: 1px solid var(--sev-p3-border);
  border-radius: var(--radius-sm);
  background: var(--sev-p3-bg);
  font-size: 11px;
  color: var(--sev-p3-text);
}

.oc__partial-retry {
  margin-left: auto;
  padding: 1px 8px;
  border: 1px solid var(--sev-p3-border);
  border-radius: var(--radius-sm);
  background: transparent;
  font-size: 11px;
  color: var(--sev-p3-text);
  cursor: pointer;
}

.oc__list {
  display: flex;
  flex-direction: column;
  gap: 0;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}

/* 滚动加载底部：加载骨架 + 观察哨兵 + 全部加载完成提示 */
.oc__more-loading {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
}

.oc__sentinel {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 34px;
  padding: 6px 0;
}

.oc__more-done {
  font-size: 12px;
  color: var(--text-tertiary);
}

.oc__skrow {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
}

.oc__skbar {
  height: 10px;
  border-radius: 4px;
  background: var(--bg-fill);
}

.oc__skbar--short {
  width: 55%;
}

.oc__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  flex: 1;
  color: var(--text-tertiary);
  font-size: 13px;
}

.oc__empty-sub {
  margin: 0;
  font-size: 11px;
}

.oc__create {
  flex: 0 0 auto;
  padding: 4px 10px;
  border: 1px solid var(--brand-600);
  border-radius: 8px;
  background: var(--brand-600);
  font-size: 12px;
  font-weight: 600;
  color: var(--text-inverse);
  cursor: pointer;
  transition: background 0.15s var(--ease-out), border-color 0.15s var(--ease-out);
}

.oc__create:hover {
  border-color: var(--brand-500);
  background: var(--brand-500);
}

.oc__main {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
  padding: 12px;
  border: 0;
  border-radius: 0;
  background: var(--bg-container);
  overflow: hidden;
}

.oc__switch {
  display: flex;
  gap: 3px;
  flex: 0 0 auto;
  align-self: stretch;
  align-items: center;
  padding: 3px 5px;
  border-radius: var(--radius-md);
  background: var(--bg-fill);
}

.oc__switch-btn {
  padding: 4px 14px;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  font-size: 12px;
  color: var(--text-secondary);
  cursor: pointer;
}

.oc__switch-btn.is-on {
  background: var(--bg-elevated);
  color: var(--text-primary);
  font-weight: 600;
}

/* 检视栏折叠开关：贴在视图切换条右端 */
.oc__collapse {
  margin-left: auto;
  padding: 4px 12px;
  border: 1px solid var(--border-subtle);
  border-radius: 999px;
  background: var(--bg-elevated);
  font-family: inherit;
  font-size: 12px;
  color: var(--text-secondary);
  cursor: pointer;
  transition:
    border-color 0.15s var(--ease-out),
    background 0.15s var(--ease-out),
    color 0.15s var(--ease-out);
}

.oc__collapse:hover {
  border-color: var(--brand-400);
  color: var(--text-primary);
}

.oc__collapse.is-on {
  border-color: var(--brand-500);
  background: var(--brand-50);
  color: var(--brand-600);
}

.oc__collapse:focus-visible {
  outline: none;
  box-shadow: inset var(--focus-ring);
}

.oc__view {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}

.oc__bento {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.oc__policy {
  margin-top: 12px;
  padding: 14px 16px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  background: var(--bg-container);
}

.oc__policy-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.oc__policy-title {
  font-size: 12px;
  color: var(--text-tertiary);
}

.oc__policy-off {
  font-size: 11px;
  color: var(--sev-p3-text);
}

.oc__policy-line {
  display: flex;
  gap: 8px;
  margin-top: 10px;
}

.oc__policy-token {
  flex: 1;
  padding: 5px 9px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  font-size: 12px;
  color: var(--text-primary);
}

.oc__policy-read {
  flex: 0 0 auto;
  padding: 5px 12px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  font-size: 12px;
  color: var(--text-secondary);
  cursor: pointer;
}

.oc__policy-err {
  margin: 8px 0 0;
  font-size: 11px;
  color: var(--sev-p1-text);
}

/* 窄屏（≤1280px，与 ReRailColumns 的 stack-at 同断点）：容器纵向堆叠，
   外层负责滚动，各栏按自然高度排，不再吃满列高。 */
@media (max-width: 1280px) {
  .oc-wrap {
    overflow-y: auto;
  }

  .oc-canvas {
    flex: 0 0 auto;
    min-height: 100%;
  }

  .oc__rail {
    max-height: 56vh;
  }

  .oc__main {
    min-height: 360px;
  }

  .oc__rail,
  .oc__main {
    flex: 0 0 auto;
  }

  .oc__bento {
    grid-template-columns: 1fr;
  }
}

</style>
