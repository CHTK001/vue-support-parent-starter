<script setup lang="ts">
/**
 * 软件管理（@pages/software 叶子 /software/catalog）
 *
 * <p>列表使用 ReTable 的 view 布局（用户 2026-12-12 定版）：过滤条件走 ReTable 自带
 * ReSearch（`:search` + `v-model:search-model`），不再手写过滤栏；每行展示提供商图标、
 * 名称、平台/架构、最新版本、版本数与「可升级 / 已备份 / 未检查」角标，行内保留
 * 查看版本、检查更新、下载最新、编辑、删除。</p>
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from "vue";
import { isAdmin, message } from "@repo/core";
import ReTable from "@repo/ui/re-table";
import ReButton from "@repo/ui/re-button";
import ReDialog from "@repo/ui/re-dialog";
import ReSegmented from "@repo/ui/re-segmented";
import ReInput from "@repo/ui/re-input";
import ReTag from "@repo/ui/re-tag";
import { ReFormItem } from "@repo/ui/re-kit";
import type { RePageResult, ReTableColumn, ReTableLoader, ReTableSearchConfig } from "@repo/ui/re-table";
import { useSoftwareEvents } from "../api/softwareEvents";
import {
  checkSoftware,
  checkSoftwaresBatch,
  deleteSoftware,
  deleteVersionFile,
  deleteVersionFilesBatch,
  deleteVersion,
  deleteVersionsBatch,
  downloadLatestSoftware,
  downloadVersions,
  loadProviderLogo,
  pageSoftwares,
  scanAllDirectories,
  softwareArchitectures,
  softwarePlatforms,
  softwareTags,
  softwareVersions,
  updateSoftware,
} from "../api/softwareApi";
import { architectureText, displayName, formatBytes, platformText, splitTags } from "../utils/display";
import { tileColor } from "../utils/tile";
import type { SwSoftware, SwVersion } from "../types/software";

defineOptions({ name: "SoftwareCatalogView" });

const canManage = computed(() => isAdmin());

const tableRef = ref<{ reload: () => void; clearSelection?: () => void }>();
const scanning = ref(false);
const searchModel = ref<Record<string, unknown>>({ keyword: "", platform: "", architecture: "", tag: "" });

const platformOptions = ref<string[]>([]);
const architectureOptions = ref<string[]>([]);
const tagOptions = ref<string[]>([]);

const busy = ref<Record<number, boolean>>({});
const softwareSelection = ref<SwSoftware[]>([]);
const batchChecking = ref(false);

const searchConfig = computed<ReTableSearchConfig>(() => ({
  title: "筛选软件",
  filters: [
    { key: "keyword", label: "关键词", type: "input", placeholder: "软件名称" },
    {
      key: "platform",
      label: "平台",
      type: "select",
      placeholder: "全部平台",
      options: platformOptions.value.map((v) => ({ label: platformText(v), value: v })),
    },
    {
      key: "architecture",
      label: "架构",
      type: "select",
      placeholder: "全部架构",
      options: architectureOptions.value.map((v) => ({ label: architectureText(v), value: v })),
    },
    {
      key: "tag",
      label: "标签",
      type: "select",
      placeholder: "全部标签",
      options: tagOptions.value.map((v) => ({ label: v, value: v })),
    },
  ],
}));

const columns: ReTableColumn[] = [
  { prop: "name", label: "软件" },
  { prop: "latestVersion", label: "最新版本", width: 140 },
];

const loader: ReTableLoader<SwSoftware> = async ({ page, pageSize, params }) => {
  const data = await pageSoftwares({
    pageNum: page,
    pageSize,
    keyword: (params.keyword as string) || undefined,
    platform: (params.platform as string) || undefined,
    architecture: (params.architecture as string) || undefined,
    tag: (params.tag as string) || undefined,
  });
  return { total: data.total ?? 0, data: data.data ?? [] } as RePageResult<SwSoftware>;
};

/* ==================== 图标 ==================== */

const logos = reactive<Record<number, string>>({});
const logoFailed = reactive<Record<number, boolean>>({});
const logoPending = new Set<number>();

async function ensureLogo(row: SwSoftware) {
  const providerId = row.providerId;
  if (!providerId || logos[providerId] || logoFailed[providerId] || logoPending.has(providerId)) {
    return;
  }
  logoPending.add(providerId);
  const url = await loadProviderLogo(providerId);
  logoPending.delete(providerId);
  if (url) {
    const old = logos[providerId];
    if (old) URL.revokeObjectURL(old);
    logos[providerId] = url;
  } else {
    logoFailed[providerId] = true;
  }
}

function logoOf(row: SwSoftware): string | undefined {
  const id = row.providerId;
  return id ? logos[id] : undefined;
}

onBeforeUnmount(() => {
  for (const url of Object.values(logos)) URL.revokeObjectURL(url);
});

/* ==================== 角标 ==================== */

type Badge = { text: string; type: "success" | "warning" | "info" };

/**
 * 卡片角标：未检查 / 已备份 / 可升级 / 待备份。
 *
 * <p>口径（用户定版）：`latestVersion` 未完整落盘为「可升级」，已完整落盘为「已备份」。
 * 这里在同一口径内再分一层——**从来没有落过任何版本**（`fileCount=0`）时显示「待备份」，
 * 因为「升级」的前提是手里有旧版本，否则用户会以为直接点一下就能从更老版本升上来。</p>
 */
function badgeOf(row: SwSoftware): Badge {
  if (!row.latestVersion) {
    return { text: "未检查", type: "info" };
  }
  if (row.latestDownloaded) {
    return { text: "已备份", type: "success" };
  }
  return (row.fileCount ?? 0) > 0 ? { text: "可升级", type: "warning" } : { text: "待备份", type: "info" };
}

/** 角标的悬停说明：只解释角标含义，不重复卡片上已显示的版本号与版本数。 */
function badgeHint(row: SwSoftware): string {
  if (!row.latestVersion) return "尚未检查过该软件的更新";
  if (row.latestDownloaded) return "最新版本已下载并落盘，摘要校验状态见「查看版本」";
  return (row.fileCount ?? 0) > 0
    ? "已有历史版本在库，最新版本尚未落盘"
    : "最新版本尚未落盘，且软件目录里还没有该软件的任何版本";
}

/* ==================== 版本列表 ==================== */

const versionsVisible = ref(false);
const versionsLoading = ref(false);
const versions = ref<SwVersion[]>([]);
const versionsOf = ref<SwSoftware | null>(null);
const versionFilter = ref<"" | "downloaded" | "pending">("");
const versionSelection = ref<SwVersion[]>([]);
const versionBusy = ref(false);
const versionTableRef = ref<{ clearAllSelection?: () => void }>();

const visibleVersions = computed(() => {
  if (versionFilter.value === "downloaded") return versions.value.filter((v) => v.downloaded === 1);
  if (versionFilter.value === "pending") return versions.value.filter((v) => v.downloaded !== 1);
  return versions.value;
});

/** ReTable 统一宽类型入口（与原 el-table 同一份版本数据，不做分页截断） */
const visibleVersionRows = computed(() => visibleVersions.value as unknown as Array<Record<string, unknown>>);

/** 版本视图字段（卡片内容由 #view 插槽接管，这里只保留字段标题元数据） */
const versionColumns: ReTableColumn[] = [
  { prop: "version", label: "版本" },
  { prop: "fileName", label: "文件" },
  { prop: "sizeBytes", label: "大小" },
  { prop: "sha256", label: "SHA256" },
  { prop: "downloaded", label: "已下载" },
  { prop: "publishedAt", label: "发布时间" },
];

function shortSha(sha?: string): string {
  const value = (sha ?? "").trim();
  if (!value) return "未校验";
  return value.length > 18 ? `${value.slice(0, 18)}…` : value;
}

function versionIntegrity(row: SwVersion): { text: string; type: "success" | "info" | "warning" } {
  if (row.downloaded !== 1) return { text: "未下载", type: "info" };
  const sha = (row.sha256 ?? "").trim();
  return sha ? { text: "完整", type: "success" } : { text: "待校验", type: "warning" };
}

async function openVersions(row: SwSoftware) {
  versionsOf.value = row;
  versions.value = [];
  versionFilter.value = "";
  versionSelection.value = [];
  versionsVisible.value = true;
  versionsLoading.value = true;
  try {
    versions.value = await softwareVersions(row.id);
  } catch (e) {
    message.error((e as Error)?.message ?? "版本列表加载失败");
  } finally {
    versionsLoading.value = false;
    await nextTick();
    versionTableRef.value?.clearAllSelection?.();
  }
}

async function refreshVersions() {
  if (!versionsOf.value) return;
  versionsLoading.value = true;
  try {
    versions.value = await softwareVersions(versionsOf.value.id);
    versionSelection.value = [];
    await nextTick();
    versionTableRef.value?.clearAllSelection?.();
  } catch (e) {
    message.error((e as Error)?.message ?? "版本列表加载失败");
  } finally {
    versionsLoading.value = false;
  }
}

async function batchDownloadVersions() {
  const ids = versionSelection.value.map((v) => v.id);
  if (!ids.length) return;
  versionBusy.value = true;
  try {
    const job = await downloadVersions(ids);
    message.success(`已提交批量下载任务：${job.title || `${ids.length} 个版本`}`);
    versionsVisible.value = false;
    tableRef.value?.reload();
  } catch (e) {
    message.error((e as Error)?.message ?? "批量下载提交失败");
  } finally {
    versionBusy.value = false;
  }
}

async function batchDeleteVersionFiles() {
  const ids = versionSelection.value.map((v) => v.id);
  if (!ids.length) return;
  const ok = await message
    .confirm(`确认删除已选中 ${ids.length} 个版本的落盘文件？版本记录保留，状态将变回未下载。`, "批量删文件")
    .then(() => true, () => false);
  if (!ok) return;
  versionBusy.value = true;
  try {
    const affected = await deleteVersionFilesBatch(ids);
    message.success(`已清理 ${affected} 个文件`);
    await refreshVersions();
    tableRef.value?.reload();
  } catch (e) {
    message.error((e as Error)?.message ?? "批量删文件失败");
  } finally {
    versionBusy.value = false;
  }
}

async function batchDeleteVersions() {
  const ids = versionSelection.value.map((v) => v.id);
  if (!ids.length) return;
  const ok = await message
    .confirm(`确认删除已选中 ${ids.length} 个版本记录？不可恢复（落盘文件不受影响）。`, "批量删记录")
    .then(() => true, () => false);
  if (!ok) return;
  versionBusy.value = true;
  try {
    const affected = await deleteVersionsBatch(ids);
    message.success(`已删除 ${affected} 条版本记录`);
    await refreshVersions();
    tableRef.value?.reload();
  } catch (e) {
    message.error((e as Error)?.message ?? "批量删记录失败");
  } finally {
    versionBusy.value = false;
  }
}

async function removeVersionFile(row: SwVersion) {
  const ok = await message
    .confirm(`确认删除版本 ${row.version} 的落盘文件？版本记录保留。`, "删除文件")
    .then(() => true, () => false);
  if (!ok) return;
  versionBusy.value = true;
  try {
    await deleteVersionFile(row.id);
    message.success("已删除文件");
    await refreshVersions();
    tableRef.value?.reload();
  } catch (e) {
    message.error((e as Error)?.message ?? "删除文件失败");
  } finally {
    versionBusy.value = false;
  }
}

async function removeVersion(row: SwVersion) {
  const ok = await message
    .confirm(`确认删除版本 ${row.version} 记录？不可恢复。`, "删除版本")
    .then(() => true, () => false);
  if (!ok) return;
  versionBusy.value = true;
  try {
    await deleteVersion(row.id);
    message.success("已删除版本记录");
    await refreshVersions();
    tableRef.value?.reload();
  } catch (e) {
    message.error((e as Error)?.message ?? "删除版本失败");
  } finally {
    versionBusy.value = false;
  }
}

async function downloadOneVersion(row: SwVersion) {
  versionBusy.value = true;
  try {
    const job = await downloadVersions([row.id]);
    message.success(`已提交下载任务：${job.title || row.version}`);
    versionsVisible.value = false;
    tableRef.value?.reload();
  } catch (e) {
    message.error((e as Error)?.message ?? "下载提交失败");
  } finally {
    versionBusy.value = false;
  }
}

/* ==================== 行内动作 ==================== */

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

/** view 布局的通用多选：勾选真相在 ReTable（跨页保留），这里只接它的结果。 */
function onSoftwareSelectionChange(rows: Record<string, unknown>[]) {
  softwareSelection.value = rows as unknown as SwSoftware[];
}

async function batchCheck() {
  const ids = softwareSelection.value.map((row) => row.id).filter((id) => Number.isFinite(id));
  if (!ids.length || batchChecking.value) return;
  batchChecking.value = true;
  try {
    const job = await checkSoftwaresBatch(ids, false);
    message.success(`已提交批量检查任务：${job.title || `${ids.length} 个软件`}`);
    // 提交后清空勾选：不清会留下「已勾但已提交过」的假待办（ReTable 是勾选真相，必须由它清）。
    tableRef.value?.clearSelection?.();
    softwareSelection.value = [];
  } catch (e) {
    message.error((e as Error)?.message ?? "批量检查提交失败");
  } finally {
    batchChecking.value = false;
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
  const ok = await message
    .confirm(`确认删除软件「${displayName(row.displayName || row.name, "未命名")}」及其版本记录？不可恢复。`, "删除软件")
    .then(() => true, () => false);
  if (!ok) return;
  busy.value[row.id] = true;
  try {
    await deleteSoftware(row.id);
    message.success("已删除");
    tableRef.value?.reload();
  } catch (e) {
    message.error((e as Error)?.message ?? "删除失败");
  } finally {
    busy.value[row.id] = false;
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
    tableRef.value?.reload();
  } catch (e) {
    message.error((e as Error)?.message ?? "保存失败");
  }
}

/* ==================== 事件与初始化 ==================== */

useSoftwareEvents({
  onCatalog: () => tableRef.value?.reload(),
  onJob: () => tableRef.value?.reload(),
});

function onSearchReset() {
  searchModel.value = { keyword: "", platform: "", architecture: "", tag: "" };
  tableRef.value?.reload();
}

async function loadFacets() {
  const [platforms, architectures, tags] = await Promise.allSettled([softwarePlatforms(), softwareArchitectures(), softwareTags()]);
  platformOptions.value = platforms.status === "fulfilled" ? platforms.value : [];
  architectureOptions.value = architectures.status === "fulfilled" ? architectures.value : [];
  tagOptions.value = tags.status === "fulfilled" ? tags.value : [];
}

onMounted(() => {
  void loadFacets();
});
</script>

<template>
  <div class="sw-page data-workspace data-console">
    <ReTable
      ref="tableRef"
      :columns="columns"
      :loader="loader"
      row-key="id"
      table-id="sw-softwares"
      layout="view"
      :layout-table="{ fill: true }"
      :layout-view="{ minHeight: 96, gap: 10 }"
      :config="{ selection: { enable: canManage } }"
      v-model:search-model="searchModel"
      :search="searchConfig"
      :search-collapsible="false"
      :page-sizes="[12, 24, 48]"
      empty-text="暂无软件：先在「配置管理」添加目录并扫描，或在「提供商管理」检查更新。"
      @search-reset="onSearchReset"
      @selection-change="onSoftwareSelectionChange"
    >
      <template #toolbar>
        <div class="sw-soft-toolbar">
          <ReButton size="small" icon="Refresh" tip="刷新" show-text @click="tableRef?.reload()">刷新</ReButton>
          <ReButton v-if="canManage" size="small" icon="Aim" tip="扫描全部已启用目录" show-text :loading="scanning" @click="scanAll">扫描全部</ReButton>
          <ReButton v-if="canManage" size="small" type="primary" icon="Search" tip="批量检查选中的软件" show-text :loading="batchChecking" :disabled="!softwareSelection.length" @click="batchCheck">批量检查{{ softwareSelection.length ? `（${softwareSelection.length}）` : "" }}</ReButton>
        </div>
      </template>

      <template #view="{ row }">
        <div class="sw-soft-item" @vue:mounted="ensureLogo(row as unknown as SwSoftware)">
          <span class="sw-soft-item__logo" aria-hidden="true">
            <img
              v-if="logoOf(row as unknown as SwSoftware)"
              class="sw-soft-item__logo-img"
              :src="logoOf(row as unknown as SwSoftware)"
              alt=""
            />
            <span
              v-else
              class="sw-soft-item__monogram"
              :style="{ background: tileColor((row as unknown as SwSoftware).name || '') }"
            >{{ displayName((row as unknown as SwSoftware).name, '?').slice(0, 1).toUpperCase() }}</span>
          </span>
          <div class="sw-soft-item__main">
            <div class="sw-soft-item__title">
              <b>{{ displayName((row as unknown as SwSoftware).displayName || (row as unknown as SwSoftware).name, "软件信息不可用") }}</b>
              <ReTag :type="badgeOf(row as unknown as SwSoftware).type" size="small" :title="badgeHint(row as unknown as SwSoftware)">{{ badgeOf(row as unknown as SwSoftware).text }}</ReTag>
              <ReTag size="small" :type="(row as unknown as SwSoftware).status === 1 ? 'success' : 'info'">
                {{ (row as unknown as SwSoftware).status === 1 ? "启用" : "停用" }}
              </ReTag>
            </div>
            <div class="sw-soft-item__meta">
              <span>{{ platformText((row as unknown as SwSoftware).platform) }} · {{ architectureText((row as unknown as SwSoftware).architecture) }}</span>
              <span>最新版本 <b>{{ displayName((row as unknown as SwSoftware).latestVersion, "—") }}</b></span>
              <span>版本数 {{ (row as unknown as SwSoftware).fileCount ?? 0 }}</span>
            </div>
            <div class="sw-soft-item__tags">
              <ReTag v-for="t in splitTags((row as unknown as SwSoftware).tags)" :key="t" size="small" type="info">{{ t }}</ReTag>
              <span v-if="!splitTags((row as unknown as SwSoftware).tags).length" class="sw-dim">—</span>
            </div>
          </div>
          <div class="sw-soft-item__actions">
            <ReButton layout="square" size="small" icon="Tickets" tip="查看版本" @click="openVersions(row as unknown as SwSoftware)" />
            <ReButton v-if="canManage" layout="square" size="small" icon="Search" tip="检查更新" :disabled="busy[(row as unknown as SwSoftware).id]" @click="check(row as unknown as SwSoftware)" />
            <ReButton
              v-if="canManage"
              layout="square"
              size="small"
              type="primary"
              icon="Download"
              tip="下载最新版本"
              :disabled="busy[(row as unknown as SwSoftware).id] || !(row as unknown as SwSoftware).latestVersion || (row as unknown as SwSoftware).latestDownloaded === true"
              @click="downloadLatest(row as unknown as SwSoftware)"
            />
            <ReButton v-if="canManage" layout="square" size="small" icon="Edit" tip="编辑" @click="openEdit(row as unknown as SwSoftware)" />
            <ReButton v-if="canManage" layout="square" size="small" type="danger" icon="Delete" tip="删除" :disabled="busy[(row as unknown as SwSoftware).id]" @click="remove(row as unknown as SwSoftware)" />
          </div>
        </div>
      </template>
    </ReTable>

    <ReDialog v-model="versionsVisible" :title="`${displayName(versionsOf?.displayName || versionsOf?.name, '软件')} · 版本`" width="1080" footer-hidden>
      <div class="sw-versions-head">
        <div class="sw-versions-filters">
          <ReSegmented v-model="versionFilter" :options="[{ label: '全部', value: '' }, { label: '已下载', value: 'downloaded' }, { label: '未下载', value: 'pending' }]" size="small" />
          <span class="sw-dim">共 {{ versions.length }} 个版本，已选 {{ versionSelection.length }} 个</span>
        </div>
        <div v-if="canManage" class="sw-versions-batch">
          <ReButton size="small" icon="Download" tip="批量下载已选版本" show-text :disabled="!versionSelection.length || versionBusy" @click="batchDownloadVersions">批量下载{{ versionSelection.length ? `（${versionSelection.length}）` : "" }}</ReButton>
          <ReButton size="small" type="warning" icon="Delete" tip="批量删除已选版本落盘文件" show-text :disabled="!versionSelection.length || versionBusy" @click="batchDeleteVersionFiles">删文件{{ versionSelection.length ? `（${versionSelection.length}）` : "" }}</ReButton>
          <ReButton size="small" type="danger" icon="Delete" tip="批量删除已选版本记录" show-text :disabled="!versionSelection.length || versionBusy" @click="batchDeleteVersions">删记录{{ versionSelection.length ? `（${versionSelection.length}）` : "" }}</ReButton>
        </div>
      </div>
      <div v-if="versionsLoading" class="sw-empty">正在加载版本…</div>
      <div v-else-if="!visibleVersions.length" class="sw-empty">{{ versions.length ? "当前筛选下暂无版本。" : "该软件暂无版本记录。" }}</div>
      <div v-else class="sw-versions-body">
        <ReTable
          ref="versionTableRef"
          :data="visibleVersionRows"
          :columns="versionColumns"
          layout="view"
          :layout-view="{ minHeight: 64, gap: 8, showIndex: false, hoverable: false }"
          :layout-table="{ fill: true }"
          :pagination="false"
          :toolbar="false"
          :config="{ selection: { enable: canManage } }"
          row-key="id"
          table-id="sw-software-versions"
          empty-text="暂无版本"
          @selection-change="versionSelection = $event as unknown as SwVersion[]"
        >
          <template #view="{ row }">
            <div class="sw-version-item">
              <div class="sw-version-item__main">
                <div class="sw-version-item__title">
                  <b :title="(row as unknown as SwVersion).version">{{ displayName((row as unknown as SwVersion).version, "版本不可用") }}</b>
                  <ReTag size="small" :type="versionIntegrity(row as unknown as SwVersion).type">{{ versionIntegrity(row as unknown as SwVersion).text }}</ReTag>
                </div>
                <div class="sw-version-item__meta">
                  <span class="sw-version-item__file" :title="(row as unknown as SwVersion).fileName">文件 <b>{{ displayName((row as unknown as SwVersion).fileName, "文件名不可用") }}</b></span>
                  <span>大小 <b>{{ formatBytes((row as unknown as SwVersion).sizeBytes) }}</b></span>
                  <span :title="(row as unknown as SwVersion).sha256 || ''">SHA256 <b>{{ shortSha((row as unknown as SwVersion).sha256) }}</b></span>
                  <span>发布时间 <b>{{ displayName((row as unknown as SwVersion).publishedAt, "—") }}</b></span>
                </div>
              </div>
              <div v-if="canManage" class="sw-versions-ops">
                <ReButton v-if="(row as unknown as SwVersion).downloaded !== 1" layout="square" size="small" type="primary" icon="Download" tip="下载此版本" :disabled="versionBusy" @click="downloadOneVersion(row as unknown as SwVersion)" />
                <ReButton v-if="(row as unknown as SwVersion).downloaded === 1" layout="square" size="small" type="warning" icon="Delete" tip="删除落盘文件" :disabled="versionBusy" @click="removeVersionFile(row as unknown as SwVersion)" />
                <ReButton layout="square" size="small" type="danger" icon="Delete" tip="删除版本记录" :disabled="versionBusy" @click="removeVersion(row as unknown as SwVersion)" />
              </div>
            </div>
          </template>
        </ReTable>
      </div>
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
.sw-soft-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  justify-content: flex-end;
}
.sw-batch-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.sw-soft-item {
  display: flex;
  align-items: center;
  gap: 14px;
  min-height: 72px;
}
.sw-soft-item__logo {
  flex: 0 0 44px;
  width: 44px;
  height: 44px;
  border-radius: 10px;
  overflow: hidden;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--el-fill-color-light);
}
.sw-soft-item__logo-img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.sw-soft-item__monogram {
  width: 100%;
  height: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--el-color-white);
  font-weight: 600;
  font-size: 18px;
}
.sw-soft-item__main {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.sw-soft-item__title {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.sw-soft-item__title b {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 15px;
}
.sw-soft-item__meta {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.sw-soft-item__meta b {
  color: var(--el-text-color-primary);
}
.sw-soft-item__tags {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  min-height: 20px;
}
.sw-soft-item__actions {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 6px;
}
.sw-versions-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 10px;
}
.sw-versions-filters {
  display: flex;
  align-items: center;
  gap: 10px;
}
.sw-versions-batch {
  display: flex;
  align-items: center;
  gap: 8px;
  justify-content: flex-end;
  margin-left: auto;
}
.sw-versions-ops {
  display: flex;
  align-items: center;
  gap: 6px;
  justify-content: flex-end;
}
.sw-versions-body {
  height: 420px;
}
.sw-versions-body :deep(.re-table__view-list) {
  gap: 8px;
}
.sw-versions-body :deep(.re-table__view-list > div) {
  flex: 0 0 auto;
}
.sw-version-item {
  display: flex;
  align-items: center;
  gap: 14px;
  min-height: 56px;
}
.sw-version-item__main {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.sw-version-item__title {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.sw-version-item__title b {
  font-size: 14px;
  color: var(--el-text-color-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sw-version-item__meta {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.sw-version-item__meta b {
  color: var(--el-text-color-primary);
  font-weight: 500;
}
.sw-version-item__file {
  max-width: 320px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
<style src="../styles/software.css"></style>
