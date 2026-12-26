<script setup lang="ts">
/**
 * 动态库管理（@pages/software 叶子 /software/libraries）
 *
 * <p>三块（用户 2026-12-x 定版）：</p>
 * <p>① 库目录：下载动态库的落盘目录，默认自动指向当前操作系统的 lib（Windows SystemRoot\System32 等、
 * Linux /usr/lib 等），可填写自定义目录（空串恢复自动）；与「配置管理」的 `software.library.dir`
 * 同键同源；</p>
 * <p>② 本机动态库：扫描生效库目录下的 .dll/.so/.dylib 并支持关键字过滤，用于确认系统缺失/已具备哪些库；</p>
 * <p>③ 在线库下载：列出 category=library 的已启用提供商，先「检查更新」拿到版本清单，再
 * 「下载到库目录」把选中的动态库版本落盘到库目录（复用软件下载链路，含分片/加速/校验）。</p>
 */
import { computed, onMounted, ref } from "vue";
import { message } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReDialog from "@repo/ui/re-dialog";
import ReErrorState from "@repo/ui/re-error-state";
import ReInput from "@repo/ui/re-input";
import ReTable from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import type { ReTableColumn } from "@repo/ui/re-table";
import { useSoftwareEvents } from "../api/softwareEvents";
import {
  checkProvider,
  deleteVersionFile,
  downloadLibraries,
  libraryConfig,
  libraryVersions,
  onlineLibraries,
  saveLibraryDir,
  scanLibraries,
} from "../api/softwareApi";
import { displayName, formatBytes, formatTime } from "../utils/display";
import type {
  LibraryConfigView,
  LocalLibrary,
  SwProvider,
  SwVersion,
} from "../types/software";

defineOptions({ name: "SoftwareLibrariesView" });

/* ==================== ① 库目录 ==================== */

const config = ref<LibraryConfigView | null>(null);
const configLoading = ref(false);
const configError = ref("");
const configBootstrapped = ref(false);
/** 自定义库目录输入框（空 = 自动指向当前操作系统 lib） */
const dirInput = ref("");
const savingDir = ref(false);

async function loadConfig() {
  configLoading.value = true;
  configError.value = "";
  try {
    config.value = await libraryConfig();
    dirInput.value = config.value?.dir ?? "";
  } catch (e) {
    configError.value = (e as Error)?.message ?? "网络异常或服务暂不可用";
  } finally {
    configLoading.value = false;
    configBootstrapped.value = true;
  }
}

const isAutoDir = computed(() => !(config.value?.dir ?? "").trim());

async function saveDir() {
  savingDir.value = true;
  try {
    config.value = await saveLibraryDir(dirInput.value ?? "");
    dirInput.value = config.value?.dir ?? "";
    const target = config.value?.resolvedDir ?? "";
    message.success(
      isAutoDir.value ? `已恢复为自动：${target}` : `已保存库目录：${target}`,
    );
    // 目录变化后本机清单随之变化，立即重扫
    void runScan();
  } catch (e) {
    message.error((e as Error)?.message ?? "保存失败");
  } finally {
    savingDir.value = false;
  }
}

/* ==================== ② 本机动态库 ==================== */

const local = ref<LocalLibrary[]>([]);
const localLoading = ref(false);
const localError = ref("");
const localBootstrapped = ref(false);
const localKeyword = ref("");

async function runScan() {
  localLoading.value = true;
  localError.value = "";
  try {
    local.value = await scanLibraries(localKeyword.value?.trim() || undefined);
  } catch (e) {
    localError.value = (e as Error)?.message ?? "网络异常或服务暂不可用";
  } finally {
    localLoading.value = false;
    localBootstrapped.value = true;
  }
}

/* ==================== ③ 在线库下载 ==================== */

const online = ref<SwProvider[]>([]);
const onlineLoading = ref(false);
const onlineError = ref("");
const onlineBootstrapped = ref(false);
const onlineKeyword = ref("");
const checkBusy = ref<Record<number, boolean>>({});

async function loadOnline() {
  onlineLoading.value = true;
  onlineError.value = "";
  try {
    online.value = await onlineLibraries(
      onlineKeyword.value?.trim() || undefined,
    );
  } catch (e) {
    onlineError.value = (e as Error)?.message ?? "网络异常或服务暂不可用";
  } finally {
    onlineLoading.value = false;
    onlineBootstrapped.value = true;
  }
}

async function doCheck(provider: SwProvider) {
  checkBusy.value[provider.id] = true;
  try {
    const job = await checkProvider(provider.id);
    message.success(`已提交检查任务：${job.title || provider.name}`);
  } catch (e) {
    message.error((e as Error)?.message ?? "检查失败");
  } finally {
    checkBusy.value[provider.id] = false;
  }
}

/* 版本弹窗 */
const versionsVisible = ref(false);
const versionsOf = ref<SwProvider | null>(null);
const versionsList = ref<SwVersion[]>([]);
const versionsLoading = ref(false);
const versionBusy = ref<Record<number, boolean>>({});

/** 版本视图字段（卡片内容由 #view 插槽接管） */
const libraryVersionColumns: ReTableColumn[] = [
  { prop: "version", label: "版本" },
  { prop: "sizeBytes", label: "大小" },
  { prop: "publishedAt", label: "发布时间" },
  { prop: "downloaded", label: "状态" },
];

/** ReTable 统一宽类型入口 */
const libraryVersionRows = computed(
  () => versionsList.value as unknown as Array<Record<string, unknown>>,
);

async function openVersions(provider: SwProvider) {
  versionsOf.value = provider;
  versionsVisible.value = true;
  versionsLoading.value = true;
  versionsList.value = [];
  try {
    versionsList.value = await libraryVersions(provider.id);
  } catch (e) {
    message.error((e as Error)?.message ?? "版本清单加载失败");
  } finally {
    versionsLoading.value = false;
  }
}

function versionsTitle(): string {
  const src = versionsOf.value;
  if (!src) return "动态库版本";
  return `${displayName(src.name, "动态库")} · 版本`;
}

async function doDownload(version: SwVersion) {
  versionBusy.value[version.id] = true;
  try {
    const job = await downloadLibraries([version.id]);
    message.success(`已提交动态库下载任务：${job.title || version.version}`);
    void refreshVersions();
  } catch (e) {
    message.error((e as Error)?.message ?? "下载失败");
  } finally {
    versionBusy.value[version.id] = false;
  }
}

async function removeVersionFile(version: SwVersion) {
  const ok = await message
    .confirm(
      `确认删除「${version.version}」的下载文件？仅删除落盘文件，保留版本记录。`,
      "删除文件",
    )
    .then(
      () => true,
      () => false,
    );
  if (!ok) return;
  versionBusy.value[version.id] = true;
  try {
    await deleteVersionFile(version.id);
    message.success("已删除下载文件");
    void refreshVersions();
  } catch (e) {
    message.error((e as Error)?.message ?? "删除失败");
  } finally {
    versionBusy.value[version.id] = false;
  }
}

async function refreshVersions() {
  if (!versionsVisible.value || !versionsOf.value) return;
  try {
    versionsList.value = await libraryVersions(versionsOf.value.id);
  } catch {
    // 版本清单刷新失败不打断下载流程，保留当前列表
  }
}

/* 任务/目录事件驱动：动态库下载完成后刷新版本清单与本机扫描 */
useSoftwareEvents({
  onCatalog: () => {
    void loadOnline();
    void refreshVersions();
  },
  onJob: (job) => {
    if (job?.type === "library-download" && job.state === "DONE") {
      void refreshVersions();
      void runScan();
    }
  },
});

onMounted(() => {
  void loadConfig();
  void runScan();
  void loadOnline();
});
</script>

<template>
  <div class="sw-page data-workspace data-console">
    <div class="workspace-tools">
      <span class="workspace-tools__subject"
        >动态库管理<small>本机动态库查询与在线库下载</small></span
      >
      <div class="workspace-tools__actions">
        <ReButton
          size="small"
          icon="Refresh"
          tip="刷新本页数据"
          show-text
          :loading="configLoading"
          @click="
            loadConfig();
            runScan();
            loadOnline();
          "
          >刷新</ReButton
        >
      </div>
    </div>

    <div class="sw-scroll">
      <!-- ① 库目录 -->
      <section class="sw-section">
        <header class="sw-section__head">
          <h3 class="sw-section__title">库目录</h3>
          <span class="sw-dim sw-section__hint"
            >动态库下载的落盘目录；默认自动指向当前操作系统
            lib，可填写自定义目录</span
          >
        </header>

        <div v-if="!configBootstrapped" class="sw-settings-loading">
          正在加载库目录配置…
        </div>
        <ReErrorState
          v-else-if="configError"
          type="server"
          :description="`库目录配置不可用：${configError}`"
          retry-text="重试"
          @retry="loadConfig"
        />
        <div v-else class="sw-lib-config">
          <div class="sw-lib-config__row">
            <span class="sw-dim">生效目录</span>
            <code class="sw-lib-config__path">{{
              config?.resolvedDir || "路径不可用"
            }}</code>
            <ReTag size="small" :type="isAutoDir ? 'primary' : 'warning'">{{
              isAutoDir ? "自动（当前操作系统）" : "自定义"
            }}</ReTag>
          </div>
          <div class="sw-lib-config__row">
            <span class="sw-dim">系统候选</span>
            <span class="sw-lib-config__candidates">
              <ReTag
                v-for="path in config?.osLibPaths ?? []"
                :key="path"
                size="small"
                class="sw-lib-config__candidate"
                >{{ path }}</ReTag
              >
            </span>
          </div>
          <div class="sw-lib-config__row">
            <span class="sw-dim">自定义目录</span>
            <div class="sw-lib-config__edit">
              <ReInput
                v-model="dirInput"
                class="sw-lib-config__input"
                clearable
                placeholder="留空自动指向当前操作系统 lib"
                aria-label="自定义动态库目录"
              />
              <ReButton
                size="small"
                type="primary"
                icon="Check"
                tip="保存库目录"
                show-text
                :loading="savingDir"
                @click="saveDir"
                >保存</ReButton
              >
            </div>
          </div>
        </div>
      </section>

      <!-- ② 本机动态库 -->
      <section class="sw-section">
        <header class="sw-section__head">
          <h3 class="sw-section__title">本机动态库</h3>
          <span class="sw-dim sw-section__hint"
            >扫描生效库目录下的动态库文件（.dll / .so / .dylib）</span
          >
          <div class="sw-section__actions">
            <ReInput
              v-model="localKeyword"
              class="sw-lib-kw"
              clearable
              placeholder="按文件名过滤"
              aria-label="本机动态库过滤"
              @keyup.enter="runScan"
            />
            <ReButton
              size="small"
              icon="Aim"
              tip="扫描本机动态库"
              :loading="localLoading"
              @click="runScan"
              >扫描</ReButton
            >
          </div>
        </header>

        <div v-if="!localBootstrapped" class="sw-settings-loading">
          正在扫描本机动态库…
        </div>
        <ReErrorState
          v-else-if="localError"
          :description="`本机动态库扫描失败：${localError}`"
          retry-text="重试"
          @retry="runScan"
        />
        <div v-else-if="!local.length" class="sw-empty">
          未在 <code>{{ config?.resolvedDir || "库目录" }}</code> 中找到动态库。
        </div>
        <div v-else class="sw-lib-table">
          <div class="sw-lib-row sw-lib-row--head">
            <span class="sw-lib-name">名称</span>
            <span class="sw-lib-size">大小</span>
            <span class="sw-lib-mod">修改时间</span>
            <span class="sw-lib-path">路径</span>
          </div>
          <div v-for="lib in local" :key="lib.path" class="sw-lib-row">
            <span class="sw-lib-name" :title="lib.name">{{
              lib.name || "名称不可用"
            }}</span>
            <span class="sw-lib-size">{{ formatBytes(lib.sizeBytes) }}</span>
            <span class="sw-lib-mod">{{ formatTime(lib.modifiedAt) }}</span>
            <span class="sw-lib-path" :title="lib.path">{{
              lib.path || "路径不可用"
            }}</span>
          </div>
        </div>
        <span v-if="local.length" class="sw-dim sw-section__foot"
          >共 {{ local.length }} 个动态库</span
        >
      </section>

      <!-- ③ 在线库下载 -->
      <section class="sw-section">
        <header class="sw-section__head">
          <h3 class="sw-section__title">在线库下载</h3>
          <span class="sw-dim sw-section__hint"
            >category=library
            的已启用提供商；检查更新后可把选中版本下载到库目录</span
          >
          <div class="sw-section__actions">
            <ReInput
              v-model="onlineKeyword"
              class="sw-lib-kw"
              clearable
              placeholder="按提供商名称过滤"
              aria-label="在线动态库过滤"
              @keyup.enter="loadOnline"
            />
            <ReButton
              size="small"
              icon="Refresh"
              tip="刷新在线库列表"
              :loading="onlineLoading"
              @click="loadOnline"
              >刷新</ReButton
            >
          </div>
        </header>

        <div v-if="!onlineBootstrapped" class="sw-settings-loading">
          正在加载在线库…
        </div>
        <ReErrorState
          v-else-if="onlineError"
          :description="`在线库列表加载失败：${onlineError}`"
          retry-text="重试"
          @retry="loadOnline"
        />
        <div v-else-if="!online.length" class="sw-empty">
          没有可用的在线动态库提供商，可在「提供商管理」导入或启用
          category=library 的提供商。
        </div>
        <ul v-else class="sw-provider-list">
          <li
            v-for="provider in online"
            :key="provider.id"
            class="sw-provider-row"
          >
            <div class="sw-provider-row__main">
              <b class="sw-provider-row__name">{{
                displayName(provider.name, "提供商信息不可用")
              }}</b>
              <span class="sw-provider-row__meta">
                <ReTag size="small" type="primary">库</ReTag>
                <span class="sw-dim">{{ provider.note || "在线动态库" }}</span>
              </span>
            </div>
            <div class="sw-actions">
              <ReButton
                layout="square"
                size="small"
                icon="Aim"
                tip="检查该驱动库的可用版本"
                :loading="checkBusy[provider.id]"
                aria-label="检查更新"
                @click="doCheck(provider)"
              />
              <ReButton
                layout="square"
                size="small"
                icon="View"
                tip="查看版本并下载到库目录"
                aria-label="查看版本"
                @click="openVersions(provider)"
              />
            </div>
          </li>
        </ul>
        <span v-if="online.length" class="sw-dim sw-section__foot"
          >共 {{ online.length }} 个在线动态库</span
        >
      </section>
    </div>

    <!-- 版本弹窗 -->
    <ReDialog
      v-model="versionsVisible"
      :title="versionsTitle()"
      width="860"
      footer-hidden
    >
      <div v-if="versionsLoading" class="sw-settings-loading">
        正在加载版本…
      </div>
      <div v-else-if="!versionsList.length" class="sw-empty">
        该动态库还没有版本记录，请先在列表点「检查」生成版本清单，再下载到库目录。
      </div>
      <div v-else class="sw-lib-versions-body">
        <ReTable
          :data="libraryVersionRows"
          :columns="libraryVersionColumns"
          layout="view"
          :layout-view="{ minHeight: 60, gap: 8, showIndex: false, hoverable: false }"
          :layout-table="{ fill: true }"
          :pagination="false"
          :toolbar="false"
          :config="{ selection: { enable: false } }"
          row-key="id"
          table-id="sw-library-versions"
          empty-text="暂无版本"
        >
          <template #view="{ row }">
            <div class="sw-lib-version-item">
              <div class="sw-lib-version-item__main">
                <div class="sw-lib-version-item__title">
                  <b :title="(row as unknown as SwVersion).version">{{
                    (row as unknown as SwVersion).version || "版本不可用"
                  }}</b>
                  <ReTag
                    v-if="(row as unknown as SwVersion).downloaded === 1"
                    size="small"
                    type="success"
                    >已下载</ReTag
                  >
                  <ReTag v-else size="small" type="info">未下载</ReTag>
                </div>
                <div class="sw-lib-version-item__meta">
                  <span
                    >大小
                    <b>{{
                      formatBytes((row as unknown as SwVersion).sizeBytes)
                    }}</b></span
                  >
                  <span
                    >发布时间
                    <b>{{
                      formatTime((row as unknown as SwVersion).publishedAt)
                    }}</b></span
                  >
                </div>
              </div>
              <span class="sw-lib-ops">
                <ReButton
                  layout="square"
                  size="small"
                  type="primary"
                  icon="Download"
                  tip="下载到库目录"
                  aria-label="下载到库目录"
                  :loading="versionBusy[(row as unknown as SwVersion).id]"
                  @click="doDownload(row as unknown as SwVersion)"
                />
                <ReButton
                  v-if="(row as unknown as SwVersion).downloaded === 1"
                  layout="square"
                  size="small"
                  type="danger"
                  icon="Delete"
                  tip="删除下载文件"
                  aria-label="删除下载文件"
                  :loading="versionBusy[(row as unknown as SwVersion).id]"
                  @click="removeVersionFile(row as unknown as SwVersion)"
                />
              </span>
            </div>
          </template>
        </ReTable>
      </div>
    </ReDialog>
  </div>
</template>

<style scoped>
.sw-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 0 0 8px;
}
.sw-section {
  border: none;
  background: transparent;
}
.sw-section__head {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  padding: 4px 0 8px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  margin-bottom: 4px;
}
.sw-section__title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}
.sw-section__hint {
  font-size: 12px;
  flex: 1 1 auto;
  min-width: 0;
}
.sw-section__actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.sw-section__foot {
  display: block;
  padding-top: 6px;
  font-size: 12px;
}
.sw-empty {
  padding: 22px 12px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.sw-settings-loading {
  padding: 40px;
  text-align: center;
  color: var(--el-text-color-secondary);
}
.sw-lib-kw {
  width: 220px;
}

.sw-lib-config {
  display: flex;
  flex-direction: column;
}
.sw-lib-config__row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 4px;
  border-top: 1px solid var(--el-border-color-lighter);
  flex-wrap: wrap;
}
.sw-lib-config__row:first-child {
  border-top: none;
}
.sw-lib-config__row > .sw-dim {
  flex: 0 0 84px;
  font-size: 12px;
}
.sw-lib-config__path {
  font-family: var(--el-font-family);
  font-size: 12px;
  color: var(--el-text-color-regular);
  word-break: break-all;
}
.sw-lib-config__candidates {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.sw-lib-config__candidate + .sw-lib-config__candidate {
  margin-left: 0;
}
.sw-lib-config__edit {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1 1 320px;
  min-width: 0;
}
.sw-lib-config__input {
  flex: 1 1 auto;
}

.sw-lib-table {
  display: flex;
  flex-direction: column;
}
.sw-lib-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 4px;
  border-top: 1px solid var(--el-border-color-lighter);
  font-size: 13px;
}
.sw-lib-row:first-child {
  border-top: none;
}
.sw-lib-row--head {
  padding: 6px 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  border-top: none;
}
.sw-lib-name {
  flex: 1 1 220px;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sw-lib-size {
  flex: 0 0 90px;
  font-variant-numeric: tabular-nums;
}
.sw-lib-mod {
  flex: 0 0 170px;
  color: var(--el-text-color-secondary);
}
.sw-lib-path {
  flex: 1 1 280px;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--el-text-color-secondary);
  font-family: var(--el-font-family);
  font-size: 12px;
}
.sw-lib-version {
  flex: 1 1 180px;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sw-lib-state {
  flex: 0 0 90px;
}
.sw-lib-ops {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 6px;
}
.sw-lib-versions-body {
  height: 420px;
}
.sw-lib-versions-body :deep(.re-table__view-list) {
  gap: 8px;
}
.sw-lib-versions-body :deep(.re-table__view-list > div) {
  flex: 0 0 auto;
}
.sw-lib-version-item {
  display: flex;
  align-items: center;
  gap: 14px;
  min-height: 52px;
}
.sw-lib-version-item__main {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.sw-lib-version-item__title {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.sw-lib-version-item__title b {
  font-size: 14px;
  color: var(--el-text-color-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sw-lib-version-item__meta {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.sw-lib-version-item__meta b {
  color: var(--el-text-color-primary);
  font-weight: 500;
}

.sw-provider-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
}
.sw-provider-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 4px;
  border-top: 1px solid var(--el-border-color-lighter);
}
.sw-provider-row:first-child {
  border-top: none;
}
.sw-provider-row__main {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  flex: 1 1 auto;
}
.sw-provider-row__name {
  font-size: 13px;
}
.sw-provider-row__meta {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}
.sw-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 0 0 auto;
}
</style>
<style src="../styles/software.css"></style>
