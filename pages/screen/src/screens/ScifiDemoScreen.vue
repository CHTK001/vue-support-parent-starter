<!--
  ScifiDemoScreen —— @techui/scifi 示例大屏（component 工厂渲染入口）

  <p>演示在画廊舞台上使用 {@code @techui/scifi} 的免费组件（面板 / 标题 / 数字翻牌 /
  进度池 / 标签 / 按钮 / 装饰件）。组件经 {@code TechUIInit} 全局注册，模板按全局名使用；
  面板类组件依赖 {@code TuiProvider} 注入的运行时上下文，故整屏内容包在 TuiProvider 内。</p>

  <p>画布固定 1920×1080 设计稿尺寸，ResizeObserver 按舞台实际尺寸等比缩放（transform），
  与内置七屏的「设计尺寸 + 等比适配」口径一致。</p>

  @since 4.0.0.52
-->
<script lang="ts">
import type { App } from "vue";
import TechUIInit from "@techui/scifi";
// 成品暗色主题变量（--common-bg / --font-base / --scifi-* 等 666 个变量），
// 与 scifi 组件样式同屏加载；动态 import 本屏时随 chunk 注入。
import "@techui/themes/static/darkBlack.css";

/** 模块级单例：TechUIInit（wasm 核心加载 + app.use 全局注册）只执行一次 */
let techUIReady: Promise<void> | null = null;

/**
 * 幂等初始化 TechUI SciFi。失败时清空守卫允许重试。
 *
 * @param app 宿主应用实例（组件挂载晚于 app.mount，运行时 use 依然有效）
 */
function ensureTechUI(app: App | undefined): Promise<void> {
  if (!techUIReady) {
    techUIReady = TechUIInit({ app, initLang: "zh-CN" }).catch((error: unknown) => {
      techUIReady = null;
      throw error;
    });
  }
  return techUIReady;
}
</script>

<script setup lang="ts">
import { getCurrentInstance, onBeforeUnmount, onMounted, ref } from "vue";

/** 初始化状态：loading → ready / error */
const state = ref<"loading" | "ready" | "error">("loading");
const errorMessage = ref("");
const app = getCurrentInstance()?.appContext.app;

/** 等比缩放系数（舞台宽高 / 设计稿宽高取小） */
const scale = ref(1);
const rootRef = ref<HTMLElement | null>(null);
let observer: ResizeObserver | null = null;

/** 按钮交互计数（验收时真点按钮可见翻牌变化） */
const clickCount = ref(0);

/** 告警页签选中值（ScifiTabs 支持 update:modelValue） */
const activeTab = ref("all");

const kpis = [
  { label: "接入设备", value: 12864, tag: "+4.2%", tone: "success" as const },
  { label: "今日消息", value: 93257, tag: "+11.8%", tone: "primary" as const },
  { label: "在线率", value: 99.2, tag: "稳定", tone: "info" as const },
  { label: "告警数", value: 37, tag: "-6.5%", tone: "warning" as const },
];

const loads = [
  { label: "CPU 负载", value: 72 },
  { label: "内存占用", value: 58 },
  { label: "存储用量", value: 41 },
  { label: "网络带宽", value: 66 },
];

const alerts = [
  { level: "danger" as const, text: "3 号机组温度超限", time: "14:02:51" },
  { level: "warning" as const, text: "东区网关延迟升高", time: "13:47:10" },
  { level: "info" as const, text: "例行人脸库同步完成", time: "13:20:08" },
  { level: "success" as const, text: "备份任务执行成功", time: "12:55:33" },
];

const tabOptions = [
  { label: "全部", value: "all" },
  { label: "严重", value: "fatal" },
  { label: "警告", value: "warn" },
  { label: "提示", value: "info" },
];

onMounted(async () => {
  try {
    await ensureTechUI(app);
    state.value = "ready";
  } catch (error) {
    state.value = "error";
    errorMessage.value = error instanceof Error ? error.message : String(error);
    console.error("[bigscreen] TechUI SciFi 初始化失败：", error);
    return;
  }
  observer = new ResizeObserver((entries) => {
    const { width, height } = entries[0]?.contentRect ?? { width: 0, height: 0 };
    if (width > 0 && height > 0) {
      scale.value = Math.min(width / 1920, height / 1080);
    }
  });
  if (rootRef.value) observer.observe(rootRef.value);
});

onBeforeUnmount(() => {
  observer?.disconnect();
  observer = null;
});
</script>

<template>
  <div ref="rootRef" class="scifi-demo">
    <div v-if="state === 'loading'" class="scifi-demo__tip">TechUI SciFi 运行时加载中…</div>
    <div v-else-if="state === 'error'" class="scifi-demo__tip is-error">
      TechUI SciFi 初始化失败：{{ errorMessage }}
    </div>
    <div v-else class="scifi-demo__canvas" :style="{ transform: `scale(${scale})` }">
      <TuiProvider>
        <ScifiHeaderA1
          class="scifi-demo__header"
          text="TechUI SciFi 数据可视化示例"
          :width="1848"
        />

        <div class="scifi-demo__kpis">
          <div v-for="kpi in kpis" :key="kpi.label" class="scifi-demo__kpi">
            <span class="scifi-demo__kpi-label">{{ kpi.label }}</span>
            <TuiDigitalFlip class="scifi-demo__kpi-value" :value="kpi.value" :duration="1500" />
            <TuiTag :type="kpi.tone" size="small">{{ kpi.tag }}</TuiTag>
          </div>
        </div>

        <div class="scifi-demo__mid">
          <section class="scifi-demo__card">
            <TuiTitleA1 title="算力负载" />
            <div class="scifi-demo__pools">
              <TuiProgressPool
                v-for="load in loads"
                :key="load.label"
                :label="load.label"
                :value="load.value"
                :max-value="100"
              />
            </div>
          </section>

          <section class="scifi-demo__card">
            <TuiTitleA1 title="实时告警" />
            <ScifiTabs v-model="activeTab" class="scifi-demo__tabs" :options="tabOptions" />
            <ul class="scifi-demo__alerts">
              <li v-for="alert in alerts" :key="alert.time">
                <TuiTag :type="alert.level" size="small" appearance="marker">
                  {{ alert.level.toUpperCase() }}
                </TuiTag>
                <span class="scifi-demo__alert-text">{{ alert.text }}</span>
                <span class="scifi-demo__alert-time">{{ alert.time }}</span>
              </li>
            </ul>
          </section>
        </div>

        <div class="scifi-demo__bottom">
          <section class="scifi-demo__card">
            <TuiTitleA1 title="按钮交互" />
            <div class="scifi-demo__buttons">
              <ScifiButtonA1 appearance="A" type="primary" @click="clickCount += 1">
                巡检
              </ScifiButtonA1>
              <ScifiButtonA1 appearance="B" type="success" @click="clickCount += 1">
                下发
              </ScifiButtonA1>
              <ScifiButtonA1 appearance="C" type="warning" @click="clickCount += 1">
                标记
              </ScifiButtonA1>
              <span class="scifi-demo__clicks">
                已交互 <TuiDigitalFlip :value="clickCount" :duration="600" /> 次
              </span>
            </div>
          </section>

          <section class="scifi-demo__card">
            <TuiTitleA1 title="装饰组件" />
            <div class="scifi-demo__decos">
              <div class="scifi-demo__deco">
                <ScifiHexagon :width="170" :height="96" /><span>Hexagon</span>
              </div>
              <div class="scifi-demo__deco"><ScifiDecoA1 /><span>DecoA1</span></div>
              <div class="scifi-demo__deco"><ScifiDecoB1 /><span>DecoB1</span></div>
            </div>
          </section>
        </div>
      </TuiProvider>
    </div>
  </div>
</template>

<style scoped>
.scifi-demo {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  background: #070b16;
  color: #dbe7ff;
  font-family: "PingFang SC", "Microsoft YaHei", sans-serif;
}

.scifi-demo__tip {
  font-size: 14px;
  letter-spacing: 0.1em;
  color: #7dd3fc;
}

.scifi-demo__tip.is-error {
  color: #fda4af;
}

.scifi-demo__canvas {
  flex: none;
  width: 1920px;
  height: 1080px;
  display: grid;
  grid-template-rows: 96px 168px 1fr 236px;
  gap: 20px;
  padding: 26px 36px 30px;
  transform-origin: center center;
  background:
    radial-gradient(900px 420px at 12% -6%, rgba(34, 211, 238, 0.12), transparent 62%),
    radial-gradient(820px 420px at 88% 8%, rgba(129, 140, 248, 0.12), transparent 58%),
    linear-gradient(180deg, #0a1122 0%, #0b1326 52%, #090e1c 100%);
}

.scifi-demo__canvas :deep(.scifi-header-a1),
.scifi-demo__header {
  width: 100%;
}

.scifi-demo__kpis {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 20px;
}

.scifi-demo__kpi {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 10px;
  padding: 18px 24px;
  border: 1px solid rgba(56, 189, 248, 0.22);
  border-radius: 10px;
  background: linear-gradient(160deg, rgba(17, 32, 58, 0.85), rgba(9, 17, 34, 0.72));
  box-shadow: inset 0 0 24px rgba(14, 116, 144, 0.12);
  overflow: hidden;
}

.scifi-demo__kpi::before {
  content: "";
  position: absolute;
  inset: 0 auto auto 0;
  width: 46%;
  height: 2px;
  background: linear-gradient(90deg, #22d3ee, transparent);
}

.scifi-demo__kpi-label {
  font-size: 15px;
  letter-spacing: 0.28em;
  color: #7dd3fc;
}

.scifi-demo__kpi-value {
  font-size: 40px;
  line-height: 1.1;
  color: #e8f4ff;
}

.scifi-demo__mid,
.scifi-demo__bottom {
  display: grid;
  gap: 20px;
  min-height: 0;
}

.scifi-demo__mid {
  grid-template-columns: 1.45fr 1fr;
}

.scifi-demo__bottom {
  grid-template-columns: 1fr 1fr;
}

.scifi-demo__card {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-height: 0;
  padding: 18px 22px;
  border: 1px solid rgba(129, 140, 248, 0.2);
  border-radius: 10px;
  background: linear-gradient(200deg, rgba(15, 27, 50, 0.8), rgba(8, 14, 28, 0.66));
}

.scifi-demo__pools {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px 28px;
  flex: 1;
  align-content: center;
}

.scifi-demo__tabs {
  margin: 2px 0 4px;
}

.scifi-demo__alerts {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 10px;
  flex: 1;
  justify-content: center;
}

.scifi-demo__alerts li {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 12px;
  border: 1px solid rgba(148, 163, 184, 0.14);
  border-radius: 8px;
  background: rgba(10, 18, 36, 0.55);
}

.scifi-demo__alert-text {
  flex: 1;
  font-size: 14px;
  color: #cfe3ff;
}

.scifi-demo__alert-time {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: #64748b;
}

.scifi-demo__buttons {
  display: flex;
  align-items: center;
  gap: 22px;
  flex: 1;
}

.scifi-demo__clicks {
  margin-left: auto;
  font-size: 14px;
  color: #7dd3fc;
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.scifi-demo__decos {
  display: flex;
  align-items: center;
  justify-content: space-around;
  flex: 1;
}

.scifi-demo__deco {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  letter-spacing: 0.18em;
  color: #64748b;
}
</style>
