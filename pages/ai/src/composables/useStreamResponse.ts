/**
 * 流式响应处理 Composable
 * 负责处理 SSE 流式响应的所有逻辑
 */

import { reactive, shallowReactive } from "vue";
import { useDebounceFn } from "@vueuse/core";
import { usePopup } from "@/composables/usePopup";
import { t } from "@/locales";
import { updateTokenStatsFromSSE } from "@/composables/useSessionTokenStats";
import { isWebChatModel, webChatEventSource } from "@/services/webChatClient";
import { ensurePlatformKeyForModel, platformOfModel } from "@/services/platformKey";
import { markConfirmationTaken } from "@/composables/useAgentApprovals";
import { describeStreamError } from "@/utils/streamErrorCopy";

// 类型定义
interface StreamingState {
  isStreaming: boolean;
  sessionId: string | null;
  currentMessageId: string | null;
}

interface ContentState {
  isStreaming: boolean;
  isThinking: boolean;
  isSearching?: boolean;
}

interface MessageContent {
  id: string;
  role: string;
  content: string | null;
  reasoningContent: string | null;
  additionalKwargs: any;
  metadata: Record<string, any>;
  createdAt: string;
  updatedAt: string;
  thinkingStartedAt: number | null;
  thinkingDurationMs: number | null;
  searchResults?: Array<{ title: string; url: string }>;
  searchQuery?: string;
  state: ContentState;
  _thinkingTimer?: ReturnType<typeof setInterval> | null;
  traceLog?: any[];
}

interface Message {
  id: string;
  role: string;
  contents: MessageContent[];
  parentId: string;
  currentVersionId?: string;
  state: ContentState;
  createdAt: string;
  /** 工具执行耗时合计（毫秒），流式期间采集 */
  toolDurationMs?: number | null;
  [key: string]: any;
}

/**
 * 本轮实际应答的路由信息（后端 create 事件下发）。
 *
 * <p>供应商 + 模型 + baseUrl。选了哪家模型就一定由哪家应答，出问题时（报了别家的
 * 配额/订阅错、模型串了）这条信息是最直接的判据，不必再去翻后端日志。</p>
 */
export interface StreamRouteInfo {
  model?: string;
  providerId?: string | null;
  providerName?: string;
  platform?: string;
  baseUrl?: string;
  providerResolved?: boolean;
}

interface StreamResponse {
  type: string;
  messageId?: string;
  turnsId?: string;
  contentId?: string;
  modelName?: string;
  route?: StreamRouteInfo;
  content?: string;
  reasoningContent?: string;
  toolCalls?: any[];
  toolCallsResponse?: any[];
  status?: string;
  results?: Array<{ title: string; url: string }>;
  query?: string;
  usage?: any;
  /** 本轮成本（turn_end 下发；后端无用量或费用非正时不下发） */
  cost?: { amount: string; currency: string };
  /** 会话预算快照（turn_end 下发；会话未设目标/预算时不下发） */
  budget?: {
    limitTokens: number;
    usedTokens: number;
    remainingTokens: number;
    exceeded: boolean;
  };
  finishReason?: string;
  error?: string;
  parentId?: string;
  contextStats?: {
    usedTokens: number;
    effectiveContextWindow: number;
    /** token 构成；后端按字符数估算下发，前端直接落库并展示在「上下文已用」卡片 */
    breakdown?: {
      systemPrompt?: number;
      summary?: number;
      userPrompt?: number;
      history?: number;
      tools?: number;
    };
  };
  retryReason?: "timeout" | "rate_limited" | "network_error";
  retryAttempt?: number;
  retryMaxAttempts?: number;
  retryDelayMs?: number;
  message?: string;
  trace?: any;
  // 人工确认（plan_exit）
  replyId?: string;
  confirmations?: Array<{
    toolCallId: string;
    toolName?: string;
    title?: string;
    description?: string;
  }>;
}

export function useStreamResponse(sessionStore: any, apiService: any) {
  const { toast } = usePopup();

  // ============================================
  // 内容缓冲与防抖 flush 机制
  // 将消抖从 MarkdownContent 组件迁移到数据层
  // 注意：content 是顺序出现的，一个完整结束后才会开始下一个，
  // 因此全局只需一个缓冲区和防抖函数即可
  // ============================================
  interface ContentBuffer {
    content: string;
    reasoningContent: string;
  }

  // 当前内容缓冲区（全局只有一个，因为 content 不会交错）
  let contentBuffer: ContentBuffer | null = null;
  let currentBufferContentId: string | null = null;

  // 总耗时计时器
  let streamStartTime: number | null = null;
  let baseTotalDurationMs: number = 0;
  let durationTimer: ReturnType<typeof setInterval> | null = null;

  function startDurationTimer(message: Message) {
    if (streamStartTime !== null) return;
    streamStartTime = Date.now();
    baseTotalDurationMs = message.totalDurationMs || 0;
    durationTimer = setInterval(() => {
      if (streamStartTime !== null) {
        message.totalDurationMs =
          baseTotalDurationMs + (Date.now() - streamStartTime);
      }
    }, 100);
  }

  function stopDurationTimer(message: Message | null) {
    if (durationTimer) {
      clearInterval(durationTimer);
      durationTimer = null;
    }
    if (message && streamStartTime !== null) {
      message.totalDurationMs =
        baseTotalDurationMs + (Date.now() - streamStartTime);
    }
    streamStartTime = null;
    baseTotalDurationMs = 0;
  }

  // 全局防抖 flush 函数
  const debouncedFlush = useDebounceFn(
    (message: Message, contentIndex: number) => {
      flushContent(message, contentIndex);
    },
    50,
  );

  /**
   * 将缓冲区的内容 flush 到响应式数据中
   */
  function flushContent(message: Message, contentIndex: number) {
    if (!contentBuffer || !message) return;

    const content = message.contents[contentIndex];
    if (!content) return;

    content.content = contentBuffer.content;
    content.reasoningContent = contentBuffer.reasoningContent;
  }

  /**
   * 强制 flush 并清理缓冲区（流结束时调用）
   */
  function forceFlushContent(message: Message, contentIndex: number) {
    flushContent(message, contentIndex);
    clearContentBuffer();
  }

  /**
   * 清理缓冲区
   */
  function clearContentBuffer() {
    contentBuffer = null;
    currentBufferContentId = null;
  }

  /**
   * 处理新消息创建
   */
  function handleNewMessage(
    response: StreamResponse,
    sessionId: string,
  ): { message: Message; contentIndex: number } {
    const { messageId, contentId, modelName, route } = response;
    const time = new Date().toISOString();

    // 创建新内容块
    const newContent = reactive<MessageContent>({
      id: contentId!,
      role: "assistant",
      content: null,
      reasoningContent: null,
      additionalKwargs: [],
      metadata: { modelName, route },
      createdAt: time,
      updatedAt: time,
      thinkingStartedAt: null,
      thinkingDurationMs: null,
      state: {
        isStreaming: true,
        isThinking: false,
      },
    });

    // 查找是否已存在该消息
    let existingMessage = sessionStore
      .getMessages(sessionId)
      .find((msg: Message) => msg.id === messageId);

    if (!existingMessage) {
      // 创建新消息 (使用 shallowReactive 减少响应式深度)
      existingMessage = reactive<Message>({
        id: messageId!,
        role: "assistant",
        contents: [newContent],
        parentId: response.parentId || "",
        sessionId,
        state: {
          isStreaming: true,
          isThinking: false,
        },
        createdAt: time,
      });
      sessionStore.getMessages(sessionId).push(existingMessage);

      // 新版本：更新用户消息的 currentVersionId 指向新创建的 assistant 消息
      const parentMessage = sessionStore
        .getMessages(sessionId)
        .find((msg: Message) => msg.id === response.parentId);
      if (parentMessage && parentMessage.role === "user") {
        parentMessage.currentVersionId = messageId!;
      }
    } else {
      console.log("Message already exists, pushing new content");
      existingMessage.contents.push(newContent);
      existingMessage.state = {
        isStreaming: true,
        isThinking: false,
      };
    }
    return {
      message: existingMessage,
      contentIndex: existingMessage.contents.length - 1,
    };
  }

  /**
   * 处理 update 事件（断点恢复／刷新重连）
   *
   * 复用已有消息和内容块；**本地没有时现场创建占位**，而不是跳过。
   *
   * 【为什么不能跳过，2026-10-08 实测】后端不依赖客户端连接（实验中 3 秒掐断后
   * `isRunning=true`，40 秒后助手消息 +1 照常落库），但刷新会把本地 store 清空，
   * 而这条助手消息**尚未落库** → 之前的两处 `skipping` 会把整条新回复吞掉，
   * 用户表现就是「重新生成时刷新页面，AI 回复数据没了」。
   */
  function handleUpdateMessage(
    response: StreamResponse,
    streamingSessionId: string,
  ): { message: Message; contentIndex: number } | null {
    let existingMessage = sessionStore
      .getMessages(streamingSessionId)
      .find((msg: Message) => msg.id === response.messageId);

    if (!existingMessage && response.messageId) {
      // 刷新重连：后端仍在生成，但本地还没有这条助手消息 → 建占位，接住后续增量
      const placeholder = {
        id: response.messageId,
        role: 'assistant',
        contents: [],
        state: { isStreaming: true, isThinking: false },
      } as unknown as Message;
      sessionStore.addMessage(streamingSessionId, placeholder);
      console.info('[subscribe] 本地缺少消息，已建占位以接住增量:', response.messageId);
      existingMessage = placeholder;
    }

    if (!existingMessage) {
      console.warn('[subscribe] Message not found and no messageId, skipping:', response);
      return null;
    }

    // 查找对应的内容块；缺失则补一个内容块（同上，不能跳过）
    let existingContentIndex = existingMessage.contents.findIndex(
      (c: MessageContent) => c.id === response.contentId,
    );
    if (existingContentIndex < 0) {
      existingMessage.contents.push({
        id: response.contentId,
        content: '',
        // 补占位时一并带上路由信息：重连场景下 create 事件可能已经错过，
        // 若此处不带，后面不会再有事件补上，提示就会缺失。
        metadata: { modelName: response.modelName, route: response.route },
        state: { isStreaming: true, isThinking: false },
      } as unknown as MessageContent);
      existingContentIndex = existingMessage.contents.length - 1;
      console.info('[subscribe] 本地缺少内容块，已补占位:', response.contentId);
    }

    // 更新消息状态为流式中
    existingMessage.state = {
      isStreaming: true,
      isThinking: false,
    };

    return {
      message: existingMessage,
      contentIndex: existingContentIndex,
    };
  }

  /**
   * 处理思考事件
   */
  function handleThink(
    content: MessageContent,
    thinkingContent: string,
    message: Message,
    contentIndex: number,
  ): void {
    // 重试成功后收到新内容，清除重试提示
    if (content.metadata?.retryInfo) {
      delete content.metadata.retryInfo;
    }
    // 首次收到 think 事件，记录开始时间并启动计时器
    if (!content.state.isThinking) {
      content.state.isThinking = true;
      content.thinkingStartedAt = Date.now();

      // 启动实时计时器，每 100ms 更新一次
      content._thinkingTimer = setInterval(() => {
        if (content.thinkingStartedAt) {
          content.thinkingDurationMs = Date.now() - content.thinkingStartedAt;
        }
      }, 100);
    }

    // 流式期间：写入缓冲区，通过防抖 flush 更新
    if (!contentBuffer || currentBufferContentId !== content.id) {
      contentBuffer = {
        content: content.content || "",
        reasoningContent: "",
      };
      currentBufferContentId = content.id;
    }
    contentBuffer.reasoningContent = thinkingContent;
    debouncedFlush(message, contentIndex);
  }

  /**
   * 处理思考结束
   */
  function handleThinkEnd(content: MessageContent): void {
    if (content.state.isThinking) {
      content.state.isThinking = false;

      // 停止计时器并计算最终时长
      if (content._thinkingTimer) {
        clearInterval(content._thinkingTimer);
        content._thinkingTimer = null;
      }

      if (content.thinkingStartedAt) {
        content.thinkingDurationMs = Date.now() - content.thinkingStartedAt;
      }
    }
  }

  /**
   * 处理在线检索事件（searching / done）
   */
  function handleSearch(
    content: MessageContent,
    status: string,
    query: string | undefined,
    results: Array<{ title: string; url: string }> | undefined,
  ): void {
    if (status === "searching") {
      content.state.isSearching = true;
      content.searchQuery = query;
      return;
    }
    if (status === "done") {
      content.state.isSearching = false;
      content.searchQuery = query ?? content.searchQuery;
      content.searchResults = results ?? [];
    }
  }

  /**
   * 处理工具调用（增量更新）
   */
  function handleToolCall(content: MessageContent, toolCalls: any[]): void {
    // 初始化 metadata
    if (!content.metadata) {
      content.metadata = {};
    }
    if (!content.metadata.toolCalls) {
      content.metadata.toolCalls = [];
    }

    // 累加增量的 toolCalls
    for (const toolCall of toolCalls) {
      const index = toolCall.index;

      // 查找是否已存在该索引的工具调用
      let existingToolCall = content.metadata.toolCalls.find(
        (tc: any) => tc.index === index,
      );

      if (!existingToolCall) {
        // 如果是新的工具调用，添加到列表
        content.metadata.toolCalls.push({
          id: toolCall.id,
          index: toolCall.index,
          type: toolCall.type,
          name: toolCall.name,
          arguments: toolCall.arguments || "",
          metadata: {},
        });
      } else {
        // 如果已存在，累加参数字符串
        if (toolCall.arguments !== null && toolCall.arguments !== undefined) {
          existingToolCall.arguments += toolCall.arguments;
        }
      }
    }
  }

  /**
   * 处理工具调用响应
   * 从 tool_calls_response 事件接收执行结果，更新到 toolCalls metadata 中
   */
  function handleToolCallsResponse(
    content: MessageContent,
    toolCallsResponse: any[],
  ): void {
    if (!content.metadata) {
      content.metadata = {};
    }
    content.metadata.toolCallsResponse = toolCallsResponse;

    // 同步工具执行结果状态到 toolCalls（流式期间即时显示 outcome 图标）
    if (
      toolCallsResponse &&
      toolCallsResponse.length > 0 &&
      content.metadata.toolCalls
    ) {
      for (let i = 0; i < toolCallsResponse.length; i++) {
        const outcome = toolCallsResponse[i]?.outcome;
        if (outcome && content.metadata.toolCalls[i]) {
          content.metadata.toolCalls[i].outcome = outcome;
        }
      }
    }
  }

  /**
   * 处理文本内容
   */
  function handleText(
    content: MessageContent,
    responseContent: string,
    message: Message,
    contentIndex: number,
  ): void {
    // 重试成功后收到新内容，清除重试提示
    if (content.metadata?.retryInfo) {
      delete content.metadata.retryInfo;
    }
    // 流式期间：写入缓冲区，通过防抖 flush 更新
    if (!contentBuffer || currentBufferContentId !== content.id) {
      contentBuffer = {
        content: "",
        reasoningContent: content.reasoningContent || "",
      };
      currentBufferContentId = content.id;
    }
    contentBuffer.content = responseContent;
    debouncedFlush(message, contentIndex);
  }

  /**
   * 处理流式完成事件
   */
  function handleStreamFinish(
    response: StreamResponse,
    message: Message | null,
    contentIndex: number | undefined,
  ): void {
    if (!message || contentIndex === undefined) {
      return;
    }

    const content = message.contents[contentIndex];

    // finish 携带完整内容时，直接覆盖（天然聚合）
    if (response.content !== undefined) {
      content.content = response.content;
    }
    if (response.reasoningContent !== undefined) {
      content.reasoningContent = response.reasoningContent;
    }

    const metadata = content.metadata || {};

    if (response.toolCalls && response.toolCalls.length > 0) {
      metadata.toolCalls = response.toolCalls.map((tc: any) => ({
        id: tc.id,
        index: tc.index,
        type: tc.type,
        name: tc.name,
        arguments: tc.arguments || "",
        metadata: tc.metadata || {},
      }));
    }

    // 保存 usage 信息到 metadata.usage
    if (response.usage) {
      metadata.usage = response.usage;
    }

    // 上游 finishReason（end_turn/stop 等）留在 content 供审计
    if (response.finishReason) {
      metadata.finishReason = response.finishReason;
    }

    content.metadata = metadata;

    // 正常结束，强制 flush 缓冲区内容并清理
    forceFlushContent(message, contentIndex);

    // SSE finish 携带的上下文统计，直接更新环形指示器并落库到会话
    if (response.contextStats) {
      updateTokenStatsFromSSE(response.contextStats, message?.sessionId ?? null);
    }

    // 更新状态
    content.state.isStreaming = false;
    content.state.isThinking = false;
    content.state.isSearching = false;
  }

  /**
   * 处理 turn_end 事件：整个 ReAct 循环结束
   * 更新 Message 级别 metadata（finishReason/errorDetail/usage），不触碰 content
   */
  function handleTurnEnd(
    response: StreamResponse,
    message: Message | null,
  ): void {
    if (!message) return;

    // 写入 Message 级别 metadata
    const msgMeta = message.metadata || {};
    if (response.finishReason) {
      msgMeta.finishReason = response.finishReason;
    }
    if (response.error) {
      msgMeta.errorDetail = response.error;
    }
    if (response.usage) {
      msgMeta.usage = response.usage;
    }
    // 本轮成本与会话预算快照（B1/B4）：后端 turn_end 下发才写；缺省即「后端无数据」，
    // 不在前端伪造 0 / 100% 之类的占位值
    if (response.cost) {
      msgMeta.cost = response.cost;
    }
    if (response.budget) {
      msgMeta.budget = response.budget;
    }
    message.metadata = msgMeta;

    // 停止总耗时计时器
    stopDurationTimer(message);

    // 更新会话流状态
    if (response.contextStats) {
      updateTokenStatsFromSSE(response.contextStats, message?.sessionId ?? null);
    }
  }

  /**
   * 处理流式响应错误
   */
  function handleStreamCatchError(
    error: Error,
    message: Message | null,
    contentIndex: number | undefined,
  ): void {
    if (error.name !== "AbortError") {
      console.error("Error during streaming:", error);
      if (message && contentIndex !== undefined) {
        // 脱敏 + 保留已收进度：不直接把原始 error.message（可能含 502/连接栈/上游 JSON）
        // 覆盖正文，而是把可读错误文案「追加」到已收到的内容之后（P0-D② 保留已收进度）。
        const copy = describeStreamError(error);
        const content = message.contents[contentIndex];
        content.content = (content.content ? `${content.content}\n\n` : "") + `[${copy.title}] ${copy.detail}`;
      }

      throw error;
    }
  }

  /**
   * 清理流式响应状态
   */
  function cleanupStreaming(
    sessionId: string,
    message: Message | null,
    contentIndex: number,
  ): void {
    if (message) {
      const msgState = message.state;
      msgState.isStreaming = false;
      msgState.isThinking = false;
      msgState.isSearching = false;

      // 清理计时器，防止内存泄漏
      const content = message.contents[contentIndex];
      if (content?._thinkingTimer) {
        clearInterval(content._thinkingTimer);
        content._thinkingTimer = null;
      }

      // 强制 flush 并清理缓冲区
      if (content) {
        forceFlushContent(message, contentIndex);
        if (content.state) {
          content.state.isStreaming = false;
          content.state.isThinking = false;
          content.state.isSearching = false;
        }
        content.updatedAt = new Date().toISOString();
      }
    }

    // 停止总耗时计时器（中止/异常时确保写入部分时长）
    stopDurationTimer(message);

    sessionStore.setSessionIsStreaming(sessionId, false);
  }

  /**
   * 处理流式事件循环（所有流式场景共用）
   */
  async function processStreamLoop(
    streamingSessionId: string,
    regenerationMode: "regenerate" | "resume" | "subscribe" | null,
    assistantMessageId: string | null,
    userMessage?: {
      id?: string;
      content?: string;
      files?: string[];
      /** 附件元数据（TurnItem 渲染形状）：web 推理落库 + 用户气泡附件展示共用 */
      filesMeta?: any[];
      replaceMessageId?: string;
      knowledgeBaseIds?: string[];
    },
    lastContentId?: string | null,
    think?: boolean,
    search?: boolean,
    model?: string | null,
    skillNames?: string[],
    characterId?: string | null,
    mcpServerIds?: string,
    mode?: string | null,
    onAccepted?: () => Promise<void> | void,
  ): Promise<void> {
    // 平台访问密钥门禁：web:/onnx: 模型开聊前先经后端 /v2/platform-keys/verify 校验
    // （安全校验在后端，前端只把用户输入的密钥送后端比对）。用户取消输入或校验
    // 未通过时直接返回：此时尚未置流式状态、尚未插入乐观用户消息，界面零残留。
    if (model && platformOfModel(model)) {
      const allowed = await ensurePlatformKeyForModel(model);
      if (!allowed) throw Object.assign(new Error('本次发送已取消'), { streamAccepted: false });
    }
    sessionStore.setSessionIsStreaming(streamingSessionId, true);

    // 【本地乐观渲染用户消息，2026-10-21】用户按发送／点「AI 建议的下一步」之后，
    // 必须**立刻**看到自己发出去的那一条，而不是等后端把 user_message 回显回来。
    // 之前只依赖回显，且回显还带一道「与上一条用户消息同文即丢弃」的内容去重 ——
    // 连点同一条建议（后端据上下文重新联想出的是同一句话）时，消息只在后端落库、
    // 界面上根本不显示（用户报障原话：点了建议会话列表里根本不显示，
    // 而这个动作本来就只是发一条用户消息）。
    // 这里先插一条本地消息（id 以 local-user- 开头、带 _localPending 标记），
    // 后端回显到达时就地认领真实 id（见下方 user_message 分支），不会多出一行；
    // 发送失败／被会话忙拒绝时由 finally 兜底删除，界面上不会留一条假的记录。
    // 仅在「新发送」时乐观插入：重答/订阅（regenerationMode 非空）传的是既有消息的 id，
    // 那条已经在列表里了，再插一条就会重复。
    if (
      regenerationMode == null &&
      (userMessage?.content?.trim() || userMessage?.filesMeta?.length)
    ) {
      const localId = `local-user-${Date.now()}`;
      sessionStore.addMessage(streamingSessionId, {
        id: localId,
        role: "user",
        contents: [
          {
            id: `${localId}-content`,
            content: userMessage.content,
            state: { isStreaming: false },
            ...(userMessage.filesMeta?.length
              ? { files: userMessage.filesMeta }
              : {}),
          },
        ],
        state: { isStreaming: false },
        _localPending: true,
      } as any);
    }

    let message: Message | null = null;
    let contentIndex = 0;
    // user_message 认领后本地用户消息的真实 id（web 推理落库回填时按它查找）
    let claimedUserId: string | null = null;
    let streamAccepted = false;
    // 修复：添加标志位，确保一次流式会话只更新一次时间戳
    let hasUpdatedActiveTime = false;
    // 工具执行阶段计时：tool_call 到达时开始，tool_calls_response 到达时结算
    let toolPhaseStart: number | null = null;
    // 上一条工具 trace：判断「还是不是同一次工具调用」（同名工具可能连续调用多次）
    let lastToolTrace: { name: string; ended: boolean } | null = null;

    try {
      let responseContent = "";
      let thinkingContent = "";

      // 思考强度档位：取会话设置（'default'/空 = 不传，交由各厂商默认）。
      // 直接读 store，省掉把档位参数一路透传穿过 4 层调用签名。
      const sessionEffort = sessionStore.getSessionSetting(streamingSessionId, 'thinkingEffort')
      const chatParams: any = {
        sessionId: streamingSessionId,
        regenerationMode,
        assistantMessageId,
        lastContentId,
        think,
        search,
        model,
        skillNames,
        characterId,
        mcpServerIds,
        mode,
      };
      // 'default'/'none'/空 = 不传档位（保持后端"不传即各厂商默认"的语义）
      if (sessionEffort && sessionEffort !== 'default' && sessionEffort !== 'none') {
        chatParams.thinkingEffort = sessionEffort
      }
      if (userMessage) {
        chatParams.userMessage = userMessage;
      }

      // Web 浏览器推理：模型脚本在前端动态加载、浏览器里推理，不回源后端对话接口。
      // 事件序列与后端 SSE 同构（create → text* → finish），复用下面同一循环。
      const eventSource = isWebChatModel(chatParams.model)
        ? webChatEventSource(chatParams)
        : apiService.chat(chatParams);

      for await (const response of eventSource) {
        if (!streamAccepted && (response.type === 'user_message' || response.type === 'create')) {
          streamAccepted = true;
          await onAccepted?.();
        }
        // 修复：实时检测并保存 usage，不等待 finish 事件
        // 这样即使被取消或发生异常，已接收到的 usage 也不会丢失
        if (response.usage && message && contentIndex !== undefined) {
          const content = message.contents[contentIndex];
          content.metadata = {
            ...content.metadata,
            usage: response.usage,
          };
        }

        if (response.type === "retry") {
          if (message && contentIndex !== undefined) {
            const content = message.contents[contentIndex];
            if (content) {
              content.metadata = {
                ...content.metadata,
                retryInfo: {
                  reason: response.retryReason,
                  attempt: response.retryAttempt,
                  maxRetries: response.retryMaxAttempts,
                  message: response.message,
                },
              };
              // 重置 thinking 状态（重试 = 重新开始）
              content.state.isThinking = false;
              if (content._thinkingTimer) {
                clearInterval(content._thinkingTimer);
                content._thinkingTimer = null;
              }
            }
          }
          continue;
        }

        if (response.type === "finish") {
          handleStreamFinish(response, message, contentIndex);
          responseContent = "";
          thinkingContent = "";
          continue;
        }

        if (response.type === "turn_end") {
          handleTurnEnd(response, message);
          responseContent = "";
          thinkingContent = "";
          continue;
        }

        if (response.type === "user_message") {
          // 后端广播的用户消息（每个流开头必发一次）。
          //
          // 【为什么不能再按内容去重，2026-10-21】这里原来还有一道兜底判断：
          // 「与现存最后一条用户消息同文，即视为重答回放出来的副本，丢弃」。
          // 它会把**用户真的重复发出的同一句话**当成副本吞掉 —— 点「AI 建议的下一步」正是
          // 这种场景：建议由后端据上下文联想生成，常常与上一条用户消息一字不差，
          // 于是消息只在后端落库、界面上根本不显示（用户报障原话：
          // 「点击 AI 建议的下一步的选项，会话列表里根本不显示，这个不就是简单的发送用户信息么」）。
          //
          // 回放帧的去重由下面的 id 判断独立承担，不需要内容兜底：
          // 后端重答回放时沿用既有用户消息的真实数字主键（见 ChatStreamOrchestrator.execute
          // 里 userMsg.put("id", userMessageId) 的说明），id 必然命中，不会多出一行；
          // 而新发送的消息 id 是新生成的，永远不命中，必须显示。
          const userMsg = response.userMessage;
          if (userMsg?.id) {
            const existing = sessionStore.getMessages(streamingSessionId);
            const dupById = existing.some((msg: Message) => msg.id === userMsg.id);
            if (!dupById) {
              // 本地乐观插入的那条：就地认领后端 id，而不是再插一条（避免出现两行）
              const pending = [...existing]
                .reverse()
                .find((msg: Message) => msg.role === "user" && (msg as any)._localPending);
              if (pending) {
                (pending as any).id = userMsg.id;
                (pending as any)._localPending = false;
                claimedUserId = userMsg.id;
                if (userMsg.contents?.length) {
                  pending.contents = userMsg.contents;
                }
              } else {
                sessionStore.addMessage(streamingSessionId, userMsg);
              }
            }
          }
          continue;
        }

        if (response.type === "create") {
          const result = handleNewMessage(response, streamingSessionId);
          message = result.message;
          contentIndex = result.contentIndex;
          toolPhaseStart = null;

          startDurationTimer(message);

          // 修复：仅在第一个 create 事件时更新时间戳，避免工具调用多轮次导致重复更新
          if (!hasUpdatedActiveTime) {
            sessionStore.updateSessionLastActiveTime(
              streamingSessionId,
              new Date().toISOString(),
            );
            hasUpdatedActiveTime = true;
          }

          continue;
        }

        // 【断点恢复】处理 update 事件（resume 模式下更新已有消息）
        if (response.type === "update") {
          const result = handleUpdateMessage(response, streamingSessionId);
          if (result) {
            message = result.message;
            contentIndex = result.contentIndex;
            toolPhaseStart = null;

            startDurationTimer(message);

            if (!hasUpdatedActiveTime) {
              sessionStore.updateSessionLastActiveTime(
                streamingSessionId,
                new Date().toISOString(),
              );
              hasUpdatedActiveTime = true;
            }
          }
          continue;
        }

        if (response.type === "think") {
          thinkingContent += response.reasoningContent;
          if (message)
            handleThink(
              message.contents[contentIndex],
              thinkingContent,
              message,
              contentIndex,
            );
          continue;
        }

        // 思考结束后重置状态
        if (
          message?.contents[contentIndex]?.state?.isThinking &&
          response.type !== "think"
        ) {
          handleThinkEnd(message.contents[contentIndex]);
        }

        // 处理在线检索
        if (response.type === "search") {
          if (message)
            handleSearch(
              message.contents[contentIndex],
              response.status || "done",
              response.query,
              response.results,
            );
          continue;
        }

        // 处理工具调用（增量更新）
        if (response.type === "tool_call") {
          if (toolPhaseStart === null) toolPhaseStart = Date.now();
          handleToolCall(message!.contents[contentIndex], response.toolCalls);
          continue;
        }

        // 处理工具调用结果（一次性接收）
        if (response.type === "tool_calls_response") {
          if (toolPhaseStart !== null && message) {
            message.toolDurationMs =
              (message.toolDurationMs || 0) + (Date.now() - toolPhaseStart);
            toolPhaseStart = null;
          }
          handleToolCallsResponse(
            message!.contents[contentIndex],
            response.toolCallsResponse,
          );
          continue;
        }

        // 人工确认（plan_exit）：挂到当前助手内容，渲染批准/拒绝卡片
        if (response.type === "confirmation") {
          if (message && contentIndex !== undefined) {
            const content = message.contents[contentIndex];
            if (content) {
              // 清掉可能残留的确认终态：新一轮确认必须重新判为「未决」，
              // 否则动作条会因 status=approved 直接跳过 waiting。
              const existing = content.metadata?.confirmationRequest;
              if (existing && existing.replyId !== response.replyId) {
                delete content.metadata.confirmationRequest;
              }
              content.metadata = {
                ...content.metadata,
                confirmationRequest: {
                  replyId: response.replyId,
                  items: response.confirmations || [],
                },
              };
              // 确认卡接管该 replyId：审批聚合层不再为同一单据渲染审批卡（防双卡）
              markConfirmationTaken(response.replyId);
            }
          }
          continue;
        }

        // 处理执行轨迹（agentscope 全量日志）
        if (response.type === "trace") {
          if (message && contentIndex !== undefined) {
            const content = message.contents[contentIndex];
            if (content) {
              if (!Array.isArray(content.traceLog)) {
                content.traceLog = [];
              }
              content.traceLog.push(response.trace);

              // 智能体路径**不发 tool_call 事件**，工具信息只走 trace。
              // 若不在这里聚合，流式期间工具行恒为空 —— 只有刷新后由后端
              // （AiSessionController 从 confirmation 的 toolTraces 合成）才补出来，
              // 表现为「流式中看不到任何工具、刷新后突然出现」。
              // 聚合口径与后端逐条对齐：tool_call 开新行，tool_args / tool_result 归位，
              // 失败判定看 tool_result 的真实内容（绝不无条件写 success）。
              const tr: any = response.trace;
              const toolName = tr?.toolName;
              if (toolName) {
                // 同一工具连续多次调用：上一条 trace 不是工具结束标记（spanEnd），
                // 说明仍在同一次调用里（tool_call → tool_args → tool_result 片段 → spanEnd）。
                const continueSameCall = !!lastToolTrace && lastToolTrace.name === toolName && !lastToolTrace.ended;
                lastToolTrace = { name: toolName, ended: !!tr.spanEnd };
                if (!content.metadata) {
                  content.metadata = {} as any;
                }
                if (!Array.isArray(content.metadata.toolCalls)) {
                  content.metadata.toolCalls = [];
                }
                const rows = content.metadata.toolCalls as any[];
                const kind = tr.kind || '';
                let row: any = rows.length > 0 ? rows[rows.length - 1] : null;
                // 一次 run 里同一个工具会被调用多次：只看「最后一行是否同名」会把
                // 第二次调用误判成第一行的参数/结果。以「上一次是否已结束」为边界。
                const insideCall = !!row && continueSameCall;
                if (!row || kind === 'tool_call' || !insideCall) {
                  row = {
                    name: toolName,
                    arguments: kind === 'tool_args' ? (tr.text || '') : '',
                    outcome: kind === 'tool_result' && tr.spanEnd ? 'success' : undefined,
                  };
                  rows.push(row);
                  content.metadata.toolIteration = (content.metadata.toolIteration || 0) + 1;
                } else if (kind === 'tool_args') {
                  row.arguments = tr.text || '';
                } else if (kind === 'tool_result') {
                  // 增量片段（ToolResultTextDeltaEvent）：边跑边看；span 结束标记
                  // （spanEnd，text=工具执行完成）不拼进结果，否则末尾会多一句噪音。
                  if (tr.spanEnd) {
                    if (row.outcome === undefined) row.outcome = 'success';
                  } else {
                    const txt = String(tr.text || '');
                    row.result = String(row.result || '') + txt;
                    row.outcome =
                      String(row.result).startsWith('Error') || String(row.result).includes('validation failed')
                        ? 'failed'
                        : 'success';
                  }
                }
                // 单次工具耗时：结束 trace 由后端 spanEnd 产出，同一行就带
                // 「开始时刻(timestamp) + 结束时刻(endTimestamp)」，相减即得耗时。
                // 必须落到 metadata.durationMs —— MessageToolCalls.durationFor()
                // 只读 metadata，放在行顶层等于没写，流式期间工具行仍看不到秒数。
                const endTs = Number(tr.endTimestamp || 0);
                const startTs = Number(tr.timestamp || 0);
                if (row && tr.spanEnd && endTs > startTs) {
                  row.metadata = { ...(row.metadata || {}), durationMs: endTs - startTs };
                }
              }
            }
          }
          continue;
        }

        // 处理文本内容
        if (response.type === "text") {
          responseContent = responseContent + response.content;
          handleText(
            message!.contents[contentIndex],
            responseContent,
            message!,
            contentIndex,
          );
          continue;
        }

        // 处理压缩开始事件
        if (response.type === "compression_start") {
          sessionStore.setSessionIsCompressing(streamingSessionId, true);
          toast.info(response.content || t("chat.stream.compressing"));
          continue;
        }

        // 处理压缩错误事件
        if (response.type === "compression_error") {
          sessionStore.setSessionIsCompressing(streamingSessionId, false);
          toast.error(response.content || t("common.error.operationFailed"));
          continue;
        }

        // 注意：sub_agent_start / sub_agent_finish 事件通过 SessionEventsService
        // 全局广播（SSE 用户级事件流），不经过消息流，因此此处无需处理。
      }

      // web 浏览器推理：不经过后端 SSE 编排，推理成功后把本轮「用户消息 + 助手回复」
      // 补记进会话历史（见 importWebTurn）。重答/订阅复用既有消息，不重复导入。
      // 走到这里说明流正常结束（中止/异常会进 catch，不落库半截对话）。
      if (
        isWebChatModel(chatParams.model) &&
        regenerationMode == null &&
        message
      ) {
        void importWebTurn(streamingSessionId, userMessage, message, contentIndex, chatParams.model, claimedUserId);
      }
    } catch (error) {
      if (error instanceof Error) Object.assign(error, { streamAccepted });
      handleStreamCatchError(error as Error, message, contentIndex);
      console.error("stream error:", error);
      throw error; // 重新抛出错误，由调用者处理
    } finally {
      // 流结束仍处于工具执行阶段：把未结算的工具耗时并入消息
      if (toolPhaseStart !== null && message) {
        message.toolDurationMs = (message.toolDurationMs || 0) + (Date.now() - toolPhaseStart);
        toolPhaseStart = null;
      }
      // 乐观插入的用户消息若始终没被后端回显认领（发送失败、被会话忙拒绝、连接断开），
      // 就从列表里删掉 —— 界面上不能留一条后端并不存在的记录。
      sessionStore
        .getMessages(streamingSessionId)
        .filter((m: Message) => (m as any)._localPending)
        .forEach((m: Message) => sessionStore.deleteMessage(streamingSessionId, m.id));
      cleanupStreaming(streamingSessionId, message, contentIndex);
    }
  }

  /**
   * 处理完整的流式响应（用于 regenerate / continue / subscribe 等场景）
   *
   * 与 processStreamWithCreate 的区别：
   * - 不创建新消息，只接收已有流的广播事件
   * - subscribe 模式下如果无活跃流，后端返回 NO_ACTIVE_STREAM 错误
   */
  async function processStream(
    streamingSessionId: string,
    regenerationMode: "regenerate" | "resume" | "subscribe" | null = null,
    assistantMessageId: string | null = null,
    userMessageId?: string | null,
    lastContentId?: string | null,
    model?: string | null,
    characterId?: string | null,
  ): Promise<void> {
    const userMessage = userMessageId ? { id: userMessageId } : undefined;
    await processStreamLoop(
      streamingSessionId,
      regenerationMode,
      assistantMessageId,
      userMessage,
      lastContentId,
      undefined,
      undefined,
      // 重新回答/继续必须带上会话模型：不传时后端解析不到会回落到默认模型，
      // 而默认模型未配置真实凭据时会退化到 MemoryChatClient（“内存模式”模拟回答），
      // 表现为「点重新回答，模型变成 gpt-4o 且返回模拟答案」。
      model,
      undefined,
      characterId,
    );
  }

  /**
   * 处理完整的流式响应（合并消息创建和流式启动）
   *
   * 后端会在启动流时自动创建消息，实现原子性。
   */
  async function processStreamWithCreate(
    streamingSessionId: string,
    content: string,
    fileIds: string[],
    replaceMessageId: string | null = null,
    knowledgeBaseIds?: string[],
    think?: boolean,
    search?: boolean,
    model?: string | null,
    skillNames?: string[],
    characterId?: string | null,
    mcpServerIds?: string,
    mode?: string | null,
    /** 附件元数据（TurnItem 渲染形状）：随 userMessage 透传给 web 推理链路 */
    filesMeta?: any[],
    onAccepted?: () => Promise<void> | void,
  ): Promise<void> {
    await processStreamLoop(streamingSessionId, null, null, {
      content,
      files: fileIds,
      filesMeta,
      replaceMessageId: replaceMessageId || undefined,
      knowledgeBaseIds,
    }, null, think, search, model, skillNames, characterId, mcpServerIds, mode, onAccepted);
  }

  /**
   * web 浏览器推理落库：推理成功后把本轮「用户消息 + 助手回复」经
   * POST /v2/sessions/{id}/messages/import 补记进会话历史。
   *
   * <p>web 推理在前端执行，后端看不到这轮对话；不补记则刷新后整轮消失。
   * 成功后把后端真实主键回填到本地消息（parentId 同步改挂，保证重新回答/
   * 分叉/删除等按 id 的操作在本次页面会话里也能直接用）；失败只告警，
   * 不影响本次前端会话。</p>
   */
  async function importWebTurn(
    sessionId: string,
    userMessage: { id?: string; content?: string; files?: string[]; filesMeta?: any[] } | undefined,
    assistantMessage: Message,
    assistantContentIndex: number,
    modelId?: string | null,
    claimedUserId?: string | null,
  ): Promise<void> {
    try {
      const payload: any[] = [];
      const userText = String(userMessage?.content ?? "");
      if (userText.trim() || (userMessage?.filesMeta?.length ?? 0) > 0) {
        payload.push({
          role: "user",
          content: userText,
          files: userMessage?.filesMeta ?? [],
        });
      }
      const assistantText = String(
        assistantMessage?.contents?.[assistantContentIndex]?.content ?? "",
      );
      if (assistantText.trim()) {
        const rawModel = String(modelId ?? "");
        payload.push({
          role: "assistant",
          content: assistantText,
          modelName: rawModel.startsWith("web:") ? rawModel.slice(4) : rawModel,
        });
      }
      if (!payload.length) return;

      // messageApi 等领域模块经 Object.assign 混入 ApiService.prototype，
      // 实例上直接调用 importMessages（apiService.messageApi 属性并不存在）。
      const res: any = await apiService.importMessages(sessionId, payload);
      const rows: any[] = Array.isArray(res?.items) ? res.items : [];
      const userRow = rows.find((r) => r?.role === "user");
      const assistantRow = rows.find((r) => r?.role === "assistant");
      const localUserId = claimedUserId || userMessage?.id;
      const localUser = sessionStore
        .getMessages(sessionId)
        .find((m: Message) => m.id === localUserId);
      if (userRow?.id && localUser) {
        localUser.id = String(userRow.id);
      }
      if (assistantRow?.id) {
        const assistantId = String(assistantRow.id);
        // create 帧把用户消息的 currentVersionId 指向助手的本地临时 id（web-*）；
        // 回填后端主键后必须同步改指，否则 TurnItem.activeAssistant 按旧 id
        // find 落空返回 undefined，助手气泡（含结果图）会整体从界面上消失。
        if (localUser?.currentVersionId) {
          localUser.currentVersionId = assistantId;
        }
        assistantMessage.id = assistantId;
        if (userRow?.id) assistantMessage.parentId = String(userRow.id);
      }
    } catch (error) {
      console.warn("[web-chat] 会话消息落库失败（不影响本次会话）:", error);
    }
  }

  /**
   * 人工确认恢复：批准/拒绝后用决策再次驱动 Agent，并处理恢复后的流。
   *
   * 恢复流以 create 帧开始（新的助手消息承载 BUILD 执行），批准卡片保留在
   * 规划轮的（空）气泡中。
   */
  async function processResume(
    streamingSessionId: string,
    req: {
      replyId: string;
      decisions: Array<{ toolCallId: string; confirmed: boolean; mode?: string }>;
      model?: string;
      characterId?: string | null;
      think?: boolean;
      feedback?: string;
    },
  ): Promise<void> {
    // 平台访问密钥门禁：同 processStreamLoop，web:/onnx: 模型先经后端校验
    if (req.model && platformOfModel(req.model)) {
      const allowed = await ensurePlatformKeyForModel(req.model);
      if (!allowed) return;
    }
    sessionStore.setSessionIsStreaming(streamingSessionId, true);

    let message: Message | null = null;
    let contentIndex = 0;

    // 决策结果：用于把旧卡片标记为终态
    const isApproved = req.decisions.some((d) => d.confirmed);

    // 找到当前已渲染、携带该 replyId 的待批助手消息，
    // 取其 parentId（当前渲染的用户消息 id）作为恢复新消息的挂载点
    let liveParentId = "";
    let pendingAssistant: Message | null = null;
    for (const m of sessionStore.getMessages(streamingSessionId)) {
      if (
        m.role === "assistant" &&
        (m.contents || []).some(
          (c: MessageContent) =>
            c.metadata?.confirmationRequest?.replyId === req.replyId,
        )
      ) {
        pendingAssistant = m;
        break;
      }
    }
    if (pendingAssistant) {
      liveParentId = pendingAssistant.parentId || "";
      // 本单据由确认卡决议：审批聚合层同步移除对应审批卡（幂等，防双卡）
      markConfirmationTaken(req.replyId);
      // 旧卡片立即进入终态（隐藏操作按钮）
      for (const c of pendingAssistant.contents) {
        const cr = c.metadata?.confirmationRequest;
        if (cr && cr.replyId === req.replyId) {
          c.metadata = {
            ...c.metadata,
            confirmationRequest: {
              ...cr,
              status: isApproved ? "approved" : "rejected",
            },
          };
        }
      }
    }

    try {
      let responseContent = "";
      let thinkingContent = "";

      for await (const response of apiService.resume({
        sessionId: streamingSessionId,
        replyId: req.replyId,
        decisions: req.decisions,
        model: req.model,
        characterId: req.characterId ?? null,
        think: req.think,
        feedback: req.feedback,
      })) {
        if (response.type === "create") {
          const result = handleNewMessage(response, streamingSessionId);
          message = result.message;
          contentIndex = result.contentIndex;
          // 覆盖为当前渲染的用户消息 id，保证恢复消息在同一轮次内渲染
          if (liveParentId && message.parentId !== liveParentId) {
            message.parentId = liveParentId;
          }
          // 回写 live 父用户消息的 currentVersionId：create 帧携带的 parentId 是
          // DB 主键，未刷新页面渲染的用户消息是前端 UUID，handleNewMessage 可能匹配不到，
          // 导致新助手不成为 active 版本、后续 confirmation 卡片不渲染。
          if (liveParentId) {
            const liveParent = sessionStore
              .getMessages(streamingSessionId)
              .find(
                (pm: Message) => pm.id === liveParentId && pm.role === "user",
              );
            if (liveParent) {
              liveParent.currentVersionId = message.id;
            }
          }
          startDurationTimer(message);
          continue;
        }

        if (response.type === "confirmation") {
          if (message && contentIndex !== undefined) {
            const content = message.contents[contentIndex];
            if (content) {
              content.metadata = {
                ...content.metadata,
                confirmationRequest: {
                  replyId: response.replyId,
                  items: response.confirmations || [],
                },
              };
              // 确认卡接管该 replyId：审批聚合层不再为同一单据渲染审批卡（防双卡）
              markConfirmationTaken(response.replyId);
            }
          }
          continue;
        }

        if (response.type === "think") {
          thinkingContent += response.reasoningContent;
          if (message)
            handleThink(
              message.contents[contentIndex],
              thinkingContent,
              message,
              contentIndex,
            );
          continue;
        }

        if (
          message?.contents[contentIndex]?.state?.isThinking &&
          response.type !== "think"
        ) {
          handleThinkEnd(message.contents[contentIndex]);
        }

        if (response.type === "search") {
          if (message)
            handleSearch(
              message.contents[contentIndex],
              response.status || "done",
              response.query,
              response.results,
            );
          continue;
        }

        if (response.type === "tool_call") {
          handleToolCall(message!.contents[contentIndex], response.toolCalls);
          continue;
        }

        if (response.type === "tool_calls_response") {
          handleToolCallsResponse(
            message!.contents[contentIndex],
            response.toolCallsResponse,
          );
          continue;
        }

        if (response.type === "trace") {
          if (message && contentIndex !== undefined) {
            const content = message.contents[contentIndex];
            if (content) {
              if (!Array.isArray(content.traceLog)) {
                content.traceLog = [];
              }
              content.traceLog.push(response.trace);
            }
          }
          continue;
        }

        if (response.type === "text") {
          responseContent = responseContent + response.content;
          handleText(
            message!.contents[contentIndex],
            responseContent,
            message!,
            contentIndex,
          );
          continue;
        }

        if (response.type === "finish") {
          handleStreamFinish(response, message, contentIndex);
          responseContent = "";
          thinkingContent = "";
          continue;
        }

        if (response.type === "turn_end") {
          handleTurnEnd(response, message);
          responseContent = "";
          thinkingContent = "";
          continue;
        }
      }
    } catch (error) {
      handleStreamCatchError(error as Error, message, contentIndex);
      if ((error as Error).message.includes("SessionBusyError")) {
        return;
      }
      console.error("resume stream error:", error);
      throw error;
    } finally {
      cleanupStreaming(streamingSessionId, message, contentIndex);
    }
  }

  return {
    processStream,
    processStreamWithCreate,
    processResume,
  };
}
