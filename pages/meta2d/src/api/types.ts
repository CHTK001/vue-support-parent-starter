/**
 * Meta2D 组态前端类型。
 *
 * <p>与后端 {@code com.chua.starter.meta2d.support} 的实体/record 一一对应；
 * 画布 JSON 本身沿用 {@code @meta2d/core} 的 {@code Meta2dData}，本文件不重复声明。</p>
 *
 * @author CH
 * @since 4.0.0.51
 */

/** 平台分页信封（PageResult） */
export interface Meta2dPageResult<T> {
  /** 当前页 */
  pageNo: number;
  /** 每页条数 */
  pageSize: number;
  /** 总页数 */
  totalPages: number;
  /** 总条数 */
  total: number;
  /** 数据行 */
  data: T[];
}

/** 数据源类型：本地设备台账 / ThingsBoard */
export type Meta2dDatasourceType = "local" | "thingsboard";

/** 画布工程（列表行不含画布 JSON） */
export interface Meta2dProject {
  /** 工程 ID */
  meta2dProjectId: string;
  /** 工程名称 */
  meta2dProjectName: string;
  /** 业务分类 */
  meta2dProjectCategory?: string | null;
  /** 备注 */
  meta2dProjectRemark?: string | null;
  /** 数据源类型 */
  meta2dProjectDatasourceType?: string | null;
  /** 数据源台账 ID */
  meta2dProjectDatasourceId?: string | null;
  /** 画布 JSON（仅详情接口返回） */
  meta2dProjectData?: string | null;
  /** 画布宽 */
  meta2dProjectWidth?: number | null;
  /** 画布高 */
  meta2dProjectHeight?: number | null;
  /** 图元数 */
  meta2dProjectPenCount?: number | null;
  /** 状态：0 草稿 / 1 已发布 / 2 归档 */
  meta2dProjectStatus?: number | null;
  /** 已发布快照（仅详情返回） */
  meta2dProjectPublishedData?: string | null;
  /** 发布版本号 */
  meta2dProjectPublishVersion?: number | null;
  /** 更新时间 */
  updateTime?: string | null;
  /** 创建时间 */
  createTime?: string | null;
  /** 创建人姓名 */
  createName?: string | null;
}

/** 画布保存请求 */
export interface Meta2dProjectSaveRequest {
  /** 工程 ID；为空表示新建 */
  meta2dProjectId?: string | null;
  /** 工程名称 */
  meta2dProjectName: string;
  /** 业务分类 */
  meta2dProjectCategory?: string | null;
  /** 备注 */
  meta2dProjectRemark?: string | null;
  /** 数据源台账 ID */
  meta2dProjectDatasourceId?: string | null;
  /** 画布宽 */
  meta2dProjectWidth?: number | null;
  /** 画布高 */
  meta2dProjectHeight?: number | null;
  /** 画布 JSON */
  meta2dProjectData?: string | null;
}

/** 绑定模式：遥测读 / RPC 写 */
export type Meta2dBindingMode = "telemetry" | "rpc";

/** 图元数据绑定 */
export interface Meta2dBinding {
  /** 绑定 ID（保存时由服务端重建，前端不必回填） */
  meta2dBindingId?: string | null;
  /** 所属工程 */
  meta2dBindingProjectId?: string | null;
  /** 图元 ID */
  meta2dBindingPenId: string;
  /** 图元显示名 */
  meta2dBindingPenName?: string | null;
  /** 绑定模式 */
  meta2dBindingMode: Meta2dBindingMode;
  /** 数据点标识（本地指标 key / ThingsBoard 遥测键） */
  meta2dBindingKey: string;
  /** 写入的图元属性 */
  meta2dBindingProperty?: string | null;
  /** 显示单位 */
  meta2dBindingUnit?: string | null;
  /** 数值映射规则 JSON */
  meta2dBindingMapping?: string | null;
  /** RPC 方法名 */
  meta2dBindingRpcMethod?: string | null;
  /** RPC 参数模板 JSON */
  meta2dBindingPayload?: string | null;
  /** 排序号 */
  meta2dBindingSort?: number | null;
}

/** 数据源台账（令牌为掩码） */
export interface Meta2dDatasource {
  /** 数据源 ID */
  meta2dDatasourceId?: string | null;
  /** 名称 */
  meta2dDatasourceName: string;
  /** 类型 */
  meta2dDatasourceType: Meta2dDatasourceType;
  /** ThingsBoard 地址 */
  meta2dDatasourceBaseUrl?: string | null;
  /** 设备标识：local 为 device_info_id，thingsboard 为设备 UUID */
  meta2dDatasourceDeviceId?: string | null;
  /** 令牌掩码（****** 表示已配置；回传掩码表示不修改） */
  meta2dDatasourceToken?: string | null;
  /** 备注 */
  meta2dDatasourceRemark?: string | null;
  /** 状态：1 启用 / 0 停用 */
  meta2dDatasourceStatus?: number | null;
  /** 更新时间 */
  updateTime?: string | null;
}

/** 遥测点 */
export interface Meta2dTelemetryPoint {
  /** 数据点标识 */
  key: string;
  /** 显示名 */
  name?: string | null;
  /** 读数原文 */
  value?: string | null;
  /** 单位 */
  unit?: string | null;
  /** 数据时间 */
  timestamp?: string | null;
}

/** RPC 下发结果 */
export interface Meta2dRpcResult {
  /** 是否成功 */
  success: boolean;
  /** 结果说明 */
  message?: string | null;
  /** 远端响应体 */
  body?: string | null;
}
