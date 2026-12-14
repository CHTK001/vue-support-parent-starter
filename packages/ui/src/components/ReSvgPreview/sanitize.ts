/**
 * SVG 净化纯函数（与服务端 SvgSanitizer 同口径的保守删规则）。
 *
 * Qwen-SVG 一类模型生成的是可执行 SVG，可能带 <script>、内联事件、
 * javascript:/data:text/html 外链与 <foreignObject>。这里先做删除式保守处理，
 * 浏览器侧再用 DOMPurify 做一遍结构化白名单复核（`sanitizeSvgDom`）；
 * 渲染本身仍必须走 sandbox iframe。两层缺一都保留另一层，不互相冒充。
 */

const DANGEROUS_BLOCK = /<\s*(script|foreignObject|iframe|object|embed|link|meta)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi;
const DANGEROUS_ORPHAN = /<\s*\/?\s*(script|foreignObject|iframe|object|embed|link|meta)\b[^>]*>/gi;
const EVENT_HANDLER = /\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi;
const SCRIPT_URL =
  /\s+(?:href|xlink:href|src)\s*=\s*(?:"[^"]*(?:javascript:|data:text\/html|vbscript:)[^"]*"|'[^']*(?:javascript:|data:text\/html|vbscript:)[^']*')/gi;
const EXTERNAL_URL =
  /\s+(?:href|xlink:href|src)\s*=\s*(?:"\s*(?:https?:)?\/\/[^"]*"|'\s*(?:https?:)?\/\/[^']*')/gi;
const CSS_EXPRESSION = /(expression\s*\(|@import)/gi;
const SVG_COMPLETE = /<svg\b[\s\S]*?<\/svg>/i;

/**
 * 净化模型生成的 SVG。
 *
 * @param svg 模型原始输出
 * @returns 净化后的 SVG；无法得到完整 <svg> 时返回 ""（由调用方决定错误态）
 */
export function sanitizeSvg(svg: string | null | undefined): string {
  if (!svg || !svg.trim()) return "";
  const m = svg.match(SVG_COMPLETE);
  if (!m) return "";
  let text = m[0];
  text = text.replace(DANGEROUS_BLOCK, "");
  text = text.replace(DANGEROUS_ORPHAN, "");
  text = text.replace(EVENT_HANDLER, "");
  text = text.replace(SCRIPT_URL, "");
  text = text.replace(EXTERNAL_URL, "");
  text = text.replace(CSS_EXPRESSION, "");
  return /<svg\b/i.test(text) ? text : "";
}

/** 浏览器侧二道净化：DOMPurify 在 SVG profile 下再删一遍危险节点/属性。 */
let domPurifyPromise: Promise<any> | null = null;

function loadDomPurify(): Promise<any> {
  if (!domPurifyPromise) {
    domPurifyPromise = import("dompurify").then((m: any) => m?.default ?? m);
  }
  return domPurifyPromise;
}

/**
 * 在删除式净化之后再过一次 DOMPurify（SVG profile）。
 * Node/无 DOM 环境直接回退入参，保证纯函数探针仍可跑。
 */
export async function sanitizeSvgDom(svg: string): Promise<string> {
  if (!svg) return "";
  if (typeof window === "undefined" || typeof document === "undefined") return svg;
  try {
    const DOMPurify: any = await loadDomPurify();
    const cleaned: string = DOMPurify.sanitize(svg, {
      USE_PROFILES: { svg: true, svgFilters: true },
      FORBID_TAGS: ["script", "foreignObject", "iframe", "object", "embed", "link", "meta"],
      FORBID_ATTR: ["onload", "onclick", "href", "xlink:href", "src"],
    });
    return /<svg\b/i.test(cleaned) ? cleaned : svg;
  } catch {
    return svg;
  }
}

/**
 * 只读判定：给定净化后的字符串是否含危险关键字（供测试/演示面板使用）。
 *
 * @param svg 待检查的 SVG
 * @returns 命中清单（空数组表示干净）
 */
export function dangerousHits(svg: string): string[] {
  if (!svg) return ["empty"];
  const t = svg.toLowerCase();
  const hits: string[] = [];
  if (t.includes("<script")) hits.push("script");
  if (/on[a-z]+\s*=/.test(t)) hits.push("event-handler");
  if (t.includes("javascript:")) hits.push("javascript-url");
  if ((/(href|src)\s*=\s*["']\s*(https?:)?\/\//).test(t)) hits.push("external-url");
  if (t.includes("foreignobject")) hits.push("foreignObject");
  return hits;
}
