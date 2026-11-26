/**
 * 全局会话事件管理 Composable
 *
 * 统一管理所有 SSE 会话事件的监听与分发：
 * - session_created / session_deleted / session_updated → 同步 sessionStore
 * - stream_started / stream_finished → 更新侧边栏 working 状态 + 队列消费
 * - sub_agent_create / sub_agent_closed → 由 ChatPage 单独监听（仅聊天页需要）
 *
 * 应在 MainLayout.vue 中调用（始终挂载，不会因路由切换而卸载）。
 */

import { ref, type Ref } from "vue";
import { useRouter } from "vue-router";
import { useSessionStore } from "@/stores/session";
import { apiService } from "@/services/ApiService";
import { useStreamResponse } from '@/composables/useStreamResponse';

/** 页面和全局事件共用单一消费者；同一标签页同会话同时只处理一条。 */
const drainingSessions = new Set<string>();

export function useSessionEvents() {
  const sessionStore = useSessionStore();
  const router = useRouter();

  const windowHidden = ref(false);
  const unsubscribers: Array<() => void> = [];

  // 当前会话 ID（从路由参数获取，与 GlobalSidebar 保持一致）
  const currentSessionId: Ref<string | undefined> = ref(undefined);

  function updateCurrentSessionId() {
    // 路由参数现在是 md5 哈希（用户口径 2026-11-13，不暴露明文 ID），
    // 不能直接当会话 ID 用；以 store 的 activeSessionId（真实 ID）为准。
    currentSessionId.value = sessionStore.activeSessionId ?? undefined;
  }

  function handleVisibilityChange() {
    windowHidden.value = document.hidden;
    if (!document.hidden && currentSessionId.value) {
      sessionStore.setSidebarFlag(currentSessionId.value, "unread", false);
    }
  }

  function init() {
    // 路由变化时更新当前会话 ID
    updateCurrentSessionId();
    const stopRouteWatch = router.afterEach(() => updateCurrentSessionId());
    unsubscribers.push(stopRouteWatch);

    document.addEventListener("visibilitychange", handleVisibilityChange);

    // === 会话 CRUD 事件 ===

    unsubscribers.push(
      apiService.onSessionEvent("session_created", (event) => {
        if (event.source === apiService.getClientId()) return;
        const { payload } = event;
        if (
          payload?.session?.sessionType === "sub_agent" ||
          payload?.session?.sessionType === "bot"
        )
          return;
        if (payload?.session) {
          const session = payload.session;
          if (!sessionStore.getSession(session.id)) {
            sessionStore.setSession(session);
          }
        }
      }),
    );

    unsubscribers.push(
      apiService.onSessionEvent("session_deleted", (event) => {
        if (event.source === apiService.getClientId()) return;
        const { sessionId } = event;
        sessionStore.removeSession(sessionId);
        sessionStore.clearSidebarState(sessionId);

        if (currentSessionId.value === sessionId) {
          const remainingSessions = Array.from(
            sessionStore.sessionsMap.values(),
          );
          if (remainingSessions.length > 0) {
            router.replace({
              name: "Chat",
              params: { sessionId: remainingSessions[0].id },
            });
          } else {
            router.replace({
              name: "Chat",
              params: { sessionId: "new-session" },
            });
          }
        }
      }),
    );

    unsubscribers.push(
      apiService.onSessionEvent("session_updated", (event) => {
        if (event.source === apiService.getClientId()) return;
        const { sessionId, payload } = event;
        if (
          payload?.session?.sessionType === "sub_agent" ||
          payload?.session?.sessionType === "bot"
        )
          return;

        if (payload?.session) {
          const existing = sessionStore.getSession(sessionId);
          if (existing) {
            Object.assign(existing, payload.session);
          } else {
            sessionStore.setSession(payload.session);
          }
        }

        sessionStore.updateSessionLastActiveTime(sessionId, event.timestamp);

        if (
          sessionId !== currentSessionId.value ||
          windowHidden.value
        ) {
          sessionStore.setSidebarFlag(sessionId, "unread", true);
        }
      }),
    );

    // === 流式状态事件 ===

    unsubscribers.push(
      apiService.onSessionEvent("stream_started", (event) => {
        const { sessionId, payload } = event;
        if (
          payload?.session?.sessionType === "sub_agent" ||
          payload?.session?.sessionType === "bot"
        )
          return;

        // 标记会话为工作中（任何流开始都显示工作状态，包括自身发起）
        sessionStore.setSidebarFlag(sessionId, "working", true);

        // 忽略自身发起的流
        if (event.source === apiService.getClientId()) return;

        if (payload?.session) {
          const existing = sessionStore.getSession(sessionId);
          if (existing) {
            Object.assign(existing, payload.session);
          } else {
            sessionStore.setSession(payload.session);
          }
        }

        sessionStore.updateSessionLastActiveTime(sessionId, event.timestamp);

        if (
          sessionId !== currentSessionId.value ||
          windowHidden.value
        ) {
          sessionStore.setSidebarFlag(sessionId, "unread", true);
        }
      }),
    );

    unsubscribers.push(
      apiService.onSessionEvent("stream_finished", (event) => {
        const { sessionId, payload } = event;
        if (
          payload?.sessionType === "sub_agent" ||
          payload?.sessionType === "bot"
        )
          return;

        sessionStore.setSidebarFlag(sessionId, "working", false);

        if (
          sessionId !== currentSessionId.value ||
          windowHidden.value
        ) {
          sessionStore.setSidebarFlag(sessionId, "unread", true);
        }

        if (sessionStore.getQueueLength(sessionId) > 0) {
          drainQueue(sessionId);
        }
      }),
    );
  }

  /**
   * 消费指定会话的队列
   *
   * 使用与手动发送相同的流处理器，把回显与回复直接写入会话 store。
   * 收到接收帧才确认出队，异常项等待人工核对后重试。
   */
  async function drainQueue(targetSessionId: string) {
    if (drainingSessions.has(targetSessionId)) return;
    drainingSessions.add(targetSessionId);
    try {
      while (sessionStore.getQueueLength(targetSessionId) > 0) {
        const head = sessionStore.peekQueue(targetSessionId);
        if (!head || head.status !== 'queued') return;
        let accepted = false;
        try {
          const item = await sessionStore.claimFirstQueuedMessage(targetSessionId);
          if (!item) {
            if (sessionStore.peekQueue(targetSessionId)?.id !== head.id) continue;
            return;
          }
          const handler = useStreamResponse(sessionStore, apiService);
          await handler.processStreamWithCreate(targetSessionId, item.content,
            item.files.map((file: any) => file.id), null, item.knowledgeBaseIds, item.think, item.search,
            item.model, item.skillNames, item.characterId, item.mcpServerIds, item.mode, item.files, async () => {
              await sessionStore.acknowledgeQueuedMessage(targetSessionId, item.id);
              accepted = true;
            });
          if (!accepted) throw new Error('未收到消息接收确认，请核对会话后重试');
        } catch (error) {
          if (!accepted) sessionStore.updateQueuedMessage(targetSessionId, head.id,
            { status: 'failed', error: (error as Error).message || '发送失败，请核对会话后重试' });
          console.error('[useSessionEvents] 队列发送未完成:', error);
          return;
        }
      }
    } finally {
      drainingSessions.delete(targetSessionId);
    }
  }

  /**
   * 尝试立即消费指定会话的队列（用于会话切换时恢复）
   * 供 ChatPanel 调用
   */
  async function tryDrainQueue(sessionId: string) {
    if (
      sessionStore.getQueueLength(sessionId) > 0 &&
      !sessionStore.sessionIsStreaming(sessionId)
    ) {
      await drainQueue(sessionId);
    }
  }

  function cleanup() {
    document.removeEventListener("visibilitychange", handleVisibilityChange);
    for (const unsub of unsubscribers) {
      try {
        unsub();
      } catch {
        // ignore
      }
    }
    unsubscribers.length = 0;
  }

  return { init, cleanup, drainQueue, tryDrainQueue };
}
