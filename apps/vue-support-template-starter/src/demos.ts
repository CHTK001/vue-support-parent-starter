/**
 * 组件示例目录（数据驱动）
 *
 * <p>每个组件一条 {@link DemoNode}：以「组件名 + 最小 props + 可选插槽文本」描述一个
 * 可直接渲染的示例，由 {@code Gallery.vue} 经 {@code <component :is>} 动态渲染。
 * 选择数据驱动而非逐个手写模板的原因：</p>
 * <ul>
 *   <li>组件已由 installUi 全局注册，模板里写死全部标签只会重复登记信息；</li>
 *   <li>动态组件 + 宽类型 props 绕开逐组件的类型耦合，新增组件只加一条数据；</li>
 *   <li>单个组件渲染异常由 Gallery 的 onErrorCaptured 捕获展示，不拖垮整页。</li>
 * </ul>
 *
 * <p>props 形状以各组件实际定义为准；示例只保证「能挂载、可点开看」，
 * 业务用法请以组件库 README / 各组件 index.ts 注释为准。</p>
 */

/** 示例图片（内联 SVG data URI，离线可用，不依赖网络与后端） */
function svgImage(fill: string, label: string): string {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180">' +
    `<rect width="100%" height="100%" fill="${fill}"/>` +
    `<text x="50%" y="50%" fill="#ffffff" font-size="26" text-anchor="middle" dominant-baseline="middle">${label}</text>` +
    "</svg>";
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const DEMO_IMG_A = svgImage("#409eff", "示例图 A");
const DEMO_IMG_B = svgImage("#67c23a", "示例图 B");

/** 文档页可复用的示例图片（catalog 覆盖预览参数时按同一组图生成数据） */
export const DEMO_IMAGES = [DEMO_IMG_A, DEMO_IMG_B]

/** 单个示例节点：组件名 + props + 默认插槽文本 + 子节点（用于 Tabs/Form 等组合） */
export interface DemoNode {
  /**
   * 全局注册的组件名（顶层条目须在 install.ts componentLoaders 中存在）。
   *
   * <p>只有 {@code children} 里才允许出现 ReKit 组合件（ReFormItem、ReRadio、
   * ReRadioGroup 等）——它们由 {@code app.use(ReKit)} 注册，不是独立的 install 键。</p>
   */
  name: string;
  /** 传给组件的 props（宽类型，形状以组件实际定义为准） */
  props?: Record<string, unknown>;
  /** 默认插槽文本 */
  slot?: string;
  /** 一句话说明（渲染在示例卡标题下方） */
  note?: string;
  /** 子节点（ReTabs > ReTab、ReForm > ReFormItem 等组合场景；组合件不要求是 install 键） */
  children?: DemoNode[];
}

/** 示例分组：与路由一一对应（/gallery/<key>） */
export interface DemoGroup {
  key: string;
  title: string;
  description: string;
  items: DemoNode[];
}

export const demoGroups: DemoGroup[] = [
  {
    key: "basic",
    title: "基础组件",
    description: "文本、按钮、输入、选择、标签、徽标、图标等最常用基础件",
    items: [
      { name: "ReText", slot: "ReText：统一文本组件", note: "文本展示（支持省略/复制等能力）" },
      { name: "ReButton", props: { type: "primary" }, slot: "主要按钮" },
      { name: "ReButton", slot: "次级按钮" },
      {
        name: "ReButtonGroup",
        props: {
          modelValue: "day",
          ariaLabel: "时间粒度切换",
          options: [
            { value: "day", label: "日" },
            { value: "week", label: "周" },
            { value: "month", label: "月" },
            { value: "year", label: "年", disabled: true },
          ],
        },
        note: "分段按钮组（v-model 单选，支持禁用项）",
      },
      { name: "ReInput", props: { modelValue: "", placeholder: "请输入内容" } },
      { name: "ReInputNumber", props: { modelValue: 42, min: 0, max: 100 } },
      { name: "RePassword", props: { modelValue: "", placeholder: "输入演示密码" }, note: "密码输入与强度提示" },
      { name: "ReCostText", props: { cost: 128 }, note: "请求耗时" },
      { name: "ReQrcode", props: { value: "Vue 组件文档", size: 180, scanning: true, copyable: true }, note: "本地生成二维码，支持复制与扫描动效" },
      {
        name: "ReSelect",
        props: {
          modelValue: "a",
          options: [
            { label: "选项一", value: "a" },
            { label: "选项二", value: "b" },
          ],
        },
      },
      { name: "ReDatePicker", note: "日期选择（默认单日）" },
      { name: "ReSegmented", props: { modelValue: "vue", options: [{ label: "Vue", value: "vue" }, { label: "React", value: "react" }] }, note: "分段选择（二态开关统一用此组件）" },
      { name: "ReSwitch", props: { modelValue: true } },
      { name: "ReTag", slot: "标签" },
      { name: "ReBadge", props: { value: 5 }, slot: "消息" },
      { name: "ReIcon", props: { name: "ep:edit", size: 20 }, note: "图标（Element Plus / Iconify / sprite）" },
      { name: "ReIconSelect", props: { modelValue: "ep:edit" }, note: "图标选择器" },
      { name: "ReStateIcon", note: "状态图标（成功/失败/运行中等）" },
      { name: "ReRibbon", slot: "带角标的卡片内容", note: "角标缎带" },
      {
        name: "ReBreadcrumb",
        props: { items: [{ label: "首页" }, { label: "组件模板" }] },
        note: "面包屑",
      },
      { name: "ReSectionHead", props: { title: "分区标题" }, note: "分区标题条" },
      { name: "ReStatusIndicator", note: "状态指示灯" },
    ],
  },
  {
    key: "form",
    title: "表单与录入",
    description: "表单、搜索、筛选、远程选择、上传、裁剪、Cron 表达式等录入能力",
    items: [
      {
        name: "ReForm",
        props: { labelWidth: 100 },
        note: "表单容器（ReFormItem 由 ReKit 提供）",
        children: [
          {
            name: "ReFormItem",
            props: { label: "用户名" },
            children: [{ name: "ReInput", props: { modelValue: "", placeholder: "请输入用户名" } }],
          },
          {
            name: "ReFormItem",
            props: { label: "年龄" },
            children: [{ name: "ReInputNumber", props: { modelValue: 18 } }],
          },
        ],
      },
      {
        name: "ReSearch",
        props: {
          title: "组件搜索",
          modelValue: {},
          filters: [{ key: "keyword", label: "关键词", type: "input", placeholder: "输入组件名" }],
        },
      },
      { name: "ReFilter", note: "筛选栏（按字段配置渲染查询条件）" },
      {
        name: "ReTagFilter",
        props: {
          data: [
            {
              title: "方向",
              key: "direction",
              multiple: true,
              options: [
                { label: "前端", value: "frontend" },
                { label: "后端", value: "backend" },
                { label: "算法", value: "algorithm" },
              ],
            },
          ],
        },
        note: "标签式筛选（分组多选/单选）",
      },
      { name: "ReCron", note: "Cron 表达式生成器" },
      { name: "ReRemoteSelect", props: { placeholder: "远程搜索选择" }, note: "远程数据源下拉" },
      { name: "ReUpload", note: "文件上传（直传 / 三种录入模式）" },
      { name: "ReUploadChunk", note: "分片上传" },
      { name: "ReFilePicker", note: "文件选择器" },
      { name: "ReCardTextarea", props: { modelValue: "组件示例", placeholder: "输入说明" }, note: "卡片式多行输入" },
      { name: "ReSignature", props: { modelValue: "", height: 180, seal: true }, note: "手写签名，确认后输出本地 PNG data URL" },
      { name: "RePlaceholderPicker", props: { groups: [{ label: "示例字段", items: [{ name: "title", description: "标题" }] }] }, note: "占位字段选择" },
      { name: "ReElementPicker", props: { visible: false }, note: "元素选择器（查看完整示例请进入组件参数与源码）" },
      { name: "ReCropper", props: { src: DEMO_IMG_A }, note: "图片裁剪（Cropperjs）" },
      { name: "ReAvatarCrop", props: { modelValue: DEMO_IMG_A, action: "/api/upload" }, note: "头像裁剪（v-model 头像地址 + 必填 action 上传地址）" },
    ],
  },
  {
    key: "data",
    title: "数据展示",
    description: "表格、分页、树、时间线、图片、代码、统计数字、趋势等数据呈现",
    items: [
      {
        name: "ReTable",
        props: {
          pagination: false,
          layoutTable: { fill: false, minHeight: 0 },
          columns: [
            { label: "名称", prop: "name" },
            { label: "状态", prop: "status" },
            { label: "耗时", prop: "cost" },
          ],
          data: [
            { name: "节点 A", status: "在线", cost: "12ms" },
            { name: "节点 B", status: "离线", cost: "-" },
            { name: "节点 C", status: "在线", cost: "35ms" },
          ],
        },
        note: "表格（默认 vxe 引擎）",
      },
      { name: "RePagination", props: { total: 120, pageSize: 10, currentPage: 1 } },
      {
        name: "ReTree",
        props: {
          data: [
            {
              label: "一级 1",
              children: [{ label: "二级 1-1" }, { label: "二级 1-2" }],
            },
            { label: "一级 2" },
          ],
        },
      },
      {
        name: "ReTimeline",
        props: {
          items: [
            { title: "事件一", content: "服务启动完成", time: "10:00" },
            { title: "事件二", content: "健康检查通过", time: "10:05" },
          ],
        },
        note: "时间线",
      },
      {
        name: "ReCarousel",
        note: "轮播（子项为普通块级元素时按默认样式展示）",
        children: [
          { name: "div", props: { class: "tpl-carousel-pane", style: "background:#409eff" }, slot: "1" },
          { name: "div", props: { class: "tpl-carousel-pane", style: "background:#67c23a" }, slot: "2" },
          { name: "div", props: { class: "tpl-carousel-pane", style: "background:#e6a23c" }, slot: "3" },
        ],
      },
      {
        name: "ReAlbum",
        props: {
          items: [
            { id: 1, src: DEMO_IMG_A, label: "图片 1" },
            { id: 2, src: DEMO_IMG_B, label: "图片 2" },
          ],
          columns: 2,
        },
        note: "相册（items 为 { id, src, label } 列表）",
      },
      { name: "ReImage", props: { src: DEMO_IMG_A }, note: "图片（预览 / 懒加载）" },
      {
        name: "ReImageGroup",
        note: "图片组",
        children: [
          { name: "ReImage", props: { src: DEMO_IMG_A } },
          { name: "ReImage", props: { src: DEMO_IMG_B } },
        ],
      },
      { name: "ReImageCompare", props: { leftImage: DEMO_IMG_A, rightImage: DEMO_IMG_B }, note: "图片对比" },
      { name: "ReCode", props: { disabled: false }, note: "验证码输入（分段 OTP，可用 disabled 禁用）" },
      { name: "ReRichText", note: "富文本编辑器（TipTap）" },
      { name: "ReTypeIt", slot: "打字机效果文本", note: "打字机动画" },
      { name: "ReStat", props: { title: "在线用户", value: 128 }, note: "单项统计" },
      { name: "ReStatCard", props: { title: "CPU 使用率", value: "36%" }, note: "统计卡片" },
      {
        name: "ReStatsCard",
        props: {
          list: [
            { title: "节点数", value: 12 },
            { title: "任务数", value: 34 },
          ],
        },
        note: "多指标统计卡",
      },
      { name: "ReCountup", props: { value: 2026 }, note: "数字滚动" },
      { name: "ReCountdown", props: { duration: 60, total: 60000 }, note: "倒计时" },
      { name: "ReTrend", props: { value: 12.6 }, note: "趋势（涨跌）" },
      { name: "ReTime", props: { value: Date.now() }, note: "时间格式化展示" },
      { name: "ReIp", props: { modelValue: "192.168.1.10" }, note: "IP 输入" },
      { name: "ReIpText", props: { ip: "10.20.30.40", address: "内网地址" }, note: "IP 展示" },
      { name: "ReProgress", props: { progress: 0.66 }, note: "进度条（0~1）" },
    ],
  },
  {
    key: "feedback",
    title: "反馈与浮层",
    description: "弹窗、抽屉、浮窗、加载、骨架屏、空态、错误与站内消息等反馈能力",
    items: [
      { name: "ReDialog", props: { modelValue: false, title: "示例弹窗" }, note: "弹窗（受控开关，默认收起）" },
      { name: "ReDrawer", props: { modelValue: false, title: "示例抽屉" }, note: "抽屉（受控开关，默认收起）" },
      { name: "ReFloatWindow", props: { modelValue: false }, note: "浮动窗（受控，默认收起）" },
      { name: "ReProgressDialog", props: { modelValue: false }, note: "进度弹窗（受控，默认收起）" },
      { name: "ReLoading", note: "加载中" },
      { name: "ReLoader", note: "全局加载遮罩（路由级由 attachRouterLoader 接管）" },
      { name: "ReSkeleton", note: "骨架屏" },
      { name: "ReEmpty", props: { description: "暂无数据" }, note: "空态" },
      { name: "ReErrorState", props: { type: "server", title: "服务器暂时不可用", description: "服务未能正常响应，请稍后重试。" }, note: "失败重试状态（empty/loading 亦在此）" },
       { name: "ReErrorBar", props: { message: "示例：加载失败，请重试" }, note: "错误条" },
      { name: "RePanelError", note: "面板级错误占位" },
      { name: "ReQuickPick", props: { visible: false, placeholder: "搜索或新建分支" }, note: "快速选择浮层：搜索 + 分组 + 键盘（可开关查看）" },
      { name: "ReStationMessage", note: "站内信入口" },
      { name: "ReProgressDialog", props: { layout: "floating", tasks: [] }, note: "全局过程任务浮层宿主" },
    ],
  },
  {
    key: "layout",
    title: "导航与布局",
    description: "卡片、滚动条、滚动导航、页签、分栏、命令面板、IDE 布局壳与 ReKit 组合件",
    items: [
      { name: "ReCard", props: { title: "示例卡片" }, slot: "卡片内容", note: "卡片容器" },
      {
        name: "ReScrollbar",
        props: { height: 120 },
        slot: "滚动容器内容：把一段较长的文本放进 ReScrollbar，即可获得统一风格的自定义滚动条。",
        note: "自定义滚动条",
      },
      {
        name: "ReScrollNav",
        props: { height: "44px", gap: 8 },
        note: "滚动导航（横向滚动容器 + 前后按钮）",
        children: [
          { name: "div", props: { class: "tpl-scroll-line" }, slot: "第 1 段" },
          { name: "div", props: { class: "tpl-scroll-line" }, slot: "第 2 段" },
          { name: "div", props: { class: "tpl-scroll-line" }, slot: "第 3 段" },
        ],
      },
      {
        name: "ReTabs",
        note: "页签组",
        children: [
          { name: "ReTab", props: { label: "页签一" }, slot: "页签一内容" },
          { name: "ReTab", props: { label: "页签二" }, slot: "页签二内容" },
        ],
      },
      {
        name: "ReTab",
        props: { modelValue: "overview", tabs: [{ name: "overview", label: "概览" }, { name: "settings", label: "设置" }] },
        note: "单页签（ReTabs 的条目组件）",
      },
      {
        name: "ReTags",
        props: {
          items: [
            { name: "code", label: "代码", icon: "Document", active: true },
            { name: "design", label: "设计", icon: "Brush" },
            { name: "data", label: "数据", icon: "Histogram" },
            { name: "locked", label: "未开放", icon: "Lock", disabled: true },
          ],
          itemSize: 30,
          iconSize: 15,
        },
        note: "叠放图标标签组（悬停展开；旧 tabs 用法仍兼容）",
      },
      {
        name: "ReSplitLayout",
        note: "分栏布局（左右两栏）",
        children: [
          { name: "div", props: { class: "tpl-split-pane" }, slot: "左栏" },
          { name: "div", props: { class: "tpl-split-pane" }, slot: "右栏" },
        ],
      },
      { name: "ReSeamlessScroll", note: "无缝滚动", children: [
        { name: "div", props: { class: "tpl-scroll-line" }, slot: "第 1 条滚动数据" },
        { name: "div", props: { class: "tpl-scroll-line" }, slot: "第 2 条滚动数据" },
        { name: "div", props: { class: "tpl-scroll-line" }, slot: "第 3 条滚动数据" },
      ] },
      { name: "ReContextMenu", note: "右键菜单（长按/右键触发）" },
      { name: "ReRailSplit", props: { width: 260 }, note: "可拖动的左右分栏手柄" },
      { name: "ReCommand", note: "命令面板入口（点击唤起）" },
      { name: "ReLazy", slot: "懒加载内容", note: "进入视口才渲染" },
      { name: "ReAsync", note: "异步任务容器（传入 task 后展示加载/结果/错误三态）" },
      {
        name: "ReKit",
        note: "ReKit 组合包：一次注册 ReOption / ReFormItem / ReRow / ReCol / ReRadioGroup / ReTreeSelect / ReDescriptions / ReAlert / ReDivider / ReLink / ReAvatar 等小组件",
        children: [
          {
            name: "ReRadioGroup",
            props: { modelValue: "a" },
            children: [
              { name: "ReRadio", props: { value: "a" }, slot: "选项一" },
              { name: "ReRadio", props: { value: "b" }, slot: "选项二" },
            ],
          },
        ],
      },
      {
        name: "ReLayout",
        props: {
          title: "工作区",
          modelValue: "overview",
          tabs: [
            { id: "overview", label: "概览", icon: "HomeFilled", closable: true },
            { id: "settings", label: "设置", icon: "Setting", closable: true, dirty: true },
          ],
          bottomTabs: [
            { id: "terminal", label: "终端" },
            { id: "problems", label: "问题", icon: "WarningFilled" },
          ],
          bottomActive: "terminal",
          showBottomPanel: true,
        },
        note: "IDE 布局壳（页签 + 资源管理器 + 底部面板）",
        children: [
          { name: "div", props: { class: "tpl-scroll-line" }, slot: "概览面板：左侧资源树、右侧编辑区" },
          { name: "div", props: { class: "tpl-scroll-line" }, slot: "设置面板" },
        ],
      },
      {
        name: "ReLayoutTabs",
        props: {
          modelValue: "overview",
          tabs: [
            { id: "overview", label: "概览", icon: "HomeFilled", closable: true },
            { id: "settings", label: "设置", closable: true, dirty: true },
          ],
        },
        note: "布局页签条（可关闭/新建/右键菜单）",
      },
      {
        name: "ReLayoutTags",
        props: {
          modelValue: "overview",
          tabs: [
            { id: "overview", label: "概览", icon: "HomeFilled", closable: true },
            { id: "settings", label: "设置", closable: true },
          ],
        },
        note: "布局页签的兼容入口（与 ReLayoutTabs 同实现）",
      },
      {
        name: "ReLayoutTree",
        props: {
          modelValue: "app",
          nodes: [
            { id: "root", label: "示例工作区", kind: "root", children: [
              { id: "src", label: "src", kind: "folder", children: [
                { id: "app", label: "App.vue", kind: "file" },
                { id: "main", label: "main.ts", kind: "file", status: "M" },
              ] },
              { id: "readme", label: "README.md", kind: "md" },
            ] },
          ],
        },
        note: "资源管理器树（选中/展开/当前文件三态）",
      },
      {
        name: "ReLayoutStatusBar",
        props: {
          path: "apps/vue-support-template-starter/src",
          workspace: "示例工作区",
          branch: "main",
          ahead: 2,
          behind: 1,
          time: "20:12",
          eol: "CRLF",
          encoding: "UTF-8",
          indent: "空格: 4",
          language: "Vue",
        },
        note: "底部状态栏（路径/分支/行尾/编码）",
      },
      {
        name: "ReLayoutSearch",
        props: {
          query: "ReLayout",
          files: [
            { id: "f1", label: "ReLayout.vue", matches: [{ line: 44, text: "const props = withDefaults(defineProps<{", start: 20, length: 8 }] },
            { id: "f2", label: "types.ts", matches: [{ line: 3, text: "export interface ReLayoutTab {", start: 17, length: 8 }] },
          ],
        },
        note: "全局搜索（查找/替换 + 按文件分组结果）",
      },
      {
        name: "ReLayoutMapCode",
        props: {
          lines: ["const title = '工作区'", "const tabs = ['概览', '设置']", "export default defineComponent({})"],
          activeLine: 2,
          activeColumn: 1,
        },
        note: "代码区（行号/缩略图/轻量着色）",
      },
      {
        name: "ReLayoutSwitcher",
        props: {
          modelValue: "files",
          items: [
            { id: "files", title: "文件", icon: "FolderOpened" },
            { id: "search", title: "搜索", icon: "Search", badge: 3 },
            { id: "git", title: "源代码管理", icon: "Share", badge: true },
          ],
        },
        note: "侧栏视图切换（图标 + 角标）",
      },
    ],
  },
  {
    key: "visual",
    title: "图表与三维",
    description: "ECharts 聚合图表、流图、关系图与 Three.js / 地图三维可视化",
    items: [
      {
        name: "ReChart",
        props: {
          type: "bar",
          categories: ["一月", "二月", "三月", "四月"],
          series: [{ name: "示例系列", data: [120, 200, 150, 180] }],
        },
        note: "聚合图表（type + engine 语法）",
      },
      {
        name: "ReCharts",
        props: {
          type: "line",
          categories: ["周一", "周二", "周三", "周四"],
          series: [{ name: "请求量", data: [32, 78, 56, 91] }],
        },
        note: "图表集合入口（与 ReChart 同一实现，独立包 @repo/ui/re-chart 导出）",
      },
      {
        name: "ReRouterTopology",
        props: {
          height: "320px",
          data: {
            nodes: [
              { id: "web", kind: "client", label: "Web 客户端", detail: "/chat", status: "active" },
              { id: "router", kind: "router", label: "路由分组", detail: "default", status: "active" },
              { id: "provider", kind: "provider", label: "模型提供商", detail: "OpenAI 兼容", status: "active" },
              { id: "model-a", kind: "model", label: "模型 A", status: "active" },
              { id: "model-b", kind: "model", label: "模型 B", status: "idle" },
            ],
            edges: [
              { from: "web", to: "router", active: true },
              { from: "router", to: "provider", active: true, label: "权重 0.7" },
              { from: "provider", to: "model-a", active: true },
              { from: "provider", to: "model-b", label: "备用" },
            ],
          },
        },
        note: "路由拓扑（节点分列 + 连线流动动画，独立包 @repo/ui/re-chart 导出）",
      },
      {
        name: "ReEcharts",
        props: {
          option: {
            tooltip: {},
            xAxis: { type: "category", data: ["A", "B", "C"] },
            yAxis: { type: "value" },
            series: [{ type: "line", data: [10, 30, 20] }],
          },
        },
        note: "ECharts 原生 option",
      },
      { name: "ReFlowGraph", note: "流程设计器：X6 平面 / Three.js 2.5D 双内核，改 engine 参数即可切换" },
      {
        name: "ReRelationGraph",
        props: {
          nodes: [
            { id: "1", label: "节点 A" },
            { id: "2", label: "节点 B" },
            { id: "3", label: "节点 C" },
          ],
          edges: [
            { source: "1", target: "2" },
            { source: "2", target: "3" },
          ],
        },
        note: "关系图",
      },
      { name: "ReThree", note: "Three.js 三维场景（WebGL）" },
      {
        name: "ReMap3D",
        props: {
          engine: "mars3d",
          height: 420,
          coordType: "wgs84",
          location: { lat: 39.9042, lng: 116.4074, zoom: 4, coordType: "wgs84" },
          pins: [
            { name: "北京节点", lat: 39.9042, lng: 116.4074, type: "server", coordType: "wgs84" },
            { name: "上海节点", lat: 31.2304, lng: 121.4737, type: "redis", coordType: "wgs84" },
            { name: "东京节点", lat: 35.6762, lng: 139.6503, type: "mysql", coordType: "wgs84" },
          ],
        },
        note: "三维地图（Mars3D/MapLibre/Google 3D 三引擎）",
      },
      { name: "ReAvatar3D", note: "3D 头像" },
      { name: "ReCanvasUi", note: "Canvas 界面元素" },
    ],
  },
  {
    key: "ai",
    title: "AI 业务组件",
    description: "对话、RAG、图像/视频生成、上色等 AI 能力组件（需业务侧接入服务后可用）",
    items: [
      { name: "ReChat", note: "对话组件（接会话/消息服务后可用）" },
      { name: "ReRagManager", note: "RAG 知识库管理" },
      { name: "ReRagChat", note: "RAG 问答对话" },
      { name: "ReImageGen", note: "图像生成" },
      { name: "ReVideoGen", note: "视频生成" },
      { name: "ReColorize", note: "图像上色" },
      { name: "ReClineCharacter", note: "AI 角色形象" },
    ],
  },
];

/** 全部示例条目数（用于概览页统计） */
export const demoItemCount = demoGroups.reduce((sum, g) => sum + g.items.length, 0);
