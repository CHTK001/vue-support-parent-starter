<template>
  <div class="up-page">
    <!-- 统计条：四项检索指标（替代顶部渐变缎带） -->
    <div class="up-stat-row">
      <div class="up-stat">
        <span class="up-stat-value">{{ results.length }}</span>
        <span class="up-stat-label">命中结果</span>
      </div>
      <div class="up-stat is-run">
        <span class="up-stat-value">{{ updCount }}</span>
        <span class="up-stat-label">有新版本</span>
      </div>
      <div class="up-stat is-ok">
        <span class="up-stat-value">{{ latestCount }}</span>
        <span class="up-stat-label">已是最新</span>
      </div>
      <div class="up-stat">
        <span class="up-stat-value">{{ localCount }}</span>
        <span class="up-stat-label">本地已有版本</span>
      </div>
    </div>

    <!-- 工具栏：ReSearch（检索关键字，回车 / 搜索键触发）+ 清空结果放 title-extra -->
    <ReSearch
      v-model="searchModel"
      :filters="searchFilters"
      title="软件检索"
      @search="doSearch"
      @reset="clearResults"
    >
      <template #title-extra>
        <el-button @click="clearResults">清空结果</el-button>
      </template>
      <template #footer>
        <span class="up-msg" :class="searchCls">{{ searchMsg }}</span>
      </template>
    </ReSearch>

    <!-- 数据卡：检索结果，操作列 square 按钮常显（版本目录 / 下载最新） -->
    <el-card shadow="never" class="up-data-card">
      <div class="up-table-wrap">
        <ReTable
          :data="resultRows"
          :columns="resultColumns"
          :loading="searching"
          :settings="{ border: false }"
          :config="{ pagination: { enable: false }, toolbar: { enable: false }, selection: { enable: false } }"
          empty-text="未命中。可先到「提供商配置」页添加配置，或直接下载（自动联网解析）。"
          :layout-table="{ fill: true }"
          table-id="update-search"
        >
          <template #col-name="{ row }">
            <span class="up-name">{{ asEntry(row).name }}</span>
          </template>
          <template #col-status="{ row }">
            <span class="up-st">
              <i class="up-dot" :class="statusDot(asEntry(row).status)" />
              {{ statusText(asEntry(row).status) }}
            </span>
          </template>
          <template #col-site="{ row }">
            <a v-if="siteOf(asEntry(row)) !== '-'" class="up-link" :href="siteOf(asEntry(row))" target="_blank" rel="noopener">{{ siteOf(asEntry(row)) }}</a>
            <span v-else>-</span>
          </template>
          <template #col-ops="{ row }">
            <div class="up-ops">
              <ReButton
                layout="square"
                icon="View"
                type="default"
                tip="版本目录"
                @click="showVersions(asEntry(row).name)"
              />
              <ReButton
                layout="square"
                icon="Download"
                type="primary"
                tip="下载最新"
                :loading="isDownloading(asEntry(row).name)"
                @click="downloadLatest(asEntry(row).name)"
              />
            </div>
          </template>
        </ReTable>
      </div>
    </el-card>

    <!-- 版本目录弹窗：列出全部可选版本（新→旧），选择后下载 / 演练 -->
    <el-dialog v-model="verVisible" :title="'版本目录：' + currentSoftware" width="760px" top="6vh">
      <div class="up-sub">npm view versions 语义：列出全部可选版本（新→旧）</div>
      <div class="up-toolbar">
        <el-input
          v-model="wantedVersion"
          class="up-q"
          placeholder="目标版本号（留空=所选/最新，可带通配符）"
          clearable
        />
        <el-button type="primary" :loading="downloading" @click="downloadPicked(false)">下载所选版本</el-button>
        <el-button :disabled="downloading" @click="downloadPicked(true)">演练（不下载）</el-button>
      </div>
      <ReTable
        :data="versionRows"
        :columns="versionColumns"
        :loading="verLoading"
        :settings="{ border: true, highlightCurrentRow: true }"
        :config="{ pagination: { enable: false }, toolbar: { enable: false }, selection: { enable: false } }"
        empty-text="未取到版本列表"
        :max-height="380"
        table-id="update-versions"
        @row-click="onVerRowClick"
      >
        <template #col-version="{ row }">
          <span class="up-name">{{ asVersion(row).version }}</span>
          <el-tag v-if="asVersion(row).prerelease" class="up-src-tag" type="warning" size="small">预发布</el-tag>
        </template>
      </ReTable>
      <div class="up-toolbar" style="margin-top: 10px">
        <span class="up-msg" :class="verCls">{{ verMsg }}</span>
      </div>
      <template #footer>
        <el-button @click="verVisible = false">关闭</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
/**
 * 搜索 / 下载 / 版本页（方案 A：统计条 + ReSearch 工具栏 + 全宽结果表）
 *
 * 对应旧静态页 tab-search：按名称检索（通配符）、版本目录弹窗（点击行选版本 →
 * 下载 / 演练）、单软件直接下载最新。检索走 GET /api/search，版本走 GET /api/versions，
 * 下载统一走 POST /api/download（dryRun=true 为演练）。
 *
 * 指标全部由真实检索结果聚合（命中 / 有新版本 / 已最新 / 本地已有），不编造字段。
 */
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import { ElMessage } from "element-plus";
import {
  searchSoftware,
  getVersions,
  downloadSoftware,
  type SearchEntry,
  type VersionInfo,
  type DownloadResult,
} from "@/api/update";
import { errMsg } from "@/api/http";
import { statusDot, statusText, fmtDate } from "@/utils/tags";
import { startDownloadJob, isDownloading } from "@/utils/downloads";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";
import ReSearch from "@repo/ui/re-search";
import ReButton from "@repo/ui/re-button";

const router = useRouter();

const results = ref<SearchEntry[]>([]);
const searching = ref(false);
const searchMsg = ref("");
const searchCls = computed(() => (searchMsg.value.includes("失败") ? "err" : searchMsg.value ? "ok" : ""));

// ---------- ReSearch 检索（关键字即 pattern，回车 / 搜索键触发 doSearch） ----------

const searchModel = ref<Record<string, unknown>>({ keyword: "" });

const searchFilters = [
  {
    key: "keyword",
    label: "软件名",
    type: "input" as const,
    placeholder: "如：7z* / node / *zip* / bandizip（支持通配符 * ?）",
  },
];

const verVisible = ref(false);
const verLoading = ref(false);
const downloading = ref(false);
const currentSoftware = ref("");
const versions = ref<VersionInfo[]>([]);
const versionTotal = ref<number | null>(null);
const providerName = ref("");
const selectedVersion = ref("");
const wantedVersion = ref("");
const verMsg = ref("");
const verCls = computed(() => (verMsg.value.includes("失败") ? "err" : verMsg.value ? "ok" : ""));

// ---------- ReTable 列定义与行工具（插槽行是 Record<string, unknown>，经工具函数收窄） ----------

const resultRows = computed(() => results.value as unknown as Record<string, unknown>[]);

const resultColumns = computed<ReTableColumn[]>(() => [
  { prop: "name", label: "软件", minWidth: 160, showOverflowTooltip: true },
  { prop: "source", label: "来源", width: 130, showOverflowTooltip: true },
  {
    prop: "localVersion",
    label: "本地版本",
    width: 120,
    formatter: (row) => asEntry(row).localVersion || "-",
  },
  {
    prop: "latestVersion",
    label: "最新版本",
    width: 120,
    formatter: (row) => asEntry(row).latestVersion || "-",
  },
  { prop: "status", label: "状态", width: 180 },
  { prop: "site", label: "官网/仓库", minWidth: 200, showOverflowTooltip: true },
  { prop: "ops", label: "操作", width: 120, align: "right", fixed: "right" },
]);

const versionRows = computed(() => versions.value as unknown as Record<string, unknown>[]);

const versionColumns = computed<ReTableColumn[]>(() => [
  { prop: "version", label: "版本", minWidth: 150 },
  {
    prop: "publishedAt",
    label: "发布时间",
    width: 120,
    formatter: (row) => fmtDate(asVersion(row).publishedAt),
  },
  {
    prop: "source",
    label: "来源",
    width: 130,
    showOverflowTooltip: true,
    formatter: (row) => asVersion(row).source || "-",
  },
  {
    prop: "downloadUrl",
    label: "下载直链",
    minWidth: 260,
    showOverflowTooltip: true,
    className: "up-mono",
    formatter: (row) => asVersion(row).downloadUrl || "-",
  },
]);

function asEntry(row: unknown): SearchEntry {
  return row as SearchEntry;
}

function asVersion(row: unknown): VersionInfo {
  return row as VersionInfo;
}

/** 版本目录单选：点击行即选中该版本（默认选中第一行=最新，见 showVersions） */
function onVerRowClick(row: unknown) {
  const v = row as VersionInfo;
  if (v?.version) selectedVersion.value = v.version;
}

/** 检索指标：按状态 / 本地版本聚合（真实结果，不做兜底造假） */
const updCount = computed(() => results.value.filter((r) => r.status === "NEW_VERSION_AVAILABLE").length);
const latestCount = computed(() => results.value.filter((r) => r.status === "UP_TO_DATE").length);
const localCount = computed(() => results.value.filter((r) => !!r.localVersion).length);

/** 官网 / GitHub 仓库链接（与旧页口径一致） */
function siteOf(row: SearchEntry): string {
  return row.officialSite || (row.githubRepo ? "https://github.com/" + row.githubRepo : "-");
}

/** 清空检索结果与关键字（仅本地状态，不发请求） */
function clearResults() {
  searchModel.value.keyword = "";
  results.value = [];
  searchMsg.value = "";
}

/** 按名称检索（ReSearch @search 触发；关键字为空时不发请求） */
async function doSearch() {
  const p = String(searchModel.value.keyword || "").trim();
  if (!p) return;
  searching.value = true;
  searchMsg.value = "检索中…";
  try {
    const list = await searchSoftware(p);
    results.value = list || [];
    searchMsg.value = "命中 " + results.value.length + " 项";
  } catch (e) {
    searchMsg.value = "检索失败: " + errMsg(e);
  } finally {
    searching.value = false;
  }
}

/** 打开版本目录弹窗 */
async function showVersions(name: string) {
  currentSoftware.value = name;
  wantedVersion.value = "";
  selectedVersion.value = "";
  versions.value = [];
  versionTotal.value = null;
  providerName.value = "";
  verMsg.value = "查询中…";
  verVisible.value = true;
  verLoading.value = true;
  try {
    const c = await getVersions(name, 100);
    versions.value = c.versions || [];
    versionTotal.value = c.total ?? null;
    providerName.value = c.providerName || "";
    // 默认选中第一行（最新版本），与旧页 radio[0].checked 一致（高亮由用户点击行承接）
    if (versions.value.length) {
      selectedVersion.value = versions.value[0].version;
    }
    verMsg.value =
      "共 " + (c.total ?? versions.value.length) + " 个版本" + (providerName.value ? "（类型 " + providerName.value + "）" : "");
  } catch (e) {
    verMsg.value = "版本查询失败: " + errMsg(e);
  } finally {
    verLoading.value = false;
  }
}

/** 下载所选 / 演练。wantedVersion 非空时优先生效（可带通配符）。真下载提交为任务后进「任务」页。 */
async function downloadPicked(dryRun: boolean) {
  const version = wantedVersion.value.trim() || selectedVersion.value || null;
  const name = currentSoftware.value;
  if (!dryRun) {
    // 真下载：统一走异步任务（任务页可见进度与执行记录），本页直接跳转
    verMsg.value = "提交下载 " + name + " " + (version || "latest") + "…";
    downloading.value = true;
    try {
      const j = await startDownloadJob(name, version);
      verMsg.value = j ? "已提交下载任务 " + j.id + "：" + j.title : name + " 已在下载中";
      verVisible.value = false;
      router.push("/jobs");
    } catch (e) {
      verMsg.value = "失败: " + errMsg(e);
      ElMessage.error(verMsg.value);
    } finally {
      downloading.value = false;
    }
    return;
  }
  // 演练：同步调用 dryRun，只回显规划结果，不落盘、不跳转
  verMsg.value = "演练 " + name + " " + (version || "latest") + "…";
  downloading.value = true;
  try {
    const r: DownloadResult = await downloadSoftware({ name, version, dryRun });
    verMsg.value =
      name + " " + (r.latestVersion || version || "latest") + " -> " + (r.status || "-")
      + (r.downloadedFile ? "（" + r.downloadedFile + "）" : "");
    if (r.status === "DOWNLOAD_FAILED") ElMessage.error(verMsg.value);
  } catch (e) {
    verMsg.value = "失败: " + errMsg(e);
  } finally {
    downloading.value = false;
  }
}

/** 直接下载最新版：提交为异步任务后进「任务」页（行级 loading 由跨页下载状态驱动） */
async function downloadLatest(name: string) {
  try {
    const j = await startDownloadJob(name);
    if (!j) {
      ElMessage.info(name + " 已在下载中");
    } else {
      ElMessage.success("已提交下载任务：" + j.title);
    }
    router.push("/jobs");
  } catch (e) {
    ElMessage.error("下载失败: " + errMsg(e));
  }
}
</script>
