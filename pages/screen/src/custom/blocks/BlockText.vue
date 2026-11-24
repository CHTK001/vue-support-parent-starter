<!--
  BlockText —— 文本区块：静态正文 / 公告（按行渲染）。

  纯展示块，不接数据源；空内容显示占位提示，不伪造数据。
-->
<script setup lang="ts">
import { computed } from "vue";
import type { BigscreenBlock } from "../types";

const props = defineProps<{ block: BigscreenBlock }>();

const lines = computed<string[]>(() =>
  (props.block.options?.content ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0),
);
</script>

<template>
  <div class="bs-text">
    <p v-if="lines.length" class="bs-text__body">
      <span v-for="(line, index) in lines" :key="index" class="bs-text__line">{{ line }}</span>
    </p>
    <span v-else class="bs-status__hint">未配置文本内容</span>
  </div>
</template>

<style scoped>
.bs-text {
  width: 100%;
  height: 100%;
  overflow: auto;
  display: flex;
  align-items: flex-start;
}

.bs-text__body {
  margin: 0;
  padding: 4px 2px;
  width: 100%;
}

.bs-text__line {
  display: block;
  padding: 3px 0;
  font-size: 13px;
  line-height: 1.7;
  color: #dbeafe;
  text-align: justify;
  word-break: break-word;
}
</style>
