/**
 * 相册 API（@pages/album）。
 *
 * <p>全部走 {@code /album/**} 用户端点（owner 隔离，后端 {@code requireSelfOrAdmin}），
 * 业务失败由 {@code unwrapResult} 抛出携带后端 msg 的 Error，页面统一 ElMessage 提示。</p>
 *
 * <p>上传：照片文件本体复用宿主 common-service 的 {@code POST /v2/file/upload}（form-data
 * {@code file} + {@code fileBucket=default}），返回 {@code data.url}（可直接交给 img 的
 * 相对回显地址）+ {@code data.key}；相册模块只登记元数据、不承接文件字节。</p>
 */
import { http, unwrapResult } from "@repo/utils";

/** 相册后端根前缀（monitor 宿主 vite 需单独代理，见 vite.config.ts） */
const B = "/album";

/** 图片扩展名到 MIME 的固定映射；上传链路复用，不在每张图上传时重新创建。 */
const IMAGE_MIME_BY_EXTENSION: Readonly<Record<string, string>> = Object.freeze({
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  bmp: "image/bmp",
  webp: "image/webp",
});

const unwrap = <T>(res: unknown): T => unwrapResult<T>(res);

/** 请求体转可序列化对象（接口类型无索引签名，直接传会被 http().data 拒绝） */
const body = (payload: object): Record<string, unknown> => payload as unknown as Record<string, unknown>;

/** 相册视图（GET /album/list/{userId}） */
export interface AlbumDTO {
  /** 相册ID */
  id: number;
  /** 相册名称 */
  albumName: string;
  /** 封面文件 key（/v2/file/upload 返回） */
  coverKey?: string | null;
  /** 封面文件 url（/v2/file/view） */
  coverUrl?: string | null;
  /** 备注 */
  remark?: string | null;
  /** 状态：1启用 0禁用 */
  status?: number;
  /** 创建时间 */
  createTime?: string | null;
  /** 照片数（列表时聚合；可能为 null） */
  photoCount?: number | null;
}

/** 照片元数据视图 */
export interface AlbumPhotoDTO {
  /** 照片ID */
  id: number;
  /** 相册ID */
  albumId: number;
  /** 文件 key（/v2/file/upload 返回） */
  fileKey: string;
  /** 文件 url（/v2/file/view） */
  fileUrl?: string | null;
  /** 拍摄时间（按日期分组依据） */
  shootTime?: string | null;
  /** 上传时间 */
  uploadTime?: string | null;
  /** 手动标签 */
  tags?: string[];
  /** AI 标注标签 */
  aiTags?: string[];
  /** AI 标注状态：NONE / PENDING / DONE / FAILED */
  aiStatus?: string;
  /** AI 标注所用模型 */
  aiModel?: string | null;
  /** 创建时间 */
  createTime?: string | null;
}

/** 按日期分组的一组照片 */
export interface AlbumDateGroupDTO {
  /** 分组日期（优先拍摄日期，缺失按上传日期） */
  date: string;
  /** 该日期下的照片（按时间倒序） */
  photos: AlbumPhotoDTO[];
}

/** 相册创建/更新入参（主键为空=新建，非空=更新） */
export interface AlbumSaveRequest {
  /** 相册ID（更新时必填，新建为空） */
  id?: number | null;
  /** 相册名称 */
  albumName: string;
  /** 封面文件 key（/v2/file/upload 返回） */
  coverKey?: string | null;
  /** 封面文件 url（/v2/file/view） */
  coverUrl?: string | null;
  /** 备注 */
  remark?: string | null;
}

/** 单张照片元数据入参 */
export interface AlbumPhotoItem {
  /** 文件 key（/v2/file/upload 返回） */
  fileKey: string;
  /** 文件 url（/v2/file/view） */
  fileUrl?: string | null;
  /** 拍摄时间（为空按上传时间） */
  shootTime?: string | null;
}

/** 批量登记照片元数据入参 */
export interface AlbumPhotoAddRequest {
  /** 相册ID */
  albumId: number;
  /** 照片元数据列表 */
  photos: AlbumPhotoItem[];
}

/** 手动标签写入入参（覆盖式） */
export interface AlbumPhotoTagRequest {
  tags: string[];
}

/** 相册列表（本人） */
export function listAlbums(userId: number | string) {
  return http()
    .get(`${B}/list/${userId}`)
    .then<AlbumDTO[]>((r) => unwrap<AlbumDTO[]>(r));
}

/** 新建相册，返回新相册ID */
export function createAlbum(userId: number | string, request: AlbumSaveRequest) {
  return http()
    .post(`${B}/${userId}`)
    .data(body(request))
    .then<number>((r) => unwrap<number>(r));
}

/** 更新相册（request.id 必填） */
export function updateAlbum(userId: number | string, request: AlbumSaveRequest) {
  return http()
    .put(`${B}/${userId}`)
    .data(body(request))
    .then<void>((r) => unwrap<void>(r));
}

/** 删除相册（含照片元数据，文件本体留在宿主存储） */
export function deleteAlbum(userId: number | string, albumId: number | string) {
  return http()
    .delete(`${B}/${userId}/${albumId}`)
    .then<void>((r) => unwrap<void>(r));
}

/** 照片列表（本人），支持按日期与标签关键字过滤 */
export function listPhotos(
  userId: number | string,
  albumId: number | string,
  filter?: { date?: string; tag?: string },
) {
  const q = new URLSearchParams();
  if (filter?.date) q.set("date", filter.date);
  if (filter?.tag) q.set("tag", filter.tag);
  const query = q.toString();
  return http()
    .get(`${B}/${userId}/${albumId}/photos${query ? `?${query}` : ""}`)
    .then<AlbumPhotoDTO[]>((r) => unwrap<AlbumPhotoDTO[]>(r));
}

/** 按日期分组（本人） */
export function groupByDate(userId: number | string, albumId: number | string) {
  return http()
    .get(`${B}/${userId}/${albumId}/by-date`)
    .then<AlbumDateGroupDTO[]>((r) => unwrap<AlbumDateGroupDTO[]>(r));
}

/** 批量登记照片元数据（本人；同一相册同一 fileKey 重复登记幂等跳过） */
export function addPhotos(userId: number | string, request: AlbumPhotoAddRequest) {
  return http()
    .post(`${B}/${userId}/${request.albumId}/photos`)
    .data(body(request))
    .then<void>((r) => unwrap<void>(r));
}

/** 删除照片元数据行（本人） */
export function deletePhoto(userId: number | string, photoId: number | string) {
  return http()
    .delete(`${B}/${userId}/photo/${photoId}`)
    .then<void>((r) => unwrap<void>(r));
}

/** 覆盖式写入手动标签（本人） */
export function setManualTags(userId: number | string, photoId: number | string, tags: string[]) {
  return http()
    .put(`${B}/${userId}/photo/${photoId}/tags`)
    .data(body({ tags } as AlbumPhotoTagRequest))
    .then<void>((r) => unwrap<void>(r));
}

/** AI 标注单张照片（本人，同步触发；未装配可用 AI 客户端时后端回 503） */
export function aiTagPhoto(userId: number | string, photoId: number | string) {
  return http()
    .post(`${B}/${userId}/photo/${photoId}/ai-tag`)
    .then<AlbumPhotoDTO>((r) => unwrap<AlbumPhotoDTO>(r));
}

/**
 * 上传照片文件（复用宿主 /v2/file/upload），返回可直接展示的回显地址。
 *
 * @param file 图片文件（后端校验 image/* 与大小上限）
 * @returns { url, key }：url 直接交给 img，key 与 url 一并登记进相册元数据
 */
export async function uploadPhoto(file: File): Promise<{ url: string; key: string }> {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const imageType =
    file.type.startsWith("image/")
      ? file.type
      : IMAGE_MIME_BY_EXTENSION[extension] ?? "";
  const uploadFile = imageType && file.type !== imageType
    ? new File([file], file.name, { type: imageType, lastModified: file.lastModified })
    : file;
  const form = new FormData();
  form.append("file", uploadFile);
  form.append("fileBucket", "default");
  const res = await http().post("/v2/file/upload").data(form);
  const data = unwrap<{ url?: string; key?: string } | null>(res);
  if (!data || !data.url) {
    throw new Error("上传返回缺少图片地址");
  }
  return { url: data.url, key: data.key ?? "" };
}
