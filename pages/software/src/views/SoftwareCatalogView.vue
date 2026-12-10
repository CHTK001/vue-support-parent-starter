<script setup lang="ts">
/**
 * 软件清单（@pages/software 叶子 /software/catalog）
 *
 * <p>展示扫描后收录的软件：名称、平台、架构、标签、最新版本与版本数。
 * 支持按平台 / 架构 / 标签检索，查看版本列表（真实 `/softwares/{id}/versions`）、
 * 编辑名称与备注、提交更新检查与删除。数据为空时按真实空态展示。</p>
 */
import { computed, nextTick, onMounted, reactive, ref } from "vue";
import { isAdmin, message } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReErrorState from "@repo/ui/re-error-state";
import ReDialog from "@repo/ui/re-dialog";
import ReInput from "@repo/ui/re-input";
import ReSegmented from "@repo/ui/re-segmented";
import ReTable from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import { ReFormItem } from "@repo/ui/re-kit";
import type { RePageResult, ReTableColumn, ReTableLoader, ReTableSearchConfig } from "@repo/ui/re-table";
import { useSoftwareEvents } from "../api/softwareEvents";
import {
  checkSoftware,
  deleteSoftware,
  pageSoftwares,
  scanAllDirectories,
  softwareArchitectures,
  softwarePlatforms,
  softwareTags,
  softwareVersions,
  updateSoftware,
} from "../api/softwareApi";
import { displayName, formatBytes, splitTags } from "../utils/display";
import type { SwSoftware, SwVersion } from "../types/software";

defineOptions({ name: "SoftwareCatalogView" });

const canManage = computed(() => isAdmin());

const tableRef = ref<{ reload: () => void; goto: (page?: number, size?: number) => void }>();
const loadError = ref("");
const bootstrapped = ref(false);
const busy = ref<Record<number, boolean>>({});

const platformOptions = ref<string[]>([]);
const architectureOptions = ref<string[]>([]);
const tagOptions = ref<string[]>([]);

const searchModel = ref<Record<string, unknown>>({ platform: "", architecture: "", tag: "" });
const SEARCH = computed<ReTableSearchConfig>(() => ({
  title: "筛选软件",
  filters: [
    { key: "platform", label: "平台", type: "select", options: [{ label: "全部平台", value: "" }, ...platformOptions.value.map((v) => ({ label: v, value: v }))] },
    { key: "architecture", label: "架构", type: "select", options: [{ label: "全部架构", value: "" }, ...architectureOptions.value.map((v) => ({ label: v, value: v }))] },
    { key: "tag", label: "标签", type: "select", options: [{ label: "全部标签", value: "" }, ...tagOptions.value.map((v) => ({ label: v, value: v }))] },
  ],
}));

const columns = computed<ReTableColumn[]>(() => [
  { prop: "displayName", label: "软件", minWidth: 180, slot: "col-name" },
  { prop: "platform", label: "平台", width: 110, slot: "col-platform" },
  { prop: "architecture", label: "架构", width: 100, slot: "col-arch" },
  { prop: "tags", label: "标签", minWidth: 160, slot: "col-tags" },
  { prop: "latestVersion", label: "最新版本", width: 140, slot: "col-latest" },
  { prop: "fileCount", label: "版本数", width: 100, slot: "col-count" },
  { prop: "status", label: "状态", width: 90, slot: "col-status" },
  { prop: "actions", label: "操作", width: 200, fixed: "right", slot: "col-actions" },
]);

const loader: ReTableLoader = async ({ page, pageSize, params }): Promise<RePageResult> => {
  try {
    const data = await pageSoftwares({
      platform: (params.platform as string) || undefined,
      architecture: (params.architecture as string) || undefined,
      tag: (params.tag as string) || undefined,
      pageNum: page,
      pageSize,
    });
    loadError.value = "";
    bootstrapped.value = true;
    return { records: (data.data ?? []) as unknown as Record<string, unknown>[], total: data.total ?? 0 };
  } catch (e) {
    loadError.value = (e as Error)?.message ?? "网络异常或服务暂不可用";
    bootstrapped.value = true;
    throw e;
  }
};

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
    tableRef.value?.reload();
  } catch (e) {
    message.error((e as Error)?.message ?? "保存失败");
  }
}

/* ==================== 检查 / 删除 ==================== */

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

async function remove(row: SwSoftware) {
  const ok = await message.confirm(`确认删除软件「${displayName(row.displayName || row.name, "未命名")}」及其版本记录？不可恢复。`, "删除软件").then(() => true, () => false);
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

useSoftwareEvents({
  onCatalog: () => tableRef.value?.reload(),
});

/* ==================== 扫描（目录配置在「配置管理」） ==================== */

const scanning = ref(false);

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

/**
 * 重置筛选：ReSearch 已清空 v-model，这里回到第 1 页并强制重查。
 * <p>与其它业务页同口径（ReTable 的 search-reset 不做自动取数，由页面决定）。</p>
 * <p>必须先等 v-model 落定再取数，否则 loader 仍读到上一轮筛选条件。</p>
 */
async function onSearchReset(): Promise<void> {
  searchModel.value = { platform: "", architecture: "", tag: "" };
  await nextTick();
  tableRef.value?.goto(1);
}

onMounted(() => {
  // 首载态交给 loader 的 finally 置位，避免「正在加载」与真实空态同时出现
  void loadFacets();
});
</script>

<template>
  <div class="sw-page data-workspace data-console">
    <div class="workspace-tools">
      <span class="workspace-tools__subject">软件管理<small>目录里扫描到的软件、版本与检查更新</small></span>
      <div class="workspace-tools__actions">
        <ReButton size="small" icon="Refresh" tip="刷新" show-text @click="tableRef?.reload()">刷新</ReButton>
        <ReButton v-if="canManage" size="small" icon="Aim" tip="扫描全部已启用目录" show-text :loading="scanning" @click="scanAll">扫描全部</ReButton>
      </div>
    </div>

    <ReTable
      ref="tableRef"
      :columns="columns"
      :loader="loader"
      row-key="id"
      table-id="sw-catalog"
      :layout-table="{ fill: true }"
      :config="{ selection: { enable: false } }"
      v-model:search-model="searchModel"
      :search="SEARCH"
      :search-collapsible="false"
      :page-sizes="[20, 50, 100]"
      empty-text="暂无软件，先在「配置管理」添加软件目录，再点「扫描全部」"
      @search-reset="onSearchReset"
      stripe
    >
      <template #empty>
        <div v-if="bootstrapped" class="sw-empty">暂无软件，先在「配置管理」添加软件目录，再点「扫描全部」</div>
      </template>
      <template #col-name="{ row }">
        <span>{{ displayName((row as SwSoftware).displayName || (row as SwSoftware).name, "软件信息不可用") }}</span>
      </template>
      <template #col-platform="{ row }">
        <span>{{ displayName((row as SwSoftware).platform, "—") }}</span>
      </template>
      <template #col-arch="{ row }">
        <span>{{ displayName((row as SwSoftware).architecture, "—") }}</span>
      </template>
      <template #col-tags="{ row }">
        <div class="sw-tags">
          <ReTag v-for="tag in splitTags((row as SwSoftware).tags)" :key="tag" size="small" type="info">{{ tag }}</ReTag>
          <span v-if="!splitTags((row as SwSoftware).tags).length" class="sw-dim">—</span>
        </div>
      </template>
      <template #col-latest="{ row }">
        <span>{{ displayName((row as SwSoftware).latestVersion, "—") }}</span>
      </template>
      <template #col-count="{ row }">
        <span>{{ (row as SwSoftware).fileCount ?? "—" }}</span>
      </template>
      <template #col-status="{ row }">
        <ReTag size="small" :type="(row as SwSoftware).status === 1 ? 'success' : 'info'">{{ (row as SwSoftware).status === 1 ? "启用" : "停用" }}</ReTag>
      </template>
      <template #col-actions="{ row }">
        <div class="sw-actions">
          <ReButton layout="square" size="small" icon="Tickets" tip="查看版本" @click="openVersions(row as SwSoftware)" />
          <ReButton v-if="canManage" layout="square" size="small" icon="Search" tip="检查更新" :disabled="busy[(row as SwSoftware).id]" @click="check(row as SwSoftware)" />
          <ReButton v-if="canManage" layout="square" size="small" icon="Edit" tip="编辑" @click="openEdit(row as SwSoftware)" />
          <ReButton v-if="canManage" layout="square" size="small" type="danger" icon="Delete" tip="删除" :disabled="busy[(row as SwSoftware).id]" @click="remove(row as SwSoftware)" />
        </div>
      </template>
    </ReTable>

    <ReErrorState v-if="bootstrapped && loadError" class="sw-empty" type="server" :description="`软件清单不可用：${loadError}`" retry-text="重试" @retry="tableRef?.reload()" />

    <!-- 版本列表 -->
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

    <!-- 编辑 -->
    <ReDialog v-model="editVisible" title="编辑软件" width="520" :footer-hidden="false" confirm-text="保存" cancel-text="取消" @ok="saveEdit" @cancel="editVisible = false">
      <el-form :model="editForm" label-width="90px">
        <ReFormItem label="显示名"><ReInput v-model="editForm.displayName" placeholder="面向用户的软件名" /></ReFormItem>
        <ReFormItem label="备注"><ReInput v-model="editForm.note" placeholder="可选说明" /></ReFormItem>
        <ReFormItem label="状态">
          <ReSegmented
            :model-value="String(editForm.status)"
            :options="[{ label: '启用', value: '1' }, { label: '停用', value: '0' }]"
            @update:model-value="(v: string | number | boolean) => (editForm.status = String(v) === '0' ? 0 : 1)"
          />
        </ReFormItem>
      </el-form>
    </ReDialog>
  </div>
</template>

<style scoped>
.sw-tags { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
</style>
<style src="../styles/software.css"></style>
<style src="@repo/theme/styles/data-workspace.css"></style>
