<template>
  <div class="up-page">
    <div class="up-stat-row">
      <div class="up-stat">
        <span class="up-stat-value">{{ localResults.length }}</span>
        <span class="up-stat-label">本次本机命中</span>
      </div>
      <div class="up-stat">
        <span class="up-stat-value">{{ snapshot.records.length }}</span>
        <span class="up-stat-label">部署记录</span>
      </div>
      <div class="up-stat is-ok">
        <span class="up-stat-value">{{ installedCount }}</span>
        <span class="up-stat-label">部署完整</span>
      </div>
      <div class="up-stat is-err">
        <span class="up-stat-value">{{ issueCount }}</span>
        <span class="up-stat-label">缺失 / 被修改</span>
      </div>
      <div class="up-stat" :class="engineAvailable ? 'is-run' : 'is-err'">
        <span class="up-stat-value">{{ engineAvailable ? engineLabel : "不可用" }}</span>
        <span class="up-stat-label">本机快速检索引擎</span>
      </div>
    </div>

    <div class="up-split-layout up-software-layout up-library-layout" :style="{ '--up-rail-width': railWidth + 'px' }">
      <section class="up-object-list" aria-label="动态库列表">
        <div class="up-object-list__head">
          <span>{{ modeLabel }}</span>
          <span>{{ currentRows.length }}</span>
        </div>
        <div class="up-library-modes">
          <ReSegmented v-model="modeValue" :options="modeOptions" />
        </div>

        <div v-if="(loading || scanning) && !currentRows.length" class="up-inline-empty">
          {{ scanning ? "正在使用 Native 引擎扫描本机动态库…" : "正在读取动态库…" }}
        </div>
        <div v-else-if="!currentRows.length" class="up-inline-empty">{{ emptyText }}</div>
        <div v-else class="up-object-list__items">
          <button
            v-for="row in currentRows"
            :key="rowKey(row)"
            type="button"
            class="up-object-item"
            :class="{ 'is-active': selectedKey === rowKey(row) }"
            :aria-pressed="selectedKey === rowKey(row)"
            @click="selectedKey = rowKey(row)"
          >
            <span class="up-logo-fallback">{{ initialOf(rowName(row)) }}</span>
            <span class="up-object-item__body">
              <span class="up-object-item__title">{{ rowName(row) }}</span>
              <span class="up-object-item__meta">{{ rowMeta(row) }}</span>
              <span class="up-object-item__meta">{{ rowSub(row) }}</span>
            </span>
            <span v-if="mode === 'managed'" class="up-st">
              <i class="up-dot" :class="libraryDot(managedRecord(row).status)" />
              {{ libraryStateText(managedRecord(row).status) }}
            </span>
          </button>
        </div>

        <div class="up-toolbar up-left-toolbar">
          <ReButton type="primary" :loading="scanning" :disabled="!engineAvailable" @click="scanLocalAll">
            扫描本机动态库
          </ReButton>
          <ReButton :disabled="!engineAvailable" @click="openSearch('local')">按名称检索</ReButton>
          <ReButton @click="openSearch('online')">缺库下载</ReButton>
          <ReButton @click="openInstall()">手动安装</ReButton>
          <ReButton :loading="loading" @click="load">刷新</ReButton>
          <span v-if="pageMsg" class="up-msg" :class="msgCls">{{ pageMsg }}</span>
        </div>
      </section>

      <ReRailSplit
        v-model:width="railWidth"
        class="up-rail-split"
        storage-key="update.library.rail.width.v1"
        :min="240"
        :max="520"
        :default-width="330"
        :right-min="420"
        label="拖拽调整动态库列表宽度"
      />

      <el-card shadow="never" class="up-data-card up-detail-card">
        <template v-if="mode === 'managed' && selectedRecord">
          <div class="up-detail-head">
            <h2 class="up-detail-title">{{ selectedRecord.name }}</h2>
            <el-tag :type="libraryTagType(selectedRecord.status)" effect="light">{{ libraryStateText(selectedRecord.status) }}</el-tag>
          </div>
          <p class="up-detail-subtitle">{{ selectedRecord.message }}</p>
          <div class="up-detail-metrics">
            <div class="up-detail-metric">
              <span class="up-detail-metric__label">版本</span>
              <span class="up-detail-metric__value">{{ selectedRecord.version || "—" }}</span>
            </div>
            <div class="up-detail-metric">
              <span class="up-detail-metric__label">来源</span>
              <span class="up-detail-metric__value">{{ selectedRecord.source || "registry" }}</span>
            </div>
            <div class="up-detail-metric">
              <span class="up-detail-metric__label">部署目录</span>
              <span class="up-detail-metric__value up-mono">{{ selectedRecord.targetDir }}</span>
            </div>
            <div class="up-detail-metric">
              <span class="up-detail-metric__label">部署时间</span>
              <span class="up-detail-metric__value">{{ fmtTime(selectedRecord.installedAt) }}</span>
            </div>
          </div>
          <ReTable
            :data="selectedRecord.files as unknown as Record<string, unknown>[]"
            :columns="fileColumns"
            :settings="{ border: true }"
            :config="{ pagination: { enable: false }, toolbar: { enable: false }, selection: { enable: false } }"
            :layout-table="{ fill: false, minHeight: 0 }"
            table-id="update-library-files"
          >
            <template #col-size="{ row }">{{ formatBytes(asFile(row).size) }}</template>
            <template #col-sha256="{ row }"><span class="up-mono">{{ asFile(row).sha256 }}</span></template>
            <template #col-backedUp="{ row }">{{ asFile(row).backedUp ? "已备份" : "无旧文件" }}</template>
          </ReTable>
          <div class="up-detail-actions">
            <el-button type="warning" :loading="repairing" :disabled="selectedRecord.status !== 'MISSING'" @click="repair(selectedRecord)">修复缺失</el-button>
            <el-button type="danger" :loading="removing" @click="remove(selectedRecord)">卸载动态库</el-button>
          </div>
        </template>

        <template v-else-if="mode === 'local' && selectedLocal">
          <div class="up-detail-head">
            <h2 class="up-detail-title">{{ selectedLocal.name }}</h2>
            <el-tag type="success" effect="light">本机已找到</el-tag>
          </div>
          <p class="up-detail-subtitle">来自 {{ engineLabel }} 的真实文件检索结果</p>
          <div class="up-detail-metrics">
            <div class="up-detail-metric">
              <span class="up-detail-metric__label">完整路径</span>
              <span class="up-detail-metric__value up-mono">{{ selectedLocal.path }}</span>
            </div>
            <div class="up-detail-metric">
              <span class="up-detail-metric__label">文件大小</span>
              <span class="up-detail-metric__value">{{ formatBytes(selectedLocal.size) }}</span>
            </div>
            <div class="up-detail-metric">
              <span class="up-detail-metric__label">扩展名</span>
              <span class="up-detail-metric__value">{{ selectedLocal.extension || "—" }}</span>
            </div>
            <div class="up-detail-metric">
              <span class="up-detail-metric__label">修改时间</span>
              <span class="up-detail-metric__value">{{ formatTimestamp(selectedLocal.lastModified) }}</span>
            </div>
          </div>
          <div class="up-detail-actions">
            <el-button @click="copyPath(selectedLocal.path)">复制路径</el-button>
            <el-button type="primary" @click="searchOnlineFromLocal(selectedLocal)">在线查找同名库</el-button>
          </div>
        </template>

        <template v-else-if="mode === 'online' && selectedOnline">
          <div class="up-detail-head">
            <h2 class="up-detail-title">{{ selectedOnline.name }}</h2>
            <el-tag :type="selectedOnline.vendor === 'third-party' ? 'warning' : 'success'" effect="light">
              {{ selectedOnline.vendor === "third-party" ? "三方来源" : "官方来源" }}
            </el-tag>
          </div>
          <p class="up-detail-subtitle">{{ selectedOnline.description || "包源未提供说明" }}</p>
          <div v-if="selectedOnline.sourceWarning" class="up-meta up-err">{{ selectedOnline.sourceWarning }}</div>
          <div class="up-detail-metrics">
            <div class="up-detail-metric">
              <span class="up-detail-metric__label">最新版本</span>
              <span class="up-detail-metric__value">{{ selectedOnline.latestVersion || "待解析" }}</span>
            </div>
            <div class="up-detail-metric">
              <span class="up-detail-metric__label">来源</span>
              <span class="up-detail-metric__value">{{ selectedOnline.provider || selectedOnline.sourceId || "提供商配置" }}</span>
            </div>
            <div class="up-detail-metric">
              <span class="up-detail-metric__label">平台 / 分类</span>
              <span class="up-detail-metric__value">{{ platformText(selectedOnline.platform) }} · 动态库</span>
            </div>
            <div class="up-detail-metric">
              <span class="up-detail-metric__label">区域</span>
              <span class="up-detail-metric__value">{{ selectedOnline.region === "cn" ? "国内" : "国外" }}</span>
            </div>
          </div>
          <div class="up-detail-actions">
            <el-button type="primary" @click="openInstall(selectedOnline)">下载并部署</el-button>
          </div>
        </template>

        <div v-else class="up-inline-empty">选择左侧条目查看真实档案与可执行操作。</div>
      </el-card>
    </div>

    <el-dialog v-model="searchVisible" :title="searchMode === 'local' ? '本机动态库快速检索' : '在线动态库检索'" width="560px">
      <ReSearch
        v-model="searchModel"
        :filters="searchFilters"
        title="检索条件"
        @search="doSearch"
        @reset="resetSearch"
      >
        <template #footer>
          <span class="up-msg" :class="msgCls">{{ searchMsg }}</span>
        </template>
      </ReSearch>
    </el-dialog>

    <el-dialog v-model="installVisible" title="下载并部署动态库" width="620px">
      <el-form label-width="100px">
        <el-form-item label="动态库名称">
          <el-input v-model="installForm.name" placeholder="如 sqlite-dll、openssl、onnxruntime" />
        </el-form-item>
        <el-form-item label="版本">
          <el-input v-model="installForm.version" placeholder="留空下载最新版" clearable />
        </el-form-item>
        <el-form-item label="包源">
          <el-input v-model="installForm.source" placeholder="registry 或 SPI 源标识" />
        </el-form-item>
        <el-form-item label="部署目录">
          <el-select v-model="installForm.targetDir" filterable allow-create default-first-option placeholder="选择或输入真实目录">
            <el-option v-for="target in snapshot.targets" :key="target.id" :label="target.label + ' · ' + target.path" :value="target.path" />
          </el-select>
        </el-form-item>
        <el-form-item label="平铺部署">
          <el-switch v-model="installForm.flatten" />
          <span class="up-meta">关闭时保留归档目录结构；同名文件冲突时请关闭。</span>
        </el-form-item>
        <div class="up-meta up-ver-note">部署前会备份目标目录中的旧文件；失败自动回滚，卸载时优先还原旧文件。</div>
      </el-form>
      <template #footer>
        <el-button @click="installVisible = false">取消</el-button>
        <el-button type="primary" :loading="installing" @click="submitInstall">提交部署任务</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from "vue";
import { useRouter } from "vue-router";
import { ElMessage, ElMessageBox } from "element-plus";
import {
  getLibraries,
  searchLibraries,
  searchSoftware,
  installLibrary,
  repairLibrary,
  removeLibrary,
  type LibraryRecord,
  type LibrarySearchResult,
  type LibrarySnapshot,
  type LibraryFile,
  type SearchEntry,
} from "@/api/update";
import { errMsg } from "@/api/http";
import { fmtTime } from "@/utils/tags";
import { rememberJob, taskState } from "@/utils/jobs";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";
import ReSearch from "@repo/ui/re-search";
import ReRailSplit, { readRailWidth } from "@repo/ui/re-rail-split";
import ReButton from "@repo/ui/re-button";
import ReSegmented from "@repo/ui/re-segmented";

const router = useRouter();
const railWidth = ref(readRailWidth("update.library.rail.width.v1", 330));
const snapshot = ref<LibrarySnapshot>({ records: [], engine: {}, targets: [] });
const loading = ref(false);
const pageMsg = ref("");
const msgCls = computed(() => (pageMsg.value.includes("失败") ? "err" : pageMsg.value ? "ok" : ""));
const mode = ref<"managed" | "local" | "online">("local");
const modeOptions = [
  { label: "本机动态库", value: "local" },
  { label: "缺库下载", value: "online" },
  { label: "部署记录", value: "managed" },
];
const modeValue = computed({
  get: () => mode.value,
  set: (value: string | number | boolean) => {
    mode.value = String(value) as typeof mode.value;
    const rows = currentRows.value;
    selectedKey.value = rows.length ? rowKey(rows[0]) : "";
  },
});
const selectedKey = ref("");
const localResults = ref<LibrarySearchResult[]>([]);
const onlineResults = ref<SearchEntry[]>([]);
const scanning = ref(false);

const engineAvailable = computed(() => snapshot.value.engine.available === true);
const engineLabel = computed(() => String(snapshot.value.engine.label || snapshot.value.engine.id || "未加载"));
const installedCount = computed(() => snapshot.value.records.filter((record) => record.status === "INSTALLED").length);
const issueCount = computed(() => snapshot.value.records.filter((record) => record.status !== "INSTALLED").length);
const modeLabel = computed(() => ({ managed: "部署记录", local: "本机动态库", online: "缺库下载" })[mode.value]);
const emptyText = computed(() => ({
  managed: "还没有部署记录。可先扫描本机动态库，缺库时再在线下载。",
  local: "尚未扫描。点击左下角“扫描本机动态库”使用 Native 引擎查找 DLL。",
  online: "尚未检索。点击左下角“缺库下载”从真实包源查找缺失动态库。",
})[mode.value]);

const currentRows = computed(() => {
  if (mode.value === "managed") return snapshot.value.records;
  if (mode.value === "local") return localResults.value;
  return onlineResults.value;
});

const selectedRecord = computed(() => snapshot.value.records.find((record) => record.id === selectedKey.value) || null);
const selectedLocal = computed(() => localResults.value.find((item) => item.path === selectedKey.value) || null);
const selectedOnline = computed(() => onlineResults.value.find((entry) => onlineKey(entry) === selectedKey.value) || null);

function rowKey(row: LibraryRecord | LibrarySearchResult | SearchEntry): string {
  if ("id" in row) return row.id;
  if ("path" in row) return row.path;
  return onlineKey(row);
}

function onlineKey(entry: SearchEntry): string {
  return (entry.sourceId || entry.source || "registry") + "|" + entry.name;
}

function rowName(row: LibraryRecord | LibrarySearchResult | SearchEntry): string {
  return row.name;
}

function managedRecord(row: LibraryRecord | LibrarySearchResult | SearchEntry): LibraryRecord {
  return row as LibraryRecord;
}

function rowMeta(row: LibraryRecord | LibrarySearchResult | SearchEntry): string {
  if ("id" in row) return (row.version || "版本未知") + " · " + row.targetDir;
  if ("path" in row) return row.path;
  return (row.latestVersion || "版本待解析") + " · " + (row.provider || row.sourceId || "提供商配置");
}

function rowSub(row: LibraryRecord | LibrarySearchResult | SearchEntry): string {
  if ("id" in row) return row.message;
  if ("path" in row) return formatBytes(row.size) + " · " + formatTimestamp(row.lastModified);
  return platformText(row.platform) + " · " + (row.region === "cn" ? "国内" : "国外");
}

function initialOf(name: string): string {
  return name ? name.charAt(0).toUpperCase() : "?";
}

function libraryStateText(status: string): string {
  return ({ INSTALLED: "部署完整", MISSING: "文件缺失", MODIFIED: "已被修改" } as Record<string, string>)[status] || status;
}

function libraryDot(status: string): string {
  return status === "INSTALLED" ? "st-ok" : status === "MODIFIED" ? "st-warn" : "st-err";
}

function libraryTagType(status: string): "success" | "warning" | "danger" {
  return status === "INSTALLED" ? "success" : status === "MODIFIED" ? "warning" : "danger";
}

function platformText(platform?: string): string {
  return ({ windows: "Windows", java: "Java", node: "Node.js", python: "Python", dotnet: ".NET", linux: "Linux", macos: "macOS" } as Record<string, string>)[platform || ""] || platform || "-";
}

function formatBytes(size: number): string {
  if (!Number.isFinite(size) || size < 0) return "—";
  if (size < 1024) return size + " B";
  const units = ["KB", "MB", "GB", "TB"];
  let value = size / 1024;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index++;
  }
  return value.toFixed(value >= 10 ? 1 : 2) + " " + units[index];
}

function formatTimestamp(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "—";
  return fmtTime(new Date(value).toISOString());
}

const fileColumns = computed<ReTableColumn[]>(() => [
  { prop: "relativePath", label: "相对路径", minWidth: 180, showOverflowTooltip: true },
  { prop: "size", label: "大小", width: 90 },
  { prop: "sha256", label: "SHA-256", minWidth: 220, showOverflowTooltip: true },
  { prop: "backedUp", label: "旧文件", width: 90 },
]);

function asFile(row: unknown): LibraryFile {
  return row as LibraryFile;
}

async function load() {
  loading.value = true;
  try {
    snapshot.value = await getLibraries();
    if (mode.value === "managed") selectedKey.value = snapshot.value.records[0]?.id || "";
    pageMsg.value = snapshot.value.records.length + " 条部署记录 · " + engineLabel.value;
  } catch (error) {
    pageMsg.value = "读取失败: " + errMsg(error);
  } finally {
    loading.value = false;
  }
}

const searchVisible = ref(false);
const searchMode = ref<"local" | "online">("local");
const searchModel = ref<Record<string, unknown>>({ keyword: "", root: "", platform: "windows" });
const searchMsg = ref("");
const searching = ref(false);

const searchFilters = computed(() => {
  const common = [{ key: "keyword", label: "名称 / 文件名", type: "input" as const, placeholder: searchMode.value === "local" ? "如 msvcp140*.dll" : "如 sqlite / openssl / onnx" }];
  if (searchMode.value === "local") {
    return [
      ...common,
      {
        key: "root",
        label: "检索目录",
        type: "input" as const,
        placeholder: "留空检索系统目录；可输入应用目录",
      },
    ];
  }
  return [
    ...common,
    {
      key: "platform",
      label: "平台",
      type: "select" as const,
      placeholder: "全部平台",
      options: [
        { label: "Windows", value: "windows" },
        { label: "Java", value: "java" },
        { label: "Node.js", value: "node" },
        { label: "Python", value: "python" },
        { label: ".NET", value: "dotnet" },
        { label: "全部平台", value: "" },
      ],
    },
  ];
});

function openSearch(nextMode: "local" | "online") {
  searchMode.value = nextMode;
  searchModel.value = { keyword: "", root: "", platform: "windows" };
  searchMsg.value = "";
  searchVisible.value = true;
}

function resetSearch() {
  searchModel.value = { keyword: "", root: "", platform: "windows" };
  searchVisible.value = false;
}

async function doSearch() {
  const keyword = String(searchModel.value.keyword || "").trim();
  if (!keyword) {
    searchMsg.value = "请输入动态库名称或文件名";
    return;
  }
  searching.value = true;
  searchMsg.value = "正在检索…";
  try {
    if (searchMode.value === "local") {
      const result = await searchLibraries(keyword, String(searchModel.value.root || ""), 100);
      localResults.value = result.items || [];
      mode.value = "local";
      selectedKey.value = localResults.value[0]?.path || "";
      searchMsg.value = "命中 " + localResults.value.length + " 个文件";
    } else {
      const result = await searchSoftware(keyword, {
        category: "library",
        platform: String(searchModel.value.platform || "") || undefined,
      });
      onlineResults.value = (result || []).filter((entry) => entry.category === "library");
      mode.value = "online";
      selectedKey.value = onlineResults.value[0] ? onlineKey(onlineResults.value[0]) : "";
      searchMsg.value = "命中 " + onlineResults.value.length + " 个包源结果";
    }
    searchVisible.value = false;
  } catch (error) {
    searchMsg.value = "检索失败: " + errMsg(error);
  } finally {
    searching.value = false;
  }
}

async function scanLocalAll() {
  if (!engineAvailable.value || scanning.value) return;
  scanning.value = true;
  pageMsg.value = "正在使用 " + engineLabel.value + " 扫描本机动态库…";
  try {
    const result = await searchLibraries("*.dll", "", 500);
    localResults.value = result.items || [];
    mode.value = "local";
    selectedKey.value = localResults.value[0]?.path || "";
    pageMsg.value = "Native 扫描命中 " + localResults.value.length + " 个动态库"
      + (localResults.value.length >= 500 ? "（已达单次上限 500）" : "");
  } catch (error) {
    pageMsg.value = "扫描失败: " + errMsg(error);
  } finally {
    scanning.value = false;
  }
}

const installVisible = ref(false);
const installing = ref(false);
const installForm = reactive({ name: "", version: "", source: "registry", targetDir: "", flatten: true });

function openInstall(entry?: SearchEntry) {
  installForm.name = entry?.name || "";
  installForm.version = entry?.latestVersion || "";
  installForm.source = entry?.sourceId || entry?.source || "registry";
  installForm.targetDir = "";
  installForm.flatten = true;
  installVisible.value = true;
}

function searchOnlineFromLocal(item: LibrarySearchResult) {
  searchMode.value = "online";
  searchModel.value = {
    keyword: item.name.replace(/\.(dll|so(?:\.\d+)*|dylib)$/i, ""),
    root: "",
    platform: "windows",
  };
  searchMsg.value = "";
  searchVisible.value = true;
}

async function submitInstall() {
  if (!installForm.name.trim() || !installForm.targetDir.trim()) {
    ElMessage.warning("请填写动态库名称和部署目录");
    return;
  }
  installing.value = true;
  try {
    const job = await installLibrary({
      name: installForm.name.trim(),
      version: installForm.version.trim() || undefined,
      source: installForm.source.trim() || "registry",
      targetDir: installForm.targetDir.trim(),
      flatten: installForm.flatten,
    });
    rememberJob(job);
    taskState.lastCreatedId = job.id;
    installVisible.value = false;
    ElMessage.success("已提交部署任务 " + job.id);
    router.push("/jobs");
  } catch (error) {
    ElMessage.error("提交失败: " + errMsg(error));
  } finally {
    installing.value = false;
  }
}

const repairing = ref(false);
const removing = ref(false);

async function repair(record: LibraryRecord) {
  repairing.value = true;
  try {
    const job = await repairLibrary(record.id);
    rememberJob(job);
    taskState.lastCreatedId = job.id;
    ElMessage.success("已提交修复任务 " + job.id);
    router.push("/jobs");
  } catch (error) {
    ElMessage.error("修复提交失败: " + errMsg(error));
  } finally {
    repairing.value = false;
  }
}

async function remove(record: LibraryRecord) {
  try {
    await ElMessageBox.confirm(
      "确认卸载 " + record.name + "？覆盖前备份的旧文件会优先还原；部署后被修改的文件会被拒绝卸载。",
      "卸载动态库",
      { type: "warning", confirmButtonText: "确认卸载", cancelButtonText: "取消" },
    );
  } catch {
    return;
  }
  removing.value = true;
  try {
    const result = await removeLibrary(record.id);
    pageMsg.value = result.message;
    selectedKey.value = "";
    await load();
  } catch (error) {
    ElMessage.error("卸载失败: " + errMsg(error));
  } finally {
    removing.value = false;
  }
}

async function copyPath(path: string) {
  try {
    await navigator.clipboard.writeText(path);
    ElMessage.success("路径已复制");
  } catch {
    ElMessage.warning("复制失败，请手动复制: " + path);
  }
}

void load().then(() => {
  if (engineAvailable.value) void scanLocalAll();
});
</script>
