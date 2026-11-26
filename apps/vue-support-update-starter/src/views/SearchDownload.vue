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
          empty-text="未命中。可换关键字或平台；检索源由内置包源 SPI 提供（npm / Maven / PyPI / NuGet / winget 等）。"
          :layout-table="{ fill: true }"
          table-id="update-search"
        >
          <template #col-name="{ row }">
            <span class="up-name">{{ asEntry(row).name }}</span>
            <div v-if="asEntry(row).description" class="up-meta">{{ asEntry(row).description }}</div>
          </template>
          <template #col-provider="{ row }">
            <span>{{ providerOf(asEntry(row)) }}</span>
          </template>
          <template #col-platform="{ row }">
            <el-tag class="up-src-tag" type="info" effect="plain" size="small">
              {{ platformText(asEntry(row).platform) }}
            </el-tag>
          </template>
          <template #col-category="{ row }">
            <el-tag class="up-src-tag" :type="asEntry(row).category === 'library' ? 'warning' : 'primary'" effect="plain" size="small">
              {{ categoryText(asEntry(row).category) }}
            </el-tag>
          </template>
          <template #col-tags="{ row }">
            <el-tag class="up-src-tag" :type="asEntry(row).vendor === 'third-party' ? 'warning' : 'success'" effect="plain" size="small">
              {{ vendorText(asEntry(row).vendor) }}
            </el-tag>
            <el-tag class="up-src-tag" type="info" effect="plain" size="small">
              {{ regionText(asEntry(row).region) }}
            </el-tag>
          </template>
          <template #col-status="{ row }">
            <span class="up-st">
              <i class="up-dot" :class="statusDot(asEntry(row).status)" />
              {{ statusText(asEntry(row).status) }}
            </span>
          </template>
          <template #col-ops="{ row }">
            <div class="up-ops">
              <ReButton
                layout="square"
                icon="View"
                type="default"
                tip="版本目录"
                @click="showVersions(asEntry(row).name, asEntry(row).sourceId || asEntry(row).source)"
              />
              <ReButton
                layout="square"
                icon="Download"
                type="primary"
                tip="下载到软件目录"
                :loading="isDownloading(asEntry(row).name)"
                @click="downloadLatest(asEntry(row))"
              />
            </div>
          </template>
        </ReTable>
      </div>
    </el-card>

    <!-- 版本目录弹窗：列出全部可选版本（新→旧），选择后下载 / 演练 -->
    <el-dialog v-model="verVisible" :title="'版本目录：' + currentSoftware" width="760px" top="6vh">
      <div class="up-sub">版本由该结果的包源提供（npm / Maven / PyPI / NuGet / winget），按「新 → 旧」列出</div>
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
/** 上次检索时间（回放时展示，便于判断数据新鲜度） */
const lastSearchAt = ref("");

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
  try {
    const last = await getLastSearch();
    const entries = last?.entries || [];
    if (!entries.length) return;
    results.value = entries;
    searchModel.value.keyword = last.pattern || "";
    searchModel.value.platform = last.platform || "";
    searchModel.value.category = last.category || "";
    lastSearchAt.value = last.at ? fmtDate(last.at) : "";
    searchMsg.value = "已恢复上次检索「" + (last.pattern || "") + "」" + (lastSearchAt.value ? "（" + lastSearchAt.value + "）" : "");
  } catch {
    /* 没有检索数据库或读取失败：保持空态 */
  }
}

const verVisible = ref(false);
const verLoading = ref(false);
const downloading = ref(false);
const currentSoftware = ref("");
/** 当前版本弹窗对应的包源（空 = 本地提供商配置） */
const currentSource = ref("");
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
  { prop: "name", label: "软件 / 包名", minWidth: 180, showOverflowTooltip: true },
  {
    prop: "provider",
    label: "提供商",
    minWidth: 170,
    showOverflowTooltip: true,
    formatter: (row) => providerOf(asEntry(row)),
  },
  {
    prop: "platform",
    label: "平台",
    width: 110,
    formatter: (row) => platformText(asEntry(row).platform),
  },
  {
    prop: "category",
    label: "分类",
    width: 96,
    formatter: (row) => categoryText(asEntry(row).category),
  },
  { prop: "tags", label: "标签", width: 150 },
  {
    prop: "localVersion",
    label: "本地版本",
    width: 120,
    formatter: (row) => asEntry(row).localVersion || "-",
  },
  {
    prop: "latestVersion",
    label: "版本",
    width: 120,
    formatter: (row) => asEntry(row).latestVersion || "-",
  },
  { prop: "status", label: "状态", width: 160 },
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

/** 检索指标：按包源标签聚合（真实字段，不做兜底造假） */
const officialCount = computed(() => results.value.filter((r) => r.vendor !== "third-party").length);
const thirdPartyCount = computed(() => results.value.filter((r) => r.vendor === "third-party").length);
const cnCount = computed(() => results.value.filter((r) => r.region === "cn").length);
const intlCount = computed(() => results.value.filter((r) => r.region !== "cn").length);

/** 清空检索结果与关键字（仅本地视图；检索数据库由后端「新检索先清空再写入」维护） */
function clearResults() {
  searchModel.value.keyword = "";
  searchModel.value.platform = "";
  searchModel.value.category = "";
  results.value = [];
  searchMsg.value = "";
  lastSearchAt.value = "";
}

/**
 * 按名称检索（ReSearch @search 触发；关键字为空时不发请求）。
 *
 * 不写「检索中…」文案：ReTable 自带 loading 动画；检索结果由后端写入检索数据库，
 * 下次打开页面经 /api/search/last 回放。
 */
async function doSearch() {
  const p = String(searchModel.value.keyword || "").trim();
  if (!p) return;
  searching.value = true;
  searchMsg.value = "";
  try {
    const list = await searchSoftware(p, {
      platform: String(searchModel.value.platform || "") || undefined,
      category: String(searchModel.value.category || "") || undefined,
    });
    results.value = list || [];
    searchMsg.value = "命中 " + results.value.length + " 项";
  } catch (e) {
    searchMsg.value = "检索失败: " + errMsg(e);
  } finally {
    searching.value = false;
  }
}

/** 打开版本目录弹窗（source 非空时按包源 SPI 取版本） */
async function showVersions(name: string, source?: string) {
  currentSoftware.value = name;
  currentSource.value = source && source !== "registry" ? source : "";
  wantedVersion.value = "";
  selectedVersion.value = "";
  versions.value = [];
  versionTotal.value = null;
  providerName.value = "";
  verMsg.value = "";
  verVisible.value = true;
  verLoading.value = true;
  try {
    const c = await getVersions(name, 100, currentSource.value || undefined);
    versions.value = c.versions || [];
    versionTotal.value = c.total ?? null;
    providerName.value = c.providerName || "";
    // 默认选中第一行（最新版本），与旧页 radio[0].checked 一致（高亮由用户点击行承接）
    if (versions.value.length) {
      selectedVersion.value = versions.value[0].version;
    }
    verMsg.value =
      "共 " + (c.total ?? versions.value.length) + " 个版本" + (providerName.value ? "（来源 " + providerName.value + "）" : "");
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
      const j = await startDownloadJob(name, version, { source: currentSource.value || undefined });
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
