<template>
  <div class="up-page">
    <!-- 统计条：六个可点指标即快捷视图，点击即切过滤（替代顶部渐变 KPI 缎带） -->
    <div class="up-stat-row">
      <button
        v-for="k in kpis"
        :key="k.key"
        type="button"
        class="up-stat up-stat-btn"
        :class="[k.tone, { active: activeViewKey === k.key }]"
        :title="'切换到视图：' + k.label"
        @click="applyView(k)"
      >
        <span class="up-stat-value">{{ k.value }}</span>
        <span class="up-stat-label">{{ k.label }}</span>
      </button>
    </div>

    <!-- 工具栏：页面操作与搜索 / 重置并排；状态过滤由指标卡承接。 -->
    <ReSearch
      v-model="searchModel"
      :filters="searchFilters"
      title="已安装过滤"
      @search="onSearchChanged"
      @reset="onSearchReset"
    >
      <template #actions>
        <el-button :disabled="syncing" @click="loadInstalled">刷新枚举</el-button>
        <el-button :loading="syncing" @click="doSync">同步到清单</el-button>
        <el-button type="primary" :loading="checkSubmitting" @click="doInstalledCheck">检查更新</el-button>
      </template>
      <template #footer>
        <span class="up-msg" :class="msgCls">{{ insMsg }}</span>
      </template>
    </ReSearch>

    <!-- 数据卡：高密度全宽表格，操作列 square 按钮常显（单行检查更新）；显示名列带注册表真实图标 -->
    <el-card shadow="never" class="up-data-card">
      <div class="up-table-wrap">
        <ReTable
          ref="tableRef"
          :loader="loadPage"
          :params="pageQuery"
          :columns="columns"
          :settings="{ border: false }"
          :pagination="true"
          :config="{ toolbar: { enable: false }, selection: { enable: false }, pagination: { pageSize: 20, pageSizes: [20, 50, 100, 200] } }"
          empty-text="未枚举到已安装软件。"
          :layout-table="{ fill: true }"
          table-id="update-installed"
          v-model:page="page"
          v-model:page-size="size"
        >
          <template #col-displayName="{ row }">
            <span class="up-name-cell">
              <img v-if="iconOf(row)" class="up-logo" :src="iconOf(row)" :alt="nameOf(row)" />
              <span v-else class="up-logo-fallback">{{ initialOf(row) }}</span>
              <span class="up-name-text">{{ nameOf(row) }}</span>
            </span>
          </template>
          <template #col-status="{ row }">
            <span class="up-st">
              <i class="up-dot" :class="rowDownload(row) ? 'st-info' : dotCls(row)" />
              {{ rowDownload(row) ? downloadLabel(rowDownload(row)!.name) : statusLabel(row) }}
            </span>
          </template>
          <template #col-ops="{ row }">
            <div class="up-ops">
              <ReButton
                layout="square"
                icon="RefreshRight"
                type="primary"
                tip="检查更新"
                :loading="rowChecking === nameOf(row)"
                @click="doRowCheck(row)"
              />
              <ReButton
                layout="square"
                icon="Download"
                type="success"
                tip="安装 / 切换版本"
                :disabled="!asApp(row).matchedType"
                :loading="!!rowDownload(row)"
                @click="openInstallVersions(row)"
              />
            </div>
          </template>
        </ReTable>
      </div>
    </el-card>

    <el-dialog v-model="installVersionsVisible" :title="'安装 / 切换版本：' + installTargetName" width="640px">
      <p class="up-meta">选择版本会执行该版本安装器，由安装器更新系统实际版本与环境；不会只改更新器记录。</p>
      <div v-if="installVersionsLoading" class="up-inline-empty">正在获取可用版本…</div>
      <div v-else class="up-install-versions">
        <div class="up-install-version up-install-version--latest">
          <div class="up-install-version__body">
            <strong>最新版</strong>
            <span class="up-meta">由安装源解析当前最新版本</span>
          </div>
          <ReButton type="primary" icon="Download" @click="installVersion(null)">安装最新版</ReButton>
        </div>
        <div v-if="installVersionsError" class="up-inline-empty up-err">{{ installVersionsError }}</div>
        <template v-else>
          <div v-for="version in installVersions" :key="version.version" class="up-install-version">
            <div class="up-install-version__body">
              <strong>{{ version.version }}</strong>
              <span class="up-meta">{{ fmtDate(version.publishedAt) || "发布时间未提供" }} · {{ version.source || "包源" }}</span>
            </div>
            <el-tag v-if="isInstalledVersion(version)" type="success" effect="plain" size="small">已安装</el-tag>
            <ReButton
              type="primary"
              icon="Download"
              :disabled="isInstalledVersion(version) || !!rowDownload(installTarget)"
              @click="installVersion(version.version)"
            >
              安装 / 切换
            </ReButton>
          </div>
        </template>
      </div>
      <template #footer>
        <el-button @click="installVersionsVisible = false">关闭</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
/**
 * 已安装软件页（方案 A：可点统计条 + ReSearch 工具栏 + 全宽分页表）
 *
 * 六个可点指标（全部 / 仅可更新 / 已是最新 / 检查失败 / 未知状态 / 未识别类型）
 * 即快捷视图，点击即切过滤；ReSearch 承担关键字与识别类型过滤；状态过滤由
 * 指标卡承接。操作列 square 按钮常显（单行检查更新）。
 *
 * 指标计数来自真实后端：并行 getInstalledPage({page:1,size:1}) 取 total
 * （跟随 q / matched，不跟随 status）；「未知状态」= 全部 − 三类已知状态
 * （真实差值，不编造接口不存在的字段）。
 */
import { computed, onMounted, reactive, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { ElMessage, ElMessageBox } from "element-plus";
import {
  getInstalled,
  getInstalledPage,
  getInstalledIcons,
  getVersions,
  syncInstalled,
  type InstalledApp,
  type VersionInfo,
} from "@/api/update";
import { errMsg } from "@/api/http";
import { fmtDate } from "@/utils/tags";
import { downloads, downloadFor, downloadLabel, startDownloadJob } from "@/utils/downloads";
import { submitJob } from "@/utils/jobs";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn, ReTableLoadParams, RePageResult } from "@repo/ui/re-table";
import ReSearch from "@repo/ui/re-search";
import ReButton from "@repo/ui/re-button";

const router = useRouter();

const items = ref<InstalledApp[]>([]);
const total = ref(0);
const pages = ref(1);
const page = ref(1);
const size = ref(20);
const syncing = ref(false);
const checkSubmitting = ref(false);
const rowChecking = ref("");
const insMsg = ref("");
const msgCls = ref("");

/** ReTable 实例：数据变化后用 goto(1) 绕读缓存强制回第 1 页取新数 */
const tableRef = ref<InstanceType<typeof ReTable> | null>(null);

// ---------- ReSearch 过滤（关键字 / 识别类型；状态过滤由指标卡承接） ----------

const searchModel = ref<Record<string, unknown>>({ keyword: "", matched: "" });
/** 指标卡设定的状态过滤（不在 ReSearch 里暴露，保持六卡即视图的口径） */
const activeStatus = ref("");

const searchFilters = [
  { key: "keyword", label: "关键字", type: "input" as const, placeholder: "按名称 / 发布者 / 类型过滤" },
  {
    key: "matched",
    label: "识别类型",
    type: "select" as const,
    placeholder: "识别与否不限",
    options: [
      { label: "已识别类型", value: "yes" },
      { label: "未识别类型", value: "no" },
    ],
  },
];

/** 已提交查询条件快照：提交（搜索 / 重置 / 指标卡）后这里变化才触发 ReTable 回第 1 页重查 */
const pageQuery = reactive({ q: "", status: "", matched: "" });

function commitQuery() {
  pageQuery.q = String(searchModel.value.keyword || "").trim();
  pageQuery.matched = String(searchModel.value.matched || "");
  pageQuery.status = activeStatus.value;
}

/** ReSearch 搜索 / 过滤值变化：提交条件并重算指标 */
function onSearchChanged() {
  commitQuery();
  void loadCounts();
}

/** ReSearch 重置：回到「全部」视图 */
function onSearchReset() {
  activeStatus.value = "";
  commitQuery();
  void loadCounts();
}

// ---------- ReTable 列定义与行工具（插槽行是 Record<string, unknown>，经工具函数收窄） ----------

const columns = computed<ReTableColumn[]>(() => [
  { prop: "displayName", label: "显示名", minWidth: 220 },
  {
    prop: "installedVersion",
    label: "已装版本",
    width: 120,
    formatter: (row) => {
      const r = asApp(row);
      return r.installedVersion || r.version || "?";
    },
  },
  {
    prop: "latestVersion",
    label: "最新版本",
    width: 120,
    formatter: (row) => asApp(row).latestVersion || "-",
  },
  { prop: "status", label: "状态", width: 120 },
  {
    prop: "matchedType",
    label: "识别类型",
    width: 110,
    formatter: (row) => asApp(row).matchedType || "-",
  },
  {
    prop: "publisher",
    label: "发布者",
    minWidth: 150,
    showOverflowTooltip: true,
    formatter: (row) => asApp(row).publisher || "-",
  },
  { prop: "ops", label: "操作", width: 130, fixed: "right" },
]);

function asApp(row: unknown): InstalledApp {
  return row as InstalledApp;
}

function nameOf(row: unknown): string {
  return (row as InstalledApp).displayName || "";
}

function initialOf(row: unknown): string {
  const n = nameOf(row);
  return n ? n.charAt(0).toUpperCase() : "?";
}

// ---------- 软件图标：按当前页批量取注册表真实图标（失败静默，字母占位） ----------

const iconMap = ref<Record<string, string>>({});

function iconOf(row: unknown): string {
  return iconMap.value[nameOf(row)] || "";
}

async function loadIconsForCurrentPage() {
  const names = [...new Set(items.value.map((i) => i.displayName).filter(Boolean))];
  const missing = names.filter((n) => !(n in iconMap.value));
  if (!missing.length) return;
  try {
    const r = await getInstalledIcons(missing);
    iconMap.value = { ...iconMap.value, ...(r || {}) };
  } catch {
    /* 图标获取失败不阻塞列表：字母占位兜底 */
  }
}

// ---------- 快捷视图 / KPI 指标（可点统计条，同一套键） ----------

const counts = reactive({ all: 0, upd: 0, latest: 0, failed: 0, unknown: 0, unmatched: 0 });

/** 六个可点指标：key 与激活态判定共用；status=UNKNOWN 由后端特判匹配空状态 */
const kpis = computed(() => [
  { key: "all", label: "全部软件", value: counts.all, status: "", matched: "", tone: "" },
  { key: "upd", label: "仅可更新", value: counts.upd, status: "NEW_VERSION_AVAILABLE", matched: "", tone: "is-run" },
  { key: "latest", label: "已是最新", value: counts.latest, status: "UP_TO_DATE", matched: "", tone: "is-ok" },
  { key: "failed", label: "检查失败", value: counts.failed, status: "CHECK_FAILED", matched: "", tone: "is-err" },
  { key: "unknown", label: "未知状态", value: counts.unknown, status: "UNKNOWN", matched: "", tone: "" },
  { key: "unmatched", label: "未识别类型", value: counts.unmatched, status: "", matched: "no", tone: "" },
]);

/** 当前激活的指标（由筛选条件反推） */
const activeViewKey = computed(() => {
  const s = activeStatus.value;
  const m = String(searchModel.value.matched || "");
  if (m === "no" && !s) return "unmatched";
  if (s === "NEW_VERSION_AVAILABLE") return "upd";
  if (s === "UP_TO_DATE") return "latest";
  if (s === "CHECK_FAILED") return "failed";
  if (s === "UNKNOWN") return "unknown";
  if (!s && !m) return "all";
  return "";
});

// ---------- 数据加载 ----------

/** ReTable 远程分页 loader：页码 / 页大小真值由组件传入；出错置状态消息后 rethrow（组件 emit load-error） */
async function loadPage({ page: p, pageSize, params }: ReTableLoadParams): Promise<RePageResult> {
  try {
    const r = await getInstalledPage({
      page: p,
      size: pageSize,
      q: (params.q as string) || undefined,
      status: (params.status as string) || undefined,
      matched: (params.matched as string) || undefined,
    });
    items.value = r.items || [];
    total.value = r.total ?? 0;
    pages.value = r.pages ?? 1;
    msgCls.value = "";
    insMsg.value = "";
    void loadIconsForCurrentPage();
    return { total: total.value, items: (r.items || []) as unknown as Record<string, unknown>[] };
  } catch (e) {
    insMsg.value = "查询失败: " + errMsg(e);
    msgCls.value = "err";
    throw e;
  }
}

/** KPI 计数：并行取各类 total（跟随 q / matched，不跟随 status） */
async function loadCounts() {
  const base = {
    page: 1,
    size: 1,
    q: String(searchModel.value.keyword || "").trim() || undefined,
    matched: String(searchModel.value.matched || "") || undefined,
  };
  const [all, upd, latest, failed, unmatched] = await Promise.allSettled([
    getInstalledPage({ ...base }),
    getInstalledPage({ ...base, status: "NEW_VERSION_AVAILABLE" }),
    getInstalledPage({ ...base, status: "UP_TO_DATE" }),
    getInstalledPage({ ...base, status: "CHECK_FAILED" }),
    getInstalledPage({ ...base, matched: "no" }),
  ]);
  const numOf = (r: PromiseSettledResult<{ total: number }>) =>
    r.status === "fulfilled" ? r.value.total ?? 0 : 0;
  counts.all = numOf(all);
  counts.upd = numOf(upd);
  counts.latest = numOf(latest);
  counts.failed = numOf(failed);
  counts.unmatched = numOf(unmatched);
  // 「未知状态」= 全部 − 三类已知状态（真实差值，不为负）
  counts.unknown = Math.max(0, counts.all - counts.upd - counts.latest - counts.failed);
}

// ---------- 交互 ----------

/** 点指标 = 切快捷视图：设置 status / matched 过滤（当前已输入未提交的 q 一并生效），条件变化由 ReTable 自动回第 1 页重查 */
function applyView(view: { status: string; matched: string }) {
  activeStatus.value = view.status;
  searchModel.value.matched = view.matched;
  commitQuery();
}

/** 枚举注册表（全量），随后刷新分页与指标 */
async function loadInstalled() {
  insMsg.value = "枚举注册表中…";
  msgCls.value = "";
  try {
    const list = (await getInstalled()) || [];
    insMsg.value =
      "枚举到 " + list.length + " 项（其中 " + list.filter((a) => a.matchedType).length + " 项识别出类型），已刷新";
    msgCls.value = "ok";
    await Promise.all([tableRef.value?.goto(1), loadCounts()]);
  } catch (e) {
    insMsg.value = "枚举失败: " + errMsg(e);
    msgCls.value = "err";
  }
}

/** 同步已安装清单（写入操作，先确认） */
async function doSync() {
  try {
    await ElMessageBox.confirm(
      "将把本机枚举到的已安装软件同步到清单 manifest，是否继续？",
      "同步到清单",
      { confirmButtonText: "同步", cancelButtonText: "取消", type: "info" },
    );
  } catch {
    return; // 用户取消
  }
  syncing.value = true;
  insMsg.value = "同步中…";
  msgCls.value = "";
  try {
    const r = await syncInstalled();
    insMsg.value = "已同步 " + r.synced + " 项到 " + r.manifestFile;
    msgCls.value = "ok";
    await Promise.all([tableRef.value?.goto(1), loadCounts()]);
  } catch (e) {
    insMsg.value = "同步失败: " + errMsg(e);
    msgCls.value = "err";
  } finally {
    syncing.value = false;
  }
}

/** 全量更新检查（可限定范围，支持通配符），提交后跳任务页 */
async function doInstalledCheck() {
  let only = "";
  try {
    const r = await ElMessageBox.prompt(
      "检查范围（支持通配符，如 7z*；留空 = 全部已识别类型）",
      "检查已装软件更新",
      { confirmButtonText: "提交检查", cancelButtonText: "取消", inputValue: "" },
    );
    only = (r.value || "").trim();
  } catch {
    return; // 用户取消
  }
  checkSubmitting.value = true;
  try {
    const j = await submitJob({ type: "installed-check", only });
    insMsg.value = "已提交检查任务 " + j.id + "，请到「任务 / 定时」页查看进度";
    msgCls.value = "ok";
    void router.push("/jobs");
  } catch (e) {
    insMsg.value = "提交失败: " + errMsg(e);
    msgCls.value = "err";
  } finally {
    checkSubmitting.value = false;
  }
}

/** 单行「检查更新」：按显示名限定范围（先确认，写入类操作） */
async function doRowCheck(row: unknown) {
  const target = row as InstalledApp;
  try {
    await ElMessageBox.confirm(
      "对「" + target.displayName + "」发起一次更新检查？",
      "检查更新",
      { confirmButtonText: "提交检查", cancelButtonText: "取消", type: "info" },
    );
  } catch {
    return; // 用户取消
  }
  rowChecking.value = target.displayName;
  try {
    const j = await submitJob({ type: "installed-check", only: target.displayName });
    insMsg.value = "已提交检查任务 " + j.id + "，请到「任务 / 定时」页查看进度";
    msgCls.value = "ok";
    void router.push("/jobs");
  } catch (e) {
    insMsg.value = "提交失败: " + errMsg(e);
    msgCls.value = "err";
  } finally {
    rowChecking.value = "";
  }
}

// ---------- 跨页下载 / 安装（下载对应版本后后台静默安装） ----------

/** 行级状态键：同一 displayName 的不同识别类型互不干扰 */
function insKey(row: unknown): string {
  return "ins:" + nameOf(row);
}

function rowDownload(row: unknown) {
  return downloadFor(insKey(row), asApp(row).matchedType);
}

const installVersionsVisible = ref(false);
const installTarget = ref<InstalledApp | null>(null);
const installTargetName = ref("");
const installVersions = ref<VersionInfo[]>([]);
const installVersionsLoading = ref(false);
const installVersionsError = ref("");

/**
 * 选择版本后直接安装：更新包下载到系统设置里的临时目录，
 * 下载完成后后端立即静默安装；安装器串行执行。
 */
async function openInstallVersions(row: unknown) {
  const app = row as InstalledApp;
  const name = app.matchedType;
  if (!name) {
    ElMessage.error("该行未识别出软件类型，无法选择安装版本");
    return;
  }
  installTarget.value = app;
  installTargetName.value = app.displayName;
  installVersions.value = [];
  installVersionsError.value = "";
  installVersionsVisible.value = true;
  installVersionsLoading.value = true;
  try {
    const catalog = await getVersions(name, 100);
    installVersions.value = catalog.versions || [];
  } catch (e) {
    installVersionsError.value = "版本获取失败: " + errMsg(e);
  } finally {
    installVersionsLoading.value = false;
  }
}

function normalizedVersion(value?: string | null): string {
  return String(value || "").trim().toLowerCase().replace(/^v(?=\d)/, "");
}

function isInstalledVersion(version: VersionInfo): boolean {
  const installed = normalizedVersion(installTarget.value?.installedVersion || installTarget.value?.version);
  return !!installed && installed === normalizedVersion(version.version);
}

async function installVersion(version?: string | null) {
  const app = installTarget.value;
  const name = app?.matchedType;
  if (!app || !name) return;
  try {
    const job = await startDownloadJob(name, version || null, { install: true, key: insKey(app) });
    if (!job) return; // 同名任务已在跑，按钮为 loading 态
    installVersionsVisible.value = false;
    insMsg.value = "已提交安装任务 " + job.id + "，请到「任务」页查看进度";
    msgCls.value = "ok";
    void router.push("/jobs");
  } catch (e) {
    insMsg.value = "提交失败: " + errMsg(e);
    msgCls.value = "err";
    ElMessage.error(insMsg.value);
  }
}

// ---------- 展示映射 ----------

const STATUS_LABELS: Record<string, string> = {
  NEW_VERSION_AVAILABLE: "有新版本",
  UP_TO_DATE: "已最新",
  CHECK_FAILED: "检查失败",
  INSTALLED: "已安装",
  UNKNOWN: "未知",
};

/** 状态中文标签：空状态按是否识别出类型兜底为 已安装 / 未知（与旧页口径一致） */
function statusLabel(row: unknown): string {
  const r = row as InstalledApp;
  const s = r.status || (r.matchedType ? "INSTALLED" : "UNKNOWN");
  return STATUS_LABELS[s] ?? s;
}

/** 状态圆点配色（koi 令牌）：警示 / 成功 / 失败 / 已安装 / 未知 */
function dotCls(row: unknown): string {
  const r = row as InstalledApp;
  const s = r.status || (r.matchedType ? "INSTALLED" : "UNKNOWN");
  switch (s) {
    case "NEW_VERSION_AVAILABLE":
      return "st-warn";
    case "UP_TO_DATE":
      return "st-ok";
    case "CHECK_FAILED":
      return "st-err";
    case "INSTALLED":
      return "st-info";
    default:
      return "st-off";
  }
}

onMounted(() => {
  // 列表首取由 ReTable 远程模式挂载时自动完成，这里只补 KPI 计数
  void loadCounts();
});

watch(() => downloads.settled, () => {
  void Promise.all([tableRef.value?.goto(1), loadCounts()]);
});
</script>
