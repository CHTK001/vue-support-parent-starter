<script setup lang="ts">
/**
 * 审计中心 — 操作日志 / 登录日志的统一入口。
 *
 * <p>两个页面（SysLogManage / UserLogManage）各自已有完整的检索、分页、导出与详情，
 * 这里只做“同一入口 + 页签切换”，**不复制任何取数或筛选逻辑**：页签首次激活才异步加载，
 * 切换用 v-show 保活，筛选条件与分页不会因为切页签而丢失。</p>
 *
 * <p>入口路径：`/manage/syslog`（operation）、`/manage/log/login`（login）、
 * `/manage/audit`（按 `?tab=` 决定）；页签状态同时跟随这两个入口的 meta/query。</p>
 */
import { defineAsyncComponent, reactive, ref, watch } from "vue";
import { useRoute } from "vue-router";
import ReSegmented from "@repo/ui/re-segmented";

type AuditTab = "operation" | "login" | "error";

const TAB_OPTIONS: Array<{ label: string; value: AuditTab }> = [
  { label: "操作日志", value: "operation" },
  { label: "登录日志", value: "login" },
  { label: "异常日志", value: "error" },
];

const route = useRoute();

/**
 * 解析入口页签：先按路径（两个既有菜单入口，远端菜单注册的路由同样走这里），
 * 再看路由 meta，最后看 `?tab=`（审计中心直达链接）。
 */
function resolveTab(): AuditTab {
  const path = route.path;
  if (path.includes("/log/login")) {
    return "login";
  }
  if (path.endsWith("/syslog")) {
    return "operation";
  }
  if (path.includes("errlog")) {
    return "error";
  }
  const meta = route.meta as Record<string, unknown>;
  const metaTab = typeof meta.auditTab === "string" ? meta.auditTab : "";
  const queryTab = typeof route.query.tab === "string" ? route.query.tab : "";
  const candidate = metaTab || queryTab;
  if (candidate === "login") {
    return "login";
  }
  if (candidate === "error") {
    return "error";
  }
  return "operation";
}

const active = ref<AuditTab>(resolveTab());

/**
 * 首次激活标志：页签打开过才挂载子页面，避免一次进入就把两个日志页的表格都拉起来。
 */
const loaded = reactive<Record<AuditTab, boolean>>({ operation: false, login: false, error: false });

const operationView = defineAsyncComponent(() => import("./SysLogManage.vue"));
const loginView = defineAsyncComponent(() => import("./UserLogManage.vue"));
const errorView = defineAsyncComponent(() => import("./ErrorLogManage.vue"));

watch(
  active,
  (tab) => {
    loaded[tab] = true;
  },
  { immediate: true },
);

// 两个既有菜单入口指向同一个组件：多入口切换时按目标路由重置页签
watch(
  () => route.fullPath,
  () => {
    active.value = resolveTab();
  },
);
</script>

<template>
  <div class="audit-page">
    <header class="audit-page__head">
      <div class="audit-page__heading">
        <h2 class="audit-page__title">审计中心</h2>
        <p class="audit-page__desc">
          操作日志与登录日志的统一入口；切换页签不会丢失当前筛选与分页。
        </p>
      </div>
      <ReSegmented v-model="active" :options="TAB_OPTIONS" aria-label="审计日志类型" />
    </header>

    <div class="audit-page__body">
      <div v-show="active === 'operation'" class="audit-page__pane">
        <component :is="operationView" v-if="loaded.operation" />
      </div>
      <div v-show="active === 'login'" class="audit-page__pane">
        <component :is="loginView" v-if="loaded.login" />
      </div>
      <div v-show="active === 'error'" class="audit-page__pane">
        <component :is="errorView" v-if="loaded.error" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.audit-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: 100%;
  min-height: 0;
}

.audit-page__head {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.audit-page__title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  line-height: 1.4;
  color: var(--el-text-color-primary);
}

.audit-page__desc {
  margin: 4px 0 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}

.audit-page__body {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
}

.audit-page__pane {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
}
</style>
