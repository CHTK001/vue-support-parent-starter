/**
 * 站内消息契约（@repo/core）
 *
 * 这里只保留消息体与后端适配器的类型定义：
 *   - 消息体的全局状态由 `@repo/pinia` 的 useMessageStore 维护（列表 / 未读数 / 已读游标）；
 *   - HTTP 适配器由 `@repo/core` 的 initStationMessageAdapter 注入。
 *
 * 历史上的 `useStationMessage()` 组合式函数是 store 出现前的重复实现（不在任何应用中使用，
 * 且按 `total - 已读` 估算未读数会算出错误结果），已删除；需要站内消息状态请直接用
 * useMessageStore，不要再造第二套。
 */

/** 站内消息体（与后端 StationMessagePush 推送结构一致） */
export interface StationMessage {
  /** 模块标识（固定 message） */
  module?: string;
  /** 事件（固定 push） */
  event?: string;
  /** 消息内容 */
  content?: string;
  /** 消息标题 */
  subject?: string;
  /** 目标用户ID */
  target?: string;
  /** 发送时间 */
  sendTime?: string;
  /** 消息ID（游标用） */
  id?: number | string;
  [key: string]: unknown;
}

/**
 * 站内消息后端适配器（接入 sysMessage 查询/已读接口）
 *
 * 推荐后端接口设计（userId -> lastReadId 游标，减少数据量）：
 *   - loadHistory(): GET /v2/sys-message/page?cursor=&page=&pageSize=
 *     返回当前用户消息列表 + 服务端游标 lastReadId
 *   - getUnreadCount(): GET /v2/sys-message/unread-count
 *     返回未读数（count(id > lastReadId)）
 *   - markRead(): PUT /v2/sys-message/read
 *     把已读游标更新到指定消息 ID（全读传最新 id）
 *
 * 适配器失败时必须向上抛错（由 store 记录失败态），不得吞掉异常返回空列表：
 * 否则网络故障会被渲染成「暂无站内消息」。
 */
export interface StationMessageAdapter {
  /** 拉取历史消息（含服务端已读游标），分页 */
  loadHistory?: (params?: {
    cursor?: number | string;
    page?: number;
    pageSize?: number;
  }) => Promise<{ list: StationMessage[]; lastReadId?: number | string; total?: number }>;
  /** 获取未读数 */
  getUnreadCount?: () => Promise<number>;
  /** 标记已读（lastId 为空表示全部已读） */
  markRead?: (lastId?: number | string) => Promise<void>;
}
