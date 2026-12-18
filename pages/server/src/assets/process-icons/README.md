# 进程图标（静态资源）

把从**厂商官网**取得的应用图标放这里，文件名 = 进程 exe 名（小写、带扩展名），支持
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
自动收录，命中就用图片，没命中按进程族画线条字形（浏览器 / 终端 / Java / Node / 数据库 /
安全 / 编辑器 / 系统 / 文件）。子进程与分组行共用同一套图标。

> 取图规则：只用厂商官网或安装目录里的原图（`<官网>/favicon.ico`、`apple-touch-icon.png`、
> `favicon.png`），不要用第三方图标站。导入前确认可商用与尺寸（16×16 或 32×32 最清晰）。
> 本机当前访问不了多数厂商站点（`https://www.google.com/favicon.ico` 回 000），
> 所以这个目录暂时为空，界面走字形兜底。
