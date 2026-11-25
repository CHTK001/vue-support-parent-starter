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
        <span class="up-stat-value">{{ githubCount }}</span>
        <span class="up-stat-label">含 GitHub 仓库</span>
      </div>
    </div>

    <!-- 模板目录：按生态分组，点击模板预填表单并打开抽屉 -->
    <el-card shadow="never" class="up-data-card up-tpl-card">
      <template #header>
        <div class="up-tpl-head">
          <span class="up-card-title">提供商模板目录</span>
          <span class="up-sub">点击模板一键预填；{version} / {owner} / {repo} 等占位符由后端在下载时替换，其余路径段按实际仓库改写</span>
        </div>
      </template>
      <div class="up-tpl-groups">
        <div v-for="g in templateGroups" :key="g.group" class="up-tpl-group">
          <span class="up-tpl-group-name">{{ g.group }}</span>
          <div class="up-tpl-chips">
            <button
              v-for="t in g.items"
              :key="t.name"
              type="button"
              class="up-tpl-chip"
              :title="t.desc"
              @click="applyTemplate(t)"
            >
              <span class="up-tpl-chip-name">{{ t.name }}</span>
              <span class="up-tpl-chip-desc">{{ t.desc }}</span>
            </button>
          </div>
        </div>
      </div>
    </el-card>

    <!-- 工具栏：ReSearch（关键词 / 来源）+ 新增入口放 title-extra -->
    <ReSearch
      v-model="searchModel"
      :filters="searchFilters"
      title="提供商过滤"
      @search="applySearch"
      @reset="applySearch"
    >
      <template #title-extra>
        <el-button type="primary" :icon="Plus" @click="openCreate">新增提供商</el-button>
      </template>
      <template #footer>
        <span class="up-meta">{{ filteredProviders.length }} / {{ providers.length }} 项 · 同名字段逐级覆盖：目录 &gt; 用户 &gt; 内置</span>
        <span class="up-msg" :class="msgCls">{{ pMsg }}</span>
      </template>
    </ReSearch>

    <!-- 数据卡：配置列表，操作列 square 按钮常显（编辑 / 删除） -->
    <el-card shadow="never" class="up-data-card">
      <div class="up-table-wrap">
        <ReTable
          :data="providerRows"
          :columns="providerColumns"
          :loading="loading"
          :settings="{ border: false }"
          :config="{ pagination: { enable: false }, toolbar: { enable: false }, selection: { enable: false } }"
          empty-text="暂无提供商配置，可从上方模板目录一键新增"
          :layout-table="{ fill: true }"
          table-id="update-providers"
        >
          <template #col-name="{ row }">
            <span class="up-name">{{ asProvider(row).name }}</span>
            <el-tag class="up-active-tag" :type="asProvider(row).builtin ? 'info' : 'primary'" size="small" effect="plain">
              {{ asProvider(row).builtin ? '内置' : '用户' }}
            </el-tag>
          </template>
          <template #col-ops="{ row }">
            <div class="up-ops">
              <ReButton
                layout="square"
                icon="Edit"
                type="default"
                tip="编辑 / 同名覆盖"
                @click="openEdit(asProvider(row))"
              />
              <ReButton
                layout="square"
                icon="Delete"
                type="danger"
                tip="删除"
                @click="delProvider(asProvider(row).name)"
              />
            </div>
          </template>
        </ReTable>
      </div>
    </el-card>

    <!-- 新增 / 编辑抽屉：表单移入抽屉，保存带 loading -->
    <el-drawer v-model="drawerVisible" :title="drawerTitle" size="560px" :close-on-click-modal="false">
      <el-form label-position="top" class="up-drawer-form">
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
          <el-form-item label="备注 note">
            <el-input v-model="form.note" clearable />
          </el-form-item>
        </div>
        <div class="up-sub">同名字段覆盖：目录级 update-providers.json &gt; 用户 providers.json &gt; 内置。内置项不可删除，可同名覆盖。</div>
      </el-form>
      <template #footer>
        <el-button @click="drawerVisible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="saveProvider">保存（新增 / 覆盖）</el-button>
      </template>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
/**
 * 提供商配置页
 *
 * 对应旧静态页 tab-providers：表单移入右侧抽屉（新增 / 同名覆盖共用），
 * 模板目录按生态分组一键预填；列表操作列 square 按钮常显（编辑 / 删除）。
 * 删除走确认框，内置项由后端拒绝删除。只收集非空字段，aliases 按逗号拆分为数组。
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
  PROVIDER_TEMPLATES,
  type ProviderConfig,
  type ProviderTemplate,
} from "@/api/update";
import { errMsg } from "@/api/http";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";
import ReSearch from "@repo/ui/re-search";
import ReButton from "@repo/ui/re-button";

const providers = ref<ProviderConfig[]>([]);
const loading = ref(false);
const saving = ref(false);
const pMsg = ref("");
const msgCls = ref("");

// ---------- 统计指标（真实列表聚合） ----------

const builtinCount = computed(() => providers.value.filter((p) => !!p.builtin).length);
const userCount = computed(() => providers.value.filter((p) => !p.builtin).length);
const githubCount = computed(() => providers.value.filter((p) => !!p.githubRepo).length);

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

/** 点击模板：预填表单并打开抽屉（新增语义） */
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
  drawerVisible.value = true;
}

// ---------- ReSearch 过滤（本地实时过滤，值变化即生效） ----------

const searchModel = ref<Record<string, unknown>>({ keyword: "", source: "" });

const searchFilters = [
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
];

/** 点搜索 / 重置时的回调（过滤本身由 computed 随 modelValue 实时生效） */
function applySearch() {
  /* 本地过滤已实时响应 modelValue，这里保留扩展点 */
}

const filteredProviders = computed(() => {
  const q = String(searchModel.value.keyword || "").trim().toLowerCase();
  const src = String(searchModel.value.source || "");
  return providers.value.filter((p) => {
    if (src === "builtin" && !p.builtin) return false;
    if (src === "user" && p.builtin) return false;
    if (!q) return true;
    const hay = [p.name, ...(p.aliases || [])].join(" ").toLowerCase();
    return hay.includes(q);
  });
});

// ---------- ReTable 列定义与行工具（插槽行是 Record<string, unknown>，经工具函数收窄） ----------

const providerRows = computed(() => filteredProviders.value as unknown as Record<string, unknown>[]);

const providerColumns = computed<ReTableColumn[]>(() => [
  { prop: "name", label: "名称", minWidth: 160, showOverflowTooltip: true },
  {
    prop: "aliases",
    label: "别名",
    minWidth: 140,
    showOverflowTooltip: true,
    formatter: (row) => (asProvider(row).aliases || []).join(", ") || "-",
  },
  {
    prop: "officialSite",
    label: "官网",
    minWidth: 180,
    showOverflowTooltip: true,
    formatter: (row) => asProvider(row).officialSite || "-",
  },
  {
    prop: "releasePage",
    label: "发布页",
    minWidth: 180,
    showOverflowTooltip: true,
    formatter: (row) => asProvider(row).releasePage || "-",
  },
  {
    prop: "githubRepo",
    label: "GitHub",
    minWidth: 150,
    showOverflowTooltip: true,
    formatter: (row) => asProvider(row).githubRepo || "-",
  },
  {
    prop: "format",
    label: "格式",
    width: 90,
    formatter: (row) => asProvider(row).format || "-",
  },
  { prop: "ops", label: "操作", width: 120, align: "right", fixed: "right" },
]);

function asProvider(row: unknown): ProviderConfig {
  return row as ProviderConfig;
}

// ---------- 抽屉表单（新增 / 同名覆盖共用） ----------

const drawerVisible = ref(false);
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
  form.note = "";
  pMsg.value = "";
  msgCls.value = "";
}

function openCreate() {
  resetForm();
  editingName.value = null;
  drawerVisible.value = true;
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
  form.note = p.note || "";
  editingName.value = p.name;
  drawerVisible.value = true;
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
  put(form.note, "note");
  const aliases = form.aliases.trim();
  if (aliases) body.aliases = aliases.split(",").map((s) => s.trim()).filter(Boolean);
  saving.value = true;
  try {
    await saveProviderApi(body);
    pMsg.value = "已保存 " + name;
    msgCls.value = "ok";
    ElMessage.success("已保存 " + name);
    drawerVisible.value = false;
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
    await loadProviders();
  } catch (e) {
    pMsg.value = "删除失败: " + errMsg(e);
    msgCls.value = "err";
    ElMessage.error("删除失败: " + errMsg(e));
  }
}

onMounted(loadProviders);
</script>
