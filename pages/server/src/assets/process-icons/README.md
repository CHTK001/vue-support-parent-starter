# 进程图标（静态资源）

把从**厂商官网或原安装目录**取得的应用图标放这里，文件名 = 进程 exe 名（小写，`.exe` 可省略），支持
`.png` / `.svg` / `.ico`：

```
chrome.exe.png
msedge.exe.png
java.exe.png
node.exe.png
mysqld.exe.png
Code.exe.png
```

`ArgusProcesses.vue` 用 `import.meta.glob("../../assets/process-icons/*.{png,svg,ico}")`
自动收录，按当前进程的 exe（兼容完整路径与大小写）匹配图片；分组、子进程、列表与详情共用同一套映射。
不沿父进程继承图标，例如由 cmd 启动的 Java 仍使用 Java 图标。未收录时统一显示已导入的 Element Plus `Files` 中性文件线图标，不手绘品牌、不加随机色块。

> 取图规则：只用厂商官网或安装目录里的原图（`<官网>/favicon.ico`、`apple-touch-icon.png`、
> `favicon.png`），不要用第三方图标站。导入前确认可商用与尺寸（16×16 或 32×32 最清晰）。
> 只登记实际存在的图片，不写占位资源路径；本目录已收录的图片可直接复用。
