<script setup lang="ts">
/**
 * 配置管理（@pages/software 叶子 /software/settings）
 *
 * <p>两段配置合一（用户 2026-12-10 定版）：</p>
 * <p>① 软件目录：安装包所在目录的增删改查、探测可读性与扫描（原独立「资源目录」菜单并入此处）；</p>
 * <p>② 下载与扫描策略：配置项完全由后端 `GET /ms/software/settings` 的定义驱动
 * （键、标签、类型、默认值、范围、分组），前端不硬编码字段；保存走
 * `PUT /ms/software/settings`，成功后按后端回读值重新渲染。「恢复默认」会先确认，
 * 再把各项回填默认值并落库。</p>
 */
import { computed, onMounted, reactive, ref } from "vue";
import { isAdmin, message } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReErrorState from "@repo/ui/re-error-state";
import ReDialog from "@repo/ui/re-dialog";
import ReInput from "@repo/ui/re-input";
import ReInputNumber from "@repo/ui/re-input-number";
import ReSegmented from "@repo/ui/re-segmented";
import ReSelect from "@repo/ui/re-select";
import ReTag from "@repo/ui/re-tag";
import { ReFormItem } from "@repo/ui/re-kit";
import { useSoftwareEvents } from "../api/softwareEvents";
import {
  createDirectory,
  deleteDirectory,
  getSettings,
  listDirectories,
  probeDirectory,
  saveSettings,
  scanAllDirectories,
  scanDirectory,
  updateDirectory,
} from "../api/softwareApi";
import { formatTime } from "../utils/display";
import type {
  SoftwareSettingDef,
  SoftwareSettingView,
  SwDirectory,
} from "../types/software";

defineOptions({ name: "SoftwareSettingsView" });

const canManage = computed(() => isAdmin());

/* ==================== ① 软件目录 ==================== */

const dirs = ref<SwDirectory[]>([]);
const dirError = ref("");
const dirBootstrapped = ref(false);
const dirBusy = ref<Record<number, boolean>>({});
const scanning = ref(false);
const dirLoading = ref(false);

async function loadDirs() {
  dirLoading.value = true;
  dirError.value = "";
  try {
    dirs.value = await listDirectories();
  } catch (e) {
    dirError.value = (e as Error)?.message ?? "网络异常或服务暂不可用";
  } finally {
    dirLoading.value = false;
    dirBootstrapped.value = true;
  }
}

const dirDialog = ref(false);
const editingDir = ref<SwDirectory | null>(null);
const dirForm = reactive({
  name: "",
  path: "",
  recursive: true,
  enabled: 1,
  note: "",
});

function openDirCreate() {
  editingDir.value = null;
  dirForm.name = "";
  dirForm.path = "";
  dirForm.recursive = true;
  dirForm.enabled = 1;
  dirForm.note = "";
  dirDialog.value = true;
}

function openDirEdit(row: SwDirectory) {
  editingDir.value = row;
  dirForm.name = row.name ?? "";
  dirForm.path = row.path ?? "";
  dirForm.recursive = row.recursive ?? true;
  dirForm.enabled = row.enabled ?? 1;
  dirForm.note = row.note ?? "";
  dirDialog.value = true;
}

function dirPayload(): SwDirectory {
  const base: SwDirectory = editingDir.value ?? {
    id: 0,
    name: "",
    path: "",
    recursive: true,
    enabled: 1,
    note: "",
  };
  return {
    ...base,
    name: dirForm.name.trim(),
    path: dirForm.path.trim(),
    recursive: !!dirForm.recursive,
    enabled: Number(dirForm.enabled) === 0 ? 0 : 1,
    note: dirForm.note.trim(),
  };
}

async function saveDir() {
  if (!dirForm.name.trim() || !dirForm.path.trim()) {
    message.warning("请填写目录名称与路径");
    return;
  }
  try {
    if (editingDir.value) {
      await updateDirectory(editingDir.value.id, dirPayload());
      message.success("已保存");
    } else {
      await createDirectory(dirPayload());
      message.success("已新增");
    }
    dirDialog.value = false;
    void loadDirs();
  } catch (e) {
    message.error((e as Error)?.message ?? "保存失败");
  }
}

async function removeDir(row: SwDirectory) {
  const ok = await message
    .confirm(
      `确认删除目录「${row.name}」？仅删除配置，不删除磁盘文件。`,
      "删除目录",
    )
    .then(
      () => true,
      () => false,
    );
  if (!ok) return;
  dirBusy.value[row.id] = true;
  try {
    await deleteDirectory(row.id);
    message.success("已删除");
    void loadDirs();
  } catch (e) {
    message.error((e as Error)?.message ?? "删除失败");
  } finally {
    dirBusy.value[row.id] = false;
  }
}

async function probeDir(row: SwDirectory) {
  dirBusy.value[row.id] = true;
  try {
    const result = await probeDirectory(row.id);
    // 后端返回 exists/fileCount/sample；readable 是可选字段。没有 readable 时按 exists 判定，
    // 否则明明存在且能列文件的目录会被显示成「不可读」（真实缺陷，2026-12-10 修）。
    const readableFlag = result.readable ?? result.exists;
    const readable = readableFlag === false ? "不可读" : "可读";
    const files = result.files ?? result.fileCount ?? "—";
    const packages = result.packages ?? "—";
    message.success(
      `探测结果：${readable}，文件 ${files} 个，安装包 ${packages} 个`,
    );
  } catch (e) {
    message.error((e as Error)?.message ?? "探测失败");
  } finally {
    dirBusy.value[row.id] = false;
  }
}

async function scanDir(row: SwDirectory) {
  dirBusy.value[row.id] = true;
  try {
    const job = await scanDirectory(row.id);
    message.success(`已提交扫描任务：${job.title || row.name}`);
  } catch (e) {
    message.error((e as Error)?.message ?? "提交失败");
  } finally {
    dirBusy.value[row.id] = false;
  }
}

async function scanAll() {
  scanning.value = true;
  try {
    const job = await scanAllDirectories();
    message.success(`已提交扫描全部任务：${job.title || "扫描全部"}`);
  } catch (e) {
    message.error((e as Error)?.message ?? "提交失败");
  } finally {
    scanning.value = false;
  }
}

/* ==================== ② 下载与扫描策略 ==================== */

const loading = ref(false);
const saving = ref(false);
const loadError = ref("");
const bootstrapped = ref(false);
const items = ref<SoftwareSettingDef[]>([]);
const values = reactive<Record<string, string>>({});

const GROUP_LABELS: Record<string, string> = {
  download: "下载策略",
  http: "HTTP 与代理",
  scan: "扫描策略",
  check: "检查策略",
  library: "动态库",
};

const groups = computed(() => {
  const map = new Map<string, SoftwareSettingDef[]>();
  for (const item of items.value) {
    const key = item.group || "other";
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(item);
  }
  return Array.from(map.entries()).map(([key, list]) => ({
    key,
    label: GROUP_LABELS[key] ?? key,
    list,
  }));
});

function applyView(view: SoftwareSettingView) {
  items.value = view.items ?? [];
  for (const key of Object.keys(values)) delete values[key];
  for (const [k, v] of Object.entries(view.values ?? {})) values[k] = v ?? "";
  // 后端未返回的键回落到定义默认值
  for (const item of items.value) {
    if (values[item.key] == null || values[item.key] === "")
      values[item.key] = item.defaultValue;
  }
}

async function load() {
  loading.value = true;
  loadError.value = "";
  try {
    applyView(await getSettings());
  } catch (e) {
    loadError.value = (e as Error)?.message ?? "网络异常或服务暂不可用";
  } finally {
    loading.value = false;
    bootstrapped.value = true;
  }
}

function numOf(key: string, fallback: string): number {
  const v = Number(values[key]);
  return Number.isFinite(v) ? v : Number(fallback) || 0;
}

function setValue(
  key: string,
  v: string | number | boolean | null | undefined,
) {
  values[key] = v == null ? "" : String(v);
}

function boolOn(key: string): boolean {
  return values[key] === "true" || values[key] === "1";
}

function setBool(key: string, v: string | number | boolean) {
  values[key] = String(v) === "1" ? "true" : "false";
}

async function persist() {
  saving.value = true;
  try {
    const payload: Record<string, string> = {};
    for (const item of items.value)
      payload[item.key] = values[item.key] ?? item.defaultValue;
    applyView(await saveSettings(payload));
    message.success("配置已保存");
  } catch (e) {
    message.error((e as Error)?.message ?? "保存失败");
  } finally {
    saving.value = false;
  }
}

async function restoreDefaults() {
  const ok = await message
    .confirm(
      "确认把所有配置恢复为默认值并保存？当前自定义值会被覆盖。",
      "恢复默认",
    )
    .then(
      () => true,
      () => false,
    );
  if (!ok) return;
  for (const item of items.value) values[item.key] = item.defaultValue;
  await persist();
}

useSoftwareEvents({
  onDirectory: () => void loadDirs(),
  onCatalog: () => void loadDirs(),
});

onMounted(() => {
  void loadDirs();
  void load();
});
</script>

<template>
  <div class="sw-page data-workspace data-console">
    <div class="workspace-tools">
      <span class="workspace-tools__subject"
        >配置管理<small>软件目录、分片下载与扫描策略</small></span
      >
      <div class="workspace-tools__actions">
        <ReButton
          size="small"
          icon="Refresh"
          tip="刷新页面数据"
          show-text
          :loading="loading"
          @click="
            load();
            loadDirs();
          "
          >刷新</ReButton
        >
        <ReButton
          size="small"
          icon="RefreshLeft"
          tip="恢复默认值并保存"
          show-text
          :disabled="!canManage || !items.length"
          @click="restoreDefaults"
          >恢复默认</ReButton
        >
        <ReButton
          size="small"
          type="primary"
          icon="Check"
          tip="保存策略配置"
          show-text
          :loading="saving"
          :disabled="!canManage || !items.length"
          @click="persist"
          >保存</ReButton
        >
      </div>
    </div>

    <div class="sw-scroll">
      <section class="sw-section">
        <header class="sw-section__head">
          <h3 class="sw-section__title">软件目录</h3>
          <span class="sw-dim sw-section__hint"
            >安装包所在的本地目录，扫描后归入「软件管理」</span
          >
          <div class="sw-section__actions">
            <ReButton
              v-if="canManage"
              size="small"
              icon="Aim"
              tip="扫描全部已启用目录"
              show-text
              :loading="scanning"
              @click="scanAll"
              >扫描全部</ReButton
            >
            <ReButton
              v-if="canManage"
              size="small"
              type="primary"
              icon="Plus"
              tip="新增目录"
              show-text
              @click="openDirCreate"
              >新增目录</ReButton
            >
          </div>
        </header>

        <div v-if="dirLoading && !dirBootstrapped" class="sw-settings-loading">
          正在加载目录…
        </div>
        <ReErrorState
          v-else-if="dirError"
          class="sw-empty"
          type="server"
          :description="`软件目录不可用：${dirError}`"
          retry-text="重试"
          @retry="loadDirs"
        />
        <div v-else-if="!dirs.length" class="sw-empty">
          暂无软件目录，点「新增目录」配置安装包所在路径。
        </div>
        <ul v-else class="sw-dir-list">
          <li v-for="dir in dirs" :key="dir.id" class="sw-dir-row">
            <div class="sw-dir-row__main">
              <b class="sw-dir-row__name">{{ dir.name || "目录信息不可用" }}</b>
              <code class="sw-dir-row__path">{{
                dir.path || "路径不可用"
              }}</code>
            </div>
            <div class="sw-dir-row__meta">
              <ReTag size="small" :type="dir.recursive ? 'primary' : 'info'">{{
                dir.recursive ? "递归" : "仅本层"
              }}</ReTag>
              <ReTag
                size="small"
                :type="dir.enabled === 1 ? 'success' : 'info'"
                >{{ dir.enabled === 1 ? "启用" : "停用" }}</ReTag
              >
              <span class="sw-dim">文件 {{ dir.fileCount ?? "—" }}</span>
              <span class="sw-dim"
                >最近扫描 {{ formatTime(dir.lastScanAt) }}</span
              >
            </div>
            <div class="sw-actions">
              <ReButton
                layout="square"
                size="small"
                icon="View"
                tip="探测可读性"
                :disabled="dirBusy[dir.id]"
                @click="probeDir(dir)"
              />
              <ReButton
                layout="square"
                size="small"
                icon="Aim"
                tip="扫描该目录"
                :disabled="dirBusy[dir.id]"
                @click="scanDir(dir)"
              />
              <ReButton
                v-if="canManage"
                layout="square"
                size="small"
                icon="Edit"
                tip="编辑"
                @click="openDirEdit(dir)"
              />
              <ReButton
                v-if="canManage"
                layout="square"
                size="small"
                type="danger"
                icon="Delete"
                tip="删除"
                :disabled="dirBusy[dir.id]"
                @click="removeDir(dir)"
              />
            </div>
          </li>
        </ul>
        <span v-if="dirs.length" class="sw-dim sw-section__foot"
          >共 {{ dirs.length }} 个目录</span
        >
      </section>

      <section class="sw-section">
        <header class="sw-section__head">
          <h3 class="sw-section__title">下载与扫描策略</h3>
          <span class="sw-dim sw-section__hint"
            >分片下载、超时、代理与启动扫描</span
          >
        </header>

        <div v-if="!bootstrapped" class="sw-settings-loading">
          正在加载配置…
        </div>
        <ReErrorState
          v-else-if="loadError"
          class="sw-empty"
          type="server"
          :description="`配置不可用：${loadError}`"
          retry-text="重试"
          @retry="load"
        />
        <div v-else-if="!items.length" class="sw-empty">
          后端未返回可配置项。
        </div>

        <div v-else class="sw-settings">
          <div
            v-for="group in groups"
            :key="group.key"
            class="sw-settings__group"
          >
            <h4 class="sw-settings__title">{{ group.label }}</h4>
            <div class="sw-settings__rows">
              <div
                v-for="item in group.list"
                :key="item.key"
                class="sw-settings__row"
              >
                <div class="sw-settings__label">
                  <span>{{ item.label }}</span>
                  <small class="sw-dim">{{ item.description }}</small>
                </div>
                <div class="sw-settings__control">
                  <ReSegmented
                    v-if="item.type === 'boolean'"
                    :model-value="boolOn(item.key) ? '1' : '0'"
                    :options="[
                      { label: '开启', value: '1' },
                      { label: '关闭', value: '0' },
                    ]"
                    @update:model-value="
                      (v: string | number | boolean) => setBool(item.key, v)
                    "
                  />
                  <ReInputNumber
                    v-else-if="item.type === 'int' || item.type === 'long'"
                    layout="modern"
                    :model-value="numOf(item.key, item.defaultValue)"
                    :min="item.min > 0 ? item.min : undefined"
                    :max="item.max > 0 ? item.max : undefined"
                    @update:model-value="
                      (v: number | null | undefined) => setValue(item.key, v)
                    "
                  />
                  <ReSelect
                    v-else-if="item.type === 'enum'"
                    :model-value="values[item.key]"
                    :data="[
                      { label: '保留远程文件名', value: 'original' },
                      { label: '按目录约定重命名', value: 'parsed' },
                    ]"
                    @update:model-value="
                      (v: unknown) => setValue(item.key, v as string)
                    "
                  />
                  <ReInput
                    v-else
                    :model-value="values[item.key] ?? ''"
                    clearable
                    @update:model-value="
                      (v: string | number | null | undefined) =>
                        setValue(item.key, v)
                    "
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>

    <ReDialog
      v-model="dirDialog"
      :title="editingDir ? '编辑目录' : '新增目录'"
      width="560"
      :footer-hidden="false"
      confirm-text="保存"
      cancel-text="取消"
      @ok="saveDir"
      @cancel="dirDialog = false"
    >
      <el-form :model="dirForm" label-width="90px">
        <ReFormItem label="名称" required
          ><ReInput v-model="dirForm.name" placeholder="如：Windows 安装包仓库"
        /></ReFormItem>
        <ReFormItem label="路径" required
          ><ReInput v-model="dirForm.path" placeholder="D:\\software\\packages"
        /></ReFormItem>
        <ReFormItem label="递归">
          <ReSegmented
            :model-value="dirForm.recursive ? '1' : '0'"
            :options="[
              { label: '递归子目录', value: '1' },
              { label: '仅本层', value: '0' },
            ]"
            @update:model-value="
              (v: string | number | boolean) =>
                (dirForm.recursive = String(v) === '1')
            "
          />
        </ReFormItem>
        <ReFormItem label="启用">
          <ReSegmented
            :model-value="String(dirForm.enabled)"
            :options="[
              { label: '启用', value: '1' },
              { label: '停用', value: '0' },
            ]"
            @update:model-value="
              (v: string | number | boolean) =>
                (dirForm.enabled = String(v) === '0' ? 0 : 1)
            "
          />
        </ReFormItem>
        <ReFormItem label="备注"
          ><ReInput v-model="dirForm.note" placeholder="可选说明"
        /></ReFormItem>
      </el-form>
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
.sw-section .sw-empty {
  padding: 22px 12px;
}
.sw-dir-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.sw-dir-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 4px;
  border-top: 1px solid var(--el-border-color-lighter);
}
.sw-dir-row:first-child {
  border-top: none;
}
.sw-dir-row__main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 220px;
  flex: 1 1 auto;
}
.sw-dir-row__name {
  font-size: 13px;
}
.sw-dir-row__path {
  font-family: var(--el-font-family);
  font-size: 12px;
  color: var(--el-text-color-secondary);
  word-break: break-all;
}
.sw-dir-row__meta {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
  font-size: 12px;
}
.sw-settings {
  display: flex;
  flex-direction: column;
}
.sw-settings__group {
  padding: 10px 0;
}
.sw-settings__group + .sw-settings__group {
  border-top: 1px solid var(--el-border-color-lighter);
  margin-top: 6px;
}
.sw-settings__title {
  margin: 0 0 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-regular);
}
.sw-settings__rows {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.sw-settings__row {
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 10px 0;
  border-top: 1px solid var(--el-border-color-lighter);
}
.sw-settings__row:first-child {
  border-top: none;
}
.sw-settings__label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: 1 1 auto;
  min-width: 0;
}
.sw-settings__label small {
  font-size: 12px;
}
.sw-settings__control {
  flex: 0 0 320px;
  max-width: 50%;
  display: flex;
  justify-content: flex-end;
}
.sw-settings-loading {
  padding: 40px;
  text-align: center;
  color: var(--el-text-color-secondary);
}
</style>
<style src="../styles/software.css"></style>
