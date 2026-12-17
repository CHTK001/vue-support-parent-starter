/**
 * ReText 类型定义
 */
import type { OcrNoiseOptions } from "@repo/core";
import type { FontObfuscatorOptions } from "@repo/core";

/** ReText 扩展能力配置 */
export interface ReTextSecurityOptions {
  /** 防 OCR 配置 */
  ocr?: OcrNoiseOptions;
  /** 动态字体混淆配置 */
  obfuscate?: FontObfuscatorOptions;
}

/**
 * 剧透遮罩配置（spoiler）
 *
 * <p>按正文行的行盒铺满颗粒噪声，点击或回车后颗粒飞散、正文显现。
 * 它只挡住「无意扫到」，不防抓取：文本始终在 DOM 里且可被选中，
 * 需要真正防抓取请用 ocr / obfuscate。</p>
 *
 * <p>与 ocr / focus / obfuscate 互斥，同时开启时按
 * ocr &gt; focus &gt; spoiler &gt; obfuscate 的优先级降级。</p>
 */
export interface ReTextSpoilerOptions {
  /** 初始是否已揭示，默认 false（隐藏） */
  revealed?: boolean;
  /**
   * 遮罩形态，默认 `dots`。
   *
   * <p>`dots` = 颗粒噪声（canvas，逐帧呼吸，动效最好）；
   * `blur` = 纯 CSS 模糊正文（不跑 canvas，适合长文、多实例与低端设备），
   * 隐藏态仍能看到字块轮廓但读不出内容；
   * `block` = 纯色遮盖条（最轻，像传统涂黑，揭示时背景淡出）。</p>
   */
  mode?: "dots" | "blur" | "block";
  /** `blur` 模式的模糊半径（px），默认 6 */
  blurRadius?: number;
  /** 是否渲染「再次隐藏」按钮，默认 true */
  hideButton?: boolean;
  /** 「再次隐藏」按钮文案，默认「再次隐藏」 */
  hideLabel?: string;
  /** 隐藏态的无障碍 / 悬浮提示，默认「敏感内容，点击揭示」 */
  revealHint?: string;
  /** 隐藏态是否禁止选择和复制正文，默认 true；关闭后选中高亮可露出文字轮廓 */
  selectable?: boolean;
  /** 每颗粒子覆盖的面积（px²），越小越密，默认 6 */
  density?: number;
  /** 粒子最大边长（px），默认 1.6 */
  size?: number;
  /** 粒子颜色，默认取元素 color（`--text-secondary`）的解析值 */
  color?: string;
  /**
   * `block` 形态的遮盖条颜色，默认 78% 的 `--text-tertiary`。
   * 可传任意 CSS 颜色或 `var(--token)`（如 `var(--status-danger)`）。
   */
  tone?: string;
}

/**
 * 逐句聚焦阅读配置
 *
 * <p>与 ocr / obfuscate 互斥：canvas 与 PUA 字符都无法按句拆分，
 * 同时开启时按 ocr > focus > obfuscate 的优先级降级。</p>
 */
export interface ReTextFocusOptions {
  /** 非焦点句子的不透明度（0~1），默认 0.25 */
  dim?: number;
  /** 非焦点句子的模糊半径（px），默认 1.2；传 0 表示只降透明不模糊 */
  blur?: number;
  /** 是否启用方向键 / Home / End 切换，默认 true */
  keyboard?: boolean;
  /** 是否在正文下方渲染「上一句 / N / M / 下一句」控件，默认 false（纯阅读面） */
  controls?: boolean;
  /** 分句语言，默认取文档语言（`document.documentElement.lang`），为空时回退 `zh` */
  language?: string;
  /** 预分句结果；不传则按标点从文本自动切分 */
  sentences?: string[];
}
