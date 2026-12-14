# dsh-multi-window-panel

把任意会话放进独立的原生窗口，并从左侧栏统一管理所有已打开的窗口。

> English: [README.en.md](./README.en.md)

## 安装

需要 **DSH 桌面客户端**（独立窗口是原生窗口；在普通浏览器页面里会提示不支持）。

```powershell
dsh plugin add dsh-multi-window-panel
```

没有 npm 时，也可以直接把仓库挂进 profile，再到 **插件** 里启用：

```powershell
New-Item -ItemType Junction -Path "$env:USERPROFILE\.dsh\profiles\desktop\node_modules\dsh-multi-window-panel" -Target <本仓库路径>
```

重启客户端后，在 **插件** 页面把 `dsh-multi-window-panel` 打开。

## 用法

1. 左侧栏出现「多窗口」图标，点开是管理页：上面列出已打开的窗口（可「提到前面」「关闭」），
   下面按最近活动排序列出会话，每条都能在新窗口打开。
2. 左侧栏任意会话上右键，菜单里有「在新独立窗口中打开此会话」。
3. 管理页右上角的「打开当前会话」把当前选中的会话开进新窗口。

新窗口加载的就是同一个 Web 界面，只是定位到你点的那条会话；它有独立进程和独立浏览器配置，
关掉它不影响主窗口。窗口标题始终跟着"窗口里现在这条会话"走：重命名会话、或者在窗口里切到
另一条/新建一条会话，标题栏和管理页里的那一行都会跟着变。携带的会话只在开局生效一次，
随后就从窗口地址里去掉，所以刷新窗口只会回到你现在看的会话。

管理页每 4 秒对一次窗口列表；「关闭」需要点两次确认，避免误关还带着未发送草稿的窗口。

## 实现

- **Node 半**（`index.js`）注册 `/api/multi-window-panel/{open,windows,close,focus,current}`：
  把调用方请求里携带的 cookie（桌面端是 `dsh-desktop-session`，浏览器是 `dsh-auth-*`）
  写进一次性交接文件，用独立 Electron 进程开窗，并记录本进程开过哪些窗口。
  开窗所需的 Electron 载荷直接取自 DSH 自身的安装目录
  （首次开窗时硬链接到临时目录），所以本包不含任何二进制、也不需要构建。
- **窗口外壳**（`window-main.js`）：被复制成窗口进程的 `main.js`，读取交接的 cookie 写进自己的
  浏览器配置后加载页面，按会话 id 哈希错开位置、跟随页面深浅色。
- **浏览器半**（`client.js`）：左侧栏图标 + 管理页 + 会话右键菜单项，以及新窗口里把选中会话
  校正到目标会话的有界纠正；锚定完成（或用户自己操作）后把锚点从地址里删掉，之后标题与
  管理页那一行跟随"当前选中的会话"。

## 要求

- Windows 桌面版 DSH（`engines.dsh: ^0.3.0-rc.1`）。
- 窗口里是完整界面，因此会占用一个独立渲染进程。
- Host 只认领自己这一进程里开的窗口；窗口表能扛住插件重载，但**上一次客户端运行**留下的
  窗口不会被收养，重开一次即可。

## 环境变量

- `DSH_WINDOW_PANEL_EXE`：指向任意 Electron 可执行文件，优先于自动构建的窗口运行时。

## 诊断入口

- `GET /api/multi-window-panel/diag`（免鉴权，只读）：报告运行时是否就绪、本进程开过哪些窗口、
  最近一次开窗请求的状态与它带了哪些 cookie **名字**（值不外传），以及窗口回写的锚定结果。
  开窗失败时先看这里，比翻浏览器控制台快。
- `POST /api/multi-window-panel/report`：页面在失败时把 HTTP 状态与 Host 的错误原文回写到
  diag，用来定位"请求根本没到 Host"这类问题。
