<script setup lang="ts">
/**
 * ReText —— 文本组件
 *
 * 继承 el-text 全部 props（type/size/truncated/lineClamp/tag），
 * 新增 ocr / obfuscate 两项防抓取能力、focus 逐句聚焦阅读，以及
 * spoiler 剧透遮罩（点击揭示）。
 *
 * 用法：
 *   <ReText type="primary" :ocr="true">保密文本</ReText>
 *   <ReText :obfuscate="{ fontSize: 16 }">动态字体混淆</ReText>
 *   <ReText :text="article" :focus="{ dim: 0.3 }" />
 *   <ReText :text="ending" spoiler v-model:spoiler-revealed="open" />
 *
 * 模式优先级：ocr > focus > spoiler > obfuscate > 普通。四者共用同一份
 * rawText（字符串），互不叠加；focus / spoiler 与 truncated / lineClamp
 * 天然互斥（读不全的聚焦或遮罩没有意义）。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useSlots, watch } from "vue";
import { ElText } from "element-plus";
import type { TextProps } from "element-plus";
import { getConfig } from "@repo/config";
import { renderSecureText } from "@repo/core";
import { buildObfuscatedChars, deobfuscateDynamic, ensureObfuscationFont, OBF_FONT_FAMILY } from "@repo/core";
import type { FontObfuscatorOptions, ObfuscatedChar } from "@repo/core";
import type { ReTextFocusOptions, ReTextSecurityOptions, ReTextSpoilerOptions } from "./types";
import ReButton from "../ReButton/ReButton.vue";

/** 全局开关：ocr 未显式传入时回退 security.ocrObfuscation.enable */
const globalOcrEnabled = () => getConfig()?.security?.ocrObfuscation?.enable === true;
/** 全局开关：obfuscate 未显式传入时回退 security.dynamicFont.enable */
const globalObfuscateEnabled = () => getConfig()?.security?.dynamicFont?.enable === true;

/** 组件 props：el-text 原生 props 全量继承 + ReText 扩展项 */
const props = withDefaults(
  defineProps<
    TextProps & {
      /** 文本内容（也可用默认插槽） */
      text?: string;
      /** 防 OCR 渲染（canvas）；不传时回退全局 security.ocrObfuscation.enable */
      ocr?: boolean;
      /** 动态字体混淆；不传时回退全局 security.dynamicFont.enable */
      obfuscate?: boolean | ReTextSecurityOptions["obfuscate"];
      /** OCR/混淆的详细配置 */
      security?: ReTextSecurityOptions;
      /** 逐句聚焦阅读；对象形式可配置透明度 / 模糊 / 键盘 / 预分句 */
      focus?: boolean | ReTextFocusOptions;
      /** 当前聚焦句子索引（v-model:focus-index） */
      focusIndex?: number;
      /** 剧透遮罩：点击 / 回车揭示正文；对象形式可配置颗粒密度、提示与「再次隐藏」 */
      spoiler?: boolean | ReTextSpoilerOptions;
      /** 揭示状态（v-model:spoiler-revealed）；不传时组件自管 */
      spoilerRevealed?: boolean;
      /**
       * 被 truncated / lineClamp 截断且内容确实超出时，把全文挂到原生 `title`
       * （不做浮层组件：不额外增加弹层节点与异步壳）。
       */
      tooltip?: boolean;
      /** 截断时提供「展开 / 收起」入口（展开后整段可见，可再收起） */
      expandable?: boolean;
      /** 展开按钮文案，默认「展开」 */
      expandLabel?: string;
      /** 收起按钮文案，默认「收起」 */
      collapseLabel?: string;    }
  >(),
  {
    text: "",
    ocr: undefined,
    obfuscate: undefined,
    security: () => ({}),
    focus: undefined,
    focusIndex: undefined,
    spoiler: undefined,
    spoilerRevealed: undefined,
    tooltip: false,
    expandable: false,
    expandLabel: "展开",
    collapseLabel: "收起",
  },
);

const emit = defineEmits<{
  (e: "update:focusIndex", index: number): void;
  (e: "focus-change", index: number): void;
  (e: "update:spoilerRevealed", revealed: boolean): void;
  (e: "spoiler-change", revealed: boolean): void;
}>();

/**
 * el-text 原生 props 原样下发。
 *
 * <p>不逐项绑定 `:type` / `:size` / `:truncated` / `:line-clamp` / `:tag`：
 * Element Plus 给 `ElText` 新增 prop 时 `TextProps` 会随之扩展，这里的 props
 * 类型跟着变、对象里也自动多出该键，{@code ReText} 不需要再改一行。</p>
 */
const elTextProps = computed<Record<string, unknown>>(() => {
  const forwarded: Record<string, unknown> = { ...props };
  delete forwarded.text;
  delete forwarded.ocr;
  delete forwarded.obfuscate;
  delete forwarded.security;
  delete forwarded.focus;
  delete forwarded.focusIndex;
  delete forwarded.spoiler;
  delete forwarded.spoilerRevealed;
  delete forwarded.tooltip;
  delete forwarded.expandable;
  delete forwarded.expandLabel;
  delete forwarded.collapseLabel;
  return forwarded;
});

const slots = useSlots();

/** 递归提取插槽纯文本：嵌套元素、数组子节点与文本节点统一展开 */
function slotTextNode(node: unknown): string {
  if (typeof node === "string") return node;
  if (!node || typeof node !== "object") return "";
  const children = (node as { children?: unknown }).children;
  if (typeof children === "string") return children;
  if (Array.isArray(children)) {
    return children
      .map((child) => slotTextNode(child))
      .join("");
  }
  return "";
}

/** 实际是否启用 OCR：显式传参优先，否则跟随全局开关 */
const ocrActive = computed<boolean>(() => props.ocr ?? globalOcrEnabled());
/** 实际是否启用混淆：显式传参优先，否则跟随全局开关 */
const obfuscateActive = computed<boolean>(() =>
  props.obfuscate !== undefined
    ? props.obfuscate !== false
    : globalObfuscateEnabled(),
);

/** 实际要展示的文本（props.text 或默认插槽的递归纯文本） */
const rawText = computed<string>(() => {
  if (props.text !== "") return props.text;
  const slot = slots.default?.();
  if (!slot) return "";
  return slot.map(slotTextNode).join("");
});

// ── OCR 模式 ──
const canvasRef = ref<HTMLCanvasElement | null>(null);
let stopOcr: (() => void) | undefined;

function startOcr(): void {
  stopOcr?.();
  if (!ocrActive.value || !rawText.value) return;
  const opt = props.security?.ocr ?? {};
  stopOcr = renderSecureText(canvasRef.value, rawText.value, opt);
}

// ── 混淆模式（真字体加密）──
const obfChars = ref<ObfuscatedChar[]>([]);
/** ElText 根节点（两个 ElText 分支共用） */
const textRef = ref<{ $el?: HTMLElement } | null>(null);

/** 显式传入的混淆配置：对象形式优先于 security.obfuscate */
const explicitObfuscateOptions = computed<FontObfuscatorOptions>(() =>
  typeof props.obfuscate === "object"
    ? props.obfuscate
    : (props.security?.obfuscate ?? {}),
);

/**
 * 生成混淆字符（PUA 码位）。
 *
 * <p>真字体加密：DOM 里写 PUA 乱码，字形由 woff2 字体渲染。
 * 不需要光栅化、不需要量字号、不产生 base64 位图——字号/颜色/缩放/DPR
 * 全部由 CSS 与字体自然承接。</p>
 */
function rebuildObfuscate(): void {
  if (!obfuscateActive.value || !rawText.value) {
    obfChars.value = [];
    return;
  }
  const explicit = explicitObfuscateOptions.value;
  obfChars.value = buildObfuscatedChars(rawText.value, {
    baseCodepoint: explicit.baseCodepoint,
    fontFamily: explicit.fontFamily,
  });
  // 确保映射字体就绪：加载完成后浏览器自动以该字体重绘 PUA 文本
  void ensureObfuscationFont(explicit.fontFamily).catch(() => undefined);
}

/**
 * 混淆块的行内样式：字体族 + 可选字号/颜色。
 *
 * <p>字形由字体渲染，因此字号、颜色、缩放、暗色主题全部走 CSS 继承，
 * 不需要重建任何东西。</p>
 */
const obfStyle = computed<Record<string, string>>(() => {
  const explicit = explicitObfuscateOptions.value;
  const style: Record<string, string> = {
    // 注意：font-family 列表里不能出现 CSS 全局关键字 inherit（整条声明会被
    // 浏览器丢弃，导致 PUA 码位无人渲染变成方块），回退用通用族 sans-serif。
    fontFamily: `"${explicit.fontFamily || OBF_FONT_FAMILY}", sans-serif`,
  };
  if (explicit.fontSize && explicit.fontSize > 0) style.fontSize = `${explicit.fontSize}px`;
  if (explicit.color) style.color = explicit.color;
  return style;
});

// ── 逐句聚焦阅读 ──
/** 焦点模式是否生效：true / 配置对象都算开启，undefined / false 关闭 */
const focusActive = computed<boolean>(() => props.focus !== undefined && props.focus !== false);
/** 焦点配置对象（布尔形式等价于空对象） */
const focusOptions = computed<ReTextFocusOptions>(() =>
  typeof props.focus === "object" && props.focus !== null ? props.focus : {},
);
/** 键盘切换是否启用（默认启用） */
const keyboardEnabled = computed<boolean>(() => focusOptions.value.keyboard !== false);
/** 翻页控件是否渲染（默认关闭：阅读面只留正文与指示条） */
const focusControlsEnabled = computed<boolean>(() => focusOptions.value.controls === true);

/** 无障碍提示节点的 id（随机后缀，避免同页多实例撞车） */
const focusHintId = `re-text-focus-hint-${Math.random().toString(36).slice(2, 9)}`;

/**
 * 按句切分。
 *
 * <p>优先 {@code Intl.Segmenter}（中英文、省略号、引号都能正确断句），
 * 老浏览器回落到「标点后断句」。句首空白与段落换行只归并到相邻句子，
 * 不从原文删除；白色空段不单独成为焦点句。</p>
 */
function splitSentences(content: string): string[] {
  const text = content;
  const languages = [
    focusOptions.value.language,
    typeof document !== "undefined" ? document.documentElement.lang : undefined,
    "zh",
  ].filter((value): value is string => typeof value === "string" && value.trim().length > 0);
  const locale = languages[0] ?? "zh";
  const Segmenter = (
    Intl as unknown as {
      Segmenter?: new (
        locale: string,
        options: { granularity: "sentence" },
      ) => { segment: (input: string) => Iterable<{ segment: string }> };
    }
  ).Segmenter;
  const fragments = Segmenter
    ? Array.from(new Segmenter(locale, { granularity: "sentence" }).segment(text), (item) => item.segment)
    : text.split(/(?<=[。！？!?…；;])\s*/);
  const result: string[] = [];
  for (const fragment of fragments) {
    if (!fragment.trim()) {
      if (result.length) result[result.length - 1] += fragment;
      else if (fragment) result.push(fragment);
      continue;
    }
    if (/^\s+$/.test(fragment) && result.length) result[result.length - 1] += fragment;
    else result.push(fragment);
  }
  return result.filter((item) => item.trim().length > 0);
}

/** 实际渲染的句子列表：显式预分句优先，否则从 rawText 切分 */
const sentences = computed<string[]>(() => {
  const preset = focusOptions.value.sentences;
  if (preset && preset.length) return preset;
  return focusActive.value ? splitSentences(rawText.value) : [];
});

const maxSentenceIndex = computed<number>(() => Math.max(0, sentences.value.length - 1));

/** 内部索引：focusIndex 未受控时使用 */
const innerIndex = ref(0);

/** 实际聚焦的句子索引：受控值优先，并自动收敛到合法范围 */
const currentIndex = computed<number>(() => {
  const raw = props.focusIndex ?? innerIndex.value;
  const index = Number.isFinite(raw) ? Math.trunc(raw as number) : 0;
  return Math.min(Math.max(index, 0), maxSentenceIndex.value);
});

const barTop = ref(0);
const barHeight = ref(0);
const barStyle = computed<Record<string, string>>(() => ({
  transform: `translateY(${barTop.value}px)`,
  height: `${barHeight.value}px`,
  opacity: barHeight.value > 0 ? "1" : "0",
}));

/** 焦点参数落到 CSS 变量（数值，不含任何颜色） */
const focusVars = computed<Record<string, string>>(() => {
  const dim = focusOptions.value.dim;
  const blur = focusOptions.value.blur;
  return {
    "--re-text-dim": String(typeof dim === "number" ? dim : 0.25),
    "--re-text-blur": `${typeof blur === "number" ? blur : 1.2}px`,
  };
});
const noBlur = computed<boolean>(() => focusOptions.value.blur === 0);

/** 焦点分支的 el-text props：取消截断（读不全的聚焦没有意义） */
const focusTextProps = computed<Record<string, unknown>>(() => {
  const forwarded: Record<string, unknown> = { ...elTextProps.value };
  delete forwarded.truncated;
  delete forwarded.lineClamp;
  return forwarded;
});

/** 遮罩分支的 el-text props：与聚焦同理，截断会让揭示后的正文不完整 */
const spoilerTextProps = computed<Record<string, unknown>>(() => {
  const forwarded: Record<string, unknown> = { ...elTextProps.value };
  delete forwarded.truncated;
  delete forwarded.lineClamp;
  return forwarded;
});

/** 取 ElText 根元素（普通 / 混淆 / 焦点三个分支共用 textRef） */
function rootElement(): HTMLElement | null {
  const el = textRef.value?.$el;
  return el instanceof HTMLElement ? el : null;
}

// ── 截断：全文提示与展开 / 收起 ──
/** 是否已展开（展开后不再截断） */
const expanded = ref(false);
/** 当前是否处于截断约束下 */
const clippingActive = computed<boolean>(
  () => !expanded.value && (props.truncated === true || Boolean(props.lineClamp)),
);
/** 内容是否真的被裁掉（没超出就不该出现提示或展开入口） */
const overflowing = ref(false);
/** 展开入口是否显示：曾溢出过就一直保留，否则收起后按钮会消失 */
const moreVisible = computed<boolean>(() => props.expandable === true && (overflowing.value || expanded.value));
/** 截断且有溢出时把全文挂到原生 title */
const titleText = computed<string | undefined>(() =>
  props.tooltip === true && clippingActive.value && overflowing.value ? rawText.value : undefined,
);

/** 普通分支的 el-text props：展开后剥离截断，回到完整文本 */
const normalTextProps = computed<Record<string, unknown>>(() => {
  if (!expanded.value) return elTextProps.value;
  const forwarded: Record<string, unknown> = { ...elTextProps.value };
  delete forwarded.truncated;
  delete forwarded.lineClamp;
  return forwarded;
});

function measureOverflow(): void {
  const root = rootElement();
  if (!root || !clippingActive.value) {
    if (!expanded.value) overflowing.value = false;
    return;
  }
  overflowing.value =
    root.scrollHeight > root.clientHeight + 1 || root.scrollWidth > root.clientWidth + 1;
}

/**
 * 按当前句的真实折行几何定位指示条。
 *
 * <p>跨行句子取首行 top 与末行 bottom，才能把整段框住；坐标换算到根节点的
 * padding box（减 clientTop、加 scrollTop），根节点滚动时指示条跟随。</p>
 */
function measureBar(): void {
  const root = rootElement();
  if (!root || !focusActive.value || !sentences.value.length) return;
  const target = root.querySelector<HTMLElement>(`[data-re-sentence="${currentIndex.value}"]`);
  if (!target) return;
  const rects = target.getClientRects();
  if (!rects.length) return;
  const rootRect = root.getBoundingClientRect();
  const top = rects[0].top - rootRect.top - root.clientTop + root.scrollTop;
  const bottom = rects[rects.length - 1].bottom - rootRect.top - root.clientTop + root.scrollTop;
  barTop.value = top + 3;
  barHeight.value = Math.max(8, bottom - top - 6);
}

/** 聚焦到指定句子（自动裁剪越界值，受控时回写 v-model） */
function setFocus(index: number): void {
  const safe = Number.isFinite(index) ? Math.trunc(index) : 0;
  const next = Math.min(Math.max(safe, 0), maxSentenceIndex.value);
  if (next === currentIndex.value) return;
  if (props.focusIndex === undefined) innerIndex.value = next;
  emit("update:focusIndex", next);
  emit("focus-change", next);
  void nextTick(measureBar);
}

const nextSentence = (): void => setFocus(currentIndex.value + 1);
const prevSentence = (): void => setFocus(currentIndex.value - 1);

/** 方向键 / Home / End 换句；边界处不拦截，保留页面滚动 */
function onFocusKeydown(event: KeyboardEvent): void {
  if (!keyboardEnabled.value) return;
  if (event.key === "Home" || event.key === "End") {
    event.preventDefault();
    setFocus(event.key === "Home" ? 0 : maxSentenceIndex.value);
    return;
  }
  const step =
    event.key === "ArrowDown" || event.key === "ArrowRight"
      ? 1
      : event.key === "ArrowUp" || event.key === "ArrowLeft"
        ? -1
        : 0;
  const next = currentIndex.value + step;
  if (!step || next < 0 || next > maxSentenceIndex.value) return;
  event.preventDefault();
  setFocus(next);
}

// 折行动画依赖真实布局：根节点尺寸变化（窗口缩放 / 容器变宽）与字体加载完成后都要重算
let focusResizeObserver: ResizeObserver | undefined;
watch(textRef, () => {
  focusResizeObserver?.disconnect();
  focusResizeObserver = undefined;
  const root = rootElement();
  if (root && typeof ResizeObserver !== "undefined") {
    focusResizeObserver = new ResizeObserver(() => {
      measureBar();
      measureOverflow();
    });
    focusResizeObserver.observe(root);
  }
  void nextTick(measureBar);
  observeSpoiler();
  void nextTick(buildSpoiler);
  void nextTick(measureOverflow);
});
watch([sentences, currentIndex], () => {
  void nextTick(measureBar);
});
// 截断相关参数、正文或展开态变化后重新判定是否溢出
watch([rawText, () => props.truncated, () => props.lineClamp, expanded], () => {
  void nextTick(measureOverflow);
});
// 句子变少时把内部索引收回合法范围，避免文本回填后跳到越界位置
watch(maxSentenceIndex, (max) => {
  if (innerIndex.value > max) innerIndex.value = max;
});

onMounted(() => {
  void nextTick(measureBar);
  void nextTick(buildSpoiler);
  void nextTick(measureOverflow);
  if (typeof document !== "undefined" && document.fonts) {
    void document.fonts.ready.then(() => {
      measureBar();
      buildSpoiler();
      measureOverflow();
    }).catch(() => undefined);
  }
});

// ── 剧透遮罩（spoiler）──
/**
 * 遮罩由「正文行盒 + 颗粒噪声」组成：颗粒按 `getClientRects()` 的行盒铺开，
 * 点击后朝点击点外飞散并淡出，正文由 `color: transparent` 过渡回原色；
 * 「再次隐藏」重新播种颗粒并从外圈收回。
 *
 * 颗粒场刻意不放进 Vue 响应式（每帧数千对象，代理读写会掉帧），
 * 只用 ref 持有 canvas / body 元素与揭示状态，绘制全部走命令式 canvas。
 */
interface SpoilerParticle {
  /** 当前位置 */
  x: number;
  y: number;
  /** 归属坐标（行盒内的原始落点） */
  hx: number;
  hy: number;
  vx: number;
  vy: number;
  /** 当前不透明度 */
  a: number;
  /** 粒子边长 */
  r: number;
  /** 呼吸相位 */
  phase: number;
  /** 正在飞散 */
  out: boolean;
  /** 正在收回 */
  back: boolean;
}

/** 长文按面积算下来可能上万颗，取一个不影响观感的上限 */
const SPOILER_PARTICLE_LIMIT = 3200;

const spoilerBodyRef = ref<HTMLElement | null>(null);
const spoilerCanvasRef = ref<HTMLCanvasElement | null>(null);
/** ReButton 实例（根是 ElButton，焦点要经 $el 取真实 button） */
const spoilerHideRef = ref<{ $el?: HTMLElement } | null>(null);

/** 是否启用遮罩：true / 配置对象都算开启，undefined / false 关闭 */
const spoilerActive = computed<boolean>(() => props.spoiler !== undefined && props.spoiler !== false);
/** 遮罩配置对象（布尔形式等价于空对象） */
const spoilerOptions = computed<ReTextSpoilerOptions>(() =>
  typeof props.spoiler === "object" && props.spoiler !== null ? props.spoiler : {},
);

/** 内部揭示状态：spoilerRevealed 未受控时使用，并从 spoiler 初始配置播种 */
const innerRevealed = ref(spoilerOptions.value.revealed === true);
/** 用户是否手动改过揭示状态：没改过时仍跟随 spoiler.revealed，改过以后由交互说了算 */
let revealedTouched = false;
/** 实际揭示状态：受控值优先 */
const revealed = computed<boolean>(() => props.spoilerRevealed ?? innerRevealed.value);

const spoilerHint = computed<string>(
  () => spoilerOptions.value.revealHint || "敏感内容，点击揭示",
);
const spoilerHideLabel = computed<string>(() => spoilerOptions.value.hideLabel || "再次隐藏");
/** 是否渲染「再次隐藏」按钮（默认渲染，宿主管控时可用 v-model 自己放按钮） */
const showHideButton = computed<boolean>(() => spoilerOptions.value.hideButton !== false);
const spoilerSelectable = computed<boolean>(() => spoilerOptions.value.selectable !== false);
/** 遮罩形态：blur / block 走纯 CSS，不播种颗粒、不起 rAF */
const spoilerBlurMode = computed<boolean>(() => spoilerOptions.value.mode === "blur");
const spoilerBlockMode = computed<boolean>(() => spoilerOptions.value.mode === "block");
const spoilerCssMode = computed<boolean>(() => spoilerBlurMode.value || spoilerBlockMode.value);
const spoilerVars = computed<Record<string, string>>(() => {
  const vars: Record<string, string> = {
    "--re-text-sp-blur": `${typeof spoilerOptions.value.blurRadius === "number" ? spoilerOptions.value.blurRadius : 6}px`,
  };
  if (spoilerOptions.value.tone) vars["--re-text-sp-block"] = spoilerOptions.value.tone;
  return vars;
});
const spoilerStatusId = `re-text-spoiler-status-${Math.random().toString(36).slice(2, 9)}`;
const spoilerStatusText = computed<string>(() =>
  revealed.value ? "敏感内容已揭示" : spoilerHint.value,
);

// 命令式绘制状态（非响应式）
let spoilerCtx: CanvasRenderingContext2D | null = null;
let spoilerInkCache = "";
let spoilerParticles: SpoilerParticle[] = [];
let spoilerDpr = 1;
let spoilerWidth = 0;
let spoilerHeight = 0;
let spoilerRaf = 0;
let spoilerOnScreen = true;
/** 最近一次揭示的点击点（键盘触发时为 null，飞散中心取遮罩中心） */
let spoilerOrigin: { x: number; y: number } | null = null;
let spoilerResizeObserver: ResizeObserver | undefined;
let spoilerResizeTimer: ReturnType<typeof setTimeout> | undefined;
let spoilerIntersectionObserver: IntersectionObserver | undefined;
let spoilerRestoreFocus = false;

const prefersReducedMotion = (): boolean =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

/** 正文行盒（相对遮罩根节点），一行一个矩形 */
function spoilerBoxes(): Array<{ x: number; y: number; w: number; h: number }> {
  const root = rootElement();
  const body = spoilerBodyRef.value;
  if (!root || !body) return [];
  const rootRect = root.getBoundingClientRect();
  return Array.from(body.getClientRects())
    .map((rect) => ({
      x: rect.left - rootRect.left,
      y: rect.top - rootRect.top,
      w: rect.width,
      h: rect.height,
    }))
    .filter((box) => box.w > 0 && box.h > 0);
}

/** 同步 canvas 像素尺寸（DPR 上限 2，避免 4K 屏上像素过多） */
function sizeSpoilerCanvas(): boolean {
  const canvas = spoilerCanvasRef.value;
  const root = rootElement();
  if (!canvas || !root) return false;
  const width = Math.max(1, Math.round(root.clientWidth));
  const height = Math.max(1, Math.round(root.clientHeight));
  if (width <= 1 || height <= 1) return false;
  spoilerWidth = width;
  spoilerHeight = height;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const pixelWidth = Math.round(width * dpr);
  const pixelHeight = Math.round(height * dpr);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    spoilerCtx = null;
    spoilerInkCache = "";
  }
  spoilerDpr = dpr;
  return true;
}

/** canvas 上下文缓存：同一块 canvas 只取一次，避免每帧调用 getContext */
function spoilerContext(): CanvasRenderingContext2D | null {
  const canvas = spoilerCanvasRef.value;
  if (!canvas) {
    spoilerCtx = null;
    spoilerInkCache = "";
    return null;
  }
  spoilerCtx ??= canvas.getContext("2d");
  return spoilerCtx;
}

/**
 * 颗粒颜色：显式配置优先。
 *
 * <p>显式值若是 CSS 变量或颜色函数，canvas 能直接识别的原样返回；不能识别的
 * `var(...)` 不写入 `fillStyle`（会静默保持旧色），回落到 canvas 自身的
 * `--text-secondary` 计算色。默认色按主题缓存，主题变化或尺寸重建时失效。</p>
 */
function spoilerInk(): string {
  const canvas = spoilerCanvasRef.value;
  const explicit = spoilerOptions.value.color;
  if (explicit) {
    if (!explicit.trim().startsWith("var(")) return explicit;
    if (!canvas || typeof window === "undefined") return explicit;
    const resolved = window.getComputedStyle(canvas).getPropertyValue(explicit.slice(4, -1).trim());
    return resolved.trim() || window.getComputedStyle(canvas).color || "currentColor";
  }
  if (!canvas || typeof window === "undefined") return "currentColor";
  if (!spoilerInkCache) spoilerInkCache = window.getComputedStyle(canvas).color || "currentColor";
  return spoilerInkCache;
}

function cancelSpoilerLoop(): void {
  if (!spoilerRaf) return;
  cancelAnimationFrame(spoilerRaf);
  spoilerRaf = 0;
}

function clearSpoilerCanvas(): void {
  const ctx = spoilerContext();
  const canvas = spoilerCanvasRef.value;
  if (!ctx || !canvas) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

/** 一帧：呼吸（静止）→ 收回 → 飞散，末尾按需续帧 */
function spoilerTick(now: number): void {
  spoilerRaf = 0;
  const ctx = spoilerContext();
  if (!ctx) return;
  const reduced = prefersReducedMotion();
  ctx.setTransform(spoilerDpr, 0, 0, spoilerDpr, 0, 0);
  ctx.clearRect(0, 0, spoilerWidth, spoilerHeight);
  if (!spoilerParticles.length) return;
  ctx.fillStyle = spoilerInk();
  let alive = 0;
  for (const particle of spoilerParticles) {
    if (particle.out) {
      particle.x += particle.vx;
      particle.y += particle.vy;
      particle.vx *= 0.94;
      particle.vy *= 0.94;
      particle.a -= 0.03;
    } else if (particle.back) {
      particle.x += (particle.hx - particle.x) * 0.14;
      particle.y += (particle.hy - particle.y) * 0.14;
      if (Math.abs(particle.hx - particle.x) < 0.4 && Math.abs(particle.hy - particle.y) < 0.4) {
        particle.x = particle.hx;
        particle.y = particle.hy;
        particle.back = false;
      }
    } else if (!reduced) {
      // 静止态轻微呼吸，避免遮罩看起来像一张贴图
      particle.x = particle.hx + Math.sin(now / 300 + particle.phase) * 0.7;
      particle.y = particle.hy + Math.cos(now / 260 + particle.phase) * 0.7;
      particle.a = 0.36 + 0.64 * Math.abs(Math.sin(now / 420 + particle.phase));
    }
    if (particle.a <= 0) continue;
    alive += 1;
    ctx.globalAlpha = Math.min(1, particle.a);
    ctx.fillRect(particle.x, particle.y, particle.r, particle.r);
  }
  ctx.globalAlpha = 1;
  spoilerParticles = spoilerParticles.filter((particle) => !particle.out || particle.a > 0);
  if (alive > 0 && spoilerOnScreen && !reduced) spoilerRaf = requestAnimationFrame(spoilerTick);
}

function ensureSpoilerLoop(): void {
  if (spoilerRaf || !spoilerOnScreen || prefersReducedMotion()) return;
  spoilerRaf = requestAnimationFrame(spoilerTick);
}

/** 按行盒铺满颗粒（揭示态不铺，只清屏） */
function seedSpoilerParticles(): void {
  cancelSpoilerLoop();
  spoilerParticles = [];
  if (!spoilerActive.value || revealed.value || !sizeSpoilerCanvas()) {
    clearSpoilerCanvas();
    return;
  }
  const boxes = spoilerBoxes();
  const totalArea = boxes.reduce((sum, box) => sum + box.w * box.h, 0);
  if (!boxes.length || totalArea <= 0) {
    clearSpoilerCanvas();
    return;
  }
  const density = Math.max(1, spoilerOptions.value.density ?? 6);
  const maxSize = Math.max(0.6, spoilerOptions.value.size ?? 1.6);
  for (const box of boxes) {
    const area = box.w * box.h;
    // 上限按面积比例分摊：长文前几行不能把配额吃光，否则后面行没有颗粒、正文轮廓仍可见
    const quota = (SPOILER_PARTICLE_LIMIT * area) / totalArea;
    const count = Math.max(1, Math.min(Math.round(area / density), Math.floor(quota)));
    for (let i = 0; i < count; i += 1) {
      const x = box.x + Math.random() * box.w;
      const y = box.y + Math.random() * box.h;
      spoilerParticles.push({
        x,
        y,
        hx: x,
        hy: y,
        vx: 0,
        vy: 0,
        a: 0.36 + 0.64 * Math.random(),
        r: 0.6 + Math.random() * Math.max(0.2, maxSize - 0.6),
        phase: Math.random() * Math.PI * 2,
        out: false,
        back: false,
      });
    }
  }
  if (prefersReducedMotion()) {
    spoilerTick(performance.now());
    return;
  }
  ensureSpoilerLoop();
}

/** 揭示：颗粒朝点击点外飞散并淡出；减少动态偏好下直接清空 */
function burstSpoiler(): void {
  const reduced = prefersReducedMotion();
  const cx = spoilerOrigin?.x ?? spoilerWidth / 2;
  const cy = spoilerOrigin?.y ?? spoilerHeight / 2;
  if (reduced) {
    cancelSpoilerLoop();
    spoilerParticles = [];
    clearSpoilerCanvas();
    return;
  }
  for (const particle of spoilerParticles) {
    const dx = particle.x - cx;
    const dy = particle.y - cy;
    const distance = Math.max(6, Math.hypot(dx, dy));
    particle.out = true;
    particle.vx = (dx / distance) * (1.6 + Math.random() * 2.4);
    particle.vy = (dy / distance) * (1.6 + Math.random() * 2.4) - 0.6;
  }
  ensureSpoilerLoop();
}

/** 再次隐藏：重新播种并从外圈收回 */
function reseedSpoiler(): void {
  seedSpoilerParticles();
  if (prefersReducedMotion() || !spoilerParticles.length) return;
  const radius = Math.max(spoilerWidth, spoilerHeight) * 0.28;
  for (const particle of spoilerParticles) {
    const angle = Math.random() * Math.PI * 2;
    particle.x = particle.hx + Math.cos(angle) * radius;
    particle.y = particle.hy + Math.sin(angle) * radius;
    particle.back = true;
  }
  ensureSpoilerLoop();
}

/** 建/重建遮罩：分支切换、正文变化、尺寸变化都走这里 */
function buildSpoiler(): void {
  if (!spoilerActive.value || !rawText.value) {
    stopSpoiler();
    return;
  }
  // blur / block 形态是纯 CSS，不播种颗粒、不占 rAF
  if (spoilerCssMode.value) {
    cancelSpoilerLoop();
    spoilerParticles = [];
    clearSpoilerCanvas();
    return;
  }
  if (!sizeSpoilerCanvas()) return;
  if (revealed.value) {
    cancelSpoilerLoop();
    spoilerParticles = [];
    clearSpoilerCanvas();
  } else {
    seedSpoilerParticles();
  }
}

function stopSpoiler(): void {
  cancelSpoilerLoop();
  spoilerParticles = [];
  if (spoilerResizeTimer) {
    clearTimeout(spoilerResizeTimer);
    spoilerResizeTimer = undefined;
  }
  spoilerResizeObserver?.disconnect();
  spoilerResizeObserver = undefined;
  spoilerIntersectionObserver?.disconnect();
  spoilerIntersectionObserver = undefined;
  clearSpoilerCanvas();
}

/** 根节点尺寸变化（换行、容器变宽）与离开视口时停帧 */
function observeSpoiler(): void {
  spoilerResizeObserver?.disconnect();
  spoilerResizeObserver = undefined;
  spoilerIntersectionObserver?.disconnect();
  spoilerIntersectionObserver = undefined;
  const root = rootElement();
  if (!root || !spoilerActive.value) return;
  if (typeof ResizeObserver !== "undefined") {
    // 拖窗口时 RO 会连发几十次，整场重播种会抖动；等布局稳定再铺
    spoilerResizeObserver = new ResizeObserver(() => {
      if (spoilerResizeTimer) clearTimeout(spoilerResizeTimer);
      spoilerResizeTimer = setTimeout(() => {
        spoilerResizeTimer = undefined;
        buildSpoiler();
      }, 120);
    });
    spoilerResizeObserver.observe(root);
  }
  if (typeof IntersectionObserver !== "undefined") {
    spoilerOnScreen = true;
    spoilerIntersectionObserver = new IntersectionObserver((entries) => {
      const onScreen = entries[0]?.isIntersecting ?? true;
      if (onScreen === spoilerOnScreen) return;
      spoilerOnScreen = onScreen;
      if (onScreen) ensureSpoilerLoop();
      else cancelSpoilerLoop();
    });
    spoilerIntersectionObserver.observe(root);
  }
}

/** 撰写揭示状态：受控时只回写 v-model，实际渲染由 revealed 计算属性驱动 */
function setRevealed(next: boolean): void {
  if (!spoilerActive.value || next === revealed.value) return;
  revealedTouched = true;
  if (props.spoilerRevealed === undefined) innerRevealed.value = next;
  emit("update:spoilerRevealed", next);
  emit("spoiler-change", next);
}

function revealSpoiler(event?: MouseEvent): void {
  if (revealed.value) return;
  const root = rootElement();
  if (root && event) {
    const rect = root.getBoundingClientRect();
    spoilerOrigin = { x: event.clientX - rect.left, y: event.clientY - rect.top };
  } else {
    spoilerOrigin = null;
  }
  setRevealed(true);
}

function hideSpoiler(restoreFocus = false): void {
  if (restoreFocus) spoilerRestoreFocus = true;
  setRevealed(false);
}

/** 键盘触发的隐藏：把焦点还给遮罩正文，避免焦点掉到 body */
function restoreSpoilerFocus(): void {
  if (!spoilerRestoreFocus) return;
  spoilerRestoreFocus = false;
  void nextTick(() => spoilerBodyRef.value?.focus());
}

function onSpoilerHideClick(event: MouseEvent): void {
  // detail=0 表示键盘激活（Enter / Space），鼠标点击不抢焦点
  hideSpoiler(event.detail === 0);
}

function onSpoilerClick(event: MouseEvent): void {
  if (revealed.value) return;
  revealSpoiler(event);
}

/** 「再次隐藏」按钮的真实 button（ReButton 根是 ElButton，需经 $el 取） */
function hideButtonElement(): HTMLElement | null {
  const el = spoilerHideRef.value?.$el;
  return el instanceof HTMLElement ? el : null;
}

/** 回车 / 空格揭示；揭示后把焦点交给「再次隐藏」，键盘用户不会掉到 body */
function onSpoilerKeydown(event: KeyboardEvent): void {
  if (revealed.value) return;
  if (event.key !== "Enter" && event.key !== " " && event.key !== "Spacebar") return;
  event.preventDefault();
  revealSpoiler();
  if (showHideButton.value) {
    void nextTick(() => hideButtonElement()?.focus());
  }
}

// 揭示 / 隐藏的颗粒动画统一由状态驱动，受控与自管两条路径表现一致
watch(revealed, (value) => {
  if (!spoilerActive.value) return;
  if (value) burstSpoiler();
  else {
    reseedSpoiler();
    restoreSpoilerFocus();
  }
  spoilerOrigin = null;
});
watch(
  () => [
    spoilerOptions.value.density,
    spoilerOptions.value.size,
    spoilerOptions.value.color,
    spoilerOptions.value.revealed,
  ],
  () => {
    if (!spoilerActive.value) return;
    // 未被用户改过时，spoiler.revealed 仍是「初始值」；改过以后以交互状态为准
    if (!revealedTouched && props.spoilerRevealed === undefined) {
      innerRevealed.value = spoilerOptions.value.revealed === true;
    }
    if (revealed.value) return;
    void nextTick(buildSpoiler);
  },
);

// 三种渲染模式互斥：命中冲突时只告警不阻断，按 ocr > focus > spoiler > obfuscate 降级
let focusConflictWarned = false;
watch(
  [focusActive, spoilerActive, ocrActive, obfuscateActive],
  () => {
    if (!import.meta.env.DEV || focusConflictWarned) return;
    const enabled: string[] = [];
    if (ocrActive.value) enabled.push("ocr");
    if (focusActive.value) enabled.push("focus");
    if (spoilerActive.value) enabled.push("spoiler");
    if (obfuscateActive.value) enabled.push("obfuscate");
    if (enabled.length < 2) return;
    focusConflictWarned = true;
    console.warn(
      `[ReText] ${enabled.join(" / ")} 互斥，已按 ocr > focus > spoiler > obfuscate 的优先级降级渲染。`,
    );
  },
  { immediate: true },
);

// 监听变化（含全局开关变化：配置热重载后 ReText 自动跟随）
watch(
  [rawText, ocrActive, obfuscateActive, () => props.security, () => props.obfuscate],
  () => {
    startOcr();
    rebuildObfuscate();
    void nextTick(buildSpoiler);
  },
  { immediate: true },
);
watch(canvasRef, () => {
  startOcr();
});

onBeforeUnmount(() => {
  stopOcr?.();
  focusResizeObserver?.disconnect();
  stopSpoiler();
  obfChars.value = [];
});

defineExpose({ setFocus, nextSentence, prevSentence, reveal: revealSpoiler, hide: hideSpoiler });
</script>

<template>
  <!-- OCR 模式：canvas 防识别 -->
  <canvas
    v-if="ocrActive && rawText"
    ref="canvasRef"
    class="re-text__canvas"
    :aria-label="text"
  />

  <!-- 聚焦阅读模式：逐句 span + 绝对定位指示条（分句来自 rawText，不走 slot 结构） -->
  <ElText
    v-else-if="focusActive && sentences.length"
    ref="textRef"
    v-bind="focusTextProps"
    :style="focusVars"
    class="re-text re-text--focus"
    :class="{ 're-text--no-blur': noBlur }"
    role="group"
    :tabindex="keyboardEnabled ? 0 : undefined"
    :aria-describedby="keyboardEnabled ? focusHintId : undefined"
    @keydown="onFocusKeydown"
  >
    <span class="re-text__bar" aria-hidden="true" :style="barStyle" />
    <span
      v-for="(sentence, i) in sentences"
      :key="i"
      class="re-text__sentence"
      :class="{ 'is-on': i === currentIndex }"
      :data-re-sentence="i"
      @pointerenter="setFocus(i)"
    >{{ sentence }}</span>
    <span v-if="keyboardEnabled" :id="focusHintId" class="re-text__hint">
      逐句聚焦，使用上下方向键切换
    </span>
    <div v-if="focusControlsEnabled && sentences.length > 1" class="re-text__focus-nav">
      <ReButton link size="small" :disabled="currentIndex === 0" @click.stop="prevSentence">上一句</ReButton>
      <span class="re-text__focus-count">{{ currentIndex + 1 }} / {{ sentences.length }}</span>
      <ReButton link size="small" :disabled="currentIndex >= maxSentenceIndex" @click.stop="nextSentence">下一句</ReButton>
    </div>
  </ElText>

  <!-- 剧透遮罩：正文透明占位 + canvas 颗粒噪声，点击 / 回车揭示 -->
  <ElText
    v-else-if="spoilerActive && rawText"
    ref="textRef"
    v-bind="spoilerTextProps"
    :style="spoilerVars"
    class="re-text re-text--spoiler"
    :class="{
      'is-revealed': revealed,
      'is-unselectable': !spoilerSelectable && !revealed,
      'is-blur': spoilerBlurMode,
      'is-block': spoilerBlockMode,
    }"
  >
    <span
      ref="spoilerBodyRef"
      class="re-text__sp-body"
      :role="revealed ? undefined : 'button'"
      :tabindex="revealed ? undefined : 0"
      :aria-label="revealed ? undefined : spoilerHint"
      :aria-expanded="revealed ? 'true' : undefined"
      :title="revealed ? undefined : spoilerHint"
      @click="onSpoilerClick"
      @keydown="onSpoilerKeydown"
    >{{ rawText }}</span>
    <ReButton
      v-if="showHideButton && revealed"
      ref="spoilerHideRef"
      layout="el"
      size="small"
      class="re-text__sp-hide"
      @click="onSpoilerHideClick"
    >{{ spoilerHideLabel }}</ReButton>
    <span :id="spoilerStatusId" class="re-text__sp-status" role="status" aria-live="polite">
      {{ spoilerStatusText }}
    </span>
    <canvas v-if="!spoilerCssMode" ref="spoilerCanvasRef" class="re-text__sp-canvas" aria-hidden="true" />
  </ElText>

  <!-- 混淆模式：PUA 乱码文本 + 字体加密渲染 -->
  <ElText
    v-else-if="obfuscateActive && obfChars.length"
    ref="textRef"
    v-bind="elTextProps"
    class="re-text re-text--obf"
    :style="obfStyle"
  >
    <span
      v-for="(c, i) in obfChars"
      :key="i"
      class="re-text__char"
    >{{ c.pua }}</span>
  </ElText>

  <!-- 普通模式：el-text 原生 props 全量透传（elTextProps 自动跟随 TextProps 扩展） -->
  <ElText
    v-else
    ref="textRef"
    v-bind="normalTextProps"
    class="re-text"
    :title="titleText"
  >
    <!-- text 与默认插槽二选一：显式 text 优先（与 focus / spoiler / obfuscate 分支同口径），
         否则插槽优先，保持既有调用方按插槽传内容的写法不变 -->
    <template v-if="text !== ''">{{ rawText }}</template>
    <slot v-else>{{ text }}</slot>
    <ReButton
      v-if="moreVisible"
      link
      size="small"
      class="re-text__more"
      @click.stop="expanded = !expanded"
    >{{ expanded ? collapseLabel : expandLabel }}</ReButton>
  </ElText>
</template>

<style scoped>
.re-text__canvas {
  display: inline-block;
  max-width: 100%;
  vertical-align: middle;
}
.re-text__char {
  display: inline;
  white-space: pre;
  user-select: text;
}
/* 字体加密：整块套用映射字体，字形由 woff2 提供（回退通用族，不能用 inherit） */
.re-text--obf {
  font-family: "ReObfFont", sans-serif;
}
/* 主题层存在 * { font-family: var(--font-family-base) } 通配规则：直接命中每个字符 span，
   压过从根节点继承的映射字体，PUA 码位会落回普通字体渲染成方块。
   这里用更高优先级把字符 span 拉回根节点的映射字体（单独的 inherit 关键字合法）。 */
.re-text--obf .re-text__char {
  font-family: inherit;
}

/* ── 逐句聚焦阅读 ── */
/* ElText 默认 tag 是 span（内联），这里靠 display:block 变成块级阅读面，
   既不用改 tag 破坏调用方语义，也让指示条的定位包含块稳定（不被行内盒子碎片化）。 */
.re-text--focus {
  position: relative;
  display: block;
  margin: 0;
  padding-left: 1em;
  text-align: start;
  white-space: normal;
  word-break: normal;
  overflow-wrap: break-word;
  outline: none;
}
.re-text--focus:focus-visible {
  border-radius: var(--radius-md, 8px);
  box-shadow: var(--focus-ring);
}
.re-text--focus .re-text__sentence {
  opacity: var(--re-text-dim, 0.25);
  filter: blur(var(--re-text-blur, 1.2px));
  transition:
    opacity 0.45s var(--ease-out, cubic-bezier(0.2, 0.8, 0.2, 1)),
    filter 0.45s var(--ease-out, cubic-bezier(0.2, 0.8, 0.2, 1));
}
.re-text--focus .re-text__sentence.is-on {
  opacity: 1;
  filter: none;
}
.re-text--no-blur .re-text__sentence {
  filter: none;
}
.re-text__bar {
  position: absolute;
  left: 0;
  top: 0;
  width: 4px;
  border-radius: 4px;
  background: var(--brand-500);
  pointer-events: none;
  transition:
    transform 0.55s cubic-bezier(0.34, 1.45, 0.64, 1),
    height 0.55s cubic-bezier(0.34, 1.45, 0.64, 1),
    opacity 0.3s var(--ease-out, cubic-bezier(0.2, 0.8, 0.2, 1));
}
.re-text__hint {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  border: 0;
  overflow: hidden;
  white-space: nowrap;
  clip-path: inset(50%);
}
/* 翻页控件：只在 host 显式开启 controls 时出现，不参与逐句的模糊/降透明 */
.re-text__focus-nav {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  font-size: 12px;
  line-height: 1.4;
}
.re-text__focus-count {
  min-width: 3.2em;
  color: var(--text-tertiary, var(--text-secondary));
  font-variant-numeric: tabular-nums;
  text-align: center;
}
/* ── 剧透遮罩 ── */
/* 整段遮挡需要一个完整盒：行内根节点会按行碎裂，绝对定位的 canvas 就框不住全部行盒。 */
.re-text--spoiler {
  position: relative;
  display: inline-block;
  max-width: 100%;
}
/* 隐藏态正文透明但仍占位（布局不动），揭示时只过渡颜色 */
.re-text__sp-body {
  color: transparent;
  cursor: pointer;
  border-radius: var(--radius-sm, 6px);
  outline: none;
  -webkit-tap-highlight-color: transparent;
  transition: color 0.5s var(--ease-out, cubic-bezier(0.4, 0, 0.2, 1)) 0.06s;
}
.re-text--spoiler.is-revealed .re-text__sp-body {
  color: inherit;
  cursor: text;
}
.re-text__sp-body:focus-visible {
  box-shadow: var(--focus-ring);
}
/* 颗粒层只负责视觉，颜色取 --text-secondary（暗色自动跟随） */
.re-text__sp-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  color: var(--text-secondary, currentColor);
  pointer-events: none;
}
.re-text__sp-hide {
  margin-left: 8px;
  vertical-align: middle;
}
/* 截断后的展开入口：跟在正文行尾，不额外占一整行 */
.re-text__more {
  margin-left: 6px;
  vertical-align: baseline;
}
/* 隐藏态默认不可选中，避免拖选露出透明正文轮廓 */
.re-text--spoiler.is-unselectable .re-text__sp-body {
  user-select: none;
}
/* blur 形态：正文保持颜色但糊掉（不跑 canvas，长文/多实例更省），揭示时去模糊 */
.re-text--spoiler.is-blur .re-text__sp-body {
  color: inherit;
  filter: blur(var(--re-text-sp-blur, 6px));
  transition:
    filter 0.45s var(--ease-out, cubic-bezier(0.4, 0, 0.2, 1)),
    color 0.5s var(--ease-out, cubic-bezier(0.4, 0, 0.2, 1));
}
.re-text--spoiler.is-blur.is-revealed .re-text__sp-body {
  filter: none;
}
/* block 形态：纯色遮盖条（传统涂黑观感），揭示时底色淡出、正文恢复 */
.re-text--spoiler.is-block .re-text__sp-body {
  color: transparent;
  border-radius: 3px;
  background: var(
    --re-text-sp-block,
    color-mix(in srgb, var(--text-tertiary, currentColor) 78%, transparent)
  );
  transition:
    background-color 0.4s var(--ease-out, cubic-bezier(0.4, 0, 0.2, 1)),
    color 0.4s var(--ease-out, cubic-bezier(0.4, 0, 0.2, 1));
}
.re-text--spoiler.is-block.is-revealed .re-text__sp-body {
  background: transparent;
  color: inherit;
}
/* 揭示状态播报（读屏专用，不占布局） */
.re-text__sp-status {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  border: 0;
  overflow: hidden;
  white-space: nowrap;
  clip-path: inset(50%);
}

@media (prefers-reduced-motion: reduce) {
  .re-text__bar,
  .re-text__sentence,
  .re-text__sp-body,
  .re-text__sp-hide {
    transition: none;
  }
}
</style>
