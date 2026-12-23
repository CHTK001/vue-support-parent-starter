<script setup lang="ts">
/**
 * 影音检索（@pages/software 叶子 /software/media）。
 *
 * <p>只接真实后端 `/v2/media/search`（无 Key 数据源：音乐=QQ音乐/网易云/iTunes，
 * 电影=豆瓣电影/iTunes，剧集=TVmaze），页面不内置 mock。首载骨架、空态与错误态
 * 分别处理，加载未完成不展示「0 条」这类业务结论。</p>
 */
import { onMounted, ref } from "vue";
import ReErrorState from "@repo/ui/re-error-state";
import ReButton from "@repo/ui/re-button";
import ReInput from "@repo/ui/re-input";
import ReSegmented from "@repo/ui/re-segmented";
import ReTag from "@repo/ui/re-tag";
import { searchMedia, type MediaCategory, type MediaItem, type MediaSearchResult } from "../api/mediaApi";

defineOptions({ name: "MediaSearchView" });

const categories: Array<{ label: string; value: MediaCategory }> = [
  { label: "音乐", value: "music" },
  { label: "电影", value: "movie" },
  { label: "剧集", value: "tv" },
];
const countries: Array<{ label: string; value: string }> = [
  { label: "大陆", value: "CN" },
  { label: "香港", value: "HK" },
  { label: "台湾", value: "TW" },
  { label: "日本", value: "JP" },
  { label: "美国", value: "US" },
];

const category = ref<MediaCategory>("music");
const keyword = ref("");
const country = ref("CN");
const result = ref<MediaSearchResult | null>(null);
const loading = ref(false);
const bootstrapped = ref(false);
const error = ref("");

function durationText(ms: number | null): string {
  if (ms == null || ms <= 0) return "—";
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = String(total % 60).padStart(2, "0");
  return `${m}:${s}`;
}

function metaLine(item: MediaItem): string {
  return [item.artist, item.album, item.genre, item.releaseDate, durationText(item.durationMillis)]
    .filter((v): v is string => !!v)
    .join(" · ") || "—";
}

async function runSearch() {
  const q = keyword.value.trim();
  if (!q) {
    result.value = null;
    error.value = "";
    bootstrapped.value = true;
    return;
  }
  loading.value = true;
  error.value = "";
  try {
    result.value = await searchMedia({
      category: category.value,
      keyword: q,
      country: country.value,
      limit: 20,
    });
  } catch (e) {
    result.value = null;
    error.value = e instanceof Error && e.message ? e.message : "网络异常或服务暂不可用";
  } finally {
    loading.value = false;
    bootstrapped.value = true;
  }
}

function onCategoryChange() {
  if (keyword.value.trim()) void runSearch();
}

onMounted(() => {
  bootstrapped.value = true;
});
</script>

<template>
  <div class="ms-page">
    <div class="ms-head">
      <div>
        <h2>影音检索</h2>
        <p class="ms-sub">免费无 Key 数据源 · 音乐 / 电影 / 剧集</p>
      </div>
      <div class="ms-actions">
        <ReSegmented :model-value="category" :options="categories" @update:model-value="(v: string | number | boolean) => { category = v as MediaCategory; onCategoryChange(); }" />
        <div class="ms-country">
          <ReSegmented :model-value="country" :options="countries" @update:model-value="(v: string | number | boolean) => { country = String(v); if (keyword.trim()) void runSearch(); }" />
        </div>
        <ReInput v-model="keyword" class="ms-input" placeholder="输入歌名 / 片名 / 剧名或艺人名" @keyup.enter="runSearch" />
        <ReButton type="primary" :loading="loading" @click="runSearch">检索</ReButton>
      </div>
    </div>

    <div class="ms-body">
      <div v-if="loading" class="ms-skeleton" role="status" aria-busy="true">
        <div v-for="n in 5" :key="n" class="ms-skeleton-row" />
      </div>
      <ReErrorState v-else-if="error" type="error" :description="error">
        <template #extra><ReButton @click="runSearch">重试</ReButton></template>
      </ReErrorState>
      <div v-else-if="result?.unavailableReason" class="ms-reason">
        <ReErrorState type="empty" :description="result.unavailableReason" />
      </div>
      <div v-else-if="result?.items.length === 0" class="ms-reason">
        <ReErrorState type="empty" description="没有找到匹配结果" />
      </div>
      <div v-else-if="!bootstrapped" class="ms-skeleton" role="status" aria-busy="true" />
      <div v-else-if="result" class="ms-list">
        <div class="ms-list-head">
          <span>来源：{{ result.source }} · 共 {{ result.total }} 条</span>
        </div>
        <div v-for="item in result.items" :key="`${result.category}-${item.id ?? item.title}`" class="ms-card">
          <div class="ms-cover">
            <img v-if="item.coverUrl" :src="item.coverUrl" :alt="item.title || '封面'" loading="lazy" />
            <span v-else>暂无封面</span>
          </div>
          <div class="ms-info">
            <div class="ms-title">
              {{ item.title || "未命名" }}
              <ReTag v-if="item.score != null" size="small" type="success">{{ item.score }} 分</ReTag>
              <ReTag v-if="item.price != null" size="small">{{ item.price }} {{ item.currency || "" }}</ReTag>
            </div>
            <div class="ms-meta">{{ metaLine(item) }}</div>
            <div v-if="item.description" class="ms-desc">{{ item.description }}</div>
          </div>
          <div class="ms-links">
            <a v-if="item.previewUrl" :href="item.previewUrl" target="_blank" rel="noopener">试听</a>
            <a v-if="item.detailUrl" :href="item.detailUrl" target="_blank" rel="noopener">详情</a>
          </div>
        </div>
      </div>
      <div v-else class="ms-hint">
        <ReErrorState type="empty" description="输入关键词后点「检索」，查看真实影音结果" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.ms-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
  flex: 1 1 auto;
  min-height: 0;
}
.ms-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex: 0 0 auto;
}
.ms-head h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  color: var(--text-primary);
}
.ms-sub {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--text-secondary);
}
.ms-actions {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 8px;
}
.ms-input {
  width: 280px;
}
.ms-country {
  flex: 0 0 auto;
}
.ms-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
}
.ms-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.ms-list-head {
  font-size: 12px;
  color: var(--text-secondary);
}
.ms-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
  background: var(--bg-container);
}
.ms-cover {
  width: 64px;
  height: 64px;
  flex: 0 0 64px;
  border-radius: var(--radius-sm);
  overflow: hidden;
  background: var(--bg-hover);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  color: var(--text-tertiary);
}
.ms-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.ms-info {
  flex: 1 1 auto;
  min-width: 0;
}
.ms-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
}
.ms-meta {
  margin-top: 4px;
  font-size: 12px;
  color: var(--text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ms-desc {
  margin-top: 4px;
  font-size: 12px;
  color: var(--text-tertiary);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.ms-links {
  display: flex;
  gap: 8px;
  flex: 0 0 auto;
}
.ms-links a {
  font-size: 12px;
  color: var(--brand-500);
  text-decoration: none;
}
.ms-links a:hover {
  text-decoration: underline;
}
.ms-skeleton {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.ms-skeleton-row {
  height: 84px;
  border-radius: var(--radius-md);
  background: var(--bg-fill);
}
.ms-reason,
.ms-hint {
  padding: 24px 0;
}
</style>
