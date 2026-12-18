import { http, unwrapResult } from '@repo/utils';

/**
 * 邮箱收发 / 短信发信接口封装。
 *
 * <p>后端挂在统一账号下面（{@code /api/accounts/{accountId}/mailbox}）：
 * 邮箱收信来自收信 SPI（IMAP）、发信走 MessagePush；短信没有收件箱，
 * 只按账号凭据走 MessagePush 发信。本文件只做传输层解包，
 * 不缓存任何信件内容，也不碰明文凭据。</p>
 */

/** 统一解包 { success, data } 信封 */
const unwrap = <T>(res: any): T => unwrapResult<T>(res);

/** 账号接口基址 */
const B = '/api/accounts';

/** 信箱文件夹 */
export interface MailboxFolder {
  /** 服务端文件夹名（取信 / 取详情时原样回传） */
  key: string;
  /** 界面展示名 */
  name: string;
  /** 文件夹语义：INBOX / SENT / DRAFT / JUNK / TRASH */
  role?: string;
  /** 邮件总数 */
  total?: number;
  /** 未读数量 */
  unread?: number;
}

/**
 * 邮件附件元数据（不含内容）。
 *
 * <p>`index` 是下载序号，由后端按 MIME 遍历顺序生成；`-1` 表示该收信来源
 * （POP3 / 临时邮箱）只解析到文件名、取不到内容，界面据此隐藏下载入口。</p>
 */
export interface MailboxAttachment {
  /** 下载序号（-1 = 该来源不支持下载） */
  index: number;
  /** 文件名 */
  name: string;
  /** MIME 类型 */
  contentType?: string;
  /** 字节数（-1 = 未知） */
  size?: number;
}

/** 信箱消息 */
export interface MailboxMessage {
  /** 消息标识（同一文件夹内唯一） */
  id: string;
  /** 所在文件夹（服务端名） */
  folder?: string;
  /** 主题 */
  subject?: string;
  /** 发件人 */
  from?: string;
  /** 收件人 */
  to?: string;
  /** 抄送 */
  cc?: string;
  /** 回复地址（Reply-To，为空时回复发件人） */
  replyTo?: string;
  /** 邮件字节数（-1 = 未知） */
  messageSize?: number;
  /** 发送时间（毫秒） */
  sentAt?: number | null;
  /** 纯文本摘要（列表用） */
  preview?: string;
  /** 正文（详情用；列表为空） */
  content?: string | null;
  /** 正文类型：text / html */
  contentType?: 'text' | 'html';
  /** 是否未读 */
  unread?: boolean;
  /** 是否已标星 */
  flagged?: boolean;
  /** 邮件自身的 Message-ID（会话归并用） */
  messageId?: string;
  /** 会话归并键：In-Reply-To，缺失时回落 Message-ID */
  threadKey?: string;
  /** 是否带附件 */
  hasAttachment?: boolean;
  /** 所属账号标识（统一收件箱聚合时由后端回填；单账号列表为空） */
  accountId?: string;
  /** 所属账号展示名（邮箱地址优先；单账号列表为空） */
  accountLabel?: string;
  /** 附件元数据 */
  attachments?: MailboxAttachment[];
  /** 正文内嵌图：Content-ID → data URI */
  inlineImages?: Record<string, string> | null;
}

/** 信箱概览 */
export interface MailboxOverview {
  /** 账号标识 */
  accountId: string;
  /** 账号种类：EMAIL / SMS */
  kind?: string;
  /** 账号展示名 */
  accountName?: string;
  /** 邮箱地址 / 手机号 */
  address?: string;
  /** 是否具备收信能力 */
  supported?: boolean;
  /** 是否具备发信能力 */
  sendable?: boolean;
  /** 是否支持修改已读标记（只读来源为 false） */
  modifiable?: boolean;
  /** 是否支持删除邮件（只读来源为 false） */
  deletable?: boolean;
  /** 是否支持下载附件（POP3 / 临时邮箱为 false） */
  attachable?: boolean;
  /** 是否支持移动邮件（含归档） */
  movable?: boolean;
  /** 是否支持标星 */
  flaggable?: boolean;
  /** 是否支持导出原始邮件（.eml） */
  rawable?: boolean;
  /** 是否支持保存草稿到草稿箱 */
  draftable?: boolean;
  /** 收信实现标识，如 email-imap */
  provider?: string;
  /** 不可用原因 */
  message?: string;
  /** 可用文件夹 */
  folders?: MailboxFolder[];
}

/** 取信条件 */
export interface MailboxQuery {
  /** 服务端文件夹名（默认收件箱） */
  folder?: string;
  /** 取多少封（默认 20） */
  limit?: number;
  /** 跳过多少封（分页） */
  offset?: number;
  /** 只看未读 */
  unreadOnly?: boolean;
  /** 只看已读（与 unreadOnly 互斥，同传时以已读为准） */
  readOnly?: boolean;
  /** 只看已标星（服务端 SEARCH FLAGGED；无标星概念的来源恒为空） */
  flaggedOnly?: boolean;
  /** 只看带附件（服务端按附件计数过滤后分页） */
  attachmentOnly?: boolean;
  /** 最旧在前（offset 按升序位移） */
  oldestFirst?: boolean;
  /** 未读优先：首屏把未读按时间倒序排在前面（仅 offset=0 生效） */
  preferUnread?: boolean;
  /** 主题 / 发件人模糊词 */
  keyword?: string;
}

/** 发信提交体 */
export interface MailboxSendRequest {
  /** 收件人（邮箱地址 / 手机号） */
  to: string;
  /** 抄送（仅邮件） */
  cc?: string[];
  /** 主题（仅邮件） */
  subject?: string;
  /** 正文 */
  content: string;
  /** 正文类型：text / html */
  contentType?: 'text' | 'html';
  /** 短信发送方式：template = 模板 ID，content = 自有内容；留空自动判断 */
  mode?: 'template' | 'content';
  /** 模板编码（短信 / 邮件模板） */
  templateCode?: string;
  /** 模板参数 */
  templateParams?: Record<string, string>;
  /** 是否请求阅读回执（仅 HTML 邮件生效，后端开关关闭时无效） */
  tracking?: boolean;
}

/** 发送结果 */
export interface MailboxSendResult {
  success: boolean;
  provider?: string;
  messageId?: string;
  message?: string;
  /** 是否已注入阅读回执像素 */
  tracked?: boolean;
  /** 回执标识 */
  trackingId?: string;
  /** 回执像素完整地址（可用于核对） */
  trackingUrl?: string;
}

/** 一条阅读回执记录 */
export interface MailTrackingRecord {
  id: string;
  accountId: string;
  accountName?: string;
  to?: string;
  subject?: string;
  sentAt: number;
  openCount: number;
  firstOpenAt?: number | null;
  lastOpenAt?: number | null;
  lastIp?: string | null;
  lastUserAgent?: string | null;
}

/** 信箱概览（能否收 / 发信、可用文件夹） */
export const getMailboxOverview = (accountId: string) =>
  http().get(`${B}/${accountId}/mailbox`).then(r => unwrap<MailboxOverview>(r));

/** 阅读回执记录（按发送时间倒序；收件端不加载图片时不会计数） */
export const listMailboxTracking = (accountId: string, limit = 20) =>
  http()
    .get(`${B}/${accountId}/mailbox/tracking`)
    .query({ limit })
    .then(r => {
      // 该端点实测是双层信封：{code,data:{success,data:[...]}}；兼容裸数组与单层
      const data = unwrap<unknown>(r) as { data?: unknown } | unknown[];
      if (Array.isArray(data)) return data as MailTrackingRecord[];
      if (Array.isArray((data as { data?: unknown })?.data)) {
        return (data as { data: MailTrackingRecord[] }).data;
      }
      return [] as MailTrackingRecord[];
    });

/** 取信列表（不含正文） */
export const listMailboxMessages = (accountId: string, query?: MailboxQuery) =>
  http()
    .get(`${B}/${accountId}/mailbox/messages`)
    .query({
      folder: query?.folder,
      limit: query?.limit,
      offset: query?.offset,
      unreadOnly: query?.unreadOnly,
      readOnly: query?.readOnly,
      flaggedOnly: query?.flaggedOnly,
      attachmentOnly: query?.attachmentOnly,
      oldestFirst: query?.oldestFirst,
      preferUnread: query?.preferUnread,
      keyword: query?.keyword,
    })
    .then(r => unwrap<MailboxMessage[]>(r));

/** 统一收件箱里单个账号取信失败的原因 */
export interface MailboxUnifiedFailure {
  /** 账号标识（内部路由用，界面只显示名字） */
  accountId: string;
  /** 账号展示名（邮箱地址优先） */
  accountLabel?: string;
  /** 可读原因 */
  reason?: string;
}

/** 统一收件箱聚合页 */
export interface MailboxUnifiedPage {
  /** 本页邮件（带 accountId） */
  messages: MailboxMessage[];
  /** 是否还有下一页 */
  hasMore?: boolean;
  /** 参与聚合的邮箱账号数 */
  accountCount?: number;
  /** 取信失败的账号及原因 */
  failures?: MailboxUnifiedFailure[];
}

/** 统一收件箱聚合（全部可见邮箱账号汇总一页；后端挂在 /api/mailbox-unified） */
export const listUnifiedMailboxMessages = (query?: MailboxQuery) =>
  http()
    .get('/api/mailbox-unified/messages')
    // 聚合要逐账号真实连 IMAP/POP3，比单账号慢一个量级：走单独长超时（120s），
    // 后端按单账号超时收敛后整页应在其内返回；沿用全局 30s 会被 axios 直接掐断（实测 timeout of 30000ms exceeded）。
    .timeout(120000)
    .query({
      folder: query?.folder,
      limit: query?.limit,
      offset: query?.offset,
      unreadOnly: query?.unreadOnly,
      readOnly: query?.readOnly,
      flaggedOnly: query?.flaggedOnly,
      attachmentOnly: query?.attachmentOnly,
      oldestFirst: query?.oldestFirst,
      keyword: query?.keyword,
    })
    .then(r => unwrap<MailboxUnifiedPage>(r));

/** 单封详情（含正文） */
export const getMailboxMessage = (accountId: string, messageId: string, folder?: string) =>
  http()
    .get(`${B}/${accountId}/mailbox/messages/${encodeURIComponent(messageId)}`)
    .query({ folder })
    .then(r => unwrap<MailboxMessage>(r));

/** 发信（邮件 / 短信统一入口） */
export const sendMailboxMessage = (accountId: string, payload: MailboxSendRequest) =>
  http()
    .post(`${B}/${accountId}/mailbox/send`)
    .data(payload as unknown as Record<string, unknown>)
    .then(r => unwrap<MailboxSendResult>(r));

/**
 * 设置已读 / 未读标记。
 *
 * <p>只读来源（临时邮箱等）后端会抛「不支持」的错误，界面据此提示，不要静默当成成功。</p>
 */
export const markMailboxMessageSeen = (accountId: string, messageId: string, folder?: string, seen = true) =>
  http()
    .post(`${B}/${accountId}/mailbox/messages/${encodeURIComponent(messageId)}/seen`)
    .query({ folder, seen })
    .then(r => unwrap<boolean>(r));

/** 删除单封邮件（后端打 DELETED 标记并 expunge） */
export const deleteMailboxMessage = (accountId: string, messageId: string, folder?: string) =>
  http()
    .post(`${B}/${accountId}/mailbox/messages/${encodeURIComponent(messageId)}/delete`)
    .query({ folder })
    .then(r => unwrap<boolean>(r));

/**
 * 设置标星标记。
 *
 * <p>只读来源（临时邮箱等）后端会抛「不支持」的错误，界面据此提示，不要静默当成成功。</p>
 */
export const flagMailboxMessage = (accountId: string, messageId: string, folder: string, flagged = true) =>
  http()
    .post(`${B}/${accountId}/mailbox/messages/${encodeURIComponent(messageId)}/flagged`)
    .query({ folder, flagged })
    .then(r => unwrap<boolean>(r));

/**
 * 把邮件移动到另一个文件夹（归档也走这里）。
 *
 * @param target 目标文件夹的服务端名
 */
export const moveMailboxMessage = (accountId: string, messageId: string, folder: string, target: string) =>
  http()
    .post(`${B}/${accountId}/mailbox/messages/${encodeURIComponent(messageId)}/move`)
    .query({ folder, target })
    .then(r => unwrap<boolean>(r));

/**
 * 保存草稿到服务端草稿箱（IMAP APPEND）。
 *
 * <p>只追加新草稿，不做就地更新：每次保存都是一封新草稿，界面应提示
 * 「已存入草稿箱」而不是假装覆盖了上一封。</p>
 */
export const saveMailboxDraft = (accountId: string, payload: MailboxSendRequest) =>
  http()
    .post(`${B}/${accountId}/mailbox/draft`)
    .data(payload as unknown as Record<string, unknown>)
    .then(r => unwrap<boolean>(r));

/**
 * 导出原始邮件（.eml）。
 *
 * <p>用于报障取证与本地归档：拿到的是未经改写的原始 MIME，不是渲染后的正文。</p>
 */
export const downloadMailboxMessageRaw = (accountId: string, messageId: string, folder?: string): Promise<Blob> =>
  http()
    .get(`${B}/${accountId}/mailbox/messages/${encodeURIComponent(messageId)}/raw`)
    .query({ folder })
    .responseType('blob')
    .then<Blob>(r => r.data as Blob);

/**
 * 下载附件（返回二进制 Blob）。
 *
 * <p>附件接口需要登录态，直接用 {@code <a href>} 指向接口不会带 Authorization 头，
 * 必须经统一 http 客户端取回后在浏览器侧保存。</p>
 */
export const downloadMailboxAttachment = (
  accountId: string,
  messageId: string,
  index: number,
  folder?: string,
): Promise<Blob> =>
  http()
    .get(`${B}/${accountId}/mailbox/messages/${encodeURIComponent(messageId)}/attachments/${index}`)
    .query({ folder })
    .responseType('blob')
    .then<Blob>(r => r.data as Blob);
