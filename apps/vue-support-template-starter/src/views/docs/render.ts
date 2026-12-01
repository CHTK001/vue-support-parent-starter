/** 文档按需渲染：复用仓库的 HTML 净化入口，仅注册文档实际使用的语言。 */
import { Marked } from 'marked'
import hljs from 'highlight.js/lib/core'
import xml from 'highlight.js/lib/languages/xml'
import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import json from 'highlight.js/lib/languages/json'
import css from 'highlight.js/lib/languages/css'
import bash from 'highlight.js/lib/languages/bash'
import sql from 'highlight.js/lib/languages/sql'
import yaml from 'highlight.js/lib/languages/yaml'
import { sanitizeHtml } from '@repo/utils/modules/sanitizeHtml'

for (const [name, grammar] of Object.entries({ xml, javascript, typescript, json, css, bash, sql, yaml })) hljs.registerLanguage(name, grammar)
const aliases: Record<string, string> = { vue: 'xml', html: 'xml', ts: 'typescript', js: 'javascript', shell: 'bash', sh: 'bash', yml: 'yaml' }
const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
export function highlight(source: string, language = 'vue') {
  const name = aliases[language] || language
  return hljs.getLanguage(name) ? hljs.highlight(source, { language: name, ignoreIllegals: true }).value : escape(source)
}
const markdown = new Marked({ gfm: true, async: false, renderer: {
  code({ text, lang }) {
    const language = (lang || '').split(/\s+/)[0]
    return `<pre><code class="hljs language-${escape(language || 'text')}">${highlight(text, language)}</code></pre>`
  },
} })
export function renderMarkdown(source: string) {
  return sanitizeHtml(markdown.parse(source, { async: false }))
}
