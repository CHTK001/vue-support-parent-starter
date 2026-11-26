<template>
  <div class="up-page">
    <!-- 统计条：四项指标（替代顶部渐变缎带） -->
    <div class="up-stat-row">
      <div class="up-stat">
        <span class="up-stat-value">{{ status?.softwareCount ?? '-' }}</span>
        <span class="up-stat-label">清单软件</span>
      </div>
      <div class="up-stat is-ok">
        <span class="up-stat-value">{{ status?.installedCount ?? '-' }}</span>
        <span class="up-stat-label">已安装</span>
      </div>
      <div class="up-stat is-run">
        <span class="up-stat-value">{{ updCount }}</span>
        <span class="up-stat-label">可更新</span>
      </div>
      <div class="up-stat">
        <span class="up-stat-value">{{ multiCount }}</span>
        <span class="up-stat-label">多版本软件</span>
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

    <!-- 工具栏：ReSearch（名称）+ 页面级操作放 title-extra -->
    <ReSearch
      v-model="searchModel"
      :filters="searchFilters"
      title="软件目录"
      @search="applySearch"
      @reset="applySearch"
    >
      <template #title-extra>
        <el-button :loading="checkSubmitting" @click="doCheck">联网检查更新</el-button>
        <el-button type="primary" :loading="updateSubmitting" @click="doUpdate">下载全部更新</el-button>
        <el-button :loading="initSubmitting" @click="doInit">init 目录规整</el-button>
      </template>
      <template #footer>
        <span class="up-msg" :class="msgCls">{{ swMsg }}</span>
      </template>
    </ReSearch>

    <!-- 数据卡：只列需要更新的软件，操作列 square 按钮常显（详情 / 下载） -->
    <el-card shadow="never" class="up-data-card">
      <div class="up-table-wrap">
        <ReTable
          :data="listRows"
          :columns="listColumns"
          :loading="loading"
          :settings="{ border: false }"
          :config="{ pagination: { enable: false }, toolbar: { enable: false }, selection: { enable: false } }"
          empty-text="软件目录里没有软件。先到「系统设置」确认软件目录，再到「任务」页提交联网检查。"
          :layout-table="{ fill: true }"
          table-id="update-software"
        >
          <template #col-name="{ row }">
            <span class="up-name-cell">
              <img v-if="iconOf(row)" class="up-logo" :src="iconOf(row)" :alt="asRow(row).name" />
              <span v-else class="up-logo-fallback">{{ initialOf(row) }}</span>
              <span class="up-name-text">{{ asRow(row).name }}</span>
            </span>
            <el-tag v-if="asRow(row).activeVersion" class="up-active-tag" type="primary" effect="light" size="small">
              当前 {{ asRow(row).activeVersion }}
            </el-tag>
            <el-tag v-if="asRow(row).records.length > 1" class="up-active-tag" type="info" effect="plain" size="small">
              {{ asRow(row).records.length }} 个包
            </el-tag>
          </template>
          <template #col-category="{ row }">
            <el-tag class="up-src-tag" :type="asRow(row).category === 'library' ? 'warning' : 'primary'" effect="plain" size="small">
              {{ asRow(row).category === "library" ? "动态库" : "软件" }}
            </el-tag>
          </template>
          <template #col-platform="{ row }">
            <el-tag class="up-src-tag" type="info" effect="plain" size="small">
              {{ platformText(asRow(row).platform) }}
            </el-tag>
          </template>
          <template #col-status="{ row }">
            <span class="up-st">
              <i class="up-dot" :class="dlDot(asRow(row).name)" />
              {{ dlText(asRow(row).name) }}
            </span>
            <div v-if="asRow(row).errors.length" class="up-meta up-err">{{ asRow(row).errors.join('；') }}</div>
          </template>
          <template #col-ops="{ row }">
            <div class="up-ops">
              <ReButton
                layout="square"
                icon="View"
                type="default"
                tip="详情"
                @click="showDetail(asRow(row).name)"
              />
              <ReButton
                layout="square"
                icon="Switch"
                type="default"
                tip="版本与环境切换"
                @click="showVersions(asRow(row).name)"
              />
              <ReButton
                layout="square"
                icon="Download"
                type="primary"
                tip="下载最新版到软件目录"
                :loading="isDownloading(asRow(row).name)"
                @click="downloadLatest(asRow(row))"
              />
            </div>
          </template>
        </ReTable>
      </div>
    </el-card>

    <!-- 软件详情（原静态页 alert 的等价弹窗）：公共信息 + 同名多包明细 -->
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

    <!-- 版本与环境切换：目录内该软件的已下载版本，切换「当前使用」（node / java 等多版本环境） -->
    <el-dialog v-model="versionVisible" :title="'版本与环境切换：' + versionName" width="780px">
      <div class="up-meta up-ver-note">
        切换会把该版本登记为「当前使用」，并在 .updater/current 下重建入口文件；
        后续安装 / 取用都指向这个版本。
      </div>
      <ReTable
        :data="versionRows"
        :columns="versionColumns"
        :settings="{ border: true }"
        :config="{ pagination: { enable: false }, toolbar: { enable: false }, selection: { enable: false } }"
        empty-text="该软件还没有本地版本记录，先下载一次安装包。"
        :layout-table="{ fill: false, minHeight: 0 }"
        table-id="update-software-versions"
      >
        <template #col-version="{ row }">
          <span class="up-name-cell">
            <span class="up-name-text">{{ asRecord(row).localVersion || "?" }}</span>
            <el-tag v-if="isActiveVersion(asRecord(row))" type="primary" effect="light" size="small">
              当前使用
            </el-tag>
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
 * 软件目录页（方案 A：统计条 + ReSearch 工具栏 + 全宽清单表）
 *
 * 对应旧静态页 tab-software：列出设定软件目录里的全部软件，支持联网检查、
 * 下载全部更新、init 目录规整、单软件详情、下载最新版、版本与环境切换
 * （node / java 等多版本软件切换「当前使用」，对应后端 /api/use）。下载提交为
 * 异步任务后跳转「任务」页看进度，本页行级 loading 由跨页下载状态驱动，
 * 直到任务完成或取消。任务类操作提交后跳转「任务」页查看进度。
 *
 * 指标全部来自真实接口（/api/status 的 softwareCount / installedCount 与清单聚合出的
 * 状态计数）。软件列展示注册表解析出的系统真实图标：先经 /api/installed 的 matchedType
 * 找到该类型的已安装项显示名，再由 /api/installed/icons（后端 SPI 按 DisplayIcon /
 * InstallLocation 提取）取图标，无归属或解析失败的软件走字母占位。
 */
import { computed, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { ElMessage, ElMessageBox } from "element-plus";
import {
  getSoftware,
  getSoftwareDetail,
  getStatus,
  getInstalled,
  getInstalledIcons,
  initDir,
  createJob,
  selectVersion,
  type SoftwareRecord,
  type SoftwareDetail,
  type UpdateStatus,
  type InstalledApp,
} from "@/api/update";
import { errMsg } from "@/api/http";
import { statusDot, statusText } from "@/utils/tags";
import { startDownloadJob, downloads, isDownloading, activeDownloadCount } from "@/utils/downloads";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";
import ReSearch from "@repo/ui/re-search";
import ReButton from "@repo/ui/re-button";

const router = useRouter();

const status = ref<UpdateStatus | null>(null);
const software = ref<SoftwareRecord[]>([]);
const loading = ref(false);
const checkSubmitting = ref(false);
const updateSubmitting = ref(false);
const initSubmitting = ref(false);
const swMsg = ref("");
const msgCls = computed(() => (swMsg.value.startsWith("失败") || swMsg.value.includes("失败") ? "err" : swMsg.value ? "ok" : ""));

/** 状态聚合优先级：越靠前越需要用户关注（也被过滤下拉复用，须先于 searchFilters 声明） */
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

// ---------- ReSearch 过滤（本地实时过滤，值变化即生效） ----------

const searchModel = ref<Record<string, unknown>>({ keyword: "", status: "", category: "" });

const searchFilters = [
  { key: "keyword", label: "软件名", type: "input" as const, placeholder: "按软件名过滤（本地过滤，不发请求）" },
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
  {
    key: "status",
    label: "状态",
    type: "select" as const,
    placeholder: "全部状态",
    options: STATUS_PRIORITY.map((s) => ({ label: statusText(s), value: s })),
  },
];

/** 平台显示名（后端 platform 是小写标识） */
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

function platformText(p?: string): string {
  if (!p) return "-";
  return PLATFORM_LABEL[p] || p;
}

/** 点搜索 / 重置时的回调（过滤本身由 computed 随 modelValue 实时生效） */
function applySearch() {
  /* 本地过滤已实时响应 modelValue，这里保留扩展点 */
}

const detailVisible = ref(false);
const detailName = ref("");
const detail = ref<SoftwareDetail | null>(null);
/** 详情弹窗的包明细：同一软件名下的全部清单记录（前端聚合，不依赖 detail 接口的单条命中） */
const detailRows = ref<SoftwareRecord[]>([]);

// ---------- 版本与环境切换弹窗 ----------

const versionVisible = ref(false);
const versionName = ref("");
const switching = ref("");
const verMsg = ref("");
const verMsgCls = computed(() => (verMsg.value.includes("失败") ? "err" : verMsg.value ? "ok" : ""));

/** 当前弹窗软件的本地版本记录（含未下载成功的记录，状态列可辨） */
const versionRows = computed(() =>
  (grouped.value.find((g) => g.name === versionName.value)?.records ?? []) as unknown as Record<string, unknown>[],
);

const versionColumns = computed<ReTableColumn[]>(() => [
  { prop: "localVersion", label: "版本", width: 140 },
  { prop: "status", label: "状态", width: 120 },
  { prop: "file", label: "本地文件", minWidth: 260, showOverflowTooltip: true },
  { prop: "ops", label: "操作", width: 120, align: "right", fixed: "right" },
]);

/** 该记录的文件路径（下载过取 downloadedFile，扫描登记的老包取 packageFile） */
function fileOf(r: SoftwareRecord): string {
  return r.downloadedFile || r.packageFile || "-";
}

/** 该记录是否就是当前激活版本 */
function isActiveVersion(r: SoftwareRecord): boolean {
  return !!r.localVersion && activeMap.value[versionName.value] === r.localVersion;
}

/** 打开版本与环境切换弹窗 */
function showVersions(name: string) {
  versionName.value = name;
  verMsg.value = "";
  versionVisible.value = true;
}

/** 切换当前使用版本（后端登记 activeVersions + 重建 .updater/current 入口） */
async function useVersion(r: SoftwareRecord) {
  const version = r.localVersion || "";
  verMsg.value = "正在切换到 " + version + "…";
  switching.value = version;
  try {
    await selectVersion(versionName.value, version);
    verMsg.value = versionName.value + " 已切换到 " + version;
    await loadAll();
  } catch (e) {
    verMsg.value = "切换失败: " + errMsg(e);
    ElMessage.error(verMsg.value);
  } finally {
    switching.value = "";
  }
}

/** name -> 当前激活版本（来自 /api/software 的 activeVersions） */
const activeMap = ref<Record<string, string>>({});

// ---------- 软件图标：经 /api/installed 的 matchedType 归属，取该类型已安装项的注册表真实图标 ----------

const iconMap = ref<Record<string, string>>({});

function iconOf(row: unknown): string {
  return iconMap.value[asRow(row).name] || "";
}

function initialOf(row: unknown): string {
  const n = asRow(row).name;
  return n ? n.charAt(0).toUpperCase() : "?";
}

/** 归一化：小写、去符号（7-Zip → 7zip），用于「显示名确以类型名开头」的保守判定 */
function normName(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9一-鿿]+/g, "");
}

/**
 * 清单类型 → 代表性已安装显示名。
 * 只认 /api/installed 里 matchedType 命中、且显示名归一化后确以类型名开头的项
 * （如 7z → “7-Zip 26.01 (x64)”、python → “Python 3.14.7 (64-bit)”）；
 * 像 node → “iNode智能客户端” 这类后端宽松误配不取图标，宁可用字母占位也不张冠李戴。
 */
function representativeDisplayName(type: string, apps: InstalledApp[]): string | null {
  const t = normName(type);
  if (!t) return null;
  const matched = apps.filter((a) => (a.matchedType || "").toLowerCase() === type.toLowerCase());
  const hit = matched.find((a) => normName(a.displayName || "").startsWith(t));
  return hit ? hit.displayName : null;
}

/** 批量解析清单软件的系统图标（dataURL）；无归属或解析失败的软件走字母占位 */
async function loadIcons() {
  const types = [...new Set(software.value.map((s) => s.name).filter(Boolean))].filter(
    (n) => !(n in iconMap.value),
  );
  if (!types.length) return;
  try {
    const apps = await getInstalled();
    const typeToName: Record<string, string> = {};
    const displayNames: string[] = [];
    for (const t of types) {
      const dn = representativeDisplayName(t, apps);
      if (dn) {
        typeToName[t] = dn;
        displayNames.push(dn);
      }
    }
    if (!displayNames.length) return;
    const r = await getInstalledIcons(displayNames);
    const merged = { ...iconMap.value };
    for (const [t, dn] of Object.entries(typeToName)) {
      const du = r?.[dn];
      if (du) merged[t] = du;
    }
    iconMap.value = merged;
  } catch {
    /* 图标获取失败不阻塞列表：字母占位兜底 */
  }
}

// ---------- ReTable 列定义与行工具（插槽行是 Record<string, unknown>，经工具函数收窄） ----------

const listRows = computed(() => filteredRows.value as unknown as Record<string, unknown>[]);

const listColumns = computed<ReTableColumn[]>(() => [
  { prop: "name", label: "软件", minWidth: 200, showOverflowTooltip: true },
  { prop: "category", label: "分类", width: 96 },
  {
    prop: "platform",
    label: "平台",
    width: 110,
    formatter: (row) => platformText(asRow(row).platform),
  },
  {
    prop: "localVersions",
    label: "本地版本",
    width: 150,
    formatter: (row) => asRow(row).localVersions.join(" / ") || "?",
  },
  {
    prop: "activeVersion",
    label: "当前使用",
    width: 120,
    formatter: (row) => asRow(row).activeVersion || "-",
  },
  {
    prop: "latestVersions",
    label: "最新版本",
    width: 150,
    formatter: (row) => asRow(row).latestVersions.join(" / ") || "?",
  },
  { prop: "status", label: "状态", minWidth: 180 },
  {
    prop: "files",
    label: "已下载文件",
    minWidth: 200,
    showOverflowTooltip: true,
    formatter: (row) => asRow(row).files.join("；") || "-",
  },
  { prop: "ops", label: "操作", width: 150, align: "right", fixed: "right" },
]);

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

function asRow(row: unknown): AggregatedSoftwareRow {
  return row as AggregatedSoftwareRow;
}

function asRecord(row: unknown): SoftwareRecord {
  return row as SoftwareRecord;
}

/** 聚合后的清单行：同一软件名可能对应多条包记录（如 7z 多架构多版本包） */
interface AggregatedSoftwareRow {
  name: string;
  records: SoftwareRecord[];
  activeVersion?: string;
  localVersions: string[];
  latestVersions: string[];
  status: string;
  errors: string[];
  files: string[];
  /** 分类 / 平台 / 包源取自该软件的第一条记录（后端已归一，无空值） */
  category: string;
  platform: string;
  source?: string;
}

/** 按 name 聚合：一个软件一行；多包时版本/文件并列展示，状态取最需关注的一个 */
const grouped = computed<AggregatedSoftwareRow[]>(() => {
  const map = new Map<string, SoftwareRecord[]>();
  for (const r of software.value) {
    const list = map.get(r.name);
    if (list) list.push(r);
    else map.set(r.name, [r]);
  }
  const uniq = (arr: (string | undefined)[]) => [...new Set(arr.filter((x): x is string => !!x))];
  return [...map.entries()].map(([name, records]) => {
    const statuses = records.map((r) => r.status || "").filter(Boolean);
    let status = statuses[0] || "";
    for (const p of STATUS_PRIORITY) {
      if (statuses.includes(p)) {
        status = p;
        break;
      }
    }
    return {
      name,
      records,
      activeVersion: activeMap.value[name],
      localVersions: uniq(records.map((r) => r.localVersion)),
      latestVersions: uniq(records.map((r) => r.latestVersion)),
      status,
      errors: uniq(records.map((r) => r.error)),
      files: uniq(records.map((r) => r.downloadedFile || r.packageFile)),
      category: records[0]?.category || "software",
      platform: records[0]?.platform || "windows",
      source: records[0]?.source,
    };
  });
});

/** 过滤后的行（目录内全部软件；关键字对软件名包含匹配 + 分类/状态精确匹配） */
const filteredRows = computed(() => {
  const q = String(searchModel.value.keyword || "").trim().toLowerCase();
  const st = String(searchModel.value.status || "");
  const cat = String(searchModel.value.category || "");
  return grouped.value.filter((r) => {
    if (st && r.status !== st) return false;
    if (cat && r.category !== cat) return false;
    if (q && !r.name.toLowerCase().includes(q)) return false;
    return true;
  });
});

/** 可更新 / 多版本 / 失败行数（真实数据聚合，不编造） */
const updCount = computed(() => grouped.value.filter((r) => r.status === "NEW_VERSION_AVAILABLE").length);
const multiCount = computed(() => grouped.value.filter((r) => r.localVersions.length > 1).length);
const failCount = computed(
  () => grouped.value.filter((r) => r.status === "CHECK_FAILED" || r.status === "DOWNLOAD_FAILED").length,
);

/** 清单 + 运行状态一起加载（activeVersions 在 /api/software 返回体里） */
async function loadAll() {
  loading.value = true;
  try {
    const [manifest, st] = await Promise.all([getSoftware(), getStatus().catch(() => null)]);
    software.value = manifest.software || [];
    status.value = st;
    activeMap.value = manifest.activeVersions || {};
    void loadIcons();
  } catch (e) {
    swMsg.value = "清单加载失败: " + errMsg(e);
  } finally {
    loading.value = false;
  }
}

/** 提交全量联网检查任务 */
async function doCheck() {
  checkSubmitting.value = true;
  try {
    const j = await createJob({ type: "check" });
    swMsg.value = "已提交检查任务 " + j.id + "，请到「任务 / 定时」页查看进度";
    router.push("/jobs");
  } catch (e) {
    swMsg.value = "提交失败: " + errMsg(e);
  } finally {
    checkSubmitting.value = false;
  }
}

/** 下载全部更新：逐项提交下载任务（任务页可看进度），提交后直接进「任务」页 */
async function doUpdate() {
  const pending = grouped.value
    .filter((r) => r.status === "NEW_VERSION_AVAILABLE")
    .map((r) => ({ name: r.name, source: r.source }));
  if (!pending.length) {
    ElMessage.info("当前没有可更新的软件");
    return;
  }
  try {
    await ElMessageBox.confirm(
      "确认提交下载全部可更新软件？共 " + pending.length + " 项，将逐项联网下载新版本安装包，进度可在「任务」页查看。",
      "下载全部更新",
      { type: "warning", confirmButtonText: "确认下载", cancelButtonText: "取消" },
    );
  } catch {
    return; // 用户取消
  }
  updateSubmitting.value = true;
  try {
    let submitted = 0;
    for (const item of pending) {
      try {
        if (await startDownloadJob(item.name, null, { source: item.source })) submitted++;
      } catch (e) {
        ElMessage.error(item.name + " 提交失败: " + errMsg(e));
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

/** init 目录规整（可选手工改名映射） */
async function doInit() {
  let rename = "";
  try {
    const r = await ElMessageBox.prompt(
      "可选：手工改名映射，格式 旧名=新名,旧名2=新名2（留空=自动规整）",
      "init 目录规整",
      { confirmButtonText: "开始 init", cancelButtonText: "取消", inputValue: "" },
    );
    rename = (r.value || "").trim();
  } catch {
    return; // 用户取消
  }
  const body: { online: boolean; rename?: Record<string, string> } = { online: true };
  if (rename) {
    body.rename = {};
    for (const pair of rename.split(",")) {
      const i = pair.indexOf("=");
      if (i > 0) body.rename[pair.slice(0, i).trim()] = pair.slice(i + 1).trim();
    }
  }
  swMsg.value = "初始化中…";
  initSubmitting.value = true;
  try {
    const res = await initDir(body);
    swMsg.value = "init 完成：" + res.configs.length + " 个类型，配置写入 " + res.configFile;
    await loadAll();
  } catch (e) {
    swMsg.value = "init 失败: " + errMsg(e);
  } finally {
    initSubmitting.value = false;
  }
}

/** 单软件详情弹窗：先展示前端已聚合的包明细，公共信息（激活版本/官网/发布页）异步补齐 */
async function showDetail(name: string) {
  detailName.value = name;
  detailRows.value = grouped.value.find((g) => g.name === name)?.records ?? [];
  detail.value = null;
  detailVisible.value = true;
  try {
    detail.value = await getSoftwareDetail(name);
  } catch (e) {
    ElMessage.warning("详情公共信息查询失败: " + errMsg(e));
  }
}

/** 行内状态文案：下载任务在跑时显示任务态，否则显示清单状态 */
function dlText(name: string): string {
  const t = downloads.active[name];
  if (t) {
    if (t.state === "QUEUED") return "排队中";
    return "下载中" + (t.message ? " · " + t.message : "");
  }
  const row = grouped.value.find((g) => g.name === name);
  return row ? statusText(row.status) : "-";
}

/** 行内状态圆点：下载任务在跑时走运行态圆点 */
function dlDot(name: string): string {
  const t = downloads.active[name];
  if (t) return t.state === "QUEUED" ? "st-off" : "st-info";
  const row = grouped.value.find((g) => g.name === name);
  return statusDot(row?.status);
}

/**
 * 下载单个软件最新版：提交为异步任务并直接进「任务」页（本页行级 loading 由跨页状态驱动）。
 *
 * 包源非 registry 时（npm / Maven / winget 等）带 source 与已知版本，由对应 SPI 源
 * 直接落到配置的软件目录。
 */
async function downloadLatest(row: AggregatedSoftwareRow) {
  const name = row.name;
  swMsg.value = "正在提交下载任务：" + name;
  try {
    const j = await startDownloadJob(name, row.latestVersions[0] || null, { source: row.source });
    if (!j) {
      swMsg.value = name + " 已在下载中";
      router.push("/jobs");
      return;
    }
    swMsg.value = "已提交下载任务 " + j.id + "：" + j.title;
    router.push("/jobs");
  } catch (e) {
    swMsg.value = "提交失败: " + errMsg(e);
    ElMessage.error(swMsg.value);
  }
}

/* 任一跨页下载任务结算（完成 / 失败 / 取消）后刷新清单：状态与「可更新」计数随之变化 */
watch(
  () => downloads.settled,
  () => {
    void loadAll();
  },
);

onMounted(loadAll);
</script>
