/**
 * @pages/album 包根入口。
 *
 * <p>只做「导出收敛」：把本包的路由工厂与相册 API 暴露给宿主 app，
 * 宿主按需深导入（{@code @pages/album/src/...}）即可。</p>
 *
 * <p>路由工厂：{@link albumRoutes}（视图与 API 同源）。</p>
 *
 * @author CH
 * @since 4.0.0.52
 */
export { albumRoutes } from "./routes";
export {
  listAlbums,
  createAlbum,
  updateAlbum,
  deleteAlbum,
  listPhotos,
  groupByDate,
  addPhotos,
  deletePhoto,
  setManualTags,
  aiTagPhoto,
  type AlbumDTO,
  type AlbumDateGroupDTO,
  type AlbumPhotoDTO,
  type AlbumPhotoItem,
  type AlbumSaveRequest,
  type AlbumPhotoTagRequest,
} from "./api/albumApi";
