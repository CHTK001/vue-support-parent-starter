<template>
  <div class="up-page">
    <div class="up-toolbar">
      <el-button @click="doCheck">联网检查更新</el-button>
      <el-button type="primary" @click="doUpdate">下载全部更新</el-button>
      <el-button @click="doInit">init 目录规整</el-button>
      <span class="up-msg" :class="msgCls">{{ swMsg }}</span>
    </div>

    <div class="up-meta">
      目录 <b>{{ status?.dir || '-' }}</b>
      <span class="sep">·</span>清单 <b>{{ status?.manifestFile || '-' }}</b>
      <span class="sep">·</span>软件 <b>{{ status?.softwareCount ?? '-' }}</b>
      <span class="sep">·</span>已安装 <b>{{ status?.installedCount ?? '-' }}</b>
      <span class="sep">·</span>HTTP SPI <b>{{ status?.httpSpi || '-' }}</b>
    </div>

    <el-card shadow="never">
      <el-table :data="software" v-loading="loading" empty-text="清单为空：先 scan/check，或到「搜索」页直接按名下载。">
        <el-table-column label="软件" min-width="200" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="up-name">{{ row.name }}</span>
            <el-tag v-if="activeMap[row.name]" class="up-active-tag" type="primary" effect="light" size="small">
              当前 {{ activeMap[row.name] }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="本地版本" width="130">
          <template #default="{ row }">{{ row.localVersion || '?' }}</template>
        </el-table-column>
        <el-table-column label="最新版本" width="130">
          <template #default="{ row }">{{ row.latestVersion || '?' }}</template>
        </el-table-column>
        <el-table-column label="状态" width="220">
          <template #default="{ row }">
            <el-tag v-if="row.status" :type="statusTagType(row.status)" size="small">{{ row.status }}</el-tag>
            <div v-if="row.error" class="up-meta">{{ row.error }}</div>
          </template>
        </el-table-column>
        <el-table-column label="已下载文件" min-width="220" show-overflow-tooltip>
          <template #default="{ row }">{{ row.downloadedFile || row.packageFile || '-' }}</template>
        </el-table-column>
        <el-table-column label="操作" width="170" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="showDetail(row.name)">详情</el-button>
            <el-button link type="primary" @click="downloadLatest(row.name)">下载最新</el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <!-- 软件详情（原静态页 alert 的等价弹窗） -->
    <el-dialog v-model="detailVisible" :title="'软件详情：' + (detail?.record?.name || detailName)" width="640px">
      <el-descriptions v-if="detail" :column="1" border size="small">
        <el-descriptions-item label="软件">{{ detail.record?.name || detailName }}</el-descriptions-item>
        <el-descriptions-item label="本地版本">{{ detail.record?.localVersion || '?' }}</el-descriptions-item>
        <el-descriptions-item label="最新版本">{{ detail.record?.latestVersion || '?' }}</el-descriptions-item>
        <el-descriptions-item label="状态">{{ detail.record?.status || '-' }}</el-descriptions-item>
        <el-descriptions-item label="激活版本">{{ detail.activeVersion || '-' }}</el-descriptions-item>
        <el-descriptions-item label="官网">{{ detail.record?.officialSite || '-' }}</el-descriptions-item>
        <el-descriptions-item label="发布页">{{ detail.record?.releasePage || '-' }}</el-descriptions-item>
        <el-descriptions-item label="下载直链">
          <span class="up-mono">{{ detail.record?.downloadUrl || '-' }}</span>
        </el-descriptions-item>
        <el-descriptions-item label="已下载文件">
          <span class="up-mono">{{ detail.record?.downloadedFile || '-' }}</span>
        </el-descriptions-item>
        <el-descriptions-item label="SHA-256">
          <span class="up-mono">{{ detail.record?.sha256 || '-' }}</span>
        </el-descriptions-item>
        <el-descriptions-item label="本地版本记录数">{{ detail.localVersions?.length ?? 0 }}</el-descriptions-item>
      </el-descriptions>
      <template #footer>
        <el-button @click="detailVisible = false">关闭</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
/**
 * 软件清单页
 *
 * 对应旧静态页 tab-software：清单表格 + 联网检查 / 下载全部更新 / init 目录规整 /
 * 单软件详情 / 单软件下载最新。任务类操作提交后跳转「任务 / 定时」页查看进度。
 */
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { ElMessage, ElMessageBox } from "element-plus";
import {
  getSoftware,
  getSoftwareDetail,
  getStatus,
  downloadSoftware,
  initDir,
  createJob,
  type SoftwareRecord,
  type SoftwareDetail,
  type UpdateStatus,
} from "@/api/update";
import { errMsg } from "@/api/http";
import { statusTagType } from "@/utils/tags";

const router = useRouter();

const status = ref<UpdateStatus | null>(null);
const software = ref<SoftwareRecord[]>([]);
const loading = ref(false);
const swMsg = ref("");
const msgCls = computed(() => (swMsg.value.startsWith("失败") || swMsg.value.includes("失败") ? "err" : swMsg.value ? "ok" : ""));

const detailVisible = ref(false);
const detailName = ref("");
const detail = ref<SoftwareDetail | null>(null);

/** name -> 当前激活版本（来自 /api/software 的 activeVersions） */
const activeMap = ref<Record<string, string>>({});

/** 清单 + 运行状态一起加载（activeVersions 在 /api/software 返回体里） */
async function loadAll() {
  loading.value = true;
  try {
    const [manifest, st] = await Promise.all([getSoftware(), getStatus().catch(() => null)]);
    software.value = manifest.software || [];
    status.value = st;
    activeMap.value = manifest.activeVersions || {};
  } catch (e) {
    swMsg.value = "清单加载失败: " + errMsg(e);
  } finally {
    loading.value = false;
  }
}

/** 提交全量联网检查任务 */
async function doCheck() {
  try {
    const j = await createJob({ type: "check" });
    swMsg.value = "已提交检查任务 " + j.id + "，请到「任务 / 定时」页查看进度";
    router.push("/jobs");
  } catch (e) {
    swMsg.value = "提交失败: " + errMsg(e);
  }
}

/** 提交全量更新任务（需确认） */
async function doUpdate() {
  try {
    await ElMessageBox.confirm(
      "确认下载全部更新？将逐项联网解析并下载新版本安装包到工作目录。",
      "下载全部更新",
      { type: "warning", confirmButtonText: "确认下载", cancelButtonText: "取消" },
    );
  } catch {
    return; // 用户取消
  }
  try {
    const j = await createJob({ type: "update" });
    swMsg.value = "已提交更新任务 " + j.id + "，请到「任务 / 定时」页查看进度";
    router.push("/jobs");
  } catch (e) {
    swMsg.value = "提交失败: " + errMsg(e);
  }
}

/** init 目录规整（可选手工改名映射） */
async function doInit() {
  let rename = "";
  try {
    const r = await ElMessageBox.prompt(
      "可选：手工改名映射，格式 旧名=新名,旧名2=新名2（留空=自动规整）",
      "init 目录规整",
      { confirmButtonText: "开始 init", cancelButtonText: "取消", inputValue: "" },
    );
    rename = (r.value || "").trim();
  } catch {
    return; // 用户取消
  }
  const body: { online: boolean; rename?: Record<string, string> } = { online: true };
  if (rename) {
    body.rename = {};
    for (const pair of rename.split(",")) {
      const i = pair.indexOf("=");
      if (i > 0) body.rename[pair.slice(0, i).trim()] = pair.slice(i + 1).trim();
    }
  }
  swMsg.value = "初始化中…";
  try {
    const res = await initDir(body);
    swMsg.value = "init 完成：" + res.configs.length + " 个类型，配置写入 " + res.configFile;
    await loadAll();
  } catch (e) {
    swMsg.value = "init 失败: " + errMsg(e);
  }
}

/** 单软件详情弹窗 */
async function showDetail(name: string) {
  detailName.value = name;
  try {
    detail.value = await getSoftwareDetail(name);
    detailVisible.value = true;
  } catch (e) {
    ElMessage.error("详情查询失败: " + errMsg(e));
  }
}

/** 下载单个软件最新版 */
async function downloadLatest(name: string) {
  swMsg.value = "下载 " + name + " 最新版…";
  try {
    const r = await downloadSoftware({ name });
    swMsg.value = name + " -> " + (r.status || "-") + (r.downloadedFile ? "（" + r.downloadedFile + "）" : "");
    if (r.status === "DOWNLOAD_FAILED") ElMessage.error(swMsg.value);
    await loadAll();
  } catch (e) {
    swMsg.value = "下载失败: " + errMsg(e);
  }
}

onMounted(loadAll);
</script>
