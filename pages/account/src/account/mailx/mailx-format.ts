/**
 * MailX 版邮箱工作台的展示辅助（纯函数，无副作用）。
 *
 * <p>只做「把后端字段转成人能读的文本/几何」：不发请求、不缓存状态，
 * 便于列表与阅读区共用同一口径（时间、发件人名、头像首字母、文件夹图标）。</p>
 */
import type { MailboxFolder, MailboxMessage } from '../api/mailbox';

/** 头像配色键（按发件人稳定取色，不用随机） */
export function avatarTone(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) % 997;
  }
  return hash % 6;
}

/** 发件人展示名：`张三 <a@b.com>` → 张三；无名字时用地址 */
export function senderName(from?: string): string {
  const raw = (from || '').trim();
  if (!raw) return '未知发件人';
  const match = /^\s*"?([^"<]*)"?\s*<([^>]+)>\s*$/.exec(raw);
  if (match) {
    const name = match[1].trim();
    return name || match[2].trim();
  }
  return raw;
}

/** 邮箱地址：`张三 <a@b.com>` → a@b.com */
export function senderAddress(from?: string): string {
  const raw = (from || '').trim();
  const match = /<([^>]+)>/.exec(raw);
  return (match ? match[1] : raw).trim();
}

/** 首字母（中文取首字，英文取首字母，最多两个字符） */
export function initialsOf(text?: string): string {
  const raw = senderName(text).replace(/[<>\s]/g, '');
  if (!raw) return '?';
  const ascii = /[A-Za-z0-9]/.test(raw[0]);
  if (ascii) {
    const parts = raw.split(/[\s._-]+/).filter(Boolean);
    return (parts[0]?.[0] || raw[0]).toUpperCase();
  }
  return raw.slice(0, 1);
}

/** 列表时间：今天 HH:mm、今年 M月D日、更早 yyyy/M/d */
export function listTime(at?: number | null): string {
  if (!at) return '';
  const date = new Date(at);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) {
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  }
  if (date.getFullYear() === now.getFullYear()) {
    return `${date.getMonth() + 1}月${date.getDate()}日`;
  }
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
}

/** 完整时间：yyyy年M月d日 周X HH:mm */
export function fullTime(at?: number | null): string {
  if (!at) return '';
  const date = new Date(at);
  const week = ['日', '一', '二', '三', '四', '五', '六'][date.getDay()];
  const hm = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 周${week} ${hm}`;
}

/** 文件夹图标名（ReIcon 名称） */
export function folderIcon(role?: string): string {
  switch ((role || '').toUpperCase()) {
    case 'INBOX':
      return 'Message';
    case 'SENT':
      return 'Promotion';
    case 'DRAFT':
      return 'EditPen';
    case 'JUNK':
      return 'Warning';
    case 'TRASH':
      return 'Delete';
    case 'ARCHIVE':
      return 'Box';
    default:
      return 'Folder';
  }
}

/** 文件夹排序权重（收件箱、星标、草稿、已发送在前） */
export function folderRank(folder: MailboxFolder): number {
  const role = (folder.role || '').toUpperCase();
  if (role === 'INBOX') return 0;
  if (role === 'SENT') return 1;
  if (role === 'DRAFT') return 2;
  if (role === 'ARCHIVE') return 3;
  if (role === 'JUNK') return 4;
  if (role === 'TRASH') return 5;
  return 6;
}

/** 邮件行键：统一收件箱下不同账号可能有同名 id */
export function rowKey(msg: MailboxMessage): string {
  const accountId = String(msg.accountId || '');
  return accountId ? `${accountId}::${msg.id}` : String(msg.id);
}

/** 列表标题：无主题时给出明确占位，不留空行 */
export function subjectOf(msg?: MailboxMessage | null): string {
  const raw = (msg?.subject || '').trim();
  return raw || '（无主题）';
}

/** 把纯文本正文转 HTML（保留换行并转义），已有标签时原样 */
export function plainToHtml(text: string): string {
  if (/<[a-z!/]/i.test(text)) {
    return text;
  }
  const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<div style="white-space:pre-wrap;font-family:inherit">${escaped}</div>`;
}

/**
 * Markdown → HTML（邮件用的安全子集）。
 *
 * <p>只支持写信常见语法：标题、加粗/斜体/删除线、行内代码、代码块、无序/有序列表、
 * 引用、分隔线、链接与硬换行。所有文本先转义再套标签，不执行脚本、不解析原始 HTML，
 * 避免把用户输入的 `<script>` 等带进邮件正文。</p>
 *
 * @param md Markdown 源码
 * @returns HTML
 */
export function markdownToHtml(md: string): string {
  const escape = (value: string) => value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  const inline = (value: string) => escape(value)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');

  const lines = (md || '').replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let paragraph: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  let fence: string[] | null = null;

  const flushParagraph = () => {
    if (!paragraph.length) return;
    out.push(`<p>${paragraph.map(inline).join('<br />')}</p>`);
    paragraph = [];
  };
  const closeList = () => {
    if (!list) return;
    out.push(`</${list}>`);
    list = null;
  };
  const closeFence = () => {
    if (!fence) return;
    out.push(`<pre><code>${fence.map(escape).join('\n')}</code></pre>`);
    fence = null;
  };

  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    if (fence) {
      if (/^```/.test(line)) {
        closeFence();
      } else {
        fence.push(line);
      }
      continue;
    }
    if (/^```/.test(line)) {
      flushParagraph();
      closeList();
      fence = [];
      continue;
    }
    if (!line.trim()) {
      flushParagraph();
      closeList();
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flushParagraph();
      closeList();
      const level = Math.min(3, heading[1].length);
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      continue;
    }
    if (/^\s*(---|\*\*\*|___)\s*$/.test(line)) {
      flushParagraph();
      closeList();
      out.push('<hr />');
      continue;
    }
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (bullet) {
      flushParagraph();
      if (list !== 'ul') {
        closeList();
        out.push('<ul>');
        list = 'ul';
      }
      out.push(`<li>${inline(bullet[1])}</li>`);
      continue;
    }
    const ordered = /^\s*\d+\.\s+(.*)$/.exec(line);
    if (ordered) {
      flushParagraph();
      if (list !== 'ol') {
        closeList();
        out.push('<ol>');
        list = 'ol';
      }
      out.push(`<li>${inline(ordered[1])}</li>`);
      continue;
    }
    const quote = /^>\s?(.*)$/.exec(line);
    if (quote) {
      flushParagraph();
      closeList();
      out.push(`<blockquote>${inline(quote[1])}</blockquote>`);
      continue;
    }
    paragraph.push(line);
  }
  closeFence();
  flushParagraph();
  closeList();
  return out.join('\n');
}
