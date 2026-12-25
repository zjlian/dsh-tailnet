# dsh-tailnet · 我的 DSH

在 DSH Desktop 的侧栏里，打开你其他电脑上的 DSH —— 支持 **Tailscale** 和 **ZeroTier**。

`dsh-tailnet` 是一个 DSH 插件（Host + Client，两半合成一个本地 bundle）。它在原生「工作区」上方加入同风格的 **「我的 DSH」** 分组：本机、Tailscale 同账号设备、ZeroTier 同网络成员（可选），以及手动主机。点击在线远端，会在内容区用 Electron WebView 整屏打开那台机器自己的 DSH WebUI，外层只保留 **「返回本机」**。

> 当前版本：`0.6.6`，面向 **DSH `0.3.0-rc.4`**。仓库/包名沿用 `dsh-tailnet`，0.2.0 起同时支持 ZeroTier。0.2.1 修复普通用户读不到 ZeroTier 数据目录但网卡已能识别时误显示 `networks-unreadable` 错误详情的问题；**0.3.0 新增 ZeroTier 网段自动探测**：默认在 ZeroTier 适配器所在子网内探测端口 `3080`，无需 Central token 或手动主机，发现运行中的 DSH Web 后自动作为 `ZeroTier` 主机列出（`ZEROTIER_SCAN=0` 可关闭）。**0.4.0 新增 Windows 防火墙引导**：当本机确实在 ZeroTier 地址的 `3080` 上提供 DSH Web 且缺少入站放行时，插件会弹出说明窗口；点「确定」后走 Windows UAC，用户点「是」即由提权子进程自动添加仅限 ZeroTier 网段的 TCP 3080 入站规则（0.4.1 修正了自动弹窗的进程启动选项）。**0.5.0 起本机自动成为可访问主机**：Windows 上插件激活后，如果已加入 ZeroTier 网络、本机 ZeroTier 地址的 `3080` 还没有 DSH Web 在监听，插件会自动用随 Desktop 附带的 DSH CLI 启动 `web` profile（真实 `DSH_HOME`、绑定 ZeroTier 地址、端口 `3080`），就绪后自动走上面的防火墙提示/UAC；已有监听则复用，不会重复启动。这样双方装好插件后会自动互相出现在侧栏，不需要用户再开终端、填地址或记命令。**0.6.0 新增同一 ZeroTier 网络内的免配对自动登录**：本机用户一次明确授权后（原生提示 → UAC → 仅放行 ZeroTier 网段的内部端口 3081），对端 dsh-tailnet 扫描时只从该 ZeroTier 子网取得本机当前 DSH Web 启动令牌并直接打开登录后的地址，不再出现“申请配对/输入令牌”页面；未授权或未更新到 0.6.0 的对端仍回退到 DSH 自己的登录页。0.6.1 修复远程视图顶部栏无法拖动窗口的问题（顶部栏改为可拖拽，返回按钮保持可点）。**0.6.2 修复远程视图插件/斜杠命令缺失**：自动启动改为私有 `dsh-tailnet-web` profile，镜像 Desktop 的插件栈和配置（排除 Electron-only 的 `desktop-host` 与本插件自身），`/loop` 等 Desktop 第三方插件因此在远程可用；旧的裸 `web` 自动监听会重启升级，没有可用 Desktop profile 时仍回退 `web`。**0.6.3 修复远程视图重复弹出「预览版说明」**：镜像 profile 继承 Web profile 已确认的 `welcomeNoticeVersion`（并保留镜像自己的确认），不再继承 Desktop 的旧确认值，也不会在每次同步后把远程点击「继续」的结果覆盖掉；这不是 DSH 版本不匹配，预览提示由 profile 自己的确认标记控制。**0.6.4–0.6.5 修复插件导致 DSH Desktop 更新失败**：自动启动的 DSH Web 子进程现在归属启动它的插件激活；插件卸载（DSH Desktop 更新交接、退出或重载）会先取消未触发的 1.5 秒定时器与在途启动，再用 `taskkill /T /F` 停止这棵进程树，不再让残留的 `DeepSeek Harness.exe` 占住安装目录导致更新安装器中止；未被重启、原样复用的手动监听不受影响（手动 `--profile web` 仍按既有规则重启升级，手动 `dsh-tailnet-web` 会被当作遗留自动监听接管），上次异常退出遗留的 `dsh-tailnet-web` 监听会在下次激活时重启接管。0.6.5 修正 0.6.4 的卸载接线：`apply` 是普通函数，Cordis 会用 `new` 调用它，返回的函数不会作为 disposer 被收集；清理逻辑改为注册到 `ctx.effect`，真实 Desktop 退出/更新交接时才会真正停止自动 Web。整屏内嵌远端 DSH 仅支持 **DSH Desktop**；普通浏览器（DSH Web）只是新标签页回退。**自动登录安全加固**：确认弹窗对自动登录 URL 的 `token` 脱敏（显示为 `token=***`）；本机 3081 令牌端点只接受 `Host: <本机 ZeroTier IP>:3081` 的请求，拒绝其他主机名（防 DNS rebinding）。真实 Tailscale 账号与真实 ZeroTier Central 账号的自动发现均未在本仓库的验证环境中真机端到端验证，详见[验证状态](#验证状态)。

![我的 DSH 侧栏分组](https://raw.githubusercontent.com/zjlian/dsh-tailnet/main/docs/screenshots/sidebar-group.png)

## 它做了什么

- **侧栏分组「我的 DSH」**：位于原生「工作区」上方，位置、字号、行高、inset、圆角、hover/选中态与原生侧栏对齐；侧栏收成 rail 时自动隐藏。
  - **本机**：始终存在。
  - **Tailscale 远端**：从 `tailscale status --json` 发现；只保留当前账号自己的、未打 tag、未共享、未过期的设备。保留离线设备（默认），点击只提示离线。
- **ZeroTier 远端**：本地网络/IP 无需管理员权限即可读取；默认自动探测 ZeroTier 子网内端口 `3080` 上运行的 DSH Web（不需要 token、不需要手动主机）；也可配置 `ZEROTIER_CENTRAL_TOKEN` 通过 ZeroTier Central 成员列表补充发现。自动发现的主机默认使用 `http://<ZeroTier IP>:3080/`。
  - 状态点 + 在线/离线文字；没有可用网络时给出可操作的提示。
- **独立设置入口**：分组标题右侧的滑杆按钮，以及侧栏底部的 **「我的 DSH 设置」** 入口。打开后的弹窗含三个 tab：
  - **概览**：Tailscale 后端/账号/Serve（Tailscale 可用时）、ZeroTier 网络与本机 ZeroTier IP、本机信息、主机列表与已本地化的 notices/错误；
  - **设置**：自动发现、打开前确认、显示离线、Serve 端口、刷新间隔、手动主机（高级回退）；
  - **部署帮助**：可复制的 Tailscale Serve 命令、ZeroTier 绑定命令与安全说明。
- **整屏远端视图**：先弹风险确认（可关闭），确认后在本机页面上覆盖一个 fixed 全屏层（44px 顶栏 + 下方 WebView），在 Electron 的独立 WebView 分区中加载远端 DSH Web。外层**只有一个**「返回本机」按钮；返回时移除 WebView 并释放 Desktop WebView lease。
- **防嵌套**：远端 URL 带 `?dshHostView=1`。如果远端也装了本插件，远端页面会隐藏全部 host UI。由于 DSH 匿名登录页不会启动 Client 插件，且登录成功后会丢掉 query，本插件另加两个跨登录标记：
  - DSH Desktop 的整屏视图在远端同源页面加载后，通过 `webview.executeJavaScript` 注入一个无害的 `sessionStorage` 标记；
  - 普通浏览器的新标签页回退使用命名窗口 `dsh-tailnet-host-view`，远端页面通过 `window.name` 识别。
  这些标记只影响 UI 显示，**不是认证**，也不会绕过 DSH Web 自身的登录。
- **缺失网络时降级**：没有 Tailscale 或 ZeroTier 时仍显示本机和手动主机；不会抛异常或让应用卡住。

![我的 DSH 设置 · 概览](https://raw.githubusercontent.com/zjlian/dsh-tailnet/main/docs/screenshots/settings-overview.png)

![部署帮助 · Tailscale 步骤](https://raw.githubusercontent.com/zjlian/dsh-tailnet/main/docs/screenshots/settings-help.png)

![部署帮助 · ZeroTier 步骤](https://raw.githubusercontent.com/zjlian/dsh-tailnet/main/docs/screenshots/settings-help-zerotier.png)

![打开远端前的风险确认（默认聚焦「取消」）](https://raw.githubusercontent.com/zjlian/dsh-tailnet/main/docs/screenshots/confirm-dialog.png)

## 环境要求

| 组件 | 要求 |
|---|---|
| 本机 | DSH Desktop `0.3.0-rc.4`；侧栏由 `@deepseek-ai/dsh-client-ui-sidebar` 提供 |
| 远端 | 能运行 `dsh --profile web` 的机器；Tailscale 路径经 Serve 以 HTTPS 暴露，或 ZeroTier 路径绑定到该机 ZeroTier IP 的 HTTP 端口 |
| Tailscale（可选） | 本机安装并登录 Tailscale，建议开启 MagicDNS/HTTPS。CLI 缺失、未登录、未运行时插件仍可用，但只能看到本机和手动主机 |
| ZeroTier（可选） | 本机安装 ZeroTier One 并加入网络。读取本地网络/IP 不需要管理员；`zerotier-cli` 通常需要管理员，本插件不依赖它 |
| 本机系统 | Windows 已实测本机 Host/Web 流程（含 ZeroTier 1.16.2）；macOS/Linux 的路径探测已实现但未在真机测试 |

**整屏内嵌远端 DSH 只在 DSH Desktop 中提供。** 在普通 DSH Web 页面里点击远端，会改为打开新标签页（浏览器需允许弹窗；若被拦截会显示 toast 提示）。

## 安装与启用

从 npm 安装（推荐）：

```sh
dsh plugin --profile desktop add dsh-tailnet
```

也可以在 DSH Desktop 的 **Plugins → Add plugin** 里填入 `dsh-tailnet`。首次安装会初始化 profile；安装后刷新/重载或重启 DSH Desktop，侧栏「工作区」上方应出现「我的 DSH」。

- 安装不需要构建：npm 包里已经包含构建好的 `client.js`。只有修改 `src/client/` 的开发者才需要运行 `node scripts/build-client.mjs`。
- **从旧来源迁移**：如果之前装过 `github:zjlian/dsh-tailnet` 或本地 `link:` 版本，请先在 Plugins 里移除旧来源一次，再按上面的包名从 npm 安装。迁移后直接用插件页的 **Versions → Update** 更新，不再需要卸载重装。
- 更新：打开 **Plugins → dsh-tailnet → Versions**，检查并点 **Update**；更新后按提示重载或重启 DSH Desktop。也可以用 `dsh plugin --profile desktop add dsh-tailnet@latest`，然后重载/重启。`dsh --version` 应与 DSH Desktop 版本一致；不一致时使用 Desktop 自带的 CLI。
- 本插件面向 **DSH 0.3.0-rc.4**，使用到 Desktop 的内部 WebView 桥（`window.dshDesktop.browser`）和当前侧栏 DOM 结构。DSH 升级后请先回归；不要跨大版本假定兼容。

### 本地开发安装（维护者）

只有修改源码时才用本地链接；普通安装不要走 `link:`：

```sh
git clone https://github.com/zjlian/dsh-tailnet.git
cd dsh-tailnet
dsh plugin --profile desktop add .
```

改完 Host 代码后让 DSH 重载（在 Plugins 里把 `dsh-tailnet` 这一行关→开，或调用 `plugin_manager` 的 `set_plugin` 并令 `enabled: true`；也可以彻底重启 Desktop）。改 Client 源码后先运行 `node scripts/build-client.mjs`，再等 Client HMR 或刷新页面。**不要卸载重装，也不要靠 `dsh plugin add .` 触发重载。**

## 快速上手

1. **本机网络**：安装并登录 Tailscale，或安装 ZeroTier 并加入一个网络（两者可同时使用；也可以都不用，只用「手动主机」）。
2. **远端**：在要远程访问的机器上按[远端部署](#远端部署)启动 DSH Web。
3. **发现**：等插件刷新（默认 20 秒，也可打开设置点「刷新」）。Tailscale 同账号设备会自动出现；ZeroTier 默认自动探测同网段端口 `3080` 上运行的 DSH Web，无需 token 或手动主机（探测结果缓存 2 分钟；首次可能需要几秒）。也可以设置 `ZEROTIER_CENTRAL_TOKEN` 补充发现 ZeroTier 成员，或在 **设置 → 手动主机** 里填远端地址。
4. **打开**：点击在线远端；默认先出现风险确认（目标 URL、权限提示；**默认聚焦「取消」**，Tab/Shift+Tab 只在取消/打开间循环，Esc 取消）。确认后内容区整屏显示远端 DSH WebUI。
5. **登录远端**：首次进入某台远端时，看到的是 DSH 自己的登录页（「连接到此 Host」）。用远端 DSH 的登录令牌/链接或设备配对流程登录一次即可；登录后显示远端完整 DSH UI，外层仍只有「返回本机」。
6. **返回**：点「返回本机」回到本机 DSH。远端登录 Cookie 保存在该主机的 WebView 分区中；同一主机后续通常可直接进入。

> 详见[安全与边界](#安全与边界)：打开远端等于获得那台机器的 DSH owner 权限。

## ZeroTier 支持

### 本机能读到什么

ZeroTier 本地状态由 Host 直接读取，不调用需要管理员权限的 `zerotier-cli`：

- 读取 ZeroTier 数据目录下的 `networks.d/*.conf`，得到已加入网络的 ID 与名称；
- 读取系统网络接口中名称包含网络 ID 的 ZeroTier 适配器（Windows 上是 `ZeroTier One [<nwid>]`），得到该网络的本地 IPv4；
- 在「我的 DSH 设置 → 概览」的 **ZeroTier** 卡片中显示网络名、本地 ZeroTier IP 与连接状态。

标准数据目录（可用环境变量 `ZEROTIER_DATA_DIR` 覆盖）：Windows `%ProgramData%\ZeroTier\One`；macOS `/Library/Application Support/ZeroTier/One`；Linux `/var/lib/zerotier-one`。如果只看到适配器而没有可读的数据目录，插件也会根据适配器名称推断网络 ID 和本地 IP。

### 远端（要打开的那台机器）

假设远端已加入 ZeroTier 网络，并且它的 ZeroTier IP 是 `<zerotier-ip>`（可在它的插件概览 ZeroTier 卡片看到，或管理员运行 `zerotier-cli listnetworks` 查看）：

```sh
dsh --profile web --no-open --host <zerotier-ip> --port 3080 --public-url http://<zerotier-ip>:3080/ --trusted-host <zerotier-ip>
```

- `--host` 必须是本机某个接口的具体 IPv4/IPv6 地址，DSH 拒绝 `0.0.0.0` 等通配地址。这里绑定的是该机的 ZeroTier 地址，而不是局域网/公网地址。
- `--public-url` 只负责公告浏览器访问的公开根地址；`--trusted-host` 让 DSH 接受以该地址访问的请求。
- 在远端防火墙/ZeroTier ACL 中允许本机访问 TCP `3080`（Windows 首次监听时可能会询问是否允许入站）。只允许可信的 ZeroTier 成员访问，不要把 3080 端口映射到公网或普通局域网。
- 端口 `3080` 是自动发现默认使用的端口；如果改了端口，请在客户端用**手动主机**填完整 URL。
- ZeroTier 没有 Tailscale Serve 那样的 HTTPS 终止。上面的地址是 `http://`，流量在 ZeroTier 自己的加密隧道内；如果所在网络不可信或需要 HTTPS，请自备反向代理/证书，并在手动主机中填写 `https://` 地址。

### 本机（要打开远端的那台机器）

#### 自动成为可访问主机（0.5.0，Windows 默认开启）

不需要用户手动启动 DSH Web。插件在 Windows Desktop 中激活约 1.5 秒后：

1. 检查本机是否在 ZeroTier 网络里、是否已有 ZeroTier IPv4；
2. 探测本机 ZeroTier 地址的 `3080` 是否已经能打开 DSH 登录页；已有监听时不会重复启动：其他 profile 的手动监听原样复用，`--profile web` 的监听仍按 0.6.2 的规则重启升级为 `dsh-tailnet-web`，当前激活不拥有的 `dsh-tailnet-web` 镜像监听（上次自动启动遗留）会重启接管；
3. 没有则用**随 DSH Desktop 附带的 DSH CLI** 启动 `--profile web --no-open --host <本机 ZeroTier 地址> --port 3080`，使用用户真实的 `DSH_HOME`（默认 `~/.dsh`）；
4. 等它真正响应 DSH 登录页后，自动执行上面的防火墙引导（规则已存在则不弹任何东西，缺规则才弹说明窗 → UAC → 自动添加仅 ZeroTier 网段的规则）。

这样两台（或多台）装好插件并加入同一 ZeroTier 网络的 Windows 电脑会自动互相发现，无需再让用户“在一台机器上开 Web、在另一台填地址”。不会绑定 `0.0.0.0`、不会对公网/局域网开放；DSH 自身的登录页仍然保留，**不会把登录 token 或登录链接发给其他机器**。

- 关闭自动启动：`DSH_TAILNET_AUTOSERVE=0`（已有监听时仍会补做防火墙引导）。
- 诊断日志：`%TEMP%\dsh-tailnet-autoserve.log`（启动/复用/失败原因，不含 token）。
- 自动启动的 DSH Web 输出（含首次登录链接，敏感、仅本机）：`%TEMP%\dsh-tailnet-web.log`。首次从另一台电脑打开它时，如出现 DSH 登录页，可用该机器上的登录链接/配对完成一次登录；之后会话会保留。
- 只使用随 Desktop 附带的 CLI（`<resources>/runtime/cli/bin/dsh.cmd`），不会退回 PATH 上可能过旧的 `dsh`；找不到 CLI 时会跳过并写诊断日志。
- **随 Desktop 退出而停止（0.6.4，0.6.5 修正 Cordis 卸载接线）**：DSH Desktop 退出、更新重启或插件重载时，插件会先停止自己自动启动的 DSH Web 进程树（`taskkill /T /F`，并取消尚未触发的 1.5 秒定时器和在途启动），避免它占住安装目录让 DSH 更新安装器中止；DSH 再次启动约 1.5 秒后会重新自动启动。未被重启、原样复用的手动监听不会被插件在卸载时停止（手动 `--profile web` 仍按既有规则重启升级，手动 `dsh-tailnet-web` 会被当作遗留自动监听接管）。

#### 免配对自动登录（0.6.0，一次本机授权）

自动启动的 DSH Web 是 DSH 自己的 Host，默认仍显示 DSH 的「连接到此 Host / 申请配对」登录页。0.6.0 起可以让同一 ZeroTier 网络里的 dsh-tailnet 设备直接进入应用，不再配对：

1. 本机第一次运行 0.6.0 且 DSH Web 已就绪时，弹出一个**原生安全提示**：「允许同一 ZeroTier 网络中的 dsh-tailnet 设备自动登录本机 DSH？」；
2. 点「允许」→ Windows UAC 点「是」→ 自动添加只允许 ZeroTier 网段的内部端口 `3081` 规则，并在本机 `DSH_HOME` 写入 `dsh-tailnet-auto-login.json` 授权标记；
3. 之后本机只在 ZeroTier 地址 `3081` 上提供当前 DSH Web 的启动令牌（仅返回裸 token，仅接受本机 ZeroTier 子网/回环请求）；对端 0.6.0 的扫描拿到 token 后，用 DSH 自己的 `?token=` 登录地址打开主机，登录页/配对页就跳过了；
4. 每台机器各自决定是否允许被自动登录；**要两边都能互相打开，两台都要在各自机器上点一次「允许」**。点「暂不」或未更新到 0.6.0 的对端会继续显示 DSH 登录页。

安全边界：这相当于**信任同一 ZeroTier 网络中的设备**——允许后，对方无需输入令牌即可获得本机 DSH 的 owner 权限（可读写文件、执行命令）。提示里明确写了这一点；不点允许不会开放。令牌不写入日志、通知、配置或 README；只存在于本机 `%TEMP%\dsh-tailnet-web.log`、授权后的 `3081` 响应、以及 owner-only 的远端地址中。确认弹窗把 URL 中的 token 显示为 `***`；3081 端点只接受 `Host: <本机 ZeroTier IP>:3081`（拒绝其他主机名，防 DNS rebinding）。`DSH_TAILNET_AUTO_LOGIN=0` 可关闭整个自动登录；`DSH_TAILNET_AUTO_LOGIN_PROMPT=0` 只关闭提示（已授权则仍工作）。

#### 先放行 Windows 防火墙（0.4.0 自动引导）

如果这台 Windows 电脑正在 ZeroTier 地址的 `3080` 上运行 DSH Web（即上一节的“远端”），0.4.x 的插件 Host 启动后会自动检查：缺少入站放行时，弹出一个原生说明窗口「dsh-tailnet · 允许其他电脑访问本机 DSH」：

1. 点「确定」→ Windows 弹出 **UAC（用户账户控制）**，点「是」；
2. 提权子进程自动添加一条规则：允许 ZeroTier 网段（本机适配器的实际子网，通常 `/24`）访问本机 TCP `3080`；
3. 成功后显示「已放行…」。只放行 ZeroTier 网段，不对公网/局域网开放。

说明：只有“本机确实在 ZeroTier 地址的 `3080` 上监听 DSH Web”时才会弹，纯客户端（没有在 3080 提供 DSH Web）不会被打扰；点「取消」或 UAC 取消不会添加规则，下次重载插件会再询问。可用 `DSH_TAILNET_FIREWALL_PROMPT=0` 关闭自动提示，或手动用管理员 PowerShell：

```powershell
New-NetFirewallRule -DisplayName 'dsh-tailnet ZeroTier DSH Web 3080' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 3080 -RemoteAddress '<your-zeroTier-subnet-CIDR>' -Profile Any
```

提示与提权脚本是 Host 内置的固定脚本（不接受任意 shell 输入）；对话框和 UAC 的文本由 Windows 显示。`%TEMP%\dsh-tailnet-firewall.log` 只记录提示/授权结果（不含 token）。

**方式 A：ZeroTier 网段自动探测（默认，无需 token；0.3.0+）**

只要远端按上一节在 `3080` 端口跑着 DSH Web，本机插件就会在自己的 ZeroTier 适配器所在子网内探测并自动列出它，名称形如 `ZeroTier <远端 ZeroTier IP>`，不需要在设置里填任何东西：

- 只探测名称属于 ZeroTier 的系统适配器，不碰物理网卡/普通局域网；普通 `/24` 到 `/30` 按实际掩码探测，更宽的网络回退到本机所在 `/24`；最多 254 个地址，跳过本机地址；结果缓存 2 分钟。
- 每个候选地址只发一个 `GET http://<ip>:3080/`（超时 350ms，并发 64，最多读取 32KB 响应），只把返回 DSH 登录页（`Connect to this Host` / `id="token-form"`）的地址当作主机；其他服务一律忽略。
- 可使用 `ZEROTIER_SCAN=0` 环境变量或关闭设置里的 `autoDiscover` 来停用探测；探测不会发送或记录任何 token、不会登录远端。
- 它只发现 `3080` 端口上的 HTTP DSH Web；其他端口、HTTPS、不同子网或 `ZEROTIER_SCAN=0` 时，用方式 B 手动主机。
- **远端仍必须运行 DSH Web**；插件只发现它，不会替远端启动服务。部署命令见上一节。

**方式 B：手动主机（默认端口 3080 或任意端口/HTTPS）**

在 **设置 → 手动主机** 添加一行：

```text
Home PC = http://<zerotier-ip>:3080/
```

保存并刷新后，侧栏出现「Home PC」。点击它会打开风险确认；确认后整屏加载远端的 DSH 登录页。手动主机可以是 `http://` 或 `https://`，可以带路径和自定义端口；插件会自动附加 `dshHostView=1`。

**方式 C：ZeroTier Central 自动发现（可选）**

1. 在 ZeroTier Central 的账号页面生成 API token（只读成员列表即可；不要提交到仓库或写进手动主机 URL）。
2. 在**启动 DSH Desktop 的环境**中设置 `ZEROTIER_CENTRAL_TOKEN`，然后重启 DSH Desktop。Windows 可在「系统属性 → 环境变量」中为用户变量设置，或从设置了该变量的终端启动 DSH Desktop。
3. Host 会读取本机已加入的网络，调用 ZeroTier Legacy Central API 的成员列表，把**已授权且分配了 IPv4** 的成员显示为 `ZeroTier` 主机（自动排除本机）；在线状态优先使用接口的 `online` 字段，否则用 `lastSeen` 是否在 5 分钟内做近似判断。离线成员是否显示由 `showOffline` 控制。
4. 自动发现的主机 URL 固定为 `http://<ip>:3080/?dshHostView=1`。其他端口或 HTTPS 请用手动主机。

限制与说明：

- Token 只从环境变量读取，**不会**写入插件配置、`state`、通知、日志或仓库；在设置界面中也没有 token 输入框。`state.zerotier.central` 只报告是否已配置、是否成功和发现数量。
- 最多查询 5 个本机已加入的网络；成员总主机数与其他来源合计受 40 台上限约束。免费 Central API 有速率限制，插件使用状态缓存并只在刷新时查询，不会高频轮询。
- 无效/无权限 token、网络错误、超时会显示在 ZeroTier 卡片/通知中；手动主机仍然可用。
- **本仓库的验证环境没有 ZeroTier Central token**：Central 自动发现仅由 fixture 单测覆盖，未对真实 Central 账号做在线验证。真实账号的成员字段/在线判定可能与本仓库的假设不同；如遇问题，请先用方式 B 的手动主机。
- 自动发现不是访问控制：Central 的 `authorized` 过滤只用于列表展示，真正的访问控制由 ZeroTier 网络规则/ACL、远端防火墙与 DSH 自身登录负责。
- 关闭设置里的 `autoDiscover` 会同时关闭 Tailscale 自动发现、ZeroTier 网段探测与 ZeroTier Central 自动发现；ZeroTier 卡片和本机 IP 仍会显示，手动主机不受影响。

## Tailscale 部署

远端机器需要能运行 DSH，并且其 Web 服务**只监听回环地址**，由 Tailscale Serve 终止 TLS 并在 tailnet 内转发。不要直接把 DSH 端口暴露到局域网/公网，也不要启用 Funnel。

### 1. 在远端启动 DSH Web

```sh
dsh --profile web --no-open --port 3080 --public-url https://<dns-name>:8443/ --trusted-host <dns-name>
```

- `<dns-name>` 是远端机器的 Tailscale DNS 名（例如 `my-pc.tailnet-xxxx.ts.net`）。
- `--public-url` 只负责公告浏览器访问的公开根地址；`--trusted-host <dns-name>` 让 DSH 接受经 Serve 以该域名访问的请求。省略 `--trusted-host` 时请求会被 DSH 的 Host 栅栏拒绝。
- 这里不需要 `--host`：DSH 默认只监听 `127.0.0.1`，由本机 Serve 转发。不要传 `0.0.0.0` 或通配地址。
- 端口 `3080` 可换；只要 Serve 目标与 `--public-url` 一致即可。若 Serve 的 HTTPS 端口不是 `8443`，请把 `--public-url` 里的 `:8443` 一起改掉，并同步插件设置里的 **Serve 端口**。

### 2. 用 Tailscale Serve 暴露 HTTPS

```sh
tailscale serve --bg --https=8443 http://127.0.0.1:3080
```

- 该命令把 tailnet 内 `https://<dns-name>:8443/` 转发到只监听回环的 DSH Web；证书由 Tailscale Serve 管理。
- 如果所用 Tailscale 版本只接受端口目标，可等价写成 `tailscale serve --bg --https=8443 3080`（按本机 `tailscale serve --help` 为准）。
- 查看状态：`tailscale serve status`。插件概览里的 Serve 状态来自 `tailscale serve status --json` 的只读解析；它不会替你执行或修改 Serve，也不会自动开启 Funnel。

### 3. 从本机验证

先在能访问 tailnet 的浏览器打开 `https://<dns-name>:8443/`，确认出现 DSH 登录页并能登录；然后再在 DSH Desktop 里从「我的 DSH」点击该远端。首次登录在整屏 WebView 内完成即可。

### 4. 可选：在远端也安装本插件

如果远端只运行普通 DSH Web、没有安装 `dsh-tailnet`，远端页面本来就没有「我的 DSH」UI，不需要额外处理。若远端 profile **也**安装了本插件，本插件会通过 `?dshHostView=1` 与上述跨登录标记隐藏远端自己的 host UI，避免嵌套出第二套「我的 DSH」/设置入口。建议两端使用同一版本；旧版本或第三方 fork 可能不认识跨登录标记，在登录页跳转后可能露出远端自己的分组。

## 设置项

设置在插件自己的 **我的 DSH 设置 → 设置** 中编辑，保存后写入 profile 的插件配置（由 DSH `configEditor` 持久化到 `profiles/<profile>/cordis.patch.yml` 的 `dsh-tailnet` 行）。只提交改动过的字段。

| 字段 | 默认 | 说明 |
|---|---|---|
| `autoDiscover` | `true` | 开启 Tailscale 同账号发现、ZeroTier 网段探测（0.3.0+）与 ZeroTier Central 自动发现（可独立可用） |
| `confirmBeforeOpen` | `true` | 点击在线远端时先显示风险/目标确认弹窗；关闭后直接打开 |
| `showOffline` | `true` | 保留离线主机但不可打开；关闭后只列出在线主机 |
| `servePort` | `8443` | 远端 DSH 通过 Tailscale Serve 暴露的 HTTPS 端口，用于生成 `https://<dnsName>:<servePort>/?dshHostView=1`。必须与远端 Serve 的 `--https` 端口一致；修改时同步改远端 `--public-url`。ZeroTier 自动发现固定用 3080，不走此字段 |
| `refreshSeconds` | `20` | 自动刷新状态/主机的间隔，范围 5–300 秒；页面隐藏时暂停，回到前台会按需刷新 |
| `manualHosts` | `[]` | 手动主机回退，最多 20 个：`{ name, url }`。设置界面里每行一个 `名称 = URL`，`#` 开头为注释；URL 不能含用户名/密码，不能带控制字符。适用于 ZeroTier 的 `http://<ip>:3080/`、其他端口或任意 http(s) 地址 |
| `tailscalePath` | `""` | 可选的自定义 `tailscale` 可执行文件路径/命令名（不走 shell）。**当前只在插件配置文件中设置**，设置面板不提供输入框 |

补充说明：

- 手动主机是高级回退：**不要粘贴带启动 token 的链接**，也不要把带凭据的 URL 留在配置里。确认弹窗会显示目标 URL；截图/分享前请留意。
- 手动主机 URL 中不要放用户名/密码；ZeroTier/Central token 只放环境变量，不要放手动主机 URL。
- 保存后插件会重启 Host 行并刷新状态确认生效；保存失败时设置面板保留草稿、显示错误并可重试。

## 安全与边界

- **打开远端 = 那台机器的 DSH owner 权限**。DSH owner 可读写文件、执行命令，约等于远程代码执行能力。请只打开你自己的可信设备，并在 Tailscale ACL / ZeroTier 网络规则中限制可访问这些端口的成员/设备。
- **不要启用 Tailscale Funnel**。Funnel 会把远端 DSH 暴露到公网；本插件只需要 tailnet 内部访问。概览发现 Funnel 启用时会显示警告。
- **ZeroTier 路径只绑定 ZeroTier 地址，不要绑定公网/局域网地址，也不要把 3080 端口转发到公网**。ZeroTier 网络内的其他成员如果被 ACL 允许访问该端口，就能看到 DSH 登录页；请用 ZeroTier 的成员授权/ACL 与远端防火墙限制访问。
- **DSH Web 自身认证仍然生效**。`?dshHostView=1`、`window.name` 和 `sessionStorage` 标记只用于隐藏/显示 host UI，不提供任何访问权限；没有 DSH 登录会话时，远端仍会停在登录页。
- **插件不保存登录 token**。远端登录在远端 DSH Web 自己的登录页内完成；会话 Cookie 由 Electron WebView 的分区管理。插件只保存手动主机的 `name`/`url` 配置。请不要把启动 token 写进手动主机：`state.config.manualHosts` 与确认弹窗会包含原始 URL（仅本机 owner 可读取，插件不写日志/notice/error）。
- **ZeroTier Central token**：只从 `ZEROTIER_CENTRAL_TOKEN` 环境变量读取，插件不把它写入配置、状态或日志；不要把它写进仓库、手动主机 URL 或截图。建议使用权限最小的 token，并定期轮换。
- **自动发现过滤不是访问控制**。Tailscale 按账号/用户 ID 过滤，ZeroTier Central 只列 authorized 且有 IPv4 的成员；这些只是列表过滤，不能替代 ACL、防火墙或操作系统权限。
- **WebView 安全基线由 Desktop 桥提供**：独立分区、无 Node 集成、context isolation、拒绝权限请求/下载、限制主框架导航在 http(s) 且非 Desktop 自身 Host 端口。插件在外层只执行一个同源 `sessionStorage.setItem` 标记脚本；不读取远端内容，不向第三方来源注入。
- **返回即释放**：返回先移除 WebView 元素再释放 lease；再次打开时重新获取 lease。不会把远端页面留在后台长期运行。
- **手动主机**可以指向任意 http/https 地址；插件无法验证对方是 DSH。非 HTTPS 手动主机不会被插件二次加密，请只在可信本地/隧道中使用（ZeroTier 的 `http://` 依赖 ZeroTier 自身加密）。

## 限制与未验证项

- **ZeroTier Central 自动发现未真机验证**：验证环境没有 Central token；成员解析、过滤、在线判定、错误路径由 fixture 单测覆盖，未对真实 Central API 做在线请求验证。请先用手动主机方式。
- **真实跨机 ZeroTier 已在两台物理机上实测**：自动探测、自动启动 DSH Web、防火墙提示/UAC、双向免配对打开均已跑通（详见验证状态）；真实 ZeroTier Central 账号仍未验证。
- **真实 Tailscale 账号/Tailnet 未验证**：验证环境没有 Tailscale CLI；自动发现、离线判定、Serve 状态解析由 fixture 单测覆盖，缺失 Tailscale 的真实降级路径已运行。
- **真实远端 DSH 经 Tailscale Serve + 有效 TLS 证书**未验证；整屏 WebView 流程的端到端验证使用本机隔离 DSH Web 作为远端目标（见验证状态），验证的是 WebView/登录/隔离/防嵌套链路，不是 Tailscale 证书链与 MagicDNS。
- **普通浏览器 / Web 回退**仅是真 Desktop 整屏不可用时的降级；Web 回退没有外层单按钮约束，浏览器标签栏/地址栏仍在。真实放行的新标签页里 `window.name` 跨登录防嵌套未做端到端验证。
- **仅 DSH Desktop 提供整屏内嵌**；Tailscale 不包含自动登录；ZeroTier 0.6.0 起可经本机一次明确授权后免配对自动登录（见上）。
- **不自动安装/登录 Tailscale 或 ZeroTier，不自动配置 Tailscale Serve 或 Funnel**；ZeroTier 下 0.5.0 起会自动启动本机 DSH Web，0.6.0 起可一次授权免配对，防火墙通过提示/UAC 自动引导；Tailscale 仍按上文手动步骤。
- **不聚合远端会话、消息或工作区到本机列表**：整屏只显示远端自己的 DSH WebUI；一次只显示一个远端视图。
- **Tailscale 自动发现只覆盖同账号下自己的、未打 tag、未共享、未过期设备**；其他情况请用**手动主机**。
- **ZeroTier 网段探测**只覆盖本机 ZeroTier 适配器所在子网（最大 /24，最多 254 个地址）且正在 `3080` 运行 HTTP DSH Web 的主机；Central 自动发现只覆盖本机已加入网络（最多 5 个）且返回的 authorized、有 IPv4 的成员。其他端口、HTTPS、不同子网、IPv6-only、未授权或非 Central 管理的成员请用手动主机。
- **远端 URL 固定为根路径**（Tailscale：`https://<dnsName>:<servePort>/?dshHostView=1`；ZeroTier 自动发现：`http://<ip>:3080/?dshHostView=1`）；手动主机可带路径，但子路径部署未测试。
- **`tailscalePath` 只能在插件配置文件中设置**；设置面板不提供该字段。ZeroTier 数据目录可用 `ZEROTIER_DATA_DIR` 环境变量覆盖、网段探测可用 `ZEROTIER_SCAN=0` 关闭，均没有设置面板输入框。
- **依赖 Desktop 内部 WebView 桥与 DSH 0.3.0-rc.4 的侧栏 DOM/Electron 版本**：升级 DSH、替换侧栏或 WebView 策略后可能失效；升级后请回归。
- 手动主机的 WebView 登录分区以主机列表位置/ID 为键；删除或重排手动主机后可能需要重新登录（Cookie 仍按远端 origin 隔离，不会发给其他来源）。
- **已知 UX 后续项**：设置面板在未保存草稿时按 X/遮罩/Esc 仍会直接关闭、不弹确认；整屏远端加载失败卡不提供重试按钮（为遵守“外层只有一个返回本机”，重试需重新打开或返回后再点）；侧栏 rail 收起时分组隐藏、仅保留底部设置入口。
- **远程文件侧栏受远端 DSH 自身权限影响**：文件列表/读取由远端 DSH Web 的 `workspaceFiles`/exec-host 执行，插件不转发或拦截文件。0.6.1 排查中，家里自动启动的 DSH Web 可正常列出普通工作区和用户桌面；公司那台对某个项目子目录 `inc` 返回 `读取失败：cannot resolve ...: permission denied`（原始 OS EACCES/EPERM，不是插件拦截）。该类错误通常来自该子目录的 ACL/目录联接目标对运行 DSH 的账号不可读，需结合那台机器的本地 DSH 与目录权限排查。
- **远程视图的插件来自 Desktop 镜像 profile（0.6.2）**：自动启动不再直接使用裸 `web` profile，而是在 `DSH_HOME/profiles/dsh-tailnet-web` 生成 Desktop profile 的镜像：复制 Desktop 的 `package.json`、`cordis.patch.yml`、`cordis.yml`，把 `node_modules` 做成指向 `profiles/desktop/node_modules` 的 junction（不下载、不修改源 profile）。镜像会排除 Electron-only 的 `@deepseek-ai/dsh-desktop-host` 和 `dsh-tailnet` 自身（远程窗口顶栏/「我的 DSH」由本机插件提供，避免嵌套重复），并自动补入依赖里声明了 `dsh.bundle` 的插件。因此 Desktop 的第三方插件和 `/loop` 等命令在远程可用；桌面专属插件即使被带入 Web 也可能无法工作或加载失败（DSH 会跳过失败项）。若没有 Desktop profile，仍回退裸 `web`。远程视图里不会列出 `dsh-tailnet` 自身，这是预期行为。

## 验证状态

> 本节只写实际做过的验证，以及明确未验证的部分。截图来自真实运行的 DSH Web（同一份 Client 代码），**不是**设计稿；公开截图中的主机名、ZeroTier 网络名/IP 已脱敏为示例值。概览截图摄于 0.2.x；0.3.0 在 ZeroTier 探测已启用但未发现主机时，卡片会自动探测说明替代旧的手动主机提示。

### 已实测

- **Host 单测**：`node --test test/host/*.test.mjs` — **120 / 120 通过**。覆盖 Tailscale 解析/过滤/CLI 错误/Serve/缓存/配置/路由，以及 ZeroTier 本地网络读取、接口映射、Central 成员解析（fixture）、自机/离线/未授权过滤、去重、40 台上限、401/403/超时/坏 JSON、token 不泄露、双 provider 合并与通知抑制；0.3.0 网段候选枚举（仅 ZeroTier 适配器、跳过本机、/24 与 /30 掩码）、真实探测识别逻辑（仅 DSH 登录页，401/非 HTML/错误/超时不命中）、发现后主机结构、关闭开关以及 2 分钟缓存/TTL 过期重扫；0.4.0 的 ZeroTier 网段 CIDR 计算（/24–/30、更宽回退 /24）、提示脚本结构（BOM、固定规则名/端口、OK/Cancel、UAC 提权、只允许 ZeroTier 网段）与非 Windows/ZeroTier 未运行时的空操作；0.5.0 的自动启动参数、随 Desktop 附带 CLI 的定位（resources/execPath/环境变量覆盖、不退回 PATH）、复用已有监听、自动启动开关、启动成功后触发防火墙引导。
- **真实 ZeroTier 本机状态（Windows，ZeroTier One 1.16.2）**：在普通用户（非管理员）下，Host 实际读取到 `C:\ProgramData\ZeroTier\One\networks.d` 中已加入的网络和 `ZeroTier One [<nwid>]` 适配器的本机 IPv4；`zerotier-cli` 因缺少管理员权限失败，但插件不依赖它。未在 macOS/Linux 真机验证。
- **真实 DSH Web `0.3.0-rc.4`（隔离 `DSH_HOME`、独立端口、安装正式插件）**：用全新临时 Edge profile（独立 `user-data-dir`，不读取/不清空任何已有浏览器 profile，用完即删）在 1440×900 实测：侧栏「我的 DSH」显示本机与「未发现其他设备」提示；底部入口与弹窗标题为「我的 DSH 设置」；概览在无 Tailscale、ZeroTier 已连接时只显示 ZeroTier 卡（网络名 + 本机 ZeroTier IP）和本机卡，不显示 Tailscale 缺失卡、账号或 Serve/Funnel；设置与帮助三 tab 完整、无 raw key；ZeroTier 帮助小节含命令与复制按钮；`?dshHostView=1` 隐藏所有 host UI（`[data-dsh-tailnet]` 数量为 0）。截图见 `docs/screenshots/`（真实 WebUI，主机名/网络名/IP 已替换为示例值）。
- **真实 DSH Desktop `0.3.0-rc.4`**：0.1.0 的整屏 WebView 流程在真实 Desktop 上跑过完整 E2E：63/63 关键项 + 6/6 可选通过，含登录页 `sessionStorage` 标记、防嵌套、返回/重开、错误路径与清理。0.2.x/0.3.0 没有改动 WebView/确认弹窗代码；通过插件管理器禁用/启用 `dsh-tailnet` 重载后，运行中的 Desktop Host 依次返回过 `0.2.0`、`0.2.1`，0.3.0 发布后同样重载到 `0.3.0`（`/__dsh_tailnet/info`）；0.2.x/0.3.0 未重新跑 Desktop 整屏 E2E。为避免重启正在使用的 Desktop，未在重启后的 Desktop 进程上重跑整屏 E2E（Desktop 与 Web 共用同一份 Client/Host 代码）。
- **ZeroTier 地址上的 DSH Web**：在本机用 `dsh --profile web --no-open --host <本机 ZeroTier IP> --port 3080 --public-url http://<本机 ZeroTier IP>:3080/ --trusted-host <本机 ZeroTier IP>` 启动隔离 DSH Web；从 `http://<ZeroTier IP>:3080/` 得到 DSH 登录页（`#token-form`），用一次性 token 登录后进入完整 DSH UI。随后在测试 Web 的插件中通过正式 `POST /__dsh_tailnet/config` 添加手动主机 `Home ZT = http://<ZeroTier IP>:3080/`，刷新后侧栏出现该主机；点击后确认框显示目标 `http://<ZeroTier IP>:3080/?dshHostView=1`，默认焦点在「取消」；取消并重置手动主机后，侧栏恢复仅本机。此验证是同一台机器经自己的 ZeroTier 地址访问，不是两台物理机。
- **ZeroTier Central 自动发现**：仅 fixture 单测；无真实 token，未对在线 API 验证。`central` 的 fixture 覆盖 401/403、HTTP 错误、超时、坏 JSON、自机/未授权/IPv4 过滤、online/lastSeen 判定、去重与 40 台上限。
- **ZeroTier 网段自动探测（0.3.0）**：候选枚举/关闭开关/缓存/TTL/主机结构由新增单测覆盖；`probeDshLogin` 用 fixture 覆盖识别与拒绝路径，并对家里这台电脑真实运行的 DSH Web 登录页做了实际探测，返回 `true`。家里 DSH Web 已用真实 `DSH_HOME` 的 `web` profile 绑定 ZeroTier IP 的 `3080` 端口运行；未在公司电脑上实测扫描到它（见“未验证”）。
- **Windows 防火墙引导（0.4.x）**：生成的 PowerShell 脚本已在真实 Windows PowerShell 5.1 上解析通过；以当前非管理员身份运行 `-Elevated` 分支会因 `Access is denied` 返回 1（符合预期，不会误报成功）；ZeroTier 网段 CIDR 计算与脚本结构由单测覆盖。0.4.1 的**自动弹出**已在真实家里 Desktop 上实测：插件重载后约 2 秒出现原生窗口「dsh-tailnet · 允许其他电脑访问本机 DSH」，`%TEMP%\dsh-tailnet-firewall.log` 记录 `prompt shown`；只有实际在 ZeroTier 地址 `3080` 监听 DSH Web 时才会弹。**真实点确定 → UAC 点是 → 规则生效 → 公司电脑连上** 需要用户点击 UAC，自动化无法代替用户确认；公开文档不把尚未点击的 UAC 流程写成“已验证成功”。
- **Windows 防火墙引导真实点击（0.4.1 → 0.5.0）**：用户已在真实家里 Desktop 点击提示窗「确定」并在 Windows UAC 点「是」；`%TEMP%\dsh-tailnet-firewall.log` 记录 `user clicked OK; requesting UAC` → `elevated: rule added remote=<home ZeroTier /24>` → `elevation succeeded`，非管理员只读查询确认规则 Enabled/Inbound/Allow、LocalPort 3080/TCP、RemoteAddress 为该 ZeroTier `/24`。随后公司电脑的 dsh-tailnet 0.4.1 侧栏自动出现了家里这台（公司→家里的端到端发现首次实测成功）。
- **自动成为可访问主机（0.5.0）**：真实家里 Desktop 停掉手动 DSH Web 后重载插件到 0.5.0，约 6 秒后 `%TEMP%\dsh-tailnet-autoserve.log` 记录 `starting DSH Web on <home ZeroTier IP>:3080` → `DSH Web is ready`；监听进程由插件自动启动、绑定家里 ZeroTier 地址 `3080`，登录页探测返回 401（DSH 登录保护正常）。已有防火墙规则时不会再弹提示；未在真实公司电脑上验证 0.5.0 的自动启动（需要公司端更新一次插件并重启/重载），因此“家里扫描到公司”仍待公司端更新后确认。
- **免配对自动登录（0.6.0）**：单测覆盖 token 解析、授权提示脚本（明确 owner 风险、UAC、3081 规则）、token 端点（无授权 403、回环/ZeroTier 子网、只返回裸 token）与扫描升级 remoteUrl。真实家里已弹出「允许同一 ZeroTier 网络自动登录本机 DSH」提示；用户点允许 → UAC 是 → 日志记录 `auto-login rule added remote=<home ZeroTier /24>` / `auto-login consent granted`，`3081` 监听成功，`fetchAutoLoginToken` 返回 43 字符 token（未公开），`/login-token` 200。公司电脑 `3080` 已可达（0.5.0 自动 Web 生效），`3081` 尚不可达（仍是 0.5.0/未授权）；待公司更新到 0.6.0 并在公司点允许后，双向免登录才能实测。
- **双向免登录 + 标题栏拖拽（0.6.1）**：公司已更新到 0.6.0 并允许自动登录；家里打开公司 DSH 时直接进入（不再出现配对/登录页），公司侧栏也能看到家里，双向实测成功。0.6.1 将远程视图顶部栏由 `no-drag` 改为 `-webkit-app-region: drag`（返回按钮保留 `no-drag`），已重建 `client.js` 并在家里 Desktop 重载到 0.6.1（`/info` 0.6.1）；真实鼠标拖动未由自动化执行，需用户拖拽确认。
- **远程侧栏文件读取（排查结果）**：用全新临时 Edge profile 连接家里自动启动的 DSH Web，可正常列出普通工作区与用户桌面；连接公司自动启动的 DSH Web 复现 `读取失败：cannot resolve "<company-user>\\ws\\ebc\\repo\\inc": permission denied`。错误来自远端 DSH `dsh-exec-host` 的 `FS_PERMISSION_DENIED`（OS EACCES/EPERM），不是插件转发；需对比公司本机 DSH 对同一 `inc` 的读取及该目录 ACL/junction。
- **远程插件/命令镜像（0.6.2）**：Host 单测 **124/124 通过**（新增 Desktop 镜像 profile 与旧监听重启测试）。真实家里 Desktop 重载到 0.6.2 后，自动 Web 从旧的 `--profile web` 进程自动重启为 `--profile dsh-tailnet-web`（日志 `desktop plugin mirror updated` → `restarting DSH Web ... profile=web` → `DSH Web is ready`）；用全新临时 Edge profile 实测插件页出现 Desktop 的「已安装插件」（如 Better PTC）与「发现」标签，且远程页面不再出现重复的「我的 DSH」分组（镜像已排除 `dsh-tailnet`）。公司那台的 `/loop` 插件需公司更新到 0.6.2 并重载后验证（自动化未直接操作公司 Desktop）。
- **欢迎提示确认值继承（0.6.3）**：Host 单测 **125/125 通过**（新增 welcome 合并测试）。真实 profile 对比：Desktop 的 `welcomeNoticeVersion` 为旧值，Web profile 为当前值，因此 0.6.2 镜像后远程重新弹出「预览版说明」；0.6.3 镜像时优先保留镜像自己的确认，其次继承 Web profile 的确认，再否则用 Desktop 的；用户点「继续」写入镜像的值在后续同步中保留。家里 Desktop 已重载到 0.6.3 并自动重启镜像监听，实际远程页面不再出现预览版说明。
- **更新前停止自动 Web（0.6.4）**：Host 单测 **130/130 通过**（新增 5 个 auto-serve 生命周期测试 + 扩展 2 个既有测试：dispose 停止并仅停止自有子进程、手动监听不被 dispose 停止、AbortSignal 取消在途启动、遗留镜像监听重启接管、过期自有子进程先停再启动、真实 cmd→listener 双 PID 所有权、cmd 包装器退出后仍按记录的监听 PID 清理）。根因链已用安装内源码核实：Desktop 更新交接 `backend.stop()` → Desktop Host `fiber.dispose()` 会 await 插件 disposer（整应用 5 秒关闭预算；超时/拒绝会令更新以 stop-failed 中止），而旧版 `disposeAutoServe()` 只关 3081 token 端点、明确让 DSH Web child 继续运行；该 child 是 `D:\tools\dsh\DeepSeek Harness.exe`，安装器进程检查发现它仍占用安装目录后中止，所以 0.3.0-rc.5 没装上、重开仍是 rc.4。真实进程树验证（一次性手动探针，未纳入自动测试）：用假 CLI（`cmd.exe` → `ping.exe`）走生产 `apply` 的 1.5 秒自动启动路径，`dispose()` 约 300 ms 返回并确认 cmd/ping 进程树全部消失；也验证了在 1.5 秒前 dispose 会取消定时器、不再启动。**0.6.4 发布后用户点击「安装并重启」到 rc.5 仍失败：**日志没有 `stopping auto-started`，旧监听进程跨安装器与重启继续存活。随后定位到 Cordis 的 `isConstructor`：普通函数 `apply` 带 `prototype`，会被用 `new` 调用；它返回的清理函数成了实例而不是被收集的 disposer。3 条路由因 `ctx.effect` 仍能卸载，但自动 Web 清理从未执行。0.6.4 的 130 个测试都是直接调用 `apply` 返回的 disposer，未覆盖真实加载路径。
- **真实卸载接线（0.6.5）**：`apply` 的清理改为显式注册到 `ctx.effect`（同时保留返回值供直接调用，清理幂等），并新增回归测试：用 `new entry.apply(...)` 模拟 Cordis，只执行 `ctx.effect` 注册的清理而不调用返回值，路由仍被移除。Host 单测 **131/131 通过**。在 live Desktop host（PID 6028）用 `plugin_manager` 禁用插件实测：立即出现 `stopping auto-started DSH Web pid=59200 profile=dsh-tailnet-web for plugin disposal`，2.5 秒内 `cmd.exe` 59200 与 listener 61824 全部退出，3080 无监听；重新启用后自动 Web 恢复。**已由用户真实点击「安装并重启」验证成功**：安装后 DSH Desktop 为 `0.3.0-rc.5`；更新前日志出现 `stopping auto-started DSH Web pid=36344 profile=dsh-tailnet-web for plugin disposal`，约 0.22 秒后 `child exited`；新 Desktop 启动后 `/info` 返回 `0.6.5`，自动 Web 在 ZeroTier 地址 `3080` 恢复监听。
- **自动登录安全加固**：Host 单测 **132/132 通过**，新增用例验证 3081 令牌端点接受 `127.0.0.1:3081` 的 Host 头、拒绝 `attacker.example:3081` 与缺少端口的 Host 头（403）。确认弹窗的 URL 脱敏由 `tailnetRedactUrl` 处理：`token`/`Token`/`api_key` 等参数值显示为 `***`，不含敏感参数的 URL 原样显示（临时 Node 断言通过；无浏览器交互回归）。
- **真实 Tailscale**：验证环境未安装 Tailscale CLI；Tailscale 相关路径只由 fixture 单测覆盖，缺失 Tailscale 的真实降级路径已实际运行。未验证真实账号自动发现/Serve/TLS。

### 未验证 / 限制

- 真实 ZeroTier Central 账号；两台物理机的 ZeroTier 跨机发现、自动启动、防火墙/UAC、双向免配对打开已实测（见上），但个别项目子目录的远程文件读取仍受远端 DSH/OS 权限影响。
- 真实 Tailscale 账号/Tailnet、Tailscale Serve + 有效 TLS 证书。
- 普通浏览器新标签页回退中 `window.name` 跨登录防嵌套的真实端到端（自动化环境会拦截弹窗，只实测了拦截 toast）。
- macOS/Linux 的路径探测、字体/DPI/深色主题全矩阵视觉回归。
- 真实 Desktop 原生窗口截图（验证环境的 Computer Use 访问受限；Desktop 侧通过页面内自动化与 DOM/事件/PDF 证据验证，视觉截图来自同代码的真实 DSH Web）。

## 开发

```
dsh-tailnet/
├─ index.js                 Host 入口：apply + Config + routes
├─ lib/host/                Tailscale CLI/发现/Serve 解析、ZeroTier 本地状态与 Central 发现、状态、配置与 HTTP 路由
├─ client.js                构建产物：由 scripts/build-client.mjs 生成，勿手改
├─ src/client/              可编辑的 Client 片段（i18n/icons/sidebar/settings/hostview/controller/apply）
├─ scripts/build-client.mjs 按顺序拼接片段并做语法检查
├─ test/host/               node --test 单测
├─ docs/screenshots/        真实 WebUI 截图（脱敏）
├─ locale/                  DSH 插件列表/详情用中英元数据
├─ icon.svg                 原创线性「屏幕内四节点 mesh」图标
└─ cordis.patch.yml         默认配置与挂载行
```

- 修改 Client 后重新构建：`node scripts/build-client.mjs`（会重写 `client.js` 并做 `node --check`）。
- 跑 Host 测试：`node --test test/host/*.test.mjs`（测试不依赖 DSH 运行时或网络；需要 Node 22+）。
- **Host 路由**：`GET /__dsh_tailnet/state`（认证 + owner）、`POST /__dsh_tailnet/config`（认证 + owner，校验后经 `configEditor`）、`GET /__dsh_tailnet/info`（匿名产品信息）。
- **ZeroTier 环境变量**：`ZEROTIER_CENTRAL_TOKEN`（可选，开启 Central 自动发现）、`ZEROTIER_DATA_DIR`（可选，覆盖标准数据目录）、`ZEROTIER_SCAN=0`（可选，关闭 ZeroTier 网段自动探测）、`DSH_TAILNET_AUTOSERVE=0`（可选，关闭自动启动本机 DSH Web）、`DSH_TAILNET_FIREWALL_PROMPT=0`（可选，关闭 Windows 防火墙引导提示）、`DSH_TAILNET_DSH_CLI`（可选，指定用于自动启动的 DSH CLI 路径，一般不需要）、`DSH_TAILNET_AUTO_LOGIN=0`（可选，关闭同一 ZeroTier 网络内的免配对自动登录）、`DSH_TAILNET_AUTO_LOGIN_PROMPT=0`（可选，关闭自动登录授权提示）。都不会写入仓库或插件配置。
- 修改 Client 后需要重新 `scripts/build-client.mjs`；Desktop 端会通过 HMR/刷新读取新 `client.js`（若 HMR 未生效则重启 Desktop）。

## 卸载 / 更新

- **更新（npm 安装）**：在 **Plugins → dsh-tailnet → Versions** 里检查并点 **Update**，然后按提示重载或重启。也可以用匹配 Desktop 版本的 CLI：`dsh plugin --profile desktop add dsh-tailnet@latest`，再重载/重启。
- **更新（本地 link 开发安装）**：本地链接版不显示 Versions；按上面的「本地开发安装」修改源码后重载。要切换成 npm 发行版，先移除一次 `link:` 安装，再从 npm 安装。
- **卸载**：在插件管理中移除 `dsh-tailnet`，或使用 CLI：

```sh
dsh plugin --profile desktop remove dsh-tailnet
```

- 卸载插件不会自动删除 `profiles/<profile>/cordis.patch.yml` 里残留的 `dsh-tailnet` 配置行；如不再需要，可手动删除该行。移除后请刷新/重启应用。
- `git pull` 只更新你 clone 的源码，不会更新从 npm 安装的副本；npm 安装请使用插件页的 Versions → Update。

## 维护与发布

- 发布工作流是 [`.github/workflows/publish.yml`](https://github.com/zjlian/dsh-tailnet/blob/main/.github/workflows/publish.yml)：push 到 `main` 或手动 `workflow_dispatch` 时运行。它先检查 `package.json` 的版本是否已在 npm 上，已发布就跳过，否则通过 GitHub Actions OIDC Trusted Publishing 发布到 npm，不需要长期 `NPM_TOKEN`。
- 发新版：修改代码并本地验证 → 提升 `package.json` 版本（同步 README 顶部的当前版本）→ commit 并 push 到 `main` → 等待 Actions 自动发布。
- 本地验证：`npm test`、`npm run build`；`npm publish` 会通过 `prepublishOnly` 自动执行构建和测试。
- npm 版本不可覆盖；workflow 不会自动修改版本号，也不会回写提交。带 `-` 的预发布版本会发到 `next` dist-tag，正式版本发到 `latest`。

## 许可证

[MIT](LICENSE) © 2026 zjlian
