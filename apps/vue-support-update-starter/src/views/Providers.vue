<template>
  <div class="up-page">
    <el-card shadow="never">
      <div class="up-card-title">提供商配置（内置 + 用户 + 目录级合并）</div>
      <div class="up-sub">同名字段覆盖：目录级 update-providers.json &gt; 用户 providers.json &gt; 内置。内置项不可删除，可同名覆盖。</div>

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

      <div class="up-toolbar" style="margin-top: 8px">
        <el-button type="primary" @click="saveProvider">保存（新增/覆盖）</el-button>
        <span class="up-msg" :class="msgCls">{{ pMsg }}</span>
      </div>

      <el-table :data="providers" v-loading="loading" empty-text="暂无提供商配置">
        <el-table-column label="名称" min-width="160" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="up-name">{{ row.name }}</span>
            <el-tag class="up-active-tag" :type="row.builtin ? 'info' : 'primary'" size="small" effect="plain">
              {{ row.builtin ? '内置' : '用户' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="别名" min-width="160" show-overflow-tooltip>
          <template #default="{ row }">{{ (row.aliases || []).join(', ') || '-' }}</template>
        </el-table-column>
        <el-table-column label="官网" min-width="180" show-overflow-tooltip>
          <template #default="{ row }">{{ row.officialSite || '-' }}</template>
        </el-table-column>
        <el-table-column label="发布页" min-width="180" show-overflow-tooltip>
          <template #default="{ row }">{{ row.releasePage || '-' }}</template>
        </el-table-column>
        <el-table-column label="GitHub" min-width="150" show-overflow-tooltip>
          <template #default="{ row }">{{ row.githubRepo || '-' }}</template>
        </el-table-column>
        <el-table-column label="格式" width="90">
          <template #default="{ row }">{{ row.format || '-' }}</template>
        </el-table-column>
        <el-table-column label="操作" width="90" fixed="right">
          <template #default="{ row }">
            <el-button link type="danger" @click="delProvider(row.name)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-card>
  </div>
</template>

<script setup lang="ts">
/**
 * 提供商配置页
 *
 * 对应旧静态页 tab-providers：表单保存（新增/同名覆盖）+ 配置列表 + 删除（确认框，
 * 内置项由后端拒绝删除）。只收集非空字段，aliases 按逗号拆分为数组。
 */
import { onMounted, reactive, ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { getProviders, saveProvider as saveProviderApi, deleteProvider, type ProviderConfig } from "@/api/update";
import { errMsg } from "@/api/http";

const providers = ref<ProviderConfig[]>([]);
const loading = ref(false);
const pMsg = ref("");
const msgCls = ref("");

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
  try {
    await saveProviderApi(body);
    pMsg.value = "已保存 " + name;
    msgCls.value = "ok";
    await loadProviders();
  } catch (e) {
    pMsg.value = "保存失败: " + errMsg(e);
    msgCls.value = "err";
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
