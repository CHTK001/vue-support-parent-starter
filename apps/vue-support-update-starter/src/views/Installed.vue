<template>
  <div class="up-page">
    <!-- 顶部渐变 KPI 缎带：标题 + 全局操作 + 六个可点指标（指挥台签名元素） -->
    <section class="up-ribbon">
      <div class="up-ribbon-top">
        <div class="up-ribbon-head">
          <h2 class="up-ribbon-title">已安装软件</h2>
          <p class="up-ribbon-sub">指挥台 · 本机软件全景与更新状态一屏总览</p>
        </div>
        <div class="up-ribbon-actions">
          <el-button class="up-ghost-btn" :disabled="syncing" @click="loadInstalled">刷新枚举</el-button>
          <el-button class="up-ghost-btn" :loading="syncing" @click="doSync">同步到清单</el-button>
          <el-button class="up-solid-btn" :loading="checkSubmitting" @click="doInstalledCheck">检查更新</el-button>
        </div>
      </div>

      <div class="up-kpis">
        <button
          v-for="k in kpis"
          :key="k.key"
          type="button"
          class="up-kpi"
          :class="{ active: activeViewKey === k.key }"
          @click="applyView(k)"
        >
          <span class="up-kpi-value">{{ k.value }}</span>
          <span class="up-kpi-label">{{ k.label }}</span>
        </button>
      </div>
    </section>

    <!-- 过滤条：关键字 + 识别类型 + 查询 + 状态消息（组件自带内边距，外层不叠）；页大小由 ReTable 分页条自带 -->
    <el-card shadow="never" class="up-filter-card">
      <div class="up-toolbar">
        <el-input
          v-model="query.q"
          class="up-q"
          placeholder="按名称 / 发布者 / 类型过滤"
          clearable
          @keyup.enter="onFilterChanged"
          @clear="onFilterChanged"
        />
        <el-select
          v-model="query.matched"
          class="up-matched"
          placeholder="识别与否不限"
          clearable
          @change="onMatchedChanged"
        >
          <el-option label="已识别类型" value="yes" />
          <el-option label="未识别类型" value="no" />
        </el-select>
        <el-button type="primary" @click="onFilterChanged">查询</el-button>
        <span class="up-msg" :class="msgCls">{{ insMsg }}</span>
      </div>
    </el-card>

    <!-- 高密度全宽表格（ReTable）：行悬停展开「检查更新」操作；显示名列带注册表真实图标 -->
    <el-card shadow="never" class="up-data-card">
      <div class="up-table-wrap">
        <ReTable
          ref="tableRef"
          :loader="loadPage"
          :params="pageQuery"
          :columns="columns"
          :settings="{ border: false }"
          :pagination="true"
          :config="{ toolbar: { enable: false }, pagination: { pageSize: 20, pageSizes: [20, 50, 100, 200] } }"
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
              <i class="up-dot" :class="dotCls(row)" />
              {{ statusLabel(row) }}
            </span>
          </template>
          <template #col-ops="{ row }">
            <span class="up-row-actions">
              <el-button
                link
                type="primary"
                size="small"
                :loading="rowChecking === nameOf(row)"
                @click="doRowCheck(row)"
              >检查更新</el-button>
            </span>
          </template>
        </ReTable>
      </div>
    </el-card>
  </div>
</template>

<script setup lang="ts">
/**
 * 已安装软件页 —— 「指挥台」布局（V1，设计稿 temp/up-accept/installed-designs.html）
 *
 * 顶部渐变 KPI 缎带承担全部概况：六个可点指标（全部 / 仅可更新 / 已是最新 /
 * 检查失败 / 未知状态 / 未识别类型）即快捷视图，点击即切过滤；缎带右侧为全局
 * 操作（刷新枚举 / 同步到清单 / 检查更新）。下方是高密度全宽表格，行悬停展开
 * 单行「检查更新」；无侧栏、无 header，视线始终留在数据上。
 *
 * 指标计数来自真实后端：并行 getInstalledPage({page:1,size:1}) 取 total
 * （跟随 q / matched，不跟随 status）；「未知状态」= 全部 − 三类已知状态
 * （真实差值，不编造接口不存在的字段）。
 */
import { computed, onMounted, reactive, ref } from "vue";
import { useRouter } from "vue-router";
import { ElMessageBox } from "element-plus";
import {
  getInstalled,
  getInstalledPage,
  getInstalledIcons,
  syncInstalled,
  createJob,
  type InstalledApp,
} from "@/api/update";
import { errMsg } from "@/api/http";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn, ReTableLoadParams, RePageResult } from "@repo/ui/re-table";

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

const query = reactive({ q: "", status: "", matched: "" });

/** ReTable 实例：数据变化后用 goto(1) 绕读缓存强制回第 1 页取新数 */
const tableRef = ref<InstanceType<typeof ReTable> | null>(null);

/** 已提交查询条件快照：q 每击键只改表单态，提交（查询 / 回车 / 清空 / 识别类型 / 指标）后这里变化才触发 ReTable 回第 1 页重查 */
const pageQuery = reactive({ q: "", status: "", matched: "" });

function commitQuery() {
  pageQuery.q = query.q.trim();
  pageQuery.status = query.status;
  pageQuery.matched = query.matched;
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
  { prop: "ops", label: "操作", width: 110, align: "right" },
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

// ---------- 快捷视图 / KPI 指标（同一套键，缎带上一体呈现） ----------

const counts = reactive({ all: 0, upd: 0, latest: 0, failed: 0, unknown: 0, unmatched: 0 });

/** 六个可点指标：key 与激活态判定共用；status=UNKNOWN 由后端特判匹配空状态 */
const kpis = computed(() => [
  { key: "all", label: "全部软件", value: counts.all, status: "", matched: "" },
  { key: "upd", label: "仅可更新", value: counts.upd, status: "NEW_VERSION_AVAILABLE", matched: "" },
  { key: "latest", label: "已是最新", value: counts.latest, status: "UP_TO_DATE", matched: "" },
  { key: "failed", label: "检查失败", value: counts.failed, status: "CHECK_FAILED", matched: "" },
  { key: "unknown", label: "未知状态", value: counts.unknown, status: "UNKNOWN", matched: "" },
  { key: "unmatched", label: "未识别类型", value: counts.unmatched, status: "", matched: "no" },
]);

/** 当前激活的指标（由筛选条件反推） */
const activeViewKey = computed(() => {
  const s = query.status || "";
  const m = query.matched || "";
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
    insMsg.value = "过滤后 " + total.value + " 项 · 第 " + r.page + " / " + pages.value + " 页";
    msgCls.value = "ok";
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
    q: query.q.trim() || undefined,
    matched: query.matched || undefined,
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
  query.status = view.status;
  query.matched = view.matched;
  commitQuery();
}

/** 关键字 / 识别类型变化：提交条件（ReTable 自动回第 1 页重查），指标同步重算 */
function onFilterChanged() {
  commitQuery();
  void loadCounts();
}

/** el-select clearable 清空后值为 undefined，归一回空串再走统一入口 */
function onMatchedChanged() {
  query.matched = query.matched || "";
  onFilterChanged();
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
    const j = await createJob({ type: "installed-check", only });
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
    const j = await createJob({ type: "installed-check", only: target.displayName });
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
</script>

<style scoped>
/* 页面私有的控件宽度：视觉系统（缎带 / 指标 / 卡片 / 状态点）在 styles/common.css */
.up-q {
  width: 260px;
}

.up-matched {
  width: 150px;
}

@media (max-width: 640px) {
  .up-q,
  .up-matched {
    width: 100%;
  }
}
</style>
