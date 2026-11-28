<template>
  <div class="up-page">
    <!-- 指标只来自当前分类的真实清单与已安装枚举。 -->
    <div class="up-stat-row">
      <div class="up-stat">
        <span class="up-stat-value">{{ categoryRows.length }}</span>
        <span class="up-stat-label">{{ categoryLabel }}条目</span>
      </div>
      <div class="up-stat is-ok">
        <span class="up-stat-value">{{ installedCount }}</span>
        <span class="up-stat-label">已安装</span>
      </div>
      <div class="up-stat is-run">
        <span class="up-stat-value">{{ updCount }}</span>
        <span class="up-stat-label">可更新</span>
      </div>
      <div class="up-stat">
        <span class="up-stat-value">{{ multiCount }}</span>
        <span class="up-stat-label">多版本条目</span>
      </div>
      <div class="up-stat is-err">
        <span class="up-stat-value">{{ activeDownloadCount() }}</span>
        <span class="up-stat-label">下载中</span>
      </div>
      <div class="up-stat is-err">
        <span class="up-stat-value">{{ failCount }}</span>
        <span class="up-stat-label">检查 / 下载失败</span>
      </div>
    </div>

    <!-- 左对象右档案：一个软件一行，有更新的行在原位展开可下载版本。 -->
    <div class="up-split-layout up-software-layout">
      <section class="up-object-list" :aria-label="pageTitle + '列表'">
        <div class="up-object-list__head">
          <span>{{ pageTitle }}</span>
          <span>{{ filteredRows.length }} / {{ categoryRows.length }}</span>
        </div>
        <div v-if="loading && !software.length" class="up-inline-empty">正在读取{{ pageTitle }}…</div>
        <div v-else-if="!filteredRows.length" class="up-inline-empty">
          {{ categoryRows.length ? "没有匹配的条目，请调整搜索条件。" : emptyText }}
        </div>
        <div v-else class="up-object-list__items">
          <div v-for="row in filteredRows" :key="row.name" class="up-catalog-row">
            <div class="up-object-item" :class="{ 'is-active': selectedRow?.name === row.name }">
              <button
                type="button"
                class="up-object-main"
                :aria-pressed="selectedRow?.name === row.name"
                @click="selectedName = row.name"
              >
                <img v-if="iconOf(row)" class="up-logo" :src="iconOf(row)" :alt="row.name" @error="onIconError(row.name)" />
                <span v-else class="up-logo-fallback">{{ initialOf(row) }}</span>
                <span class="up-object-item__body">
                  <span class="up-object-item__title">{{ row.name }}</span>
                  <span class="up-object-item__meta">{{ platformText(row.platform) }} · {{ row.localVersions.join(" / ") || "未记录本地版本" }}</span>
                  <span class="up-object-item__meta">{{ row.localVersions[0] || "?" }} → {{ row.latestVersions.join(" / ") || "待解析" }}</span>
                </span>
              </button>
              <span class="up-object-item__action">
                <el-tag :type="installedFor(row) ? 'success' : 'info'" effect="plain" size="small">
                  {{ installedLabel(row) }}
                </el-tag>
              </span>
              <button
                v-if="hasUpdate(row)"
                type="button"
                class="up-expand-button"
                :aria-expanded="expandedName === row.name"
                @click="toggleVersions(row)"
              >
                {{ expandedName === row.name ? "收起版本" : "展开版本" }}
              </button>
            </div>

            <div v-if="expandedName === row.name && hasUpdate(row)" class="up-version-list">
              <div class="up-version-summary">
                <span>{{ versionSummary(row) }}</span>
                <span>点击版本直接下载</span>
              </div>
              <button
                v-for="version in downloadableVersions(row)"
                :key="version.version"
                type="button"
                class="up-version-item"
                :disabled="isDownloading(row.name)"
                @click="downloadVersion(row, version)"
              >
                <span class="up-version-item__name">{{ version.version }}</span>
                <el-tag v-if="version.prerelease" size="small" type="warning" effect="plain">预发布</el-tag>
                <span v-else />
                <span class="up-version-item__meta">{{ fmtDate(version.publishedAt) || "发布时间未提供" }}</span>
                <span class="up-version-item__meta">{{ version.source || row.source || "包源" }}</span>
              </button>
              <div v-if="!versionLoadingFor(row) && !versionErrorFor(row) && !downloadableVersions(row).length" class="up-inline-empty">
                没有可重复下载的版本；已下载版本不会在此重复列出。
              </div>
            </div>
          </div>
        </div>

        <!-- 扩展操作固定在左侧列表下方。 -->
        <div class="up-toolbar up-left-toolbar">
          <el-button :type="activeFilterCount ? 'primary' : 'default'" @click="searchVisible = true">
            搜索<span v-if="activeFilterCount"> · {{ activeFilterCount }}</span>
          </el-button>
          <el-button :loading="checkSubmitting" @click="doCheck">联网检查更新</el-button>
          <el-button type="primary" :loading="updateSubmitting" @click="doUpdate">下载全部更新</el-button>
          <el-button :loading="initSubmitting" @click="doInit">init 目录规整</el-button>
          <span v-if="swMsg" class="up-msg" :class="msgCls">{{ swMsg }}</span>
        </div>
      </section>

      <el-card shadow="never" class="up-data-card up-detail-card">
        <template v-if="selectedRow">
          <div class="up-detail-head">
            <div class="up-name-cell">
              <img v-if="iconOf(selectedRow)" class="up-logo" :src="iconOf(selectedRow)" :alt="selectedRow.name" @error="onIconError(selectedRow.name)" />
              <span v-else class="up-logo-fallback">{{ initialOf(selectedRow) }}</span>
              <h2 class="up-detail-title">{{ selectedRow.name }}</h2>
            </div>
            <el-tag :type="statusTagType(selectedRow.status)" effect="light">{{ statusText(selectedRow.status) }}</el-tag>
          </div>
          <p class="up-detail-subtitle">{{ selectedRow.source || categoryLabel + "清单" }} · {{ selectedRow.records.length }} 个版本记录</p>
          <div class="up-detail-metrics">
            <div class="up-detail-metric">
              <span class="up-detail-metric__label">安装状态</span>
              <span class="up-detail-metric__value">{{ installedLabel(selectedRow) }}</span>
            </div>
            <div class="up-detail-metric">
              <span class="up-detail-metric__label">已安装版本</span>
              <span class="up-detail-metric__value">{{ installedVersionOf(selectedRow) || "—" }}</span>
            </div>
            <div class="up-detail-metric">
              <span class="up-detail-metric__label">当前使用版本</span>
              <span class="up-detail-metric__value">{{ selectedRow.activeVersion || selectedRow.localVersions.join(" / ") || "—" }}</span>
            </div>
            <div class="up-detail-metric">
              <span class="up-detail-metric__label">可用最新版本</span>
              <span class="up-detail-metric__value up-brand-value">{{ selectedRow.latestVersions.join(" / ") || "待解析" }}</span>
            </div>
            <div class="up-detail-metric">
              <span class="up-detail-metric__label">平台 / 分类</span>
              <span class="up-detail-metric__value">{{ platformText(selectedRow.platform) }} · {{ categoryLabel }}</span>
            </div>
            <div class="up-detail-metric">
              <span class="up-detail-metric__label">下载任务</span>
              <span class="up-detail-metric__value">{{ dlText(selectedRow.name) }}</span>
            </div>
          </div>
          <div v-if="selectedRow.errors.length" class="up-meta up-err">{{ selectedRow.errors.join("；") }}</div>
          <div class="up-detail-actions">
            <el-button @click="showDetail(selectedRow.name)">软件详情</el-button>
            <el-button @click="showLocalVersions(selectedRow.name)">版本与环境</el-button>
            <el-button
              v-if="hasUpdate(selectedRow)"
              type="primary"
              :loading="isDownloading(selectedRow.name)"
              @click="downloadLatest(selectedRow)"
            >
              下载最新版
            </el-button>
          </div>
        </template>
        <div v-else class="up-inline-empty">
          {{ loading ? "正在加载条目档案…" : "选择左侧条目查看版本、安装状态与环境信息。" }}
        </div>
      </el-card>
    </div>

    <!-- 筛选用 ReSearch 弹窗承载。 -->
    <el-dialog v-model="searchVisible" :title="pageTitle + '筛选'" width="560px">
      <ReSearch
        v-model="searchModel"
        :filters="searchFilters"
        title="筛选条件"
        @search="applySearch"
        @reset="resetSearch"
      >
        <template #footer>
          <span class="up-msg" :class="msgCls">{{ swMsg }}</span>
        </template>
      </ReSearch>
    </el-dialog>

    <!-- 软件详情：公共信息 + 同名多包明细。 -->
    <el-dialog v-model="detailVisible" :title="'软件详情：' + detailName" width="720px">
      <el-descriptions v-if="detail" :column="1" border size="small">
        <el-descriptions-item label="激活版本">{{ detail.activeVersion || '-' }}</el-descriptions-item>
        <el-descriptions-item label="官网">{{ detail.record?.officialSite || '-' }}</el-descriptions-item>
        <el-descriptions-item label="发布页">{{ detail.record?.releasePage || '-' }}</el-descriptions-item>
        <el-descriptions-item label="本地版本记录数">{{ detail.localVersions?.length ?? 0 }}</el-descriptions-item>
      </el-descriptions>
      <div v-if="detailRows.length" class="up-detail-packages">
        <div class="up-detail-subtitle">包明细（{{ detailRows.length }}）</div>
        <ReTable
          :data="detailTableRows"
          :columns="detailColumns"
          :settings="{ border: true }"
          :config="{ pagination: { enable: false }, toolbar: { enable: false }, selection: { enable: false } }"
          table-id="update-software-detail"
        >
          <template #col-status="{ row }">
            <span class="up-st">
              <i class="up-dot" :class="statusDot(asRecord(row).status)" />
              {{ statusText(asRecord(row).status) }}
            </span>
          </template>
          <template #col-sha256="{ row }">
            <span class="up-mono">{{ asRecord(row).sha256 || '-' }}</span>
          </template>
        </ReTable>
      </div>
      <template #footer>
        <el-button @click="detailVisible = false">关闭</el-button>
      </template>
    </el-dialog>

    <!-- 本地版本与环境切换，与上方“可下载版本”分开。 -->
    <el-dialog v-model="versionVisible" :title="'版本与环境切换：' + versionName" width="780px">
      <div class="up-meta up-ver-note">
        切换会把该版本登记为“当前使用”，并在 .updater/current 下重建入口文件；
        后续安装 / 取用都指向这个版本。
      </div>
      <ReTable
        :data="versionRows"
        :columns="versionColumns"
        :settings="{ border: true }"
        :config="{ pagination: { enable: false }, toolbar: { enable: false }, selection: { enable: false } }"
        empty-text="该条目还没有本地版本记录，先下载一次安装包。"
        :layout-table="{ fill: false, minHeight: 0 }"
        table-id="update-software-versions"
      >
        <template #col-version="{ row }">
          <span class="up-name-cell">
            <span class="up-name-text">{{ asRecord(row).localVersion || "?" }}</span>
            <el-tag v-if="isActiveVersion(asRecord(row))" type="primary" effect="light" size="small">当前使用</el-tag>
          </span>
        </template>
        <template #col-status="{ row }">
          <span class="up-st">
            <i class="up-dot" :class="statusDot(asRecord(row).status)" />
            {{ statusText(asRecord(row).status) }}
          </span>
        </template>
        <template #col-file="{ row }">
          <span class="up-mono">{{ fileOf(asRecord(row)) }}</span>
        </template>
        <template #col-ops="{ row }">
          <el-button
            size="small"
            :type="isActiveVersion(asRecord(row)) ? 'success' : 'primary'"
            :disabled="isActiveVersion(asRecord(row)) || switching === asRecord(row).localVersion"
            :loading="switching === asRecord(row).localVersion"
            @click="useVersion(asRecord(row))"
          >
            {{ isActiveVersion(asRecord(row)) ? "已在使用" : "切换使用" }}
          </el-button>
        </template>
      </ReTable>
      <template #footer>
        <span class="up-msg" :class="verMsgCls">{{ verMsg }}</span>
        <el-button @click="versionVisible = false">关闭</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
/**
 * 软件 / 动态库共用目录视图。
 *
 * 数据只来自 /api/software、/api/installed、/api/installed/icons、/api/providers
 * 与 /api/versions。分类由页面 prop 固定：software 页不混入动态库，library 页
 * 后续加入的 geo 等依赖库会自动归入。图标优先取已安装项真实系统图标，其次取
 * 提供商官网 favicon，最后才使用字母占位。
 */
import { computed, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { ElMessage, ElMessageBox } from "element-plus";
import {
  getSoftwareDetail,
  getVersions,
  initDir,
  selectVersion,
  type SoftwareRecord,
  type SoftwareDetail,
  type InstalledApp,
  type ProviderConfig,
  type VersionInfo,
} from "@/api/update";
import { catalogIconMap, loadCatalogSnapshot, loadCatalogSystemIcons } from "@/utils/catalogSnapshot";
import { errMsg } from "@/api/http";
import { fmtDate, statusDot, statusTagType, statusText } from "@/utils/tags";
import { startDownloadJob, downloads, isDownloading, activeDownloadCount } from "@/utils/downloads";
import { submitJob } from "@/utils/jobs";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";
import ReSearch from "@repo/ui/re-search";

const props = defineProps<{
  category: "software" | "library";
  title: string;
}>();

const router = useRouter();
const pageTitle = computed(() => props.title);
const categoryLabel = computed(() => (props.category === "library" ? "动态库" : "软件"));
const emptyText = computed(() =>
  props.category === "library"
    ? "当前清单里没有动态库。后续 geo 等依赖库会按 library 分类自动出现在这里。"
    : "当前清单里没有软件。可先联网检查版本。",
);

const software = ref<SoftwareRecord[]>([]);
const installedApps = ref<InstalledApp[]>([]);
const providers = ref<ProviderConfig[]>([]);
const loading = ref(false);
const checkSubmitting = ref(false);
const updateSubmitting = ref(false);
const initSubmitting = ref(false);
const swMsg = ref("");
const msgCls = computed(() => (swMsg.value.includes("失败") ? "err" : swMsg.value ? "ok" : ""));

/** 状态聚合优先级：越靠前越需要用户关注。 */
const STATUS_PRIORITY = [
  "NEW_VERSION_AVAILABLE",
  "DOWNLOAD_FAILED",
  "CHECK_FAILED",
  "NEEDS_MANUAL",
  "UP_TO_DATE",
  "UPDATED",
  "INSTALLED",
  "SKIPPED_DRY_RUN",
];

// ---------- 本地筛选：值变化即生效 ----------

const searchModel = ref<Record<string, unknown>>({ keyword: "", platform: "", status: "" });
const searchVisible = ref(false);
const selectedName = ref("");
const activeFilterCount = computed(() =>
  ["keyword", "platform", "status"].filter((key) => String(searchModel.value[key] || "").trim()).length,
);

const searchFilters = [
  { key: "keyword", label: "名称", type: "input" as const, placeholder: "按名称 / 来源过滤" },
  {
    key: "platform",
    label: "平台",
    type: "select" as const,
    placeholder: "全部平台",
    options: [
      { label: "Windows", value: "windows" },
      { label: "Node.js", value: "node" },
      { label: "Java", value: "java" },
      { label: "Python", value: "python" },
      { label: ".NET", value: "dotnet" },
      { label: "Linux", value: "linux" },
      { label: "macOS", value: "macos" },
      { label: "Android", value: "android" },
    ],
  },
  {
    key: "status",
    label: "状态",
    type: "select" as const,
    placeholder: "全部状态",
    options: [
      { label: "有新版本", value: "NEW_VERSION_AVAILABLE" },
      { label: "已最新", value: "UP_TO_DATE" },
      { label: "已更新", value: "UPDATED" },
      { label: "检查失败", value: "CHECK_FAILED" },
      { label: "下载失败", value: "DOWNLOAD_FAILED" },
      { label: "需人工", value: "NEEDS_MANUAL" },
    ],
  },
];

function applySearch() {
  searchVisible.value = false;
}

function resetSearch() {
  searchModel.value = { keyword: "", platform: "", status: "" };
  searchVisible.value = false;
}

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

function platformText(platform?: string): string {
  return platform ? PLATFORM_LABEL[platform] || platform : "-";
}

// ---------- 清单聚合与已安装归属 ----------

interface AggregatedSoftwareRow {
  name: string;
  records: SoftwareRecord[];
  activeVersion?: string;
  localVersions: string[];
  latestVersions: string[];
  status: string;
  errors: string[];
  files: string[];
  category: string;
  platform: string;
  source?: string;
}

const activeMap = ref<Record<string, string>>({});

function unique(values: Array<string | undefined>): string[] {
  return [...new Set(values.filter((value): value is string => !!value))];
}

/** 按 name 聚合：一个条目一行；多包时版本 / 文件并列，状态取最需关注的一条。 */
const grouped = computed<AggregatedSoftwareRow[]>(() => {
  const map = new Map<string, SoftwareRecord[]>();
  for (const record of software.value) {
    const list = map.get(record.name);
    if (list) list.push(record);
    else map.set(record.name, [record]);
  }
  return [...map.entries()].map(([name, records]) => {
    const statuses = records.map((record) => record.status || "").filter(Boolean);
    let status = statuses[0] || "";
    for (const priority of STATUS_PRIORITY) {
      if (statuses.includes(priority)) {
        status = priority;
        break;
      }
    }
    return {
      name,
      records,
      activeVersion: activeMap.value[name],
      localVersions: unique(records.map((record) => record.localVersion)),
      latestVersions: unique(records.map((record) => record.latestVersion)),
      status,
      errors: unique(records.map((record) => record.error)),
      files: unique(records.map((record) => record.downloadedFile || record.packageFile)),
      category: records[0]?.category || "software",
      platform: records[0]?.platform || "windows",
      source: records[0]?.source,
    };
  });
});

const categoryRows = computed(() => grouped.value.filter((row) => row.category === props.category));

const filteredRows = computed(() => {
  const keyword = String(searchModel.value.keyword || "").trim().toLowerCase();
  const platform = String(searchModel.value.platform || "");
  const status = String(searchModel.value.status || "");
  return categoryRows.value.filter((row) => {
    if (platform && row.platform !== platform) return false;
    if (status && row.status !== status) return false;
    if (keyword) {
      const haystack = [row.name, row.source || "", ...row.errors].join(" ").toLowerCase();
      if (!haystack.includes(keyword)) return false;
    }
    return true;
  });
});

const selectedRow = computed(
  () => filteredRows.value.find((row) => row.name === selectedName.value) || filteredRows.value[0] || null,
);

const updCount = computed(() => categoryRows.value.filter((row) => row.status === "NEW_VERSION_AVAILABLE").length);
const multiCount = computed(() => categoryRows.value.filter((row) => row.localVersions.length > 1).length);
const failCount = computed(
  () => categoryRows.value.filter((row) => row.status === "CHECK_FAILED" || row.status === "DOWNLOAD_FAILED").length,
);

function hasUpdate(row: AggregatedSoftwareRow): boolean {
  return row.status === "NEW_VERSION_AVAILABLE";
}

function normName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9一-鿿]+/g, "");
}

const providerIndex = computed(() => {
  const index = new Map<string, ProviderConfig>();
  for (const provider of providers.value) {
    index.set(normName(provider.name), provider);
    for (const alias of provider.aliases || []) index.set(normName(alias), provider);
  }
  return index;
});

function providerFor(row: AggregatedSoftwareRow): ProviderConfig | undefined {
  return providerIndex.value.get(normName(row.name));
}

function candidateNames(row: AggregatedSoftwareRow): string[] {
  const provider = providerFor(row);
  return unique([row.name, provider?.name, ...(provider?.aliases || [])]);
}

/** 原始文本词边界匹配，避免 node → iNode 这类包含关系误配。 */
function tokenContains(text: string, token: string): boolean {
  const clean = token.toLowerCase().replace(/[^a-z0-9一-鿿]+/g, " ").trim();
  if (clean.length < 4) return false;
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "[\\s\\W_]+");
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i").test(text);
}

/**
 * 已安装项代表性匹配：显示名精确 / 前缀优先，其次词边界包含，matchedType 只作弱证据。
 * 这样既覆盖 7z → 7-Zip、python → Python 3.x，也避免 node → iNode 的宽松误配。
 */
function representativeInstalled(row: AggregatedSoftwareRow, apps: InstalledApp[]): InstalledApp | null {
  const names = candidateNames(row);
  let best: { app: InstalledApp; score: number } | null = null;
  for (const app of apps) {
    const displayName = app.displayName || "";
    const normalizedDisplay = normName(displayName);
    const matchedType = normName(app.matchedType || "");
    let score = 0;
    for (const name of names) {
      const normalizedName = normName(name);
      if (!normalizedName) continue;
      if (normalizedDisplay === normalizedName) score = Math.max(score, 120);
      if (normalizedDisplay.startsWith(normalizedName) && (normalizedName.length >= 3 || /\d/.test(normalizedName))) {
        score = Math.max(score, 110);
      }
      if (tokenContains(displayName, name)) score = Math.max(score, 90);
      if (matchedType === normalizedName) {
        const ambiguousContainment =
          normalizedDisplay.includes(normalizedName)
          && !normalizedDisplay.startsWith(normalizedName)
          && !tokenContains(displayName, name);
        score = Math.max(score, ambiguousContainment ? 60 : 80);
      }
    }
    if (score >= 80 && (!best || score > best.score)) best = { app, score };
  }
  return best?.app || null;
}

const installedBySoftware = computed(() => {
  const map = new Map<string, InstalledApp>();
  for (const row of grouped.value) {
    const app = representativeInstalled(row, installedApps.value);
    if (app) map.set(row.name, app);
  }
  return map;
});

function installedFor(row: AggregatedSoftwareRow): InstalledApp | undefined {
  return installedBySoftware.value.get(row.name);
}

function installedVersionOf(row: AggregatedSoftwareRow): string {
  const app = installedFor(row);
  return app?.installedVersion || app?.version || "";
}

function installedLabel(row: AggregatedSoftwareRow): string {
  const app = installedFor(row);
  if (!app) return "未安装";
  const version = installedVersionOf(row);
  return version ? "已安装 " + version : "已安装";
}

const installedCount = computed(() => categoryRows.value.filter((row) => !!installedFor(row)).length);

// ---------- 图标：真实系统图标优先，提供商 favicon 兜底 ----------

const iconMap = catalogIconMap;
const failedFallbackIcons = ref<Record<string, boolean>>({});

function initialOf(row: AggregatedSoftwareRow): string {
  return row.name ? row.name.charAt(0).toUpperCase() : "?";
}

function faviconUrl(site?: string): string {
  if (!site) return "";
  try {
    const url = new URL(site);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    return url.origin + "/favicon.ico";
  } catch {
    return "";
  }
}

const fallbackIconMap = computed(() => {
  const map: Record<string, string> = {};
  for (const row of categoryRows.value) {
    const site = providerFor(row)?.officialSite || row.records[0]?.officialSite;
    const url = faviconUrl(site);
    if (url) map[row.name] = url;
  }
  return map;
});

function iconOf(row: AggregatedSoftwareRow): string {
  if (iconMap.value[row.name]) return iconMap.value[row.name];
  return failedFallbackIcons.value[row.name] ? "" : fallbackIconMap.value[row.name] || "";
}

function onIconError(name: string) {
  if (iconMap.value[name]) {
    delete iconMap.value[name];
    return;
  }
  failedFallbackIcons.value = { ...failedFallbackIcons.value, [name]: true };
}

async function loadIcons() {
  const requests = categoryRows.value.flatMap((row) => {
    const app = installedFor(row);
    return app?.displayName ? [{ name: row.name, displayName: app.displayName }] : [];
  });
  await loadCatalogSystemIcons(requests);
}

// ---------- 可下载版本：只展示尚未下载的版本 ----------

const expandedName = ref("");
const versionCache = ref<Record<string, VersionInfo[]>>({});
const versionLoading = ref<Record<string, boolean>>({});
const versionError = ref<Record<string, string>>({});
let versionRequest = 0;

function versionKey(row: AggregatedSoftwareRow): string {
  return row.name + "\u0000" + (row.source || "");
}

function normalizedVersion(version: string): string {
  return version.trim().toLowerCase().replace(/^v(?=\d)/, "");
}

function downloadableVersions(row: AggregatedSoftwareRow): VersionInfo[] {
  const local = new Set(
    [...row.localVersions, row.activeVersion || ""].filter(Boolean).map(normalizedVersion),
  );
  const sourceBacked = !!row.source && row.source !== "registry";
  return (versionCache.value[versionKey(row)] || []).filter(
    (version) => !local.has(normalizedVersion(version.version))
      && (sourceBacked || !!version.downloadUrl),
  );
}

function versionLoadingFor(row: AggregatedSoftwareRow): boolean {
  return !!versionLoading.value[versionKey(row)];
}

function versionErrorFor(row: AggregatedSoftwareRow): string {
  return versionError.value[versionKey(row)] || "";
}

function versionSummary(row: AggregatedSoftwareRow): string {
  const key = versionKey(row);
  if (versionLoading.value[key]) return "正在读取版本目录…";
  if (versionError.value[key]) return versionError.value[key];
  return downloadableVersions(row).length + " 个可下载版本";
}

async function loadVersions(row: AggregatedSoftwareRow) {
  const key = versionKey(row);
  const request = ++versionRequest;
  versionLoading.value = { ...versionLoading.value, [key]: true };
  versionError.value = { ...versionError.value, [key]: "" };
  try {
    const source = row.source && row.source !== "registry" ? row.source : undefined;
    const catalog = await getVersions(row.name, 100, source);
    if (request !== versionRequest || expandedName.value !== row.name) return;
    versionCache.value = { ...versionCache.value, [key]: catalog.versions || [] };
  } catch (error) {
    if (request !== versionRequest || expandedName.value !== row.name) return;
    versionError.value = { ...versionError.value, [key]: "版本查询失败: " + errMsg(error) };
  } finally {
    if (request === versionRequest) {
      versionLoading.value = { ...versionLoading.value, [key]: false };
    }
  }
}

function toggleVersions(row: AggregatedSoftwareRow) {
  if (!hasUpdate(row)) return;
  if (expandedName.value === row.name) {
    expandedName.value = "";
    versionRequest++;
    return;
  }
  expandedName.value = row.name;
  if (!(versionKey(row) in versionCache.value)) void loadVersions(row);
}

async function downloadVersion(row: AggregatedSoftwareRow, version: VersionInfo) {
  if (isDownloading(row.name)) return;
  swMsg.value = "正在提交下载任务：" + row.name + " " + version.version;
  try {
    // VersionInfo.source 在 registry 目录里是发布页 URL，不是 PackageSource.id；
    // 只有清单记录里的 npm/maven/winget 等真实源标识才允许回传。
    const source = row.source && row.source !== "registry" ? row.source : undefined;
    const job = await startDownloadJob(row.name, version.version, { source });
    swMsg.value = job ? "已提交下载任务 " + job.id + "：" + job.title : row.name + " 已在下载中";
    router.push("/jobs");
  } catch (error) {
    swMsg.value = "提交失败: " + errMsg(error);
    ElMessage.error(swMsg.value);
  }
}

// ---------- 详情与环境切换 ----------

const detailVisible = ref(false);
const detailName = ref("");
const detail = ref<SoftwareDetail | null>(null);
const detailRows = ref<SoftwareRecord[]>([]);

const detailTableRows = computed(() => detailRows.value as unknown as Record<string, unknown>[]);
const detailColumns = computed<ReTableColumn[]>(() => [
  {
    prop: "localVersion",
    label: "本地版本",
    width: 110,
    formatter: (row) => asRecord(row).localVersion || "?",
  },
  {
    prop: "latestVersion",
    label: "最新版本",
    width: 110,
    formatter: (row) => asRecord(row).latestVersion || "?",
  },
  { prop: "status", label: "状态", width: 170 },
  {
    prop: "downloadedFile",
    label: "已下载文件",
    minWidth: 150,
    showOverflowTooltip: true,
    formatter: (row) => asRecord(row).downloadedFile || asRecord(row).packageFile || "-",
  },
  { prop: "sha256", label: "SHA-256", minWidth: 190, showOverflowTooltip: true },
]);

function asRecord(row: unknown): SoftwareRecord {
  return row as SoftwareRecord;
}

async function showDetail(name: string) {
  detailName.value = name;
  detailRows.value = grouped.value.find((row) => row.name === name)?.records || [];
  detail.value = null;
  detailVisible.value = true;
  try {
    detail.value = await getSoftwareDetail(name);
  } catch (error) {
    ElMessage.warning("详情公共信息查询失败: " + errMsg(error));
  }
}

const versionVisible = ref(false);
const versionName = ref("");
const switching = ref("");
const verMsg = ref("");
const verMsgCls = computed(() => (verMsg.value.includes("失败") ? "err" : verMsg.value ? "ok" : ""));

const versionRows = computed(() =>
  (grouped.value.find((row) => row.name === versionName.value)?.records || []) as unknown as Record<string, unknown>[],
);

const versionColumns = computed<ReTableColumn[]>(() => [
  { prop: "localVersion", label: "版本", width: 140 },
  { prop: "status", label: "状态", width: 120 },
  { prop: "file", label: "本地文件", minWidth: 260, showOverflowTooltip: true },
  { prop: "ops", label: "操作", width: 120, fixed: "right" },
]);

function fileOf(record: SoftwareRecord): string {
  return record.downloadedFile || record.packageFile || "-";
}

function isActiveVersion(record: SoftwareRecord): boolean {
  return !!record.localVersion && activeMap.value[versionName.value] === record.localVersion;
}

function showLocalVersions(name: string) {
  versionName.value = name;
  verMsg.value = "";
  versionVisible.value = true;
}

async function useVersion(record: SoftwareRecord) {
  const version = record.localVersion || "";
  verMsg.value = "正在切换到 " + version + "…";
  switching.value = version;
  try {
    await selectVersion(versionName.value, version);
    verMsg.value = versionName.value + " 已切换到 " + version;
    await loadAll(true);
  } catch (error) {
    verMsg.value = "切换失败: " + errMsg(error);
    ElMessage.error(verMsg.value);
  } finally {
    switching.value = "";
  }
}

// ---------- 页面扩展操作 ----------

async function loadAll(force = false) {
  loading.value = true;
  try {
    const snapshot = await loadCatalogSnapshot(force);
    software.value = snapshot.software;
    installedApps.value = snapshot.installedApps;
    providers.value = snapshot.providers;
    activeMap.value = snapshot.activeMap;
    const expandedRow = grouped.value.find((row) => row.name === expandedName.value);
    if (expandedName.value && (!expandedRow || !hasUpdate(expandedRow))) {
      expandedName.value = "";
    }
    void loadIcons();
  } catch (error) {
    swMsg.value = "清单加载失败: " + errMsg(error);
  } finally {
    loading.value = false;
  }
}

async function doCheck() {
  checkSubmitting.value = true;
  try {
    const job = await submitJob({ type: "check" });
    swMsg.value = "已提交检查任务 " + job.id + "，请到「任务」页查看进度";
    router.push("/jobs");
  } catch (error) {
    swMsg.value = "提交失败: " + errMsg(error);
  } finally {
    checkSubmitting.value = false;
  }
}

async function doUpdate() {
  const pending = categoryRows.value.filter((row) => hasUpdate(row));
  if (!pending.length) {
    ElMessage.info("当前没有可更新的" + categoryLabel.value);
    return;
  }
  try {
    await ElMessageBox.confirm(
      "确认提交下载全部可更新" + categoryLabel.value + "？共 " + pending.length + " 项，将逐项联网下载新版本安装包，进度可在「任务」页查看。",
      "下载全部更新",
      { type: "warning", confirmButtonText: "确认下载", cancelButtonText: "取消" },
    );
  } catch {
    return;
  }
  updateSubmitting.value = true;
  try {
    let submitted = 0;
    for (const row of pending) {
      try {
        if (await startDownloadJob(row.name, row.latestVersions[0] || null, { source: row.source })) submitted++;
      } catch (error) {
        ElMessage.error(row.name + " 提交失败: " + errMsg(error));
      }
    }
    if (submitted) {
      swMsg.value = "已提交 " + submitted + " 个下载任务";
      router.push("/jobs");
    }
  } finally {
    updateSubmitting.value = false;
  }
}

async function doInit() {
  let rename = "";
  try {
    const result = await ElMessageBox.prompt(
      "可选：手工改名映射，格式 旧名=新名,旧名2=新名2（留空=自动规整）",
      "init 目录规整",
      { confirmButtonText: "开始 init", cancelButtonText: "取消", inputValue: "" },
    );
    rename = (result.value || "").trim();
  } catch {
    return;
  }
  const body: { online: boolean; rename?: Record<string, string> } = { online: true };
  if (rename) {
    body.rename = {};
    for (const pair of rename.split(",")) {
      const index = pair.indexOf("=");
      if (index > 0) body.rename[pair.slice(0, index).trim()] = pair.slice(index + 1).trim();
    }
  }
  swMsg.value = "初始化中…";
  initSubmitting.value = true;
  try {
    const result = await initDir(body);
    swMsg.value = "init 完成：" + result.configs.length + " 个类型，配置写入 " + result.configFile;
    await loadAll(true);
  } catch (error) {
    swMsg.value = "init 失败: " + errMsg(error);
  } finally {
    initSubmitting.value = false;
  }
}

function dlText(name: string): string {
  const task = downloads.active[name];
  if (task) {
    if (task.state === "QUEUED") return "排队中";
    return "下载中" + (task.message ? " · " + task.message : "");
  }
  const row = grouped.value.find((item) => item.name === name);
  return row ? statusText(row.status) : "-";
}

async function downloadLatest(row: AggregatedSoftwareRow) {
  swMsg.value = "正在提交下载任务：" + row.name;
  try {
    const job = await startDownloadJob(row.name, row.latestVersions[0] || null, { source: row.source });
    if (!job) {
      swMsg.value = row.name + " 已在下载中";
      router.push("/jobs");
      return;
    }
    swMsg.value = "已提交下载任务 " + job.id + "：" + job.title;
    router.push("/jobs");
  } catch (error) {
    swMsg.value = "提交失败: " + errMsg(error);
    ElMessage.error(swMsg.value);
  }
}

watch(
  () => downloads.settled,
  () => {
    void loadAll(true);
  },
);

onMounted(loadAll);
</script>
