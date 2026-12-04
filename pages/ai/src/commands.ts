/**
 * @pages/ai 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，按 matchPaths 匹配当前路由展示。
 * path 一律为本包真实路由路径，禁止臆造死链。</p>
 *
 * <p>AI 控制台是独立应用壳（pages/ai 自带 main.js），monitor 壳不装配本包；
 * path 用 pages/ai/src/main.js 路由表的 canonical 路径（/chat/:sessionId? 的
 * 可直达入口是 redirect 目标 /chat/new-session）。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry.ts";

/** AI 控制台的页面命令 */
export const aiCommands: PageCommandsConfig = {
  key: "ai",
  groupLabel: "AI 助手",
  groupLabelKey: "pageCommands.ai.groupLabel",
  icon: "ChatDotRound",
  matchPaths: [
    "/chat",
    "/characters",
    "/bots",
    "/tavern",
    "/world-sim",
    "/setting",
    "/plugins",
    "/knowledge-base",
    "/scheduler",
    "/models",
    "/model-pricing",
  ],
  commands: [
    { id: "chat", title: "AI 对话", titleKey: "pageCommands.ai.chat", path: "/chat/new-session", hint: "新建 / 继续会话" },
    { id: "characters", title: "角色管理", titleKey: "pageCommands.ai.characters", path: "/characters" },
    { id: "bots", title: "智能体", titleKey: "pageCommands.ai.bots", path: "/bots" },
    { id: "tavern", title: "酒馆群聊", titleKey: "pageCommands.ai.tavern", path: "/tavern" },
    { id: "world-sim", title: "世界模拟", titleKey: "pageCommands.ai.world-sim", path: "/world-sim" },
    { id: "setting", title: "应用设置", titleKey: "pageCommands.ai.setting", path: "/setting" },
    { id: "plugins", title: "插件中心", titleKey: "pageCommands.ai.plugins", path: "/plugins" },
    { id: "knowledge-base", title: "知识库", titleKey: "pageCommands.ai.knowledge-base", path: "/knowledge-base" },
    { id: "scheduler", title: "调度任务", titleKey: "pageCommands.ai.scheduler", path: "/scheduler" },
    { id: "models", title: "模型管理", titleKey: "pageCommands.ai.models", path: "/models" },
    { id: "model-pricing", title: "模型定价", titleKey: "pageCommands.ai.model-pricing", path: "/model-pricing" },
  ],
};

export default aiCommands;
