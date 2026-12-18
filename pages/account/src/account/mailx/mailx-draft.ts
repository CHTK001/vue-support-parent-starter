import { getUserInfo } from '@repo/utils';

/**
 * 写信本地草稿：写到一半关掉面板也不会丢内容。
 *
 * <p>与「存草稿」按钮（服务端 IMAP APPEND）是两条链路：这里只在本机
 * localStorage 留一份未发送内容，随输入防抖写入；发送成功或点「存草稿」
 * 成功后清掉。真正想长期保留的草稿仍然走服务端草稿箱。</p>
 *
 * <p>按「用户 + 账号」分键：同一浏览器里多个邮箱账号各自的未发送内容互不覆盖。</p>
 */

/** 本地草稿内容 */
export interface ComposeDraft {
  /** 写入时间（毫秒） */
  at: number;
  /** 收件人（原样输入串） */
  to: string;
  /** 抄送（原样输入串） */
  cc: string;
  /** 主题 */
  subject: string;
  /** 正文 */
  content: string;
  /** 正文格式 */
  contentType: 'text' | 'html' | 'markdown';
  /** 已读回执开关 */
  tracking: boolean;
}

/** 存储键前缀 */
const KEY_PREFIX = 'koi-account-mailx-compose:';

/**
 * 当前用户的存储后缀。
 *
 * @returns 用户标识；取不到时回落 anonymous
 */
function userIdSuffix(): string {
  try {
    const info = getUserInfo<{ userId?: string | number; sysUserId?: string | number }>();
    return String(info?.userId ?? info?.sysUserId ?? 'anonymous');
  } catch {
    return 'anonymous';
  }
}

/**
 * 草稿存储键。
 *
 * @param accountId 发件账号标识
 */
function storeKey(accountId?: string): string {
  return `${KEY_PREFIX}${userIdSuffix()}:${accountId || 'default'}`;
}

/**
 * 读取本地草稿。
 *
 * @param accountId 发件账号标识
 * @returns 草稿；没有或内容损坏时返回 null
 */
export function loadComposeDraft(accountId?: string): ComposeDraft | null {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(storeKey(accountId));
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ComposeDraft> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    const contentType = parsed.contentType === 'html' ? 'html' : parsed.contentType === 'markdown' ? 'markdown' : 'text';
    const draft: ComposeDraft = {
      at: Number(parsed.at) > 0 ? Number(parsed.at) : 0,
      to: String(parsed.to ?? ''),
      cc: String(parsed.cc ?? ''),
      subject: String(parsed.subject ?? ''),
      content: String(parsed.content ?? ''),
      contentType,
      tracking: parsed.tracking !== false,
    };
    // 全空（只有时间戳）没有恢复价值
    if (!draft.to && !draft.cc && !draft.subject && !draft.content) return null;
    return draft;
  } catch {
    return null;
  }
}

/**
 * 写入本地草稿。
 *
 * @param accountId 发件账号标识
 * @param draft 草稿内容
 */
export function saveComposeDraft(accountId: string | undefined, draft: ComposeDraft): void {
  if (!draft.to && !draft.cc && !draft.subject && !draft.content) {
    clearComposeDraft(accountId);
    return;
  }
  try {
    localStorage.setItem(storeKey(accountId), JSON.stringify(draft));
  } catch {
    /* 存储不可用时放弃自动保存，不阻断写信 */
  }
}

/**
 * 清除本地草稿（发送成功 / 存入服务端草稿箱 / 用户主动清空时调用）。
 *
 * @param accountId 发件账号标识
 */
export function clearComposeDraft(accountId?: string): void {
  try {
    localStorage.removeItem(storeKey(accountId));
  } catch {
    /* 存储不可用时静默 */
  }
}
