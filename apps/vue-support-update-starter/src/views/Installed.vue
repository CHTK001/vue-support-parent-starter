<template>
  <div class="up-page">
    <div class="up-toolbar">
      <el-button @click="loadInstalled">刷新枚举</el-button>
      <el-button @click="doSync">同步到清单</el-button>
      <el-button type="primary" @click="doInstalledCheck">检查已装软件更新</el-button>
      <span class="up-msg" :class="msgCls">{{ insMsg }}</span>
    </div>

    <el-card shadow="never">
      <div class="up-toolbar">
        <el-input
          v-model="query.q"
          class="up-q-input"
          placeholder="按名称 / 发布者 / 类型过滤"
          clearable
          @keydown.enter="search(1)"
        />
        <el-select v-model="query.status" class="up-sel" placeholder="全部状态" clearable>
          <el-option label="全部状态" value="" />
          <el-option label="有新版本" value="NEW_VERSION_AVAILABLE" />
          <el-option label="已最新" value="UP_TO_DATE" />
          <el-option label="检查失败" value="CHECK_FAILED" />
        </el-select>
        <el-select v-model="query.matched" class="up-sel" placeholder="识别与否不限" clearable>
          <el-option label="识别与否不限" value="" />
          <el-option label="已识别类型" value="yes" />
          <el-option label="未识别类型" value="no" />
        </el-select>
        <el-select v-model="query.size" class="up-sel-s">
          <el-option label="每页 20" :value="20" />
          <el-option label="每页 50" :value="50" />
          <el-option label="每页 100" :value="100" />
          <el-option label="每页 200" :value="200" />
        </el-select>
        <el-button @click="search(1)">查询</el-button>
      </div>

      <el-table :data="items" v-loading="loading" empty-text="未枚举到已安装软件。">
        <el-table-column label="显示名" min-width="220" show-overflow-tooltip>
          <template #default="{ row }">{{ row.displayName }}</template>
        </el-table-column>
        <el-table-column label="已装版本" width="140">
          <template #default="{ row }">{{ row.installedVersion || row.version || '?' }}</template>
        </el-table-column>
        <el-table-column label="最新版本" width="140">
          <template #default="{ row }">{{ row.latestVersion || '-' }}</template>
        </el-table-column>
        <el-table-column label="状态" width="200">
          <template #default="{ row }">
            <el-tag :type="statusTagType(row.status || (row.matchedType ? 'INSTALLED' : 'UNKNOWN'))" size="small">
              {{ row.status || (row.matchedType ? 'INSTALLED' : 'UNKNOWN') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="识别类型" width="130">
          <template #default="{ row }">{{ row.matchedType || '-' }}</template>
        </el-table-column>
        <el-table-column label="发布者" min-width="180" show-overflow-tooltip>
          <template #default="{ row }">{{ row.publisher || '-' }}</template>
        </el-table-column>
      </el-table>

      <div class="up-pager">
        <el-pagination
          v-model:current-page="page"
          :page-size="query.size"
          :total="total"
          layout="prev, pager, next, total"
          :pager-count="7"
          @current-change="loadPage"
        />
      </div>
    </el-card>
  </div>
</template>

<script setup lang="ts">
/**
 * 已安装软件页
 *
 * 对应旧静态页 tab-installed：注册表枚举（GET /api/installed）、同步到清单、
 * 已装软件更新检查（任务）、关键字 + 状态 + 识别与否过滤的分页查询
 * （GET /api/installed/page）。筛选变化回到第 1 页。
 */
import { onMounted, reactive, ref } from "vue";
import { useRouter } from "vue-router";
import { ElMessage, ElMessageBox } from "element-plus";
import {
  getInstalled,
  getInstalledPage,
  syncInstalled,
  createJob,
  type InstalledApp,
} from "@/api/update";
import { errMsg } from "@/api/http";
import { statusTagType } from "@/utils/tags";

const router = useRouter();

const items = ref<InstalledApp[]>([]);
const total = ref(0);
const pages = ref(1);
const page = ref(1);
const loading = ref(false);
const insMsg = ref("");
const msgCls = ref("");

const query = reactive({ q: "", status: "", matched: "", size: 20 });

/** 分页查询（page 从 1 开始） */
async function loadPage(p = page.value) {
  page.value = p;
  loading.value = true;
  try {
    const r = await getInstalledPage({
      page: page.value,
      size: query.size,
      q: query.q.trim() || undefined,
      status: query.status || undefined,
      matched: query.matched || undefined,
    });
    items.value = r.items || [];
    total.value = r.total ?? 0;
    pages.value = r.pages ?? 1;
    insMsg.value = "过滤后 " + total.value + " 项 · 第 " + r.page + " / " + pages.value + " 页";
    msgCls.value = "ok";
  } catch (e) {
    insMsg.value = "查询失败: " + errMsg(e);
    msgCls.value = "err";
  } finally {
    loading.value = false;
  }
}

/** 筛选条件变化 → 回第 1 页 */
function search(p: number) {
  void p;
  loadPage(1);
}

/** 枚举注册表（全量），随后刷新分页 */
async function loadInstalled() {
  insMsg.value = "枚举注册表中…";
  msgCls.value = "";
  try {
    const list = (await getInstalled()) || [];
    insMsg.value = "枚举到 " + list.length + " 项（其中 " + list.filter((a) => a.matchedType).length + " 项识别出类型），已同步刷新分页";
    msgCls.value = "ok";
    await loadPage(1);
  } catch (e) {
    insMsg.value = "枚举失败: " + errMsg(e);
    msgCls.value = "err";
  }
}

/** 同步已安装清单 */
async function doSync() {
  insMsg.value = "同步中…";
  msgCls.value = "";
  try {
    const r = await syncInstalled();
    insMsg.value = "已同步 " + r.synced + " 项到 " + r.manifestFile;
    msgCls.value = "ok";
    await loadPage(1);
  } catch (e) {
    insMsg.value = "同步失败: " + errMsg(e);
    msgCls.value = "err";
  }
}

/** 已装软件更新检查（可限定范围，支持通配符），提交后跳任务页 */
async function doInstalledCheck() {
  let only = "";
  try {
    const r = await ElMessageBox.prompt(
      "检查范围（支持通配符，如 7z*；留空 = 全部已识别类型）",
      "检查已装软件更新",
      { confirmButtonText: "提交检查", cancelButtonText: "取消", inputValue: "" },
    );
    only = (r.value || "").trim();
  } catch {
    return; // 用户取消
  }
  try {
    const j = await createJob({ type: "installed-check", only });
    insMsg.value = "已提交检查任务 " + j.id + "，请到「任务 / 定时」页查看进度";
    msgCls.value = "ok";
    router.push("/jobs");
  } catch (e) {
    insMsg.value = "提交失败: " + errMsg(e);
    msgCls.value = "err";
  }
}

onMounted(() => loadPage(1));
</script>
