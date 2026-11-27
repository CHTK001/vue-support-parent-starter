<template>
  <div class="up-page up-provider-add-page">
    <section class="up-provider-add-head">
      <div>
        <h1 class="up-detail-title">新增提供商</h1>
        <p class="up-detail-subtitle">选择一个模板预填来源信息，也可以直接填写自定义提供商。</p>
      </div>
      <el-button @click="backToProviders">返回提供商配置</el-button>
    </section>

    <el-card shadow="never" class="up-data-card up-detail-card up-provider-add-card">
      <div class="up-provider-add-toolbar">
        <el-select v-model="selectedTemplate" filterable clearable class="up-tpl-pick" placeholder="选择模板（可选）">
          <el-option-group v-for="group in templateGroups" :key="group.label" :label="group.label">
            <el-option v-for="template in group.options" :key="template.name" :value="template.name">
              <span>{{ template.name }}</span>
              <span class="up-provider-template-desc">{{ template.desc }}</span>
            </el-option>
          </el-option-group>
        </el-select>
        <span class="up-meta">模板仅用于预填；请替换仓库、包名等占位符，只有下载模板中的 {version} 会自动替换。</span>
      </div>

      <el-alert
        v-if="form.vendor === 'third-party'"
        class="up-third-party-warning"
        type="warning"
        :closable="false"
        :title="form.sourceWarning || thirdPartyWarning"
      />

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
            <el-select v-model="form.platform">
              <el-option v-for="option in platformOptions" :key="option.value" :label="option.label" :value="option.value" />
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
          <el-form-item label="第三方来源提示 sourceWarning">
            <el-input v-model="form.sourceWarning" clearable />
          </el-form-item>
        </div>
        <p class="up-sub">来源信息会保存到提供商配置；第三方站点请核对下载地址、发布者与文件签名。</p>
      </el-form>

      <div class="up-detail-actions">
        <span class="up-msg" :class="msgCls">{{ message }}</span>
        <el-button @click="backToProviders">取消</el-button>
        <el-button type="primary" :loading="saving" @click="save">保存提供商</el-button>
      </div>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { ElMessage } from "element-plus";
import { errMsg } from "@/api/http";
import { saveProvider, PROVIDER_TEMPLATES, type ProviderTemplate } from "@/api/update";

const router = useRouter();
const selectedTemplate = ref("");
const saving = ref(false);
const message = ref("");
const msgCls = ref("");
const thirdPartyWarning = "该软件来源于第三方网站，请核对下载地址、发布者与文件签名后再下载或安装。";

const form = reactive({
  name: "", aliases: "", officialSite: "", releasePage: "", githubRepo: "", downloadUrl: "", format: "",
  platform: "windows", category: "software", vendor: "official", region: "intl", note: "", sourceWarning: "",
});

const platformLabels: Record<string, string> = {
  windows: "Windows", node: "Node.js", java: "Java", python: "Python", dotnet: ".NET", linux: "Linux", macos: "macOS", android: "Android",
};
const platformOptions = computed(() => Object.entries(platformLabels).map(([value, label]) => ({ value, label })));

const templateGroups = computed(() => {
  const groups = new Map<string, ProviderTemplate[]>();
  for (const template of PROVIDER_TEMPLATES) {
    const items = groups.get(template.group) || [];
    items.push(template);
    groups.set(template.group, items);
  }
  return [...groups].map(([label, options]) => ({ label, options }));
});

function applyTemplate(template: ProviderTemplate | undefined) {
  if (!template) return;
  form.name = template.name;
  form.aliases = (template.aliases || []).join(", ");
  form.officialSite = template.officialSite || "";
  form.releasePage = template.releasePage || "";
  form.githubRepo = template.githubRepo || "";
  form.downloadUrl = template.downloadUrl || "";
  form.format = template.format || "";
  form.platform = template.platform || "windows";
  form.category = template.category || "software";
  form.vendor = template.vendor || "official";
  form.region = template.region || "intl";
  form.note = template.note || template.desc;
  form.sourceWarning = template.sourceWarning || (template.vendor === "third-party" ? thirdPartyWarning : "");
  message.value = "已载入模板：" + template.name;
  msgCls.value = "";
}

watch(selectedTemplate, (name) => applyTemplate(PROVIDER_TEMPLATES.find((template) => template.name === name)));

function backToProviders() {
  void router.push("/providers");
}

async function save() {
  if (saving.value) return;
  const name = form.name.trim();
  if (!name) {
    message.value = "name 必填";
    msgCls.value = "err";
    ElMessage.warning("name 必填");
    return;
  }
  const body: Record<string, unknown> = {
    name,
    platform: form.platform,
    category: form.category,
    vendor: form.vendor,
    region: form.region,
  };
  const fields: Array<[string, string]> = [
    ["officialSite", form.officialSite], ["releasePage", form.releasePage], ["githubRepo", form.githubRepo],
    ["downloadUrl", form.downloadUrl], ["format", form.format], ["note", form.note], ["sourceWarning", form.sourceWarning],
  ];
  for (const [key, value] of fields) body[key] = value.trim();
  const aliases = form.aliases.split(",").map((value) => value.trim()).filter(Boolean);
  body.aliases = aliases;

  saving.value = true;
  try {
    await saveProvider(body);
    message.value = "已保存 " + name;
    msgCls.value = "ok";
    ElMessage.success("已保存 " + name);
    await router.push("/providers");
  } catch (error) {
    message.value = "保存失败: " + errMsg(error);
    msgCls.value = "err";
    ElMessage.error(message.value);
  } finally {
    saving.value = false;
  }
}
</script>
