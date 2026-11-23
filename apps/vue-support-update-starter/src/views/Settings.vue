<template>
  <div class="up-page">
    <el-card shadow="never">
      <div class="up-card-title">运行配置（update-settings.json）</div>
      <div class="up-sub">保存后立即生效并持久化到目录级配置文件。数字字段留空按 0 提交。</div>

      <el-form label-width="200px" class="up-settings-form">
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
        <el-form-item label="检索结果上限">
          <el-input-number v-model="form.searchLimit" :min="1" :max="1000" />
        </el-form-item>
        <el-form-item label="版本解析最大页数">
          <el-input-number v-model="form.maxResolvedPages" :min="1" :max="100" />
        </el-form-item>
        <el-form-item label="User-Agent">
          <el-input v-model="form.userAgent" placeholder="留空 = 内置默认" clearable />
        </el-form-item>
        <el-form-item label="代理主机 proxyHost">
          <el-input v-model="form.proxyHost" placeholder="如 127.0.0.1（留空 = 不用代理）" clearable />
        </el-form-item>
        <el-form-item label="代理端口 proxyPort">
          <el-input-number v-model="form.proxyPort" :min="0" :max="65535" />
        </el-form-item>
        <el-form-item label="搜索引擎兜底">
          <el-switch v-model="form.searchEngineFallback" />
          <span class="up-meta" style="margin-left: 10px">常规来源失败时尝试搜索引擎解析</span>
        </el-form-item>
        <el-form-item label="启用定时自动检查">
          <el-switch v-model="form.autoCheckEnabled" />
        </el-form-item>
        <el-form-item label="自动检查间隔（分钟）">
          <el-input-number v-model="form.autoCheckIntervalMinutes" :min="1" :max="10080" :step="30" />
        </el-form-item>
      </el-form>

      <div class="up-toolbar">
        <el-button type="primary" @click="save">保存设置</el-button>
        <el-button @click="reload">重置（重新加载）</el-button>
        <span class="up-msg" :class="msgCls">{{ sMsg }}</span>
      </div>
    </el-card>
  </div>
</template>

<script setup lang="ts">
/**
 * 设置页
 *
 * 对应旧静态页 tab-settings：13 个运行配置字段的表单（数字 / 字符串 / 布尔），
 * 保存 POST /api/settings 后重新拉取 /api/status 回填并提示。
 */
import { onMounted, reactive, ref } from "vue";
import { ElMessage } from "element-plus";
import { getStatus, saveSettings, type UpdateSettings } from "@/api/update";
import { errMsg } from "@/api/http";

const sMsg = ref("");
const msgCls = ref("");

const form = reactive<Required<Pick<UpdateSettings, "searchEngineFallback" | "autoCheckEnabled">> & {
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

/** 从 /api/status 的 settings 回填表单 */
async function reload() {
  try {
    const s = await getStatus();
    const c = s.settings || {};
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
  } catch (e) {
    sMsg.value = "配置加载失败: " + errMsg(e);
    msgCls.value = "err";
  }
}

/** 保存设置 */
async function save() {
  const body: UpdateSettings = {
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
  try {
    await saveSettings(body);
    sMsg.value = "设置已保存并生效";
    msgCls.value = "ok";
    ElMessage.success("设置已保存并生效");
    await reload();
  } catch (e) {
    sMsg.value = "保存失败: " + errMsg(e);
    msgCls.value = "err";
  }
}

onMounted(reload);
</script>

<style scoped>
.up-settings-form {
  max-width: 640px;
  margin-top: 6px;
}
</style>
