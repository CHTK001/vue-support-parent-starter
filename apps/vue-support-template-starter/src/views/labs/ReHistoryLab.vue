<script setup lang="ts">
/**
 * ReSelect / ReInput / ReRadio / MessageBox 验收台（临时验收载体，验收后删除）
 *
 * 覆盖：
 *  - ReSelect el 布局：最近历史（存 id）、创建行（allow-create）、搜索过滤；
 *  - ReSelect card 布局：触发栏回显、键盘 act、最近区、创建行；
 *  - ReInput el/modern：历史浮层回填、ghost 补全、Tab 接受；
 *  - ReRadio el/segmented：locked 锁定项点击只摇头、值不变；
 *  - MessageBox：el/lucian 双布局切换、confirm/prompt/alert、Esc/遮罩取消。
 * 每组状态经探针 JSON 回显到 #probe-out 供自动化断言。
 */
import { computed, ref } from "vue";
import ReSelect from "@repo/ui/re-select";
import ReInput from "@repo/ui/re-input";
import { ReRadio, ReRadioButton, ReRadioGroup } from "@repo/ui/re-kit";
import { message, setMessageBoxLayout } from "@repo/core";

defineOptions({ name: "ReHistoryLab" });

const selEl = ref<string | number | (string | number)[] | null>("opt-alpha");
const selOptions = [
  { label: "Alpha 环境", value: "opt-alpha", description: "alpha 说明" },
  { label: "Beta 环境", value: "opt-beta", description: "beta 说明" },
  { label: "Gamma 环境", value: "opt-gamma", description: "gamma 说明" },
  { label: "Delta 环境", value: "opt-delta", description: "delta 说明" },
];
const selCard = ref<string | number | (string | number)[] | null>("opt-beta");
const selCardOptions = selOptions.map((o) => ({ ...o, icon: "Check" }));

const textEl = ref("");
const textModern = ref("");
const radioEl = ref("daily");
const radioSeg = ref("essential");
const boxLayout = ref<"el" | "lucian">("el");
const boxResult = ref("");

const probe = computed(() =>
  JSON.stringify(
    {
      selEl: selEl.value ?? null,
      selCard: selCard.value ?? null,
      textEl: textEl.value,
      textModern: textModern.value,
      radioEl: radioEl.value,
      radioSeg: radioSeg.value,
      boxLayout: boxLayout.value,
      boxResult: boxResult.value,
    },
    null,
    2,
  ),
);

function applyBoxLayout(layout: "el" | "lucian") {
  boxLayout.value = layout;
  setMessageBoxLayout(layout);
}

async function runConfirm() {
  const ok = await message.confirm("确认删除验收数据？此操作不可撤销。", "删除确认", "确定", "取消", "error").catch(() => false);
  boxResult.value = ok === true ? "confirm:true" : "confirm:false";
}
async function runPrompt() {
  try {
    const r = await message.prompt("请输入验收名称", "重命名", "确定", "取消", "info", { inputPlaceholder: "验收名称" });
    boxResult.value = "prompt:" + ((r as { value?: string })?.value ?? "");
  } catch {
    boxResult.value = "prompt:cancel";
  }
}
async function runAlert() {
  const ok = await message.alert("验收提示正文", "提示", "知道了", "info").catch(() => false);
  boxResult.value = ok === true ? "alert:true" : "alert:false";
}
</script>

<template>
  <main class="hist-lab">
    <header class="hist-lab__head">
      <span class="hist-lab__eyebrow">组件验收</span>
      <h1>ReSelect / ReInput / ReRadio / MessageBox 验收台</h1>
      <p>四组控件同页真点：最近历史、创建行、ghost 补全、锁定单选、双布局确认框。</p>
    </header>

    <section data-zone="select-el">
      <h2>ReSelect · el 布局（最近 + 创建）</h2>
      <ReSelect
        v-model="selEl"
        :options="selOptions"
        name="accept-env"
        filterable
        allow-create
        clearable
        aria-label="验收环境选择"
        placeholder="请选择环境"
      />
    </section>

    <section data-zone="select-card">
      <h2>ReSelect · card 布局</h2>
      <ReSelect
        v-model="selCard"
        layout="card"
        title="环境"
        :options="selCardOptions"
        name="accept-env-card"
        filterable
        allow-create
        aria-label="验收环境卡片选择"
        placeholder="请选择环境"
      />
    </section>

    <section data-zone="input-el">
      <h2>ReInput · el 布局（历史 + ghost）</h2>
      <ReInput
        v-model="textEl"
        name="accept-keyword"
        aria-label="验收关键词"
        placeholder="输入关键词后失焦记住"
        clearable
      />
    </section>

    <section data-zone="input-modern">
      <h2>ReInput · modern 布局（历史 + ghost）</h2>
      <ReInput
        v-model="textModern"
        layout="modern"
        name="accept-keyword-modern"
        aria-label="验收关键词现代"
        placeholder="输入关键词后失焦记住"
        clearable
      />
    </section>

    <section data-zone="radio-el">
      <h2>ReRadio · el 布局锁定</h2>
      <ReRadioGroup v-model="radioEl" layout="el">
        <ReRadio value="daily">每日</ReRadio>
        <ReRadio value="essential" locked>必选（锁定）</ReRadio>
        <ReRadio value="weekly">每周</ReRadio>
      </ReRadioGroup>
    </section>

    <section data-zone="radio-seg">
      <h2>ReRadio · segmented 锁定</h2>
      <ReRadioGroup v-model="radioSeg" layout="segmented">
        <ReRadioButton value="essential" locked>必选（锁定）</ReRadioButton>
        <ReRadioButton value="analytics">分析</ReRadioButton>
        <ReRadioButton value="marketing">营销</ReRadioButton>
      </ReRadioGroup>
    </section>

    <section data-zone="messagebox">
      <h2>MessageBox · 双布局</h2>
      <div class="hist-lab__row">
        <button type="button" data-act="layout-el" @click="applyBoxLayout('el')">切换 el 布局</button>
        <button type="button" data-act="layout-lucian" @click="applyBoxLayout('lucian')">切换 lucian 布局</button>
        <button type="button" data-act="confirm" @click="runConfirm">打开确认框</button>
        <button type="button" data-act="prompt" @click="runPrompt">打开输入框</button>
        <button type="button" data-act="alert" @click="runAlert">打开提示框</button>
      </div>
    </section>

    <section class="hist-lab__probe" data-testid="probe">
      <div class="hist-lab__probe-title">探针结果</div>
      <pre id="probe-out">{{ probe }}</pre>
    </section>
  </main>
</template>

<style scoped>
.hist-lab { max-width: 760px; margin: 0 auto; padding: 24px 20px 48px; display: grid; gap: 28px; font-family: system-ui, sans-serif; color: var(--text-primary); }
.hist-lab__eyebrow { color: var(--text-tertiary); font-size: 12px; letter-spacing: 0.04em; }
.hist-lab h1 { font-size: 20px; margin: 4px 0 6px; }
.hist-lab__head p { color: var(--text-secondary); font-size: 13px; margin: 0; }
.hist-lab section { display: grid; gap: 10px; }
.hist-lab h2 { font-size: 15px; margin: 0; }
.hist-lab__row { display: flex; gap: 8px; flex-wrap: wrap; }
.hist-lab__row button { border: 1px solid var(--border-default); background: var(--bg-container); color: var(--text-primary); border-radius: 8px; padding: 6px 12px; cursor: pointer; font-size: 13px; }
.hist-lab__probe-title { font-weight: 700; font-size: 13px; margin-bottom: 6px; }
.hist-lab__probe pre { white-space: pre-wrap; word-break: break-all; background: var(--bg-fill); border-radius: 8px; padding: 10px; font-size: 12px; margin: 0; }
</style>
