<script setup lang="ts">
/**
 * 提供商管理（@pages/software 叶子 /software/providers）
 *
 * <p>提供商是 common 层的下载模板配置：名称匹配规则、版本索引、下载地址模板
 * 与官网 logo。页面以卡片墙展示，按分类分段筛选，支持内置模板导入、增删改与
 * 「检查更新」（后台任务，进度经全局 SSE 回推）。所有校验与判重以后端为准。</p>
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref } from "vue";
import { isAdmin, message } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReErrorState from "@repo/ui/re-error-state";
import ReDialog from "@repo/ui/re-dialog";
import ReInput from "@repo/ui/re-input";
import ReSegmented from "@repo/ui/re-segmented";
import ReTag from "@repo/ui/re-tag";
import { ReFormItem } from "@repo/ui/re-kit";
import { useSoftwareEvents } from "../api/softwareEvents";
import {
  checkAllProviders,
  checkProvider,
  createProvider,
  deleteProvider,
  importBuiltinProviders,
  loadProviderLogo,
  pageProviders,
  providerCategories,
  updateProvider,
} from "../api/softwareApi";
import { architectureText, categoryText, displayName, parseJsonArray, platformText, vendorText } from "../utils/display";
import { tileColor } from "../utils/tile";
import type { ProviderPageQuery, SwProvider } from "../types/software";

defineOptions({ name: "SoftwareProvidersView" });

const canManage = computed(() => isAdmin());

const rows = ref<SwProvider[]>([]);
const loading = ref(false);
const loadError = ref("");
const bootstrapped = ref(false);
const total = ref(0);
const pageNum = ref(1);
const pageSize = ref(12);
const keyword = ref("");
const category = ref("");

const categoryOptions = computed(() => [
  { label: "全部", value: "" },
  ...Object.keys(categoryCounts.value).map((k) => ({ label: `${categoryText(k)}`, value: k })),
]);
const categoryCounts = ref<Record<string, number>>({});

const busy = ref<Record<number, boolean>>({});
const globalBusy = ref(false);

async function load() {
  loading.value = true;
  loadError.value = "";
  try {
    const query: ProviderPageQuery = {
      keyword: keyword.value,
      category: category.value || undefined,
      pageNum: pageNum.value,
      pageSize: pageSize.value,
    };
    // 后端/代理无响应时不能让页面停在空白网格：20 秒超时后按真实失败展示。
    const data = await withTimeout(pageProviders(query), 20000);
    rows.value = data.data ?? [];
    total.value = data.total ?? 0;
    void ensureLogos(rows.value);
  } catch (e) {
    loadError.value = (e as Error)?.message ?? "网络异常或服务暂不可用";
  } finally {
    loading.value = false;
    bootstrapped.value = true;
  }
}

function withTimeout<T>(task: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`请求超时（${Math.round(ms / 1000)}s），请稍后重试`)), ms);
    task.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}

async function loadCategories() {
  try {
    categoryCounts.value = (await providerCategories()) ?? {};
  } catch {
    categoryCounts.value = {};
  }
}

function onCategoryChange(v: string | number | boolean) {
  category.value = String(v ?? "");
  pageNum.value = 1;
  void load();
}

/* ==================== 增删改 ==================== */

const emptyProvider = (): SwProvider => ({
  id: 0,
  name: "",
  aliases: "[]",
  namePatterns: "[]",
  filePatterns: "[]",
  officialSite: "",
  releasePage: "",
  githubRepo: "",
  downloadUrl: "",
  versionIndex: "",
  format: "",
  platform: "",
  architecture: "",
  vendor: "official",
  region: "",
  category: "software",
  providerType: "software",
  logoUrl: "",
  note: "",
  builtin: false,
  enabled: 1,
  sort: 0,
});

const dialog = ref(false);
const editing = ref<SwProvider | null>(null);
const form = reactive({
  name: "",
  aliases: "",
  namePatterns: "",
  filePatterns: "",
  officialSite: "",
  releasePage: "",
  githubRepo: "",
  downloadUrl: "",
  versionIndex: "",
  format: "",
  platform: "",
  architecture: "",
  vendor: "official",
  region: "",
  category: "software",
  providerType: "software",
  logoUrl: "",
  note: "",
  enabled: 1,
  sort: 0,
});

function fillForm(row: SwProvider) {
  form.name = row.name ?? "";
  form.aliases = row.aliases || "[]";
  form.namePatterns = row.namePatterns || "[]";
  form.filePatterns = row.filePatterns || "[]";
  form.officialSite = row.officialSite ?? "";
  form.releasePage = row.releasePage ?? "";
  form.githubRepo = row.githubRepo ?? "";
  form.downloadUrl = row.downloadUrl ?? "";
  form.versionIndex = row.versionIndex ?? "";
  form.format = row.format ?? "";
  form.platform = row.platform ?? "";
  form.architecture = row.architecture ?? "";
  form.vendor = row.vendor ?? "official";
  form.region = row.region ?? "";
  form.category = row.category ?? "software";
  form.providerType = row.providerType ?? "software";
  form.logoUrl = row.logoUrl ?? "";
  form.note = row.note ?? "";
  form.enabled = row.enabled ?? 1;
  form.sort = row.sort ?? 0;
}

function openCreate() {
  editing.value = null;
  fillForm(emptyProvider());
  dialog.value = true;
}

function openEdit(row: SwProvider) {
  editing.value = row;
  fillForm(row);
  dialog.value = true;
}

function toPayload(): SwProvider {
  const base = editing.value ?? emptyProvider();
  return {
    ...base,
    name: form.name.trim(),
    aliases: form.aliases.trim() || "[]",
    namePatterns: form.namePatterns.trim() || "[]",
    filePatterns: form.filePatterns.trim() || "[]",
    officialSite: form.officialSite.trim(),
    releasePage: form.releasePage.trim(),
    githubRepo: form.githubRepo.trim(),
    downloadUrl: form.downloadUrl.trim(),
    versionIndex: form.versionIndex.trim(),
    format: form.format.trim(),
    platform: form.platform.trim(),
    architecture: form.architecture.trim(),
    vendor: form.vendor.trim() || "official",
    region: form.region.trim(),
    category: form.category.trim() || "software",
    providerType: form.providerType || "software",
    logoUrl: form.logoUrl.trim(),
    note: form.note.trim(),
    enabled: Number(form.enabled) === 0 ? 0 : 1,
    sort: Number(form.sort) || 0,
  };
}

async function save() {
  if (!form.name.trim()) {
    message.warning("请填写提供商名称");
    return;
  }
  globalBusy.value = true;
  try {
    if (editing.value) {
      await updateProvider(editing.value.id, toPayload());
      message.success("已保存");
    } else {
      await createProvider(toPayload());
      message.success("已新增");
    }
    dialog.value = false;
    await Promise.all([load(), loadCategories()]);
  } catch (e) {
    message.error((e as Error)?.message ?? "保存失败");
  } finally {
    globalBusy.value = false;
  }
}

async function remove(row: SwProvider) {
  const ok = await message.confirm(`确认删除提供商「${row.name}」？不可恢复。`, "删除提供商").then(() => true, () => false);
  if (!ok) return;
  busy.value[row.id] = true;
  try {
    await deleteProvider(row.id);
    message.success("已删除");
    await Promise.all([load(), loadCategories()]);
  } catch (e) {
    message.error((e as Error)?.message ?? "删除失败");
  } finally {
    busy.value[row.id] = false;
  }
}

/* ==================== 检查更新 ==================== */

async function check(row: SwProvider, download: boolean) {
  busy.value[row.id] = true;
  try {
    const job = await checkProvider(row.id, download);
    message.success(`已提交检查任务：${job.title || row.name}`);
  } catch (e) {
    message.error((e as Error)?.message ?? "提交失败");
  } finally {
    busy.value[row.id] = false;
  }
}

async function checkAll(download: boolean) {
  globalBusy.value = true;
  try {
    const job = await checkAllProviders(download);
    message.success(`已提交全部检查任务：${job.title || "检查更新"}`);
  } catch (e) {
    message.error((e as Error)?.message ?? "提交失败");
  } finally {
    globalBusy.value = false;
  }
}

/* ==================== 导入内置 ==================== */

async function importBuiltin() {
  globalBusy.value = true;
  try {
    const inserted = await importBuiltinProviders();
    message.success(inserted > 0 ? `已导入 ${inserted} 条内置模板` : "内置模板均已存在");
    await Promise.all([load(), loadCategories()]);
  } catch (e) {
    message.error((e as Error)?.message ?? "导入失败");
  } finally {
    globalBusy.value = false;
  }
}

/**
 * 提供商图标：由服务端按官网抓取（`GET /ms/software/providers/{id}/logo`）并缓存。
 * <p>浏览器不再直连外网（本机对多数官网 favicon 直连 000）。图标未取回时显示
 * 「品牌色块 + 首字母」；取回后用 objectURL 覆盖，同一 id 复用时先释放旧 URL。</p>
 */
const logos = reactive<Record<number, string>>({});
const logoFailed = reactive<Record<number, boolean>>({});
const logoPending = new Set<number>();

async function ensureLogos(rows: SwProvider[]) {
  const queue = rows.filter((row) => row?.id && !logos[row.id] && !logoFailed[row.id] && !logoPending.has(row.id));
  const worker = async () => {
    for (;;) {
      const next = queue.shift();
      if (!next) return;
      logoPending.add(next.id);
      const url = await loadProviderLogo(next.id);
      logoPending.delete(next.id);
      if (url) {
        const old = logos[next.id];
        if (old) URL.revokeObjectURL(old);
        logos[next.id] = url;
      } else {
        logoFailed[next.id] = true;
      }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
}

function releaseLogos() {
  for (const key of Object.keys(logos)) {
    const url = logos[Number(key)];
    if (url) URL.revokeObjectURL(url);
    delete logos[Number(key)];
  }
}

/* ==================== 分页 ==================== */

const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)));

function goto(delta: number) {
  const next = Math.min(totalPages.value, Math.max(1, pageNum.value + delta));
  if (next === pageNum.value) return;
  pageNum.value = next;
  void load();
}

useSoftwareEvents({
  onProvider: () => {
    void load();
    void loadCategories();
  },
});

onMounted(() => {
  void load();
  void loadCategories();
});

onBeforeUnmount(releaseLogos);
</script>

<template>
  <div class="sw-page data-workspace data-console">
    <div class="workspace-tools">
      <span class="workspace-tools__subject">提供商管理<small>下载模板、版本来源与官网图标</small></span>
      <div class="workspace-tools__actions">
        <ReButton size="small" icon="Refresh" tip="刷新" show-text :loading="loading" @click="load">刷新</ReButton>
        <ReButton v-if="canManage" size="small" icon="Import" tip="导入内置下载模板" show-text :loading="globalBusy" @click="importBuiltin">导入内置</ReButton>
        <ReButton v-if="canManage" size="small" icon="Search" tip="检查全部已启用提供商" show-text :loading="globalBusy" @click="checkAll(false)">检查全部</ReButton>
        <ReButton v-if="canManage" size="small" type="primary" icon="Plus" tip="新增提供商" show-text @click="openCreate">新增</ReButton>
      </div>
    </div>

    <div class="sw-provider-filters">
      <ReSegmented :model-value="category" :options="categoryOptions" @update:model-value="onCategoryChange" />
      <ReInput v-model="keyword" placeholder="搜索名称 / 别名" clearable class="sw-provider-filters__keyword" @keyup.enter="pageNum = 1; void load()" />
      <ReButton layout="square" size="small" icon="Search" tip="查询" @click="pageNum = 1; void load()" />
    </div>

    <div v-if="bootstrapped && !loadError" class="sw-pager">
      <span class="sw-dim">共 {{ total }} 个</span>
      <ReButton layout="square" size="small" icon="ArrowLeft" tip="上一页" :disabled="pageNum <= 1" @click="goto(-1)" />
      <span class="sw-dim">{{ pageNum }} / {{ totalPages }}</span>
      <ReButton layout="square" size="small" icon="ArrowRight" tip="下一页" :disabled="pageNum >= totalPages" @click="goto(1)" />
    </div>

    <div v-if="!bootstrapped" class="sw-provider-grid" aria-busy="true">
      <div v-for="i in 8" :key="i" class="sw-provider-card sw-provider-card--skeleton">
        <div class="sw-skeleton-line sw-skeleton-line--w60" />
        <div class="sw-skeleton-line sw-skeleton-line--w80" />
        <div class="sw-skeleton-line" />
      </div>
    </div>

    <div v-else-if="bootstrapped && !loadError && !rows.length" class="sw-provider-empty">暂无提供商，点「导入内置」或「新增」开始配置。</div>

    <div v-else-if="!loadError" class="sw-provider-grid">
      <article v-for="row in rows" :key="row.id" class="sw-provider-card">
        <div class="sw-provider-card__head">
          <span class="sw-provider-card__logo" aria-hidden="true">
            <span
              class="sw-provider-card__monogram"
              :style="{ background: tileColor(row.name), color: 'var(--el-color-white)' }"
            >{{ displayName(row.name, "?").slice(0, 1) }}</span>
            <img
              v-if="logos[row.id]"
              class="sw-provider-card__logo-img is-loaded"
              :src="logos[row.id]"
              :alt="row.name"
            />
          </span>
          <div class="sw-provider-card__title">
            <b>{{ displayName(row.name, "提供商信息不可用") }}</b>
            <span class="sw-dim">{{ categoryText(row.category) }} · {{ vendorText(row.vendor) }}</span>
          </div>
          <ReTag :type="row.enabled === 1 ? 'success' : 'info'" size="small">{{ row.enabled === 1 ? "启用" : "停用" }}</ReTag>
          <ReTag v-if="row.providerType === 'suite'" type="warning" size="small">软件集</ReTag>
        </div>
        <p class="sw-provider-card__note">{{ displayName(row.note, "暂无备注") }}</p>
        <div class="sw-provider-card__meta">
          <span v-if="row.platform">平台 {{ platformText(row.platform) }}</span>
          <span v-if="row.architecture">架构 {{ architectureText(row.architecture) }}</span>
          <ReTag v-if="row.builtin" size="small" type="primary">内置</ReTag>
        </div>
        <div class="sw-provider-card__actions">
          <ReButton v-if="canManage" layout="square" size="small" icon="Search" tip="检查更新" :disabled="busy[row.id]" @click="check(row, false)" />
          <ReButton v-if="canManage" layout="square" size="small" icon="Download" tip="检查并下载" :disabled="busy[row.id]" @click="check(row, true)" />
          <ReButton v-if="canManage" layout="square" size="small" icon="Edit" tip="编辑" @click="openEdit(row)" />
          <ReButton v-if="canManage && !row.builtin" layout="square" size="small" type="danger" icon="Delete" tip="删除" :disabled="busy[row.id]" @click="remove(row)" />
        </div>
      </article>
    </div>

    <ReErrorState v-if="bootstrapped && loadError" class="sw-empty" type="server" :description="`提供商列表不可用：${loadError}`" retry-text="重试" @retry="load" />

    <ReDialog v-model="dialog" :title="editing ? '编辑提供商' : '新增提供商'" width="720" :footer-hidden="false" confirm-text="保存" cancel-text="取消" @ok="save" @cancel="dialog = false">
      <el-form :model="form" label-width="110px">
        <ReFormItem label="名称" required><ReInput v-model="form.name" placeholder="软件名（匹配键）" /></ReFormItem>
        <ReFormItem label="类型">
          <ReSegmented
            :model-value="form.providerType"
            :options="[{ label: '单软件', value: 'software' }, { label: '软件集', value: 'suite' }]"
            @update:model-value="(v: string | number | boolean) => (form.providerType = String(v) === 'suite' ? 'suite' : 'software')"
          />
        </ReFormItem>
        <ReFormItem label="分类"><ReInput v-model="form.category" placeholder="software" /></ReFormItem>
        <ReFormItem label="来源"><ReInput v-model="form.vendor" placeholder="official / github / community" /></ReFormItem>
        <ReFormItem label="别名 JSON"><ReInput v-model="form.aliases" placeholder='["别名1","别名2"]' /></ReFormItem>
        <ReFormItem label="名称匹配 JSON"><ReInput v-model="form.namePatterns" placeholder='["*chrome*"]' /></ReFormItem>
        <ReFormItem label="文件匹配 JSON"><ReInput v-model="form.filePatterns" placeholder='["*.exe","*.msi"]' /></ReFormItem>
        <ReFormItem label="官网"><ReInput v-model="form.officialSite" placeholder="https://" /></ReFormItem>
        <ReFormItem label="发布页"><ReInput v-model="form.releasePage" placeholder="https://" /></ReFormItem>
        <ReFormItem label="GitHub 仓库"><ReInput v-model="form.githubRepo" placeholder="owner/repo" /></ReFormItem>
        <ReFormItem label="下载地址模板"><ReInput v-model="form.downloadUrl" placeholder="支持 {version} 占位" /></ReFormItem>
        <ReFormItem label="版本索引"><ReInput v-model="form.versionIndex" placeholder="https://…/index.json 或页面地址" /></ReFormItem>
        <ReFormItem label="格式"><ReInput v-model="form.format" placeholder="exe / msi / zip" /></ReFormItem>
        <ReFormItem label="平台"><ReInput v-model="form.platform" placeholder="windows / linux / macos" /></ReFormItem>
        <ReFormItem label="架构"><ReInput v-model="form.architecture" placeholder="x64 / arm64" /></ReFormItem>
        <ReFormItem label="地区"><ReInput v-model="form.region" placeholder="cn / global" /></ReFormItem>
        <ReFormItem label="Logo"><ReInput v-model="form.logoUrl" placeholder="https://…" /></ReFormItem>
        <ReFormItem label="备注"><ReInput v-model="form.note" placeholder="可选说明" /></ReFormItem>
        <ReFormItem label="排序"><ReInput v-model="form.sort" placeholder="0" /></ReFormItem>
        <ReFormItem label="启用">
          <ReSegmented
            :model-value="String(form.enabled)"
            :options="[{ label: '启用', value: '1' }, { label: '停用', value: '0' }]"
            @update:model-value="(v: string | number | boolean) => (form.enabled = String(v) === '0' ? 0 : 1)"
          />
        </ReFormItem>
      </el-form>
    </ReDialog>
  </div>
</template>

<style scoped>
.sw-provider-filters {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: nowrap;
  overflow-x: auto;
  padding: 8px 4px;
}
.sw-provider-filters__keyword { flex: 1 1 200px; min-width: 160px; }
.sw-provider-filters > .el-segmented,
.sw-provider-filters > .re-segmented { flex: 0 0 auto; height: 36px; }
.sw-provider-filters > .re-button__tip-wrap,
.sw-provider-filters > button { flex: 0 0 auto; margin: 0; }
.sw-provider-filters > .re-button__tip-wrap :deep(.rs-btn) { height: 36px; }
.sw-provider-filters__keyword :deep(.rm-input-wrap),
.sw-provider-filters__keyword :deep(.el-input__wrapper) { height: 36px; }
.sw-provider-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 12px;
  padding: 4px;
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  align-content: start;
}
.sw-provider-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px;
  border: 1px solid var(--el-border-color);
  border-radius: var(--el-border-radius-base);
  background: var(--el-bg-color);
}
.sw-provider-card__head { display: flex; align-items: center; gap: 10px; }
.sw-provider-card__logo {
  width: 36px; height: 36px; flex: none; position: relative;
  display: inline-flex; align-items: center; justify-content: center;
  border-radius: var(--el-border-radius-base);
  background: var(--el-fill-color-light);
  overflow: hidden;
}
.sw-provider-card__logo-img {
  position: absolute; inset: 0;
  width: 100%; height: 100%;
  object-fit: contain;
  padding: 4px;
  box-sizing: border-box;
  background: var(--el-bg-color);
  opacity: 0;
  transition: opacity 0.15s var(--ease-out, ease-out);
}
.sw-provider-card__logo-img.is-loaded { opacity: 1; }
.sw-provider-card__monogram {
  position: absolute; inset: 0;
  display: inline-flex; align-items: center; justify-content: center;
  font-weight: 600; text-transform: uppercase; font-size: 16px;
}
.sw-provider-card__title { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
.sw-provider-card__title b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sw-provider-card__note {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  min-height: 32px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.sw-provider-card__meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; color: var(--el-text-color-secondary); }
.sw-provider-card__actions { display: flex; align-items: center; gap: 6px; justify-content: flex-end; margin-top: auto; }
.sw-provider-empty { padding: 40px; text-align: center; color: var(--el-text-color-secondary); }
.sw-provider-card--skeleton { gap: 10px; }
.sw-skeleton-line {
  height: 12px;
  border-radius: 6px;
  background: var(--el-fill-color-light);
  animation: sw-skeleton-pulse 1.4s ease-in-out infinite;
}
.sw-skeleton-line--w60 { width: 60%; }
.sw-skeleton-line--w80 { width: 80%; }
@keyframes sw-skeleton-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.45; } }
@media (prefers-reduced-motion: reduce) { .sw-skeleton-line { animation: none; } }
.sw-pager { display: flex; align-items: center; justify-content: flex-start; gap: 8px; padding: 2px 4px 6px; }
</style>
<style src="../styles/software.css"></style>
