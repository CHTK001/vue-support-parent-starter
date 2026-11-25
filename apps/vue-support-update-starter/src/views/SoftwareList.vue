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
      <div class="up-stat is-err">
        <span class="up-stat-value">{{ failCount }}</span>
        <span class="up-stat-label">检查 / 下载失败</span>
      </div>
    </div>

    <!-- 工具栏：ReSearch（名称 / 状态）+ 页面级操作放 title-extra -->
    <ReSearch
      v-model="searchModel"
      :filters="searchFilters"
      title="清单过滤"
      @search="applySearch"
      @reset="applySearch"
    >
      <template #title-extra>
        <el-button :loading="checkSubmitting" @click="doCheck">联网检查更新</el-button>
        <el-button type="primary" :loading="updateSubmitting" @click="doUpdate">下载全部更新</el-button>
        <el-button :loading="initSubmitting" @click="doInit">init 目录规整</el-button>
      </template>
      <template #footer>
        <span class="up-meta">
          目录 <b>{{ status?.dir || '-' }}</b>
          · 清单 <b>{{ status?.manifestFile || '-' }}</b>
          · HTTP SPI <b>{{ status?.httpSpi || '-' }}</b>
          · {{ filteredRows.length }} / {{ grouped.length }} 个软件
        </span>
        <span class="up-msg" :class="msgCls">{{ swMsg }}</span>
      </template>
    </ReSearch>

    <!-- 数据卡：高密度清单表，操作列 square 按钮常显（详情 / 下载最新） -->
    <el-card shadow="never" class="up-data-card">
      <div class="up-table-wrap">
        <ReTable
          :data="listRows"
          :columns="listColumns"
          :loading="loading"
          :settings="{ border: false }"
          :config="{ pagination: { enable: false }, toolbar: { enable: false }, selection: { enable: false } }"
          empty-text="清单为空：先 scan/check，或到「搜索」页直接按名下载。"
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
          <template #col-status="{ row }">
            <span class="up-st">
              <i class="up-dot" :class="statusDot(asRow(row).status)" />
              {{ statusText(asRow(row).status) }}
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
                icon="Download"
                type="primary"
                tip="下载最新"
                @click="downloadLatest(asRow(row).name)"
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
  </div>
</template>

<script setup lang="ts">
/**
 * 软件清单页（方案 A：统计条 + ReSearch 工具栏 + 全宽清单表）
 *
 * 对应旧静态页 tab-software：清单表格 + 联网检查 / 下载全部更新 / init 目录规整 /
 * 单软件详情 / 单软件下载最新。任务类操作提交后跳转「任务 / 定时」页查看进度。
 *
 * 指标全部来自真实接口（/api/status 的 softwareCount / installedCount 与清单聚合出的
 * 状态计数）。软件列展示注册表解析出的系统真实图标：先经 /api/installed 的 matchedType
 * 找到该类型的已安装项显示名，再由 /api/installed/icons（后端 SPI 按 DisplayIcon /
 * InstallLocation 提取）取图标，无归属或解析失败的软件走字母占位。
 */
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { ElMessage, ElMessageBox } from "element-plus";
import {
  getSoftware,
  getSoftwareDetail,
  getStatus,
  getInstalled,
  getInstalledIcons,
  downloadSoftware,
  initDir,
  createJob,
  type SoftwareRecord,
  type SoftwareDetail,
  type UpdateStatus,
  type InstalledApp,
} from "@/api/update";
import { errMsg } from "@/api/http";
import { statusDot, statusText } from "@/utils/tags";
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

const searchModel = ref<Record<string, unknown>>({ keyword: "", status: "" });

const searchFilters = [
  { key: "keyword", label: "软件名", type: "input" as const, placeholder: "按软件名过滤（本地过滤，不发请求）" },
  {
    key: "status",
    label: "状态",
    type: "select" as const,
    placeholder: "全部状态",
    options: STATUS_PRIORITY.map((s) => ({ label: statusText(s), value: s })),
  },
];

/** 点搜索 / 重置时的回调（过滤本身由 computed 随 modelValue 实时生效） */
function applySearch() {
  /* 本地过滤已实时响应 modelValue，这里保留扩展点 */
}

const detailVisible = ref(false);
const detailName = ref("");
const detail = ref<SoftwareDetail | null>(null);
/** 详情弹窗的包明细：同一软件名下的全部清单记录（前端聚合，不依赖 detail 接口的单条命中） */
const detailRows = ref<SoftwareRecord[]>([]);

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
  {
    prop: "localVersions",
    label: "本地版本",
    width: 150,
    formatter: (row) => asRow(row).localVersions.join(" / ") || "?",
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
  { prop: "ops", label: "操作", width: 120, align: "right", fixed: "right" },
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
    };
  });
});

/** 过滤后的行（关键字对软件名包含匹配 + 状态精确匹配） */
const filteredRows = computed(() => {
  const q = String(searchModel.value.keyword || "").trim().toLowerCase();
  const st = String(searchModel.value.status || "");
  return grouped.value.filter((r) => {
    if (st && r.status !== st) return false;
    if (q && !r.name.toLowerCase().includes(q)) return false;
    return true;
  });
});

/** 可更新 / 失败行数（真实数据聚合，不编造） */
const updCount = computed(() => grouped.value.filter((r) => r.status === "NEW_VERSION_AVAILABLE").length);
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

/** 下载全部更新：不走后台任务，逐项调用同步下载接口，直接落盘到配置目录 */
async function doUpdate() {
  const pending = grouped.value.filter((r) => r.status === "NEW_VERSION_AVAILABLE");
  if (!pending.length) {
    ElMessage.info("当前没有可更新的软件");
    return;
  }
  try {
    await ElMessageBox.confirm(
      "确认直接下载全部可更新软件到配置目录？共 " + pending.length + " 项，将逐项联网下载新版本安装包，完成后自动刷新清单。",
      "下载全部更新",
      { type: "warning", confirmButtonText: "确认下载", cancelButtonText: "取消" },
    );
  } catch {
    return; // 用户取消
  }
  updateSubmitting.value = true;
  let ok = 0;
  const failed: string[] = [];
  try {
    for (let i = 0; i < pending.length; i++) {
      const name = pending[i].name;
      swMsg.value = "正在下载 (" + (i + 1) + "/" + pending.length + ")：" + name + " …";
      try {
        const r = await downloadSoftware({ name });
        // 成功口径 = 确实拿到安装包（UPDATED/UP_TO_DATE 或有 downloadedFile）；
        // NEEDS_MANUAL（无直链）/DOWNLOAD_FAILED/请求异常都计入失败并附原因
        if (r.status === "UPDATED" || r.status === "UP_TO_DATE" || r.downloadedFile) ok++;
        else failed.push(name + "（" + (r.error || r.status || "未获取到安装包") + "）");
      } catch (e) {
        failed.push(name + "（" + errMsg(e) + "）");
      }
      await loadAll(); // 每项落盘后刷新清单，状态实时可见
    }
    if (failed.length) {
      swMsg.value = "下载完成：成功 " + ok + " 个，失败 " + failed.length + " 个";
      ElMessage.error(swMsg.value + "：" + failed.slice(0, 5).join("；") + (failed.length > 5 ? " 等" : ""));
    } else {
      swMsg.value = "下载完成：成功 " + ok + " 个，安装包已保存到配置目录";
      ElMessage.success(swMsg.value);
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

/** 下载单个软件最新版 */
async function downloadLatest(name: string) {
  swMsg.value = "下载 " + name + " 最新版…";
  try {
    const r = await downloadSoftware({ name });
    swMsg.value = name + " -> " + (r.status || "-") + (r.downloadedFile ? "（" + r.downloadedFile + "）" : "");
    if (r.status === "DOWNLOAD_FAILED") ElMessage.error(swMsg.value);
    await loadAll();
  } catch (e) {
    swMsg.value = "下载失败: " + errMsg(e);
  }
}

onMounted(loadAll);
</script>
