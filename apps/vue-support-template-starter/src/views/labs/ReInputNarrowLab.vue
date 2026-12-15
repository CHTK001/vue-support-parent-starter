<script setup lang="ts">
/**
 * ReInput 历史条窄形态验收台（临时页，验后删除）
 *
 * 只为一个断言服务：历史条形态按「输入框自身宽度」判定，而不是浏览器视口宽度。
 * 两个宿主宽度由探针直接改 `.lab-host` 的 width —— 视口始终不变。
 */
import { ref } from "vue";
import ReInput from "@repo/ui/re-input";

defineOptions({ name: "ReInputNarrowLab" });

const textEl = ref("");
const textModern = ref("");
</script>

<template>
  <main class="lab">
    <h1>ReInput 历史条窄形态验收</h1>
    <p class="lab-tip">视口保持不变，只改宿主宽度：宽 → 紧凑条；窄 → 贴边全宽。</p>

    <section data-zone="narrow-el">
      <h2>el 布局</h2>
      <div class="lab-host">
        <ReInput
          v-model="textEl"
          name="narrow-accept-el"
          placeholder="输入后失焦记一条，再输前缀看历史条"
          clearable
        />
      </div>
    </section>

    <section data-zone="narrow-modern">
      <h2>modern 布局</h2>
      <div class="lab-host">
        <ReInput
          v-model="textModern"
          layout="modern"
          name="narrow-accept-modern"
          placeholder="输入后失焦记一条，再输前缀看历史条"
          clearable
        />
      </div>
    </section>
  </main>
</template>

<style scoped>
.lab { max-width: 860px; margin: 0 auto; padding: 24px 20px 48px; display: grid; gap: 28px; font-family: system-ui, sans-serif; color: var(--text-primary); }
.lab h1 { font-size: 20px; margin: 0; }
.lab-tip { color: var(--text-secondary); font-size: 13px; margin: 0; }
.lab section { display: grid; gap: 10px; }
.lab h2 { font-size: 15px; margin: 0; }
.lab-host { width: 720px; }
</style>
