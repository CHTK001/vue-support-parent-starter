<template>
  <div class="up-page up-settings-page">
    <!-- 统计条：当前生效配置一览（保存后随 reload 回填，真实值） -->
    <div class="up-stat-row">
      <div class="up-stat">
        <span class="up-stat-value">{{ form.connectTimeoutSeconds }}<small>s</small></span>
        <span class="up-stat-label">连接超时</span>
      </div>
      <div class="up-stat">
        <span class="up-stat-value">{{ form.requestTimeoutSeconds }}<small>s</small></span>
        <span class="up-stat-label">请求超时</span>
      </div>
      <div class="up-stat">
        <span class="up-stat-value">{{ form.downloadTimeoutSeconds }}<small>s</small></span>
        <span class="up-stat-label">下载超时</span>
      </div>
      <div class="up-stat">
        <span class="up-stat-value">{{ form.maxRetries }}</span>
        <span class="up-stat-label">最大重试次数</span>
      </div>
      <div class="up-stat" :class="form.autoCheckEnabled ? 'is-ok' : 'is-err'">
        <span class="up-stat-value">{{ form.autoCheckEnabled ? "开" : "关" }}</span>
        <span class="up-stat-label">定时自动检查</span>
      </div>
    </div>

    <!-- 方案 B 主体：左锚点导航 + 右侧长表单满高滚动 + 底部固定保存栏 -->
    <div class="up-settings-body">
      <aside class="up-anchor-nav" aria-label="设置分区导航">
        <button
          v-for="s in sections"
          :key="s.id"
          type="button"
          class="up-anchor-item"
          :class="{ active: activeSection === s.id }"
          :aria-current="activeSection === s.id ? 'location' : undefined"
          @click="gotoSection(s.id)"
        >
          {{ s.title }}
        </button>
      </aside>

      <div ref="scrollRef" class="up-settings-scroll" :aria-busy="loading" @scroll="onScroll">
        <div v-if="loading" class="up-inline-empty">正在读取系统设置…</div>
        <el-card v-else shadow="never" class="up-form-card">
          <el-form label-width="150px" class="up-settings-form">
            <section
              v-for="s in sections"
              :id="s.id"
              :key="s.id"
              class="up-settings-section"
            >
              <div class="up-section-head">
                <h3 class="up-section-title">{{ s.title }}</h3>
                <p class="up-section-desc">{{ s.desc }}</p>
              </div>
              <div class="up-form-grid up-settings-grid">
                <template v-if="s.id === 'sec-dir'">
                  <el-form-item label="软件目录" class="up-dir-item">
                    <el-input
                      v-model="form.softwareDir"
                      placeholder="如 D:\\software-updates（留空 = 保持当前目录）"
                      clearable
                    />
                    <span class="up-meta">保存后立即生效并持久化，无需重启服务</span>
                  </el-form-item>
                  <el-form-item label="临时目录" class="up-dir-item">
                    <el-input
                      v-model="form.tempDir"
                      placeholder="留空 = 软件目录/.tmp"
                      clearable
                    />
                    <span class="up-meta">已安装软件更新先下载到这里，安装完成后可清理</span>
                  </el-form-item>
                  <el-form-item label="临时文件">
                    <div class="up-temp-actions">
                      <ReButton
                        icon="Delete"
                        type="danger"
                        plain
                        :loading="tempCleaning"
                        tip="删除临时目录中的下载文件"
                        @click="cleanTemp"
                      >
                        清理临时文件
                      </ReButton>
                      <span class="up-meta">{{ tempSummaryText }}</span>
                    </div>
                  </el-form-item>
                  <el-form-item label="包名统一重命名">
                    <el-switch v-model="form.packageRenameEnabled" />
                    <span class="up-meta">开启后按本地软件名和版本统一重命名安装包，目标冲突时不覆盖</span>
                  </el-form-item>
                </template>
                <template v-else-if="s.id === 'sec-timeout'">
                  <el-form-item label="连接超时（秒）">
                    <el-input-number v-model="form.connectTimeoutSeconds" :min="0" :max="600" />
                  </el-form-item>
                  <el-form-item label="请求超时（秒）">
                    <el-input-number v-model="form.requestTimeoutSeconds" :min="0" :max="3600" />
                  </el-form-item>
                  <el-form-item label="下载超时（秒）">
                    <el-input-number v-model="form.downloadTimeoutSeconds" :min="0" :max="86400" />
                  </el-form-item>
                  <el-form-item label="最大重试次数">
                    <el-input-number v-model="form.maxRetries" :min="0" :max="20" />
                  </el-form-item>
                  <el-form-item label="重试间隔（毫秒）">
                    <el-input-number v-model="form.retryDelayMs" :min="0" :max="600000" :step="500" />
                  </el-form-item>
                </template>
                <template v-else-if="s.id === 'sec-search'">
                  <el-form-item label="检索结果上限">
                    <el-input-number v-model="form.searchLimit" :min="1" :max="1000" />
                  </el-form-item>
                  <el-form-item label="版本解析最大页数">
                    <el-input-number v-model="form.maxResolvedPages" :min="1" :max="100" />
                  </el-form-item>
                  <el-form-item label="搜索引擎兜底">
                    <el-switch v-model="form.searchEngineFallback" />
                    <span class="up-meta">常规来源失败时尝试搜索引擎解析</span>
                  </el-form-item>
                </template>
                <template v-else-if="s.id === 'sec-network'">
                  <el-form-item label="User-Agent">
                    <el-input v-model="form.userAgent" placeholder="留空 = 内置默认" clearable />
                  </el-form-item>
                  <el-form-item label="代理主机 proxyHost">
                    <el-input v-model="form.proxyHost" placeholder="如 127.0.0.1（留空 = 不用代理）" clearable />
                  </el-form-item>
                  <el-form-item label="代理端口 proxyPort">
                    <el-input-number v-model="form.proxyPort" :min="0" :max="65535" />
                  </el-form-item>
                </template>
                <template v-else-if="s.id === 'sec-schedule'">
                  <el-form-item label="启用定时自动检查">
                    <el-switch v-model="form.autoCheckEnabled" />
                  </el-form-item>
                  <el-form-item label="自动检查间隔（分钟）">
                    <el-input-number v-model="form.autoCheckIntervalMinutes" :min="1" :max="10080" :step="30" />
                  </el-form-item>
                </template>
              </div>
            </section>
          </el-form>
        </el-card>
      </div>
    </div>

    <!-- 底部固定保存栏：消息 + 重置 / 保存（始终可见，不随表单滚动） -->
    <div class="up-save-bar">
      <span class="up-msg" :class="msgCls">{{ sMsg }}</span>
      <div class="up-save-bar-actions">
        <el-button :disabled="saving || loading" :loading="loading" @click="reload">重置（重新加载）</el-button>
        <el-button type="primary" :disabled="loading" :loading="saving" @click="save">保存设置</el-button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * 设置页（方案 B：左锚点导航 + 右侧长表单满高滚动 + 底部固定保存栏）
 *
 * 对应旧静态页 tab-settings：13 个运行配置字段的表单（数字 / 字符串 / 布尔），
 * 保存 POST /api/settings 后重新拉取 /api/status 回填并提示。
 *
 * 页面吃满主内容区高度：统计条 + 弹性主体（左锚点导航常驻、右侧表单区内滚）
 * + 底部保存栏常驻；锚点点击平滑滚动到分区，滚动时反向高亮当前分区。
 *
 * 顶部统计直接映射表单当前值（保存后的真实配置），不构造额外状态。
 */
import { computed, onMounted, onBeforeUnmount, reactive, ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import {
  cleanTempFiles,
  getSettings,
  getTempSummary,
  saveSettings,
  type TempFileSummary,
  type UpdateSettings,
} from "@/api/update";
import { errMsg } from "@/api/http";
import ReButton from "@repo/ui/re-button";

const sMsg = ref("");
const msgCls = ref("");
const saving = ref(false);
const loading = ref(false);

const form = reactive<Required<Pick<UpdateSettings, "searchEngineFallback" | "autoCheckEnabled">> & {
  softwareDir: string;
  tempDir: string;
  packageRenameEnabled: boolean;
  connectTimeoutSeconds: number;
  requestTimeoutSeconds: number;
  downloadTimeoutSeconds: number;
  maxRetries: number;
  retryDelayMs: number;
  searchLimit: number;
  maxResolvedPages: number;
  userAgent: string;
  proxyHost: string;
  proxyPort: number;
  autoCheckIntervalMinutes: number;
}>({
  softwareDir: "",
  tempDir: "",
  packageRenameEnabled: false,
  connectTimeoutSeconds: 0,
  requestTimeoutSeconds: 0,
  downloadTimeoutSeconds: 0,
  maxRetries: 0,
  retryDelayMs: 0,
  searchLimit: 1,
  maxResolvedPages: 1,
  userAgent: "",
  proxyHost: "",
  proxyPort: 0,
  searchEngineFallback: false,
  autoCheckEnabled: false,
  autoCheckIntervalMinutes: 360,
});

const tempSummary = ref<TempFileSummary | null>(null);
const tempCleaning = ref(false);

const tempSummaryText = computed(() => {
  const s = tempSummary.value;
  if (!s) return "临时目录信息暂不可用";
  const size = formatBytes(s.sizeBytes);
  return s.files > 0 ? `${s.dir} · ${s.files} 个文件 · ${size}` : `${s.dir} · 暂无临时文件`;
});

function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0 B";
  if (value < 1024) return value + " B";
  if (value < 1024 * 1024) return (value / 1024).toFixed(1) + " KB";
  if (value < 1024 * 1024 * 1024) return (value / 1024 / 1024).toFixed(1) + " MB";
  return (value / 1024 / 1024 / 1024).toFixed(2) + " GB";
}

async function loadTempSummary() {
  try {
    tempSummary.value = await getTempSummary();
  } catch {
    tempSummary.value = null;
  }
}

/** 只清理配置的临时目录；后端会拒绝软件目录及其父目录。 */
async function cleanTemp() {
  try {
    await ElMessageBox.confirm(
      "确认删除临时目录中的全部下载文件？软件目录中的备份包不会删除。",
      "清理临时文件",
      { type: "warning", confirmButtonText: "确认清理", cancelButtonText: "取消" },
    );
  } catch {
    return;
  }
  tempCleaning.value = true;
  try {
    const r = await cleanTempFiles();
    if (r.errors?.length) {
      ElMessage.warning(`已删除 ${r.deleted} 个文件，${r.errors.length} 个未删除`);
    } else {
      ElMessage.success(`已删除 ${r.deleted} 个临时文件，释放 ${formatBytes(r.sizeBytes)}`);
    }
    await loadTempSummary();
  } catch (e) {
    ElMessage.error("清理失败: " + errMsg(e));
  } finally {
    tempCleaning.value = false;
  }
}

// ---------- 分区锚点导航 ----------

const sections = [
  { id: "sec-dir", title: "软件目录", desc: "备份包、更新临时目录与文件落盘策略，保存后热切换" },
  { id: "sec-timeout", title: "超时与重试", desc: "联网解析与下载的时间上限、失败重试策略" },
  { id: "sec-search", title: "检索与解析", desc: "检索结果条数、版本解析深度与搜索引擎兜底" },
  { id: "sec-network", title: "网络代理", desc: "User-Agent 与出网代理（留空 = 直连）" },
  { id: "sec-schedule", title: "定时自动检查", desc: "后台定时对已识别类型发起更新检查" },
];

const scrollRef = ref<HTMLElement | null>(null);
const activeSection = ref(sections[0].id);

/** 程序化滚动期间锁定 scrollspy：表单内容只略高于视口时，目标分区可能滚不到容器顶部，
 *  平滑滚动的 scroll 事件若按位置重算会把高亮冲回起点分区，与用户点击意图相悖。 */
let spyLocked = false;
let spyLockTimer: ReturnType<typeof setTimeout> | null = null;

/** 点击锚点：平滑滚动到对应分区（滚动容器内） */
function gotoSection(id: string) {
  activeSection.value = id;
  spyLocked = true;
  if (spyLockTimer) clearTimeout(spyLockTimer);
  spyLockTimer = setTimeout(() => {
    spyLocked = false;
  }, 900);
  const el = scrollRef.value?.querySelector("#" + id);
  el?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/** 滚动时反向高亮当前分区（取视口顶部最近的分区） */
function onScroll() {
  if (spyLocked) return;
  const box = scrollRef.value;
  if (!box) return;
  const base = box.getBoundingClientRect().top;
  let current = sections[0].id;
  for (const s of sections) {
    const el = box.querySelector("#" + s.id);
    if (!el) continue;
    if (el.getBoundingClientRect().top - base <= 32) current = s.id;
  }
  activeSection.value = current;
}

/** 从 /api/settings 回填表单（dir = 当前生效目录，settings = 持久化配置） */
async function reload() {
  loading.value = true;
  try {
    const s = await getSettings();
    const c = s.settings || {};
    form.softwareDir = s.dir || c.softwareDir || "";
    form.tempDir = c.tempDir || "";
    form.packageRenameEnabled = !!c.packageRenameEnabled;
    form.connectTimeoutSeconds = c.connectTimeoutSeconds ?? 0;
    form.requestTimeoutSeconds = c.requestTimeoutSeconds ?? 0;
    form.downloadTimeoutSeconds = c.downloadTimeoutSeconds ?? 0;
    form.maxRetries = c.maxRetries ?? 0;
    form.retryDelayMs = c.retryDelayMs ?? 0;
    form.searchLimit = c.searchLimit ?? 1;
    form.maxResolvedPages = c.maxResolvedPages ?? 1;
    form.userAgent = c.userAgent || "";
    form.proxyHost = c.proxyHost || "";
    form.proxyPort = c.proxyPort ?? 0;
    form.searchEngineFallback = !!c.searchEngineFallback;
    form.autoCheckEnabled = !!c.autoCheckEnabled;
    form.autoCheckIntervalMinutes = c.autoCheckIntervalMinutes ?? 360;
    void loadTempSummary();
    sMsg.value = "已重新加载当前配置";
    msgCls.value = "ok";
    return true;
  } catch (e) {
    sMsg.value = "配置加载失败: " + errMsg(e);
    msgCls.value = "err";
    return false;
  } finally {
    loading.value = false;
  }
}

/** 保存设置 */
async function save() {
  if (saving.value) return;
  const dir = form.softwareDir.trim();
  if (!dir) {
    sMsg.value = "软件目录不能为空";
    msgCls.value = "err";
    return;
  }
  const body: UpdateSettings = {
    softwareDir: dir,
    tempDir: form.tempDir.trim(),
    packageRenameEnabled: !!form.packageRenameEnabled,
    connectTimeoutSeconds: +form.connectTimeoutSeconds,
    requestTimeoutSeconds: +form.requestTimeoutSeconds,
    downloadTimeoutSeconds: +form.downloadTimeoutSeconds,
    maxRetries: +form.maxRetries,
    retryDelayMs: +form.retryDelayMs,
    searchLimit: +form.searchLimit,
    maxResolvedPages: +form.maxResolvedPages,
    userAgent: form.userAgent.trim(),
    proxyHost: form.proxyHost.trim(),
    proxyPort: +form.proxyPort,
    searchEngineFallback: !!form.searchEngineFallback,
    autoCheckEnabled: !!form.autoCheckEnabled,
    autoCheckIntervalMinutes: +form.autoCheckIntervalMinutes,
  };
  saving.value = true;
  try {
    const result = await saveSettings(body);
    const rename = result?.rename;
    if (!await reload()) {
      ElMessage.warning("设置已保存，但重新读取配置失败");
      return;
    }
    sMsg.value = rename
      ? `设置已保存：扫描 ${rename.scanned} 个，重命名 ${rename.renamed} 个，跳过 ${rename.skipped} 个，失败 ${rename.failed} 个`
      : "设置已保存并生效";
    msgCls.value = rename?.failed ? "err" : "ok";
    if (rename?.failed) ElMessage.warning(sMsg.value);
    else ElMessage.success(sMsg.value);
  } catch (e) {
    sMsg.value = "保存失败: " + errMsg(e);
    msgCls.value = "err";
  } finally {
    saving.value = false;
  }
}

onMounted(reload);
onBeforeUnmount(() => {
  if (spyLockTimer) clearTimeout(spyLockTimer);
});
</script>

<style scoped>
/* ===== 方案 B 布局：吃满主内容区高度（.main-content 为有界滚动容器） ===== */
.up-settings-page {
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
}

.up-settings-body {
  flex: 1;
  min-height: 0;
  display: flex;
  gap: 12px;
  align-items: stretch;
}

/* 左锚点导航：常驻、窄轨 */
.up-anchor-nav {
  width: 168px;
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 8px;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
}

.up-anchor-item {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  font: inherit;
  font-size: 13px;
  text-align: left;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: background-color 0.15s var(--ease-out), color 0.15s var(--ease-out);
}

.up-anchor-item:hover {
  background: var(--bg-fill);
  color: var(--text-primary);
}

.up-anchor-item.active {
  background: var(--bg-fill);
  color: var(--brand-500);
  font-weight: 600;
}

/* 右侧表单区：满高内滚
   卡片自身也拉满可视高度（flex:1 0 auto）：内容不足时卡片补齐到容器底部，
   内容超长时按内容自然撑高、由容器滚动，不会把卡片压扁。 */
.up-settings-scroll {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  display: flex;
  flex-direction: column;
}

.up-form-card {
  flex: 1 0 auto;
  display: flex;
  flex-direction: column;
}

.up-form-card :deep(.el-card__body) {
  flex: 1;
  display: flex;
  flex-direction: column;
}

.up-settings-form {
  flex: 1;
}

.up-settings-section {
  scroll-margin-top: 8px;
  padding-bottom: 18px;
}

.up-settings-section + .up-settings-section {
  border-top: 1px solid var(--border-subtle);
  padding-top: 18px;
}

.up-section-head {
  margin-bottom: 12px;
}

.up-section-title {
  margin: 0 0 2px;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
}

.up-section-desc {
  margin: 0;
  font-size: 12px;
  color: var(--text-secondary);
}

/* ===== 底部固定保存栏 ===== */
.up-save-bar {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-md);
}

.up-save-bar-actions {
  display: flex;
  gap: 8px;
  flex: none;
}

/* ===== 表单网格（设置字段较宽：两列，窄屏回落一列） ===== */
.up-settings-grid {
  grid-template-columns: repeat(auto-fit, minmax(min(360px, 100%), 1fr));
}

.up-settings-form :deep(.el-input-number) {
  width: 100%;
}

/* 软件目录输入较长：占满整行，提示换行显示 */
.up-settings-form .up-dir-item {
  grid-column: 1 / -1;
}

.up-dir-item :deep(.el-input) {
  max-width: 620px;
}

.up-temp-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.up-settings-form .up-meta {
  margin-left: 10px;
}

.up-stat-value small {
  margin-left: 2px;
  font-size: 12px;
  font-weight: 500;
  opacity: 0.8;
}

@media (max-width: 900px) {
  .up-anchor-nav {
    width: 100%;
    flex-direction: row;
    overflow-x: auto;
    padding: 6px;
  }

  .up-anchor-item {
    flex: none;
    white-space: nowrap;
  }

  .up-settings-body {
    flex-direction: column;
  }
}

@media (max-width: 640px) {
  .up-settings-page {
    height: auto;
    min-height: 100%;
  }

  .up-save-bar {
    align-items: stretch;
    flex-direction: column;
  }

  .up-save-bar-actions {
    justify-content: flex-end;
  }

  .up-settings-form :deep(.el-form-item) {
    flex-direction: column;
    align-items: stretch;
  }

  .up-settings-form :deep(.el-form-item__label) {
    justify-content: flex-start;
    width: auto !important;
  }
}
</style>
