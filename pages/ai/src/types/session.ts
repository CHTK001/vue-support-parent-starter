/**
 * 会话相关类型定义
 */

import type { ISODateString, DeepPartial } from './common'
// 注意：不要重新导出 Message，避免循环依赖
import type { Character } from './character'

/**
 * 会话设置
 */
export interface SessionSettings {
    thinkingEffort?: string // 思考强度级别：'none' | 'on' | 'low' | 'medium' | 'high' | 'max' 等
    systemPrompt?: string
    /** 历史聊天区遗留字段；运行时改读配置中心/用户配置 session.decision_provider_id */
    decisionProviderId?: string
    [key: string]: any
}

/**
 * 输入消息状态
 */
export interface InputMessageState {
    clientSendId?: string
    content: string
    files: any[]
    knowledgeBaseIds?: string[]
    /**
     * 输入框等待响应标记。
     * 仅在作为「编辑中的输入态」时需要；由队列消息 / 立即发送路径临时构造的
     * 待发对象不携带该字段，故为可选。
     */
    isWaiting?: boolean
    skillNames?: string[]
    /** 是否开启深度思考（随消息透传给后端） */
    think?: boolean
    /** 是否开启联网搜索（随消息透传给后端） */
    search?: boolean
}

/**
 * 排队消息项（流式期间用户发送的消息进入队列）
 */
export interface QueuedMessage {
    id: string              // 前端生成的唯一 ID
    content: string         // 消息文本
    files: any[]            // 已上传的文件对象列表
    knowledgeBaseIds?: string[]
    skillNames?: string[]   // 显式选中的技能名（随队列消息透传）
    think?: boolean
    search?: boolean
    model?: string | null
    characterId?: string | null
    mode?: string | null
    mcpServerIds?: string
    error?: string
    createdAt: number       // 创建时间戳
    status: 'queued' | 'sending' | 'failed'  // 失败保留，等待用户确认后重试
}

/**
 * 会话状态（用于 Store）
 */
export interface SessionState {
    messages: any[]  // 使用 any 避免循环导入
    isStreaming: boolean
    isCompressing: boolean
    inputMessage: InputMessageState
    scrollPosition: number
    lastUpdated: number
    settings: SessionSettings
    title?: string
    messageQueue: QueuedMessage[]  // 排队消息列表
}

/**
 * 会话模型配置
 */
export interface SessionModel {
    id: string
    modelName: string
    providerId?: string
}

/**
 * 会话对象
 */
export interface Session {
    id: string
    title: string
    character: Character
    characterId: string
    modelId: string
    model?: SessionModel
    userId: string
    settings: SessionSettings
    createdAt: ISODateString
    updatedAt: ISODateString
    lastActiveAt?: ISODateString
    avatarUrl?: string
    
    // === Bot 会话专用字段 ===
    sessionType?: string      // "web" | "bot"
    botId?: string            // Bot 实例ID
    platform?: string         // 来源平台: 'qq', 'wechat'
    externalId?: string       // 外部会话标识,格式: "platform:type:nativeId"
    workspacePath?: string | null  // 自定义工作目录路径
    groupId?: string | null         // 会话分组ID
    archived?: boolean               // 是否已归档
    /** 逗号分隔的 MCP Server ID 串（会话级绑定，可为空串；与 ChatInput 的 split/join 口径一致） */
    mcpServerIds?: string
    // ==================================

    // === 侧边栏状态字段（后端注入或前端维护） ===
    isStreaming?: boolean     // 是否正在流式响应（后端注入）
    // ==================================

    // === 会话置顶/目标（前端维护，localStorage 持久化） ===
    pinned?: boolean          // 是否置顶
    goal?: string             // 会话目标
    // ==================================

    // === 子会话列表（后端注入） ===
    subSessions?: Session[]
    // ==================================
}

/**
 * 创建会话请求数据
 */
export interface CreateSessionRequest {
    characterId: string
    modelId?: string
    title?: string
    settings?: Partial<SessionSettings>
}

/**
 * 更新会话请求数据
 */
export interface UpdateSessionRequest {
    title?: string
    modelId?: string
    settings?: Partial<SessionSettings>
}

/**
 * 会话分组
 */
export interface SessionGroup {
    id: string
    name: string
    userId: string
    sortOrder: number
    createdAt: ISODateString
    updatedAt: ISODateString
}

/**
 * 会话列表响应
 */
export interface SessionListResponse {
    items: Session[]
    total: number
    page: number
    pageSize: number
    hasMore?: boolean
}

/**
 * 侧边栏批量加载响应：一次请求返回所有分组 + 各分组前 N 条会话
 */
export interface SidebarGroupSessions {
    groupId: string | null
    items: Session[]
    total: number
    hasMore: boolean
}

export interface SidebarSessionsResponse {
    groups: SessionGroup[]
    groupSessions: SidebarGroupSessions[]
}

/**
 * 会话管理（只读）查看范围。
 *
 * <p>与聊天入口的「我的会话」解耦：{@code all} 仅管理员可用，且服务端只读。</p>
 */
export type SessionManagementScope = 'mine' | 'all'

/** 会话管理归档筛选 */
export type SessionManagementArchive = 'all' | 'active' | 'archived'

/**
 * 会话管理列表项。
 *
 * <p>独立于 {@link Session}：管理视图只返回会话元信息，不含设置、工作目录、
 * MCP 绑定或任何凭据字段，避免把聊天侧的完整会话对象带进只读页面。</p>
 */
export interface SessionManagementItem {
    id: string
    title: string
    /** 归属账号编号；管理员查看全部用户时据此区分 */
    userId: string
    modelId: string
    characterId: string
    /** 是否已归档 */
    archived: boolean
    /** 创建时间（毫秒时间戳，缺失为 null） */
    createdAt: number | null
    /** 更新时间（毫秒时间戳，缺失为 null） */
    updatedAt: number | null
}

/** 会话管理分页结果；scope 为服务端确认后的范围，canViewAll 表示当前账号是否可切换全部用户 */
export interface SessionManagementPage {
    items: SessionManagementItem[]
    total: number
    page: number
    pageSize: number
    scope: SessionManagementScope
    canViewAll: boolean
}

/** 会话管理详情：会话元信息 + 已持久化消息总数 */
export interface SessionManagementDetail {
    session: SessionManagementItem
    messageCount: number
}

/** 会话管理消息：仅已持久化的只读正文 */
export interface SessionManagementMessage {
    id: string
    role: string
    content: string
    modelName: string
    createdAt: number | null
}

/** 会话管理消息分页结果 */
export interface SessionManagementMessagePage {
    items: SessionManagementMessage[]
    total: number
    page: number
    pageSize: number
}

/**
 * 搜索结果项（扩展 Session，附带匹配信息）
 */
export interface SearchSessionResult extends Session {
    matchType: 'title' | 'content'
    matchSnippet?: string
}

/**
 * 搜索响应（游标分页）
 */
export interface SearchSessionResponse {
    items: SearchSessionResult[]
    hasMore: boolean
    nextCursor: string | null
}
