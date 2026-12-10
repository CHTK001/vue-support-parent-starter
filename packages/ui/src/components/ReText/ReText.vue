<script setup lang="ts">
/**
 * ReText —— 文本组件
 *
 * 继承 el-text 全部 props（type/size/truncated/lineClamp/tag），
 * 新增 ocr / obfuscate 两项防抓取能力，以及 focus 逐句聚焦阅读。
 *
 * 用法：
 *   <ReText type="primary" :ocr="true">保密文本</ReText>
 *   <ReText :obfuscate="{ fontSize: 16 }">动态字体混淆</ReText>
 *   <ReText :text="article" :focus="{ dim: 0.3 }" />
 *
 * 模式优先级：ocr > focus > obfuscate > 普通。三者共用同一份 rawText
 * （字符串），互不叠加；focus 与 truncated / lineClamp 天然互斥。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useSlots, watch } from "vue";
import { ElText } from "element-plus";
import type { TextProps } from "element-plus";
import { getConfig } from "@repo/config";
import { renderSecureText } from "@repo/core";
import { buildObfuscatedChars, deobfuscateDynamic, ensureObfuscationFont, OBF_FONT_FAMILY } from "@repo/core";
import type { FontObfuscatorOptions, ObfuscatedChar } from "@repo/core";
import type { ReTextFocusOptions, ReTextSecurityOptions } from "./types";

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
    }
  >(),
  {
    text: "",
    ocr: undefined,
    obfuscate: undefined,
    security: () => ({}),
    focus: undefined,
    focusIndex: undefined,
  },
);

const emit = defineEmits<{
  (e: "update:focusIndex", index: number): void;
  (e: "focus-change", index: number): void;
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
  return forwarded;
});

const slots = useSlots();

/** 实际是否启用 OCR：显式传参优先，否则跟随全局开关 */
const ocrActive = computed<boolean>(() => props.ocr ?? globalOcrEnabled());
/** 实际是否启用混淆：显式传参优先，否则跟随全局开关 */
const obfuscateActive = computed<boolean>(() =>
  props.obfuscate !== undefined
    ? props.obfuscate !== false
    : globalObfuscateEnabled(),
);

/** 实际要展示的文本（props.text 或默认插槽文本） */
const rawText = computed<string>(() => {
  if (props.text !== "") return props.text;
  const slot = slots.default?.();
  if (!slot) return "";
  return slot
    .map((node) => {
      if (typeof node.children === "string") return node.children;
      if (Array.isArray(node.children)) {
        return node.children
          .map((c) => (typeof c === "string" ? c : (c as { children?: string })?.children ?? ""))
          .join("");
      }
      return "";
    })
    .join("");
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

/** 无障碍提示节点的 id（随机后缀，避免同页多实例撞车） */
const focusHintId = `re-text-focus-hint-${Math.random().toString(36).slice(2, 9)}`;

/**
 * 按句切分。
 *
 * <p>优先 {@code Intl.Segmenter}（中英文、省略号、引号都能正确断句），
 * 老浏览器回落到「标点后断句」。</p>
 */
function splitSentences(content: string): string[] {
  const text = content.trim();
  if (!text) return [];
  const Segmenter = (
    Intl as unknown as {
      Segmenter?: new (
        locale: string,
        options: { granularity: "sentence" },
      ) => { segment: (input: string) => Iterable<{ segment: string }> };
    }
  ).Segmenter;
  if (Segmenter) {
    const segments = new Segmenter("zh", { granularity: "sentence" }).segment(text);
    return Array.from(segments, (item) => item.segment).filter((item) => item.trim().length > 0);
  }
  return text.split(/(?<=[。！？!?…；;])\s*/).filter((item) => item.trim().length > 0);
}

/** 实际渲染的句子列表：显式预分句优先，否则从 rawText 切分 */
const sentences = computed<string[]>(() => {
  const preset = focusOptions.value.sentences;
  if (preset && preset.length) return preset.filter((item) => item.trim().length > 0);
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

/** 取 ElText 根元素（普通 / 混淆 / 焦点三个分支共用 textRef） */
function rootElement(): HTMLElement | null {
  const el = textRef.value?.$el;
  return el instanceof HTMLElement ? el : null;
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
    focusResizeObserver = new ResizeObserver(() => measureBar());
    focusResizeObserver.observe(root);
  }
  void nextTick(measureBar);
});
watch([sentences, currentIndex], () => {
  void nextTick(measureBar);
});
// 句子变少时把内部索引收回合法范围，避免文本回填后跳到越界位置
watch(maxSentenceIndex, (max) => {
  if (innerIndex.value > max) innerIndex.value = max;
});

onMounted(() => {
  void nextTick(measureBar);
  if (typeof document !== "undefined" && document.fonts) {
    void document.fonts.ready.then(() => measureBar()).catch(() => undefined);
  }
});

// 三种渲染模式互斥：命中冲突时只告警不阻断，按 ocr > focus > obfuscate 降级
let focusConflictWarned = false;
watch(
  [focusActive, ocrActive, obfuscateActive],
  () => {
    if (!import.meta.env.DEV || focusConflictWarned) return;
    if (focusActive.value && (ocrActive.value || obfuscateActive.value)) {
      focusConflictWarned = true;
      console.warn(
        "[ReText] focus 与 ocr/obfuscate 互斥，已按 ocr > focus > obfuscate 的优先级降级渲染。",
      );
    }
  },
  { immediate: true },
);

// 监听变化（含全局开关变化：配置热重载后 ReText 自动跟随）
watch(
  [rawText, ocrActive, obfuscateActive, () => props.security, () => props.obfuscate],
  () => {
    startOcr();
    rebuildObfuscate();
  },
  { immediate: true },
);
watch(canvasRef, () => {
  startOcr();
});

onBeforeUnmount(() => {
  stopOcr?.();
  focusResizeObserver?.disconnect();
  obfChars.value = [];
});

defineExpose({ setFocus, nextSentence, prevSentence });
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
    v-bind="elTextProps"
    class="re-text"
  >
    <slot>{{ text }}</slot>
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
@media (prefers-reduced-motion: reduce) {
  .re-text__bar,
  .re-text__sentence {
    transition: none;
  }
}
</style>
