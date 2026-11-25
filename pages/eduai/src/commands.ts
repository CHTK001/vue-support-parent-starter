/**
 * @pages/eduai 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，按 matchPaths 匹配当前路由展示。
 * path 一律为本包真实路由路径，禁止臆造死链。</p>
 *
 * <p>教育平台是独立应用（monitor 壳不装配本包）；/edu 前缀覆盖全部子页，
 * matchPaths 只需一条。趣味中心的二级页与各 detail 页不单列。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 教育平台的页面命令 */
export const eduaiCommands: PageCommandsConfig = {
  key: "eduai",
  groupLabel: "教育平台",
  groupLabelKey: "pageCommands.eduai.groupLabel",
  icon: "School",
  matchPaths: ["/edu"],
  commands: [
    { id: "overview", title: "教育概览", titleKey: "pageCommands.eduai.overview", path: "/edu", icon: "School" },
    { id: "collect", title: "采集管理", titleKey: "pageCommands.eduai.collect", path: "/edu/collect", icon: "Collection" },
    { id: "paper", title: "AI 组卷", titleKey: "pageCommands.eduai.paper", path: "/edu/paper", icon: "EditPen" },
    { id: "exam", title: "考试管理", titleKey: "pageCommands.eduai.exam", path: "/edu/exam", icon: "Document" },
    { id: "marking", title: "AI 阅卷", titleKey: "pageCommands.eduai.marking", path: "/edu/marking", icon: "EditPen" },
    { id: "wrongbook", title: "错题库", titleKey: "pageCommands.eduai.wrongbook", path: "/edu/wrongbook", icon: "Notebook" },
    { id: "question", title: "题库管理", titleKey: "pageCommands.eduai.question", path: "/edu/question", icon: "Notebook" },
    { id: "knowledge", title: "知识库", titleKey: "pageCommands.eduai.knowledge", path: "/edu/knowledge", icon: "Reading" },
    { id: "idioms", title: "成语库", titleKey: "pageCommands.eduai.idioms", path: "/edu/idioms", icon: "Reading" },
    { id: "poems", title: "古诗库", titleKey: "pageCommands.eduai.poems", path: "/edu/poems", icon: "Reading" },
    { id: "insects", title: "昆虫库", titleKey: "pageCommands.eduai.insects", path: "/edu/insects", icon: "Reading" },
    { id: "hanzi", title: "汉字库", titleKey: "pageCommands.eduai.hanzi", path: "/edu/hanzi", icon: "Reading" },
    { id: "words", title: "词语库", titleKey: "pageCommands.eduai.words", path: "/edu/words", icon: "Reading" },
    { id: "fun", title: "趣味中心", titleKey: "pageCommands.eduai.fun", path: "/edu/fun", icon: "Sunny" },
    { id: "students", title: "学生管理", titleKey: "pageCommands.eduai.students", path: "/edu/students", icon: "User" },
    { id: "data-config", title: "维度数据", titleKey: "pageCommands.eduai.data-config", path: "/edu/data-config", icon: "DataAnalysis" },
    { id: "ai-provider", title: "AI 提供商管理", titleKey: "pageCommands.eduai.ai-provider", path: "/edu/ai-provider", icon: "MagicStick" },
    { id: "ai-config-center", title: "AI 配置中心", titleKey: "pageCommands.eduai.ai-config-center", path: "/edu/ai-config-center", icon: "Setting" },
    { id: "student", title: "学生端", titleKey: "pageCommands.eduai.student", path: "/edu/student", icon: "User" },
    { id: "teacher", title: "老师端", titleKey: "pageCommands.eduai.teacher", path: "/edu/teacher", icon: "User" },
  ],
};

export default eduaiCommands;
