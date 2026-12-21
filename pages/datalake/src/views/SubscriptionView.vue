<script setup lang="ts">
/**
 * 订阅管理（`/datalake/subscriptions`）· 现代化自绘清单。
 *
 * 结构：主视觉 → 订阅器清单卡（分段状态筛选 + 搜索 + 自绘表格 + 底部统计）→ 区间重放 / 新建弹窗。
 * 逻辑与原 ReTable 版一致：筛选条件同步到 URL，写操作全部走后端契约接口。
 */
import { computed, onActivated, onMounted, ref, watch } from "vue";
import { ElButton, ElDialog, ElInputNumber } from "element-plus";
import { useRoute, useRouter } from "vue-router";
import { getConfig } from "@repo/config";
import { message, msgError, msgSuccess } from "@repo/core";
import ReButton from "@repo/ui/re-button";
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
const replayVisible = ref(false);
const replaying = ref(false);
const replayTarget = ref<DlSubscription | null>(null);
const replayForm = ref<{ from: number | null; to: number | null }>({ from: 0, to: null });
const replayEstimate = ref<{ total: number; topics?: string[] } | null>(null);
const replayEstimating = ref(false);
const route = useRoute();
const router = useRouter();

const searchModel = ref({ keyword: "", enabledState: "" });
const applied = ref({ keyword: "", enabledState: "" });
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
/** 分段筛选：点击即应用（同时同步到 URL）。 */
function pickState(value: string): void {
  searchModel.value = { ...searchModel.value, enabledState: value };
  applySearch();
}

watch(() => [route.query.keyword, route.query.enabledState], () => restoreSearchFromUrl());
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

/** 分段选项（带数量）。 */
const stateOptions = computed(() => [
  { key: "", label: "全部", count: summary.value.total },
  { key: "enabled", label: "启用", count: summary.value.enabled },
  { key: "disabled", label: "已禁用", count: summary.value.disabled },
]);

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

onMounted(() => { restoreSearchFromUrl(); void load(); });
onActivated(() => { void load(); });
</script>

<template>
  <div class="dl-sub data-workspace data-console dl-page" :class="{ 'is-embedded': embedded }" :aria-busy="loading">
    <!-- 主视觉 -->
    <section class="dl-hero dl-enter">
      <div class="dl-hero__main">
        <span class="dl-eyebrow">
          <i class="dl-eyebrow__dot" :class="notEnabled ? 'is-idle' : 'is-live'" />
          Subscription Registry · 已注册订阅客户端
        </span>
        <h2 class="dl-hero__title">订阅 <em>客户端</em></h2>
        <p class="dl-hero__sub">只读查看服务端 SPI 注册上来的订阅客户端：可按主题过滤、按需启用 / 禁用，并从指定位点区间重放历史事件；订阅客户端在服务端注册，页面不提供新增与删除。</p>
        <div class="dl-hero__meta">
          <span class="dl-pill dl-pill--brand"><i />启用 {{ summary.enabled }} / {{ summary.total }}</span>
          <span class="dl-pill dl-pill--muted">已禁用 {{ summary.disabled }}</span>
          <span class="dl-pill dl-pill--muted">命中 {{ visibleRows.length }} 条</span>
        </div>
      </div>
      <div class="dl-hero__side">
        <div class="dl-hero__actions">
          <ReButton size="small" icon="Refresh" tip="刷新订阅" show-text :loading="loading" @click="load">刷新</ReButton>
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

    <section v-else class="dl-card dl-sub-card dl-enter">
      <!-- 工具条：分段状态 + 关键字 + 查询 -->
      <header class="dl-sub-bar">
        <div class="dl-seg" role="group" aria-label="状态筛选">
          <button
            v-for="option in stateOptions"
            :key="`state-${option.key}`"
            type="button"
            class="dl-seg__item"
            :class="{ on: applied.enabledState === option.key }"
            :aria-pressed="applied.enabledState === option.key"
            @click="pickState(option.key)"
          >
            {{ option.label }} <i>{{ option.count }}</i>
          </button>
        </div>
        <label class="dl-input dl-sub-search">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4 4" /></svg>
          <input v-model="searchModel.keyword" placeholder="搜订阅器标识 / 主题" aria-label="搜索订阅" @keyup.enter="applySearch" />
        </label>
        <ReButton size="small" type="primary" icon="Search" tip="搜索订阅" show-text @click="applySearch">查询</ReButton>
        <ReButton v-if="searchActive" size="small" layout="square" icon="RefreshLeft" tip="清空筛选条件" aria-label="清空筛选条件" @click="resetSearch" />
        <span class="dl-card__spacer" />
        <span class="dl-sub-hint" role="status">命中 {{ visibleRows.length }} / {{ rows.length }} 个订阅</span>
      </header>

      <!-- 失败 -->
      <div v-if="bootstrapped && loadError" class="dl-empty dl-sub-inline-empty">
        <span class="dl-empty__icon" aria-hidden="true">!</span>
        <h3 class="dl-empty__title">订阅列表暂时不可用</h3>
        <p class="dl-empty__desc">{{ loadError }}</p>
        <ReButton size="small" type="primary" icon="Refresh" show-text @click="load">重试</ReButton>
      </div>

      <!-- 骨架 -->
      <div v-else-if="!bootstrapped" class="dl-sub-skeleton" role="status" aria-busy="true" aria-label="订阅加载中">
        <div class="dl-skel dl-sub-skel-row dl-sub-skel-row--head"></div>
        <div class="dl-skel dl-sub-skel-row"></div>
        <div class="dl-skel dl-sub-skel-row"></div>
        <div class="dl-skel dl-sub-skel-row"></div>
      </div>

      <!-- 空态 -->
      <div v-else-if="!visibleRows.length" class="dl-empty dl-sub-inline-empty">
        <span class="dl-empty__icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11a8 8 0 0 1 16 0" /><path d="M7 14a5 5 0 0 1 10 0" /><circle cx="12" cy="18" r="1.4" /></svg>
        </span>
        <h3 class="dl-empty__title">{{ searchActive ? "没有匹配的订阅客户端" : "还没有已注册的订阅客户端" }}</h3>
        <p class="dl-empty__desc">{{ searchActive ? "当前关键字或状态筛选下没有匹配项，可清空筛选后重试。" : "订阅客户端由服务端 SPI 注册（如实时通道 / Webhook 订阅器），注册后会出现在这里；页面只支持查看、启用禁用与区间重放。" }}</p>
        <div class="dl-empty__actions">
          <ReButton v-if="searchActive" show-text icon="RefreshLeft" @click="resetSearch">清空筛选条件</ReButton>
          <ReButton v-else show-text icon="Refresh" :loading="loading" @click="load">刷新客户端清单</ReButton>
        </div>
      </div>

      <!-- 自绘清单 -->
      <div v-else class="dl-table-wrap dl-sub-tablewrap" :class="{ 'is-loading': loading }">
        <table class="dl-table dl-sub-table">
          <thead>
            <tr>
              <th>订阅器</th>
              <th>主题</th>
              <th class="is-right">位点</th>
              <th>状态</th>
              <th class="is-right">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in visibleRows" :key="row.subscriberId">
              <td>
                <div class="dl-sub-entity">
                  <span class="dl-avatar" aria-hidden="true">{{ row.subscriberId.slice(0, 1).toUpperCase() }}</span>
                  <span class="dl-sub-entity__text">
                    <b>{{ row.subscriberId }}</b>
                    <small class="dl-mono">{{ row.type || "webhook" }}</small>
                  </span>
                </div>
              </td>
              <td>
                <div class="dl-sub-topics">
                  <span v-if="!(row.topics ?? []).length" class="dl-pill dl-pill--muted">全部主题</span>
                  <span v-for="topic in row.topics ?? []" :key="topic" class="dl-sub-tag">{{ topic }}</span>
                </div>
              </td>
              <td class="is-right">
                <span class="dl-sub-offset dl-mono" :class="{ 'is-zero': !(row.offset ?? 0) }">{{ row.offset ?? "—" }}</span>
              </td>
              <td>
                <span class="dl-pill" :class="row.enabled ? 'dl-pill--ok' : 'dl-pill--muted'"><i />{{ row.enabled ? "启用" : "已禁用" }}</span>
              </td>
              <td class="is-right">
                <span class="dl-sub-actions">
                  <ReButton
                    layout="square"
                    :icon="row.enabled ? 'VideoPause' : 'VideoPlay'"
                    :tip="row.enabled ? '禁用' : '启用'"
                    :aria-label="row.enabled ? '禁用订阅' : '启用订阅'"
                    :loading="mutating === row.subscriberId"
                    :disabled="!!mutating && mutating !== row.subscriberId"
                    @click="toggle(row)"
                  />
                  <ReButton
                    layout="square"
                    icon="RefreshRight"
                    tip="区间重放"
                    aria-label="区间重放"
                    :loading="mutating === row.subscriberId"
                    :disabled="!!mutating && mutating !== row.subscriberId"
                    @click="openReplay(row)"
                  />
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <footer v-if="bootstrapped && !loadError" class="dl-sub-foot">
        <span class="dl-sub-foot__count">共 <b>{{ visibleRows.length }}</b> 个订阅 · 启用 <b class="is-ok">{{ summary.enabled }}</b> · 禁用 <b>{{ summary.disabled }}</b></span>
        <span class="dl-card__spacer" />
        <span class="dl-sub-foot__hint">只读清单 · 客户端由服务端 SPI 注册 · 至少一次投递</span>
        <ReButton size="small" icon="Refresh" tip="刷新订阅" show-text :loading="loading" @click="load">刷新</ReButton>
      </footer>
    </section>

    <!-- 区间重放弹窗 -->
    <ElDialog v-model="replayVisible" title="历史区间重放" width="480px" :close-on-click-modal="false">
      <p class="dl-sub-replay-tip">按历史日志位点区间向「{{ replayTarget?.subscriberId }}」重投；结束位点留空表示读到最新。</p>
      <div class="dl-sub-field"><label for="dl-replay-from">起始位点（闭）</label><ElInputNumber id="dl-replay-from" v-model="replayForm.from" :min="0" controls-position="right" style="width: 100%" /></div>
      <div class="dl-sub-field"><label for="dl-replay-to">结束位点（开，留空不限）</label><ElInputNumber id="dl-replay-to" v-model="replayForm.to" :min="0" controls-position="right" style="width: 100%" /></div>
      <p class="dl-sub-replay-tip dl-sub-replay-est" role="status">
        {{ replayEstimating ? "正在预估区间条数…" : replayEstimate ? `预估约 ${replayEstimate.total} 条（订阅主题：${replayEstimate.topics?.length ? replayEstimate.topics.join("、") : "全部"}，真实投递以后端主题过滤为准）` : "区间条数预估失败，仍可按所填区间重放" }}
      </p>
      <template #footer>
        <ElButton :disabled="replaying" @click="replayVisible = false">取消</ElButton>
        <ElButton type="primary" :loading="replaying" @click="confirmReplay">开始重放</ElButton>
      </template>
    </ElDialog>

  </div>
</template>

<style src="../styles/console.css"></style>
<style scoped>
.dl-sub { height: 100%; min-height: 0; overflow: hidden; }
.dl-sub-card { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; overflow: hidden; }

/* 工具条 */
.dl-sub-bar {
  display: flex;
  align-items: center;
  gap: var(--dl-space-2) var(--dl-space-3);
  flex-wrap: wrap;
  padding: var(--dl-space-3) var(--dl-space-4);
  border-bottom: 1px solid var(--border-subtle);
}
.dl-sub-search { flex: 1 1 210px; max-width: 300px; height: 32px; }
.dl-sub-hint { color: var(--text-tertiary); font-size: 11.5px; font-variant-numeric: tabular-nums; white-space: nowrap; }

/* 骨架 */
.dl-sub-skeleton { flex: 1 1 auto; padding: var(--dl-space-4); display: flex; flex-direction: column; gap: var(--dl-space-2); }
.dl-sub-skel-row { height: 54px; border-radius: var(--radius-md); }
.dl-sub-skel-row--head { height: 30px; opacity: 0.75; }
.dl-sub-inline-empty { flex: 1 1 auto; border: none; margin: var(--dl-space-4); }

/* 清单 */
.dl-sub-tablewrap { flex: 1 1 auto; min-height: 0; overflow: auto; transition: opacity 150ms var(--ease-out); }
.dl-sub-tablewrap.is-loading { opacity: 0.55; pointer-events: none; }
.dl-sub-table th:first-child,
.dl-sub-table td:first-child { padding-left: var(--dl-space-4); }
.dl-sub-table th:last-child,
.dl-sub-table td:last-child { padding-right: var(--dl-space-4); }
.dl-sub-entity { display: flex; align-items: center; gap: var(--dl-space-2); min-width: 0; }
.dl-sub-entity__text { display: flex; flex-direction: column; gap: var(--dl-space-1); min-width: 0; }
.dl-sub-entity__text b { font-size: 13px; font-weight: 680; color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dl-sub-entity__text small { font-size: 10.5px; color: var(--text-tertiary); white-space: nowrap; }
.dl-sub-topics { display: flex; flex-wrap: wrap; gap: var(--dl-space-1); }
.dl-sub-tag {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid var(--brand-300);
  background: var(--brand-50);
  color: var(--brand-600);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}
.dl-sub-offset {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 56px;
  height: 24px;
  padding: 0 9px;
  border-radius: 8px;
  background: var(--bg-fill);
  color: var(--text-primary);
  font-size: 12px;
  font-weight: 650;
}
.dl-sub-offset.is-zero { color: var(--text-tertiary); font-weight: 500; }
.dl-sub-actions { display: inline-flex; gap: var(--dl-space-1); justify-content: flex-end; align-items: center; }

/* 底部统计 */
.dl-sub-foot {
  display: flex;
  align-items: center;
  gap: var(--dl-space-2);
  flex-wrap: wrap;
  padding: var(--dl-space-2) var(--dl-space-4);
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-container);
}
.dl-sub-foot__count { font-size: 11.5px; color: var(--text-tertiary); font-variant-numeric: tabular-nums; }
.dl-sub-foot__count b { color: var(--text-primary); font-weight: 700; }
.dl-sub-foot__count b.is-ok { color: var(--sev-p3-text); }
.dl-sub-foot__hint { font-size: 11px; color: var(--text-tertiary); }

/* 弹窗 */
.dl-sub-replay-tip { margin: 0 0 var(--dl-space-3); color: var(--text-secondary); font-size: 12.5px; line-height: 1.65; }
.dl-sub-replay-est { padding: var(--dl-space-2) var(--dl-space-3); border-radius: var(--radius-md); background: var(--brand-50); border: 1px solid var(--brand-300); color: var(--text-secondary); }
.dl-sub-field { display: flex; flex-direction: column; gap: var(--dl-space-1); margin-bottom: var(--dl-space-3); }
.dl-sub-field label { color: var(--text-secondary); font-size: 12px; font-weight: 600; }

@media (max-width: 860px) {
  .dl-sub-search { max-width: none; }
  .dl-sub-table th:nth-child(2),
  .dl-sub-table td:nth-child(2) { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .dl-sub-tablewrap { transition: none; }
}
</style>
