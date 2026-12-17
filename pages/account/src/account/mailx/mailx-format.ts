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
