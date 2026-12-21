<script setup lang="ts">
/**
 * Overview —— 组件总览主页（ReLayout 工作区版式）。
 *
 * <p>左侧资源管理器是演示分组树（ReTree），右上是展厅与分组卡片，底部折叠面板列展厅入口；
 * 点分组树切换右侧内容。数据仍来自 demos.ts 与 router.ts，不另建清单。</p>
 */
import { computed, ref } from "vue";
import { RouterLink } from "vue-router";
import ReLayout from "@repo/ui/re-layout";
import ReTree from "@repo/ui/re-tree";
import type { ReTreeItem } from "@repo/ui/re-tree";
import { demoGroups, demoItemCount } from "../demos";
import { showcaseLinks } from "../router";

const groups = computed(() =>
  demoGroups.map((group) => ({
    id: group.key,
    title: group.title,
    description: group.description,
    count: group.items.length,
    items: group.items,
    names: group.items.map((item) => item.name),
  })),
);

/** 展厅入口（不含当前页） */
const showcases = computed(() => showcaseLinks.filter((link) => link.path !== "/overview"));

/** 当前选中的分组；"all" = 总览 */
const selectedKey = ref("all");

const treeData = computed(() => [
  {
    id: "all",
    label: `全部组件 · ${demoItemCount}`,
    children: groups.value.map((group) => ({ id: group.id, label: `${group.title} · ${group.count}` })),
  },
]);

const activeGroup = computed(() => groups.value.find((group) => group.id === selectedKey.value) ?? null);

function onNodeClick(node: ReTreeItem): void {
  if (node?.id != null) selectedKey.value = String(node.id);
}
</script>

<template>
  <ReLayout
    class="tpl-home"
    title="组件目录"
    icon="Files"
    storage-key="docs.home.explorer"
    :show-tabs="false"
    :show-explorer-head="true"
    :show-statusbar="true"
    :sidebar-width="272"
    panel-title="展厅"
    :panel-height="180"
  >
    <template #sidebar>
      <ReTree
        :data="treeData"
        node-key="id"
        :props="{ label: 'label', children: 'children' }"
        :default-expand-all="true"
        :expand-on-click-node="false"
        :show-toolbar="false"
        highlight-current
        density="compact"
        :indent="14"
        :current-node-key="selectedKey"
        @node-click="onNodeClick"
      />
    </template>

    <template #panel>
      <div class="tpl-home-showcases">
        <RouterLink v-for="link in showcases" :key="link.path" class="tpl-home-showcase" :to="link.path">
          <span class="tpl-home-showcase__label">{{ link.label }}</span>
          <span class="tpl-home-showcase__desc">{{ link.description }}</span>
        </RouterLink>
      </div>
    </template>

    <template #status-left>
      <span>UI 组件总览 · {{ demoItemCount }} 个演示</span>
    </template>
    <template #status-right>
      <span>{{ groups.length }} 个分组 · {{ showcases.length }} 个展厅</span>
    </template>

    <div class="tpl-home-main">
      <header class="tpl-page-head">
        <h2>{{ activeGroup ? activeGroup.title : "UI 组件总览" }}</h2>
        <p>
          {{
            activeGroup
              ? activeGroup.description
              : "全量接入 @repo/ui 的 Re* 组件与 koi 主题配置，作为组件总览与新建应用的参考模板。左侧选分组，点卡片进入组件文档。"
          }}
        </p>
        <span class="tpl-page-count">
          {{ activeGroup ? `${activeGroup.count} 个演示` : `${groups.length} 个分组 · ${demoItemCount} 个演示 · ${showcases.length} 个展厅` }}
        </span>
      </header>

      <template v-if="!activeGroup">
        <h3 class="tpl-section-title">展厅</h3>
        <div class="tpl-overview-grid">
          <RouterLink v-for="link in showcases" :key="link.path" class="tpl-overview-card" :to="link.path">
            <div class="tpl-overview-title"><span>{{ link.label }}</span></div>
            <p class="tpl-overview-desc">{{ link.description }}</p>
            <p class="tpl-overview-names">{{ link.path }}</p>
          </RouterLink>
        </div>

        <h3 class="tpl-section-title">组件分组</h3>
        <div class="tpl-overview-grid">
          <button
            v-for="group in groups"
            :key="group.id"
            type="button"
            class="tpl-overview-card tpl-home-group"
            @click="selectedKey = group.id"
          >
            <div class="tpl-overview-title">
              <span>{{ group.title }}</span>
              <em>{{ group.count }}</em>
            </div>
            <p class="tpl-overview-desc">{{ group.description }}</p>
            <p class="tpl-overview-names">{{ group.names.join(" / ") }}</p>
          </button>
        </div>
      </template>

      <template v-else>
        <div class="tpl-overview-grid">
          <RouterLink
            v-for="item in activeGroup.items"
            :key="item.name"
            class="tpl-overview-card"
            :to="{ path: '/', query: { component: item.name } }"
          >
            <div class="tpl-overview-title"><span>{{ item.name }}</span></div>
            <p class="tpl-overview-desc">{{ item.note }}</p>
          </RouterLink>
        </div>
      </template>
    </div>
  </ReLayout>
</template>

<style scoped>
.tpl-home {
  height: 100dvh;
}

.tpl-home-main {
  height: 100%;
  overflow: auto;
  padding: 20px 24px 28px;
  background: var(--bg-container);
}

/* 分组卡是按钮：去掉原生按钮外观，沿用 tpl-overview-card 的卡片样式 */
.tpl-home-group {
  width: 100%;
  font: inherit;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.tpl-home-showcases {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 2px 4px 6px;
}

.tpl-home-showcase {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 5px 8px;
  border-radius: var(--radius-sm, 6px);
  color: var(--text-primary);
  text-decoration: none;
}

.tpl-home-showcase:hover {
  background: var(--bg-hover);
}

.tpl-home-showcase__label {
  flex: none;
  font-size: 12.5px;
}

.tpl-home-showcase__desc {
  min-width: 0;
  overflow: hidden;
  color: var(--text-tertiary);
  font-size: 11.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
