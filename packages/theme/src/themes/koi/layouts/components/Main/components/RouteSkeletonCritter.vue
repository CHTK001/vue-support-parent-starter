<template>
  <span ref="root" class="rs-critter" :class="[`rs-critter--${animal}`, { 'is-moving': moving, 'is-paused': paused }]" :data-grip-y="gripY" aria-hidden="true">
    <span class="rs-critter__body">
      <svg v-if="animal === 'panda'" viewBox="0 0 48 52" xmlns="http://www.w3.org/2000/svg">
        <g class="rs-critter__ink">
          <path class="rs-critter__paw rs-critter__paw--left" d="M14 27C1 24 3 7 16 2Q22 0 22 5Q22 9 16 10Q9 15 18 22Z" />
          <path class="rs-critter__paw rs-critter__paw--right" d="M34 27C47 24 45 7 32 2Q26 0 26 5Q26 9 32 10Q39 15 30 22Z" />
          <path class="rs-critter__foot rs-critter__foot--left" d="M15 35Q4 36 9 47Q13 51 19 43Z" />
          <path class="rs-critter__foot rs-critter__foot--right" d="M32 35Q44 35 40 46Q36 51 29 43Z" />
          <circle cx="13" cy="10" r="6" /><circle cx="35" cy="10" r="6" />
        </g>
        <path class="rs-critter__face" d="M11 25C11 16 37 16 37 27L39 37C39 49 9 49 10 37Z" />
        <path class="rs-critter__ink" d="M11 24Q24 15 37 24L38 29Q24 23 10 30Z" />
        <ellipse class="rs-critter__face" cx="24" cy="16" rx="15" ry="12" />
        <path class="rs-critter__fur-line" d="m21 6 3 2 3-2M16 33q8 3 16 0" />
        <circle class="rs-critter__tail" cx="24" cy="40" r="4.5" />
        <g class="rs-critter__pads"><path d="m17 4 3 1m8 0 3-1M11 44l3 1m20 0 3-1" /></g>
      </svg>

      <svg v-else viewBox="0 0 40 36" xmlns="http://www.w3.org/2000/svg">
        <path class="rs-critter__ink" d="m12 23-10-9 2 7-2 4 6 3 7-2Z" />
        <path class="rs-critter__feather" d="m4 20 7 5M5 25l6 1" />
        <path class="rs-critter__bird-back" d="M9 23C7 15 14 10 23 12C25 5 33 6 35 13L38 16 34 19C33 30 24 33 17 31C12 30 10 27 9 23Z" />
        <path class="rs-critter__paper" d="M17 20C20 16 26 16 32 19C30 29 23 32 17 28C14 26 14 23 17 20Z" />
        <path class="rs-critter__beak" d="m34 13 6 3-6 2Z" />
        <path class="rs-critter__paper" d="M25 9 22 4l5 3 2-4 2 5Z" />
        <g class="rs-critter__wing"><path d="M17 22C10 19 9 11 12 7C16 10 23 13 24 18C25 22 21 25 17 22Z" /><path class="rs-critter__feather" d="m13 12 6 8m-6-3 4 5m1-7 4 5" /></g>
        <g class="rs-critter__eye"><circle class="rs-critter__ink" cx="30" cy="12.7" r="1.8" /><circle class="rs-critter__paper" cx="30.6" cy="12.1" r=".65" /></g>
        <ellipse class="rs-critter__cheek" cx="30.5" cy="18" rx="2.3" ry="1.3" />
        <path class="rs-critter__feather" d="m19 25 2 1m3-3 2 1m-5 4 2 1" />
        <path class="rs-critter__feet" d="M18 30v4m-3 1 3-1 3 1m5-5v4m-3 1 3-1 3 1" />
      </svg>
    </span>
    <span ref="dust" class="rs-critter__dust" />
  </span>
</template>

<script setup lang="ts">
/**
 * RouteSkeletonCritter —— 路由骨架屏上随机移动的小动物
 *
 * <p><b>可配置</b>：{@code animal} 选形象，{@code motion} 选动作（不传则按形象推导：
 * 小鸟 = hop 抛物线跳；小熊猫 = climb 上下爬）。新增动物只要加一个 SVG 和一条动作分支。</p>
 *
 * <p><b>落脚点</b>：骨架里的每一根「骨头」（{@code .rs-bone}，即加载条）都是栖木。
 * hop 随机换一根跳过去（含纵向）；climb 把现有骨架条当作竹节攀爬，
 * 手脚交替抓握，不做横向平移，不跳、不扬尘。</p>
 *
 * <p><b>为什么用 Web Animations API</b>：落点每次都不同，距离、时长要按两点算
 * （高度恒定，见 {@link HOP_ARC}）；WAAPI 可以把每次移动写成一次性 transform 动画，
 * 落点写回内联样式，只走合成层。
 * 动画结束即 cancel，不在元素上累积 Animation。</p>
 *
 * <p><b>停表条件</b>：页签隐藏（document.hidden）与 prefers-reduced-motion 都不动；
 * 骨架尺寸变化（ResizeObserver）重新落位；卸载清定时器/动画/监听。</p>
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";

defineOptions({ name: "RouteSkeletonCritter" });

/** 栖木选择器：骨架里所有加载条（含 ReSkeleton 渲染出的 el-skeleton 行） */
const PERCH_SELECTOR = ".rs-bone, .el-skeleton__item";

/**
 * 跳的固定高度（px）。
 *
 * <p>不能按距离缩放：短跳 10px、长跳 30px 时，同一只鸟一会儿轻点一下、
 * 一会儿又弹很高，观感像在抖而不是在跳。取 10 的上限来自最上面一根骨头——
 * 它离骨架顶边只有约 11px 的余量（骨架 padding 12 + 卡片边框 1 + 卡片 padding 16
 * 减去鸟身 24），再高就会顶出骨架、压到上面的页签。</p>
 */
const HOP_ARC = 10;

const props = withDefaults(
  defineProps<{
    /** 形象：小鸟（跳） / 小熊猫（爬） */
    animal?: "bird" | "panda";
    /** 动作：hop=抛物线跳；climb=上下爬。不传按形象推导 */
    motion?: "hop" | "climb";
    /** 加载结束：停止循环并播离场动画（鸟飞出 / 熊猫沿竹爬升淡出） */
    leaving?: boolean;
  }>(),
  { animal: "bird", motion: undefined, leaving: false },
);

/** 实际动作：显式 motion 优先，否则 bird→hop / panda→climb */
const mode = computed<"hop" | "climb">(
  () => props.motion ?? (props.animal === "panda" ? "climb" : "hop"),
);

const root = ref<HTMLElement | null>(null);
const dust = ref<HTMLElement | null>(null);
const moving = ref(false);
const paused = ref(false);
const gripY = ref<number | null>(null);
const effects = new Set<Animation>();

function trackEffect(animation: Animation) {
  effects.add(animation);
  animation.finished.catch(() => {}).finally(() => effects.delete(animation));
  return animation;
}

/** 下一次移动的定时器；null 表示没排 */
let timer: ReturnType<typeof setTimeout> | null = null;
/** 正在跑的动画：骨架尺寸一变就要 cancel，否则它会飞向旧的像素坐标 */
let flying: Animation | null = null;
/** 当前落点（px，相对骨架容器左上角） */
let pos = { x: 0, y: 0 };
/** 朝向：1 朝右 / -1 朝左，用于 scaleX 翻转 */
let facing: 1 | -1 = 1;
/** 上一次站的骨头：下一次优先换一根，避免原地反复横跳 */
let lastPerch: HTMLElement | null = null;
/** 连续移动了几次：连续一阵后歇久一点，节奏才像活物 */
let movesInARow = 0;
/** 系统是否要求减少动态效果 */
let motionOff = false;
/** 组件是否还挂着：卸载后 onfinish 仍可能回调，必须拦住 */
let alive = true;
/** 是否已进入离场：进入后不再排新的跳动 */
let exiting = false;
let climbDirection = -1;

/** 骨架尺寸变化监听：换页时卡片高度、宽度都可能变，骨头坐标跟着变 */
let resizeObserver: ResizeObserver | null = null;
/** ResizeObserver 挂上时会立刻回调一次，第一次要跳过 */
let resizeFirst = true;
/** 系统的「减少动态效果」媒体查询：用户中途改设置也要跟着停/开 */
let motionQuery: MediaQueryList | null = null;

const rand = (min: number, max: number) => min + Math.random() * (max - min);

function clearTimer() {
  if (timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
}

/** 排下一次移动：间隔随机；25% 概率接一个连动。爬比跳慢 */
function schedule(delay?: number) {
  clearTimer();
  if (!alive || exiting || motionOff || document.hidden) return;
  const base =
    delay ??
    (mode.value === "climb" ? rand(520, 1300) : rand(220, 760));
  timer = setTimeout(move, base);
}

/** 转身：只改 CSS 变量，避免和 WAAPI 写的 transform 抢同一个属性 */
function faceTo(dir: 1 | -1) {
  if (dir === facing) return;
  facing = dir;
  root.value?.style.setProperty("--rs-facing", String(dir));
}

/** 落地受击：身体压一下再弹回，160ms 结束（只有跳会用到） */
function squash(el: HTMLElement) {
  const body = el.firstElementChild as HTMLElement | null;
  if (!body) return;
  trackEffect(body.animate(
    [
      { transform: `scaleX(${facing}) scaleY(1)` },
      { transform: `scaleX(${facing}) scaleY(0.86)` },
      { transform: `scaleX(${facing}) scaleY(1)` },
    ],
    { duration: 160, easing: "ease-out" },
  ));
}

/** 落地小尘土：固定节点从脚下扩散淡出（260ms），不改变骨架结构。 */
function puff() {
  const dot = dust.value;
  if (!dot) return;
  // 由 Vue 预渲染并 scoped 的绝对定位节点；禁止往 flex 骨架中 append 无样式 span。
  trackEffect(dot.animate(
    [
      { transform: "scale(0.4)", opacity: "0.45" },
      { transform: "scale(1.9)", opacity: "0" },
    ],
    { duration: 260, easing: "ease-out" },
  ));
}

/** 收集可站的骨头（太窄的站不稳，比如分页按钮 32px，直接跳过） */
function collectPerches(el: HTMLElement, container: HTMLElement) {
  const base = container.getBoundingClientRect();
  const w = el.offsetWidth;
  return [...container.querySelectorAll<HTMLElement>(PERCH_SELECTOR)]
    .filter((node) => node.offsetParent !== null)
    .map((node) => {
      const r = node.getBoundingClientRect();
      return { node, left: r.left - base.left, top: r.top - base.top, width: r.width };
    })
    .filter((p) => p.width >= w + 10);
}

type Perch = ReturnType<typeof collectPerches>[number];

/** 在骨头上随机取一个落点：脚踩骨头顶边 */
function pointOn(el: HTMLElement, perch: Perch) {
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  return {
    x: rand(perch.left + 2, Math.max(perch.left + 2, perch.left + perch.width - w - 2)),
    // 贴着容器顶边的骨头也不许把身体顶出骨架（否则会压到上面的页签）
    y: Math.max(2, perch.top - h),
  };
}

/**
 * pickPerch —— 按动作挑下一根栖木
 *  - hop：随机换一根（避开当前这根），可以上下左右乱跳
 *  - climb：只挑纵向最近的两三根，沿骨头爬上/爬下，不做大跨度的"飞"
 */
function pickPerch(el: HTMLElement, container: HTMLElement, fromY: number) {
  const list = collectPerches(el, container);
  if (!list.length) return null;
  if (mode.value === 'climb') {
    const holds = list.filter(p => p.top + el.offsetHeight - 8 <= container.clientHeight).sort((a, b) => a.top - b.top);
    let candidates = holds.filter(p => (p.top - 8 - fromY) * climbDirection > 6);
    if (!candidates.length) { climbDirection *= -1; candidates = holds.filter(p => (p.top - 8 - fromY) * climbDirection > 6); }
    const hold = candidates.sort((a, b) => Math.abs(a.top - 8 - fromY) - Math.abs(b.top - 8 - fromY))[0];
    if (!hold) return null;
    lastPerch = hold.node;
    gripY.value = hold.top;
    // 手掌抓在真实骨架条顶边；同列骨架保持同一攀爬轴，条块位置变化也会重新实测。
    return { x: Math.max(0, hold.left + Math.min(hold.width / 3, 42) - el.offsetWidth / 2), y: Math.max(2, hold.top - 8) };
  }

  const pool = list.length > 1 ? list.filter((p) => p.node !== lastPerch) : list;
  const perch = pool[Math.floor(Math.random() * pool.length)] ?? list[0];
  lastPerch = perch.node;
  return pointOn(el, perch);
}

/** 立刻落到某根骨头上（不做动画）：用于初始定位、尺寸变化、动画偏好切换 */
function settleOnPerch() {
  const el = root.value;
  const container = el?.parentElement;
  if (!el || !container) return;
  const perch = pickPerch(el, container, mode.value === 'climb' ? container.clientHeight : pos.y);
  if (!perch) return;
  pos = perch;
  el.style.transform = `translate(${pos.x}px, ${pos.y}px)`;
}

/** 一次移动：hop 走抛物线，climb 分步抓握相邻骨架条；落点写回内联 transform。 */
function move() {
  if (!alive || exiting) return;
  const el = root.value;
  const container = el?.parentElement;
  if (!el || !container) return schedule();

  const target = pickPerch(el, container, pos.y);
  if (!target) return schedule();

  const from = { ...pos };
  const dx = target.x - from.x;
  const dy = target.y - from.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 6) return schedule(rand(180, 320));

  faceTo(mode.value === 'climb' ? 1 : dx >= 0 ? 1 : -1);
  pos = target;

  const climbing = mode.value === "climb";
  let keyframes: Keyframe[];
  let duration: number;
  let easing: string;

  if (climbing) {
    // 先抓上方真实骨架条再提身；四肢交替，不改变骨架节点或尺寸。
    duration = 1150;
    easing = "linear";
    keyframes = [
      { transform: `translate(${from.x}px, ${from.y}px) rotate(0deg)`, offset: 0 },
      {
        transform: `translate(${from.x + dx * .12}px, ${from.y + dy * .12}px)`, offset: .22,
      },
      {
        transform: `translate(${from.x + dx * .5}px, ${from.y + dy * .5}px)`, offset: .42,
      },
      { transform: `translate(${from.x + dx * .55}px, ${from.y + dy * .55}px)`, offset: .7 },
      { transform: `translate(${target.x}px, ${target.y}px) rotate(0deg)`, offset: 1 },
    ];
  } else {
    // 跳：固定高度的抛物线 + 起跳侧倾
    const topY = Math.min(from.y, target.y);
    // 高度恒定，不随距离变；只留顶部余量兜底，保证鸟不会跳出骨架
    const arc = Math.min(HOP_ARC, Math.max(0, topY + 6));
    const tilt = dx >= 0 ? 6 : -6;
    duration = Math.round(300 + Math.min(dist * 0.9, 360));
    easing = "cubic-bezier(.34,.15,.56,1)";
    keyframes = [
      { transform: `translate(${from.x}px, ${from.y}px) rotate(0deg)`, offset: 0 },
      {
        transform: `translate(${(from.x + target.x) / 2}px, ${Math.min(from.y, target.y) - arc}px) rotate(${tilt}deg)`,
        offset: 0.5,
      },
      { transform: `translate(${target.x}px, ${target.y}px) rotate(0deg)`, offset: 1 },
    ];
  }

  const anim = el.animate(keyframes, { duration, easing });
  flying = anim;
  moving.value = true;

  anim.onfinish = () => {
    if (!alive) return;
    // 先落到最终位移，再撤销动画：顺序反了会看到一帧回弹
    el.style.transform = `translate(${target.x}px, ${target.y}px)`;
    anim.cancel();
    flying = null;
    moving.value = false;

    if (!climbing) {
      squash(el);
      puff();
    }

    // 节奏：25% 连动；连动一阵（8 次）后歇久一点，别像打点器
    movesInARow += 1;
    if (movesInARow >= 8) {
      movesInARow = 0;
      schedule(rand(1200, 2400));
    } else {
      schedule(
        Math.random() < 0.25
          ? rand(90, 190)
          : climbing
            ? rand(520, 1300)
            : rand(220, 760),
      );
    }
  };
}

/** 当前视觉位置（可能正在空中）：以 rect 为准，避免从"上一次落点"起跳造成瞬移 */
function currentXY(el: HTMLElement, container: HTMLElement) {
  const base = container.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  return { x: r.left - base.left, y: r.top - base.top, base };
}

/** 小鸟离场：从当前位置起飞，斜着飞出屏幕顶部 */
function exitBird(el: HTMLElement, start: { x: number; y: number; base: DOMRect }) {
  const dir: 1 | -1 = start.x > start.base.width / 2 ? 1 : -1;
  faceTo(dir);
  const dx = dir * (200 + Math.random() * 120);
  const outY = -(start.base.top + el.offsetHeight + 80);
  const anim = trackEffect(el.animate(
    [
      { transform: `translate(${start.x}px, ${start.y}px) rotate(0deg)`, opacity: 1, offset: 0 },
      { transform: `translate(${start.x}px, ${start.y - 10}px) rotate(0deg)`, opacity: 1, offset: 0.12 },
      {
        transform: `translate(${start.x + dx * 0.5}px, ${start.y - 120}px) rotate(${dir * 7}deg)`,
        opacity: 1,
        offset: 0.55,
      },
      {
        transform: `translate(${start.x + dx}px, ${outY}px) rotate(${dir * 12}deg)`,
        opacity: 0.9,
        offset: 1,
      },
    ],
    { duration: 620, easing: "cubic-bezier(.3,.08,.6,1)", fill: "forwards" },
  ));
  // forwards 之外再落一次内联样式：动画对象被回收/取消时位置也不会弹回去
  anim.onfinish = () => {
    el.style.transform = `translate(${start.x + dx}px, ${outY}px) rotate(${dir * 12}deg)`;
    el.style.opacity = "0.9";
  };
}

/** 熊猫沿骨架条向上攀爬并淡出。 */
function exitPanda(el: HTMLElement, start: { x: number; y: number; base: DOMRect }) {
  faceTo(1);
  const climb = trackEffect(el.animate(
    [
      { transform: `translate(${start.x}px, ${start.y}px)`, opacity: 1 },
      { transform: `translate(${start.x}px, ${Math.max(-52, start.y - 90)}px)`, opacity: 0 },
    ],
    { duration: 680, easing: 'ease-in', fill: 'forwards' },
  ));
  climb.onfinish = () => { el.style.opacity = '0'; };
}

/** 进入离场：停表 → 取当前视觉位置 → 按形象播对应动画；reduce-motion 只淡出 */
function startExit() {
  if (exiting) return;
  exiting = true;
  clearTimer();
  const el = root.value;
  const container = el?.parentElement;
  if (!el || !container) return;

  const start = currentXY(el, container);
  flying?.cancel();
  flying = null;
  moving.value = true;

  if (motionOff) {
    trackEffect(el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: "linear", fill: "forwards" }));
    return;
  }
  if (mode.value === "climb") exitPanda(el, start);
  else exitBird(el, start);
}

watch(
  () => props.leaving,
  (v) => {
    if (v) startExit();
  },
);

function onVisibility() {
  paused.value = document.hidden;
  if (document.hidden) {
    clearTimer();
    flying?.cancel();
    flying = null;
    moving.value = false;
  } else {
    movesInARow = 0;
    schedule(rand(180, 520));
  }
}

/** 骨架尺寸变了（换页时卡片高度/宽度不同）：取消在跑的动画，直接落到一根新骨头上 */
function onResize() {
  if (resizeFirst) {
    resizeFirst = false;
    return;
  }
  if (!alive) return;
  clearTimer();
  flying?.cancel();
  flying = null;
  moving.value = false;
  settleOnPerch();
  schedule(rand(200, 480));
}

/** 系统「减少动态效果」中途变化：关掉就停表并落稳，打开就重新开始 */
function onMotionPref(e: MediaQueryListEvent) {
  motionOff = e.matches;
  if (motionOff) {
    clearTimer();
    flying?.cancel();
    flying = null;
    moving.value = false;
    settleOnPerch();
  } else {
    movesInARow = 0;
    schedule(rand(150, 400));
  }
}

onMounted(() => {
  const el = root.value;
  const container = el?.parentElement;
  if (!el || !container) return;

  settleOnPerch();

  motionQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)") ?? null;
  motionOff = motionQuery?.matches ?? false;
  motionQuery?.addEventListener?.("change", onMotionPref);

  // 骨头坐标是像素值：容器一变就要重新落位，否则会悬在半空
  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(container);
  }

  if (motionOff) return;

  document.addEventListener("visibilitychange", onVisibility);
  paused.value = document.hidden;
  if (paused.value) return;
  // 路由骨架常常只活一两百毫秒：挂载就开始动，保证"看到它时它就在动"
  move();
});

onBeforeUnmount(() => {
  alive = false;
  clearTimer();
  flying?.cancel();
  flying = null;
  effects.forEach((animation) => animation.cancel());
  effects.clear();
  resizeObserver?.disconnect();
  resizeObserver = null;
  motionQuery?.removeEventListener?.("change", onMotionPref);
  motionQuery = null;
  document.removeEventListener("visibilitychange", onVisibility);
});
</script>

<style lang="scss" scoped>
.rs-critter {
  /* 绝对定位写在组件里：父级只需 position: relative/absolute，组件自己浮在骨头之上 */
  position: absolute;
  top: 0;
  left: 0;
  z-index: 1;
  display: block;
  width: 34px;
  height: 30px;
  pointer-events: none;
  will-change: transform;
  color: var(--el-text-color-primary);
}

/* 小熊猫细节多：给大一点，黑白块才分得清 */
.rs-critter--panda {
  width: 48px;
  height: 52px;
}
.rs-critter--panda { z-index: 2; }
.rs-critter--panda .rs-critter__body { animation: none; }
.rs-critter__fur-line { fill: none; stroke: var(--border-default); stroke-width: 1; stroke-linecap: round; }
.rs-critter__tail { fill: var(--critter-paper); stroke: var(--border-default); stroke-width: 1; }
.rs-critter__pads { fill: none; stroke: var(--critter-cheek); stroke-width: 2; stroke-linecap: round; }
.rs-critter__feather { fill: none; stroke: var(--critter-paper); stroke-width: .8; stroke-linecap: round; opacity: .7; }
.rs-critter__eye { transform-origin: 30px 13px; animation: rs-critter-blink 4s infinite; }
@keyframes rs-critter-blink { 0%, 43%, 47%, 100% { transform: scaleY(1); } 45% { transform: scaleY(.1); } }

.rs-critter__body {
  display: block;
  width: 100%;
  height: 100%;
  transform-origin: 50% 100%;
  /* 站立时的呼吸：与落地的 squash 共用 transform，WAAPI 运行的那 160ms 会盖住它。
     flip 在 keyframes 里一起写，否则动画会把 --rs-facing 的翻转覆盖掉。 */
  animation: rs-critter-breathe 2.4s ease-in-out infinite;
}
.rs-critter.is-paused .rs-critter__body,
.rs-critter.is-paused .rs-critter__wing,
.rs-critter.is-paused .rs-critter__eye,
.rs-critter.is-paused .rs-critter__paw,
.rs-critter.is-paused .rs-critter__foot { animation-play-state: paused; }

@keyframes rs-critter-breathe {
  0%,
  100% {
    transform: scaleX(var(--rs-facing, 1)) translateY(0) scaleY(1);
  }
  50% {
    transform: scaleX(var(--rs-facing, 1)) translateY(-1px) scaleY(0.965);
  }
}

@media (prefers-reduced-motion: reduce) {
  .rs-critter__body {
    animation: none;
    transform: scaleX(var(--rs-facing, 1));
  }
}

svg {
  display: block;
  width: 100%;
  height: 100%;
}

/* 翅与眼用底色挖出来：纯色剪影里它们才是可辨认的细节 */
.rs-critter__ink { fill: var(--critter-ink); }
.rs-critter__paper { fill: var(--critter-paper); }
.rs-critter__face { fill: var(--critter-paper); stroke: var(--border-default); stroke-width: .8; }
.rs-critter__cheek { fill: var(--critter-cheek); }
.rs-critter__bird-back { fill: var(--text-primary); }
.rs-critter__beak { fill: var(--chart-context-memory); }
.rs-critter__feet, .rs-critter__smile { fill: none; stroke: var(--critter-ink); stroke-width: 1.3; stroke-linecap: round; }
.rs-critter__wing {
  fill: var(--chart-context-tool);
  transform-box: view-box;
  transform-origin: 21px 21px;
  animation: rs-critter-flap 1.1s var(--ease-out) infinite;
}
.is-moving .rs-critter__wing { animation-duration: .18s; }
.is-moving .rs-critter__paw, .is-moving .rs-critter__foot { transform-box: fill-box; transform-origin: center; animation: rs-critter-paw .575s ease-in-out infinite alternate; }
.is-moving .rs-critter__paw--right, .is-moving .rs-critter__foot--left { animation-delay: -.575s; }
@keyframes rs-critter-flap { 0%, 100% { transform: rotate(-8deg) scaleY(.85); } 50% { transform: rotate(38deg) scaleY(.4); } }
@keyframes rs-critter-paw { from { transform: translateY(-3px) rotate(-8deg); } to { transform: translateY(3px) rotate(8deg); } }
@media (prefers-reduced-motion: reduce) {
  .rs-critter__wing, .rs-critter__paw, .rs-critter__foot, .rs-critter__eye { animation: none; }
}

/* 落地尘土：绝对定位、不参与排版，动画结束即被移除 */
.rs-critter__dust {
  position: absolute;
  bottom: -2px;
  left: calc(50% - 3px);
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--el-text-color-placeholder);
  pointer-events: none;
  opacity: 0;
  will-change: transform, opacity;
}
</style>
