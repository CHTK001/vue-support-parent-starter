<script setup lang="ts">
import { computed, onActivated, onMounted, ref, watch } from "vue";
import { ElDialog, ElInput, ElInputNumber, ElTag } from "element-plus";
import { useRoute, useRouter } from "vue-router";
import { getConfig } from "@repo/config";
import { message, msgError, msgSuccess } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReEmpty from "@repo/ui/re-empty";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn, ReTableSearchConfig } from "@repo/ui/re-table";
import { createDatalakeApi, DatalakeError } from "../api/datalakeApi";
import type { DlSubscription } from "../types/datalake";

defineOptions({ name: "DatalakeSubscriptionManage" });
const props = defineProps<{ apiBase?: string; embedded?: boolean }>();
const api = createDatalakeApi(props.apiBase ?? getConfig().http?.baseUrl ?? "");

const rows = ref<DlSubscription[]>([]);
const loading = ref(false);
const bootstrapped = ref(false);
const loadError = ref("");
const notEnabled = ref(false);
const mutating = ref("");
const createVisible = ref(false);
const creating = ref(false);
const form = ref({ id: "", url: "", topics: "", secret: "", timeoutMillis: 0 });
const replayVisible = ref(false);
const replaying = ref(false);
const replayTarget = ref<DlSubscription | null>(null);
const replayForm = ref<{ from: number | null; to: number | null }>({ from: 0, to: null });
const replayEstimate = ref<{ total: number; topics?: string[] } | null>(null);
const replayEstimating = ref(false);
const route = useRoute();
const router = useRouter();

const ENABLED_OPTIONS = [
  { label: "启用", value: "enabled" },
  { label: "已禁用", value: "disabled" },
];
const searchModel = ref({ keyword: "", enabledState: "" });
const applied = ref({ keyword: "", enabledState: "" });
const SEARCH: ReTableSearchConfig = {
  title: "搜索订阅",
  showRefreshBtn: false,
  filters: [
    { key: "keyword", label: "关键字", type: "input", placeholder: "订阅器或主题" },
    { key: "enabledState", label: "状态", type: "select", placeholder: "全部状态", options: ENABLED_OPTIONS },
  ],
};
const visibleRows = computed(() => {
  const kw = applied.value.keyword.trim().toLowerCase();
  return rows.value.filter((row) => {
    if (applied.value.enabledState === "enabled" && !row.enabled) return false;
    if (applied.value.enabledState === "disabled" && row.enabled) return false;
    if (!kw) return true;
    return [row.subscriberId, row.type, ...(row.topics ?? [])]
      .some((text) => String(text ?? "").toLowerCase().includes(kw));
  });
});
function queryText(value: unknown): string {
  return Array.isArray(value) ? String(value[0] ?? "") : String(value ?? "");
}

function syncSearchToUrl(): void {
  const query: Record<string, string> = { ...route.query } as Record<string, string>;
  if (applied.value.keyword.trim()) query.keyword = applied.value.keyword.trim();
  else delete query.keyword;
  if (applied.value.enabledState) query.enabledState = applied.value.enabledState;
  else delete query.enabledState;
  void router.replace({ query }).catch(() => {});
}

function restoreSearchFromUrl(): void {
  const keyword = queryText(route.query.keyword);
  const enabledState = queryText(route.query.enabledState);
  searchModel.value = { keyword, enabledState };
  applied.value = { keyword, enabledState };
}

function applySearch(): void {
  applied.value = {
    keyword: String(searchModel.value.keyword ?? ""),
    enabledState: String(searchModel.value.enabledState ?? ""),
  };
  syncSearchToUrl();
}
function resetSearch(): void {
  searchModel.value = { keyword: "", enabledState: "" };
  applied.value = { keyword: "", enabledState: "" };
  syncSearchToUrl();
}

watch(() => [route.query.keyword, route.query.enabledState], () => restoreSearchFromUrl());
const columns: ReTableColumn[] = [
  { prop: "subscriberId", label: "订阅器", minWidth: 200, showOverflowTooltip: true },
  { prop: "type", label: "类型", width: 180, slot: "type" },
  { prop: "topics", label: "主题", minWidth: 220, slot: "topics" },
  { prop: "offset", label: "位点", width: 120, align: "right", slot: "offset" },
  { prop: "enabled", label: "状态", width: 100, slot: "enabled" },
  { prop: "action", label: "操作", width: 170, slot: "action", fixed: "right" },
];
const searchActive = computed(() => Boolean(applied.value.keyword.trim() || applied.value.enabledState));

/** 顶部摘要：总数 / 启用 / 已禁用 / 主题数 / 已推进位点数 */
const summary = computed(() => {
  const list = rows.value;
  const enabled = list.filter((row) => row.enabled).length;
  const topics = new Set<string>();
  list.forEach((row) => (row.topics ?? []).forEach((topic) => topics.add(topic)));
  return {
    total: list.length,
    enabled,
    disabled: list.length - enabled,
    topics: topics.size,
    advanced: list.filter((row) => (row.offset ?? 0) > 0).length,
  };
});

function errorText(error: unknown): string { return error instanceof Error ? error.message : String(error); }

async function load(): Promise<void> {
  if (loading.value) return;
  loading.value = true;
  try {
    rows.value = await api.listSubscriptions();
    notEnabled.value = false;
    loadError.value = "";
  } catch (error) {
    if (error instanceof DatalakeError && error.status === 404) notEnabled.value = true;
    else loadError.value = errorText(error);
  } finally {
    loading.value = false;
    bootstrapped.value = true;
  }
}

async function toggle(row: DlSubscription): Promise<void> {
  if (mutating.value) return;
  mutating.value = row.subscriberId;
  try {
    if (row.enabled) await api.disableSubscriber(row.subscriberId);
    else await api.enableSubscriber(row.subscriberId);
    msgSuccess(row.enabled ? "已禁用" : "已启用");
    await load();
  } catch (error) { msgError(errorText(error)); }
  finally { mutating.value = ""; }
}

function openReplay(row: DlSubscription): void {
  replayTarget.value = row;
  replayForm.value = { from: 0, to: null };
  replayEstimate.value = null;
  replayVisible.value = true;
  void estimateReplay();
}

/** 区间预估：后端区间计数（不拉明细）；订阅器主题只在前端提示命中口径，真实投递仍以后端为准 */
async function estimateReplay(): Promise<void> {
  if (replayEstimating.value) return;
  replayEstimating.value = true;
  try {
    const from = replayForm.value.from ?? 0;
    const to = replayForm.value.to ?? undefined;
    if (to !== undefined && to <= from) {
      replayEstimate.value = null;
      return;
    }
    const page = await api.deltaRangePage({ seqFrom: from, seqTo: to, pageNum: 1, pageSize: 1 });
    replayEstimate.value = { total: page.total, topics: replayTarget.value?.topics ?? [] };
  } catch {
    replayEstimate.value = null;
  } finally {
    replayEstimating.value = false;
  }
}
watch([() => replayForm.value.from, () => replayForm.value.to], () => {
  if (replayVisible.value) void estimateReplay();
});

async function confirmReplay(): Promise<void> {
  const row = replayTarget.value;
  if (!row || replaying.value) return;
  const from = replayForm.value.from ?? 0;
  const to = replayForm.value.to ?? undefined;
  if (to !== undefined && to <= from) {
    msgError("结束位点必须大于起始位点");
    return;
  }
  // 全量/大区间强确认：弹窗预估不准时至少让用户看清范围再投
  const estimate = replayEstimate.value?.total ?? 0;
  if (from === 0 && to === undefined) {
    try {
      await message.confirm(`将从位点 0 全量重投（预估约 ${estimate} 条，主题 ${replayTarget.value?.topics?.length ? replayTarget.value.topics.join("、") : "全部"}），确定执行？`, "区间重放", "开始重放");
    } catch {
      return;
    }
  }
  replaying.value = true;
  try {
    const result = await api.replaySubscriber(row.subscriberId, from, to);
    if (result.error) {
      msgError(`已投 ${result.delivered ?? 0} 条后失败：${result.error}`);
    } else {
      msgSuccess(result.delivered === undefined ? `位点已推进为 ${result.offset}` : `已重投 ${result.delivered} 条，位点 ${result.offset}`);
      replayVisible.value = false;
    }
    await load();
  } catch (error) { msgError(errorText(error)); }
  finally { replaying.value = false; }
}

async function remove(row: DlSubscription): Promise<void> {
  if (mutating.value) return;
  try { await message.confirm(`删除订阅器「${row.subscriberId}」？`, "删除订阅器", "删除"); } catch { return; }
  mutating.value = row.subscriberId;
  try {
    await api.deleteSubscriber(row.subscriberId);
    msgSuccess("订阅器已删除");
    await load();
  } catch (error) { msgError(errorText(error)); }
  finally { mutating.value = ""; }
}

async function create(): Promise<void> {
  if (creating.value) return;
  const id = form.value.id.trim();
  const url = form.value.url.trim();
  if (!id || !url) { msgError("订阅器标识与推送地址都必须填写"); return; }
  if (!/^https?:\/\//.test(url)) { msgError("推送地址必须是 http(s)://"); return; }
  creating.value = true;
  try {
    await api.createSubscriber({
      id,
      url,
      topics: form.value.topics.split(/[,，\s]+/).map((item) => item.trim()).filter(Boolean),
      secret: form.value.secret.trim() || undefined,
      timeoutMillis: form.value.timeoutMillis > 0 ? form.value.timeoutMillis : undefined,
    });
    msgSuccess("订阅器已创建");
    form.value = { id: "", url: "", topics: "", secret: "", timeoutMillis: 0 };
    createVisible.value = false;
    await load();
  } catch (error) { msgError(errorText(error)); }
  finally { creating.value = false; }
}

onMounted(() => { restoreSearchFromUrl(); void load(); });
onActivated(() => { void load(); });
</script>

<template>
  <div class="dl-sub data-workspace data-console dl-page" :class="{ 'is-embedded': embedded }" :aria-busy="loading">
    <section class="dl-hero dl-enter">
      <div class="dl-hero__main">
        <span class="dl-eyebrow">
          <i class="dl-eyebrow__dot" :class="notEnabled ? 'is-idle' : 'is-live'" />
          Subscription Bus · Webhook 订阅关系
        </span>
        <h2 class="dl-hero__title">订阅 <em>管理</em></h2>
        <p class="dl-hero__sub">管理下游 Webhook 订阅关系：可按主题过滤、按需禁用，并从指定位点区间重放历史事件（至少一次语义，位点随成功投递推进）。</p>
        <div class="dl-hero__meta">
          <span class="dl-pill dl-pill--brand"><i />启用 {{ summary.enabled }} / {{ summary.total }}</span>
          <span class="dl-pill dl-pill--muted">已禁用 {{ summary.disabled }}</span>
          <span class="dl-pill dl-pill--muted">命中 {{ visibleRows.length }} 条</span>
        </div>
      </div>
      <div class="dl-hero__side">
        <div class="dl-hero__actions">
          <ReButton size="small" icon="Refresh" tip="刷新订阅" show-text :loading="loading" @click="load">刷新</ReButton>
          <ReButton size="small" type="primary" icon="Plus" tip="新建订阅" show-text :disabled="notEnabled" @click="createVisible = true">新建订阅</ReButton>
        </div>
        <div class="dl-hero__metrics">
          <div class="dl-hero-stat">
            <span class="dl-hero-stat__label">订阅器</span>
            <span class="dl-hero-stat__value is-brand">{{ summary.total }}</span>
            <span class="dl-hero-stat__hint">启用 {{ summary.enabled }} · 禁用 {{ summary.disabled }}</span>
          </div>
          <div class="dl-hero-stat">
            <span class="dl-hero-stat__label">订阅主题</span>
            <span class="dl-hero-stat__value">{{ summary.topics }}</span>
            <span class="dl-hero-stat__hint">去重后主题数</span>
          </div>
          <div class="dl-hero-stat">
            <span class="dl-hero-stat__label">已推进位点</span>
            <span class="dl-hero-stat__value">{{ summary.advanced }}</span>
            <span class="dl-hero-stat__hint">位点 &gt; 0 的订阅器</span>
          </div>
        </div>
      </div>
    </section>

    <section v-if="notEnabled" class="dl-empty dl-enter">
      <span class="dl-empty__icon" aria-hidden="true">!</span>
      <h3 class="dl-empty__title">数据湖服务未启用</h3>
      <p class="dl-empty__desc">当前宿主没有装配数据湖端口层（<code>/v2/datalake</code> 返回 404）。</p>
    </section>

    <div v-else class="dl-sub-body">
      <div class="dl-card dl-sub-card">
        <div v-if="bootstrapped && loadError" class="dl-empty dl-sub-inline-empty">
          <span class="dl-empty__icon" aria-hidden="true">!</span>
          <h3 class="dl-empty__title">订阅列表暂时不可用</h3>
          <p class="dl-empty__desc">{{ loadError }}</p>
          <ReButton size="small" type="primary" icon="Refresh" show-text @click="load">重试</ReButton>
        </div>
        <div v-else-if="!bootstrapped" class="dl-sub-skeleton" role="status" aria-busy="true" aria-label="订阅加载中">
          <div class="dl-skel dl-skel-row dl-skel-row--head"></div>
          <div class="dl-skel dl-skel-row"></div><div class="dl-skel dl-skel-row"></div><div class="dl-skel dl-skel-row"></div><div class="dl-skel dl-skel-row"></div>
        </div>
        <ReTable
          v-if="bootstrapped && !loadError"
          class="dl-sub-table"
          table-id="datalake-subscriptions"
          :loading="loading"
          :layout-table="{ fill: true }"
        :data="visibleRows"
          :columns="columns"
          :pagination="false"
          :search="SEARCH"
          v-model:search-model="searchModel"
          @search="applySearch"
          @search-reset="resetSearch"
          @refresh="load"
        >
          <template #toolbar>
            <ReButton icon="Plus" type="primary" layout="square" tip="新建订阅" :disabled="notEnabled" @click="createVisible = true" />
            <span class="dl-sub-hint">命中 {{ visibleRows.length }} / {{ rows.length }} 个订阅</span>
          </template>
          <template #type="{ row }"><span class="dl-sub-mono">{{ (row as unknown as DlSubscription).type || "—" }}</span></template>
          <template #topics="{ row }">
            <div class="dl-sub-topics">
              <ElTag v-if="!((row as unknown as DlSubscription).topics)?.length" size="small" type="info">全部主题</ElTag>
              <ElTag v-for="topic in (row as unknown as DlSubscription).topics" :key="topic" size="small">{{ topic }}</ElTag>
            </div>
          </template>
          <template #offset="{ row }"><span class="dl-sub-mono">{{ (row as unknown as DlSubscription).offset ?? "—" }}</span></template>
          <template #enabled="{ row }">
            <ElTag size="small" :type="(row as unknown as DlSubscription).enabled ? 'success' : 'info'">{{ (row as unknown as DlSubscription).enabled ? "启用" : "已禁用" }}</ElTag>
          </template>
          <template #action="{ row }">
            <span class="dl-sub-actions">
              <ReButton
                layout="square"
                :icon="(row as unknown as DlSubscription).enabled ? 'VideoPause' : 'VideoPlay'"
                :tip="(row as unknown as DlSubscription).enabled ? '禁用' : '启用'"
                :aria-label="(row as unknown as DlSubscription).enabled ? '禁用订阅' : '启用订阅'"
                :loading="mutating === (row as unknown as DlSubscription).subscriberId"
                :disabled="!!mutating && mutating !== (row as unknown as DlSubscription).subscriberId"
                @click="toggle(row as unknown as DlSubscription)"
              />
              <ReButton
                layout="square"
                icon="RefreshRight"
                tip="区间重放"
                aria-label="区间重放"
                :loading="mutating === (row as unknown as DlSubscription).subscriberId"
                :disabled="!!mutating && mutating !== (row as unknown as DlSubscription).subscriberId"
                @click="openReplay(row as unknown as DlSubscription)"
              />
              <ReButton
                layout="square"
                type="danger"
                icon="Delete"
                tip="删除订阅器"
                aria-label="删除订阅器"
                :loading="mutating === (row as unknown as DlSubscription).subscriberId"
                :disabled="!!mutating && mutating !== (row as unknown as DlSubscription).subscriberId"
                @click="remove(row as unknown as DlSubscription)"
              />
            </span>
          </template>
          <template #empty>
            <ReEmpty v-if="!loading" layout="modern" :description="searchActive ? '没有匹配的订阅器' : '还没有订阅器'">
              <ReButton v-if="!searchActive" show-text icon="Plus" type="primary" @click="createVisible = true">新建订阅</ReButton>
              <ReButton v-else show-text icon="RefreshLeft" @click="resetSearch">清空筛选条件</ReButton>
            </ReEmpty>
          </template>
        </ReTable>
      </div>
    </div>

    <ElDialog v-model="replayVisible" title="历史区间重放" width="480px" :close-on-click-modal="false">
      <p class="dl-sub-replay-tip">按历史日志位点区间向「{{ replayTarget?.subscriberId }}」重投；结束位点留空表示读到最新。</p>
      <div class="dl-sub-field"><label for="dl-replay-from">起始位点（闭）</label><ElInputNumber id="dl-replay-from" v-model="replayForm.from" :min="0" controls-position="right" style="width: 100%" /></div>
      <div class="dl-sub-field"><label for="dl-replay-to">结束位点（开，留空不限）</label><ElInputNumber id="dl-replay-to" v-model="replayForm.to" :min="0" controls-position="right" style="width: 100%" /></div>
      <p class="dl-sub-replay-tip" role="status">
        {{ replayEstimating ? "正在预估区间条数…" : replayEstimate ? `预估约 ${replayEstimate.total} 条（订阅主题：${replayEstimate.topics?.length ? replayEstimate.topics.join("、") : "全部"}，真实投递以后端主题过滤为准）` : "区间条数预估失败，仍可按所填区间重放" }}
      </p>
      <template #footer>
        <ElButton :disabled="replaying" @click="replayVisible = false">取消</ElButton>
        <ElButton type="primary" :loading="replaying" @click="confirmReplay">开始重放</ElButton>
      </template>
    </ElDialog>

    <ElDialog v-model="createVisible" title="新建 webhook 订阅器" width="520px" :close-on-click-modal="false">
      <div class="dl-sub-field"><label for="dl-sub-id">订阅器标识</label><ElInput id="dl-sub-id" v-model="form.id" placeholder="如 warehouse-events" /></div>
      <div class="dl-sub-field"><label for="dl-sub-url">推送地址</label><ElInput id="dl-sub-url" v-model="form.url" placeholder="https://example.com/hook" /></div>
      <div class="dl-sub-field"><label for="dl-sub-topics">主题（可选）</label><ElInput id="dl-sub-topics" v-model="form.topics" placeholder="逗号分隔，留空接收全部" /></div>
      <div class="dl-sub-field"><label for="dl-sub-secret">验签密钥（可选）</label><ElInput id="dl-sub-secret" v-model="form.secret" placeholder="配置后请求带 X-Datalake-Signature" /></div>
      <div class="dl-sub-field"><label for="dl-sub-timeout">推送超时（毫秒，可选，0=默认）</label><ElInputNumber id="dl-sub-timeout" v-model="form.timeoutMillis" :min="0" :max="120000" :step="1000" controls-position="right" style="width: 100%" /></div>
      <template #footer>
        <ElButton :disabled="creating" @click="createVisible = false">取消</ElButton>
        <ElButton type="primary" :loading="creating" @click="create">创建订阅器</ElButton>
      </template>
    </ElDialog>
  </div>
</template>

<style src="../styles/console.css"></style>
<style scoped>
.dl-sub { height: 100%; min-height: 0; overflow: auto; }
.dl-sub-body { flex: 1 1 auto; min-height: 380px; display: flex; flex-direction: column; }
.dl-sub-card { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.dl-sub-inline-empty { border: none; margin: 16px; }
.dl-sub-table { flex: 1 1 auto; min-height: 0; }
.dl-sub-skeleton { padding: 16px; display: flex; flex-direction: column; gap: 10px; }
.dl-skel-row { height: 38px; border-radius: var(--radius-md); }
.dl-skel-row--head { height: 28px; opacity: 0.75; }
.dl-sub-hint { color: var(--text-tertiary); font-size: 11.5px; font-variant-numeric: tabular-nums; }
.dl-sub-actions { display: inline-flex; gap: var(--space-2); justify-content: flex-end; align-items: center; }
.dl-sub-mono { font-family: var(--font-family-mono); font-size: var(--font-size-small); }
.dl-sub-topics { display: flex; gap: var(--space-1); flex-wrap: wrap; }
.dl-sub-replay-tip { margin: 0 0 var(--space-3); color: var(--text-secondary); font-size: var(--font-size-small); line-height: 1.6; }
.dl-sub-field { display: flex; flex-direction: column; gap: var(--space-2); margin-bottom: var(--space-3); }
.dl-sub-field label { color: var(--text-secondary); font-size: var(--font-size-small); }
</style>
