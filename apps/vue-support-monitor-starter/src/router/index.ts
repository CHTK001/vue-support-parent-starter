/**
 * 监控管理平台路由树（RouteConfigsTable[]）—— **宿主装配层**。
 *
 * <p>本文件只做一件事：把各 {@code pages/xx} 包产出的路由树拼起来。
 * 视图、API、路由声明三者同出于各自的功能包，宿主不再抄第二份 ——
 * 抄两份必然漂（历史上漏过 /prometheus 管理页、「服务管理」页迁包后成死链）。</p>
 *
 * <p>各包职责边界：</p>
 * <table>
 *   <tr><th>能力</th><th>归属包</th></tr>
 *   <tr><td>数据源台账 + 各类数据源管理页</td><td>{@code @pages/datasource}</td></tr>
 *   <tr><td>主机资产 / 远控 / ACME / 会话 / 批量作业 / 片段 / 维护计划 / 发布管理 / 服务管理 / 服务发现</td><td>{@code @pages/server}</td></tr>
 *   <tr><td>Agent 探针 / 在线节点 / 采集调度 / 告警 / 概览</td><td>{@code @pages/monitor}</td></tr>
 *   <tr><td>抓包分析 / CDP 调试</td><td>{@code @pages/debug}</td></tr>
 *   <tr><td>设备资产 / 提供商 / 分组</td><td>{@code @pages/device}</td></tr>
 *   <tr><td>文件资产</td><td>{@code @pages/filesystem}</td></tr>
 *   <tr><td>内网穿透（统一隧道管理，提供方在页内选）</td><td>{@code @pages/tunnel}</td></tr>
 * </table>
 *
 * <p><strong>分组结构</strong>：一级为「分组父节点」（仅用于侧边栏分组标题 + 折叠/展开，
 * 无 component、无 redirect），二级为具体业务页面（叶子路由，带 component）。</p>
 *
 * <p><strong>装配说明</strong>：</p>
 * <ul>
 *   <li>菜单：buildMenuFromRoutes 递归保留 children → koi 侧边栏按 children 渲染 el-sub-menu。</li>
 *   <li>路由：registerRoutesUnderLayout 递归 visit，仅把「带 component」或「带 redirect」的节点
 *       通过 addRoute("layout", ...) 平铺到 koi 布局下；分组父节点既无 component 又无 redirect，
 *       因此不会被注册为路由，只作为菜单分组容器存在。</li>
 *   <li>隐藏路由（showLink:false）保留在顶层：菜单过滤时被剔除，但仍会被注册为可访问路由。</li>
 * </ul>
 *
 * <p><strong>page 菜单直接引用</strong>：各功能包都导出自己完整的二级菜单（分组 + 叶子），
 * 本文件用 {@code ...createXxxRoutes()} 展开引用；本文件不再手写业务叶子，只在确实需要
 * 调整菜单排版时才保留本地分组（如监控管理 / 数据中心 / 系统管理等跨包拼装）。</p>
 *
 * 路由模式：hash（框架默认，应用不再单独配置 routerMode）
 */
import type { RouteConfigsTable } from "@repo/core";
import { collectManagementRoutes } from "./collect";
// 深导入 src/routes 而不是从包根导入 —— 包根 index.ts 有 registerMenuViewModules
// 顶层副作用，会把整个 api/组件桶拖进主 chunk；本文件只需要路由工厂。
import { createDatasourceManageRoutes, createBackupRoutes } from "@pages/datasource/src/routes";
// 数据源运行时配置页（@pages/datasource-hub）：Calcite 联邦 / 分库分表规则的
// 运行期页面配置（保存即重建数据源、不重启生效），与台账页互补。
import { createDatasourceHubRoutes } from "@pages/datasource-hub/src/routes";
import { createServerHostRoutes, createServerServiceRoutes, createServerDiscoveryRoutes } from "@pages/server/src/routes";
import { createDockerRoutes } from "@pages/docker/src/routes";
import { createAcmeRoutes } from "@pages/acme/src/routes";
import { createReleaseRoutes } from "@pages/release/src/routes";
// 内网穿透：统一隧道管理页，通过 @pages/tunnel/src/routes 的 createTunnelRoutes 展开。
import { createTunnelRoutes } from "@pages/tunnel/src/routes";
import { colabRoutes } from "@pages/colabbook/src/routes";
// 可视化大屏（@pages/bigscreen）：three-screen-lab 七屏（风电/工厂/人口/巡检/农业/工业/园区）
// 展厅页。模块求值即自注册大屏目录；默认 showLink:false 不进侧边栏，/bigscreen 直达。
import { createBigScreenRoutes } from "@pages/bigscreen/src/routes";
// OSGi 插件中心（@pages/osgi）：插件是部署级能力，独立成「插件中心」分组
// （/grp-plugin → /collect/osgi）。视图/API/路由同源，宿主只做一行展开
// （与 collect-scheduler 同款接法，见 vite.config.ts 的 alias 说明）。
import { osgiRoutes } from "@pages/osgi/src/routes";
// 调试中心（CDP）：并进「分析管理」分组的叶子页（不再单开「运维管理」）。
import { createCdpRoutes, createTsharkRoutes } from "@pages/debug/src/routes";
// 日志中心（@pages/logger）：实时控制台 / 日志检索 / 应用实例 / 统计概览，
// 分组「日志中心」+ /logger/* 四叶；后端 = monitor 进程内 logger-starter（/v2/logger）。
import { createLoggerRoutes } from "@pages/trace/src/routes";
import { createMonitorRoutes, createMonitorManageRoutes } from "@pages/monitor/src/routes";
// P2P 房间（@pages/room）：不单独占菜单，也不再注册 /room 路由——
// 房间是服务侧的一种能力，由「服务管理」页在工作区里以页签打开。
// 设备远程控制（@pages/control）：WebRTC 信令 + 桌面视频 + 键鼠控制。
import { createControlRoutes } from "@pages/control/src/routes";
// IoT 组态（@pages/meta2d）：Meta2D 自由布局组态设计器，接口 /v2/meta2d/**。
import { createMeta2dRoutes } from "@pages/meta2d/src/routes";
// Actuator 观测（@pages/actuator）：一个菜单入口 + 11 个端点页签，
// 页面路由由 @pages/actuator/src/routes 产出（视图、API、路由同源）。
// 深导入 src/routes：包根 index.ts 会求值卡片贡献项，本文件只需要路由。
import { actuatorRoutes } from "@pages/actuator/src/routes";
// 账号管理（账号资产 + 模板管理 + 消息模板）：@pages/account（2026-11-19 自后端仓迁入），
// 这里只合并它的隐藏子路由（打印机管理 / 调用日志 / 设计器 / 预览），
// 供模板工作台的 router.push({name}) 命中。
import { templateChildRoutes } from "@pages/account/src/router";
// 软件资源维护（@pages/software）：分组「软件资源」+ 六个 /software/* 叶子，
// 视图 / API / 路由同源，宿主只展开路由常量（后端 = monitor 内的 common-software-starter）。
import { softwareRoutes } from "@pages/software/src/routes";
// 网络测速：原生 iperf3 测速页（@pages/speedtest），端点 /ms/monitor/speedtest/**。
import { speedTestRoutes } from "@pages/speedtest/src/routes";
// 相册（@pages/album）：我的相册页（/album），端点 /album/**（同主后端 8082）。
// 视图 / API / 路由同源，宿主只展开路由常量。
import { albumRoutes } from "@pages/album/src/routes";
// 任务中心（@pages/task）：/task/async 异步任务监控（/v2/asynctask）；
// 任务派发页已在 2026-12-18 退役，/v2/taskdistribution 仅剩远端节点机器端点。
import { taskRoutes } from "@pages/task/src/routes";
// 策略任务（@pages/policy）：/monitor/policy 一个工作区页面（8 个分区），
// 视图 / 页内组件 / 数据访问整体独立成包，宿主只安装路由常量。
import { policyRoutes } from "@pages/policy/src/routes";
// AI 图像生成工作台：/home 作为本宿主的真实 AI 主页，页面/API/样式同源于 @pages/home。
import HomeView from "@pages/home/src/views/HomeView.vue";
// （链路追踪已并入 @pages/logger 的 /logger/trace，不再单独注册页面包）
// 低代码页面搭建（@pages/lowcode）：/lowcode 分组 + 列表/设计器/预览，
// 后端为 spring-support-lowcode-starter（/v2/lowcode/**）。
import { lowcodeRoutes } from "@pages/lowcode/src/routes";
// 采集与调度通过独立 /collect/api 代理访问各自后端，统一归采集管理。
// 已移除的其它包（留档）：
//   - achievement / message / signin；
//   - 本次再移除 @pages/system（systemRoutes 与下方「日志管理」分组）。
//
// 移除 @pages/system 的判据（实测，不是估计）：monitor 后端
// （spring-support-monitor-starter 打的 ngx-console）的 /actuator/mappings 里
// 一条 /manage/** 都没有 —— /manage/user/page、/manage/role/page 带 token 全部
// 404（S0503C0000 资源不存在）。而 systemRoutes 的 16 个叶子全是 /manage/** 页面，
// 且都是 showLink:true 的顶层路由：buildMenuFromRoutes 只剔除「顶层 isVisible=0」，
// 于是它们以 16 条平铺菜单混进 monitor 侧边栏（个人设置 / 用户 / 租户 / 角色 / 菜单 /
// 机构 / 字典 / 参数配置 / 公告 / 反馈 / 岗位 / 消息 / 登录日志 / 系统日志 /
// 文件管理 / 在线用户），点开即 404，还和「模板管理」等分组挤在一起。
// 系统域页面属于系统管理应用（vue-support-system-starter，后端 18170），不在本应用。

export const monitorRoutes: RouteConfigsTable[] = [
  // ==================== 告警管理 ====================
  // 「告警管理」从「监控管理」里独立成一级分组。
  //
  // 告警的数据全部来自主机：每条事件都是某台被监控主机（ms_monitor）的某个指标
  // 越过了策略里配的阈值 —— 没有主机就没有告警。把它留在「监控管理」下，
  // 会让人以为告警是「监控平台自己的事」；独立成组之后，
  // 「主机 → 策略 → 告警 → 处理」这条链在菜单上就是一条直线。
  //
  // 组内只留「告警中心 = 正在发生什么」。
  // 策略是「每台主机自己的事」，已经落到主机资产右键菜单（工作区页签
  // ScHostAlarmPolicy，按 ms_server_host_id 归属），侧边栏再挂一条反而让人
  // 以为策略是全局的，因此那条入口撤掉，路由保留 showLink:false 兜老书签。
  {
    path: "/grp-alarm",
    name: "GroupAlarm",
    meta: { title: "告警管理", icon: "Bell", showLink: true, rank: 9 },
    children: [
      {
        path: "/alarms",
        name: "Alarms",
        component: () => import("@pages/monitor/src/views/AlarmsView.vue"),
        meta: { title: "告警中心", icon: "Bell", showLink: true, rank: 1 },
      },
      {
        path: "/alarm-policies",
        name: "AlarmPolicies",
        // 原「系统管理 → 监控配置」：该页本来就只做策略 / 规则 / 维护窗口。
        // 现在策略按主机归属，入口在主机资产右键菜单；这里不进侧边栏，
        // 只保证老书签与 /config 跳转仍有落点。
        component: () => import("@pages/monitor/src/views/ConfigView.vue"),
        meta: { title: "告警策略", icon: "SetUp", showLink: false, rank: 2 },
      },
    ],
  },

  // ==================== 监控概览 ====================
  // 工作台原先挂在「监控管理」分组下且 showLink:false。告警中心迁走后该分组已空，
  // 因此把工作台摊到顶层做隐藏路由：它本来就不进侧边栏，扁平之后行为与之前一致。
  {
    path: "/workbench",
    name: "Workbench",
    component: () => import("@pages/monitor/src/views/WorkbenchView.vue"),
    meta: { title: "监控概览", icon: "DataBoard", showLink: false, rank: 1 },
  },

  // ==================== 监控大屏 ====================
  // 大屏本体在 @pages/system/src/views/monitor/ServerMonitor.vue：页头按钮
  // （自定义 ↔ 保存 / 恢复默认）、卡片栅格与 Actuator / APM 页签都在那里。
  // 它读的是 monitor 后端（/v2/server/**、/actuator/**），属于本应用，不是系统域页面。
  // 上面整体移除 @pages/system 时它被一并带走，/#/monitor/server 就落到 404；
  // 所以这里只补回这一条隐藏路由（showLink:false，不进侧边栏），
  // /manage/** 的那些系统域页面仍然不挂（monitor 后端确实没有这些接口）。
  {
    path: "/monitor/server",
    name: "MonitorServer",
    component: () => import("@pages/system/views/monitor/ServerMonitor.vue"),
    meta: { title: "监控大屏", icon: "Cpu", showLink: false, keepAlive: true, rank: 2 },
  },

  // ==================== 分析管理 ====================
  // 这个分组的子页都是「分析工具」这一路的入口：
  //   「抓包分析」= 网卡实时抓包（起会话、管 BPF、边抓边看）
  //   「PCAP 分析」= 导入既有 pcap（上传、解析入库、原件下载）
  //   「调试中心」= 基于 Chrome DevTools Protocol 的浏览器现场分析（元素 / 控制台 / 网络）
   // 三者共用现场分析语义，因此归在一个分组下。
  //
  // 分组名从「抓包分析」改成「分析管理」：加了导入这一路之后，「抓包分析」既当分组名
  // 又当子页名（菜单上会出现两条一模一样的「抓包分析」），且盖不住「导入文件」这种
  // 不算抓包的场景。改叫「分析管理」后，子页各叫各的。
  {
    path: "/grp-capture",
    name: "GroupCapture",
    meta: { title: "分析管理", icon: "DataAnalysis", showLink: true, rank: 6 },
    children: [
      ...createTsharkRoutes({ showLink: true, rank: 1 }),
      // 调试中心路由也由 @pages/debug 提供，排在两条抓包页之后。
      ...createCdpRoutes({ showLink: true, rank: 3 }),
    ],
  },

  // ==================== 数据中心 ====================
  // 数据源中心独立成顶层分组，不再挂在「监控管理」下。
  //
  // 「数据源中心」页本体是 @pages/datasource 的 ScDataSourceView（共享包，采集台也在用），
  // 各类数据源的管理页由 createDatasourceManageRoutes 产出（见文件末尾的顶层合并）。
  {
    path: "/grp-data",
    name: "GroupData",
    meta: { title: "数据中心", icon: "Coin", showLink: true, rank: 5 },
    children: [
      {
        path: "/datasource",
        name: "DataSource",
        component: () => import("@pages/datasource/src/views/ScDataSourceView.vue"),
        meta: { title: "数据源中心", icon: "DataLine", showLink: true, rank: 1 },
      },
      {
        path: "/sync-tasks",
        name: "SyncTasks",
        // 数据同步：源 jdbc 数据源按 SQL 读 → 字段映射 → 目标 jdbc 数据源的表，
        // 执行由后端复用 datasync 引擎完成（源读取 / 字段映射转换 / Sink 契约）。
        component: () => import("@pages/datasource/src/views/sync/SyncTaskView.vue"),
        meta: { title: "数据同步", icon: "Refresh", showLink: true, rank: 2 },
      },
      {
        path: "/sync-task-logs",
        name: "SyncTaskLogs",
        // 同步日志：跨任务汇总每一次同步执行的旅程与过程日志（落库 ms_sync_task_run_log，
        // 保留 30 天），与「数据同步」页里按单任务查的内存日志弹窗互补。
        component: () => import("@pages/datasource/src/views/sync/SyncTaskLogView.vue"),
        meta: { title: "同步日志", icon: "Tickets", showLink: true, rank: 3 },
      },
      // 备份中心：视图 / API / 路由均由 @pages/datasource 声明
      // （后端 DatabaseBackupController 已归 spring-support-datapool-starter）。
      ...createBackupRoutes(),
    ],
  },

  // 采集管理：复用 collect/job 页面，不调用 monitor 的 /v2/collect。
  ...collectManagementRoutes,

  // ==================== 主机管理 ====================
  // 完整二级菜单由 @pages/server 的 createServerHostRoutes 产出
  // （主机资产 / 远程控制 / ACME / 会话审计 / 批量作业 / 片段 / 维护计划 / 发布管理），
  // 视图、API、路由三者同源，宿主只做一行展开；/projects 等隐藏路由也一并展开到顶层。
  ...createServerHostRoutes({ activeMenu: "/assets" }),

  // ==================== 文件管理 ====================
  // 与「主机管理」平级的独立分组：文件服务器(FileStorageServerFilter)可由
  // monitor 的 MonitorFileStorageGatewayConfig 随应用启动，也是本机验收场景
  // （FS_API_TARGET=http://127.0.0.1:8082 指向同进程 8082）。
  // 开发环境（pnpm dev）通过 Vite 的 /fs、/default、/local、/ot、
  // /config、/recycle 前缀代理转发，目标由 FS_API_TARGET 决定（见 vite.config.ts）。
  {
    path: "/grp-file",
    name: "GroupFile",
    // 分组名用「文件服务」而不是「文件管理」：组内已有一条「文件管理」页
    // （/upload-tasks），同名两级在分组导航里会连排两次同样的文字（2026-12-11 去重）。
    meta: { title: "文件服务", icon: "Folder", showLink: true, rank: 12 },
    children: [
      {
        path: "/files",
        name: "FileAssets",
        component: () => import("@pages/filesystem/src/views/FileStorageManage.vue"),
        meta: { title: "文件资产", icon: "FolderOpened", showLink: true, rank: 1 },
      },
      {
        // 文件记录页更名「文件管理」：任务化分片上传的发起与状态展示
        // （后台时间轮 + 虚拟线程合并）。分组名同为「文件管理」，接受两级同名。
        path: "/upload-tasks",
        name: "UploadTasks",
        component: () => import("@pages/filesystem/src/views/UploadTaskView.vue"),
        meta: { title: "文件管理", icon: "Upload", showLink: true, rank: 2 },
      },
      {
        // 协同管理：在线表格协同文档的列表与权限管理
        path: "/file-collabs",
        name: "FileCollabs",
        component: () => import("@pages/filesystem/src/views/FileCollabManage.vue"),
        meta: { title: "协同管理", icon: "Grid", showLink: true, rank: 4 },
      },
      // 我的相册（@pages/album）：用户端相册/照片元数据 + AI 标注，端点 /album/** 同主后端 8082。
      // 视图 / API / 路由同源，宿主只展开一个叶子。
      ...albumRoutes,
    ],
  },

  // ==================== 网络诊断 ====================
  // 网络测速（@pages/speedtest）：原生 iperf3 测速，一键内网/互联网测速并出报告。
  // 能力摘要、目标清单与结果报告全部走 monitor 后端 /ms/monitor/speedtest/**，
  // 视图 / API / 路由同源，宿主只负责挂路由。
  {
    path: "/grp-network",
    name: "GroupNetwork",
    meta: { title: "网络诊断", icon: "DataLine", showLink: true, rank: 13 },
    children: [...speedTestRoutes],
  },

  // ==================== Docker ====================
  // Docker 是独立页面包（@pages/docker），页面内再分容器 / 镜像 / 网络 / 卷 /
  // 镜像库 / 模板六个页签。资产页右键「工作台 → Docker（独立页）」会带
  // /docker?hostId= 跳到这里，因此菜单项直接由包的工厂产出，宿主不再维护副本。
  ...createDockerRoutes(),

  // ==================== ACME 证书 ====================
  // 证书是独立页面包（@pages/acme），账户 / 证书 / 订单在同页按页签切分；
  // 后端已从 common-server 独立为 spring-api-support-common-acme-starter，
  // 端点保持 /v1/cert/**。宿主只展开工厂产出的数组，不再持有页面副本。
  ...createAcmeRoutes(),
  ...createReleaseRoutes({ activeMenu: "/release" }),

  // Group: 内网穿透 - 由 @pages/tunnel/src/routes 提供
  // /grp-tunnel 分组 + 单个 /tunnel 叶子（提供方是页面里的一个字段，不再分成两个菜单）
  ...createTunnelRoutes(),

  // OSGi 插件中心：整包展开（/grp-plugin「插件中心」分组 + /collect/osgi 叶子），
  // 后端接口在 monitor 自身（spring-support-osgi-starter，/osgi/**）。
  // osgiRoutes 是常量无需工厂参数；keepAlive/菜单分组由包内自带的 meta 决定。
  ...osgiRoutes,

  // 软件资源维护（软件目录 / 目录 / 版本 / 提供商 / 配置 / 任务）
  ...softwareRoutes,

  // 任务中心：/task 分组 + /task/async 叶子（接口 /v2/asynctask）
  ...taskRoutes,
  // 策略任务：/monitor/policy（@pages/policy 独立页面包，8 个分区共用一条路由）
  ...policyRoutes,
  // 链路追踪已并入 @pages/logger（/logger/trace），不再单独展开 traceRoutes

  // 低代码页面搭建：/lowcode 分组 + 页面搭建列表（设计器/预览为隐藏跳板页）
  ...lowcodeRoutes,

  // TDUCK 表单平台（iframe 嵌入；页面导航由宿主菜单驱动，TDUCK 侧隐藏自身顶栏与侧栏）
  {
    path: "/tduck",
    name: "TduckConsole",
    redirect: "/tduck/projects",
    meta: { title: "TDUCK 表单平台", icon: "Grid", showLink: true, rank: 11 },
    children: [
      {
        path: "/tduck/projects",
        name: "TduckProjects",
        component: () => import("../views/TduckFrameView.vue"),
        meta: { title: "我的项目", showLink: true, tduckPath: "/home" },
      },
      {
        path: "/tduck/templates",
        name: "TduckTemplates",
        component: () => import("../views/TduckFrameView.vue"),
        meta: { title: "共享模板", showLink: true, tduckPath: "/project/template" },
      },
      {
        path: "/tduck/recycle",
        name: "TduckRecycle",
        component: () => import("../views/TduckFrameView.vue"),
        meta: { title: "回收中心", showLink: true, tduckPath: "/project/recycle" },
      },
      {
        path: "/tduck/users",
        name: "TduckUsers",
        component: () => import("../views/TduckFrameView.vue"),
        meta: { title: "用户管理", showLink: true, tduckPath: "/manage/user" },
      },
      {
        path: "/tduck/system",
        name: "TduckSystem",
        component: () => import("../views/TduckFrameView.vue"),
        meta: { title: "系统配置", showLink: true, tduckPath: "/manage/system" },
      },
    ],
  },

  // 可视化大屏展厅：/bigscreen 单页（七屏在页内目录 + 舞台切换），默认不进侧边栏。
  // 纯前端展示模块，无后端接口依赖；屏幕源码与拼装引擎都在 @pages/bigscreen 包内。
  ...createBigScreenRoutes(),

  // ==================== 设备管理 ====================
  // 从「主机管理」中独立成组：主机与设备是两类平级资产，各自的入口直接可见。
  // 设备资产页已改为左侧组织树 + 右侧设备列表的 Deck 布局（含「全部」根节点），
  // 独立的「设备组织」页已随改造并入该页左侧；「通道管理」「设备日志」不再
  // 是独立菜单页，收敛为设备资产行右键菜单项，以抽屉方式嵌入打开。
  {
    path: "/grp-device",
    name: "GroupDevice",
    meta: { title: "设备管理", icon: "VideoCamera", showLink: true, rank: 11 },
    children: [
      {
        path: "/device-assets",
        name: "DeviceAssets",
        component: () => import("@pages/device/src/views/DeviceView.vue"),
        meta: { title: "设备资产", icon: "Histogram", showLink: true, rank: 11 },
      },
      {
        path: "/device-providers",
        name: "DeviceProviders",
        component: () => import("@pages/device/src/views/DeviceProviderView.vue"),
        meta: { title: "提供商配置", icon: "SetUp", showLink: true, rank: 12 },
      },
      // 设备日志 / 门禁记录 / 过车记录：之前只藏在设备行的右键菜单里，
      // 现在作为设备管理的独立菜单项常驻；三页都自带设备/时间筛选。
      {
        path: "/device/events",
        name: "DeviceEvents",
        component: () => import("@pages/device/src/views/DeviceEventLogView.vue"),
        meta: { title: "设备日志", icon: "Document", showLink: true, rank: 13 },
      },
      // 告警日志：所有设备告警（webhook 入站 + 平台自检离线/事件）统一汇集。
      // device_alarm 落库后由本页查询/处理；与「设备日志」相邻，同属设备事件域。
      {
        path: "/device/alarm",
        name: "DeviceAlarm",
        component: () => import("@pages/device/src/views/DeviceAlarmView.vue"),
        meta: { title: "告警日志", icon: "Bell", showLink: true, rank: 14 },
      },
      {
        path: "/device/access",
        name: "DeviceAccess",
        component: () => import("@pages/device/src/views/DeviceAccessRecordView.vue"),
        meta: { title: "门禁记录", icon: "Door", showLink: true, rank: 15 },
      },
      {
        path: "/device/vehicle",
        name: "DeviceVehicle",
        component: () => import("@pages/device/src/views/DeviceVehicleView.vue"),
        meta: { title: "车辆管理", icon: "Van", showLink: true, rank: 16 },
      },
      {
        path: "/device/vehicle-pass",
        name: "DeviceVehiclePass",
        component: () => import("@pages/device/src/views/DeviceVehiclePassView.vue"),
        meta: { title: "过车记录", icon: "Van", showLink: true, rank: 16 },
      },
      // 传感器记录 = 环境指标的历史读数（时序存储）。
      // 引擎由 plugin.device.timeseries.engine 决定（bean/influxdb/redis），页面接口不变。
      {
        path: "/device/metric-history",
        name: "DeviceMetricHistory",
        component: () => import("@pages/device/src/views/DeviceMetricHistoryView.vue"),
        meta: { title: "传感器记录", icon: "Odometer", showLink: true, rank: 17 },
      },
      // 独立的「设备分组」页已并入设备资产页左侧树（组织 / 分组 / 厂家 三分支），
      // 分组的新增 / 重命名 / 分配设备 / 删除全部收口在该树的分组右键菜单里。
      // 页面内入口：设备资产页的大屏按钮 / 右键「视频预览」/ 预览页的独立窗口，
      // 都不进侧边栏（showLink: false），只保证这些跳转在宿主里有落点。
      {
        path: "/device",
        redirect: "/device-assets",
        meta: { title: "设备资产", showLink: false, rank: 11 },
      },
      {
        path: "/device/screen",
        name: "DeviceScreen",
        component: () => import("@pages/device/src/views/DeviceScreenView.vue"),
        meta: { title: "设备大屏", showLink: false, rank: 14 },
      },
      {
        path: "/device/wall",
        name: "DeviceWall",
        component: () => import("@pages/device/src/views/DeviceWallView.vue"),
        meta: { title: "设备大屏", showLink: false, standalone: true, rank: 14 },
      },
      {
        path: "/device/preview",
        name: "DevicePreview",
        component: () => import("@pages/device/src/views/DevicePreviewView.vue"),
        meta: { title: "视频预览", showLink: false, rank: 15 },
      },
      {
        // 视频墙：多选设备 → 布局向导 → 1/4/9/16 宫格，每格独立通道/码流/取流协议
        path: "/device/video-wall",
        name: "DeviceVideoWall",
        component: () => import("@pages/device/src/views/DeviceVideoWallView.vue"),
        meta: { title: "视频预览", showLink: false, rank: 15 },
      },
      {
        path: "/device/preview/standalone",
        name: "DevicePreviewStandalone",
        component: () => import("@pages/device/src/views/DevicePreviewView.vue"),
        props: { standalone: true },
        meta: { title: "视频预览", showLink: false, standalone: true, rank: 15 },
      },
    ],
  },

  // ==================== 远程控制（不进菜单） ====================
  // WebRTC 远程控制（桌面共享 + 键鼠遥控）由 @pages/control 的 createControlRoutes 产出。
  // 它本质上是「服务管理」里的一个服务（ROOM 协议节点 + 信令地址），不是独立业务入口，
  // 所以路由保留（工作台等处仍可 push 过去）但不出现在侧边栏菜单里。
  ...createControlRoutes({ showLink: false }),

  // ==================== IoT 组态（Meta2D） ====================
  // 分组「IoT 组态」+ 组态工程 / 组态数据源两叶，设计器页隐藏（需工程 ID）。
  // 后端 = spring-api-support-common-meta2d-starter（/v2/meta2d/**）。
  ...createMeta2dRoutes(),

  // ==================== 账号管理 ====================
  // 统一账号（设备密钥 / 邮箱 / 短信）是「设备资产」的凭据来源，但与设备不是同一种资产：
  // 一个邮箱 / 短信账号可能同时被设备、模板、脚本引用，因此独立成组，不做设备页签。
  // 账号数据只落在 sys_account（后端 spring-support-account-starter），AI 的
  // sys_ai_provider_connection 与本页无关。
  {
    path: "/grp-account",
    name: "GroupAccount",
    meta: { title: "账号管理", icon: "Key", showLink: true, rank: 14 },
    children: [
      {
        // 账号管理（账号资产 + 模板管理 + 消息模板）：页面本体、API、隐藏子路由
        // 都在 @pages/account（2026-11-19 自后端仓迁入 pages/account）里，
        // 宿主只挂这两条，不再各自维护模板库代码。
        path: "/account-assets",
        name: "AccountAssets",
        component: () => import("@pages/account/src/account/views/ScAccountAssets.vue"),
        meta: { title: "账号资产", icon: "Key", showLink: true, rank: 1 },
      },
      // 密钥管理：独立的密钥页（只管密钥本身）。账号表单引用密钥时按类型挑选；
      // 不再复用账号资产页的分段，避免两处维护同一批密钥且密钥没有类型。
      {
        path: "/secret-assets",
        name: "SecretAssets",
        component: () => import("@pages/account/src/account/views/ScSecretAssets.vue"),
        meta: { title: "密钥管理", icon: "Lock", showLink: true, rank: 2 },
      },
      // 模板管理：统一入口（文档模板 + 消息模板，消息模板是其中一种类型），
      // 挂在账号管理分组下；打印机 / 调用日志 / 设计器 / 预览深链保持可访问但不进侧边栏。
      {
        path: "/template",
        name: "TemplateHome",
        component: () => import("@pages/account/src/template/views/TemplateView.vue"),
        meta: { title: "模板管理", icon: "MagicStick", showLink: true, rank: 3 },
      },
      ...templateChildRoutes.filter((route) => route.name !== "TemplateHome"),
      // 发送日志：邮件 / 短信通道级发送事实（成功与失败都落库），
      // 供排查发送链路问题；页面本体在 @pages/account，与独立运行共用一份。
      {
        path: "/send-logs",
        name: "SendLogs",
        component: () => import("@pages/account/src/account/views/SendLogAssets.vue"),
        meta: { title: "发送日志", icon: "Document", showLink: true, rank: 5 },
      },
      // OAuth 凭据中心：AppKey（直接比对）/ AK-SK（签名验签）/ 服务端策略一页管理。
      // 页面本体在 @pages/oauth，宿主只挂路由；页面内部不使用页头。
      {
        path: "/oauth-center",
        name: "OAuthCenter",
        component: () => import("@pages/oauth/src/views/OAuthCenter.vue"),
        meta: { title: "凭据中心", icon: "Lock", showLink: true, rank: 6 },
      },
      // 邮箱工作台（MailX 版式，2026-12-17 重构）：画布左侧账号树 + 右侧圆角岛（列表 + 阅读）。
      // 旧版（Flectar 版式）保留在 /account/mailbox-classic 作回滚入口，不进菜单。
      {
        path: "/account/mailbox",
        name: "Mailbox",
        component: () => import("@pages/account/src/account/mailx/MailxWorkbench.vue"),
        meta: { title: "邮箱管理", icon: "Message", showLink: true, rank: 7 },
      },
      {
        path: "/account/mailbox-classic",
        name: "MailboxClassic",
        component: () => import("@pages/account/src/account/views/MailboxView.vue"),
        meta: { title: "邮箱管理（旧版）", icon: "Message", showLink: false },
      },
    ],
  },

  // 调试中心已并入上面的「分析管理」分组（/grp-capture → /debug），
  // 原先在这里展开 createCdpRoutes 的「运维管理」分组已删除。

  // ==================== 系统管理 ====================
  // 本分组只放 monitor 自己的运维页（代理管理 / 系统配置），接口都在 /ms/server/**；
  // 用户 / 角色 / 菜单 / 字典等系统域页面不在这里 —— 那是系统管理应用的事，
  // monitor 后端没有 /manage/**（见文件头的移除说明）。
  {
    path: "/grp-system",
    name: "GroupSystem",
    meta: { title: "系统管理", icon: "Setting", showLink: true, rank: 30 },
    children: [
      {
        // 原「监控配置」：内容（策略 / 规则 / 维护窗口）整体并入
        // 「告警管理 → 告警策略」，这里只留一条跳转，老书签不会 404。
        path: "/config",
        name: "Config",
        redirect: "/alarm-policies",
        meta: { title: "监控配置", icon: "Operation", showLink: false, rank: 30 },
      },
      {
        path: "/proxy",
        name: "Proxy",
        component: () => import("@pages/server/src/views/ProxyView.vue"),
        meta: { title: "代理管理", icon: "Connection", showLink: true, rank: 31 },
      },
      {
        path: "/groups",
        name: "Groups",
        component: () => import("@pages/server/src/views/ScGroupTree.vue"),
        meta: { title: "分组管理", icon: "Menu", showLink: false, rank: 32 },
      },
      {
        // 服务器配置（Settings Console）：配置与 SIP 运行管理归 server 页面模块。
        path: "/system-config",
        name: "SystemConfigView",
        component: () => import("@pages/server/src/views/SystemConfigView.vue"),
        meta: { title: "系统配置", icon: "Tools", showLink: true, rank: 34 },
      },
      {
        // 兼容旧链接：账号管理已迁到「主机管理 → 主机账号」，
        // 旧书签 / 外部引用仍打 /account，这里静默改道，不留 404。
        path: "/account",
        name: "AccountLegacy",
        redirect: "/host-accounts",
        meta: { title: "主机账号", showLink: false, rank: 35 },
      },
    ],
  },

  // ==================== Actuator 观测 ====================
  // 一个菜单入口 `/actuator`，11 个原生端点（健康 / 信息 / 指标 / 环境 / 日志级别 /
  // 映射 / Bean / 自动配置 / 线程 / 配置属性 / 定时任务）是同一页里的页签：
  // 排障时先看健康、再翻映射、必要时改日志级别，拆成 11 条侧边栏只会让导航比内容还长。
  // 页签状态只同步到 `?tab=`，不新增路由记录（见 @pages/actuator/src/routes）。
  {
    path: "/grp-actuator",
    name: "GroupActuator",
    meta: {
      // 同上：组标题与唯一子项「Actuator 观测」同名会连排两次。
      title: "运行时观测",
      icon: "Monitor",
      showLink: true,
      rank: 14,
    },
    children: actuatorRoutes,
  },

  // ==================== 日志（已移除） ====================
  // 原「日志管理」分组（/grp-logs → /logs/sys、/logs/user）指向 @pages/system 的
  // SysLogManage / UserLogManage，后端是 /manage/**，monitor 没有 —— 同属本次移除的
  // 系统域页面。主机侧真正的事件/日志是「主机资产 → 某台服务器 → 系统事件」工作区页签
  // （ArgusEvents：Windows 事件通道 / Linux journald 或 syslog / macOS 统一日志，只读、手动刷新），与本分组无关。

  // ==================== 日志中心 ====================
  // @pages/logger：视图 / API / 路由同源，宿主只做一行展开（与调试中心同款接法）。
  // 后端 = monitor 进程内 logger-starter 服务端（plugin.logger.type=both），
  // /v2/logger/** 由现有 "/v2" 代理转发到 monitor 后端；四页均带凭据访问。
  ...createLoggerRoutes(),

  // ==================== 各功能包的隐藏路由合并 ====================
  // 以下几组路由的声明在各自的功能包里（视图、API、路由同源），宿主只做合并，
  // 全部 showLink:false（不进侧边栏），由所属列表页「打开管理」进入。

  // 监控侧：服务发现 + 在线节点（隐藏）。
  // 协议服务节点页（/services）与串口助手（/serial-console）已随服务节点网关一起下线。
  {
    path: "/grp-service",
    name: "GroupService",
    meta: { title: "服务运维", icon: "Operation", showLink: true, rank: 15 },
    children: [...createServerServiceRoutes(), ...createMonitorRoutes()],
  },
  // AI 图像生成工作台：不进监控侧边栏，但登录后的 /home 直接落真实工作台。
  {
    path: "/home",
    name: "HomeWorkspace",
    component: HomeView,
    meta: { title: "图像工作台", icon: "Picture", showLink: false, rank: 0 },
  },
  ...createServerDiscoveryRoutes({ activeMenu: "/server/hosts" }),
  ...createMonitorManageRoutes({ activeMenu: "/server/hosts" }),

  // 数据源管理页：全部 showLink:false（不进侧边栏），由「数据中心」的「打开管理」进入，
  // 侧边栏仍停在 /datasource 上。activeMenu 指向本应用的数据源列表路径。
  ...createDatasourceManageRoutes({ activeMenu: "/datasource" }),

  // 数据源运行时配置页（/datasource-hub，隐藏路由）：Calcite 联邦 / 分库分表
  // 运行期实时配置，与数据源台账（@pages/datasource）互补；侧边栏高亮回指数据源中心。
  ...createDatasourceHubRoutes({ activeMenu: "/datasource" }),

  // 功能包路由：@pages/system 已整体移除（见文件头的移除说明）——
  // monitor 后端没有任何 /manage/** 实现，16 个系统域页面只会让侧边栏多出一堆点开即 404 的条目。
  //
  // 2026-11-02 的 395b0c4b25 曾把 achievement / collect / job / message / signin / task
  // 六个包一起并入，同样只接了前端、没接后端，且多数包在 monitor 里没有对应 starter：
  //   - achievement / signin：后端只在系统管理应用（18170），monitor 的 /achievement、/signin
  //     在 /actuator/mappings 里计数为 0，菜单标题也因缺 i18n key 直接显示 menu.achievement；
  //   - collect/job 现经独立代理重新接入「采集管理」，不使用 monitor 的业务端点；
  //     数据连接仍复用本站「数据中心 → 数据源中心」，不重复菜单。
  //   - message：monitor 只有 send/log/template/站内信，没有 pages/message 需要的
  //     provider CRUD 与 channel/list；provider 实现所在的 message-starter 与 system-starter
  //     同名 Bean 冲突，不能同进程引入；
  //   - achievement / message / signin；
  //   - job 的调度控制台现走 /collect/api/v2/scheduler，交由独立调度节点提供。
  //

  // ==================== 独立全屏路由（不套 layout，不进菜单） ====================
  {
    // 协同管理分享链接：hash 模式下跳转 #/file-collabs/share/:id，
    // standalone 让 registerRoutesUnderLayout 注册为顶层路由（无侧边栏/顶栏）。
    path: "/file-collabs/share/:id",
    name: "FileCollabShare",
    component: () => import("@pages/filesystem/src/views/FileCollabShareView.vue"),
    meta: { title: "协同分享", showLink: false, standalone: true },
  },
  {
    // 协同文档全屏编辑：新标签页打开 #/file-collabs/edit/:id，
    // 无侧边栏、无返回栏，专注编辑；保存由编辑器内部定时异步完成。
    path: "/file-collabs/edit/:id",
    name: "FileCollabEdit",
    component: () => import("@pages/filesystem/src/views/FileCollabEditView.vue"),
    meta: { title: "协同编辑", showLink: false, standalone: true },
  },
  {
    // OSGi 页面版式探索（10 套变体）：不进侧边栏，直达 /osgi-design 或
    // /osgi-design?variant=n 切换；键盘 1-9/0。仅版式评审用，选定后删除。
    path: "/osgi-design",
    name: "OsgiDesignPreview",
    component: () => import("@pages/osgi/src/design-preview/PreviewShell.vue"),
    meta: { title: "OSGi 版式探索", showLink: false, standalone: true, keepAlive: false },
  },
  {
    // 邮箱工作台全屏视图：不套侧边栏/顶栏（standalone），供「全屏打开」新标签页使用。
    path: "/account/mailbox-standalone",
    name: "AccountMailboxStandalone",
    component: () => import("@pages/account/src/account/mailx/MailxWorkbench.vue"),
    meta: { title: "邮箱管理（全屏）", showLink: false, standalone: true },
  },
  {
    path: "/terminal-standalone",
    name: "TerminalStandalone",
    component: () => import("@pages/server/src/views/StandaloneTerminal.vue"),
    meta: { title: "远程控制", showLink: false, standalone: true },
  },
  {
    // 虚拟桌面：主入口是「主机资产」右侧工作区里的一个页签（与远控 / 文件管理平级），
    // 由 AssetsView 的 openDesktop 直接 openTab，不经过路由跳转。
    //
    // 这里只留一条兼容跳板：旧的 /desktop/:hostId 书签落到主机资产深链
    // （/assets?hostId=13&tab=desktop），落地后由 applyDeepLink 打开那个桌面页签。
    // 桌面是按主机开的，所以也不给它挂在全局侧边栏上。
    path: "/desktop/:hostId?",
    name: "VirtualDesktop",
    redirect: (to) => {
      const raw = Array.isArray(to.params.hostId) ? to.params.hostId[0] : to.params.hostId;
      return {
        path: "/assets",
        query: raw ? { hostId: String(raw), tab: "desktop" } : { tab: "desktop" },
      };
    },
    // 兼容跳板必须显式隐藏：菜单由路由树推导（buildMenuFromRoutes），
    // 没有 meta 时 showLink !== false 会被当成可见菜单，title 为空 → 侧栏出现
    // 一个只有默认图标、没有文字的空白菜单项（2026-12-11 修复）。
    meta: { title: "虚拟桌面", showLink: false },
  },
  {
    // 桌面窗口的独立弹出页：窗口标题栏的「在新标签页打开」走这里。
    // standalone 保证新标签页里只渲染那一个窗口（没有侧边栏 / 页签栏 / Dock）。
    path: "/desktop-window/:hostId?",
    name: "VirtualDesktopWindow",
    component: () => import("@pages/server/src/views/desktop/DesktopView.vue"),
    meta: { title: "虚拟桌面", showLink: false, standalone: true },
  },
  // ColabBook 门户（@pages/colabbook）：Google Colab 官方托管 MCP 的运行时管理
  // 与代码执行。后端 = monitor（194:8082）的
  // spring-api-support-common-colabbook-starter（/api/colabbook/**）。
  // 分组 /grp-colabbook 下两个叶子页：运行时管理 / 代码执行。
  ...colabRoutes,
];

export default monitorRoutes;
