<script setup lang="ts">
/**
 * ReInput / ReSelect 历史条验收台（临时页，验后删除）
 *
 * 三段断言：
 *  1) ReInput 历史条形态按「输入框自身宽度」判定（视口不变，只改宿主宽度）；
 *  2) ReSelect square 多选选中值补记进「最近」历史；
 *  3) ReSelect 远程：换关键词后旧选项不再返回时，历史项仍显示真实名称而不是裸 id。
 */
import { ref } from "vue";
import ReInput from "@repo/ui/re-input";
import ReSelect from "@repo/ui/re-select";

defineOptions({ name: "ReInputNarrowLab" });

const textEl = ref("");
const textModern = ref("");

const squareMulti = ref<string | number | (string | number)[]>([]);
const squareOptions = [
  { label: "甲档", value: "sq-a", icon: "Check" },
  { label: "乙档", value: "sq-b", icon: "Star" },
  { label: "丙档", value: "sq-c", icon: "Bell" },
];

/** 远程选择：模拟服务端列表变化（首次返回全部，之后只返回「远程甲」） */
const remoteValue = ref<string | number>("");
const REMOTE_OPTIONS = [
  { label: "远程甲", value: "r-1" },
  { label: "远程乙", value: "r-2" },
  { label: "远程丙", value: "r-3" },
];
let remoteCalls = 0;
async function remoteLoader(params?: Record<string, unknown>) {
  const kw = String(params?.keyword ?? "");
  remoteCalls += 1;
  await new Promise((resolve) => setTimeout(resolve, 30));
  if (kw) return REMOTE_OPTIONS.filter((o) => o.label.includes(kw));
  // 第二次起只回「远程甲」：已验证过的 r-2 不再出现在列表里
  if (remoteCalls >= 2) return [REMOTE_OPTIONS[0]];
  return REMOTE_OPTIONS;
}
</script>

<template>
  <main class="lab">
    <h1>ReInput / ReSelect 历史条验收</h1>
    <p class="lab-tip">视口固定不变，只改宿主宽度；远程段换关键词让旧选项从列表消失。</p>

    <section data-zone="narrow-el">
      <h2>ReInput el 布局</h2>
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
      <h2>ReInput modern 布局</h2>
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

    <section data-zone="square-multi">
      <h2>ReSelect square 多选（选中补记历史）</h2>
      <div class="lab-host lab-host--narrow">
        <ReSelect
          v-model="squareMulti"
          layout="square"
          multiple
          :icon-only="false"
          name="square-accept"
          :options="squareOptions"
        />
      </div>
    </section>

    <section data-zone="remote-history">
      <h2>ReSelect 远程（历史项显示真实名称，不是裸 id）</h2>
      <div class="lab-host lab-host--narrow">
        <ReSelect
          v-model="remoteValue"
          :loader="remoteLoader"
          name="remote-accept"
          filterable
          placeholder="搜索远程项"
        />
      </div>
    </section>
  </main>
</template>

<style scoped>
.lab { max-width: 860px; margin: 0 auto; padding: 24px 20px 64px; display: grid; gap: 28px; font-family: system-ui, sans-serif; color: var(--text-primary); }
.lab h1 { font-size: 20px; margin: 0; }
.lab-tip { color: var(--text-secondary); font-size: 13px; margin: 0; }
.lab section { display: grid; gap: 10px; }
.lab h2 { font-size: 15px; margin: 0; }
.lab-host { width: 720px; }
.lab-host--narrow { width: 420px; }
</style>
