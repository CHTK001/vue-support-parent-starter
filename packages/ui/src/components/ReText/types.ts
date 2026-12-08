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
  /** 预分句结果；不传则按标点从文本自动切分 */
  sentences?: string[];
}
