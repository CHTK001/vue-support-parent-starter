/**
 * MessagePush/socket-bean 前端门户（@repo/core）
 *
 * 后端 `SocketBeanMessagePush` 把消息通知以事件推送到用户在线会话：
 *   - 发送侧：`template.sendToUser(userId, event, json)`；
 *   - 载荷协议：{ module, event, subject, content, target, sendTime, data? }；
 *   - 前端经全局 Socket 服务的 subscribe(module, event) 接收（见 socketService.ts）。
 *
 * 本门户只做「 subscribe → 归一化载荷 → 回调 」，不持有状态、不落库：
 * 站内消息的全局状态仍归 `@repo/pinia` 的 useMessageStore（见 messageSocket.ts）。
 */
import { useSocketService } from "./socketService";
import type { WsMessage } from "./socketTemplate";

/** 后端 socket-bean 推送载荷（一帧一消息） */
export interface MessagePushPayload {
  /** 事件所属模块（后端 extra.module，缺省 message） */
  module: string;
  /** 事件名（后端 subject，缺省 push） */
  event: string;
  /** 消息标题（后端 subject 原值） */
  subject?: string;
  /** 消息正文（原始载荷字符串） */
  content?: string;
  /** 目标用户 ID（后端 to） */
  target?: string;
  /** 服务端发送时间（yyyy-MM-dd HH:mm:ss） */
  sendTime?: string;
  /** 业务透传数据（后端 extra.data 非空时） */
  data?: unknown;
  [key: string]: unknown;
}

export interface UseMessagePushOptions {
  /** 事件所属模块；缺省 message */
  module?: string;
  /** 事件名；缺省 push */
  event?: string;
  /** 自定义载荷归一化（缺省把 subscribe 的 data/content 展开为载荷字段） */
  normalize?: (msg: WsMessage) => MessagePushPayload | null;
}

function defaultNormalize(msg: WsMessage): MessagePushPayload | null {
  const raw = (msg.data && typeof msg.data === "object" ? msg.data : msg) as Record<string, unknown>;
  if (!raw || typeof raw !== "object") return null;
  const module = typeof raw.module === "string" && raw.module ? raw.module : msg.module;
  const event = typeof raw.event === "string" && raw.event ? raw.event : msg.event;
  if (!module || !event) return null;
  return {
    ...raw,
    module,
    event,
    subject: typeof raw.subject === "string" ? raw.subject : undefined,
    content: typeof raw.content === "string" ? raw.content : undefined,
    target: typeof raw.target === "string" ? raw.target : undefined,
    sendTime: typeof raw.sendTime === "string" ? raw.sendTime : undefined,
    data: raw.data as unknown,
  } as MessagePushPayload;
}

/**
 * 订阅后端 MessagePush（socket-bean 渠道）推送。
 *
 * 无全局 Socket 服务时返回空解绑函数（不抛错）；有服务时按 module+event 订阅，
 * 每帧经归一化后回调。组件卸载时应调用返回的解绑函数。
 *
 * @example
 *   const off = useMessagePush((msg) => console.log(msg.module, msg.event, msg.content));
 *   onBeforeUnmount(off);
 */
export function useMessagePush(
  handler: (msg: MessagePushPayload) => void,
  options?: UseMessagePushOptions,
): () => void {
  const service = useSocketService();
  if (!service) {
    return () => {};
  }
  const module = options?.module || "message";
  const event = options?.event || "push";
  const normalize = options?.normalize || defaultNormalize;
  return service.subscribe(module, event, (msg) => {
    const payload = normalize(msg);
    if (payload) {
      handler(payload);
    }
  });
}
