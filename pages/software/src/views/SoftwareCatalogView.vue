<script setup lang="ts">
/**
 * 软件管理（@pages/software 叶子 /software/catalog）
 *
 * <p>卡片视图（用户 2026-12-10 定版：软件管理用 view 模式，不用表格）：
 * 顶部一行检索（名称 / 平台 / 架构 / 标签），卡片展示扫描收录的软件、最新版本、
 * 版本数与「可升级 / 已备份」标记；支持检查更新、下载最新版本（文件不存在时由
 * 后端按直链抓取）、查看版本、编辑与删除，以及「扫描全部」。</p>
 */
import { computed, onMounted, reactive, ref } from "vue";
import { isAdmin, message } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReErrorState from "@repo/ui/re-error-state";
import ReDialog from "@repo/ui/re-dialog";
import ReInput from "@repo/ui/re-input";
import ReSelect from "@repo/ui/re-select";
import ReTag from "@repo/ui/re-tag";
import { ReFormItem } from "@repo/ui/re-kit";
import { useSoftwareEvents } from "../api/softwareEvents";
import {
  checkSoftware,
  deleteSoftware,
  downloadLatestSoftware,
  pageSoftwares,
  scanAllDirectories,
  softwareArchitectures,
  softwarePlatforms,
  softwareTags,
  softwareVersions,
  updateSoftware,
} from "../api/softwareApi";
import { displayName, formatBytes, splitTags } from "../utils/display";
import type { SoftwarePageQuery } from "../api/softwareApi";
import type { SwSoftware, SwVersion } from "../types/software";

defineOptions({ name: "SoftwareCatalogView" });

const canManage = computed(() => isAdmin());

const rows = ref<SwSoftware[]>([]);
const loading = ref(false);
const loadError = ref("");
const bootstrapped = ref(false);
const total = ref(0);
const pageNum = ref(1);
const pageSize = ref(12);
const keyword = ref("");
const platform = ref("");
const architecture = ref("");
const tag = ref("");
const scanning = ref(false);

const platformOptions = ref<string[]>([]);
const architectureOptions = ref<string[]>([]);
const tagOptions = ref<string[]>([]);

const busy = ref<Record<number, boolean>>({});

const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)));

const platformChoices = computed(() => [{ label: "全部平台", value: "" }, ...platformOptions.value.map((v) => ({ label: v, value: v }))]);
const archChoices = computed(() => [{ label: "全部架构", value: "" }, ...architectureOptions.value.map((v) => ({ label: v, value: v }))]);
const tagChoices = computed(() => [{ label: "全部标签", value: "" }, ...tagOptions.value.map((v) => ({ label: v, value: v }))]);

async function load() {
  loading.value = true;
  loadError.value = "";
  try {
    const query: SoftwarePageQuery = {
      keyword: keyword.value.trim() || undefined,
      platform: platform.value || undefined,
      architecture: architecture.value || undefined,
      tag: tag.value || undefined,
      pageNum: pageNum.value,
      pageSize: pageSize.value,
    };
    const data = await withTimeout(pageSoftwares(query), 20000);
    rows.value = data.data ?? [];
    total.value = data.total ?? 0;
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

async function loadFacets() {
  const [platforms, architectures, tags] = await Promise.allSettled([
    softwarePlatforms(),
    softwareArchitectures(),
    softwareTags(),
  ]);
  platformOptions.value = platforms.status === "fulfilled" ? platforms.value : [];
  architectureOptions.value = architectures.status === "fulfilled" ? architectures.value : [];
  tagOptions.value = tags.status === "fulfilled" ? tags.value : [];
}

function search() {
  pageNum.value = 1;
  void load();
}

function reset() {
  keyword.value = "";
  platform.value = "";
  architecture.value = "";
  tag.value = "";
  pageNum.value = 1;
  void load();
}

function goto(delta: number) {
  const next = Math.min(totalPages.value, Math.max(1, pageNum.value + delta));
  if (next === pageNum.value) return;
  pageNum.value = next;
  void load();
}

/* ==================== 角标 ==================== */

type Badge = { text: string; type: "success" | "warning" | "info" };

function badgeOf(row: SwSoftware): Badge {
  if (!row.latestVersion) {
    return { text: "未检查", type: "info" };
  }
  return row.latestDownloaded ? { text: "已备份", type: "success" } : { text: "可升级", type: "warning" };
}

/* ==================== 版本列表 ==================== */

const versionsVisible = ref(false);
const versionsLoading = ref(false);
const versions = ref<SwVersion[]>([]);
const versionsOf = ref<SwSoftware | null>(null);

async function openVersions(row: SwSoftware) {
  versionsOf.value = row;
  versions.value = [];
  versionsVisible.value = true;
  versionsLoading.value = true;
  try {
    versions.value = await softwareVersions(row.id);
  } catch (e) {
    message.error((e as Error)?.message ?? "版本列表加载失败");
  } finally {
    versionsLoading.value = false;
  }
}

/* ==================== 编辑 ==================== */

const editVisible = ref(false);
const editing = ref<SwSoftware | null>(null);
const editForm = reactive({ displayName: "", note: "", status: 1 });

function openEdit(row: SwSoftware) {
  editing.value = row;
  editForm.displayName = row.displayName || row.name || "";
  editForm.note = row.note ?? "";
  editForm.status = row.status ?? 1;
  editVisible.value = true;
}

async function saveEdit() {
  if (!editing.value) return;
  try {
    await updateSoftware(editing.value.id, {
      ...editing.value,
      displayName: editForm.displayName.trim(),
      note: editForm.note.trim(),
      status: Number(editForm.status) === 0 ? 0 : 1,
    });
    message.success("已保存");
    editVisible.value = false;
    void load();
  } catch (e) {
    message.error((e as Error)?.message ?? "保存失败");
  }
}

/* ==================== 检查 / 下载 / 删除 ==================== */

async function check(row: SwSoftware) {
  busy.value[row.id] = true;
  try {
    const job = await checkSoftware(row.id, false);
    message.success(`已提交检查任务：${job.title || row.name}`);
  } catch (e) {
    message.error((e as Error)?.message ?? "提交失败");
  } finally {
    busy.value[row.id] = false;
  }
}

async function downloadLatest(row: SwSoftware) {
  busy.value[row.id] = true;
  try {
    const job = await downloadLatestSoftware(row.id);
    message.success(`已提交下载任务：${job.title || row.name}`);
  } catch (e) {
    message.error((e as Error)?.message ?? "提交失败");
  } finally {
    busy.value[row.id] = false;
  }
}

async function scanAll() {
  scanning.value = true;
  try {
    const job = await scanAllDirectories();
    message.success(`已提交扫描任务：${job.title || "扫描全部目录"}`);
  } catch (e) {
    message.error((e as Error)?.message ?? "提交失败");
  } finally {
    scanning.value = false;
  }
}

async function remove(row: SwSoftware) {
  const ok = await message.confirm(`确认删除软件「${displayName(row.displayName || row.name, "未命名")}」及其版本记录？不可恢复。`, "删除软件").then(() => true, () => false);
  if (!ok) return;
  busy.value[row.id] = true;
  try {
    await deleteSoftware(row.id);
    message.success("已删除");
    void load();
  } catch (e) {
    message.error((e as Error)?.message ?? "删除失败");
  } finally {
    busy.value[row.id] = false;
  }
}

useSoftwareEvents({
  onCatalog: () => void load(),
  // 下载任务结束会把最新版本标记为已下载：刷新后「可升级」角标自动消失
  onJob: () => void load(),
});

onMounted(() => {
  void loadFacets();
  void load();
});
</script>

<template>
  <div class="sw-page data-workspace data-console">
    <div class="workspace-tools">
      <span class="workspace-tools__subject">软件管理<small>目录里扫描到的软件、版本与检查更新</small></span>
      <div class="workspace-tools__actions">
        <ReButton size="small" icon="Refresh" tip="刷新" show-text :loading="loading" @click="load">刷新</ReButton>
        <ReButton v-if="canManage" size="small" icon="Aim" tip="扫描全部已启用目录" show-text :loading="scanning" @click="scanAll">扫描全部</ReButton>
      </div>
    </div>

    <div class="sw-soft-filters">
      <ReInput v-model="keyword" placeholder="搜索软件名称" clearable class="sw-soft-filters__keyword" @keyup.enter="search" />
      <ReSelect v-model="platform" :data="platformChoices" placeholder="平台" class="sw-soft-filters__select" @update:model-value="search" />
      <ReSelect v-model="architecture" :data="archChoices" placeholder="架构" class="sw-soft-filters__select" @update:model-value="search" />
      <ReSelect v-model="tag" :data="tagChoices" placeholder="标签" class="sw-soft-filters__select" @update:model-value="search" />
      <ReButton layout="square" size="small" icon="Search" tip="查询" @click="search" />
      <ReButton layout="square" size="small" icon="RefreshLeft" tip="重置" @click="reset" />
    </div>

    <div v-if="!bootstrapped" class="sw-soft-grid" aria-busy="true">
      <div v-for="i in 8" :key="i" class="sw-soft-card sw-soft-card--skeleton">
        <div class="sw-skeleton-line sw-skeleton-line--w60" />
        <div class="sw-skeleton-line sw-skeleton-line--w80" />
        <div class="sw-skeleton-line" />
      </div>
    </div>

    <div v-else-if="!loadError && !rows.length" class="sw-provider-empty">
      {{ keyword || platform || architecture || tag ? "没有符合条件的软件。" : "暂无软件，先在「配置管理」添加软件目录，再点「扫描全部」。" }}
    </div>

    <div v-else-if="!loadError" class="sw-soft-grid">
      <article v-for="row in rows" :key="row.id" class="sw-soft-card">
        <div class="sw-soft-card__head">
          <div class="sw-soft-card__title">
            <b>{{ displayName(row.displayName || row.name, "软件信息不可用") }}</b>
            <span class="sw-dim">{{ displayName(row.platform, "平台未知") }} · {{ displayName(row.architecture, "any") }}</span>
          </div>
          <ReTag :type="badgeOf(row).type" size="small">{{ badgeOf(row).text }}</ReTag>
        </div>
        <div class="sw-soft-card__meta">
          <span>最新版本 <b>{{ displayName(row.latestVersion, "—") }}</b></span>
          <span>版本数 {{ row.fileCount ?? 0 }}</span>
          <ReTag size="small" :type="row.status === 1 ? 'success' : 'info'">{{ row.status === 1 ? "启用" : "停用" }}</ReTag>
        </div>
        <div class="sw-soft-card__tags">
          <ReTag v-for="t in splitTags(row.tags)" :key="t" size="small" type="info">{{ t }}</ReTag>
          <span v-if="!splitTags(row.tags).length" class="sw-dim">—</span>
        </div>
        <div class="sw-soft-card__actions">
          <ReButton layout="square" size="small" icon="Tickets" tip="查看版本" @click="openVersions(row)" />
          <ReButton v-if="canManage" layout="square" size="small" icon="Search" tip="检查更新" :disabled="busy[row.id]" @click="check(row)" />
          <ReButton
            v-if="canManage"
            layout="square"
            size="small"
            type="primary"
            icon="Download"
            tip="下载最新版本"
            :disabled="busy[row.id] || !row.latestVersion || row.latestDownloaded === true"
            @click="downloadLatest(row)"
          />
          <ReButton v-if="canManage" layout="square" size="small" icon="Edit" tip="编辑" @click="openEdit(row)" />
          <ReButton v-if="canManage" layout="square" size="small" type="danger" icon="Delete" tip="删除" :disabled="busy[row.id]" @click="remove(row)" />
        </div>
      </article>
    </div>

    <ReErrorState v-if="bootstrapped && loadError" class="sw-empty" type="server" :description="`软件列表不可用：${loadError}`" retry-text="重试" @retry="load" />

    <div class="sw-pager">
      <span class="sw-dim">共 {{ total }} 个</span>
      <ReButton layout="square" size="small" icon="ArrowLeft" tip="上一页" :disabled="pageNum <= 1" @click="goto(-1)" />
      <span class="sw-dim">{{ pageNum }} / {{ totalPages }}</span>
      <ReButton layout="square" size="small" icon="ArrowRight" tip="下一页" :disabled="pageNum >= totalPages" @click="goto(1)" />
    </div>

    <ReDialog v-model="versionsVisible" :title="`${displayName(versionsOf?.displayName || versionsOf?.name, '软件')} · 版本`" width="760" footer-hidden>
      <div v-if="versionsLoading" class="sw-empty">正在加载版本…</div>
      <div v-else-if="!versions.length" class="sw-empty">该软件暂无版本记录。</div>
      <el-table v-else :data="versions" size="small" stripe>
        <el-table-column prop="version" label="版本" width="140" />
        <el-table-column prop="fileName" label="文件" min-width="200" show-overflow-tooltip />
        <el-table-column label="大小" width="110">
          <template #default="{ row }">{{ formatBytes((row as SwVersion).sizeBytes) }}</template>
        </el-table-column>
        <el-table-column label="已下载" width="90">
          <template #default="{ row }">
            <ReTag size="small" :type="(row as SwVersion).downloaded === 1 ? 'success' : 'info'">{{ (row as SwVersion).downloaded === 1 ? "已备份" : "未下载" }}</ReTag>
          </template>
        </el-table-column>
        <el-table-column prop="publishedAt" label="发布时间" width="150" />
      </el-table>
    </ReDialog>

    <ReDialog v-model="editVisible" title="编辑软件" width="520" :footer-hidden="false" confirm-text="保存" cancel-text="取消" @ok="saveEdit" @cancel="editVisible = false">
      <el-form :model="editForm" label-width="90px">
        <ReFormItem label="显示名称" required><ReInput v-model="editForm.displayName" placeholder="软件展示名称" /></ReFormItem>
        <ReFormItem label="备注"><ReInput v-model="editForm.note" placeholder="可选说明" /></ReFormItem>
        <ReFormItem label="启用">
          <ReTag :type="editForm.status === 1 ? 'success' : 'info'" size="small" style="cursor: pointer" @click="editForm.status = editForm.status === 1 ? 0 : 1">
            {{ editForm.status === 1 ? "启用（点击停用）" : "停用（点击启用）" }}
          </ReTag>
        </ReFormItem>
      </el-form>
    </ReDialog>
  </div>
</template>

<style scoped>
.sw-soft-filters {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: nowrap;
  overflow-x: auto;
  padding: 8px 4px;
}
.sw-soft-filters__keyword { flex: 1 1 220px; min-width: 160px; }
.sw-soft-filters__select { flex: 0 0 150px; width: 150px; }
.sw-soft-filters > .re-button__tip-wrap,
.sw-soft-filters > button { flex: 0 0 auto; }
.sw-soft-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 12px;
  padding: 4px;
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  align-content: start;
}
.sw-soft-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px;
  border: 1px solid var(--el-border-color);
  border-radius: var(--el-border-radius-base);
  background: var(--el-bg-color);
}
.sw-soft-card__head { display: flex; align-items: flex-start; gap: 10px; justify-content: space-between; }
.sw-soft-card__title { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.sw-soft-card__title b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sw-soft-card__meta { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-size: 12px; color: var(--el-text-color-secondary); }
.sw-soft-card__meta b { color: var(--el-text-color-primary); }
.sw-soft-card__tags { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-height: 22px; }
.sw-soft-card__actions { display: flex; align-items: center; gap: 6px; justify-content: flex-end; margin-top: auto; }
.sw-soft-card--skeleton { gap: 10px; }
.sw-skeleton-line { height: 12px; border-radius: 6px; background: var(--el-fill-color-light); animation: sw-skeleton-pulse 1.4s ease-in-out infinite; }
.sw-skeleton-line--w60 { width: 60%; }
.sw-skeleton-line--w80 { width: 80%; }
@keyframes sw-skeleton-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.45; } }
@media (prefers-reduced-motion: reduce) { .sw-skeleton-line { animation: none; } }
</style>
<style src="../styles/software.css"></style>
<style src="@repo/theme/styles/data-workspace.css"></style>
