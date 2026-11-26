<template>
  <div class="up-page">
    <!-- 统计条：四项配置指标（替代顶部渐变缎带） -->
    <div class="up-stat-row">
      <div class="up-stat">
        <span class="up-stat-value">{{ providers.length }}</span>
        <span class="up-stat-label">全部配置</span>
      </div>
      <div class="up-stat">
        <span class="up-stat-value">{{ builtinCount }}</span>
        <span class="up-stat-label">内置</span>
      </div>
      <div class="up-stat is-ok">
        <span class="up-stat-value">{{ userCount }}</span>
        <span class="up-stat-label">用户</span>
      </div>
      <div class="up-stat is-run">
        <span class="up-stat-value">{{ sourceCount }}</span>
        <span class="up-stat-label">包源（SPI）</span>
      </div>
    </div>

    <!-- 工具栏：ReSearch（关键词 / 来源 + 模板下拉）+ 新增入口放 title-extra -->
    <ReSearch
      v-model="searchModel"
      :filters="searchFilters"
      class="up-provider-search"
      title="提供商过滤"
      @search="applySearch"
      @reset="applySearch"
    >
      <template #title-extra>
        <el-button @click="sourcesVisible = true">包源能力（SPI）</el-button>
        <el-select
          v-model="templatePick"
          class="up-tpl-pick"
          placeholder="从模板新增"
          clearable
          filterable
          @change="onTemplatePick"
        >
          <el-option-group v-for="g in templateGroups" :key="g.group" :label="g.group">
            <el-option
              v-for="t in g.items"
              :key="t.name"
              :label="t.name + ' · ' + t.desc"
              :value="t.name"
            />
          </el-option-group>
        </el-select>
        <el-button type="primary" :icon="Plus" @click="openCreate">新增提供商</el-button>
      </template>
      <template #footer>
        <span class="up-msg" :class="msgCls">{{ pMsg }}</span>
      </template>
    </ReSearch>

    <!-- 方案 03：提供商对象列表 + 常驻档案 / 编辑表单。 -->
    <div class="up-split-layout up-provider-layout">
      <section class="up-object-list" aria-label="提供商配置">
        <div class="up-object-list__head">
          <span>提供商配置</span>
          <span>{{ filteredProviders.length }} / {{ providers.length }}</span>
        </div>
        <div v-if="loading && !providers.length" class="up-inline-empty">正在读取配置…</div>
        <div v-else-if="!filteredProviders.length" class="up-inline-empty">没有匹配的提供商配置。</div>
        <div v-else class="up-object-list__items">
          <button
            v-for="provider in filteredProviders"
            :key="provider.name"
            type="button"
            class="up-object-item"
            :class="{ 'is-active': selectedProvider?.name === provider.name && !editorOpen }"
            :aria-pressed="selectedProvider?.name === provider.name && !editorOpen"
            @click="selectProvider(provider.name)"
          >
            <span class="up-logo-fallback">{{ provider.name.charAt(0).toUpperCase() || "?" }}</span>
            <span class="up-object-item__body">
              <span class="up-object-item__title">{{ provider.name }}</span>
              <span class="up-object-item__meta">{{ provider.aliases?.join(" · ") || provider.platform || "未设置别名" }}</span>
            </span>
            <el-tag size="small" effect="plain" :type="provider.builtin ? 'info' : 'primary'">
              {{ provider.builtin ? "内置" : "用户" }}
            </el-tag>
          </button>
        </div>
      </section>

      <el-card shadow="never" class="up-data-card up-detail-card up-provider-card">
        <template v-if="editorOpen">
          <div class="up-detail-head">
            <div>
              <h2 class="up-detail-title">{{ drawerTitle }}</h2>
              <p class="up-detail-subtitle">配置保存到后端提供商清单。</p>
            </div>
            <el-button @click="cancelEditor">取消编辑</el-button>
          </div>
          <el-form label-position="top" class="up-inline-provider-form">
            <div class="up-form-grid">
              <el-form-item label="名称 name" required>
                <el-input v-model="form.name" placeholder="必填，如 myapp" clearable />
              </el-form-item>
              <el-form-item label="别名 aliases">
                <el-input v-model="form.aliases" placeholder="逗号分隔" clearable />
              </el-form-item>
              <el-form-item label="官网 officialSite">
                <el-input v-model="form.officialSite" placeholder="https://..." clearable />
              </el-form-item>
              <el-form-item label="发布页 releasePage">
                <el-input v-model="form.releasePage" placeholder="https://..." clearable />
              </el-form-item>
              <el-form-item label="GitHub 仓库 githubRepo">
                <el-input v-model="form.githubRepo" placeholder="owner/repo" clearable />
              </el-form-item>
              <el-form-item label="下载模板 downloadUrl">
                <el-input v-model="form.downloadUrl" placeholder="支持 {version} 占位符" clearable />
              </el-form-item>
              <el-form-item label="包格式 format">
                <el-input v-model="form.format" placeholder="exe / msi / zip" clearable />
              </el-form-item>
              <el-form-item label="平台 platform">
                <el-select v-model="form.platform" placeholder="按平台检索 / 安装">
                  <el-option v-for="p in platformOptions" :key="p.value" :label="p.label" :value="p.value" />
                </el-select>
              </el-form-item>
              <el-form-item label="分类 category">
                <el-select v-model="form.category">
                  <el-option label="软件" value="software" />
                  <el-option label="动态库" value="library" />
                </el-select>
              </el-form-item>
              <el-form-item label="厂商 vendor">
                <el-select v-model="form.vendor">
                  <el-option label="官方" value="official" />
                  <el-option label="三方" value="third-party" />
                </el-select>
              </el-form-item>
              <el-form-item label="区域 region">
                <el-select v-model="form.region">
                  <el-option label="国内" value="cn" />
                  <el-option label="国外" value="intl" />
                </el-select>
              </el-form-item>
              <el-form-item label="备注 note">
                <el-input v-model="form.note" clearable />
              </el-form-item>
            </div>
            <p class="up-sub">同名字段覆盖：目录级 update-providers.json &gt; 用户 providers.json &gt; 内置。内置项可同名覆盖，不可删除。</p>
          </el-form>
          <div class="up-detail-actions">
            <span class="up-msg" :class="msgCls">{{ pMsg }}</span>
            <el-button type="primary" :loading="saving" @click="saveProvider">保存配置</el-button>
          </div>
        </template>
        <template v-else-if="selectedProvider">
          <div class="up-detail-head">
            <div class="up-name-cell">
              <span class="up-logo-fallback">{{ selectedProvider.name.charAt(0).toUpperCase() || "?" }}</span>
              <h2 class="up-detail-title">{{ selectedProvider.name }}</h2>
            </div>
            <el-tag :type="selectedProvider.builtin ? 'info' : 'primary'" effect="plain">{{ selectedProvider.builtin ? "内置配置" : "用户配置" }}</el-tag>
          </div>
          <p class="up-detail-subtitle">{{ selectedProvider.aliases?.join(" · ") || "未配置别名" }}</p>
          <dl class="up-provider-detail">
            <div><dt>平台 / 分类</dt><dd>{{ platformText(selectedProvider.platform) }} · {{ selectedProvider.category === "library" ? "动态库" : "软件" }}</dd></div>
            <div><dt>厂商 / 区域</dt><dd>{{ selectedProvider.vendor === "third-party" ? "三方" : "官方" }} · {{ selectedProvider.region === "cn" ? "国内" : "国外" }}</dd></div>
            <div><dt>官网</dt><dd>{{ selectedProvider.officialSite || "未设置" }}</dd></div>
            <div><dt>发布页</dt><dd>{{ selectedProvider.releasePage || "未设置" }}</dd></div>
            <div><dt>GitHub 仓库</dt><dd>{{ selectedProvider.githubRepo || "未设置" }}</dd></div>
            <div><dt>包格式</dt><dd>{{ selectedProvider.format || "未设置" }}</dd></div>
            <div class="up-provider-detail__wide"><dt>下载模板</dt><dd>{{ selectedProvider.downloadUrl || "未设置" }}</dd></div>
            <div class="up-provider-detail__wide"><dt>备注</dt><dd>{{ selectedProvider.note || "未设置" }}</dd></div>
          </dl>
          <div class="up-detail-actions">
            <span class="up-msg" :class="msgCls">{{ pMsg }}</span>
            <el-button @click="openEdit(selectedProvider)">编辑配置</el-button>
            <el-button type="danger" :disabled="selectedProvider.builtin" @click="delProvider(selectedProvider.name)">删除配置</el-button>
          </div>
        </template>
        <div v-else class="up-inline-empty">选择左侧配置查看提供商档案。</div>
      </el-card>
    </div>

    <!-- 包源能力：内置包源 SPI（检索 / 版本 / 下载 / 安装由同一实现承担） -->
    <el-dialog v-model="sourcesVisible" title="检索源能力（包管理器 SPI）" width="880px" top="8vh">
      <div class="up-sub">
        检索、版本、下载、安装由同一个包源实现承担；命中结果的「提供商」列即这里的能力名，下载时按该源落盘到配置的软件目录。
      </div>
      <ReTable
        :data="sourceRows"
        :columns="sourceColumns"
        :loading="sourcesLoading"
        :settings="{ border: true }"
        :config="{ pagination: { enable: false }, toolbar: { enable: false }, selection: { enable: false } }"
        empty-text="未取到包源清单（/api/sources）"
        :layout-table="{ fill: false, minHeight: 0 }"
        table-id="update-sources"
      >
        <template #col-tags="{ row }">
          <el-tag class="up-src-tag" :type="asSource(row).vendor === 'third-party' ? 'warning' : 'success'" effect="plain" size="small">
            {{ asSource(row).vendor === "third-party" ? "三方" : "官方" }}
          </el-tag>
          <el-tag class="up-src-tag" type="info" effect="plain" size="small">
            {{ asSource(row).region === "cn" ? "国内" : "国外" }}
          </el-tag>
        </template>
      </ReTable>
      <template #footer>
        <el-button @click="sourcesVisible = false">关闭</el-button>
      </template>
    </el-dialog>

  </div>
</template>

<script setup lang="ts">
/**
 * 提供商配置页
 *
 * 提供商对象列表旁常驻档案和编辑表单；模板预填、同名覆盖、删除确认与包源能力保留。
 * 删除是否允许由后端判定；aliases 按逗号拆分为数组。
 *
 * 指标与筛选全部基于真实 /api/providers 结果做本地聚合，不新增字段。
 */
import { computed, onMounted, reactive, ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { Plus } from "@element-plus/icons-vue";
import {
  getProviders,
  saveProvider as saveProviderApi,
  deleteProvider,
  getSources,
  PROVIDER_TEMPLATES,
  type ProviderConfig,
  type ProviderTemplate,
  type SourceInfo,
} from "@/api/update";
import { errMsg } from "@/api/http";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";
import ReSearch from "@repo/ui/re-search";

const providers = ref<ProviderConfig[]>([]);
const loading = ref(false);
const saving = ref(false);
const pMsg = ref("");
const msgCls = ref("");

// ---------- 统计指标（真实列表聚合） ----------

const builtinCount = computed(() => providers.value.filter((p) => !!p.builtin).length);
const userCount = computed(() => providers.value.filter((p) => !p.builtin).length);

// ---------- 包源清单（SPI）与平台下拉 ----------

const sources = ref<SourceInfo[]>([]);
const sourcesVisible = ref(false);
const sourcesLoading = ref(false);

/** 包源 SPI 能力数（/api/sources：检索 / 版本 / 下载 / 安装同一实现） */
const sourceCount = computed(() => sources.value.length);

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

/** 平台下拉：包源声明的平台 + 已配置提供商用到的平台 */
const platformOptions = computed(() => {
  const set = new Set<string>(["windows"]);
  for (const s of sources.value) {
    if (s.platform) set.add(s.platform);
  }
  for (const p of providers.value) {
    if (p.platform) set.add(p.platform);
  }
  return [...set].map((p) => ({ label: platformText(p), value: p }));
});

async function loadSources() {
  sourcesLoading.value = true;
  try {
    sources.value = (await getSources()) || [];
  } catch (e) {
    pMsg.value = "包源清单加载失败: " + errMsg(e);
    msgCls.value = "err";
  } finally {
    sourcesLoading.value = false;
  }
}

const sourceRows = computed(() => sources.value as unknown as Record<string, unknown>[]);

const sourceColumns = computed<ReTableColumn[]>(() => [
  { prop: "label", label: "包源", minWidth: 200, showOverflowTooltip: true },
  { prop: "id", label: "标识", width: 130, showOverflowTooltip: true },
  {
    prop: "platform",
    label: "平台",
    width: 110,
    formatter: (row) => platformText(asSource(row).platform),
  },
  {
    prop: "category",
    label: "分类",
    width: 96,
    formatter: (row) => (asSource(row).category === "library" ? "动态库" : "软件"),
  },
  { prop: "tags", label: "标签", width: 150 },
]);

function asSource(row: unknown): SourceInfo {
  return row as SourceInfo;
}

// ---------- 模板目录（按 group 分组，保持模板声明顺序） ----------

const templateGroups = computed(() => {
  const groups: { group: string; items: ProviderTemplate[] }[] = [];
  for (const t of PROVIDER_TEMPLATES) {
    let g = groups.find((x) => x.group === t.group);
    if (!g) {
      g = { group: t.group, items: [] };
      groups.push(g);
    }
    g.items.push(t);
  }
  return groups;
});

/** 模板下拉当前选中项（只作触发用，选完即复位，避免与「已应用」状态混淆） */
const templatePick = ref("");

/** 下拉选中某模板：按名称取模板 → 预填常驻编辑区 → 复位下拉 */
function onTemplatePick(name: string) {
  const t = PROVIDER_TEMPLATES.find((x) => x.name === name);
  templatePick.value = "";
  if (t) applyTemplate(t);
}

/** 点击模板：预填表单并打开编辑区（新增语义） */
function applyTemplate(t: ProviderTemplate) {
  resetForm();
  form.name = t.name;
  form.aliases = (t.aliases || []).join(", ");
  form.officialSite = t.officialSite || "";
  form.releasePage = t.releasePage || "";
  form.githubRepo = t.githubRepo || "";
  form.downloadUrl = t.downloadUrl || "";
  form.format = t.format || "";
  form.note = t.note || "";
  editingName.value = null;
  editorOpen.value = true;
}

// ---------- ReSearch 过滤（本地实时过滤，值变化即生效） ----------

const searchModel = ref<Record<string, unknown>>({
  keyword: "",
  source: "",
  platform: "",
  category: "",
  vendor: "",
  region: "",
});

const searchFilters = computed(() => [
  { key: "keyword", label: "关键词", type: "input" as const, placeholder: "名称 / 别名" },
  {
    key: "source",
    label: "来源",
    type: "select" as const,
    placeholder: "来源不限",
    options: [
      { label: "内置", value: "builtin" },
      { label: "用户", value: "user" },
    ],
  },
  {
    key: "platform",
    label: "平台",
    type: "select" as const,
    placeholder: "全部平台",
    options: platformOptions.value,
  },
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
    key: "vendor",
    label: "厂商",
    type: "select" as const,
    placeholder: "不限",
    options: [
      { label: "官方", value: "official" },
      { label: "三方", value: "third-party" },
    ],
  },
  {
    key: "region",
    label: "区域",
    type: "select" as const,
    placeholder: "不限",
    options: [
      { label: "国内", value: "cn" },
      { label: "国外", value: "intl" },
    ],
  },
]);

/** 点搜索 / 重置时的回调（过滤本身由 computed 随 modelValue 实时生效） */
function applySearch() {
  /* 本地过滤已实时响应 modelValue，这里保留扩展点 */
}

const filteredProviders = computed(() => {
  const q = String(searchModel.value.keyword || "").trim().toLowerCase();
  const src = String(searchModel.value.source || "");
  const platform = String(searchModel.value.platform || "");
  const category = String(searchModel.value.category || "");
  const vendor = String(searchModel.value.vendor || "");
  const region = String(searchModel.value.region || "");
  return providers.value.filter((p) => {
    if (src === "builtin" && !p.builtin) return false;
    if (src === "user" && p.builtin) return false;
    if (platform && (p.platform || "windows") !== platform) return false;
    if (category && (p.category || "software") !== category) return false;
    if (vendor && (p.vendor || "official") !== vendor) return false;
    if (region && (p.region || "intl") !== region) return false;
    if (!q) return true;
    const hay = [p.name, ...(p.aliases || [])].join(" ").toLowerCase();
    return hay.includes(q);
  });
});

const selectedProvider = computed(() =>
  filteredProviders.value.find((provider) => provider.name === selectedName.value) || filteredProviders.value[0] || null,
);

function selectProvider(name: string) {
  selectedName.value = name;
  editorOpen.value = false;
}

// ---------- 常驻档案表单（新增 / 同名覆盖共用） ----------

const editorOpen = ref(false);
const selectedName = ref("");
/** 正在编辑的配置名；null 表示新增 */
const editingName = ref<string | null>(null);
const drawerTitle = computed(() =>
  editingName.value ? "覆盖配置：" + editingName.value : "新增提供商",
);

const form = reactive({
  name: "",
  aliases: "",
  officialSite: "",
  releasePage: "",
  githubRepo: "",
  downloadUrl: "",
  format: "",
  platform: "windows",
  category: "software",
  vendor: "official",
  region: "intl",
  note: "",
});

/** 清空录入表单（仅本地状态） */
function resetForm() {
  form.name = "";
  form.aliases = "";
  form.officialSite = "";
  form.releasePage = "";
  form.githubRepo = "";
  form.downloadUrl = "";
  form.format = "";
  form.platform = "windows";
  form.category = "software";
  form.vendor = "official";
  form.region = "intl";
  form.note = "";
  pMsg.value = "";
  msgCls.value = "";
}

function openCreate() {
  resetForm();
  editingName.value = null;
  editorOpen.value = true;
}

function openEdit(p: ProviderConfig) {
  resetForm();
  form.name = p.name;
  form.aliases = (p.aliases || []).join(", ");
  form.officialSite = p.officialSite || "";
  form.releasePage = p.releasePage || "";
  form.githubRepo = p.githubRepo || "";
  form.downloadUrl = p.downloadUrl || "";
  form.format = p.format || "";
  form.platform = p.platform || "windows";
  form.category = p.category || "software";
  form.vendor = p.vendor || "official";
  form.region = p.region || "intl";
  form.note = p.note || "";
  editingName.value = p.name;
  selectedName.value = p.name;
  editorOpen.value = true;
}

function cancelEditor() {
  editorOpen.value = false;
  editingName.value = null;
}

async function loadProviders() {
  loading.value = true;
  try {
    providers.value = (await getProviders()) || [];
  } catch (e) {
    pMsg.value = "加载失败: " + errMsg(e);
    msgCls.value = "err";
  } finally {
    loading.value = false;
  }
}

/** 保存（新增或同名覆盖） */
async function saveProvider() {
  const name = form.name.trim();
  if (!name) {
    pMsg.value = "name 必填";
    msgCls.value = "err";
    ElMessage.warning("name 必填");
    return;
  }
  const body: Record<string, unknown> = { name };
  const put = (v: string, field: string) => {
    const t = v.trim();
    if (t) body[field] = t;
  };
  put(form.officialSite, "officialSite");
  put(form.releasePage, "releasePage");
  put(form.githubRepo, "githubRepo");
  put(form.downloadUrl, "downloadUrl");
  put(form.format, "format");
  body.platform = form.platform;
  body.category = form.category;
  body.vendor = form.vendor;
  body.region = form.region;
  put(form.note, "note");
  const aliases = form.aliases.trim();
  if (aliases) body.aliases = aliases.split(",").map((s) => s.trim()).filter(Boolean);
  saving.value = true;
  try {
    await saveProviderApi(body);
    pMsg.value = "已保存 " + name;
    msgCls.value = "ok";
    ElMessage.success("已保存 " + name);
    selectedName.value = name;
    editorOpen.value = false;
    editingName.value = null;
    await loadProviders();
  } catch (e) {
    pMsg.value = "保存失败: " + errMsg(e);
    msgCls.value = "err";
    ElMessage.error("保存失败: " + errMsg(e));
  } finally {
    saving.value = false;
  }
}

/** 删除（确认框可取消；内置项后端会拒绝） */
async function delProvider(name: string) {
  try {
    await ElMessageBox.confirm("删除提供商配置 " + name + "？（内置项不可删）", "删除提供商", {
      type: "warning",
      confirmButtonText: "删除",
      cancelButtonText: "取消",
    });
  } catch {
    return; // 用户取消
  }
  try {
    const r = await deleteProvider(name);
    pMsg.value = r.message;
    msgCls.value = r.removed ? "ok" : "err";
    if (r.removed) ElMessage.success(r.message);
    else ElMessage.warning(r.message);
    if (r.removed && selectedName.value === name) selectedName.value = "";
    await loadProviders();
  } catch (e) {
    pMsg.value = "删除失败: " + errMsg(e);
    msgCls.value = "err";
    ElMessage.error("删除失败: " + errMsg(e));
  }
}

onMounted(() => {
  void loadProviders();
  void loadSources();
});
</script>
