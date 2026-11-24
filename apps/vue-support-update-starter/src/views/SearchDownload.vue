<template>
  <div class="up-page">
    <!-- 顶部渐变缎带：标题 + 清空操作 + 四项检索指标 -->
    <section class="up-ribbon">
      <div class="up-ribbon-top">
        <div class="up-ribbon-head">
          <h2 class="up-ribbon-title">搜索 / 下载</h2>
          <p class="up-ribbon-sub">按名称检索软件源，查看版本目录并下载指定版本</p>
        </div>
        <div class="up-ribbon-actions">
          <el-button class="up-ghost-btn" @click="clearResults">清空结果</el-button>
        </div>
      </div>

      <div class="up-kpis">
        <div class="up-kpi">
          <span class="up-kpi-value">{{ results.length }}</span>
          <span class="up-kpi-label">命中结果</span>
        </div>
        <div class="up-kpi">
          <span class="up-kpi-value">{{ updCount }}</span>
          <span class="up-kpi-label">有新版本</span>
        </div>
        <div class="up-kpi">
          <span class="up-kpi-value">{{ latestCount }}</span>
          <span class="up-kpi-label">已是最新</span>
        </div>
        <div class="up-kpi">
          <span class="up-kpi-value">{{ localCount }}</span>
          <span class="up-kpi-label">本地已有版本</span>
        </div>
      </div>
    </section>

    <!-- 过滤条：检索模式 + 关键字 + 状态消息 -->
    <el-card shadow="never" class="up-filter-card">
      <div class="up-toolbar">
        <el-input
          v-model="pattern"
          class="up-q"
          placeholder="如：7z* / node / *zip* / bandizip（支持通配符 * ?）"
          clearable
          @keydown.enter="doSearch"
        />
        <el-button type="primary" @click="doSearch">搜索</el-button>
        <span class="up-msg" :class="searchCls">{{ searchMsg }}</span>
      </div>
    </el-card>

    <!-- 数据卡：检索结果，行悬停展开「版本目录 / 下载最新」 -->
    <el-card shadow="never" class="up-data-card">
      <el-table
        :data="results"
        v-loading="searching"
        size="small"
        empty-text="未命中。可先到「提供商配置」页添加配置，或直接下载（自动联网解析）。"
      >
        <el-table-column label="软件" min-width="160" show-overflow-tooltip>
          <template #default="{ row }"><span class="up-name">{{ row.name }}</span></template>
        </el-table-column>
        <el-table-column prop="source" label="来源" width="130" show-overflow-tooltip />
        <el-table-column label="本地版本" width="120">
          <template #default="{ row }">{{ row.localVersion || '-' }}</template>
        </el-table-column>
        <el-table-column label="最新版本" width="120">
          <template #default="{ row }">{{ row.latestVersion || '-' }}</template>
        </el-table-column>
        <el-table-column label="状态" width="180">
          <template #default="{ row }">
            <span class="up-st">
              <i class="up-dot" :class="statusDot(row.status)" />
              {{ statusText(row.status) }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="官网/仓库" min-width="200" show-overflow-tooltip>
          <template #default="{ row }">
            <a v-if="siteOf(row) !== '-'" class="up-link" :href="siteOf(row)" target="_blank" rel="noopener">{{ siteOf(row) }}</a>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="180" fixed="right" align="right">
          <template #default="{ row }">
            <span class="up-row-actions">
              <el-button link type="primary" size="small" @click="showVersions(row.name)">版本目录</el-button>
              <el-button link type="primary" size="small" @click="downloadLatest(row.name)">下载最新</el-button>
            </span>
          </template>
        </el-table-column>
      </el-table>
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
      <el-table
        ref="verTableRef"
        :data="versions"
        v-loading="verLoading"
        highlight-current-row
        empty-text="未取到版本列表"
        max-height="380"
        @current-change="onVerRowChange"
      >
        <el-table-column label="版本" min-width="150">
          <template #default="{ row }">
            <span class="up-name">{{ row.version }}</span>
            <el-tag v-if="row.prerelease" class="up-src-tag" type="warning" size="small">预发布</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="发布时间" width="120">
          <template #default="{ row }">{{ fmtDate(row.publishedAt) }}</template>
        </el-table-column>
        <el-table-column prop="source" label="来源" width="130" show-overflow-tooltip>
          <template #default="{ row }">{{ row.source || '-' }}</template>
        </el-table-column>
        <el-table-column label="下载直链" min-width="260" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="up-mono">{{ row.downloadUrl || '-' }}</span>
          </template>
        </el-table-column>
      </el-table>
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
 * 搜索 / 下载 / 版本页
 *
 * 对应旧静态页 tab-search：按名称检索（通配符）、版本目录弹窗（radio 选版本 →
 * 下载 / 演练）、单软件直接下载最新。检索走 GET /api/search，版本走 GET /api/versions，
 * 下载统一走 POST /api/download（dryRun=true 为演练）。
 *
 * 指标全部由真实检索结果聚合（命中 / 有新版本 / 已最新 / 本地已有），不编造字段。
 */
import { computed, ref } from "vue";
import { ElMessage } from "element-plus";
import type { TableInstance } from "element-plus";
import {
  searchSoftware,
  getVersions,
  downloadSoftware,
  getSoftware,
  getStatus,
  type SearchEntry,
  type VersionInfo,
  type DownloadResult,
} from "@/api/update";
import { errMsg } from "@/api/http";
import { statusDot, statusText, fmtDate } from "@/utils/tags";

const pattern = ref("");
const results = ref<SearchEntry[]>([]);
const searching = ref(false);
const searchMsg = ref("");
const searchCls = computed(() => (searchMsg.value.includes("失败") ? "err" : searchMsg.value ? "ok" : ""));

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
const verTableRef = ref<TableInstance>();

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
  pattern.value = "";
  results.value = [];
  searchMsg.value = "";
}

/** 按名称检索 */
async function doSearch() {
  const p = pattern.value.trim();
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
    // 默认选中第一行（最新版本），与旧页 radio[0].checked 一致
    if (versions.value.length) {
      requestAnimationFrame(() => verTableRef.value?.setCurrentRow(versions.value[0]));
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

/** 表格当前行变化 → 记录所选版本 */
function onVerRowChange(row: VersionInfo | null) {
  if (row) selectedVersion.value = row.version;
}

/** 下载所选 / 演练。wantedVersion 非空时优先生效（可带通配符）。 */
async function downloadPicked(dryRun: boolean) {
  const version = wantedVersion.value.trim() || selectedVersion.value || null;
  verMsg.value = (dryRun ? "演练" : "下载") + " " + currentSoftware.value + " " + (version || "latest") + "…";
  downloading.value = true;
  try {
    const r: DownloadResult = await downloadSoftware({ name: currentSoftware.value, version, dryRun });
    verMsg.value =
      currentSoftware.value + " " + (r.latestVersion || version || "latest") + " -> " + (r.status || "-")
      + (r.downloadedFile ? "（" + r.downloadedFile + "）" : "");
    if (r.status === "DOWNLOAD_FAILED") ElMessage.error(verMsg.value);
    // 下载会改清单 / 状态，静默刷新（本页不直接展示，仅保持全局一致）
    getSoftware().catch(() => {});
    getStatus().catch(() => {});
  } catch (e) {
    verMsg.value = "失败: " + errMsg(e);
  } finally {
    downloading.value = false;
  }
}

/** 直接下载最新版 */
async function downloadLatest(name: string) {
  ElMessage.info("下载 " + name + " 最新版…");
  try {
    const r = await downloadSoftware({ name });
    if (r.status === "DOWNLOAD_FAILED") {
      ElMessage.error(name + " -> " + (r.status || "-") + (r.downloadedFile ? "（" + r.downloadedFile + "）" : ""));
    } else {
      ElMessage.success(name + " -> " + (r.status || "-") + (r.downloadedFile ? "（" + r.downloadedFile + "）" : ""));
    }
  } catch (e) {
    ElMessage.error("下载失败: " + errMsg(e));
  }
}
</script>

<style scoped>
.up-q {
  width: 380px;
}

@media (max-width: 640px) {
  .up-q {
    width: 100%;
  }
}
</style>