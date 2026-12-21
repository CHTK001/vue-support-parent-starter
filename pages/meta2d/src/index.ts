/**
 * @pages/meta2d IoT 组态设计器。
 *
 * <p>基于 {@code @meta2d/core} 的自由布局画布，数据面双数据源可切换
 * （本地设备台账 / ThingsBoard），绑定层由后端 {@code /v2/meta2d} 统一抽象。</p>
 *
 * <p>与既有能力划界：{@code ReFlowGraph} 负责流程/拓扑展示，本包负责「拖拽摆放 + 属性绑定 +
 * 遥测回填」的组态编辑；{@code @pages/lowcode} 是低代码页面搭建，{@code @pages/screen}
 * 是可视化大屏，{@code @pages/control} 是 WebRTC 远程控制，互不重叠。</p>
 *
 * @author CH
 * @since 4.0.0.51
 */
export { meta2dRoutes, createMeta2dRoutes } from "./routes";
export { default as Meta2dStudio } from "./views/Meta2dStudio.vue";
export { default as Meta2dProjectList } from "./views/Meta2dProjectList.vue";
export * from "./api/meta2dApi";
export * from "./api/types";
