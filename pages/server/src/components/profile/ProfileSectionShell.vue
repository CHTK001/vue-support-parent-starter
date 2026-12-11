<script setup lang="ts">
/**
 * 画像分区外壳 —— 7 个分区共用的骨架。
 *
 * <p>结构固定为「聚合条 → 工具条 → 内容区」三段：聚合条回答「整体什么情况」，
 * 工具条只放检索 / 翻页 / 刷新，内容区各自实现自己的形态（卡片、排名条、分组行）。</p>
 *
 * <p>本组件只管骨架与交互出口，不持有业务数据、不发请求，方便各分区复用同一套间距与状态呈现。</p>
 *
 * @author CH
 * @since 4.0.0.42
 */
import { computed, ref, watch } from "vue";
import type { StripItem } from "./types";

interface Props {
  /** 顶部聚合条内容；空数组则不渲染 */
  strip?: StripItem[];
  /** 是否后端分页 */
  paged?: boolean;
  page?: number;
  pageSize?: number;
  /** 分页分区的总行数；非分页分区传已过滤后的行数 */
  total?: number;
  /** 后端是否因采集上限截断 */
  truncated?: boolean;
  /** 检索关键字 */
  keyword?: string;
  keywordPlaceholder?: string;
  /** 是否显示检索框（网络分区不需要） */
  searchable?: boolean;
  loading?: boolean;
  error?: string;
  /** 内容为空时的提示 */
  emptyText?: string;
  /** 是否已有可渲染的数据（false 且 loading 时显示加载态） */
  hasRows?: boolean;
  /** 分区名，用于「共 N 条」的文案 */
  unit?: string;
}

const props = withDefaults(defineProps<Props>(), {
  strip: () => [],
  paged: false,
  page: 1,
  pageSize: 10,
  total: 0,
  truncated: false,
  keyword: "",
  keywordPlaceholder: "关键字过滤",
  searchable: true,
  loading: false,
  error: "",
  emptyText: "该分区无数据",
  hasRows: false,
  unit: "条",
});

/**
 * 错误呈现分三档。
 *
 * <p>「读不到」不等于「失败了」：没有 root 权限读不了 iptables、目标机没装 ss，
 * 这些都是可以照做的动作建议，弹一片红色「加载失败」只会让人以为是程序坏了。
 * 后端按约定用「没有权限 / 缺少命令」开头，这里据此换标题与配色；其它情况仍按错误呈现。</p>
 */
const errorInfo = computed(() => {
  const text = String(props.error ?? "").trim();
  if (!text) return null;
  if (text.startsWith("没有权限")) return { tone: "warn" as const, title: "权限不足", text };
  if (text.startsWith("缺少命令")) return { tone: "warn" as const, title: "缺少系统命令", text };
  // 后端不一定以「没有权限」开头（如磁盘 IO 的「通常需要管理员权限」），按语义归类
  if (/管理员权限|权限不足|拒绝访问|Access is denied/i.test(text)) {
    return { tone: "warn" as const, title: "权限不足", text };
  }
  // 「未枚举到 / 未检测到」是设备不存在或通道不支持，不是程序坏了
  if (/未枚举到|未检测到|没有可用|不支持/.test(text)) {
    return { tone: "warn" as const, title: "该通道暂不可用", text };
  }
  return { tone: "error" as const, title: "加载失败", text };
});

const emit = defineEmits<{
  /** 输入过程中的实时关键字（本地过滤用，不触发请求） */
  (e: "search", keyword: string): void;
  /** 用户确认检索（回车 / 点搜索 / 清空），分页分区据此重新请求 */
  (e: "commit", keyword: string): void;
  (e: "page", delta: number): void;
  (e: "refresh"): void;
}>();

/** 检索框本地草稿：输入过程只回传 search，回车或点「搜索」才 commit 触发请求 */
const draft = ref(String(props.keyword || ""));
watch(() => props.keyword, v => { draft.value = String(v || ""); });

function onInput(v: string): void {
  draft.value = v;
  emit("search", v);
}
function commitSearch(): void {
  emit("commit", draft.value);
}

/** 统计文案：分页分区说「命中 / 共 N 条」，非分页说「共 N 条」 */
const countText = computed(() => {
  const kw = String(props.keyword || "").trim();
  const prefix = kw ? "命中 " : "";
  if (props.paged) {
    const base = `${prefix}${props.total} ${props.unit}`;
    return props.truncated ? `${base}（已达采集上限，仅显示前 500 条）` : base;
  }
  return `${prefix}${props.total} ${props.unit}`;
});

const canPrev = computed(() => props.paged && props.page > 1 && !props.loading);
const canNext = computed(() => props.paged && !props.loading && props.page * props.pageSize < props.total);
const pageCount = computed(() => Math.max(1, Math.ceil(props.total / props.pageSize)));
function statIcon(label: string): string {
  if (/容量|空间|磁盘|已用|最满/.test(label)) return 'Files';
  if (/进程|线程|PID/.test(label)) return 'Cpu';
  if (/网络|连接|链路|IPv4|网卡|端口/.test(label)) return 'Connection';
  if (/放行|拒绝|入站|规则/.test(label)) return 'Lock';
  if (/路径|文件/.test(label)) return 'FolderOpened';
  if (/生效|重启|重要/.test(label)) return 'SwitchButton';
  if (/配置|作用域/.test(label)) return 'Setting';
  return 'Collection';
}
</script>

<template>
  <div class="pfs">
    <!-- 聚合条：先看数字 -->
    <div v-if="strip.length" class="pf-strip">
      <div v-for="item in strip" :key="item.label" class="pf-stat">
        <span class="pf-stat-l"><ReIcon :name="statIcon(item.label)" :size="13" />{{ item.label }}</span>
        <span :class="['pf-stat-v', item.tone ? `t-${item.tone}` : '']">{{ item.value }}</span>
        <span v-if="item.sub" class="pf-stat-s">{{ item.sub }}</span>
      </div>
    </div>

    <!-- 工具条 -->
    <div class="pfs-bar">
      <span class="pfs-count"><ReIcon name="Collection" :size="14" />{{ countText }}</span>
      <div class="pfs-tools">
        <ReInput
          v-if="searchable"
          :model-value="draft"
          class="pfs-search"
          :placeholder="keywordPlaceholder"
          clearable
          @update:model-value="onInput"
          @keyup.enter="commitSearch"
          @clear="(onInput(''), commitSearch())"
        />
        <template v-if="paged">
          <ReButton icon="Search" layout="square" :show-text="false" :disabled="loading" title="搜索" tip="搜索" @click="commitSearch" />
          <ReButton icon="ArrowLeft" layout="square" :show-text="false" :disabled="!canPrev" title="上一页" tip="上一页" @click="emit('page', -1)" />
          <span class="pfs-page pf-mono" :aria-label="`第 ${page} 页，共 ${pageCount} 页`">{{ page }}<span class="pfs-page__total"> / {{ pageCount }}</span></span>
          <ReButton icon="ArrowRight" layout="square" :show-text="false" :disabled="!canNext" title="下一页" tip="下一页" @click="emit('page', 1)" />
        </template>
        <slot name="tools" />
        <ReButton
          icon="Refresh"
          layout="square"
          :show-text="false"
          :disabled="loading"
          :title="loading ? '刷新中…' : '刷新'"
          tip="刷新"
          @click="emit('refresh')"
        />
      </div>
    </div>

    <!-- 内容 -->
    <div v-if="errorInfo" :class="['pf-error', errorInfo.tone === 'warn' ? 'is-warn' : '']">
      <b class="pf-error-title"><ReIcon name="Warning" :size="16" />{{ errorInfo.title }}</b>
      <span class="pf-error-text">{{ errorInfo.text }}</span>
    </div>
    <slot name="before-content" />
    <div v-if="loading && !hasRows" class="pf-loading" role="status"><ReIcon class="pfs-loading-icon" name="Loading" :size="24" /><span>正在读取主机数据…</span></div>
    <div v-else-if="!hasRows && !errorInfo" class="pf-empty"><slot name="empty"><ReIcon :name="keyword.trim() ? 'Search' : 'Collection'" :size="28" /><span>{{ keyword.trim() ? "关键字未命中任何一行" : emptyText }}</span><small>{{ keyword.trim() ? '调整关键字后重新搜索' : '可刷新重试，或检查该主机的采集通道' }}</small></slot></div>
    <!-- 刷新失败但之前已拉到行时继续显示旧数据，错误块挂在上方（见 loadSection 的注释） -->
    <div v-if="hasRows" class="pfs-body">
      <slot />
    </div>
  </div>
</template>

<style scoped lang="scss">
@use "./_profile-kit.scss";

.pfs {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
}
/* 工具条：搜索 + 分页 + 刷新 全部一行（不换行、不占第二行高度） */
.pfs-bar {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-wrap: nowrap;
  margin-bottom: var(--space-2);
  flex-shrink: 0;
}
.pfs-count {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  font-size: var(--font-size-small);
  color: var(--text-secondary);
  white-space: nowrap;
  flex-shrink: 0;
}
.pfs-tools {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-wrap: nowrap;
  margin-left: auto;
}
.pfs-search {
  width: 176px;
  flex-shrink: 0;
}
.pfs-page {
  min-width: 22px;
  font-size: var(--font-size-small);
  text-align: center;
  color: var(--text-secondary);
}
.pfs-page__total { color: var(--text-tertiary); }
.pf-error-title { display: flex; align-items: center; gap: var(--space-2); }
.pf-empty, .pf-loading { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--space-3); min-height: 180px; color: var(--text-tertiary); }
.pf-empty small { font-size: var(--font-size-caption); }
.pfs-loading-icon { animation: pfs-spin 1s linear infinite; }
@keyframes pfs-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .pfs-loading-icon { animation: none; } }
.pfs-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
}
.pf-strip, .pf-error { flex-shrink: 0; }
.pfs--record { overflow: hidden; height: 100%; }
.pfs--record .pfs-body { display: flex; overflow: hidden; }
.pfs--record .pfs-body > :first-child { flex: 1 1 0; min-height: 0; min-width: 0; }
@media (max-width: 600px) {
  .pfs--record { height: auto; flex: none; overflow: visible; }
  .pfs--record .pfs-body { flex: none; min-height: 580px; overflow: visible; }
  .pfs--record .pfs-body > :first-child { flex: none; width: 100%; }
  .pfs-tools { flex-wrap: wrap; }
}
</style>
