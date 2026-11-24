/**
 * 图像生成风格目录（前端展示层数据）。
 *
 * <p>与 pages/ai 的 STYLE_TEMPLATES 同一套 key：模型 config.styles 给出支持
 * 的 key 列表，这里负责 key → 展示名 / 风格提示词的映射。config.style !== true
 * 的模型不展示风格入口，提交也不带 style / stylePrompt。</p>
 */
export interface StyleOption {
  /** 风格 key（随任务提交的 style 字段） */
  key: string;
  /** 展示名 */
  name: string;
  /** 风格提示词（随任务提交的 stylePrompt，由后端拼接到用户提示词前） */
  prompt: string;
}

/** 默认风格表（模型未声明 styles 列表但支持 style 参数时使用） */
export const STYLE_OPTIONS: ReadonlyArray<StyleOption> = [
  { key: "", name: "无风格", prompt: "" },
  { key: "photo", name: "胶片写实", prompt: "35mm 胶片摄影，写实光影，细腻颗粒，浅景深" },
  { key: "anime", name: "动漫二次元", prompt: "日系动漫风格，赛璐璐上色，清晰线稿，鲜明配色" },
  { key: "ink", name: "国风水墨", prompt: "中国水墨画，墨色晕染，大量留白，写意笔触" },
  { key: "cyber", name: "赛博霓虹", prompt: "赛博朋克风，霓虹光效，高对比冷暖撞色，未来都市" },
  { key: "clay", name: "黏土立体", prompt: "黏土材质，圆润立体，柔和棚拍布光，手办质感" },
  { key: "product", name: "商业产品", prompt: "商业产品摄影，干净背景，专业棚拍布光，高质感" },
];

/**
 * 按 key 查风格项。
 *
 * @param key 风格 key；空串命中「无风格」
 * @returns 风格项；未知 key 返回 null（调用方按 key 原样展示）
 */
export function styleOf(key: string | null | undefined): StyleOption | null {
  if (key === null || key === undefined) {
    return null;
  }
  return STYLE_OPTIONS.find((item) => item.key === key) ?? null;
}
