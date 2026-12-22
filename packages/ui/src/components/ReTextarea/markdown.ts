/**
 * Markdown 渲染（marked + highlight.js），按需加载。
 *
 * <p>只在真正切到 md 模式时才 import，未使用 md 的页面不承担这两份体积。</p>
 */

interface HighlightApi {
  highlight: (code: string, options: { language: string }) => { value: string };
  highlightAuto: (code: string) => { value: string };
  getLanguage: (name: string) => unknown;
}

interface MarkedApi {
  parse: (src: string, options?: Record<string, unknown>) => string;
  Renderer: new () => {
    code: (token: { text: string; lang?: string }) => string;
  };
}

interface Rendered {
  render: (source: string) => string;
}

let cache: Promise<Rendered> | null = null;

/**
 * 懒加载并返回 markdown → html 的渲染函数。
 *
 * <p>代码块按语言高亮，未知语言自动识别；输出做基础净化（去掉 script / on* 事件 / javascript: 链接）。</p>
 */
export function loadMarkdownRenderer(): Promise<Rendered> {
  if (cache) {
    return cache;
  }
  cache = (async () => {
    const [markedMod, hljsMod] = await Promise.all([import("marked"), import("highlight.js/lib/common")]);
    const marked = (markedMod as unknown as { marked?: MarkedApi; default?: MarkedApi }).marked
      ?? (markedMod as unknown as { default: MarkedApi }).default;
    const hljs = ((hljsMod as unknown as { default?: HighlightApi }).default
      ?? (hljsMod as unknown as HighlightApi));

    const renderer = new marked.Renderer();
    renderer.code = (token: { text: string; lang?: string }): string => {
      const code = token.text ?? "";
      const language = (token.lang ?? "").trim().split(/\s+/)[0];
      const highlighted = language && hljs.getLanguage(language)
        ? hljs.highlight(code, { language }).value
        : hljs.highlightAuto(code).value;
      return `<pre class="re-md-code"><code class="hljs${language ? ` language-${language}` : ""}">${highlighted}</code></pre>`;
    };

    return {
      render(source: string): string {
        const html = marked.parse(source ?? "", { renderer, gfm: true, breaks: true, async: false }) as string;
        return html
          .replace(/<script[\s\S]*?<\/script>/gi, "")
          .replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, "")
          .replace(/\son[a-z]+\s*=\s*'[^']*'/gi, "")
          .replace(/href\s*=\s*"javascript:[^"]*"/gi, 'href="#"');
      }
    };
  })();
  return cache;
}

/** 是否已加载（供测试/调试判断懒加载生效） */
export function isMarkdownRendererLoaded(): boolean {
  return cache !== null;
}
