# Q 版动态头像框公共素材

本目录属于 Vue 工作区共享 `public`，所有使用 `createVite` 的应用均可访问。
共 29 款独立设计：十二星座、十二生肖、生日蛋糕、4 款 MC 像素风。

双击 [index.html](./index.html) 可查看全部素材、动画与 32px 顶栏试戴。
开发服务运行时地址：`/assets/avatar-frames/q-series/index.html`，非根 base 应加应用前缀。

每款包含四个文件：

- `<key>.apng`：384×384 大图动图。
- `<key>-compact.apng`：128×128 顶栏动图。
- `<key>.png`、`<key>-compact.png`：同画布静帧。

合计 58 个 APNG、58 个 PNG，按 29 款设计计数。全部动图为 48 帧、50ms/帧、
2.4 秒无限循环。中心透明圆孔直径占画布 0.5，框层显示尺寸应为头像本体的 2 倍。
32px 头像使用 64px 图层，104px 头像使用 208px 图层。顶部主题饰品独立摆动，圆环保持固定。

`catalog.json` 为通用资源清单，`catalog.js` 供离线预览读取；二者的路径均相对本目录。
`frameId` 只引用现有后端 ID，MC 无虚构 ID；素材清单不能替代后端资格/佩戴目录。

源文件位于 `pages/system/scripts/avatar-frame-art.html`，生成命令：

```powershell
node pages/system/scripts/build-avatar-frames.mjs
```

生成后自动同步本目录。仅同步现有素材可执行：

```powershell
node pages/system/scripts/publish-avatar-frames.mjs
```

主题令牌和预览默认头像从共享包复制，由同步脚本保持一致；不在预览页另设颜色令牌。
