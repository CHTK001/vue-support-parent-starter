<!--
  CustomScreen —— 自定义大屏（注册 id = "custom"）：预览 / 配置双形态。

  预览态：1920×1080 固定舞台 + ResizeObserver 等比缩放（与 ScifiDemoScreen
  同一口径），区块按保存的网格布局真实渲染（无 mock 数据，取不到数据显示
  错误 / 空态）。配置态：工具栏 + 组件目录 + 可拖拽画布，800ms 防抖保存。
-->
<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import CustomCanvas from "../custom/CustomCanvas.vue";
import CustomScreenEditor from "../custom/CustomScreenEditor.vue";
import { useCustomScreen } from "../custom/useCustomScreen";
import ReButton from "@repo/ui/re-button";

/** 舞台设计尺寸（与内置屏注册元数据一致） */
const STAGE_WIDTH = 1920;
const STAGE_HEIGHT = 1080;

const store = useCustomScreen();

const stageHost = ref<HTMLElement | null>(null);
const scale = ref(1);
let observer: ResizeObserver | null = null;

onMounted(() => {
  void store.load();
  observer = new ResizeObserver((entries) => {
    const rect = entries[0]?.contentRect;
    if (rect && rect.width > 0 && rect.height > 0) {
      scale.value = Math.min(rect.width / STAGE_WIDTH, rect.height / STAGE_HEIGHT);
    }
  });
  if (stageHost.value) {
    observer.observe(stageHost.value);
  }
});

onBeforeUnmount(() => {
  observer?.disconnect();
  observer = null;
});

function enterEditing(): void {
  store.editing = true;
}
</script>

<template>
  <div class="bs-screen">
    <CustomScreenEditor v-if="store.editing" :store="store" />

    <div v-else class="bs-screen__preview">
      <div class="bs-screen__bar">
        <div class="bs-screen__bar-title">
          <span class="bs-screen__name">{{ store.config.title || "自定义大屏" }}</span>
          <span class="bs-screen__meta">{{ store.config.blocks.length }} 个区块</span>
        </div>
        <div class="bs-screen__bar-actions">
          <span v-if="store.loadError" class="bs-screen__error" :title="store.loadError">
            远端加载失败：{{ store.loadError }}
          </span>
          <ReButton size="small" @click="store.load()">刷新</ReButton>
          <ReButton size="small" type="primary" @click="enterEditing">配置</ReButton>
        </div>
      </div>

      <div v-if="store.loading" class="bs-screen__status">加载中…</div>
      <div v-else ref="stageHost" class="bs-screen__stage-host">
        <div class="bs-screen__stage" :style="{ transform: `scale(${scale})` }">
          <CustomCanvas :blocks="store.config.blocks" :editable="false" />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.bs-screen {
  width: 100%;
  height: 100%;
  min-height: 0;
}

.bs-screen__preview {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  gap: 10px;
}

.bs-screen__bar {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  background: var(--el-bg-color);
}

.bs-screen__bar-title {
  display: flex;
  align-items: baseline;
  gap: 10px;
  min-width: 0;
}

.bs-screen__name {
  font-size: 15px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bs-screen__meta {
  flex: none;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.bs-screen__bar-actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
}

.bs-screen__error {
  font-size: 12px;
  color: var(--el-color-danger);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 360px;
}

.bs-screen__status {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

/* 舞台：深色底自绘（大屏语境，同 ScifiDemoScreen 先例），容器自适应、内容等比缩放 */
.bs-screen__stage-host {
  flex: 1;
  min-height: 0;
  position: relative;
  overflow: hidden;
  border-radius: 10px;
  border: 1px solid rgba(56, 189, 248, 0.25);
  background:
    radial-gradient(1200px 500px at 50% 0%, rgba(56, 189, 248, 0.12), transparent 70%),
    radial-gradient(900px 500px at 50% 110%, rgba(129, 140, 248, 0.1), transparent 70%),
    linear-gradient(180deg, #060d1f, #04091c);
  display: flex;
  align-items: center;
  justify-content: center;
}

.bs-screen__stage {
  flex: none;
  width: 1920px;
  height: 1080px;
  transform-origin: center center;
  padding: 14px;
}
</style>
