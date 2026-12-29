# dsh-tailnet · 我的 DSH

在 DSH Desktop 的侧栏里打开你其他电脑上的 DSH —— 支持 **Tailscale** 和 **ZeroTier**。

安装后，侧栏「工作区」上方会出现 **「我的 DSH」** 分组：本机、Tailscale 同账号设备、ZeroTier 同网段设备、手动主机。点在线远端，会在内容区整屏打开那台机器自己的 DSH WebUI，外层只有 **「返回本机」**。

![我的 DSH 侧栏分组](https://raw.githubusercontent.com/zjlian/dsh-tailnet/main/docs/screenshots/sidebar-group.png)

为 **DSH Desktop** 持续适配：插件会跟进 DSH 后续版本，当前已在 `0.3.0-rc.5` 实测，并完成 `0.4.0-rc.1` / `0.4.0-rc.2` 的 `dsh web` 兼容冒烟（Desktop 0.4.0 未真机复测；2026-12-29 起 npm `latest` 已指向 `0.4.0-rc.2`）。插件版本与最低支持范围见 [package.json](package.json)；逐版本历史与验证记录见 [docs/VERIFICATION.md](https://github.com/zjlian/dsh-tailnet/blob/main/docs/VERIFICATION.md)。

## 环境要求

DSH Desktop（整屏内嵌只在 Desktop 可用）。[package.json](package.json) 的 `engines.dsh` 只设最低版本、不设上限，以便 DSH 发布新版本后继续适配；当前已实测 `0.3.0-rc.5`，`0.4.0-rc.1` 与 `0.4.0-rc.2` 的 `dsh web` 兼容冒烟也通过（见验证文档）。Tailscale / ZeroTier 可选，都没有时仍可用「手动主机」。

## 安装

```sh
dsh plugin --profile desktop add dsh-tailnet
```

也可以在 DSH Desktop 的 **Plugins → Add plugin** 里填 `dsh-tailnet`。装完重载或重启 Desktop。

- **更新**：**Plugins → dsh-tailnet → Versions → Update**，或 `dsh plugin --profile desktop add dsh-tailnet@latest`，然后重载。
- **从旧来源迁移**（之前装过 `github:` 或 `link:`）：先在 Plugins 里移除旧来源，再从 npm 安装。
- **卸载**：在插件管理中移除 `dsh-tailnet`，或 `dsh plugin --profile desktop remove dsh-tailnet`。残留的 `cordis.patch.yml` 配置行可手动删除。
- **本地开发**：clone 后 `dsh plugin --profile desktop add .`；改 Host 后重载插件，改 Client 后先 `node scripts/build-client.mjs`。

## 快速上手

1. 两台电脑都装插件，并加入同一 **ZeroTier** 网络（或登录同一 **Tailscale** 账号）。
2. **Windows + ZeroTier 零配置**：约 2 秒后插件会在本机 ZeroTier 地址的 `3080` 端口代理出当前 Desktop 自己的 DSH Web（同一个 Host，工作区/会话与 Desktop 窗口实时一致），并按提示引导放行防火墙（确定 → UAC 是）。再点一次「允许」→ UAC 是，即可免配对自动登录（可选，每台各自授权一次）。
3. 等侧栏刷新（默认 20 秒；也可在设置里点「刷新」），会出现其他电脑。
4. 点在线远端 → 确认 → 整屏打开。未授权自动登录时，用远端 DSH 的登录页/令牌登录一次即可。
5. 点 **「返回本机」** 退出。

> 打开远端 = 获得那台机器的 DSH owner 权限（可读写文件、执行命令）。只打开你信任的设备。

## ZeroTier

Windows 上装好插件并加入网络后基本零配置：

- **自动发现**：只在 ZeroTier 适配器所在子网（最大 `/24`）探测 `3080` 上的 DSH 登录页，最多 254 个地址，缓存 2 分钟；不碰普通网卡/局域网。
- **暴露本机 DSH Web（进程内反向代理）**：若本机 ZeroTier 地址 `3080` 没在监听，插件在 Desktop 进程内启动反向代理，把 ZeroTier 地址 `3080` 转发到 Desktop 自己的 DSH WebServer（回环端口）。远端打开的就是本机当前这个 Host，工作区/会话列表与 Desktop 窗口实时一致；不再另起共享 `DSH_HOME` 的 Web 进程。代理只接受 `Host` 为本机 ZeroTier 地址的请求，把同源 `Host`/`Origin` 统一重写到固定回环 authority（`127.0.0.1:3080`）后交给 DSH 自己的 Host/Origin 栅栏校验；跨源 `Origin` 与 `Sec-Fetch-*` 原样透传。若 `3080` 被命令行带 `--profile web` 或 `--profile dsh-tailnet-web` 的进程占用（包括旧版遗留或手动启动的此类监听），会停掉该监听并改用代理；其他监听不会被结束。插件退出/更新/重载时关闭代理。
- **防火墙引导**：检测到 `3080` 在 ZeroTier 地址监听且缺入站规则时，弹说明窗 → UAC → 只放行 ZeroTier 网段的 TCP 3080。
- **自动登录（可选）**：本机允许后，只在 ZeroTier 地址的 `3081` 上提供当前 Desktop Host 的启动令牌（取自 DSH `webserver/entry-url`），且默认只给 ZeroTier 网段与回环地址（可用 `DSH_TAILNET_AUTO_LOGIN_ALLOW` 覆盖为指定 IPv4/CIDR）；对端扫描时拿到 token 后直接登录。**允许 = 信任同一 ZeroTier 网络里的设备**（对方无需令牌即获 owner 权限）。不授权就回退到 DSH 登录页。
- **手动主机**：设置 → 手动主机，每行 `名称 = URL`，支持任意 http(s) 端口/路径。适合非 3080、HTTPS 或不同子网。
- **ZeroTier Central（可选）**：启动 DSH Desktop 前设置 `ZEROTIER_CENTRAL_TOKEN`（只读成员即可），重启后自动发现已授权且有 IPv4 的成员（最多 5 个网络）。未真机验证。

手动启动远端 DSH Web：

```sh
dsh --profile web --no-open --host <zerotier-ip> --port 3080 --public-url http://<zerotier-ip>:3080/ --trusted-host <zerotier-ip>
```

- `--host` 必须是具体的 ZeroTier IPv4；不要 `0.0.0.0`，不要把端口转发到公网/局域网。
- ZeroTier 路径是 `http://`（流量在 ZeroTier 自己的加密隧道里）；需要 HTTPS 请自备反向代理，并在手动主机里填 `https://`。
- 改了端口就在客户端用**手动主机**填完整 URL。

## Tailscale

远端只监听回环，由 Tailscale Serve 终止 TLS；不要 Funnel。

```sh
# 远端
dsh --profile web --no-open --port 3080 --public-url https://<dns-name>:8443/ --trusted-host <dns-name>
tailscale serve --bg --https=8443 http://127.0.0.1:3080
```

- `--trusted-host` 必需（否则 DSH 的 Host 栅栏会拒绝）。不要传 `--host 0.0.0.0`。
- Serve 的 HTTPS 端口要与插件设置里的 **Serve 端口**（默认 `8443`）一致；改了记得同步 `--public-url`。
- 插件只读 `tailscale serve status --json`，不会替你改 Serve；发现 Funnel 启用会在概览里警告。
- 自动发现只覆盖同账号自己的、未打 tag、未共享、未过期的设备；其他情况用**手动主机**。
- 若远端也装了本插件，会通过 `?dshHostView=1` 与跨登录标记隐藏远端自己的 host UI，避免嵌套。

## 设置

「我的 DSH 设置 → 设置」，保存后写入 profile 的 `cordis.patch.yml` 的 `dsh-tailnet` 行。

| 字段 | 默认 | 说明 |
|---|---|---|
| `autoDiscover` | `true` | 开启 Tailscale / ZeroTier 自动发现（含 Central） |
| `confirmBeforeOpen` | `true` | 打开前显示确认弹窗（目标、风险） |
| `showOffline` | `true` | 保留离线主机；关闭则只列在线 |
| `servePort` | `8443` | Tailscale Serve 的 HTTPS 端口；要与远端 `--public-url` 一致 |
| `refreshSeconds` | `20` | 刷新间隔，5–300 秒；页面隐藏时暂停 |
| `manualHosts` | `[]` | 手动主机，最多 20 个：`{ name, url }`；URL 不能带用户名/密码 |
| `tailscalePath` | `""` | 自定义 tailscale 路径（只在配置文件里设置，设置面板无输入框） |

## 安全边界

- 打开远端 = 那台机器的 DSH owner 权限。只打开可信设备，用 Tailscale ACL / ZeroTier 网络规则限制访问。Tailscale 新建 tailnet 的默认策略允许网内所有设备互通（含 Serve 端口），建议给运行 DSH 的设备加 tag，并用 [ACL / grants](https://tailscale.com/docs/features/access-control/acls) 只放行自己的设备。
- 不要 Funnel；不要把 ZeroTier 的 3080 / 3081 暴露到公网或转发。
- DSH 自身的登录认证仍然生效；`?dshHostView=1`、`window.name`、`sessionStorage` 只是隐藏 UI 的标记，不是认证。
- 自动登录 = 信任同一 ZeroTier 网段的设备（一次本机授权 + UAC 放行 3081）。token 由 DSH Desktop Host 自身发布（`webserver/entry-url`）；插件不把它写入日志或配置，但本机扫描到已登录的对端后，对端启动令牌会出现在仅 owner 可读的 state 的 `hosts[].remoteUrl` 中（确认弹窗显示为 `***`）。3081 端点只接受 `Host: <本机 ZeroTier IP>:3081`，默认只接受 ZeroTier 子网与回环来源（防 DNS rebinding）。可用 `DSH_TAILNET_AUTO_LOGIN=0` 关闭。`DSH_TAILNET_AUTO_LOGIN_ALLOW=10.70.1.22,10.70.2.0/24` 会用该 IPv4/CIDR 列表**替换**默认子网范围（不是取交集；只应填 ZeroTier 内地址；回环 `127.0.0.1`/`::1` 始终允许）；未设置/空串/纯空白沿用默认子网，设置但无合法项则拒绝所有非回环来源。发放记录在 `%TEMP%\dsh-tailnet-autologin.log`，含 ISO 时间与 `token served to <IP>`（不含 token）。
- `ZEROTIER_CENTRAL_TOKEN` 只从环境变量读取，不写入配置、状态或日志。
- WebView 安全基线由 DSH Desktop 桥提供：独立分区、无 Node 集成、context isolation、拒绝权限请求/下载、限制主框架导航。插件只注入一个同源 `sessionStorage` 标记。
- 手动主机可指向任意 http(s) 地址，插件无法验证对方是 DSH；不要粘贴带 token 的链接。
- 自动发现的过滤不是访问控制。
- 发现安全问题请按 [SECURITY.md](SECURITY.md) 私下报告，不要在公开 issue 披露细节。

## 限制

- 整屏内嵌仅 DSH Desktop；普通 DSH Web 会回退为新标签页（需要允许弹窗）。
- 不自动安装/登录 Tailscale、ZeroTier，不自动配置 Tailscale Serve/Funnel。
- 真实 Tailscale 账号/Serve/TLS 与 ZeroTier Central 未真机验证；真实 ZeroTier 跨机自动发现、防火墙 UAC、双向免登录已在旧版自动启动路径实测；0.6.8 进程内代理已在本机真实 Desktop 验证，跨机端到端仍待确认。
- macOS/Linux 的路径探测未真机验证。
- 已知小问题：侧栏 rail 收起时分组隐藏，仅保留底部设置入口。
- 远端文件读取权限由远端 DSH / OS 决定，不是插件转发。
- 依赖 DSH 的侧栏 DOM 与 Desktop 内部 WebView 桥（不是公开稳定 API），DSH 升级后请留意回归；插件也会持续跟进后续 DSH 版本。
- 更多边界与验证证据见 [docs/VERIFICATION.md](https://github.com/zjlian/dsh-tailnet/blob/main/docs/VERIFICATION.md)。

## 环境变量

| 变量 | 作用 |
|---|---|
| `ZEROTIER_CENTRAL_TOKEN` | ZeroTier Central 只读 token（可选） |
| `ZEROTIER_DATA_DIR` | 覆盖 ZeroTier 数据目录 |
| `ZEROTIER_SCAN=0` | 关闭 ZeroTier 网段探测 |
| `DSH_TAILNET_AUTOSERVE=0` | 关闭 ZeroTier 自动暴露（Desktop Web 反向代理与自动登录端点） |
| `DSH_TAILNET_FIREWALL_PROMPT=0` | 关闭防火墙引导提示 |
| `DSH_TAILNET_AUTO_LOGIN=0` | 关闭免配对自动登录 |
| `DSH_TAILNET_AUTO_LOGIN_PROMPT=0` | 关闭自动登录授权提示 |
| `DSH_TAILNET_AUTO_LOGIN_ALLOW` | 设置后替代默认子网范围，只允许列出的 IPv4/CIDR（逗号分隔）；未设置 = 整个 ZeroTier 网段；回环始终允许 |

## 开发

```
dsh-tailnet/
├─ index.js                  Host 入口：apply + Config + routes
├─ lib/host/                 Tailscale / ZeroTier / Desktop Web 反向代理 / 自动登录 / 路由
├─ src/client/               可编辑的 Client 片段
├─ client.js                 构建产物（node scripts/build-client.mjs 生成，勿手改）
├─ test/host/                node --test 单测
├─ docs/                     验证记录、截图、复审教训
├─ eslint.config.js          ESLint 最小规则集（host/tests + 构建后的 client.js）
├─ locale/ · icon.svg · cordis.patch.yml
└─ .github/workflows/publish.yml
```

- 本地 lint/测试用 **Node 24**（与 CI 一致）；`npm test` = `node --test test/host/*.test.mjs`；`npm run build` = `node scripts/build-client.mjs`。
- `npm ci` 安装 lint 依赖；`npm run lint` 跑 ESLint（`src/client/*` 是共享顶层名的拼接片段，改由构建产物 `client.js` 检查）。
- 复审常见坑与防回归清单：[docs/LESSONS.md](https://github.com/zjlian/dsh-tailnet/blob/main/docs/LESSONS.md)。
- Host 路由：`GET /__dsh_tailnet/state`（认证 + owner）、`POST /__dsh_tailnet/config`（认证 + owner）、`GET /__dsh_tailnet/info`（匿名）。
- 发布：`.github/workflows/publish.yml` 在 push 到 `main` 或手动 `workflow_dispatch` 时运行；先经无 OIDC 权限的 `verify` job（`npm ci` / test / build / lint），版本未发布则经 GitHub OIDC Trusted Publishing 发布 npm，不需要 `NPM_TOKEN`。带 `-` 的版本发到 `next`。
- 发布门禁只覆盖 Ubuntu 测试/lint/build 校验；9 个 Windows-only 用例由 `ci.yml` 的 `windows-powershell` job 覆盖，但在 `verify` 中不运行、不阻塞发布。
- 发新版：分支上改代码并验证 → 提升 `package.json` 版本 → 开 PR → 合并到 `main` → 等 Actions 发布。

## 许可证

[MIT](LICENSE) © 2026 zjlian
