<template>
  <!-- 春节皮肤装饰层：仅 themeSkin === "spring-festival" 时挂载（默认皮肤零 DOM）。
       全部装饰 pointer-events: none、aria-hidden，不拦截点击、不参与布局；
       美术资源来自皮肤自己的资源目录 src/styles/skins/spring-festival/assets/（?raw 内联，
       因此 SVG 里的 var(--season-*) 能继承当前主题令牌）；视觉规则见同目录 index.scss。 -->
  <div v-if="isSpringFestival" class="season-deco" :class="{ 'is-deco-paused': paused }" aria-hidden="true">
    <div class="season-deco__snow" />
    <div class="season-deco__cut" />
    <span class="season-deco__lantern season-deco__lantern--left" v-html="lanternFu" />
    <span class="season-deco__lantern season-deco__lantern--right" v-html="lanternChun" />
    <span class="season-deco__blossom" v-html="blossom" />
    <Teleport :key="`banner-${teleportKey}`" to=".layout-header, .layout-group-header" :disabled="!headerTarget">
      <div class="season-deco__banner" :class="{ 'season-deco__banner--inline': !headerTarget }" aria-hidden="true">{{ bannerText }}</div>
    </Teleport>
    <Teleport :key="`couplet-${teleportKey}`" to=".el-aside, .layout-column" :disabled="!asideTarget">
      <div
        class="season-deco__couplet season-deco__couplet--aside"
        :class="{ 'season-deco__couplet--inline': !asideTarget }"
        aria-hidden="true"
      >
        <span class="season-deco__couplet-text">{{ coupletLeft }}</span>
      </div>
    </Teleport>
    <div class="season-deco__couplet season-deco__couplet--right" aria-hidden="true">
      <span class="season-deco__couplet-text">{{ coupletRight }}</span>
    </div>
    <div class="season-deco__window season-deco__window--left" />
    <div class="season-deco__window season-deco__window--right" />
    <canvas ref="canvasRef" class="season-deco__fireworks" />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import useGlobalStore from "@repo/pinia/modules/global";
// 皮肤资源目录内的美术文件，内联注入以继承 --season-* 令牌（外链 img 拿不到宿主变量）
import lanternFu from "../../../../../styles/skins/spring-festival/assets/lantern-fu.svg?raw";
import lanternChun from "../../../../../styles/skins/spring-festival/assets/lantern-chun.svg?raw";
import blossom from "../../../../../styles/skins/spring-festival/assets/blossom.svg?raw";

/**
 * 春节皮肤装饰层入口。
 * 仅当全局 themeSkin === "spring-festival" 时渲染；默认皮肤（default）零 DOM、零开销。
 * 样式（剪纸条 / 灯笼摇摆 / 梅枝 / 对联 / 金屑飘落 / 烟花画布）见
 * src/styles/skins/spring-festival/index.scss，颜色全部经 --season-* 令牌。
 */
const globalStore = useGlobalStore();
const isSpringFestival = computed(() => globalStore.themeSkin === "spring-festival");

/* 对联文案随机：每次挂载从同一池里抽一副（左右成对），横批独立抽；刷新页面即换一副。 */
const COUPLET_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["春回大地千山秀", "福满人间万事兴"],
  ["天增岁月人增寿", "春满乾坤福满门"],
  ["万里春光开画卷", "千家灯火照人间"],
  ["门迎百福福星照", "户纳千祥祥云开"],
  ["梅花点点报春信", "爆竹声声辞旧岁"],
];
const BANNERS: readonly string[] = ["新春大吉", "万事如意", "五福临门", "迎春接福", "岁岁平安"];
const pick = (len: number) => Math.floor(Math.random() * len);
const pickedPair = COUPLET_PAIRS[pick(COUPLET_PAIRS.length)] ?? COUPLET_PAIRS[0];
const coupletLeft = pickedPair[0];
const coupletRight = pickedPair[1];
const bannerText = BANNERS[pick(BANNERS.length)] ?? BANNERS[0];

/* 横批挂到顶栏、上联挂到侧栏底部：用 Teleport 到既有骨架，目标不存在时回落内联位置。
   布局切换会换掉 header/aside 节点，切 layout 时重新解析并强制 Teleport 重挂。 */
const headerTarget = ref(false);
const asideTarget = ref(false);
const teleportKey = ref(0);
function resolveTargets() {
  if (typeof document === "undefined") return;
  headerTarget.value = !!document.querySelector(".layout-header, .layout-group-header");
  asideTarget.value = !!document.querySelector(".el-aside, .layout-column");
}

/**
 * 页面不可见时暂停装饰动画（切后台/切标签页）。
 * 只切换类名，由 CSS 改 animation-play-state —— 不逐帧跑 JS、不触发重排，
 * 让浏览器在后台直接停掉合成器动画，省 GPU/CPU。
 */
const paused = ref(false);
const syncPaused = () => {
  paused.value = typeof document !== "undefined" && document.hidden;
  if (paused.value) stopFireworks();
  else scheduleAmbient();
};

/* ---------------- 烟花：点击放一朵 + 空闲自动放（全量密度） ---------------- */
interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  ttl: number;
  color: string;
  size: number;
}

const SPARK_COLORS = ["#ffd76a", "#ff6b5e", "#ffe9b3", "#ff3b3b", "#ffb347", "#fff3c4"];
const MAX_SPARKS = 520;
const canvasRef = ref<HTMLCanvasElement | null>(null);
let ctx: CanvasRenderingContext2D | null = null;
let sparks: Spark[] = [];
let raf = 0;
let width = 0;
let height = 0;
let ambientTimer: number | undefined;
let resizeObserver: ResizeObserver | null = null;

const reduceMotion = () =>
  typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

const density = () => globalStore.seasonDecoDensity || "full";
const fireworksAllowed = () => isSpringFestival.value && density() !== "minimal" && !reduceMotion();

function resize() {
  const canvas = canvasRef.value;
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  width = Math.max(1, Math.round(rect.width));
  height = Math.max(1, Math.round(rect.height));
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  ctx = canvas.getContext("2d");
  ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function stopFireworks() {
  sparks = [];
  if (raf) {
    cancelAnimationFrame(raf);
    raf = 0;
  }
  ctx?.clearRect(0, 0, width, height);
}

function tick() {
  raf = 0;
  if (!ctx) return;
  ctx.clearRect(0, 0, width, height);
  if (!sparks.length) return;
  ctx.globalCompositeOperation = "lighter";
  for (let i = sparks.length - 1; i >= 0; i--) {
    const spark = sparks[i];
    spark.vy += 0.05;
    spark.vx *= 0.992;
    spark.vy *= 0.992;
    spark.x += spark.vx;
    spark.y += spark.vy;
    spark.life += 1;
    const progress = spark.life / spark.ttl;
    if (progress >= 1 || spark.y > height + 24) {
      sparks.splice(i, 1);
      continue;
    }
    ctx.globalAlpha = 1 - progress;
    ctx.fillStyle = spark.color;
    ctx.beginPath();
    ctx.arc(spark.x, spark.y, spark.size * (1 - progress * 0.4), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  if (sparks.length) raf = requestAnimationFrame(tick);
}

function burst(x: number, y: number, count = 78) {
  if (!ctx || !fireworksAllowed()) return;
  const room = MAX_SPARKS - sparks.length;
  if (room <= 0) return;
  const size = Math.min(count, room);
  const base = SPARK_COLORS[(Math.random() * SPARK_COLORS.length) | 0];
  for (let i = 0; i < size; i++) {
    const angle = (Math.PI * 2 * i) / size + Math.random() * 0.28;
    const speed = 1.9 + Math.random() * 4.6;
    sparks.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 0,
      ttl: 55 + Math.random() * 35,
      color: Math.random() < 0.72 ? base : SPARK_COLORS[(Math.random() * SPARK_COLORS.length) | 0],
      size: 1.6 + Math.random() * 1.9,
    });
  }
  if (!raf) raf = requestAnimationFrame(tick);
}

function scheduleAmbient() {
  if (ambientTimer) window.clearTimeout(ambientTimer);
  ambientTimer = undefined;
  if (!fireworksAllowed() || density() !== "full" || paused.value) return;
  ambientTimer = window.setTimeout(() => {
    if (!paused.value && canvasRef.value) {
      burst(width * (0.2 + Math.random() * 0.6), height * (0.16 + Math.random() * 0.3), 44);
    }
    scheduleAmbient();
  }, 6500 + Math.random() * 5000);
}

/** 内容区任意点击放一朵烟花：canvas 铺满内容区且 pointer-events:none，按坐标命中判定 */
function onPointerDown(event: PointerEvent) {
  const canvas = canvasRef.value;
  if (!canvas || !ctx || !fireworksAllowed()) return;
  const rect = canvas.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  if (x < 0 || y < 0 || x > rect.width || y > rect.height) return;
  burst(x, y, 62);
}

onMounted(() => {
  syncPaused();
  document.addEventListener("visibilitychange", syncPaused);
  window.addEventListener("pointerdown", onPointerDown, { capture: true, passive: true });
  requestAnimationFrame(() => {
    resolveTargets();
    teleportKey.value += 1;
    resize();
    if (canvasRef.value?.parentElement && typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => resize());
      resizeObserver.observe(canvasRef.value.parentElement);
    }
    scheduleAmbient();
  });
});

watch(
  () => [globalStore.themeSkin, globalStore.seasonDecoDensity, globalStore.layout],
  () => {
    if (!isSpringFestival.value) {
      stopFireworks();
      return;
    }
    requestAnimationFrame(() => {
      resolveTargets();
      teleportKey.value += 1;
      resize();
      scheduleAmbient();
    });
  },
);

onBeforeUnmount(() => {
  document.removeEventListener("visibilitychange", syncPaused);
  window.removeEventListener("pointerdown", onPointerDown, true);
  resizeObserver?.disconnect();
  resizeObserver = null;
  if (ambientTimer) window.clearTimeout(ambientTimer);
  stopFireworks();
});
</script>

<style scoped>
/* 内联进来的 svg 没有 scoped 属性，用父节点限定：撑满装饰盒、不产生行内基线间隙 */
.season-deco__lantern > :deep(svg),
.season-deco__blossom > :deep(svg) {
  display: block;
  width: 100%;
  height: auto;
}
</style>
