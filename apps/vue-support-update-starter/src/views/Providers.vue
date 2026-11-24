<template>
  <div class="up-page">
    <!-- 顶部渐变缎带：标题 + 保存操作 + 四项配置指标 -->
    <section class="up-ribbon">
      <div class="up-ribbon-top">
        <div class="up-ribbon-head">
          <h2 class="up-ribbon-title">提供商配置</h2>
          <p class="up-ribbon-sub">内置 + 用户 + 目录级合并，同名字段逐级覆盖</p>
        </div>
        <div class="up-ribbon-actions">
          <el-button class="up-ghost-btn" @click="resetForm">重置表单</el-button>
          <el-button class="up-solid-btn" :loading="saving" @click="saveProvider">保存（新增 / 覆盖）</el-button>
        </div>
      </div>

      <div class="up-kpis">
        <div class="up-kpi">
          <span class="up-kpi-value">{{ providers.length }}</span>
          <span class="up-kpi-label">全部配置</span>
        </div>
        <div class="up-kpi">
          <span class="up-kpi-value">{{ builtinCount }}</span>
          <span class="up-kpi-label">内置</span>
        </div>
        <div class="up-kpi">
          <span class="up-kpi-value">{{ userCount }}</span>
          <span class="up-kpi-label">用户</span>
        </div>
        <div class="up-kpi">
          <span class="up-kpi-value">{{ githubCount }}</span>
          <span class="up-kpi-label">含 GitHub 仓库</span>
        </div>
      </div>
    </section>

    <!-- 录入卡：新增 / 同名覆盖，只提交非空字段 -->
    <el-card shadow="never" class="up-form-card">
      <div class="up-filter-stack">
        <div>
          <div class="up-card-title">新增 / 覆盖配置</div>
          <div class="up-sub">同名字段覆盖：目录级 update-providers.json &gt; 用户 providers.json &gt; 内置。内置项不可删除，可同名覆盖。</div>
        </div>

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
      </div>
    </el-card>

    <!-- 过滤条：名称 / 来源筛选 + 操作消息 -->
    <el-card shadow="never" class="up-filter-card">
      <div class="up-toolbar">
        <el-input v-model="pQ" class="up-q" placeholder="按名称 / 别名过滤（本地过滤）" clearable />
        <el-select v-model="pSource" class="up-source" placeholder="来源不限" clearable>
          <el-option label="内置" value="builtin" />
          <el-option label="用户" value="user" />
        </el-select>
        <span class="up-msg">{{ filteredProviders.length }} / {{ providers.length }} 项</span>
        <span class="up-msg" :class="msgCls">{{ pMsg }}</span>
      </div>
    </el-card>

    <!-- 数据卡：配置列表（ReTable），行悬停展开「删除」 -->
    <el-card shadow="never" class="up-data-card">
      <div class="up-table-wrap">
        <ReTable
          :data="providerRows"
          :columns="providerColumns"
          :loading="loading"
          :settings="{ border: false }"
          :config="{ pagination: { enable: false }, toolbar: { enable: false } }"
          empty-text="暂无提供商配置"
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
            <span class="up-row-actions">
              <el-button link type="danger" size="small" @click="delProvider(asProvider(row).name)">删除</el-button>
            </span>
          </template>
        </ReTable>
      </div>
    </el-card>
  </div>
</template>

<script setup lang="ts">
/**
 * 提供商配置页
 *
 * 对应旧静态页 tab-providers：表单保存（新增/同名覆盖）+ 配置列表 + 删除（确认框，
 * 内置项由后端拒绝删除）。只收集非空字段，aliases 按逗号拆分为数组。
 *
 * 指标与筛选全部基于真实 /api/providers 结果做本地聚合，不新增字段。
 */
import { computed, onMounted, reactive, ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { getProviders, saveProvider as saveProviderApi, deleteProvider, type ProviderConfig } from "@/api/update";
import { errMsg } from "@/api/http";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";

const providers = ref<ProviderConfig[]>([]);
const loading = ref(false);
const saving = ref(false);
const pMsg = ref("");
const msgCls = ref("");

// ---------- ReTable 列定义与行工具（插槽行是 Record<string, unknown>，经工具函数收窄） ----------

const providerRows = computed(() => filteredProviders.value as unknown as Record<string, unknown>[]);

const providerColumns = computed<ReTableColumn[]>(() => [
  { prop: "name", label: "名称", minWidth: 160, showOverflowTooltip: true },
  {
    prop: "aliases",
    label: "别名",
    minWidth: 160,
    showOverflowTooltip: true,
    formatter: (row) => ((row as ProviderConfig).aliases || []).join(", ") || "-",
  },
  {
    prop: "officialSite",
    label: "官网",
    minWidth: 180,
    showOverflowTooltip: true,
    formatter: (row) => (row as ProviderConfig).officialSite || "-",
  },
  {
    prop: "releasePage",
    label: "发布页",
    minWidth: 180,
    showOverflowTooltip: true,
    formatter: (row) => (row as ProviderConfig).releasePage || "-",
  },
  {
    prop: "githubRepo",
    label: "GitHub",
    minWidth: 150,
    showOverflowTooltip: true,
    formatter: (row) => (row as ProviderConfig).githubRepo || "-",
  },
  {
    prop: "format",
    label: "格式",
    width: 90,
    formatter: (row) => (row as ProviderConfig).format || "-",
  },
  { prop: "ops", label: "操作", width: 90, align: "right", fixed: "right" },
]);

function asProvider(row: unknown): ProviderConfig {
  return row as ProviderConfig;
}

/** 本地筛选：名称 / 别名关键字 + 内置 / 用户来源 */
const pQ = ref("");
const pSource = ref("");

const filteredProviders = computed(() => {
  const q = pQ.value.trim().toLowerCase();
  const src = pSource.value || "";
  return providers.value.filter((p) => {
    if (src === "builtin" && !p.builtin) return false;
    if (src === "user" && p.builtin) return false;
    if (!q) return true;
    const hay = [p.name, ...(p.aliases || [])].join(" ").toLowerCase();
    return hay.includes(q);
  });
});

const builtinCount = computed(() => providers.value.filter((p) => !!p.builtin).length);
const userCount = computed(() => providers.value.filter((p) => !p.builtin).length);
const githubCount = computed(() => providers.value.filter((p) => !!p.githubRepo).length);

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
    await loadProviders();
  } catch (e) {
    pMsg.value = "保存失败: " + errMsg(e);
    msgCls.value = "err";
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
    if (!r.removed) ElMessage.warning(r.message);
    await loadProviders();
  } catch (e) {
    pMsg.value = "删除失败: " + errMsg(e);
    msgCls.value = "err";
  }
}

onMounted(loadProviders);
</script>

<style scoped>
/* 录入卡内标题与说明收紧（间距交给 .up-filter-stack 的 gap） */
.up-form-card .up-card-title {
  margin-bottom: 2px;
}

.up-form-card .up-sub {
  margin: 0;
}

.up-q {
  width: 240px;
}

.up-source {
  width: 140px;
}

@media (max-width: 640px) {
  .up-q,
  .up-source {
    width: 100%;
  }
}
</style>