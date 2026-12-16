<!--
  临时验收页：字段历史 + Square 布局键盘/读屏（P0/P1 验证用）。
  只用于浏览器探针取证，验完即删；不登记进任何菜单。
-->
<template>
  <div class="halab">
    <section data-zone="square-single">
      <h3>Square 单选（键盘可达）</h3>
      <ReSelect v-model="single" layout="square" :options="opts" icon-only text />
      <p class="halab__val" data-val="single">{{ single }}</p>
    </section>

    <section data-zone="square-multi">
      <h3>Square 多选</h3>
      <ReSelect v-model="multi" layout="square" multiple :options="opts" icon-only text />
      <p class="halab__val" data-val="multi">{{ multi.join(",") }}</p>
    </section>

    <section data-zone="square-disabled">
      <h3>Square 禁用（整组不可聚焦）</h3>
      <ReSelect v-model="single" layout="square" disabled :options="opts" icon-only text />
    </section>

    <section data-zone="input-el">
      <h3>ReInput el + 历史</h3>
      <ReInput v-model="textEl" name="lab-input-el" placeholder="输入后回车" history />
    </section>

    <section data-zone="input-modern">
      <h3>ReInput modern + 历史</h3>
      <ReInput v-model="textModern" name="lab-input-modern" layout="modern" placeholder="输入后回车" history />
    </section>

    <section data-zone="select-history">
      <h3>ReSelect el + 历史（读屏语义）</h3>
      <ReSelect v-model="picked" :options="opts" name="lab-select" history clearable />
      <p class="halab__val" data-val="picked">{{ picked }}</p>
    </section>
  </div>
</template>

<script setup lang="ts">
import { ref } from "vue";
import ReSelect from "@repo/ui/re-select";
import ReInput from "@repo/ui/re-input";

const opts = [
  { label: "Vue", value: "vue" },
  { label: "TypeScript", value: "ts" },
  { label: "Vite", value: "vite" },
];

const single = ref<string>("vue");
const multi = ref<(string | number)[]>(["vue"]);
const textEl = ref("");
const textModern = ref("");
const picked = ref<string>("");
</script>

<style scoped>
.halab {
  display: flex;
  flex-direction: column;
  gap: 24px;
  padding: 24px;
}
.halab section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.halab h3 {
  margin: 0;
  font-size: 13px;
  color: var(--text-tertiary);
}
.halab__val {
  margin: 0;
  font-size: 12px;
  color: var(--text-secondary);
}
</style>
