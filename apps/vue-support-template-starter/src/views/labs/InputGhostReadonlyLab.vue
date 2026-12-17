<!--
  临时验收页：只读/禁用输入框的历史补全提示（ghost）不得出现。
  验完即删，不登记进任何菜单。
-->
<template>
  <div class="ghlab">
    <section data-zone="ghost-rw">
      <h3>可写 el（ghost 应出现）</h3>
      <ReInput v-model="rw" name="ghost-field" history layout="el" placeholder="输入前缀" />
    </section>
    <section data-zone="ghost-ro">
      <h3>只读 el（ghost 与面板都不应出现）</h3>
      <ReInput v-model="ro" name="ghost-field" history readonly layout="el" />
    </section>
    <section data-zone="ghost-mdrw">
      <h3>可写 modern（ghost 应出现）</h3>
      <ReInput v-model="mrw" name="ghost-field-modern" history layout="modern" placeholder="输入前缀" />
    </section>
    <section data-zone="ghost-mdro">
      <h3>只读 modern（ghost 与面板都不应出现）</h3>
      <ReInput v-model="mro" name="ghost-field-modern" history readonly layout="modern" />
    </section>
  </div>
</template>

<script setup lang="ts">
import { ref } from "vue";
import ReInput from "@repo/ui/re-input";

const rw = ref("");
const ro = ref("al");
const mrw = ref("");
const mro = ref("al");
</script>

<style scoped>
.ghlab {
  display: flex;
  flex-direction: column;
  gap: 20px;
  padding: 24px;
}
.ghlab h3 {
  margin: 0 0 6px;
  font-size: 13px;
  color: var(--text-tertiary);
}
</style>
