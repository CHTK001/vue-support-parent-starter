<template>
  <div class="up-page">
    <!-- 统计条：检索结果按标签聚合（真实字段，不编造） -->
    <div class="up-stat-row">
      <div class="up-stat">
        <span class="up-stat-value">{{ results.length }}</span>
        <span class="up-stat-label">命中结果</span>
      </div>
      <div class="up-stat is-ok">
        <span class="up-stat-value">{{ officialCount }}</span>
        <span class="up-stat-label">官方</span>
      </div>
      <div class="up-stat is-run">
        <span class="up-stat-value">{{ thirdPartyCount }}</span>
        <span class="up-stat-label">三方</span>
      </div>
      <div class="up-stat">
        <span class="up-stat-value">{{ cnCount }}</span>
        <span class="up-stat-label">国内源</span>
      </div>
      <div class="up-stat">
        <span class="up-stat-value">{{ intlCount }}</span>
        <span class="up-stat-label">国外源</span>
      </div>
    </div>

    <!-- 清空结果与搜索 / 重置并排。 -->
    <ReSearch
      v-model="searchModel"
      :filters="searchFilters"
      title="软件检索"
      @search="doSearch"
      @reset="clearResults"
    >
      <template #actions>
        <el-button @click="clearResults">清空结果</el-button>
      </template>
      <template #footer>
        <span class="up-msg" :class="searchCls">{{ searchMsg }}</span>
      </template>
    </ReSearch>

    <!-- 方案 03：左侧检索对象，右侧常驻档案、版本选择与下载操作。 -->
    <div class="up-split-layout up-search-layout" :style="{ '--up-rail-width': railWidth + 'px' }">
      <section class="up-object-list" aria-label="检索结果">
        <div class="up-object-list__head">
          <span>检索结果</span>
          <span>{{ results.length }}</span>
        </div>
        <div v-if="searching && !results.length" class="up-inline-empty">正在检索包源…</div>
        <div v-else-if="!results.length" class="up-inline-empty">
          {{ searchMsg || "输入软件名称并搜索；结果来自当前配置的包源。" }}
        </div>
        <div v-else class="up-object-list__items">
          <button
            v-for="entry in results"
            :key="entry.name + ':' + (entry.sourceId || entry.source || '')"
            type="button"
            class="up-object-item"
            :class="{ 'is-active': selectedEntry === entry }"
            :aria-pressed="selectedEntry === entry"
            @click="selectEntry(entry)"
          >
            <span class="up-logo-fallback">{{ entry.name.charAt(0).toUpperCase() || "?" }}</span>
            <span class="up-object-item__body">
              <span class="up-object-item__title">{{ entry.name }}</span>
              <span class="up-object-item__meta">{{ providerOf(entry) }} · {{ platformText(entry.platform) }}</span>
              <span class="up-object-item__meta">{{ entry.localVersion || "未安装" }} → {{ entry.latestVersion || "版本待查询" }}</span>
            </span>
            <el-tag size="small" effect="plain" :type="entry.vendor === 'third-party' ? 'warning' : 'success'">
              {{ vendorText(entry.vendor) }}
            </el-tag>
          </button>
        </div>
      </section>

      <ReRailSplit
        v-model:width="railWidth"
        class="up-rail-split"
        storage-key="update.search.rail.width.v1"
        :min="240"
        :max="520"
        :default-width="320"
        :right-min="420"
        label="拖拽调整检索结果宽度"
      />

      <el-card shadow="never" class="up-data-card up-detail-card">
        <template v-if="selectedEntry">
          <div class="up-detail-head">
            <div class="up-name-cell">
              <span class="up-logo-fallback">{{ selectedEntry.name.charAt(0).toUpperCase() || "?" }}</span>
              <h2 class="up-detail-title">{{ selectedEntry.name }}</h2>
            </div>
            <el-tag effect="plain" type="info">{{ selectedEntry.sourceId || selectedEntry.source || "包源" }}</el-tag>
          </div>
          <p class="up-detail-subtitle">{{ selectedEntry.description || providerOf(selectedEntry) }}</p>
          <el-alert
            v-if="selectedEntry.vendor === 'third-party'"
            type="warning"
            show-icon
            :closable="false"
            :title="selectedEntry.sourceWarning || '该结果来自第三方分发源，请核对发布者、下载域名与数字签名。'"
          />
          <div class="up-detail-metrics">
            <div class="up-detail-metric">
              <span class="up-detail-metric__label">本地版本</span>
              <span class="up-detail-metric__value">{{ selectedEntry.localVersion || "未安装" }}</span>
            </div>
            <div class="up-detail-metric">
              <span class="up-detail-metric__label">最新版本</span>
              <span class="up-detail-metric__value up-brand-value">{{ selectedEntry.latestVersion || "未提供" }}</span>
            </div>
            <div class="up-detail-metric">
              <span class="up-detail-metric__label">平台 / 分类</span>
              <span class="up-detail-metric__value">{{ platformText(selectedEntry.platform) }} · {{ categoryText(selectedEntry.category) }}</span>
            </div>
            <div class="up-detail-metric">
              <span class="up-detail-metric__label">来源 / 区域</span>
              <span class="up-detail-metric__value">{{ vendorText(selectedEntry.vendor) }} · {{ regionText(selectedEntry.region) }}</span>
            </div>
          </div>
          <div class="up-version-toolbar">
            <el-input v-model="wantedVersion" placeholder="目标版本（留空使用所选版本，可带通配符）" clearable />
            <el-button type="primary" :loading="downloading" :disabled="!versions.length" @click="downloadPicked(false)">下载所选版本</el-button>
            <el-button :disabled="downloading || !versions.length" @click="downloadPicked(true)">演练（不下载）</el-button>
            <el-button :loading="isDownloading(selectedEntry.name)" @click="downloadLatest(selectedEntry)">下载最新版</el-button>
          </div>
          <div class="up-version-summary">
            <span>{{ verMsg || (verLoading ? "正在读取版本目录…" : "版本目录") }}</span>
            <span v-if="providerName">来源 {{ providerName }}</span>
          </div>
          <div class="up-version-list">
            <button
              v-for="version in versions"
              :key="version.version"
              type="button"
              class="up-version-item"
              :class="{ 'is-active': selectedVersion === version.version }"
              :aria-pressed="selectedVersion === version.version"
              @click="onVerRowClick(version)"
            >
              <span class="up-version-item__name">{{ version.version }}</span>
              <el-tag v-if="version.prerelease" size="small" type="warning" effect="plain">预发布</el-tag>
              <span class="up-version-item__meta">{{ fmtDate(version.publishedAt) || "发布时间未提供" }}</span>
              <span class="up-version-item__meta">{{ version.source || providerName || "包源" }}</span>
            </button>
            <div v-if="!verLoading && !versions.length" class="up-inline-empty">
              {{ verMsg || "该结果暂无可用版本目录。" }}
            </div>
          </div>
        </template>
        <div v-else class="up-inline-empty">选择左侧检索结果查看软件档案与版本目录。</div>
      </el-card>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * 搜索 / 下载 / 版本页（方案 03：检索对象列表 + 常驻版本档案）
 *
 * 按名称检索（通配符），常驻显示真实版本目录；提交下载走异步任务，演练仍调用
 * POST /api/download（dryRun=true）。检索与版本目录分别使用 GET /api/search 和 GET /api/versions。
 *
 * 指标全部由真实检索结果聚合（命中 / 有新版本 / 已最新 / 本地已有），不编造字段。
 */
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { ElMessage } from "element-plus";
import {
  searchSoftware,
  getVersions,
  downloadSoftware,
  getLastSearch,
  getSources,
  type SearchEntry,
  type VersionInfo,
  type DownloadResult,
  type SourceInfo,
} from "@/api/update";
import { errMsg } from "@/api/http";
import { fmtDate } from "@/utils/tags";
import { startDownloadJob, isDownloading } from "@/utils/downloads";
import ReSearch from "@repo/ui/re-search";
import ReRailSplit, { readRailWidth } from "@repo/ui/re-rail-split";

const router = useRouter();
const railWidth = ref(readRailWidth("update.search.rail.width.v1", 320));

const results = ref<SearchEntry[]>([]);
const selectedEntry = ref<SearchEntry | null>(null);
const searching = ref(false);
const searchMsg = ref("");
const searchCls = computed(() => (searchMsg.value.includes("失败") ? "err" : searchMsg.value ? "ok" : ""));
// ---------- 包源清单（平台 / 分类下拉的真实可选值） ----------

const sources = ref<SourceInfo[]>([]);

/** 平台显示名（后端 platform 是小写标识，页面只做展示映射） */
const PLATFORM_LABEL: Record<string, string> = {
  windows: "Windows",
  node: "Node.js",
  java: "Java",
  python: "Python",
  dotnet: ".NET",
  linux: "Linux",
  macos: "macOS",
  android: "Android",
};

/** 平台下拉：取包源声明的平台并集（有限固定集合，不做关键字猜平台） */
const platformOptions = computed(() => {
  const set = new Set<string>();
  for (const s of sources.value) {
    if (s.platform) set.add(s.platform);
  }
  for (const r of results.value) {
    if (r.platform) set.add(r.platform);
  }
  return [...set].map((p) => ({ label: platformText(p), value: p }));
});

function platformText(p?: string): string {
  if (!p) return "-";
  return PLATFORM_LABEL[p] || p;
}

function categoryText(c?: string): string {
  return c === "library" ? "动态库" : "软件";
}

function vendorText(v?: string): string {
  return v === "third-party" ? "三方" : "官方";
}

function regionText(r?: string): string {
  return r === "cn" ? "国内" : "国外";
}

function providerOf(e: SearchEntry): string {
  return e.provider || e.sourceId || e.source || "-";
}

// ---------- ReSearch 检索（关键字即 pattern，回车 / 搜索键触发 doSearch） ----------

const searchModel = ref<Record<string, unknown>>({ keyword: "", platform: "", category: "" });

const searchFilters = computed(() => [
  {
    key: "keyword",
    label: "软件名",
    type: "input" as const,
    placeholder: "如：7zip / express / log4j / numpy（支持通配符 * ?）",
  },
  {
    key: "platform",
    label: "平台",
    type: "select" as const,
    placeholder: "全部平台",
    options: platformOptions.value,
  },
  {
    key: "category",
    label: "分类",
    type: "select" as const,
    placeholder: "全部分类",
    options: [
      { label: "软件", value: "software" },
      { label: "动态库", value: "library" },
    ],
  },
]);

/** 拉取包源清单（平台下拉与提供商页共用后端 /api/sources） */
async function loadSources() {
  try {
    sources.value = (await getSources()) || [];
  } catch {
    /* 源清单失败不阻塞检索：平台下拉退化为「仅结果里出现的平台」 */
  }
}

/**
 * 回放上次检索（检索数据库）：
 * 后端每次检索先清空再写入 last-search.json，所以 UI 重新打开直接显示它就是「上次检索信息」。
 */
async function restoreLastSearch() {
  const kw = String(searchModel.value.keyword || "").trim();
  if (kw) return; // 用户已经开始输入，不覆盖
  const requestId = ++searchRequest;
  try {
    const last = await getLastSearch();
    if (requestId !== searchRequest || String(searchModel.value.keyword || "").trim()) return;
    const entries = last?.entries || [];
    if (!entries.length) return;
    results.value = entries;
    selectedEntry.value = entries[0] || null;
    searchModel.value.keyword = last.pattern || "";
    searchModel.value.platform = last.platform || "";
    searchModel.value.category = last.category || "";
    searchMsg.value = "";
    if (selectedEntry.value) {
      await showVersions(selectedEntry.value.name, selectedEntry.value.sourceId || selectedEntry.value.source);
    }
  } catch {
    /* 没有检索数据库或读取失败：保持空态 */
  }
}

const verLoading = ref(false);
const downloading = ref(false);
const currentSoftware = ref("");
/** 当前选中结果对应的包源（空 = 本地提供商配置） */
const currentSource = ref("");
const versions = ref<VersionInfo[]>([]);
const providerName = ref("");
const selectedVersion = ref("");
const wantedVersion = ref("");
const verMsg = ref("");

let versionRequest = 0;
let searchRequest = 0;

/** 版本目录单选：点击行即选中该版本（默认选中第一行=最新，见 showVersions） */
function onVerRowClick(v: VersionInfo) {
  if (v?.version) selectedVersion.value = v.version;
}

/** 检索指标：按包源标签聚合（真实字段，不做兜底造假） */
const officialCount = computed(() => results.value.filter((r) => r.vendor !== "third-party").length);
const thirdPartyCount = computed(() => results.value.filter((r) => r.vendor === "third-party").length);
const cnCount = computed(() => results.value.filter((r) => r.region === "cn").length);
const intlCount = computed(() => results.value.filter((r) => r.region !== "cn").length);

/** 清空检索结果与关键字（仅本地视图；检索数据库由后端「新检索先清空再写入」维护） */
function clearResults() {
  searchRequest++;
  versionRequest++;
  searching.value = false;
  verLoading.value = false;
  searchModel.value.keyword = "";
  searchModel.value.platform = "";
  searchModel.value.category = "";
  results.value = [];
  selectedEntry.value = null;
  versions.value = [];
  providerName.value = "";
  verMsg.value = "";
  currentSoftware.value = "";
  selectedVersion.value = "";
  wantedVersion.value = "";
  searchMsg.value = "";
}

/**
 * 按名称检索（ReSearch @search 触发；关键字为空时不发请求）。
 *
 * 检索结果由后端写入检索数据库，
 * 下次打开页面经 /api/search/last 回放。
 */
async function doSearch() {
  const p = String(searchModel.value.keyword || "").trim();
  const requestId = ++searchRequest;
  versionRequest++;
  if (!p) {
    searching.value = false;
    return;
  }
  searching.value = true;
  searchMsg.value = "";
  try {
    const list = await searchSoftware(p, {
      platform: String(searchModel.value.platform || "") || undefined,
      category: String(searchModel.value.category || "") || undefined,
    });
    if (requestId !== searchRequest) return;
    results.value = list || [];
    selectedEntry.value = results.value[0] || null;
    searchMsg.value = "命中 " + results.value.length + " 项";
    if (selectedEntry.value) {
      await showVersions(selectedEntry.value.name, selectedEntry.value.sourceId || selectedEntry.value.source);
    } else {
      versionRequest++;
      versions.value = [];
      selectedVersion.value = "";
      providerName.value = "";
      verMsg.value = "";
    }
  } catch (e) {
    if (requestId !== searchRequest) return;
    searchMsg.value = "检索失败: " + errMsg(e);
  } finally {
    if (requestId === searchRequest) searching.value = false;
  }
}

/** 选择检索结果并在常驻档案区读取真实版本目录。 */
function selectEntry(entry: SearchEntry) {
  if (selectedEntry.value === entry) return;
  selectedEntry.value = entry;
  void showVersions(entry.name, entry.sourceId || entry.source);
}

async function showVersions(name: string, source?: string) {
  const requestId = ++versionRequest;
  currentSoftware.value = name;
  currentSource.value = source && source !== "registry" ? source : "";
  wantedVersion.value = "";
  selectedVersion.value = "";
  versions.value = [];
  providerName.value = "";
  verMsg.value = "";
  verLoading.value = true;
  try {
    const c = await getVersions(name, 100, currentSource.value || undefined);
    if (requestId !== versionRequest) return;
    versions.value = c.versions || [];
    providerName.value = c.providerName || "";
    // 默认选中第一行（最新版本），与旧页 radio[0].checked 一致（高亮由用户点击行承接）
    if (versions.value.length) {
      selectedVersion.value = versions.value[0].version;
    }
    verMsg.value =
      "共 " + (c.total ?? versions.value.length) + " 个版本" + (providerName.value ? "（来源 " + providerName.value + "）" : "");
  } catch (e) {
    if (requestId !== versionRequest) return;
    verMsg.value = "版本查询失败: " + errMsg(e);
  } finally {
    if (requestId === versionRequest) verLoading.value = false;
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
      const j = await startDownloadJob(name, version, { source: currentSource.value || undefined });
      verMsg.value = j ? "已提交下载任务 " + j.id + "：" + j.title : name + " 已在下载中";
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
    const r: DownloadResult = await downloadSoftware({
      name,
      version,
      dryRun,
      source: currentSource.value || undefined,
    });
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

/**
 * 直接下载最新版：提交为异步任务后进「任务」页（行级 loading 由跨页下载状态驱动）。
 *
 * 版本号取检索结果里的版本（winget 这类源下载必须带明确版本），包源标识随任务
 * 带给后端，由对应 SPI 源把文件直接落到配置的软件目录。
 */
async function downloadLatest(entry: SearchEntry) {
  const name = entry.name;
  try {
    const j = await startDownloadJob(name, entry.latestVersion || undefined, {
      source: entry.sourceId || entry.source || undefined,
    });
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

// 首屏：取包源清单（平台下拉）+ 回放上次检索（检索数据库）
onMounted(async () => {
  await loadSources();
  await restoreLastSearch();
});
</script>
