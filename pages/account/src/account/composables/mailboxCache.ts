/**
 * 邮箱本地缓存 —— IndexedDB 存储已读过的邮件列表与详情。
 *
 * <p><b>定位（2026-12-10 用户定版）</b>：进入工作台先读本地，不打 IMAP；
 * 只有用户点「同步」按钮才拉取远程服务。这样每次打开邮箱不再等 IMAP
 * 建连（冷连接 1~3 秒），翻过的文件夹与已读的邮件离线可看。</p>
 *
 * <p><b>存什么</b>：
 * - 邮件摘要（列表行）：按「账号 + 文件夹 + 消息 id」分片存，翻页追加；
 * - 邮件详情（含正文 / 附件元数据 / 内嵌图）：按消息 id 存，读过后即离线可看；
 * - 每个文件夹的同步水位（上次同步时间、当时的 total / unread）。</p>
 *
 * <p><b>不存什么</b>：附件字节与 .eml 原文（可能几十 MB，IndexedDB 配额扛不住）、
 * 凭据（任何形态都不落本地）。</p>
 *
 * <p>按用户隔离数据库（未登录用 anonymous），与日历 / 便签存储同一口径；
 * 缓存只做展示兜底，不替代服务端状态：已读标记等写操作仍直接走后端，
 * 失败时保留本地旧值，不假装成功。</p>
 */
import { IndexedDBStore, getUserInfo } from '@repo/utils';
import type { MailboxMessage, MailboxOverview } from '../api/mailbox';

/** 邮件摘要记录（IndexedDB 主键 cacheKey） */
interface CachedMessage extends MailboxMessage {
  /** 主键：账号 / 文件夹 / 消息 id */
  cacheKey: string;
  /** 缓存写入时间（毫秒），用于过期清理 */
  cachedAt: number;
}

/** 文件夹水位记录（主键 folderKey） */
interface FolderStamp {
  id: string;
  /** 上次同步时间（毫秒） */
  syncedAt: number;
  /** 同步时的邮件总数 */
  total?: number;
  /** 同步时的未读数 */
  unread?: number;
}

/** 缓存条目保留天数：超过即整片清理，避免 IndexedDB 无限膨胀 */
const RETAIN_DAYS = 30;

/** 单个文件夹最多保留的摘要条数：IMAP 翻页不会无限深入，这里做个硬顶 */
const MAX_MESSAGES_PER_FOLDER = 500;

/** 当前用户的数据库隔离后缀 */
function userIdSuffix(): string {
  try {
    const info = getUserInfo<{ userId?: string | number; sysUserId?: string | number }>();
    return String(info?.userId ?? info?.sysUserId ?? 'anonymous');
  } catch {
    return 'anonymous';
  }
}

/** 邮件主键 */
function messageKey(accountId: string, folder: string, messageId: string): string {
  return `${accountId}/${folder}/${messageId}`;
}

/** 文件夹水位主键 */
function folderKey(accountId: string, folder: string): string {
  return `${accountId}/${folder}`;
}

/**
 * 摘要 store（与详情同一个 store：读详情时先落摘要再覆盖，天然 upsert）
 *
 * <p><b>每种数据一个独立库</b>：{@link IndexedDBStore} 打开库时只在
 * `onupgradeneeded` 里建「自己那个」object store，三个 store 共用同一个库名时
 * 只有最先打开的那个被创建，另外两个的事务会抛 NotFoundError（被 catch 吞掉），
 * 表现就是「列表与同步水位永远写不进去」。所以这里按用途分库。</p>
 */
function messageStore(): IndexedDBStore {
  return new IndexedDBStore({
    dbName: `koi-account-mailbox-${userIdSuffix()}-messages`,
    storeName: 'messages',
    keyPath: 'cacheKey',
    version: 1,
  });
}

/** 水位 store */
function stampStore(): IndexedDBStore {
  return new IndexedDBStore({
    dbName: `koi-account-mailbox-${userIdSuffix()}-stamps`,
    storeName: 'stamps',
    keyPath: 'id',
    version: 1,
  });
}

/** 概览 store（文件夹清单与收发能力） */
function overviewStore(): IndexedDBStore {
  return new IndexedDBStore({
    dbName: `koi-account-mailbox-${userIdSuffix()}-overviews`,
    storeName: 'overviews',
    keyPath: 'id',
    version: 1,
  });
}

/**
 * 读取账号的概览缓存（文件夹清单 / 收发能力）。
 *
 * <p>没有它，进入工作台时连文件夹轨都画不出来（而拉概览要连 IMAP）。</p>
 *
 * @param accountId 账号标识
 * @returns 概览；没缓存或 IndexedDB 不可用返回 {@code null}
 */
export async function readCachedOverview(accountId: string): Promise<MailboxOverview | null> {
  try {
    const hit = await overviewStore().get<{ id: string; data: MailboxOverview; cachedAt: number }>(accountId);
    return hit?.data ?? null;
  } catch {
    return null;
  }
}

/**
 * 写入账号概览缓存。
 *
 * @param accountId 账号标识
 * @param overview  概览
 */
export async function writeCachedOverview(accountId: string, overview: MailboxOverview): Promise<void> {
  try {
    await overviewStore().put({ id: accountId, data: overview, cachedAt: Date.now() });
  } catch {
    // 缓存失败不影响主流程
  }
}

/**
 * 读取一个文件夹的本地缓存（时间倒序）。
 *
 * <p>离线兜底用：不区分「上次同步到哪」，把库里的都给出来，
 * 调用方自己决定是否再叠一层同步。</p>
 *
 * @param accountId 账号标识
 * @param folder    服务端文件夹名
 * @returns 缓存的邮件摘要（可能为空数组；IndexedDB 不可用返回空）
 */
export async function readCachedMessages(accountId: string, folder: string): Promise<MailboxMessage[]> {
  try {
    const all = await messageStore().getAll<CachedMessage>();
    const prefix = `${accountId}/${folder}/`;
    return all
      .filter(item => String(item.cacheKey).startsWith(prefix))
      .sort((a, b) => (b.sentAt ?? 0) - (a.sentAt ?? 0));
  } catch {
    return [];
  }
}

/**
 * 读取一封已缓存的邮件详情。
 *
 * @param accountId 账号标识
 * @param folder    服务端文件夹名
 * @param messageId 消息标识
 * @returns 详情；未缓存或 IndexedDB 不可用返回 {@code null}
 */
export async function readCachedMessage(
  accountId: string,
  folder: string,
  messageId: string,
): Promise<MailboxMessage | null> {
  try {
    const hit = await messageStore().get<CachedMessage>(messageKey(accountId, folder, messageId));
    if (!hit) return null;
    const { cacheKey: _cacheKey, cachedAt: _cachedAt, ...message } = hit;
    return message as MailboxMessage;
  } catch {
    return null;
  }
}

/**
 * 写入邮件（摘要或详情，按主键 upsert）。
 *
 * <p>详情与摘要同键：先读列表落摘要、再读详情覆盖为含正文的版本，
 * 下次离线打开详情直接命中。</p>
 *
 * @param accountId 账号标识
 * @param folder    服务端文件夹名
 * @param messages  邮件（带正文的会完整缓存）
 */
export async function writeCachedMessages(
  accountId: string,
  folder: string,
  messages: MailboxMessage[],
): Promise<void> {
  if (!messages.length) return;
  try {
    const store = messageStore();
    const now = Date.now();
    const rows: CachedMessage[] = messages.map(message => ({
      ...message,
      cacheKey: messageKey(accountId, folder, message.id),
      cachedAt: now,
    }));
    await store.putAll(rows);
  } catch {
    // 缓存失败不影响主流程：展示照常走内存
  }
}

/**
 * 记录一次成功的同步（水位 + 截断超量条目）。
 *
 * @param accountId 账号标识
 * @param folder    服务端文件夹名
 * @param total     同步时的邮件总数
 * @param unread    同步时的未读数
 */
export async function stampSync(accountId: string, folder: string, total?: number, unread?: number): Promise<void> {
  try {
    await stampStore().put<FolderStamp>({
      id: folderKey(accountId, folder),
      syncedAt: Date.now(),
      total,
      unread,
    });
    await pruneFolder(accountId, folder);
  } catch {
    // 水位失败不影响主流程
  }
}

/**
 * 读取文件夹的上次同步时间。
 *
 * @param accountId 账号标识
 * @param folder    服务端文件夹名
 * @returns 上次同步的毫秒时间戳；没同步过返回 {@code null}
 */
export async function readSyncStamp(accountId: string, folder: string): Promise<number | null> {
  try {
    const stamp = await stampStore().get<FolderStamp>(folderKey(accountId, folder));
    return stamp?.syncedAt ?? null;
  } catch {
    return null;
  }
}

/**
 * 删除一封缓存（邮件被删后同步本地）。
 *
 * @param accountId 账号标识
 * @param folder    服务端文件夹名
 * @param messageId 消息标识
 */
export async function removeCachedMessage(accountId: string, folder: string, messageId: string): Promise<void> {
  try {
    await messageStore().remove(messageKey(accountId, folder, messageId));
  } catch {
    // 忽略：缓存删除失败只意味着离线时还能看到这封
  }
}

/**
 * 截断单个文件夹的超量缓存（保留最新 MAX_MESSAGES_PER_FOLDER 封）。
 *
 * @param accountId 账号标识
 * @param folder    服务端文件夹名
 */
async function pruneFolder(accountId: string, folder: string): Promise<void> {
  const store = messageStore();
  const all = await store.getAll<CachedMessage>();
  const prefix = `${accountId}/${folder}/`;
  const mine = all
    .filter(item => String(item.cacheKey).startsWith(prefix))
    .sort((a, b) => (b.sentAt ?? 0) - (a.sentAt ?? 0));
  for (const item of mine.slice(MAX_MESSAGES_PER_FOLDER)) {
    await store.remove(item.cacheKey);
  }
}

/**
 * 清掉一个账号的全部本地缓存（换账号 / 手动清理用）。
 *
 * @param accountId 账号标识
 */
export async function clearAccountCache(accountId: string): Promise<void> {
  try {
    const store = messageStore();
    const all = await store.getAll<CachedMessage>();
    const prefix = `${accountId}/`;
    for (const item of all) {
      if (String(item.cacheKey).startsWith(prefix)) {
        await store.remove(item.cacheKey);
      }
    }
    const stamps = await stampStore().getAll<FolderStamp>();
    for (const stamp of stamps) {
      if (stamp.id.startsWith(prefix)) {
        await stampStore().remove(stamp.id);
      }
    }
  } catch {
    // 清理失败：缓存留在库里不影响正确性
  }
}

/**
 * 过期清理：删掉超过保留天数的条目。
 *
 * <p>进入工作台时调一次即可（不阻塞渲染，后台执行）。</p>
 *
 * @param days 保留天数，默认 {@link RETAIN_DAYS}
 */
export async function pruneExpired(days = RETAIN_DAYS): Promise<void> {
  try {
    const store = messageStore();
    const all = await store.getAll<CachedMessage>();
    const deadline = Date.now() - days * 24 * 60 * 60 * 1000;
    for (const item of all) {
      if (item.cachedAt < deadline) {
        await store.remove(item.cacheKey);
      }
    }
  } catch {
    // 忽略
  }
}
