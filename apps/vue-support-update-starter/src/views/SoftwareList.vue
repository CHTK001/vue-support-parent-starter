<template>
  <div class="up-page">
    <!-- 顶部渐变缎带：标题 + 全局操作 + 四项指标（与「已安装软件」同一指挥台风格） -->
    <section class="up-ribbon">
      <div class="up-ribbon-top">
        <div class="up-ribbon-head">
          <h2 class="up-ribbon-title">软件清单</h2>
          <p class="up-ribbon-sub">清单 · 本地包与更新状态，同名多包聚合为一行</p>
        </div>
        <div class="up-ribbon-actions">
          <el-button class="up-ghost-btn" @click="doCheck">联网检查更新</el-button>
          <el-button class="up-solid-btn" @click="doUpdate">下载全部更新</el-button>
          <el-button class="up-ghost-btn" @click="doInit">init 目录规整</el-button>
        </div>
      </div>

      <div class="up-kpis">
        <div class="up-kpi">
          <span class="up-kpi-value">{{ status?.softwareCount ?? '-' }}</span>
          <span class="up-kpi-label">清单软件</span>
        </div>
        <div class="up-kpi">
          <span class="up-kpi-value">{{ status?.installedCount ?? '-' }}</span>
          <span class="up-kpi-label">已安装</span>
        </div>
        <div class="up-kpi">
          <span class="up-kpi-value">{{ updCount }}</span>
          <span class="up-kpi-label">可更新</span>
        </div>
        <div class="up-kpi">
          <span class="up-kpi-value">{{ failCount }}</span>
          <span class="up-kpi-label">检查 / 下载失败</span>
        </div>
      </div>
    </section>

    <!-- 过滤条：目录概况 + 名称过滤 + 状态消息 -->
    <el-card shadow="never" class="up-filter-card">
      <div class="up-filter-stack">
        <div class="up-meta">
          目录 <b>{{ status?.dir || '-' }}</b>
          <span class="sep">·</span>清单 <b>{{ status?.manifestFile || '-' }}</b>
          <span class="sep">·</span>HTTP SPI <b>{{ status?.httpSpi || '-' }}</b>
        </div>
        <div class="up-toolbar">
          <el-input
            v-model="swQ"
            class="up-q"
            placeholder="按软件名过滤（本地过滤，不发请求）"
            clearable
          />
          <span class="up-msg">{{ filteredRows.length }} / {{ grouped.length }} 个软件</span>
          <span class="up-msg" :class="msgCls">{{ swMsg }}</span>
        </div>
      </div>
    </el-card>

    <!-- 数据卡：高密度清单表，行悬停展开「详情 / 下载最新」 -->
    <el-card shadow="never" class="up-data-card">
      <el-table
        :data="filteredRows"
        v-loading="loading"
        size="small"
        empty-text="清单为空：先 scan/check，或到「搜索」页直接按名下载。"
      >
        <el-table-column label="软件" min-width="200" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="up-name">{{ row.name }}</span>
            <el-tag v-if="row.activeVersion" class="up-active-tag" type="primary" effect="light" size="small">
              当前 {{ row.activeVersion }}
            </el-tag>
            <el-tag v-if="row.records.length > 1" class="up-active-tag" type="info" effect="plain" size="small">
              {{ row.records.length }} 个包
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="本地版本" width="150">
          <template #default="{ row }">{{ row.localVersions.join(' / ') || '?' }}</template>
        </el-table-column>
        <el-table-column label="最新版本" width="150">
          <template #default="{ row }">{{ row.latestVersions.join(' / ') || '?' }}</template>
        </el-table-column>
        <el-table-column label="状态" min-width="180">
          <template #default="{ row }">
            <span class="up-st">
              <i class="up-dot" :class="statusDot(row.status)" />
              {{ statusText(row.status) }}
            </span>
            <div v-if="row.errors.length" class="up-meta up-err">{{ row.errors.join('；') }}</div>
          </template>
        </el-table-column>
        <el-table-column label="已下载文件" min-width="220" show-overflow-tooltip>
          <template #default="{ row }">{{ row.files.join('；') || '-' }}</template>
        </el-table-column>
        <el-table-column label="操作" width="170" fixed="right" align="right">
          <template #default="{ row }">
            <span class="up-row-actions">
              <el-button link type="primary" size="small" @click="showDetail(row.name)">详情</el-button>
              <el-button link type="primary" size="small" @click="downloadLatest(row.name)">下载最新</el-button>
            </span>
          </template>
        </el-table-column>
      </el-table>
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
        <el-table :data="detailRows" size="small" border>
          <el-table-column label="本地版本" width="110">
            <template #default="{ row }">{{ row.localVersion || '?' }}</template>
          </el-table-column>
          <el-table-column label="最新版本" width="110">
            <template #default="{ row }">{{ row.latestVersion || '?' }}</template>
          </el-table-column>
          <el-table-column label="状态" width="170">
            <template #default="{ row }">
              <span class="up-st">
                <i class="up-dot" :class="statusDot(row.status)" />
                {{ statusText(row.status) }}
              </span>
            </template>
          </el-table-column>
          <el-table-column label="已下载文件" min-width="150" show-overflow-tooltip>
            <template #default="{ row }">{{ row.downloadedFile || row.packageFile || '-' }}</template>
          </el-table-column>
          <el-table-column label="SHA-256" min-width="190" show-overflow-tooltip>
            <template #default="{ row }"><span class="up-mono">{{ row.sha256 || '-' }}</span></template>
          </el-table-column>
        </el-table>
      </div>
      <template #footer>
        <el-button @click="detailVisible = false">关闭</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
/**
 * 软件清单页
 *
 * 对应旧静态页 tab-software：清单表格 + 联网检查 / 下载全部更新 / init 目录规整 /
 * 单软件详情 / 单软件下载最新。任务类操作提交后跳转「任务 / 定时」页查看进度。
 *
 * 视觉与「已安装软件」指挥台一致：渐变缎带承担操作与概况，指标全部来自真实接口
 * （/api/status 的 softwareCount / installedCount 与清单聚合出的状态计数），
 * 下面是过滤条与高密度清单表。
 */
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { ElMessage, ElMessageBox } from "element-plus";
import {
  getSoftware,
  getSoftwareDetail,
  getStatus,
  downloadSoftware,
  initDir,
  createJob,
  type SoftwareRecord,
  type SoftwareDetail,
  type UpdateStatus,
} from "@/api/update";
import { errMsg } from "@/api/http";
import { statusDot, statusText } from "@/utils/tags";

const router = useRouter();

const status = ref<UpdateStatus | null>(null);
const software = ref<SoftwareRecord[]>([]);
const loading = ref(false);
const swMsg = ref("");
const msgCls = computed(() => (swMsg.value.startsWith("失败") || swMsg.value.includes("失败") ? "err" : swMsg.value ? "ok" : ""));

/** 本地名称过滤（不发请求，仅对已加载清单收窄） */
const swQ = ref("");

const detailVisible = ref(false);
const detailName = ref("");
const detail = ref<SoftwareDetail | null>(null);
/** 详情弹窗的包明细：同一软件名下的全部清单记录（前端聚合，不依赖 detail 接口的单条命中） */
const detailRows = ref<SoftwareRecord[]>([]);

/** name -> 当前激活版本（来自 /api/software 的 activeVersions） */
const activeMap = ref<Record<string, string>>({});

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

/** 状态聚合优先级：越靠前越需要用户关注 */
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

/** 过滤后的行（关键字对软件名做包含匹配） */
const filteredRows = computed(() => {
  const q = swQ.value.trim().toLowerCase();
  if (!q) return grouped.value;
  return grouped.value.filter((r) => r.name.toLowerCase().includes(q));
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
  } catch (e) {
    swMsg.value = "清单加载失败: " + errMsg(e);
  } finally {
    loading.value = false;
  }
}

/** 提交全量联网检查任务 */
async function doCheck() {
  try {
    const j = await createJob({ type: "check" });
    swMsg.value = "已提交检查任务 " + j.id + "，请到「任务 / 定时」页查看进度";
    router.push("/jobs");
  } catch (e) {
    swMsg.value = "提交失败: " + errMsg(e);
  }
}

/** 提交全量更新任务（需确认） */
async function doUpdate() {
  try {
    await ElMessageBox.confirm(
      "确认下载全部更新？将逐项联网解析并下载新版本安装包到工作目录。",
      "下载全部更新",
      { type: "warning", confirmButtonText: "确认下载", cancelButtonText: "取消" },
    );
  } catch {
    return; // 用户取消
  }
  try {
    const j = await createJob({ type: "update" });
    swMsg.value = "已提交更新任务 " + j.id + "，请到「任务 / 定时」页查看进度";
    router.push("/jobs");
  } catch (e) {
    swMsg.value = "提交失败: " + errMsg(e);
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
  try {
    const res = await initDir(body);
    swMsg.value = "init 完成：" + res.configs.length + " 个类型，配置写入 " + res.configFile;
    await loadAll();
  } catch (e) {
    swMsg.value = "init 失败: " + errMsg(e);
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

<style scoped>
.up-q {
  width: 320px;
}

@media (max-width: 640px) {
  .up-q {
    width: 100%;
  }
}
</style>