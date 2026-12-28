/* dsh-tailnet · Network status, settings and deployment help dialog.
 *
 * Self-contained client fragment: no import/export. The factory provides
 * `React`, `ReactDOM` and a `controller` with
 *   getState() -> { status, state, error, refreshedAt, settingsOpen, locale }
 *   subscribe(fn) -> unsubscribe, refresh(), saveConfig(patch), closeSettings(),
 *   t(key, vars), locale, platform
 * It is mounted as its own full-screen overlay on document.body (createRoot),
 * subscribes while open, and removes its DOM + style on close/dispose.
 */

const TAILNET_SETTINGS_ZH = {
  "settings.title": "我的 DSH 设置",
  "settings.close": "关闭",
  "settings.retry": "重试",
  "settings.refresh": "刷新",
  "settings.refreshing": "刷新中…",
  "settings.refreshUnavailable": "当前环境无法刷新网络状态。",
  "settings.refreshFailed": "刷新失败：{detail}",
  "settings.controllerUnavailable": "无法连接设置控制器。",
  "settings.loading": "正在读取网络状态…",
  "settings.loadError": "无法读取网络状态",
  "settings.loadErrorHint": "请确认本机 DSH 服务仍在运行，然后重试。",
  "settings.noState": "暂无状态数据",
  "settings.lastRefreshed": "最后刷新：{time}",
  "settings.neverRefreshed": "尚未刷新",
  "settings.staleTitle": "刷新失败，当前显示的是上次成功读取的数据",
  "settings.tab.overview": "概览",
  "settings.tab.settings": "设置",
  "settings.tab.help": "部署帮助",
  "settings.tablistAria": "我的 DSH 设置分区",
  "settings.unknown": "未知",

  "settings.overview.title": "概览",
  "settings.overview.intro": "查看 Tailscale / ZeroTier 连接、本机信息，以及可打开远端 DSH 的主机。",
  "settings.backend.title": "Tailscale 后端",
  "settings.backend.connected": "已连接",
  "settings.backend.notInstalled": "未安装 Tailscale",
  "settings.backend.notLoggedIn": "未登录 Tailscale",
  "settings.backend.cliError": "Tailscale CLI 出错",
  "settings.backend.notRunning": "Tailscale 未连接",
  "settings.backend.unknown": "后端状态未知",
  "settings.backend.raw": "后台状态：{state}",
  "settings.backend.connectedHint": "Tailscale 运行中，可自动发现同一账号下的设备。",
  "settings.backend.notInstalledHint": "没有找到 tailscale 命令。安装 Tailscale 并登录后，点右上角「刷新」；若 CLI 不在默认路径，可在插件配置中设置 tailscalePath 后重启。",
  "settings.backend.notLoggedInHint": "请先在本机登录 Tailscale，并确认 Tailnet 已连接。",
  "settings.backend.notRunningHint": "Tailscale 已安装但当前未连接；此时只能看到本机和手动主机。",
  "settings.backend.cliErrorHint": "tailscale 命令执行失败，详情见下方。",
  "settings.backend.errorDetail": "错误详情：{detail}",
  "settings.backend.cliPath": "CLI 路径：{path}",
  "settings.backend.cliMissing": "未找到 Tailscale CLI",
  "settings.account.title": "Tailscale 账号",
  "settings.account.none": "未读取到 Tailscale 账号（可能未登录）",
  "settings.account.tailnet": "Tailnet：{tailnet}",
  "settings.self.title": "本机",
  "settings.self.hostName": "主机名",
  "settings.self.dnsName": "DNS 名",
  "settings.self.ip": "IP 地址",
  "settings.self.os": "系统",
  "settings.serve.title": "Serve（本机远端入口）",
  "settings.serve.running": "Serve 正在运行",
  "settings.serve.inactive": "Serve 未运行",
  "settings.serve.unknown": "Serve 状态未知",
  "settings.serve.runningHint": "本机 DSH 已通过 Tailscale Serve 暴露，访问地址见下方。",
  "settings.serve.inactiveHint": "尚未为本机配置 Serve。可按「部署帮助」里的命令手动启用。",
  "settings.serve.unknownHint": "未能读取 tailscale serve status；不影响自动发现和手动主机。",
  "settings.serve.url": "访问地址",
  "settings.serve.port": "端口：{port}",
  "settings.serve.detail": "详情：{detail}",
  "settings.funnel.on": "Funnel 已启用",
  "settings.funnel.off": "Funnel 未启用",
  "settings.funnel.unknown": "Funnel 未知",
  "settings.funnel.warning": "Funnel 会把本机 DSH 暴露到公网。本插件不要求也不建议开启，请确认你了解风险。",
  "settings.hosts.title": "主机",
  "settings.hosts.summary": "{online} 在线 / 共 {total} 台",
  "settings.hosts.emptyTitle": "暂无可用主机",
  "settings.hosts.emptyHint": "关闭自动发现、Tailscale 或 ZeroTier 未连接，或没有可用设备时，可以在「设置 → 手动主机」中添加地址作为回退（Tailscale 用 HTTPS，ZeroTier 用 http://<ZeroTier IP>:3080/）。",
  "settings.hosts.selfTag": "本机",
  "settings.hosts.manualTag": "手动",
  "settings.hosts.online": "在线",
  "settings.hosts.offline": "离线",
  "settings.hosts.noName": "未命名主机",
  "settings.hosts.zerotierTag": "ZeroTier",

  "settings.notice.cliMissing": "未找到 Tailscale CLI，仅显示本机和手动主机。",
  "settings.notice.statusUnreadable": "无法读取 Tailscale 状态，仅显示本机和手动主机。",
  "settings.notice.notLoggedIn": "尚未登录 Tailscale，登录后才能看到其他设备。",
  "settings.notice.notRunning": "Tailscale 未运行（状态：{state}），仅显示本机和手动主机。",
  "settings.notice.tagged": "本机已打 tag，自动发现已关闭；仅显示本机和手动主机。",
  "settings.notice.noUserId": "Tailscale 没有提供本机的用户 ID，自动发现已关闭；仅显示本机和手动主机。",
  "settings.notice.noSelf": "Tailscale 报告 Running，但结果中没有本机；自动发现已关闭。",
  "settings.notice.truncated": "主机较多，仅显示前 {shown} 台（共有 {total} 台可用）。",
  "settings.notice.collectFailed": "收集网络状态时发生意外错误。",
  "settings.notice.zerotierNotConnected": "已安装 ZeroTier，但没有已加入的网络处于连接状态。仅显示本机和手动主机。",
  "settings.notice.zerotierCentralFailed": "ZeroTier Central 自动发现失败（{error}）。未列出 ZeroTier 网络成员；手动主机仍可使用。",
  "settings.notice.ignoredTooMany": "已忽略手动主机 #{index}：最多只能配置 {max} 个手动主机。",
  "settings.notice.ignoredShape": "已忽略手动主机 #{index}：每一项都必须包含名称和 URL。",
  "settings.notice.ignoredName": "已忽略手动主机 #{index}：名称不能超过 {max} 个字符。",
  "settings.notice.ignoredUrlString": "已忽略手动主机 #{index}：URL 必须是字符串。",
  "settings.notice.ignoredUrlEmpty": "已忽略手动主机 #{index}：URL 不能为空。",
  "settings.notice.ignoredUrlControl": "已忽略手动主机 #{index}：URL 不能包含控制字符。",
  "settings.notice.ignoredUrlInvalid": "已忽略手动主机 #{index}：URL 必须是有效的 http(s) 地址。",
  "settings.notice.ignoredUrlScheme": "已忽略手动主机 #{index}：URL 只能使用 http 或 https。",
  "settings.notice.ignoredUrlCreds": "已忽略手动主机 #{index}：URL 不能包含用户名或密码。",
  "settings.notice.ignoredUrlHost": "已忽略手动主机 #{index}：URL 必须包含主机名。",
  "settings.notice.ignoredUrlNormalize": "已忽略手动主机 #{index}：无法规范化 URL。",
  "settings.notice.ignoredUrlParse": "已忽略手动主机 #{index}：无法解析 URL。",

  "settings.zerotier.title": "ZeroTier",
  "settings.zerotier.connected": "ZeroTier 已连接",
  "settings.zerotier.notConnected": "ZeroTier 未连接",
  "settings.zerotier.notInstalled": "未检测到 ZeroTier",
  "settings.zerotier.disconnected": "未连接",
  "settings.zerotier.hintUseIp": "本机的 ZeroTier IP 可在另一台设备的「手动主机」中填为 {url}。",
  "settings.zerotier.hintNoNetworks": "已安装 ZeroTier，但未加入网络。加入网络后点刷新。",
  "settings.zerotier.hintNotInstalled": "未检测到 ZeroTier 网络接口；仍可使用手动主机。",
  "settings.zerotier.hintNotConnected": "ZeroTier 已安装但未连接；请确认 ZeroTier 服务已启动并至少有一个网络处于已连接状态，然后点刷新。",
  "settings.zerotier.discovery.found": "Central 自动发现：已发现 {count} 台",
  "settings.zerotier.discovery.off": "自动发现已关闭",
    "settings.zerotier.discovery.failed": "Central 自动发现失败：{error}",
    "settings.zerotier.discovery.notConfigured": "ZeroTier 网段探测未启用：请确认「设置 → 自动发现设备」已开启、未设置 ZEROTIER_SCAN=0；或设置 {token} 并重启 DSH；也可用 ZeroTier IP 添加手动主机（端口 3080）。",
    "settings.zerotier.discovery.scanFound": "ZeroTier 网络自动发现：已找到 {count} 台运行 DSH Web 的电脑（端口 3080）。",
    "settings.zerotier.discovery.scanEmpty": "已探测 ZeroTier 网段（端口 3080），暂未发现其他运行 DSH 的电脑。请确认对方也装了插件、加入同一网络并放行 3080；也可设置 {token} 后重启 DSH。",
  "settings.zerotier.centralError.unauthorized": "API token 无效或无权限",
  "settings.zerotier.centralError.http": "HTTP {status}",
  "settings.zerotier.centralError.timeout": "请求超时",
  "settings.zerotier.centralError.networkError": "网络错误",
  "settings.zerotier.centralError.invalidJson": "返回数据无效",
  "settings.zerotier.centralError.autoDisabled": "自动发现已关闭",
  "settings.zerotier.centralError.unknown": "未知错误",

  "settings.error.cliNotFound": "未找到 Tailscale CLI",
  "settings.error.cliUnavailable": "无法使用 Tailscale CLI",
  "settings.error.serveUnavailable": "无法读取 Serve 状态",
  "settings.error.invalidStatusJson": "Tailscale 状态输出不是有效的 JSON",
  "settings.error.emptyStatus": "Tailscale 状态输出为空",
  "settings.error.invalidJson": "输出不是有效的 JSON",
  "settings.error.invalidHostname": "Serve 配置的主机名无效",
  "settings.error.cliError": "tailscale 命令执行失败",
  "settings.error.serveCliError": "tailscale serve 命令执行失败",
  "settings.error.timeout": "tailscale 命令执行超时",
  "settings.error.permissionDenied": "没有权限执行 tailscale 命令",
  "settings.error.notFound": "未找到 tailscale 命令",
  "settings.error.outputTooLarge": "tailscale 输出过大",
  "settings.error.internal": "收集网络状态时发生内部错误",

  "settings.settings.title": "设置",
  "settings.settings.intro": "这些设置保存在 DSH 的插件配置中，保存后由插件刷新状态确认生效。Serve、Tailscale 登录与 ZeroTier 网络仍需手动管理。",
  "settings.form.loading": "正在载入配置…",
  "settings.form.unavailableTitle": "暂时无法编辑设置",
  "settings.form.unavailableHint": "需要先成功读取一次本机状态，然后重试；已有配置不会受到影响。",
  "settings.section.connection": "连接与发现",
  "settings.autoDiscover.label": "自动发现设备",
  "settings.autoDiscover.hint": "通过 Tailscale、ZeroTier 网段探测（3080）和可选的 ZeroTier Central 列出可用设备。",
  "settings.confirmBeforeOpen.label": "打开远端前确认",
  "settings.confirmBeforeOpen.hint": "点击远端时先显示风险确认；关闭后会直接尝试打开远端 DSH。",
  "settings.showOffline.label": "显示离线主机",
  "settings.showOffline.hint": "离线设备仍保留在列表中，但不能打开；关闭后列表只显示在线设备。",
  "settings.section.network": "端口与刷新",
  "settings.servePort.label": "Serve 端口",
  "settings.servePort.hint": "本机 Serve 使用的 HTTPS 端口，需与 tailscale serve --https 保持一致；默认 8443。",
  "settings.servePort.invalid": "请输入 1–65535 之间的整数。",
  "settings.refreshSeconds.label": "刷新间隔（秒）",
  "settings.refreshSeconds.hint": "自动刷新状态与主机列表的间隔，范围 5–300 秒。",
  "settings.refreshSeconds.invalid": "请输入 5–300 之间的整数。",
  "settings.section.manual": "手动主机",
  "settings.manualHosts.label": "手动主机（高级回退）",
  "settings.manualHosts.hint": "每行一个：名称 = URL。以 # 开头的行会被忽略，最多 20 个。",
  "settings.manualHosts.warning": "用于手动添加可信地址（例如 ZeroTier 的 http://<ZeroTier IP>:3080/ 或非 Tailscale 的 HTTPS 地址）；不要粘贴带 token 的链接。",
  "settings.manualHosts.placeholder": "家里的 NAS = https://nas.example.com:8443/\n办公室 Mac = https://mac.tailnet-xxxx.ts.net:8443/\nZeroTier 工作站 = http://10.147.20.5:3080/",
  "settings.manualHosts.errFormat": "第 {line} 行：请使用「名称 = URL」的格式。",
  "settings.manualHosts.errName": "第 {line} 行：名称不能为空，且不能超过 80 个字符。",
  "settings.manualHosts.errUrl": "第 {line} 行：URL 无效，需要是 http:// 或 https:// 地址。",
  "settings.manualHosts.errCreds": "第 {line} 行：URL 不能包含用户名或密码。",
  "settings.manualHosts.errTooMany": "最多只能配置 20 个手动主机（当前 {count} 个）。",
  "settings.save": "保存",
  "settings.saving": "保存中…",
  "settings.saved": "已保存",
  "settings.noChanges": "没有需要保存的改动",
  "settings.unsaved": "有未保存的更改",
  "settings.unsavedConfirm": "有未保存的更改，确定放弃并关闭？",
  "settings.saveHint": "只提交改动过的字段。",
  "settings.saveNotAvailable": "当前环境不支持保存配置。",
  "settings.saveFailed": "保存失败：{detail}",
  "settings.saveFailedGeneric": "保存失败，请稍后重试。",
  "settings.fixErrors": "请先修正标出的问题，再保存。",

  "settings.help.title": "部署帮助",
  "settings.help.intro": "两台电脑都装好 dsh-tailnet 后，多数情况不需要手动部署：Windows + ZeroTier 会自动把本机 DSH Desktop 暴露到 ZeroTier 地址的 3080 端口，并发现同一网络里的电脑。下面是自动路径、ZeroTier 手动方式和 Tailscale 三种方式。",
  "settings.help.quick.heading": "Windows + ZeroTier：自动路径（推荐）",
  "settings.help.quick.intro": "两台电脑都加入同一 ZeroTier 网络并装好插件；激活约 2 秒后自动生效，不用开终端，也不用记命令。",
  "settings.help.quick.step1.title": "自动暴露本机 DSH Desktop",
  "settings.help.quick.step1.body": "插件在 DSH Desktop 进程内启动反向代理：把本机 ZeroTier 地址的 3080 端口转发到当前 Desktop 自己的 DSH Web（不会另起 DSH 进程），远端看到的工作区、会话与 Desktop 窗口实时一致。只在 3080 尚无监听时启动；会替换命令行带 --profile web 或 --profile dsh-tailnet-web 的监听（包括旧版遗留或手动启动的），不会结束其他监听。",
  "settings.help.quick.step2.title": "按提示放行防火墙，可选允许自动登录",
  "settings.help.quick.step2.body": "缺少 ZeroTier 网段的 3080 入站规则时，会弹说明窗：确定 → UAC 点是，只放行 ZeroTier 网段的 TCP 3080。若再允许自动登录（授权 → UAC 点是），只在 ZeroTier 地址的 3081 提供当前 Desktop Host 的启动令牌，对端扫描到后直接登录，不再出现登录/配对页。允许 = 信任同一 ZeroTier 网络里的设备（对方无需令牌即获 owner 权限）；点「取消」则回退到 DSH 登录页。",
  "settings.help.quick.step3.title": "等侧栏刷新，然后打开",
  "settings.help.quick.step3.body": "插件在 ZeroTier 适配器所在子网（最大 /24）探测 3080 上的 DSH，缓存 2 分钟；默认每 20 秒刷新一次，也可在「概览」点「刷新」。点在线主机 → 确认 → 整屏打开，点「返回本机」退出。找不到时，先确认对方也装了插件并放行 3080，或在「设置 → 手动主机」填 名称 = http://<ZeroTier IP>:3080/。",
  "settings.help.tailscale.heading": "Tailscale：手动配置 Serve",
  "settings.help.tailscale.intro": "插件不会自动配置 Tailscale Serve / Funnel，也不会替你登录 Tailscale；下面三步在目标机器和本机手动执行。",
  "settings.help.step1.title": "在目标机器启动 DSH Web",
  "settings.help.step1.body": "在要作为远端访问的那台机器上运行。把 <host> 换成该机器的 Tailscale DNS 名（例如 my-pc.tailnet-xxxx.ts.net）；如果 Serve 端口不是 8443，请同步修改 --public-url 里的端口。不要传 --host 0.0.0.0。",
  "settings.help.step2.title": "用 Tailscale Serve 暴露 HTTPS",
  "settings.help.step2.body": "仍在目标机器上运行。Serve 只在 tailnet 内提供 HTTPS，并转发到只监听回环地址的 3080 端口。本插件不会自动执行或修改 Serve 配置。",
  "settings.help.step3.title": "回到本机并刷新",
  "settings.help.step3.body": "确认两台机器都登录了同一个 Tailnet 账号，并且本机 Tailscale 已连接。刷新「概览」后，目标机器应出现在主机列表中。若没有被自动发现，可在「设置 → 手动主机」中添加名称和 https://<host>:8443/。",
  "settings.help.dsh.label": "DSH Web 命令",
  "settings.help.serve.label": "Tailscale Serve 命令",
  "settings.help.copy": "复制",
  "settings.help.copied": "已复制",
  "settings.help.copyAria": "复制：{label}",
  "settings.help.security.title": "安全注意事项",
  "settings.help.security.1": "打开远端 = 获得那台机器的 DSH owner 权限（可读写文件、执行命令）。只打开自己的可信设备；Tailscale 用 ACL、ZeroTier 用网络规则限制访问（Tailscale 新建 tailnet 默认允许网内设备互通，建议加 tag 后只放行自己的设备）。自动发现不是访问控制。",
  "settings.help.security.2": "不要启用 Tailscale Funnel，也不要把 ZeroTier 的 3080 / 3081 端口转发到局域网或公网。",
  "settings.help.security.3": "Tailscale：DSH 只监听回环地址（127.0.0.1），由 Tailscale Serve 终止 TLS 并转发。改了 Serve 端口，要同步修改 --public-url、tailscale serve --https 和「Serve 端口」设置。",
  "settings.help.security.4": "Tailscale 自动发现只覆盖当前账号下未打 tag、未共享、未过期的设备；已打 tag、共享设备或其他账号的设备请用「手动主机」。",
  "settings.help.security.5": "ZeroTier：手动部署时只绑定目标机器的 ZeroTier IP（不要 0.0.0.0），并用 ZeroTier ACL 收紧成员。ZeroTier 隧道内是 HTTP 而不是 HTTPS，请只在可信网络内使用。",
  "settings.help.security.6": "自动登录 = 信任同一 ZeroTier 网段的设备：明确授权后，才在 ZeroTier 地址的 3081 提供当前 Desktop Host 的启动令牌（默认只允许 ZeroTier 子网与回环，可用 DSH_TAILNET_AUTO_LOGIN_ALLOW 替换）。插件不把它写入日志或配置；扫描到已登录对端后，该 token 会出现在仅 owner 可读的 state 的 hosts[].remoteUrl 中；DSH_TAILNET_AUTO_LOGIN=0 可关闭。",
  "settings.help.security.7": "不要把带 token 的链接粘贴进「手动主机」，也不要截图或分享 token；token 等价于登录凭据。确认弹窗里的 token 显示为 ***。",
  "settings.help.security.8": "DSH 自身的登录认证仍然生效；?dshHostView=1、window.name、sessionStorage 只是隐藏远端 host UI 的标记，不是认证。WebView 的安全基线（独立分区、无 Node 集成、context isolation、拒绝权限请求/下载）由 DSH Desktop 桥提供。",
  "settings.help.limits.title": "说明与限制",
  "settings.help.limits.1": "整屏内嵌仅 DSH Desktop 支持；普通浏览器中会改为在新标签页打开（需允许弹窗）。",
  "settings.help.limits.2": "不自动安装或登录 Tailscale / ZeroTier，不自动配置 Tailscale Serve / Funnel，也不会自动修改对方的网络 ACL。",
  "settings.help.limits.3": "Windows + ZeroTier 的自动暴露、防火墙引导与自动登录目前只在 Windows 生效；macOS / Linux 请按手动命令部署。相关开关：DSH_TAILNET_AUTOSERVE=0、DSH_TAILNET_FIREWALL_PROMPT=0、DSH_TAILNET_AUTO_LOGIN=0、DSH_TAILNET_AUTO_LOGIN_PROMPT=0。",
  "settings.help.limits.4": "自动发现只覆盖同一 Tailscale 账号的设备，以及同一 ZeroTier 子网里 3080 上的 DSH（最大 /24）；共享设备、其他账号或其他端口请用「手动主机」。",
  "settings.help.limits.5": "ZeroTier Central 发现是可选的：设置 ZEROTIER_CENTRAL_TOKEN 并重启 DSH 后才会查询；不设置时仍会做 ZeroTier 网段探测。真实 Tailscale 账号/Serve/TLS 与 ZeroTier Central 未在本仓库真机验证。",
  "settings.help.limits.6": "远端文件读取权限由远端 DSH / OS 决定。侧栏 rail 收起时「我的 DSH」分组会隐藏，仅保留底部的设置入口。",
  "settings.help.limits.7": "依赖 DSH 的侧栏 DOM 与 Desktop 内部 WebView 桥（不是公开稳定 API）。插件会持续跟进后续 DSH 版本；DSH 升级后也请留意验证记录。",
  "settings.help.limits.8": "更多环境变量与安全边界见 README。",
  "settings.help.zerotier.heading": "ZeroTier 手动方式（非 Windows，或关闭了自动暴露）",
  "settings.help.zerotier.intro": "自动暴露、防火墙引导与自动登录只在 Windows 生效。其他系统，或想自己监听 3080 时，在目标机器和本机按下面两步操作。",
  "settings.help.zerotier.step1.title": "在目标机器上绑定 ZeroTier IP 启动 DSH Web",
  "settings.help.zerotier.step1.body": "把 <ZEROTIER-IP> 换成目标机器的 ZeroTier IP（可在它的插件概览里查看，或运行 zerotier-cli listnetworks）。只绑定这个 ZeroTier IP，不要用 0.0.0.0——DSH 会拒绝通配地址；并在 Windows 防火墙 / ZeroTier ACL 中允许 TCP 3080。想关闭 Windows 自动暴露可设 DSH_TAILNET_AUTOSERVE=0。",
  "settings.help.zerotier.command.label": "ZeroTier DSH Web 命令",
  "settings.help.zerotier.step2.title": "在本机发现或连接",
  "settings.help.zerotier.step2.body": "同一 ZeroTier 网络里 3080 上的 DSH 会被自动探测并列出（自动发现开启且未设 ZEROTIER_SCAN=0 时）。也可以在「设置 → 手动主机」填 名称 = http://<ZEROTIER-IP>:3080/。需要按成员发现其他子网时，设置环境变量 ZEROTIER_CENTRAL_TOKEN（ZeroTier Central API token）并重启 DSH。ZeroTier 下流量只走加密隧道，但不是 HTTPS，不要转发到局域网或公网。"
};

const TAILNET_SETTINGS_EN = {
  "settings.title": "My DSH settings",
  "settings.close": "Close",
  "settings.retry": "Retry",
  "settings.refresh": "Refresh",
  "settings.refreshing": "Refreshing…",
  "settings.refreshUnavailable": "Network status cannot be refreshed in this environment.",
  "settings.refreshFailed": "Refresh failed: {detail}",
  "settings.controllerUnavailable": "The settings controller is unavailable.",
  "settings.loading": "Reading network status…",
  "settings.loadError": "Could not read network status",
  "settings.loadErrorHint": "Make sure the local DSH service is still running, then try again.",
  "settings.noState": "No status data yet",
  "settings.lastRefreshed": "Last refreshed: {time}",
  "settings.neverRefreshed": "Not refreshed yet",
  "settings.staleTitle": "Refresh failed; showing the last successful data",
  "settings.tab.overview": "Overview",
  "settings.tab.settings": "Settings",
  "settings.tab.help": "Deployment help",
  "settings.tablistAria": "My DSH settings sections",
  "settings.unknown": "Unknown",

  "settings.overview.title": "Overview",
  "settings.overview.intro": "Check Tailscale / ZeroTier connectivity, this computer, and the machines whose DSH you can open.",
  "settings.backend.title": "Tailscale backend",
  "settings.backend.connected": "Connected",
  "settings.backend.notInstalled": "Tailscale not installed",
  "settings.backend.notLoggedIn": "Not signed in to Tailscale",
  "settings.backend.cliError": "Tailscale CLI error",
  "settings.backend.notRunning": "Tailscale not connected",
  "settings.backend.unknown": "Backend status unknown",
  "settings.backend.raw": "Backend state: {state}",
  "settings.backend.connectedHint": "Tailscale is running; same-account devices can be discovered automatically.",
  "settings.backend.notInstalledHint": "The tailscale command was not found. Install Tailscale and sign in, then choose Refresh; if the CLI lives elsewhere, set tailscalePath in the plugin configuration and restart.",
  "settings.backend.notLoggedInHint": "Sign in to Tailscale on this computer and make sure the tailnet is connected.",
  "settings.backend.notRunningHint": "Tailscale is installed but not connected; only this computer and manual hosts are shown.",
  "settings.backend.cliErrorHint": "The tailscale command failed. See the detail below.",
  "settings.backend.errorDetail": "Error detail: {detail}",
  "settings.backend.cliPath": "CLI path: {path}",
  "settings.backend.cliMissing": "Tailscale CLI not found",
  "settings.account.title": "Tailscale account",
  "settings.account.none": "No Tailscale account was read (you may be signed out)",
  "settings.account.tailnet": "Tailnet: {tailnet}",
  "settings.self.title": "This computer",
  "settings.self.hostName": "Host name",
  "settings.self.dnsName": "DNS name",
  "settings.self.ip": "IP address",
  "settings.self.os": "OS",
  "settings.serve.title": "Serve (remote entry to this computer)",
  "settings.serve.running": "Serve is running",
  "settings.serve.inactive": "Serve is not running",
  "settings.serve.unknown": "Serve status unknown",
  "settings.serve.runningHint": "This computer's DSH is exposed through Tailscale Serve at the address below.",
  "settings.serve.inactiveHint": "Serve has not been configured for this computer. Enable it manually with the commands in Deployment help.",
  "settings.serve.unknownHint": "Could not read tailscale serve status; auto-discovery and manual hosts are unaffected.",
  "settings.serve.url": "URL",
  "settings.serve.port": "Port: {port}",
  "settings.serve.detail": "Detail: {detail}",
  "settings.funnel.on": "Funnel enabled",
  "settings.funnel.off": "Funnel off",
  "settings.funnel.unknown": "Funnel unknown",
  "settings.funnel.warning": "Funnel exposes this computer's DSH to the public internet. This plugin neither requires nor recommends it; make sure you understand the risk.",
  "settings.hosts.title": "Hosts",
  "settings.hosts.summary": "{online} online / {total} total",
  "settings.hosts.emptyTitle": "No hosts available",
  "settings.hosts.emptyHint": "When auto-discovery is off, neither Tailscale nor ZeroTier is connected, or no devices are available, add addresses under Settings → Manual hosts as a fallback (HTTPS for Tailscale, http://<ZeroTier IP>:3080/ for ZeroTier).",
  "settings.hosts.selfTag": "This computer",
  "settings.hosts.manualTag": "Manual",
  "settings.hosts.online": "Online",
  "settings.hosts.offline": "Offline",
  "settings.hosts.noName": "Unnamed host",
  "settings.hosts.zerotierTag": "ZeroTier",

  "settings.notice.cliMissing": "Tailscale CLI was not found. Only this computer and manual hosts are shown.",
  "settings.notice.statusUnreadable": "Tailscale status could not be read. Only this computer and manual hosts are shown.",
  "settings.notice.notLoggedIn": "Tailscale is not logged in. Sign in to see other devices.",
  "settings.notice.notRunning": "Tailscale is not running (state: {state}). Only this computer and manual hosts are shown.",
  "settings.notice.tagged": "Automatic discovery is off because this device is tagged. Only this computer and manual hosts are shown.",
  "settings.notice.noUserId": "Automatic discovery is off because Tailscale did not report a user ID for this computer. Only this computer and manual hosts are shown.",
  "settings.notice.noSelf": "Tailscale reported Running but did not include this computer; automatic discovery is off.",
  "settings.notice.truncated": "Showing the first {shown} hosts ({total} available).",
  "settings.notice.collectFailed": "Tailnet state could not be collected because of an unexpected error.",
  "settings.notice.zerotierNotConnected": "ZeroTier is installed but no joined network is connected. Only this computer and manual hosts are shown.",
  "settings.notice.zerotierCentralFailed": "ZeroTier Central discovery failed ({error}). ZeroTier network members are not listed; manual hosts still work.",
  "settings.notice.ignoredTooMany": "Ignored manual host #{index}: at most {max} manual hosts are supported.",
  "settings.notice.ignoredShape": "Ignored manual host #{index}: entry must be an object with name and url.",
  "settings.notice.ignoredName": "Ignored manual host #{index}: name must be at most {max} characters.",
  "settings.notice.ignoredUrlString": "Ignored manual host #{index}: url must be a string.",
  "settings.notice.ignoredUrlEmpty": "Ignored manual host #{index}: url must not be empty.",
  "settings.notice.ignoredUrlControl": "Ignored manual host #{index}: url must not contain control characters.",
  "settings.notice.ignoredUrlInvalid": "Ignored manual host #{index}: url must be a valid http(s) URL.",
  "settings.notice.ignoredUrlScheme": "Ignored manual host #{index}: url must use http or https.",
  "settings.notice.ignoredUrlCreds": "Ignored manual host #{index}: url must not contain a username or password.",
  "settings.notice.ignoredUrlHost": "Ignored manual host #{index}: url must include a host.",
  "settings.notice.ignoredUrlNormalize": "Ignored manual host #{index}: url could not be normalized.",
  "settings.notice.ignoredUrlParse": "Ignored manual host #{index}: url could not be parsed.",

  "settings.zerotier.title": "ZeroTier",
  "settings.zerotier.connected": "ZeroTier connected",
  "settings.zerotier.notConnected": "ZeroTier not connected",
  "settings.zerotier.notInstalled": "ZeroTier not detected",
  "settings.zerotier.disconnected": "disconnected",
  "settings.zerotier.hintUseIp": "This computer's ZeroTier IP can be used in another device's manual host as {url}.",
  "settings.zerotier.hintNoNetworks": "ZeroTier is installed but no network has been joined. Join a network, then choose Refresh.",
  "settings.zerotier.hintNotInstalled": "No ZeroTier network interface was detected; manual hosts still work.",
  "settings.zerotier.hintNotConnected": "ZeroTier is installed but not connected; make sure the ZeroTier service is running and at least one network is connected, then choose Refresh.",
  "settings.zerotier.discovery.found": "Central discovery: {count} found",
  "settings.zerotier.discovery.off": "Automatic discovery is off",
    "settings.zerotier.discovery.failed": "Central discovery failed: {error}",
    "settings.zerotier.discovery.notConfigured": "ZeroTier subnet probing is off. Check that Auto-discover devices is on and ZEROTIER_SCAN is not set to 0, or set {token} and restart DSH; you can also add a manual host using the ZeroTier IP on port 3080.",
    "settings.zerotier.discovery.scanFound": "ZeroTier network discovery: {count} computer(s) running DSH Web found (port 3080).",
    "settings.zerotier.discovery.scanEmpty": "Scanned the ZeroTier subnet on port 3080 but found no other computer running DSH. Make sure the other computer installed the plugin, joined the same network and allows port 3080; or set {token} and restart DSH.",
  "settings.zerotier.centralError.unauthorized": "invalid API token or insufficient permissions",
  "settings.zerotier.centralError.http": "HTTP {status}",
  "settings.zerotier.centralError.timeout": "request timed out",
  "settings.zerotier.centralError.networkError": "network error",
  "settings.zerotier.centralError.invalidJson": "invalid response data",
  "settings.zerotier.centralError.autoDisabled": "automatic discovery is off",
  "settings.zerotier.centralError.unknown": "unknown error",

  "settings.error.cliNotFound": "Tailscale CLI not found",
  "settings.error.cliUnavailable": "Tailscale CLI is unavailable",
  "settings.error.serveUnavailable": "Could not read Serve status",
  "settings.error.invalidStatusJson": "Tailscale status output is not valid JSON",
  "settings.error.emptyStatus": "Tailscale status output was empty",
  "settings.error.invalidJson": "Output is not valid JSON",
  "settings.error.invalidHostname": "Serve is configured with an invalid hostname",
  "settings.error.cliError": "The tailscale command failed",
  "settings.error.serveCliError": "The tailscale serve command failed",
  "settings.error.timeout": "The tailscale command timed out",
  "settings.error.permissionDenied": "Permission denied while running the tailscale command",
  "settings.error.notFound": "The tailscale command was not found",
  "settings.error.outputTooLarge": "Tailscale output was too large",
  "settings.error.internal": "Internal error while collecting network state",

  "settings.settings.title": "Settings",
  "settings.settings.intro": "These values are stored in the DSH plugin configuration; after saving, the plugin refreshes status to confirm them. Serve, Tailscale sign-in and ZeroTier networks are still managed manually.",
  "settings.form.loading": "Loading configuration…",
  "settings.form.unavailableTitle": "Settings are unavailable right now",
  "settings.form.unavailableHint": "Load the local status successfully first, then try again. Your existing configuration is not affected.",
  "settings.section.connection": "Connection & discovery",
  "settings.autoDiscover.label": "Auto-discover devices",
  "settings.autoDiscover.hint": "List devices through Tailscale, ZeroTier subnet probing (port 3080), and optional ZeroTier Central.",
  "settings.confirmBeforeOpen.label": "Confirm before opening a remote",
  "settings.confirmBeforeOpen.hint": "Show a risk confirmation when a remote is clicked; when off, remote DSH opens more directly.",
  "settings.showOffline.label": "Show offline hosts",
  "settings.showOffline.hint": "Keep offline devices in the list even though they cannot be opened; when off, only online devices are shown.",
  "settings.section.network": "Ports & refresh",
  "settings.servePort.label": "Serve port",
  "settings.servePort.hint": "HTTPS port used by Serve on this computer. It must match tailscale serve --https; default 8443.",
  "settings.servePort.invalid": "Enter a whole number between 1 and 65535.",
  "settings.refreshSeconds.label": "Refresh interval (seconds)",
  "settings.refreshSeconds.hint": "How often status and hosts refresh automatically; 5–300 seconds.",
  "settings.refreshSeconds.invalid": "Enter a whole number between 5 and 300.",
  "settings.section.manual": "Manual hosts",
  "settings.manualHosts.label": "Manual hosts (advanced fallback)",
  "settings.manualHosts.hint": "One per line: Name = URL. Lines starting with # are ignored; up to 20 entries.",
  "settings.manualHosts.warning": "For manually added trusted addresses (for example ZeroTier's http://<ZeroTier IP>:3080/ or non-Tailscale HTTPS addresses); do not paste links that contain tokens.",
  "settings.manualHosts.placeholder": "Home NAS = https://nas.example.com:8443/\nWork Mac = https://mac.tailnet-xxxx.ts.net:8443/\nZeroTier workstation = http://10.147.20.5:3080/",
  "settings.manualHosts.errFormat": "Line {line}: use the format “Name = URL”.",
  "settings.manualHosts.errName": "Line {line}: the name must not be empty and must be at most 80 characters.",
  "settings.manualHosts.errUrl": "Line {line}: invalid URL; use an http:// or https:// address.",
  "settings.manualHosts.errCreds": "Line {line}: the URL must not contain a username or password.",
  "settings.manualHosts.errTooMany": "At most 20 manual hosts are allowed (currently {count}).",
  "settings.save": "Save",
  "settings.saving": "Saving…",
  "settings.saved": "Saved",
  "settings.noChanges": "No changes to save",
  "settings.unsaved": "Unsaved changes",
  "settings.unsavedConfirm": "You have unsaved changes. Discard them and close?",
  "settings.saveHint": "Only changed fields are submitted.",
  "settings.saveNotAvailable": "Saving configuration is not available in this environment.",
  "settings.saveFailed": "Save failed: {detail}",
  "settings.saveFailedGeneric": "Save failed. Try again later.",
  "settings.fixErrors": "Fix the highlighted issues before saving.",

  "settings.help.title": "Deployment help",
  "settings.help.intro": "Once dsh-tailnet is installed on both computers, most setups need no manual deployment: on Windows + ZeroTier the plugin exposes this DSH Desktop on port 3080 of its ZeroTier address and discovers other computers on the same network. Below are the automatic path, the manual ZeroTier path, and Tailscale.",
  "settings.help.quick.heading": "Windows + ZeroTier: automatic path (recommended)",
  "settings.help.quick.intro": "Both computers join the same ZeroTier network and install the plugin. It takes effect about 2 seconds after activation — no terminal and no commands to remember.",
  "settings.help.quick.step1.title": "Expose this DSH Desktop automatically",
  "settings.help.quick.step1.body": "Inside the DSH Desktop process the plugin starts a reverse proxy from this computer's ZeroTier address on port 3080 to the current Desktop's own DSH Web (no second DSH process). Workspaces and sessions match the Desktop window live. It starts only when nothing listens on 3080; it replaces listeners whose command line uses --profile web or --profile dsh-tailnet-web (including older leftover or manually started ones), and does not stop other listeners.",
  "settings.help.quick.step2.title": "Allow the firewall prompt, optionally enable auto-login",
  "settings.help.quick.step2.body": "When the ZeroTier subnet's inbound rule for 3080 is missing, a dialog appears: OK → Yes in UAC allows only the ZeroTier subnet's TCP 3080. If you also allow auto-login (consent → Yes in UAC), port 3081 on the ZeroTier address serves only this Desktop Host's launch token, so peers that find it sign in directly without the login/pairing page. Allowing this trusts devices on that ZeroTier network (they gain owner access without a token); choose Cancel to fall back to DSH's own login page.",
  "settings.help.quick.step3.title": "Wait for the sidebar to refresh, then open",
  "settings.help.quick.step3.body": "The plugin probes port 3080 for DSH inside the ZeroTier adapter's subnet (up to /24) and caches results for 2 minutes; by default it refreshes every 20 seconds, or press Refresh in Overview. Click an online host → confirm → open full-screen; use Back to this computer to leave. If nothing appears, confirm the other computer installed the plugin and allows 3080, or add Name = http://<ZeroTier IP>:3080/ under Settings → Manual hosts.",
  "settings.help.tailscale.heading": "Tailscale: configure Serve manually",
  "settings.help.tailscale.intro": "The plugin never configures Tailscale Serve or Funnel itself, and never signs in to Tailscale for you; run the three steps below on the target computer and this computer.",
  "settings.help.step1.title": "Start DSH Web on the target machine",
  "settings.help.step1.body": "Run this on the machine you want to reach as a remote. Replace <host> with that machine's Tailscale DNS name (for example my-pc.tailnet-xxxx.ts.net); if the Serve port is not 8443, change the port in --public-url too. Do not pass --host 0.0.0.0.",
  "settings.help.step2.title": "Expose HTTPS with Tailscale Serve",
  "settings.help.step2.body": "Run this on the target machine as well. Serve provides HTTPS inside the tailnet and forwards to port 3080 on loopback. This plugin never runs or edits Serve for you.",
  "settings.help.step3.title": "Back on this computer, refresh",
  "settings.help.step3.body": "Make sure both machines are signed in to the same Tailnet account and Tailscale is connected here. Refresh Overview and the target machine should appear in the host list. If it is not discovered automatically, add its name and https://<host>:8443/ under Settings → Manual hosts.",
  "settings.help.dsh.label": "DSH Web command",
  "settings.help.serve.label": "Tailscale Serve command",
  "settings.help.copy": "Copy",
  "settings.help.copied": "Copied",
  "settings.help.copyAria": "Copy: {label}",
  "settings.help.security.title": "Security notes",
  "settings.help.security.1": "Opening a remote grants that machine's DSH owner permissions — file access and command execution. Open only trusted computers of your own; restrict access with Tailscale ACLs or ZeroTier network rules (a new Tailscale tailnet allows all devices to reach each other by default — add a tag to DSH devices and allow only your own). Auto-discovery is not access control.",
  "settings.help.security.2": "Do not enable Tailscale Funnel, and do not port-forward ZeroTier's 3080 / 3081 to the LAN or the public internet.",
  "settings.help.security.3": "Tailscale: DSH listens on loopback only (127.0.0.1); Tailscale Serve terminates TLS and forwards to it. If you change the Serve port, update --public-url, tailscale serve --https and the Serve port setting together.",
  "settings.help.security.4": "Tailscale auto-discovery covers only untagged, unshared, unexpired devices on the current account. Use Manual hosts for tagged devices, shared devices or other accounts.",
  "settings.help.security.5": "ZeroTier: in the manual path bind only the target's ZeroTier IP (never 0.0.0.0) and restrict members with ZeroTier ACLs. Inside the ZeroTier tunnel it is HTTP, not HTTPS — use it only on a trusted network.",
  "settings.help.security.6": "Auto-login = trusting devices on the same ZeroTier subnet: only after explicit consent does port 3081 on the ZeroTier address serve this Desktop Host's launch token (by default only the ZeroTier subnet and loopback; override with DSH_TAILNET_AUTO_LOGIN_ALLOW). The plugin does not write the token to logs or configuration; after scanning a signed-in peer, that peer's token appears in the owner-only state at hosts[].remoteUrl. Set DSH_TAILNET_AUTO_LOGIN=0 to disable.",
  "settings.help.security.7": "Never paste links containing a token into Manual hosts, and do not screenshot or share tokens; a token is a sign-in credential. The confirmation dialog shows tokens as ***.",
  "settings.help.security.8": "DSH's own sign-in still applies; ?dshHostView=1, window.name and sessionStorage only hide the remote host UI and are not authentication. The WebView security baseline (separate partition, no Node integration, context isolation, denied permission requests/downloads) comes from the DSH Desktop bridge.",
  "settings.help.limits.title": "Notes and limits",
  "settings.help.limits.1": "The full-screen embedded view requires DSH Desktop; in a normal browser the remote opens in a new tab instead (allow pop-ups).",
  "settings.help.limits.2": "Tailscale / ZeroTier are not installed or signed in for you, Tailscale Serve / Funnel is not configured for you, and network ACLs are never changed automatically.",
  "settings.help.limits.3": "Windows + ZeroTier auto-expose, firewall onboarding and auto-login currently work on Windows only; on macOS / Linux follow the manual commands above. Switches: DSH_TAILNET_AUTOSERVE=0, DSH_TAILNET_FIREWALL_PROMPT=0, DSH_TAILNET_AUTO_LOGIN=0, DSH_TAILNET_AUTO_LOGIN_PROMPT=0.",
  "settings.help.limits.4": "Auto-discovery covers only devices on the current Tailscale account, and DSH on port 3080 inside the same ZeroTier subnet (up to /24); use Manual hosts for shared devices, other accounts, or other ports.",
  "settings.help.limits.5": "ZeroTier Central discovery is optional: it queries only after ZEROTIER_CENTRAL_TOKEN is set and DSH is restarted; without it, ZeroTier subnet probing still runs. A real Tailscale account / Serve / TLS and ZeroTier Central have not been verified on real hardware in this repository.",
  "settings.help.limits.6": "Remote file read permissions are decided by the remote DSH / OS. The My DSH group is hidden when the sidebar rail is collapsed; the bottom settings entry remains.",
  "settings.help.limits.7": "Relies on DSH's sidebar DOM and the Desktop internal WebView bridge (not stable public APIs). The plugin keeps following newer DSH versions; check the verification notes after DSH upgrades.",
  "settings.help.limits.8": "See README for more environment variables and security boundaries.",
  "settings.help.zerotier.heading": "ZeroTier: manual path (non-Windows, or auto-expose turned off)",
  "settings.help.zerotier.intro": "Auto-expose, the firewall prompt and auto-login currently work on Windows only. On other systems, or if you want to listen on 3080 yourself, follow these two steps on the target computer and this computer.",
  "settings.help.zerotier.step1.title": "Start DSH Web bound to the ZeroTier IP on the target",
  "settings.help.zerotier.step1.body": "Replace <ZEROTIER-IP> with the target's ZeroTier IP (shown in its plugin overview, or run zerotier-cli listnetworks). Bind only that ZeroTier IP — never 0.0.0.0, because DSH rejects wildcard addresses — and allow TCP 3080 in Windows Firewall / ZeroTier ACLs. Set DSH_TAILNET_AUTOSERVE=0 to turn off automatic exposure on Windows.",
  "settings.help.zerotier.command.label": "ZeroTier DSH Web command",
  "settings.help.zerotier.step2.title": "Discover or connect from this computer",
  "settings.help.zerotier.step2.body": "DSH on port 3080 within the same ZeroTier network is probed and listed automatically (when auto-discovery is on and ZEROTIER_SCAN is not 0). You can also add Name = http://<ZEROTIER-IP>:3080/ under Settings → Manual hosts. To discover members on other subnets, set the ZEROTIER_CENTRAL_TOKEN environment variable (a ZeroTier Central API token) and restart DSH. ZeroTier traffic stays inside its encrypted tunnel but is not HTTPS; never forward it to the LAN or the public internet."
};

/* When the concatenated bundle already provides the shared dictionaries, add
 * any missing settings.* keys in place so controller.t() also resolves them.
 * Existing keys from i18n.js always win. */
(function tailnetSettingsMergeDictionaries() {
  try {
    if (typeof TAILNET_ZH === 'object' && TAILNET_ZH) {
      for (const key of Object.keys(TAILNET_SETTINGS_ZH)) {
        if (!Object.prototype.hasOwnProperty.call(TAILNET_ZH, key)) TAILNET_ZH[key] = TAILNET_SETTINGS_ZH[key];
      }
    }
    if (typeof TAILNET_EN === 'object' && TAILNET_EN) {
      for (const key of Object.keys(TAILNET_SETTINGS_EN)) {
        if (!Object.prototype.hasOwnProperty.call(TAILNET_EN, key)) TAILNET_EN[key] = TAILNET_SETTINGS_EN[key];
      }
    }
  } catch (_) { /* standalone / tests without i18n.js */ }
})();

function tailnetSettingsFormat(text, vars) {
  let out = typeof text === 'string' ? text : String(text == null ? '' : text);
  if (vars && typeof vars === 'object') {
    for (const name of Object.keys(vars)) {
      out = out.split('{' + name + '}').join(String(vars[name]));
    }
  }
  return out;
}

/* Wrap literal code snippets (env names, URLs, CLI names) inside an already
 * formatted sentence in <code> elements. Returns a plain string when there is
 * nothing to highlight so callers can pass the result straight to React. */
function tailnetSettingsInlineCode(h, text, snippets) {
  const source = typeof text === 'string' ? text : String(text == null ? '' : text);
  const codes = (Array.isArray(snippets) ? snippets : []).filter(function (item) {
    return typeof item === 'string' && item.length > 0;
  });
  if (!h || !source || !codes.length) return source;
  const escaped = codes.map(function (item) { return item.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); });
  const parts = source.split(new RegExp('(' + escaped.join('|') + ')'));
  const nodes = [];
  for (let i = 0; i < parts.length; i++) {
    if (!parts[i]) continue;
    if (i % 2 === 1) nodes.push(h('code', { key: 'inline-code-' + i, className: 'tn-inlineCode' }, parts[i]));
    else nodes.push(parts[i]);
  }
  return nodes;
}

const TAILNET_SETTINGS_DSH_COMMAND = 'dsh --profile web --no-open --port 3080 --public-url https://<host>:8443/ --trusted-host <host>';
const TAILNET_SETTINGS_SERVE_COMMAND = 'tailscale serve --bg --https=8443 http://127.0.0.1:3080';
const TAILNET_SETTINGS_ZEROTIER_COMMAND = 'dsh --profile web --no-open --host <ZEROTIER-IP> --port 3080 --public-url http://<ZEROTIER-IP>:3080/ --trusted-host <ZEROTIER-IP>';
const TAILNET_SETTINGS_ZEROTIER_COPY_KEY = 'zerotier';

const TAILNET_SETTINGS_ICON_PATHS = {
  gauge: '<path d="M2.2 11.5a5.9 5.9 0 1 1 11.6 0"/><path d="m8 9.4 2.5-3.1"/><circle cx="8" cy="9.6" r="1.15"/><path d="M2.7 13.6h10.6"/>',
  sliders: '<path d="M2 4h7.4M12.4 4H14M2 8h2.2M7.2 8H14M2 12h7.2M12.2 12H14"/><circle cx="10.9" cy="4" r="1.5"/><circle cx="5.6" cy="8" r="1.6"/><circle cx="10.7" cy="12" r="1.5"/>',
  book: '<path d="M2.3 3.1c2-.6 3.9-.3 5.7.8 1.8-1.1 3.7-1.4 5.7-.8v9c-2-.5-3.9-.2-5.7.9-1.8-1.1-3.7-1.4-5.7-.9v-9Z"/><path d="M8 3.9v9"/>',
  close: '<path d="m4.1 4.1 7.8 7.8M11.9 4.1l-7.8 7.8"/>',
  refresh: '<path d="M13.2 6.2A5.55 5.55 0 1 0 13 10"/><path d="M13.2 2.6v3.8H9.5"/>',
  check: '<path d="m3 8.4 3.1 3.1L13 4.6"/>',
  copy: '<rect x="5.4" y="5.4" width="7.8" height="7.8" rx="1.6"/><path d="M10.6 5.4V4.5a1.7 1.7 0 0 0-1.7-1.7H4.7A1.7 1.7 0 0 0 3 4.5v4.2a1.7 1.7 0 0 0 1.7 1.7h.9"/>',
  alert: '<path d="M8 2.2 14.1 13.1H1.9L8 2.2Z"/><path d="M8 6.1v3.3M8 11.3v.1"/>',
  info: '<circle cx="8" cy="8" r="5.7"/><path d="M8 7.3v3.5M8 5v.1"/>',
  server: '<rect x="3.1" y="2.4" width="9.8" height="11.2" rx="1.7"/><path d="M5.6 5.9h2M10.2 5.9h.2M5.6 8.7h2M10.2 8.7h.2M5.6 11.5h2M10.2 11.5h.2"/>',
  laptop: '<rect x="2.6" y="3.1" width="10.8" height="7.6" rx="1.5"/><path d="M1.4 12.9h13.2M6.3 12.9h3.4"/>',
  network: '<circle cx="3.6" cy="8" r="1.7"/><circle cx="12.1" cy="3.7" r="1.7"/><circle cx="12.1" cy="12.3" r="1.7"/><path d="m5.1 7.2 5.4-2.7M5.1 8.8l5.4 2.7"/>',
  shield: '<path d="M8 2.1 13 3.9v4c0 2.8-2 4.8-5 5.7-3-.9-5-2.9-5-5.7v-4l5-1.8Z"/><path d="m5.9 7.9 1.5 1.4 2.8-2.9"/>',
  terminal: '<rect x="2" y="3" width="12" height="10" rx="2"/><path d="m5 6.4 2.1 1.8L5 10M8.8 10h2.3"/>',
  user: '<circle cx="8" cy="5.3" r="2.4"/><path d="M3.6 13.1c.5-2.3 2.2-3.6 4.4-3.6s3.9 1.3 4.4 3.6"/>'
};

const TAILNET_SETTINGS_CSS = `
.dsh-tailnet-settings {
  position: fixed;
  inset: 0;
  z-index: 1200;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: var(--dsw-alias-bg-mask-1, rgba(0, 0, 0, 0.32));
  -webkit-backdrop-filter: var(--dsw-mask-blur, none);
  backdrop-filter: var(--dsw-mask-blur, none);
  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", Helvetica, Arial, sans-serif);
  font-size: 13px;
  line-height: 1.5;
  color: var(--dsw-alias-label-primary, CanvasText);
  text-align: left;
  animation: dshTailnetSettingsFade 160ms ease-out;
}
.dsh-tailnet-settings *,
.dsh-tailnet-settings *::before,
.dsh-tailnet-settings *::after { box-sizing: border-box; }
.dsh-tailnet-settings button,
.dsh-tailnet-settings input,
.dsh-tailnet-settings textarea { font-family: inherit; }
.dsh-tailnet-settings .tn-icon { display: block; flex: none; }
.dsh-tailnet-settings .tn-panel {
  position: relative;
  display: grid;
  grid-template-columns: 184px minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr);
  grid-template-areas: "header header" "nav content";
  width: 720px;
  max-width: calc(100vw - 48px);
  height: 560px;
  max-height: calc(100vh - 48px);
  overflow: hidden;
  border-radius: var(--dsw-radius-panel, 24px);
  background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base, Canvas));
  color: var(--dsw-alias-label-primary, CanvasText);
  box-shadow: var(--dsw-elevation-prominent, 0 12px 40px rgba(0, 0, 0, 0.18));
  --dsh-scrollbar-thumb: var(--dsw-alias-scrollbar-bg-l2);
  --dsh-scrollbar-thumb-hover: var(--dsw-alias-scrollbar-hover-l2);
  animation: dshTailnetPanelIn 180ms cubic-bezier(0.2, 0.8, 0.2, 1);
  outline: none;
}
.dsh-tailnet-settings .tn-header {
  grid-area: header;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  padding: 22px 16px 10px 24px;
}
.dsh-tailnet-settings .tn-headingWrap { display: flex; align-items: center; gap: 10px; min-width: 0; }
.dsh-tailnet-settings .tn-brandMark {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 9px;
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06));
  color: var(--dsw-alias-label-secondary, GrayText);
}
.dsh-tailnet-settings .tn-title {
  margin: 0;
  font-size: 16px;
  line-height: 24px;
  font-weight: 500;
  letter-spacing: 0;
  color: var(--dsw-alias-label-primary, CanvasText);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.dsh-tailnet-settings .tn-iconBtn {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: none;
  border-radius: var(--dsw-radius-sm, 8px);
  background: transparent;
  color: var(--dsw-alias-label-secondary, GrayText);
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease;
}
.dsh-tailnet-settings .tn-iconBtn:active { background: var(--dsw-alias-interactive-bg-active, rgba(38, 49, 72, 0.1)); }
.dsh-tailnet-settings .tn-nav {
  grid-area: nav;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  padding: 10px 8px 16px 16px;
  overflow: hidden;
}
.dsh-tailnet-settings .tn-navList { display: flex; flex-direction: column; gap: 4px; min-height: 0; overflow-y: auto; }
.dsh-tailnet-settings .tn-navItem {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 38px;
  padding: 0 12px;
  border: none;
  border-radius: var(--dsw-radius-md, 12px);
  background: transparent;
  color: var(--dsw-alias-label-secondary, CanvasText);
  font-size: 13.5px;
  font-weight: 400;
  line-height: 20px;
  text-align: left;
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease;
}
.dsh-tailnet-settings .tn-navItem:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06)); color: var(--dsw-alias-label-primary, CanvasText); }
.dsh-tailnet-settings .tn-navItem.is-active {
  background: var(--dsw-specific-sidebar-nav-item-active, var(--dsw-alias-interactive-bg-active, rgba(38, 49, 72, 0.1)));
  color: var(--dsw-alias-label-primary, CanvasText);
  font-weight: 500;
}
.dsh-tailnet-settings .tn-navIcon { flex: none; display: inline-flex; align-items: center; justify-content: center; }
.dsh-tailnet-settings .tn-navLabel { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.dsh-tailnet-settings .tn-content {
  grid-area: content;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  padding: 8px 24px 20px 8px;
}
.dsh-tailnet-settings .tn-content--form { display: flex; flex-direction: column; overflow: hidden; padding: 0; }
.dsh-tailnet-settings .tn-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 8px 24px 18px 8px;
}
.dsh-tailnet-settings .tn-content::-webkit-scrollbar,
.dsh-tailnet-settings .tn-scroll::-webkit-scrollbar { width: 10px; height: 10px; }
.dsh-tailnet-settings .tn-content::-webkit-scrollbar-track,
.dsh-tailnet-settings .tn-scroll::-webkit-scrollbar-track { background: transparent; }
.dsh-tailnet-settings .tn-content::-webkit-scrollbar-thumb,
.dsh-tailnet-settings .tn-scroll::-webkit-scrollbar-thumb {
  background: var(--dsw-alias-scrollbar-bg-l2, var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.16)));
  border: 3px solid transparent;
  border-radius: 999px;
  background-clip: padding-box;
}
.dsh-tailnet-settings .tn-content::-webkit-scrollbar-thumb:hover,
.dsh-tailnet-settings .tn-scroll::-webkit-scrollbar-thumb:hover {
  background: var(--dsw-alias-scrollbar-hover-l2, var(--dsw-alias-border-l4, rgba(0, 0, 0, 0.24)));
  border: 3px solid transparent;
  background-clip: padding-box;
}
.dsh-tailnet-settings .tn-pageHead {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin: 0 0 10px;
}
.dsh-tailnet-settings .tn-pageHeadText { min-width: 0; }
.dsh-tailnet-settings .tn-pageTitle { margin: 0; font-size: 18px; line-height: 26px; font-weight: 600; color: var(--dsw-alias-label-primary, CanvasText); }
.dsh-tailnet-settings .tn-pageIntro { margin: 4px 0 0; font-size: 12.5px; line-height: 1.65; color: var(--dsw-alias-label-secondary, #5b6270); }
.dsh-tailnet-settings .tn-pageMeta { margin: 4px 0 0; font-size: 11.5px; line-height: 1.5; color: var(--dsw-alias-label-tertiary, GrayText); font-variant-numeric: tabular-nums; }
.dsh-tailnet-settings .tn-pageActions { flex: none; display: flex; align-items: center; gap: 8px; padding-top: 1px; }

.dsh-tailnet-settings .tn-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 32px;
  padding: 0 13px;
  border: 1px solid transparent;
  border-radius: var(--dsw-radius-md, 12px);
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease, opacity 120ms ease;
}
.dsh-tailnet-settings .tn-btn:disabled { opacity: 0.5; cursor: default; }
.dsh-tailnet-settings .tn-btn--secondary {
  height: 30px;
  padding: 0 10px;
  border-color: var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  background: transparent;
  color: var(--dsw-alias-label-secondary, CanvasText);
  font-weight: 400;
}
.dsh-tailnet-settings .tn-btn--secondary:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06)); color: var(--dsw-alias-label-primary, CanvasText); }
.dsh-tailnet-settings .tn-btn--primary {
  background: var(--dsw-alias-button-primary-fill, var(--dsw-alias-label-primary, #1f1f1f));
  color: var(--dsw-alias-label-primary-foreground, #ffffff);
  border-color: transparent;
}
.dsh-tailnet-settings .tn-btn--primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover, #43454a); }
.dsh-tailnet-settings .tn-linkBtn {
  display: inline-flex;
  align-items: center;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--dsw-alias-label-primary, CanvasText);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.5;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
}
.dsh-tailnet-settings .tn-linkBtn:disabled { opacity: 0.5; cursor: default; }
.dsh-tailnet-settings .tn-spinner {
  display: inline-block;
  width: 13px;
  height: 13px;
  flex: none;
  border-radius: 50%;
  border: 1.6px solid currentColor;
  border-right-color: transparent;
  opacity: 0.85;
  animation: dshTailnetSpin 800ms linear infinite;
}
.dsh-tailnet-settings .tn-spinner--lg { width: 20px; height: 20px; border-width: 2px; }
.dsh-tailnet-settings .tn-spinner--btn { border-color: var(--dsw-alias-label-primary-foreground, #ffffff); border-right-color: transparent; opacity: 0.8; }
.dsh-tailnet-settings button:focus-visible,
.dsh-tailnet-settings .tn-linkBtn:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #2d6fa8));
  outline-offset: 2px;
}
.dsh-tailnet-settings .tn-content:focus-visible,
.dsh-tailnet-settings .tn-code:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #2d6fa8));
  outline-offset: -2px;
}

.dsh-tailnet-settings .tn-banner {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 0 0 10px;
  padding: 9px 11px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  border-radius: var(--dsw-radius-md, 12px);
  font-size: 12px;
  line-height: 1.6;
  color: var(--dsw-alias-label-primary, CanvasText);
  background: var(--dsw-alias-bg-layer-1, var(--dsw-alias-bg-base, Canvas));
}
.dsh-tailnet-settings .tn-banner--info { border-left: 3px solid var(--dsw-alias-state-business-primary, #4d93f8); }
.dsh-tailnet-settings .tn-banner--warn {
  background: var(--dsw-alias-state-warn-tertiary, rgba(245, 158, 11, 0.12));
  border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 32%, var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1)));
  border-left: 3px solid var(--dsw-alias-state-warn-primary, #f59e0b);
}
.dsh-tailnet-settings .tn-banner--error {
  background: var(--dsw-alias-state-error-tertiary, rgba(239, 68, 68, 0.08));
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ef4444) 32%, var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1)));
  border-left: 3px solid var(--dsw-alias-state-error-primary, #ef4444);
}
.dsh-tailnet-settings .tn-bannerIcon { flex: none; display: inline-flex; margin-top: 1px; color: var(--dsw-alias-label-secondary, GrayText); }
.dsh-tailnet-settings .tn-banner--warn .tn-bannerIcon { color: var(--dsw-alias-state-warn-label, var(--dsw-alias-state-warn-primary, #d97706)); }
.dsh-tailnet-settings .tn-banner--error .tn-bannerIcon { color: var(--dsw-alias-state-error-primary, #ef4444); }
.dsh-tailnet-settings .tn-bannerBody { min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; gap: 3px; align-items: flex-start; }
.dsh-tailnet-settings .tn-bannerTitle { font-weight: 500; }
.dsh-tailnet-settings .tn-bannerText { color: var(--dsw-alias-label-secondary, CanvasText); overflow-wrap: anywhere; }
.dsh-tailnet-settings .tn-bannerBody .tn-linkBtn { margin-top: 2px; }

.dsh-tailnet-settings .tn-card {
  min-width: 0;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  border-radius: var(--dsw-radius-lg, 16px);
  background: var(--dsw-alias-bg-layer-1, var(--dsw-alias-bg-base, Canvas));
}
.dsh-tailnet-settings .tn-cardPad { padding: 13px 14px 14px; }
.dsh-tailnet-settings .tn-cardHead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 8px;
  margin-bottom: 9px;
}
.dsh-tailnet-settings .tn-cardTitle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  min-width: 0;
  font-size: 12.5px;
  line-height: 18px;
  font-weight: 600;
  color: var(--dsw-alias-label-secondary, CanvasText);
  letter-spacing: 0.01em;
}
.dsh-tailnet-settings .tn-cardTitleIcon { display: inline-flex; color: var(--dsw-alias-label-tertiary, GrayText); }
.dsh-tailnet-settings .tn-hint { margin: 6px 0 0; font-size: 11.5px; line-height: 1.6; color: var(--dsw-alias-label-secondary, #5b6270); }
.dsh-tailnet-settings .tn-detail { margin: 5px 0 0; font-size: 11.5px; line-height: 1.55; color: var(--dsw-alias-label-secondary, #5b6270); overflow-wrap: anywhere; }
.dsh-tailnet-settings .tn-detail--error { color: var(--dsw-alias-state-error-primary, #dc2626); }
.dsh-tailnet-settings .tn-detail--mono { font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace); word-break: break-all; }
.dsh-tailnet-settings .tn-inlineCode {
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
  font-size: 0.94em;
  padding: 0 3px;
  border-radius: 4px;
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06));
  overflow-wrap: anywhere;
  word-break: break-word;
}
.dsh-tailnet-settings .tn-zerotierWrap { margin-bottom: 10px; }
.dsh-tailnet-settings .tn-zerotierNets { margin-top: 4px; }
.dsh-tailnet-settings .tn-zerotierNet { margin-top: 3px; overflow-wrap: anywhere; word-break: break-all; }
.dsh-tailnet-settings .tn-zerotierNet:first-child { margin-top: 0; }
.dsh-tailnet-settings .tn-zerotierNetLabel { color: var(--dsw-alias-label-primary, CanvasText); font-weight: 500; }
.dsh-tailnet-settings .tn-zerotierDiscovery { overflow-wrap: anywhere; }
.dsh-tailnet-settings .tn-pills { display: inline-flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 5px; }
.dsh-tailnet-settings .tn-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06));
  color: var(--dsw-alias-label-secondary, CanvasText);
  font-size: 11px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
}
.dsh-tailnet-settings .tn-pillDot { width: 6px; height: 6px; flex: none; border-radius: 50%; background: var(--dsw-alias-state-idle-primary, #a3a8ae); }
.dsh-tailnet-settings .tn-pill--success { background: var(--dsw-alias-state-success-tertiary, rgba(34, 197, 94, 0.12)); }
.dsh-tailnet-settings .tn-pill--success .tn-pillDot { background: var(--dsw-alias-state-success-primary, #22c55e); }
.dsh-tailnet-settings .tn-pill--warn { background: var(--dsw-alias-state-warn-tertiary, rgba(245, 158, 11, 0.12)); }
.dsh-tailnet-settings .tn-pill--warn .tn-pillDot { background: var(--dsw-alias-state-warn-primary, #f59e0b); }
.dsh-tailnet-settings .tn-pill--error { background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ef4444) 12%, transparent); color: var(--dsw-alias-state-error-primary, #dc2626); }
.dsh-tailnet-settings .tn-pill--error .tn-pillDot { background: var(--dsw-alias-state-error-primary, #ef4444); }
.dsh-tailnet-settings .tn-pill--neutral .tn-pillDot { background: var(--dsw-alias-state-idle-primary, #a3a8ae); }

.dsh-tailnet-settings .tn-overviewGrid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 10px;
  align-items: stretch;
  margin-bottom: 10px;
}
.dsh-tailnet-settings .tn-overviewGrid > .tn-card { display: flex; flex-direction: column; }
.dsh-tailnet-settings .tn-statusRow { display: flex; align-items: flex-start; gap: 9px; }
.dsh-tailnet-settings .tn-statusDot { flex: none; width: 9px; height: 9px; margin-top: 5px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary, #a3a8ae); }
.dsh-tailnet-settings .tn-statusDot--success { background: var(--dsw-alias-state-success-primary, #22c55e); box-shadow: 0 0 0 3px var(--dsw-alias-state-success-tertiary, rgba(34, 197, 94, 0.14)); }
.dsh-tailnet-settings .tn-statusDot--warn { background: var(--dsw-alias-state-warn-primary, #f59e0b); box-shadow: 0 0 0 3px var(--dsw-alias-state-warn-tertiary, rgba(245, 158, 11, 0.16)); }
.dsh-tailnet-settings .tn-statusDot--error { background: var(--dsw-alias-state-error-primary, #ef4444); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-error-primary, #ef4444) 16%, transparent); }
.dsh-tailnet-settings .tn-statusDot--neutral { background: var(--dsw-alias-state-idle-primary, #a3a8ae); box-shadow: 0 0 0 3px var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06)); }
.dsh-tailnet-settings .tn-statusText { min-width: 0; }
.dsh-tailnet-settings .tn-statusTitle { font-size: 14.5px; line-height: 20px; font-weight: 600; color: var(--dsw-alias-label-primary, CanvasText); }
.dsh-tailnet-settings .tn-statusRaw { margin-top: 1px; font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-secondary, #5b6270); overflow-wrap: anywhere; }
.dsh-tailnet-settings .tn-account {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
}
.dsh-tailnet-settings .tn-account--none { color: var(--dsw-alias-label-tertiary, GrayText); }
.dsh-tailnet-settings .tn-accountAvatar {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06));
  color: var(--dsw-alias-label-secondary, CanvasText);
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1;
}
.dsh-tailnet-settings .tn-account--none .tn-accountAvatar { background: transparent; color: var(--dsw-alias-label-tertiary, GrayText); }
.dsh-tailnet-settings .tn-accountText { min-width: 0; }
.dsh-tailnet-settings .tn-accountName { font-size: 12.5px; line-height: 17px; font-weight: 500; color: var(--dsw-alias-label-primary, CanvasText); overflow-wrap: anywhere; }
.dsh-tailnet-settings .tn-account--none .tn-accountName { font-weight: 400; color: var(--dsw-alias-label-tertiary, GrayText); }
.dsh-tailnet-settings .tn-accountSub { margin-top: 1px; font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-tertiary, GrayText); overflow-wrap: anywhere; }
.dsh-tailnet-settings .tn-infoGrid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 9px 12px; }
.dsh-tailnet-settings .tn-infoItem { min-width: 0; }
.dsh-tailnet-settings .tn-infoItem--wide { grid-column: 1 / -1; }
.dsh-tailnet-settings .tn-infoLabel { font-size: 10.5px; line-height: 1.5; color: var(--dsw-alias-label-tertiary, GrayText); letter-spacing: 0.01em; }
.dsh-tailnet-settings .tn-infoValue { margin-top: 1px; font-size: 12.5px; line-height: 1.5; font-weight: 500; color: var(--dsw-alias-label-primary, CanvasText); overflow-wrap: anywhere; word-break: break-word; }
.dsh-tailnet-settings .tn-infoValue.is-missing { color: var(--dsw-alias-label-tertiary, GrayText); font-weight: 400; }

.dsh-tailnet-settings .tn-serveUrl { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 8px; margin-bottom: 2px; }
.dsh-tailnet-settings .tn-kLabel { flex: none; font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-tertiary, GrayText); }
.dsh-tailnet-settings .tn-url {
  min-width: 0;
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
  font-size: 11.5px;
  line-height: 1.55;
  color: var(--dsw-alias-label-primary, CanvasText);
  overflow-wrap: anywhere;
  word-break: break-all;
}
.dsh-tailnet-settings .tn-warnText {
  display: flex;
  align-items: flex-start;
  gap: 5px;
  margin: 7px 0 0;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--dsw-alias-state-warn-label, var(--dsw-alias-state-warn-primary, #b45309));
}
.dsh-tailnet-settings .tn-warnText .tn-icon { margin-top: 2px; }
.dsh-tailnet-settings .tn-hosts { margin-top: 2px; }
.dsh-tailnet-settings .tn-sectionHead { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0 2px 6px; }
.dsh-tailnet-settings .tn-hostSummary { font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-tertiary, GrayText); font-variant-numeric: tabular-nums; }
.dsh-tailnet-settings .tn-hostList { padding: 2px 13px; }
.dsh-tailnet-settings .tn-hostRow { display: flex; align-items: center; gap: 9px; min-width: 0; padding: 9px 0; }
.dsh-tailnet-settings .tn-hostRow + .tn-hostRow { border-top: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06)); }
.dsh-tailnet-settings .tn-hostDot { flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary, #a3a8ae); }
.dsh-tailnet-settings .tn-hostDot.is-online { background: var(--dsw-alias-state-success-primary, #22c55e); }
.dsh-tailnet-settings .tn-hostMain { flex: 1 1 auto; min-width: 0; }
.dsh-tailnet-settings .tn-hostNameLine { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 6px; min-width: 0; }
.dsh-tailnet-settings .tn-hostName { min-width: 0; font-size: 12.5px; line-height: 18px; font-weight: 500; color: var(--dsw-alias-label-primary, CanvasText); overflow-wrap: anywhere; }
.dsh-tailnet-settings .tn-hostRow[data-online="false"] .tn-hostName { color: var(--dsw-alias-label-secondary, CanvasText); font-weight: 400; }
.dsh-tailnet-settings .tn-hostSub { margin-top: 1px; font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-tertiary, GrayText); overflow-wrap: anywhere; word-break: break-word; }
.dsh-tailnet-settings .tn-hostState { flex: none; font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-tertiary, GrayText); white-space: nowrap; }
.dsh-tailnet-settings .tn-badge {
  display: inline-flex;
  align-items: center;
  height: 17px;
  padding: 0 5px;
  border-radius: 5px;
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06));
  color: var(--dsw-alias-label-tertiary, GrayText);
  font-size: 10px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
}
.dsh-tailnet-settings .tn-badge--self { color: var(--dsw-alias-label-secondary, CanvasText); }
.dsh-tailnet-settings .tn-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 22px 18px;
  border: 1px dashed var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.14));
  border-radius: var(--dsw-radius-lg, 16px);
  text-align: center;
}
.dsh-tailnet-settings .tn-emptyIcon { display: inline-flex; color: var(--dsw-alias-label-tertiary, GrayText); margin-bottom: 2px; }
.dsh-tailnet-settings .tn-emptyTitle { font-size: 12.5px; font-weight: 500; color: var(--dsw-alias-label-primary, CanvasText); }
.dsh-tailnet-settings .tn-emptyText { margin: 0; max-width: 360px; font-size: 11.5px; line-height: 1.65; color: var(--dsw-alias-label-tertiary, GrayText); }

.dsh-tailnet-settings .tn-placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-height: 190px;
  padding: 22px 18px;
  border: 1px dashed var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.14));
  border-radius: var(--dsw-radius-lg, 16px);
  text-align: center;
}
.dsh-tailnet-settings .tn-placeholderIcon { display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; border-radius: 50%; background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06)); color: var(--dsw-alias-label-secondary, GrayText); }
.dsh-tailnet-settings .tn-placeholderIcon--error { background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ef4444) 12%, transparent); color: var(--dsw-alias-state-error-primary, #dc2626); }
.dsh-tailnet-settings .tn-placeholderTitle { font-size: 13.5px; line-height: 20px; font-weight: 500; color: var(--dsw-alias-label-primary, CanvasText); }
.dsh-tailnet-settings .tn-placeholderText { margin: 0; max-width: 360px; font-size: 11.5px; line-height: 1.65; color: var(--dsw-alias-label-tertiary, GrayText); overflow-wrap: anywhere; }
.dsh-tailnet-settings .tn-placeholder .tn-btn { margin-top: 4px; }

/* Settings form */
.dsh-tailnet-settings .tn-formSection { margin-top: 13px; }
.dsh-tailnet-settings .tn-formSection:first-of-type { margin-top: 4px; }
.dsh-tailnet-settings .tn-sectionLabel { margin: 0 0 6px 2px; font-size: 11px; line-height: 16px; font-weight: 600; color: var(--dsw-alias-label-tertiary, GrayText); letter-spacing: 0.03em; text-transform: none; }
.dsh-tailnet-settings .tn-toggleCard { padding: 1px 14px; }
.dsh-tailnet-settings .tn-toggleRow { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 10px 0; }
.dsh-tailnet-settings .tn-toggleRow + .tn-toggleRow { border-top: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06)); }
.dsh-tailnet-settings .tn-toggleText { min-width: 0; cursor: pointer; }
.dsh-tailnet-settings .tn-toggleRow:has(.tn-switch:disabled) .tn-toggleText { cursor: default; }
.dsh-tailnet-settings .tn-fieldLabel { display: block; margin: 0; font-size: 12.5px; line-height: 19px; font-weight: 500; color: var(--dsw-alias-label-primary, CanvasText); }
.dsh-tailnet-settings .tn-fieldHint { display: block; margin: 2px 0 0; font-size: 11.5px; line-height: 1.6; color: var(--dsw-alias-label-secondary, #5b6270); }
.dsh-tailnet-settings .tn-switch {
  position: relative;
  flex: none;
  width: 36px;
  height: 20px;
  padding: 2px;
  border: 0;
  border-radius: 999px;
  background: var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.16));
  cursor: pointer;
  transition: background-color 140ms ease;
  corner-shape: round;
}
.dsh-tailnet-settings .tn-switch[aria-checked="true"] { background: var(--dsw-alias-brand-primary, #1f1f1f); }
.dsh-tailnet-settings .tn-switch:disabled { opacity: 0.5; cursor: default; }
/* Expand the clickable target without changing the 36x20 visual. */
.dsh-tailnet-settings .tn-switch::before { content: ''; position: absolute; inset: -4px -6px; border-radius: 999px; }
.dsh-tailnet-settings .tn-switchThumb {
  display: block;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--dsw-alias-switch-thumb, #c9cdd2);
  transition: transform 140ms ease, background-color 140ms ease;
  corner-shape: round;
}
.dsh-tailnet-settings .tn-switch[aria-checked="true"] .tn-switchThumb { transform: translateX(16px); background: var(--dsw-alias-label-primary-foreground, #ffffff); }
.dsh-tailnet-settings .tn-numberGrid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 14px; }
.dsh-tailnet-settings .tn-input {
  width: 100%;
  height: 34px;
  margin-top: 6px;
  padding: 0 10px;
  border: 1px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.14));
  border-radius: var(--dsw-radius-md, 10px);
  background: var(--dsw-specific-input-major, var(--dsw-alias-bg-base, Canvas));
  color: var(--dsw-alias-label-primary, CanvasText);
  font-size: 13px;
  line-height: 20px;
  font-variant-numeric: tabular-nums;
  transition: border-color 120ms ease, box-shadow 120ms ease;
}
.dsh-tailnet-settings .tn-input:hover { border-color: var(--dsw-alias-border-l4, rgba(0, 0, 0, 0.22)); }
.dsh-tailnet-settings .tn-input:focus {
  outline: none;
  border-color: var(--dsw-alias-state-business-primary, #4d93f8);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d93f8) 26%, transparent);
}
.dsh-tailnet-settings .tn-input[aria-invalid="true"] { border-color: var(--dsw-alias-state-error-primary, #ef4444); }
.dsh-tailnet-settings .tn-input[aria-invalid="true"]:focus { box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-error-primary, #ef4444) 20%, transparent); }
.dsh-tailnet-settings .tn-input:disabled { opacity: 0.6; cursor: default; }
.dsh-tailnet-settings .tn-input[type="number"] { appearance: textfield; -moz-appearance: textfield; }
.dsh-tailnet-settings .tn-input[type="number"]::-webkit-inner-spin-button,
.dsh-tailnet-settings .tn-input[type="number"]::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
.dsh-tailnet-settings .tn-fieldError { margin: 5px 0 0; font-size: 11.5px; line-height: 1.6; color: var(--dsw-alias-state-error-primary, #dc2626); white-space: pre-line; overflow-wrap: anywhere; }
.dsh-tailnet-settings .tn-manualCard { padding-top: 12px; }
.dsh-tailnet-settings .tn-manualHint { margin-top: 3px; }
.dsh-tailnet-settings .tn-manualWarn { margin-top: 6px; }
.dsh-tailnet-settings .tn-textarea {
  display: block;
  width: 100%;
  min-height: 92px;
  margin-top: 8px;
  padding: 8px 10px;
  border: 1px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.14));
  border-radius: var(--dsw-radius-md, 10px);
  background: var(--dsw-specific-input-major, var(--dsw-alias-bg-base, Canvas));
  color: var(--dsw-alias-label-primary, CanvasText);
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
  font-size: 12px;
  line-height: 1.65;
  resize: vertical;
  transition: border-color 120ms ease, box-shadow 120ms ease;
}
.dsh-tailnet-settings .tn-textarea::placeholder { color: var(--dsw-alias-label-tertiary, GrayText); opacity: 0.9; }
.dsh-tailnet-settings .tn-textarea:hover { border-color: var(--dsw-alias-border-l4, rgba(0, 0, 0, 0.22)); }
.dsh-tailnet-settings .tn-textarea:focus {
  outline: none;
  border-color: var(--dsw-alias-state-business-primary, #4d93f8);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d93f8) 26%, transparent);
}
.dsh-tailnet-settings .tn-textarea[aria-invalid="true"] { border-color: var(--dsw-alias-state-error-primary, #ef4444); }
.dsh-tailnet-settings .tn-textarea[aria-invalid="true"]:focus { box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-error-primary, #ef4444) 20%, transparent); }
.dsh-tailnet-settings .tn-textarea:disabled { opacity: 0.6; cursor: default; }
.dsh-tailnet-settings .tn-saveBar {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 24px 16px 8px;
  border-top: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
}
.dsh-tailnet-settings .tn-saveStatus { display: inline-flex; align-items: flex-start; gap: 5px; min-width: 0; font-size: 11.5px; line-height: 1.55; overflow-wrap: anywhere; }
.dsh-tailnet-settings .tn-saveStatus .tn-icon { margin-top: 2px; }
.dsh-tailnet-settings .tn-saveStatus--saved { color: var(--dsw-alias-state-success-primary, #16a34a); }
.dsh-tailnet-settings .tn-saveStatus--error { color: var(--dsw-alias-state-error-primary, #dc2626); }
.dsh-tailnet-settings .tn-saveStatus--info { color: var(--dsw-alias-label-secondary, CanvasText); }
.dsh-tailnet-settings .tn-saveStatus--muted { color: var(--dsw-alias-label-tertiary, GrayText); align-items: center; }
.dsh-tailnet-settings .tn-unsavedDot { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-warn-primary, #f59e0b); }
.dsh-tailnet-settings .tn-saveBtn { flex: none; min-width: 78px; height: 32px; }

.dsh-tailnet-settings .tn-stepCard { margin-bottom: 10px; padding: 13px 14px 14px; }
.dsh-tailnet-settings .tn-helpSubhead {
  margin: 16px 2px 8px;
  padding-top: 12px;
  border-top: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
}
.dsh-tailnet-settings .tn-helpSubheadTitle { margin: 0; font-size: 13.5px; line-height: 20px; font-weight: 600; color: var(--dsw-alias-label-primary, CanvasText); }
.dsh-tailnet-settings .tn-helpSubheadText { margin: 4px 0 0; font-size: 12px; line-height: 1.65; color: var(--dsw-alias-label-secondary, #5b6270); overflow-wrap: anywhere; }
.dsh-tailnet-settings .tn-stepHead { display: flex; align-items: center; gap: 8px; }
.dsh-tailnet-settings .tn-stepNum {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06));
  color: var(--dsw-alias-label-secondary, CanvasText);
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}
.dsh-tailnet-settings .tn-stepIcon { display: inline-flex; color: var(--dsw-alias-label-tertiary, GrayText); }
.dsh-tailnet-settings .tn-stepTitle { margin: 0; font-size: 13.5px; line-height: 20px; font-weight: 600; color: var(--dsw-alias-label-primary, CanvasText); }
.dsh-tailnet-settings .tn-stepBody { margin: 6px 0 0; font-size: 12px; line-height: 1.65; color: var(--dsw-alias-label-secondary, CanvasText); overflow-wrap: anywhere; }
.dsh-tailnet-settings .tn-codeBlock {
  margin-top: 9px;
  overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  border-radius: var(--dsw-radius-md, 10px);
  background: var(--dsw-alias-markdown-code-block, var(--dsw-alias-bg-overlay, rgba(127, 127, 127, 0.08)));
}
.dsh-tailnet-settings .tn-codeHead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 6px 4px 10px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
}
.dsh-tailnet-settings .tn-codeLabel { font-size: 10.5px; line-height: 1.5; font-weight: 500; color: var(--dsw-alias-label-tertiary, GrayText); letter-spacing: 0.01em; }
.dsh-tailnet-settings .tn-copyBtn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
  height: 24px;
  padding: 0 6px;
  border: none;
  border-radius: var(--dsw-radius-sm, 6px);
  background: transparent;
  color: var(--dsw-alias-label-secondary, CanvasText);
  font-size: 11px;
  line-height: 1;
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease;
}
.dsh-tailnet-settings .tn-copyBtn:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06)); color: var(--dsw-alias-label-primary, CanvasText); }
.dsh-tailnet-settings .tn-copyBtn.is-copied { color: var(--dsw-alias-state-success-primary, #16a34a); }
.dsh-tailnet-settings .tn-code {
  margin: 0;
  padding: 9px 11px 10px;
  overflow-x: auto;
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
  font-size: 11.5px;
  line-height: 1.7;
  color: var(--dsw-alias-label-primary, CanvasText);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  word-break: break-word;
  tab-size: 2;
}
.dsh-tailnet-settings .tn-code code { font-family: inherit; }
.dsh-tailnet-settings .tn-callout { padding: 12px 14px 13px; margin-bottom: 10px; border-left-width: 3px; }
.dsh-tailnet-settings .tn-callout--warn {
  background: var(--dsw-alias-state-warn-tertiary, rgba(245, 158, 11, 0.1));
  border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 32%, var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1)));
  border-left-color: var(--dsw-alias-state-warn-primary, #f59e0b);
}
.dsh-tailnet-settings .tn-callout--info {
  background: var(--dsw-alias-bg-layer-1, var(--dsw-alias-bg-base, Canvas));
  border-color: var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  border-left-color: var(--dsw-alias-state-business-primary, #4d93f8);
}
.dsh-tailnet-settings .tn-calloutHead { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; }
.dsh-tailnet-settings .tn-calloutIcon { display: inline-flex; color: var(--dsw-alias-label-secondary, CanvasText); }
.dsh-tailnet-settings .tn-callout--warn .tn-calloutIcon { color: var(--dsw-alias-state-warn-label, var(--dsw-alias-state-warn-primary, #b45309)); }
.dsh-tailnet-settings .tn-calloutTitle { margin: 0; font-size: 13px; line-height: 19px; font-weight: 600; color: var(--dsw-alias-label-primary, CanvasText); }
.dsh-tailnet-settings .tn-bullets { margin: 0; padding: 0 0 0 16px; }
.dsh-tailnet-settings .tn-bullets li { font-size: 12px; line-height: 1.65; color: var(--dsw-alias-label-secondary, CanvasText); overflow-wrap: anywhere; }
.dsh-tailnet-settings .tn-bullets li + li { margin-top: 5px; }
.dsh-tailnet-settings .tn-bullets li::marker { color: var(--dsw-alias-label-tertiary, GrayText); }

@keyframes dshTailnetSettingsFade { from { opacity: 0; } to { opacity: 1; } }
@keyframes dshTailnetPanelIn { from { opacity: 0; transform: translateY(5px) scale(0.994); } to { opacity: 1; transform: translateY(0) scale(1); } }
@keyframes dshTailnetSpin { to { transform: rotate(360deg); } }

@media (max-width: 720px) {
  .dsh-tailnet-settings { padding: 12px; }
  .dsh-tailnet-settings .tn-panel {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto auto minmax(0, 1fr);
    grid-template-areas: "header" "nav" "content";
    width: 100%;
    max-width: calc(100vw - 24px);
    height: min(680px, calc(100vh - 24px));
    max-height: calc(100vh - 24px);
    border-radius: var(--dsw-radius-xl, 20px);
  }
  .dsh-tailnet-settings .tn-header { padding: 16px 12px 6px 16px; }
  .dsh-tailnet-settings .tn-nav { padding: 4px 12px 8px; }
  .dsh-tailnet-settings .tn-navList { flex-direction: row; gap: 4px; overflow-x: auto; overflow-y: hidden; }
  .dsh-tailnet-settings .tn-navItem { flex: 1 1 auto; justify-content: center; width: auto; min-width: 0; padding: 0 10px; }
  .dsh-tailnet-settings .tn-content { padding: 8px 16px 16px; }
  .dsh-tailnet-settings .tn-content--form { padding: 0; }
  .dsh-tailnet-settings .tn-scroll { padding: 8px 16px 16px; }
  .dsh-tailnet-settings .tn-saveBar { padding: 10px 16px 14px; }
  .dsh-tailnet-settings .tn-overviewGrid { grid-template-columns: minmax(0, 1fr); }
  .dsh-tailnet-settings .tn-numberGrid { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 430px) {
  .dsh-tailnet-settings { padding: 0; }
  .dsh-tailnet-settings .tn-panel { max-width: 100vw; width: 100vw; height: 100vh; max-height: 100vh; border-radius: 0; }
  .dsh-tailnet-settings .tn-title { font-size: 15px; }
  .dsh-tailnet-settings .tn-pageActions .tn-btn span { display: none; }
}
@media (hover: hover) {
  .dsh-tailnet-settings .tn-iconBtn:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06)); color: var(--dsw-alias-label-primary, CanvasText); }
}
@media (prefers-reduced-motion: reduce) {
  .dsh-tailnet-settings,
  .dsh-tailnet-settings .tn-panel { animation: none; }
  .dsh-tailnet-settings .tn-spinner { animation-duration: 2.4s; }
  .dsh-tailnet-settings .tn-switch,
  .dsh-tailnet-settings .tn-switchThumb,
  .dsh-tailnet-settings .tn-navItem,
  .dsh-tailnet-settings .tn-btn { transition: none; }
}
`;

let TAILNET_SETTINGS_SEQ = 0;

function createTailnetSettings(options) {
  options = options && typeof options === 'object' ? options : {};
  const React = options.React || null;
  const ReactDOM = options.ReactDOM || null;
  const h = React && typeof React.createElement === 'function' ? React.createElement : null;

  const uid = 'dsh-tailnet-settings-' + (++TAILNET_SETTINGS_SEQ);
  const titleId = uid + '-title';
  const tabs = [
    { id: 'overview', labelKey: 'settings.tab.overview', icon: 'gauge' },
    { id: 'settings', labelKey: 'settings.tab.settings', icon: 'sliders' },
    { id: 'help', labelKey: 'settings.tab.help', icon: 'book' },
  ];

  let disposed = false;
  let openState = false;
  let container = null;
  let root = null;
  let rootMode = '';
  let styleEl = null;
  let unsubscribe = null;
  let notifyReact = null;
  let previousFocus = null;
  let inReactEvent = false;
  // Mirrors the Settings tab's unsaved-changes state so the outer close flow
  // (X, backdrop, Esc) can confirm before discarding a draft.
  let dirtyRef = false;

  function noop() {}

  function controllerOrNull() {
    if (options.controller && typeof options.controller === 'object') return options.controller;
    if (typeof options.getController === 'function') {
      try {
        const found = options.getController();
        if (found && typeof found === 'object') return found;
      } catch (_) { /* guarded */ }
    }
    return {};
  }

  function pickLocale(value) {
    const text = typeof value === 'string' ? value.toLowerCase() : '';
    if (text.indexOf('zh') === 0) return 'zh';
    if (text.indexOf('en') === 0) return 'en';
    return '';
  }

  function localeNow() {
    const c = controllerOrNull();
    let picked = pickLocale(c.locale) || pickLocale(options.locale) || pickLocale(options.lang);
    if (!picked && typeof document !== 'undefined' && document.documentElement) picked = pickLocale(document.documentElement.lang);
    if (!picked && typeof navigator !== 'undefined') picked = pickLocale(navigator.language);
    return picked || 'zh';
  }

  function t(key, vars) {
    const c = controllerOrNull();
    if (typeof c.t === 'function') {
      try {
        const external = c.t(key, vars);
        if (typeof external === 'string' && external && external !== key) return external;
      } catch (_) { /* use embedded dictionary */ }
    }
    const dict = localeNow() === 'en' ? TAILNET_SETTINGS_EN : TAILNET_SETTINGS_ZH;
    const text = Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : key;
    return tailnetSettingsFormat(text, vars);
  }

  function icon(name, size) {
    const px = Number(size) || 16;
    const body = TAILNET_SETTINGS_ICON_PATHS[name] || '';
    return h('svg', {
      xmlns: 'http://www.w3.org/2000/svg',
      width: px,
      height: px,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.4,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': 'true',
      focusable: 'false',
      className: 'tn-icon',
      dangerouslySetInnerHTML: { __html: body },
    });
  }

  function isPlainObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function textOf(value) {
    return value == null ? '' : String(value);
  }

  function errorText(value) {
    if (value == null || value === '') return '';
    let text;
    if (typeof value === 'string') text = value;
    else if (typeof value.message === 'string') text = value.message;
    else {
      try { text = String(value); } catch (_) { text = ''; }
    }
    text = text.replace(/\s+/g, ' ').trim();
    return text.length > 400 ? text.slice(0, 400) + '…' : text;
  }

  function formatTime(value) {
    if (value == null || value === '' || value === 0) return '';
    const date = value instanceof Date ? value : new Date(value);
    if (!date || isNaN(date.getTime())) return '';
    try {
      return date.toLocaleTimeString(localeNow() === 'en' ? 'en-US' : 'zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch (_) {
      return date.toTimeString().slice(0, 8);
    }
  }

  function normalizeUrlForCompare(url) {
    const raw = textOf(url).trim();
    if (!raw) return '';
    try { return new URL(raw).href; } catch (_) { return raw; }
  }

  function hostsEqual(left, right) {
    const a = Array.isArray(left) ? left : [];
    const b = Array.isArray(right) ? right : [];
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      const x = isPlainObject(a[i]) ? a[i] : {};
      const y = isPlainObject(b[i]) ? b[i] : {};
      if (textOf(x.name).trim() !== textOf(y.name).trim()) return false;
      if (normalizeUrlForCompare(x.url) !== normalizeUrlForCompare(y.url)) return false;
    }
    return true;
  }

  function normalizeConfig(raw) {
    const r = isPlainObject(raw) ? raw : {};
    const port = Number(r.servePort);
    const refresh = Number(r.refreshSeconds);
    const hosts = [];
    if (Array.isArray(r.manualHosts)) {
      for (const item of r.manualHosts) {
        if (!isPlainObject(item)) continue;
        hosts.push({ name: textOf(item.name), url: textOf(item.url) });
      }
    }
    return {
      autoDiscover: typeof r.autoDiscover === 'boolean' ? r.autoDiscover : true,
      confirmBeforeOpen: typeof r.confirmBeforeOpen === 'boolean' ? r.confirmBeforeOpen : true,
      showOffline: typeof r.showOffline === 'boolean' ? r.showOffline : true,
      servePort: Number.isFinite(port) ? Math.trunc(port) : 8443,
      refreshSeconds: Number.isFinite(refresh) ? Math.trunc(refresh) : 20,
      manualHosts: hosts,
    };
  }

  function configSignature(cfg) {
    const hosts = (cfg && Array.isArray(cfg.manualHosts) ? cfg.manualHosts : []).map(function (item) {
      return [textOf(item && item.name).trim(), normalizeUrlForCompare(item && item.url)];
    });
    return JSON.stringify([
      !!cfg.autoDiscover,
      !!cfg.confirmBeforeOpen,
      !!cfg.showOffline,
      Number(cfg.servePort),
      Number(cfg.refreshSeconds),
      hosts,
    ]);
  }

  function formatManualHosts(list) {
    if (!Array.isArray(list)) return '';
    const lines = [];
    for (const item of list) {
      if (!isPlainObject(item)) continue;
      const url = textOf(item.url).trim();
      let name = textOf(item.name).trim();
      if (!name && url) {
        try { name = new URL(url).host || url; } catch (_) { name = url; }
      }
      if (!name && !url) continue;
      lines.push(name + ' = ' + url);
    }
    return lines.join('\n');
  }

  function draftFromConfig(cfg) {
    const c = normalizeConfig(cfg);
    return {
      autoDiscover: c.autoDiscover,
      confirmBeforeOpen: c.confirmBeforeOpen,
      showOffline: c.showOffline,
      servePort: String(c.servePort),
      refreshSeconds: String(c.refreshSeconds),
      manualHostsText: formatManualHosts(c.manualHosts),
    };
  }

  function parseInteger(value, min, max) {
    const raw = textOf(value).trim();
    if (!/^[0-9]+$/.test(raw)) return null;
    if (raw.length > 12) return null;
    const number = Number(raw);
    if (!Number.isFinite(number) || Math.floor(number) !== number) return null;
    if (number < min || number > max) return null;
    return number;
  }

  function parseManualHosts(text) {
    const lines = textOf(text).replace(/\r\n?/g, '\n').split('\n');
    const hosts = [];
    const errors = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line || line.charAt(0) === '#') continue;
      const lineNo = i + 1;
      const eq = line.indexOf('=');
      if (eq < 0) {
        errors.push(t('settings.manualHosts.errFormat', { line: lineNo }));
        continue;
      }
      const name = line.slice(0, eq).trim();
      const url = line.slice(eq + 1).trim();
      if (!name || name.length > 80) {
        errors.push(t('settings.manualHosts.errName', { line: lineNo }));
        continue;
      }
      if (!url) {
        errors.push(t('settings.manualHosts.errUrl', { line: lineNo }));
        continue;
      }
      if (/[\u0000-\u001f\u007f]/.test(url)) {
        // Match the Host validator: raw control characters are never accepted,
        // even when new URL() would silently strip some of them.
        errors.push(t('settings.manualHosts.errUrl', { line: lineNo }));
        continue;
      }
      let parsed;
      try { parsed = new URL(url); } catch (_) { parsed = null; }
      if (!parsed || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) {
        errors.push(t('settings.manualHosts.errUrl', { line: lineNo }));
        continue;
      }
      if (parsed.username || parsed.password) {
        errors.push(t('settings.manualHosts.errCreds', { line: lineNo }));
        continue;
      }
      hosts.push({ name: name, url: url });
      if (hosts.length > 20) {
        errors.push(t('settings.manualHosts.errTooMany', { count: hosts.length }));
        break;
      }
    }
    return { hosts: hosts, errors: errors };
  }

  function buildPatch(draft, baseline) {
    const patch = {};
    const errors = {};
    const base = normalizeConfig(baseline);
    const d = draft || {};
    const port = parseInteger(d.servePort, 1, 65535);
    if (port === null) errors.servePort = t('settings.servePort.invalid');
    else if (port !== base.servePort) patch.servePort = port;
    const refresh = parseInteger(d.refreshSeconds, 5, 300);
    if (refresh === null) errors.refreshSeconds = t('settings.refreshSeconds.invalid');
    else if (refresh !== base.refreshSeconds) patch.refreshSeconds = refresh;
    if (!!d.autoDiscover !== base.autoDiscover) patch.autoDiscover = !!d.autoDiscover;
    if (!!d.confirmBeforeOpen !== base.confirmBeforeOpen) patch.confirmBeforeOpen = !!d.confirmBeforeOpen;
    if (!!d.showOffline !== base.showOffline) patch.showOffline = !!d.showOffline;
    const manual = parseManualHosts(d.manualHostsText);
    if (manual.errors.length) errors.manualHosts = manual.errors.join('\n');
    else if (!hostsEqual(manual.hosts, base.manualHosts)) patch.manualHosts = manual.hosts;
    return { patch: patch, errors: errors };
  }

  function errorForField(field, value) {
    if (field === 'servePort') return parseInteger(value, 1, 65535) === null ? t('settings.servePort.invalid') : null;
    if (field === 'refreshSeconds') return parseInteger(value, 5, 300) === null ? t('settings.refreshSeconds.invalid') : null;
    if (field === 'manualHosts') {
      const parsed = parseManualHosts(value);
      return parsed.errors.length ? parsed.errors.join('\n') : null;
    }
    return null;
  }

  function readSnapshot() {
    const c = controllerOrNull();
    if (typeof c.getState !== 'function') {
      return { status: 'error', state: null, error: t('settings.controllerUnavailable'), refreshedAt: null, settingsOpen: false };
    }
    let raw;
    try { raw = c.getState(); } catch (error) {
      return { status: 'error', state: null, error: errorText(error) || t('settings.controllerUnavailable'), refreshedAt: null, settingsOpen: false };
    }
    if (!isPlainObject(raw)) return { status: 'loading', state: null, error: null, refreshedAt: null, settingsOpen: false };
    return raw;
  }

  function snapshotStatus(snap, state) {
    const status = snap && typeof snap.status === 'string' ? snap.status : '';
    if (status === 'loading' || status === 'error' || status === 'ready') return status;
    if (state) return 'ready';
    if (snap && snap.error) return 'error';
    return 'loading';
  }

  /* The Host emits notices as stable English sentences (they are shared with
   * other clients and logs). Map the known ones to the active locale; an
   * unknown message is shown verbatim rather than hidden. */
  function localizeNotice(message) {
    const raw = textOf(message);
    const text = raw.trim();
    if (!text) return raw;
    if (text === 'Tailscale CLI was not found. Only this computer and manual hosts are shown.') return t('settings.notice.cliMissing');
    if (text === 'Tailscale status could not be read. Only this computer and manual hosts are shown.') return t('settings.notice.statusUnreadable');
    if (text === 'Tailscale is not logged in. Sign in to see other devices.') return t('settings.notice.notLoggedIn');
    if (text === 'Automatic discovery is off because this device is tagged. Only this computer and manual hosts are shown.') return t('settings.notice.tagged');
    if (text === 'Automatic discovery is off because Tailscale did not report a user ID for this computer. Only this computer and manual hosts are shown.') return t('settings.notice.noUserId');
    if (text === 'Tailscale reported Running but did not include this computer; automatic discovery is off.') return t('settings.notice.noSelf');
    if (text === 'Tailnet state could not be collected because of an unexpected error.') return t('settings.notice.collectFailed');
    if (text === 'ZeroTier is installed but no joined network is connected. Only this computer and manual hosts are shown.') return t('settings.notice.zerotierNotConnected');

    let match = /^Tailscale is not running \(state: (.+)\)\. Only this computer and manual hosts are shown\.$/.exec(text);
    if (match) return t('settings.notice.notRunning', { state: match[1] });
    match = /^ZeroTier Central discovery failed \((.+)\)\. ZeroTier network members are not listed; manual hosts still work\.$/.exec(text);
    if (match) return t('settings.notice.zerotierCentralFailed', { error: zeroTierCentralError(match[1]) });
    match = /^Showing the first (\d+) hosts \((\d+) available\)\.$/.exec(text);
    if (match) return t('settings.notice.truncated', { shown: match[1], total: match[2] });

    match = /^Ignored manual host #(\d+): (.+)\.$/.exec(text);
    if (match) {
      const index = match[1];
      const reason = match[2];
      let inner = /^at most (\d+) manual hosts are supported$/.exec(reason);
      if (inner) return t('settings.notice.ignoredTooMany', { index: index, max: inner[1] });
      if (reason === 'entry must be an object with name and url') return t('settings.notice.ignoredShape', { index: index });
      inner = /^name must be at most (\d+) characters$/.exec(reason);
      if (inner) return t('settings.notice.ignoredName', { index: index, max: inner[1] });
      if (reason === 'url could not be normalized') return t('settings.notice.ignoredUrlNormalize', { index: index });
      if (reason === 'url could not be parsed') return t('settings.notice.ignoredUrlParse', { index: index });
      if (reason === 'url must be a string') return t('settings.notice.ignoredUrlString', { index: index });
      if (reason === 'url must not be empty') return t('settings.notice.ignoredUrlEmpty', { index: index });
      if (reason === 'url must not contain control characters') return t('settings.notice.ignoredUrlControl', { index: index });
      if (reason === 'url must be a valid http(s) URL') return t('settings.notice.ignoredUrlInvalid', { index: index });
      if (reason === 'url must use http or https') return t('settings.notice.ignoredUrlScheme', { index: index });
      if (reason.indexOf('url must not contain a username or ') === 0) return t('settings.notice.ignoredUrlCreds', { index: index });
      if (reason === 'url must include a host') return t('settings.notice.ignoredUrlHost', { index: index });
    }
    return raw;
  }

  /* backend.error / serve.error are short machine codes (or a sanitised CLI
   * stderr snippet). Translate the known codes per surface; unknown values are
   * kept verbatim so diagnostics are never lost. */
  function localizeErrorCode(value, surface) {
    const raw = errorText(value);
    if (!raw) return '';
    const code = raw.toLowerCase();
    if (code === 'cli-unavailable') {
      return t(surface === 'serve' ? 'settings.error.serveUnavailable' : 'settings.error.cliUnavailable');
    }
    if (code === 'cli-not-found') return t('settings.error.cliNotFound');
    if (code === 'not-found' || code === 'not found') return t('settings.error.notFound');
    if (code === 'permission-denied' || code === 'permission denied') return t('settings.error.permissionDenied');
    if (code === 'timeout' || code === 'timed out') return t('settings.error.timeout');
    if (code === 'output-too-large' || code === 'output too large') return t('settings.error.outputTooLarge');
    if (code === 'invalid-status-json') return t('settings.error.invalidStatusJson');
    if (code === 'empty-status') return t('settings.error.emptyStatus');
    if (code === 'invalid-json') return t('settings.error.invalidJson');
    if (code === 'invalid-hostname') return t('settings.error.invalidHostname');
    if (code === 'internal-error') return t('settings.error.internal');
    if (code === 'cli-error' || code === 'cli error') {
      return t(surface === 'serve' ? 'settings.error.serveCliError' : 'settings.error.cliError');
    }
    return raw;
  }

  /* ZeroTier Central failure codes are short stable strings shared by the
   * card and the Host notice. Unknown values are shown verbatim. */
  function zeroTierCentralError(value) {
    const raw = textOf(value).trim();
    if (!raw) return '';
    const code = raw.toLowerCase();
    if (code === 'unauthorized') return t('settings.zerotier.centralError.unauthorized');
    if (code === 'timeout') return t('settings.zerotier.centralError.timeout');
    if (code === 'network-error') return t('settings.zerotier.centralError.networkError');
    if (code === 'invalid-json') return t('settings.zerotier.centralError.invalidJson');
    if (code === 'auto-disabled') return t('settings.zerotier.centralError.autoDisabled');
    const httpMatch = /^http-(\d+)$/.exec(code);
    if (httpMatch) return t('settings.zerotier.centralError.http', { status: httpMatch[1] });
    return raw;
  }

  function backendInfo(backend) {
    if (!isPlainObject(backend)) {
      return { tone: 'neutral', labelKey: 'settings.backend.unknown', hintKey: '', raw: '' };
    }
    const raw = textOf(backend.state).trim();
    if (backend.installed === false || raw === 'Unavailable') {
      return { tone: 'warn', labelKey: 'settings.backend.notInstalled', hintKey: 'settings.backend.notInstalledHint', raw: raw };
    }
    if (raw === 'CLIError') {
      return { tone: 'error', labelKey: 'settings.backend.cliError', hintKey: 'settings.backend.cliErrorHint', raw: raw };
    }
    if (raw === 'Running' || backend.running === true) {
      return { tone: 'success', labelKey: 'settings.backend.connected', hintKey: 'settings.backend.connectedHint', raw: raw };
    }
    if (raw === 'NeedsLogin') {
      return { tone: 'warn', labelKey: 'settings.backend.notLoggedIn', hintKey: 'settings.backend.notLoggedInHint', raw: raw };
    }
    return { tone: 'warn', labelKey: 'settings.backend.notRunning', hintKey: 'settings.backend.notRunningHint', raw: raw };
  }

  /* ------------------------------------------------------------------ */
  /* Handle lifecycle                                                    */
  /* ------------------------------------------------------------------ */

  function ensureStyle() {
    if (styleEl && styleEl.isConnected) return;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.setAttribute('data-dsh-tailnet-settings', '');
    }
    styleEl.textContent = TAILNET_SETTINGS_CSS;
    const host = document.head || document.documentElement;
    if (host) host.appendChild(styleEl);
  }

  function removeStyle() {
    if (!styleEl) return;
    try { if (styleEl.parentNode) styleEl.parentNode.removeChild(styleEl); } catch (_) { /* guarded */ }
    styleEl = null;
  }

  function nudge() {
    if (typeof notifyReact === 'function') {
      try { notifyReact(); } catch (_) { /* guarded */ }
    }
  }

  function subscribeController() {
    if (unsubscribe) return;
    const c = controllerOrNull();
    if (typeof c.subscribe !== 'function') return;
    try {
      const result = c.subscribe(function tailnetSettingsOnControllerChange() { nudge(); });
      unsubscribe = typeof result === 'function' ? result : noop;
    } catch (error) {
      unsubscribe = noop;
      try { console.warn('[dsh-tailnet] settings subscribe failed', error); } catch (_) { /* guarded */ }
    }
  }

  function unsubscribeController() {
    const fn = unsubscribe;
    unsubscribe = null;
    if (typeof fn === 'function') {
      try { fn(); } catch (_) { /* guarded */ }
    }
  }

  function restoreFocus() {
    const target = previousFocus;
    previousFocus = null;
    if (!target) return;
    try {
      if (target.isConnected && typeof target.focus === 'function') {
        try { target.focus({ preventScroll: true }); } catch (_) { target.focus(); }
      }
    } catch (_) { /* guarded */ }
  }

  function teardown() {
    openState = false;
    dirtyRef = false;
    notifyReact = null;
    unsubscribeController();
    const oldContainer = container;
    const oldRoot = root;
    const oldMode = rootMode;
    container = null;
    root = null;
    rootMode = '';
    if (oldContainer && oldContainer.parentNode) {
      try { oldContainer.parentNode.removeChild(oldContainer); } catch (_) { /* guarded */ }
    }
    function unmountRoot() {
      try {
        if (oldMode === 'legacy') {
          if (ReactDOM && typeof ReactDOM.unmountComponentAtNode === 'function' && oldContainer) ReactDOM.unmountComponentAtNode(oldContainer);
        } else if (oldRoot && typeof oldRoot.unmount === 'function') {
          oldRoot.unmount();
        }
      } catch (error) {
        try { console.warn('[dsh-tailnet] settings unmount failed', error); } catch (_) { /* guarded */ }
      }
    }
    if (inReactEvent) {
      // Detach immediately; defer root.unmount() until React finishes the event.
      Promise.resolve().then(function () { unmountRoot(); restoreFocus(); });
    } else {
      unmountRoot();
      restoreFocus();
    }
  }

  function close() {
    if (!openState && !container && !root) return;
    teardown();
    const c = controllerOrNull();
    let notified = false;
    if (typeof c.closeSettings === 'function') {
      try { c.closeSettings(); notified = true; } catch (_) { notified = false; }
    }
    if (!notified && typeof options.onClose === 'function') {
      try { options.onClose(); } catch (_) { /* guarded */ }
    }
  }

  function requestCloseFromUI() {
    if (dirtyRef) {
      let discard = true;
      try {
        if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
          discard = window.confirm(t('settings.unsavedConfirm'));
        }
      } catch (_) { discard = true; }
      if (!discard) return;
    }
    inReactEvent = true;
    try { close(); } finally { inReactEvent = false; }
  }

  function open() {
    if (disposed) return false;
    if (openState && container && container.isConnected) {
      nudge();
      return true;
    }
    if (openState) teardown();
    if (!React || !h) {
      try { console.error('[dsh-tailnet] settings: React is unavailable'); } catch (_) { /* guarded */ }
      return false;
    }
    if (!ReactDOM || (typeof ReactDOM.createRoot !== 'function' && typeof ReactDOM.render !== 'function')) {
      try { console.error('[dsh-tailnet] settings: ReactDOM is unavailable'); } catch (_) { /* guarded */ }
      return false;
    }
    if (typeof document === 'undefined' || !document.body) return false;

    previousFocus = document.activeElement || null;
    try {
      ensureStyle();
      container = document.createElement('div');
      container.className = 'dsh-tailnet-settings-container';
      document.body.appendChild(container);
      openState = true;
      subscribeController();
      if (typeof ReactDOM.createRoot === 'function') {
        rootMode = 'createRoot';
        root = ReactDOM.createRoot(container);
        root.render(h(App));
      } else {
        rootMode = 'legacy';
        ReactDOM.render(h(App), container);
      }
      return true;
    } catch (error) {
      try { console.error('[dsh-tailnet] settings open failed', error); } catch (_) { /* guarded */ }
      openState = false;
      try { unsubscribeController(); } catch (_) { /* guarded */ }
      if (root && typeof root.unmount === 'function') {
        try { root.unmount(); } catch (_) { /* guarded */ }
      }
      root = null;
      rootMode = '';
      if (container && container.parentNode) {
        try { container.parentNode.removeChild(container); } catch (_) { /* guarded */ }
      }
      container = null;
      previousFocus = null;
      return false;
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    try { close(); } catch (_) { /* guarded */ }
    try { teardown(); } catch (_) { /* guarded */ }
    removeStyle();
  }

  function refresh() {
    if (disposed) return Promise.reject(new Error('settings disposed'));
    const c = controllerOrNull();
    if (typeof c.refresh !== 'function') return Promise.reject(new Error('controller.refresh is unavailable'));
    let result;
    try { result = c.refresh(); } catch (error) { return Promise.reject(error); }
    return Promise.resolve(result).then(function (value) {
      nudge();
      return value;
    }, function (error) {
      nudge();
      throw error;
    });
  }

  /* ------------------------------------------------------------------ */
  /* React UI                                                            */
  /* ------------------------------------------------------------------ */

  function App() {
    const [tick, setTick] = React.useState(0);
    const [activeTab, setActiveTab] = React.useState('overview');
    const snap = readSnapshot();
    const state = isPlainObject(snap.state) ? snap.state : null;
    const status = snapshotStatus(snap, state);
    const config = normalizeConfig(state && state.config);
    const cfgSignature = configSignature(config);

    const [draft, setDraft] = React.useState(function () { return draftFromConfig(config); });
    const [saving, setSaving] = React.useState(false);
    const [feedback, setFeedback] = React.useState(null);
    const [fieldErrors, setFieldErrors] = React.useState({});
    const [refreshing, setRefreshing] = React.useState(false);
    const [refreshError, setRefreshError] = React.useState(null);
    const [copied, setCopied] = React.useState(null);

    const aliveRef = React.useRef(true);
    const savingRef = React.useRef(false);
    const refreshingRef = React.useRef(false);
    const copyTimerRef = React.useRef(0);
    const modalRef = React.useRef(null);
    const tabRefs = React.useRef({});
    const baselineRef = React.useRef(config);
    const lastSignatureRef = React.useRef(cfgSignature);
    const useLayoutEffect = React.useLayoutEffect || React.useEffect;

    // Adopt external configuration changes; keep untouched edits while the
    // snapshot merely re-emits the same configuration.
    useLayoutEffect(function () {
      if (lastSignatureRef.current === cfgSignature) return;
      lastSignatureRef.current = cfgSignature;
      baselineRef.current = config;
      setDraft(draftFromConfig(config));
      setFieldErrors({});
      setFeedback(null);
    }, [cfgSignature]);

    const currentDraft = lastSignatureRef.current === cfgSignature ? draft : draftFromConfig(config);
    const draftDiff = buildPatch(currentDraft, baselineRef.current || config);
    const draftDirty = Object.keys(draftDiff.patch).length > 0 || Object.keys(draftDiff.errors).length > 0;
    dirtyRef = draftDirty;

    React.useEffect(function () {
      aliveRef.current = true;
      const notifier = function tailnetSettingsNotifier() { setTick(function (n) { return n + 1; }); };
      notifyReact = notifier;
      // Re-read once after mount in case the controller emitted between render
      // and this effect (open() subscribes before the first render flushes).
      setTick(function (n) { return n + 1; });
      const firstTab = tabRefs.current[activeTab] || modalRef.current;
      if (firstTab && typeof firstTab.focus === 'function') {
        try { firstTab.focus({ preventScroll: true }); } catch (_) { try { firstTab.focus(); } catch (__) { /* guarded */ } }
      }
      return function () {
        aliveRef.current = false;
        if (notifyReact === notifier) notifyReact = null;
        if (copyTimerRef.current) {
          try { clearTimeout(copyTimerRef.current); } catch (_) { /* guarded */ }
          copyTimerRef.current = 0;
        }
      };
    }, []);

    React.useEffect(function () {
      function focusableNodes() {
        const rootNode = modalRef.current;
        if (!rootNode) return [];
        const nodes = rootNode.querySelectorAll('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])');
        const list = [];
        for (const node of nodes) {
          if (node.getAttribute('aria-hidden') === 'true') continue;
          if (node.tabIndex < 0) continue;
          if (typeof node.getClientRects === 'function' && node.getClientRects().length === 0) continue;
          list.push(node);
        }
        return list;
      }
      function onKeyDown(event) {
        if (event.isComposing) return;
        if (event.key === 'Escape' || event.key === 'Esc') {
          if (event.altKey || event.ctrlKey || event.metaKey) return;
          event.preventDefault();
          event.stopPropagation();
          requestCloseFromUI();
          return;
        }
        if (event.key !== 'Tab') return;
        const rootNode = modalRef.current;
        if (!rootNode) return;
        const list = focusableNodes();
        if (!list.length) { event.preventDefault(); return; }
        const first = list[0];
        const last = list[list.length - 1];
        const active = document.activeElement;
        if (!rootNode.contains(active)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
          return;
        }
        if (event.shiftKey && active === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
      }
      document.addEventListener('keydown', onKeyDown, true);
      return function () { document.removeEventListener('keydown', onKeyDown, true); };
    }, []);

    const busy = refreshing || status === 'loading';
    const errorDetail = errorText(snap.error);
    const refreshedAt = formatTime(snap.refreshedAt);

    function updateFieldError(field, error) {
      setFieldErrors(function (prev) {
        if (error) {
          if (prev[field] === error) return prev;
          const next = Object.assign({}, prev);
          next[field] = error;
          return next;
        }
        if (!prev[field]) return prev;
        const next = Object.assign({}, prev);
        delete next[field];
        return next;
      });
    }

    function onFieldEdit(field, value) {
      // The manual-host textarea is edited as a string draft field while the
      // error map / baseline use the config key `manualHosts`.
      const stateKey = field === 'manualHosts' ? 'manualHostsText' : field;
      setDraft(function (prev) {
        const next = Object.assign({}, prev);
        next[stateKey] = value;
        return next;
      });
      setFeedback(null);
      if (fieldErrors[field]) updateFieldError(field, errorForField(field, value));
    }

    function onFieldBlur(field, value) {
      if (savingRef.current) return;
      updateFieldError(field, errorForField(field, value));
    }

    function onToggle(field) {
      if (savingRef.current) return;
      setDraft(function (prev) {
        const next = Object.assign({}, prev);
        next[field] = !prev[field];
        return next;
      });
      setFeedback(null);
    }

    function doRefresh() {
      if (refreshingRef.current) return;
      const c = controllerOrNull();
      if (typeof c.refresh !== 'function') {
        setRefreshError(t('settings.refreshUnavailable'));
        return;
      }
      refreshingRef.current = true;
      setRefreshing(true);
      setRefreshError(null);
      let request;
      try { request = c.refresh(); } catch (error) { request = Promise.reject(error); }
      Promise.resolve(request).then(function () {
        refreshingRef.current = false;
        if (!aliveRef.current) return;
        setRefreshing(false);
      }, function (error) {
        refreshingRef.current = false;
        if (!aliveRef.current) return;
        setRefreshing(false);
        setRefreshError(t('settings.refreshFailed', { detail: errorText(error) || t('settings.unknown') }));
      });
    }

    function focusField(field) {
      try {
        const el = document.getElementById(uid + '-' + field);
        if (el && typeof el.focus === 'function') el.focus();
      } catch (_) { /* guarded */ }
    }

    function handleSave() {
      if (savingRef.current) return;
      const c = controllerOrNull();
      if (typeof c.saveConfig !== 'function') {
        setFeedback({ kind: 'error', message: t('settings.saveNotAvailable') });
        return;
      }
      const baseline = normalizeConfig(baselineRef.current || config);
      const result = buildPatch(currentDraft, baseline);
      const errorKeys = Object.keys(result.errors);
      if (errorKeys.length) {
        setFieldErrors(result.errors);
        setFeedback({ kind: 'error', message: t('settings.fixErrors') });
        const order = ['servePort', 'refreshSeconds', 'manualHosts'];
        for (const key of order) {
          if (result.errors[key]) { focusField(key); break; }
        }
        return;
      }
      if (!Object.keys(result.patch).length) {
        setFieldErrors({});
        setFeedback({ kind: 'info', message: t('settings.noChanges') });
        return;
      }
      savingRef.current = true;
      setSaving(true);
      setFeedback(null);
      setFieldErrors({});
      const patch = result.patch;
      Promise.resolve().then(function () { return c.saveConfig(patch); }).then(function (response) {
        if (!aliveRef.current) return;
        savingRef.current = false;
        setSaving(false);
        if (response && response.ok === false) {
          const detail = response.error == null ? '' : errorText(response.error);
          setFeedback({ kind: 'error', message: t('settings.saveFailed', { detail: detail || t('settings.saveFailedGeneric') }) });
          return;
        }
        const merged = Object.assign({}, normalizeConfig(baselineRef.current || baseline), patch);
        baselineRef.current = merged;
        lastSignatureRef.current = configSignature(merged);
        setDraft(draftFromConfig(merged));
        setFieldErrors({});
        setFeedback({ kind: 'saved', message: t('settings.saved') });
      }, function (error) {
        if (!aliveRef.current) return;
        savingRef.current = false;
        setSaving(false);
        setFeedback({ kind: 'error', message: t('settings.saveFailed', { detail: errorText(error) || t('settings.saveFailedGeneric') }) });
      });
    }

    function copyText(key, text) {
      let clipboard;
      try { clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : null; } catch (_) { clipboard = null; }
      if (!clipboard || typeof clipboard.writeText !== 'function') return;
      let request;
      try { request = clipboard.writeText(text); } catch (_) { return; }
      Promise.resolve(request).then(function () {
        if (!aliveRef.current) return;
        setCopied(key);
        if (copyTimerRef.current) { try { clearTimeout(copyTimerRef.current); } catch (_) { /* guarded */ } }
        copyTimerRef.current = setTimeout(function () {
          copyTimerRef.current = 0;
          if (aliveRef.current) setCopied(null);
        }, 1800);
      }, function () { /* clipboard failures stay silent */ });
    }

    function onTabKeyDown(event) {
      const ids = tabs.map(function (tab) { return tab.id; });
      const current = ids.indexOf(activeTab);
      let next = null;
      if (event.key === 'ArrowDown' || event.key === 'ArrowRight') next = ids[(current + 1) % ids.length];
      else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') next = ids[(current - 1 + ids.length) % ids.length];
      else if (event.key === 'Home') next = ids[0];
      else if (event.key === 'End') next = ids[ids.length - 1];
      if (!next) return;
      event.preventDefault();
      setActiveTab(next);
      const target = tabRefs.current[next];
      if (target && typeof target.focus === 'function') {
        try { target.focus(); } catch (_) { /* guarded */ }
      }
    }

    function tabId(id) { return uid + '-tab-' + id; }
    function panelId(id) { return uid + '-panel-' + id; }

    function iconNode(name, size) { return icon(name, size); }

    function pill(tone, label, key) {
      return h('span', { className: 'tn-pill tn-pill--' + tone, key: key, 'data-pill': key || undefined },
        h('span', { className: 'tn-pillDot', 'aria-hidden': 'true' }),
        h('span', null, label)
      );
    }

    function banner(tone, iconName, key, body) {
      return h('div', { className: 'tn-banner tn-banner--' + tone, role: tone === 'error' ? 'alert' : 'status', key: key },
        h('span', { className: 'tn-bannerIcon' }, iconNode(iconName, 15)),
        h('div', { className: 'tn-bannerBody' }, body)
      );
    }

    function refreshButton() {
      return h('button', {
        type: 'button',
        className: 'tn-btn tn-btn--secondary',
        'data-action': 'refresh',
        onClick: doRefresh,
        disabled: busy,
        'aria-busy': busy ? 'true' : undefined,
        title: t('settings.refresh'),
      },
        busy ? h('span', { className: 'tn-spinner', 'aria-hidden': 'true' }) : iconNode('refresh', 14),
        h('span', null, busy ? t('settings.refreshing') : t('settings.refresh'))
      );
    }

    function pageHead(titleKey, introKey, metaNode, actionsNode) {
      return h('div', { className: 'tn-pageHead', key: 'page-head' },
        h('div', { className: 'tn-pageHeadText' },
          h('h3', { className: 'tn-pageTitle' }, t(titleKey)),
          introKey ? h('p', { className: 'tn-pageIntro' }, t(introKey)) : null,
          metaNode || null
        ),
        actionsNode ? h('div', { className: 'tn-pageActions' }, actionsNode) : null
      );
    }

    function staleBanner(key) {
      if (status !== 'error' || !state) return null;
      return banner('error', 'alert', key, [
        h('div', { className: 'tn-bannerTitle', key: 'title' }, t('settings.staleTitle')),
        errorDetail ? h('div', { className: 'tn-bannerText', key: 'detail' }, errorDetail) : null,
        h('button', { type: 'button', className: 'tn-linkBtn', key: 'retry', 'data-action': 'retry', onClick: doRefresh, disabled: busy }, t('settings.retry')),
      ]);
    }

    function refreshErrorBanner(key) {
      if (!refreshError) return null;
      return banner('error', 'alert', key, h('div', { className: 'tn-bannerText' }, refreshError));
    }

    function renderStatePlaceholder(loadingKey, errorTitleKey, errorHintKey) {
      if (status === 'loading' || (!state && !errorDetail && status !== 'error')) {
        return h('div', { className: 'tn-placeholder', 'data-state': 'loading', role: 'status' },
          h('span', { className: 'tn-spinner tn-spinner--lg', 'aria-hidden': 'true' }),
          h('div', { className: 'tn-placeholderTitle' }, t(loadingKey))
        );
      }
      if (status === 'error' || errorDetail) {
        return h('div', { className: 'tn-placeholder', 'data-state': 'error', role: 'alert' },
          h('span', { className: 'tn-placeholderIcon tn-placeholderIcon--error' }, iconNode('alert', 19)),
          h('div', { className: 'tn-placeholderTitle' }, t(errorTitleKey || 'settings.loadError')),
          errorDetail ? h('p', { className: 'tn-placeholderText' }, errorDetail) : null,
          h('p', { className: 'tn-placeholderText' }, t(errorHintKey || 'settings.loadErrorHint')),
          h('button', { type: 'button', className: 'tn-btn tn-btn--secondary', 'data-action': 'retry', onClick: doRefresh, disabled: busy },
            busy ? h('span', { className: 'tn-spinner', 'aria-hidden': 'true' }) : iconNode('refresh', 14),
            h('span', null, t('settings.retry'))
          )
        );
      }
      return h('div', { className: 'tn-placeholder', 'data-state': 'empty' },
        h('div', { className: 'tn-placeholderTitle' }, t('settings.noState')),
        h('button', { type: 'button', className: 'tn-btn tn-btn--secondary', 'data-action': 'retry', onClick: doRefresh, disabled: busy },
          h('span', null, t('settings.retry'))
        )
      );
    }

    /* ---------------- Overview ---------------- */

    function accountBlock(account, key) {
      if (!isPlainObject(account)) {
        return h('div', { className: 'tn-account tn-account--none', key: key },
          h('span', { className: 'tn-accountAvatar', 'aria-hidden': 'true' }, iconNode('user', 13)),
          h('div', { className: 'tn-accountText' },
            h('div', { className: 'tn-accountName' }, t('settings.account.none'))
          )
        );
      }
      const login = textOf(account.loginName).trim();
      const display = textOf(account.displayName).trim();
      const tailnet = textOf(account.tailnet).trim();
      const name = display || login || t('settings.account.title');
      const parts = [];
      if (login && login !== name) parts.push(login);
      if (tailnet) parts.push(t('settings.account.tailnet', { tailnet: tailnet }));
      const initial = (display || login || 'T').charAt(0).toUpperCase();
      return h('div', { className: 'tn-account', key: key },
        h('span', { className: 'tn-accountAvatar', 'aria-hidden': 'true' }, initial),
        h('div', { className: 'tn-accountText' },
          h('div', { className: 'tn-accountName' }, name),
          parts.length ? h('div', { className: 'tn-accountSub' }, parts.join(' · ')) : null
        )
      );
    }

    function backendCard(backend, account) {
      const info = backendInfo(backend);
      const cliPath = backend && typeof backend.cliPath === 'string' ? backend.cliPath.trim() : '';
      const children = [];
      children.push(h('div', {
        className: 'tn-cardHead',
        key: 'head',
        // Keep the CLI location discoverable on hover while connected without
        // spending card space (the narrow card wraps the path badly).
        title: cliPath && info.tone === 'success' ? t('settings.backend.cliPath', { path: cliPath }) : undefined,
      },
        h('h3', { className: 'tn-cardTitle' },
          h('span', { className: 'tn-cardTitleIcon' }, iconNode('gauge', 14)),
          t('settings.backend.title')
        )
      ));
      children.push(h('div', { className: 'tn-statusRow', key: 'status', 'data-backend-tone': info.tone },
        h('span', { className: 'tn-statusDot tn-statusDot--' + info.tone, 'aria-hidden': 'true' }),
        h('div', { className: 'tn-statusText' },
          h('div', { className: 'tn-statusTitle', 'data-backend-label': '' }, t(info.labelKey))
        )
      ));
      if (info.hintKey) children.push(h('p', { className: 'tn-hint', key: 'hint' }, t(info.hintKey)));
      const backendError = backend && backend.error ? localizeErrorCode(backend.error, 'backend') : '';
      const unavailable = !backend || backend.installed === false || backend.state === 'Unavailable';
      // When the CLI is simply absent, the banner + hint already say so; a
      // third "error detail" line only repeats it. Keep details for real CLI
      // failures (timeouts, permissions, bad JSON, ...).
      if (backendError && !unavailable) {
        children.push(h('p', { className: 'tn-detail tn-detail--error', key: 'error' }, t('settings.backend.errorDetail', { detail: backendError })));
      }
      // The path matters while diagnosing a missing/failing CLI; when connected
      // it only adds noise (and wraps badly in the narrow card).
      if (cliPath && info.tone !== 'success') {
        children.push(h('p', { className: 'tn-detail tn-detail--mono', key: 'cli', title: cliPath }, t('settings.backend.cliPath', { path: cliPath })));
      } else if (backend && unavailable && !backendError && info.tone !== 'success') {
        children.push(h('p', { className: 'tn-detail', key: 'cli' }, t('settings.backend.cliMissing')));
      }
      // Without a working CLI there is no account to report; showing "not
      // signed in (maybe)" here is misleading noise next to "not installed".
      if (!unavailable && !(backend && backend.state === 'CLIError')) children.push(accountBlock(account, 'account'));
      return h('div', { className: 'tn-card tn-cardPad tn-statusCard', 'data-card': 'backend' }, children);
    }

    function selfCard(self) {
      function valueOrDash(value) {
        const text = textOf(value).trim();
        return text || '—';
      }
      function infoItem(labelKey, value, key, wide) {
        const missing = !value || value === '—';
        return h('div', { className: 'tn-infoItem' + (wide ? ' tn-infoItem--wide' : ''), key: key },
          h('div', { className: 'tn-infoLabel' }, t(labelKey)),
          h('div', { className: 'tn-infoValue' + (missing ? ' is-missing' : '') }, value)
        );
      }
      return h('div', { className: 'tn-card tn-cardPad', 'data-card': 'self' },
        h('div', { className: 'tn-cardHead' },
          h('h3', { className: 'tn-cardTitle' },
            h('span', { className: 'tn-cardTitleIcon' }, iconNode('laptop', 14)),
            t('settings.self.title')
          )
        ),
        h('div', { className: 'tn-infoGrid' },
          infoItem('settings.self.hostName', valueOrDash(self && (self.hostName || self.name)), 'hostName', true),
          infoItem('settings.self.dnsName', valueOrDash(self && self.dnsName), 'dnsName', true),
          infoItem('settings.self.ip', valueOrDash(self && self.ip), 'ip', false),
          infoItem('settings.self.os', valueOrDash(self && self.os), 'os', false)
        )
      );
    }

    /* ZeroTier: service/network status, joined networks with their IPv4
     * addresses, where this machine's IP belongs, and optional Central
     * discovery. Never offers a token input; the token is env-only. */
    function zerotierCard(zt) {
      const z = isPlainObject(zt) ? zt : {};
      const installed = z.installed === true;
      const running = installed && z.running === true;
      const networks = Array.isArray(z.networks) ? z.networks.filter(isPlainObject) : [];
      const tone = !installed ? 'neutral' : (running ? 'success' : 'warn');
      const labelKey = !installed
        ? 'settings.zerotier.notInstalled'
        : (running ? 'settings.zerotier.connected' : 'settings.zerotier.notConnected');
      const cardState = !installed ? 'not-installed' : (running ? 'connected' : 'not-connected');
      const children = [];
      children.push(h('div', { className: 'tn-cardHead', key: 'head' },
        h('h3', { className: 'tn-cardTitle' },
          h('span', { className: 'tn-cardTitleIcon' }, iconNode('network', 14)),
          t('settings.zerotier.title')
        )
      ));
      children.push(h('div', { className: 'tn-statusRow', key: 'status', 'data-zerotier-tone': tone },
        h('span', { className: 'tn-statusDot tn-statusDot--' + tone, 'aria-hidden': 'true' }),
        h('div', { className: 'tn-statusText' },
          h('div', { className: 'tn-statusTitle', 'data-zerotier-label': '' }, t(labelKey))
        )
      ));

      if (!installed) {
        children.push(h('p', { className: 'tn-hint', key: 'hint' }, t('settings.zerotier.hintNotInstalled')));
      } else {
        if (networks.length > 0) {
          children.push(h('div', { className: 'tn-zerotierNets', key: 'networks' },
            networks.map(function (network, index) {
              const id = textOf(network.id).trim();
              const name = textOf(network.name).trim();
              const label = name || id || 'ZeroTier';
              const rawIps = Array.isArray(network.ips) ? network.ips : [];
              const ips = [];
              for (const rawIp of rawIps) {
                const ip = textOf(rawIp).trim();
                if (ip && ips.indexOf(ip) < 0) ips.push(ip);
              }
              const disconnected = network.status === 'disconnected';
              const line = [h('span', { className: 'tn-zerotierNetLabel', key: 'name' }, label)];
              if (ips.length) {
                line.push(' · ');
                ips.forEach(function (ip, ipIndex) {
                  if (ipIndex > 0) line.push(', ');
                  line.push(h('span', { key: 'ip-' + ipIndex, 'data-zerotier-ip': ip }, ip));
                });
              }
              if (disconnected) line.push(' · ' + t('settings.zerotier.disconnected'));
              return h('p', {
                className: 'tn-detail tn-detail--mono tn-zerotierNet',
                key: 'net-' + (id || index),
                'data-zerotier-network': id || label,
                'data-zerotier-network-name': name || id || label,
                'data-zerotier-status': network.status === 'connected' ? 'connected' : (disconnected ? 'disconnected' : ''),
                'data-zerotier-ips': ips.join(','),
              }, line);
            })
          ));
        }
        if (networks.length === 0) {
          children.push(h('p', { className: 'tn-hint', key: 'hint' }, t('settings.zerotier.hintNoNetworks')));
        } else if (!running) {
          children.push(h('p', { className: 'tn-hint', key: 'hint' }, t('settings.zerotier.hintNotConnected')));
        } else {
          children.push(h('p', { className: 'tn-hint', key: 'hint' },
            tailnetSettingsInlineCode(h, t('settings.zerotier.hintUseIp', { url: 'http://<ZeroTier IP>:3080/' }), ['http://<ZeroTier IP>:3080/'])
          ));
          const central = isPlainObject(z.central) ? z.central : null;
          const scan = isPlainObject(z.scan) ? z.scan : null;
          const scanEnabled = scan !== null && scan.enabled === true;
          const scanCountRaw = scanEnabled ? Number(scan.found) : 0;
          const scanCount = Number.isFinite(scanCountRaw) && scanCountRaw > 0 ? Math.floor(scanCountRaw) : 0;
          let discovery;
          if (scanCount > 0) {
            discovery = {
              kind: 'found',
              text: t('settings.zerotier.discovery.scanFound', { count: scanCount }),
              codes: [],
            };
          } else if (!central || central.configured !== true) {
            discovery = scanEnabled
              ? {
                  kind: 'scan-empty',
                  text: t('settings.zerotier.discovery.scanEmpty', { token: 'ZEROTIER_CENTRAL_TOKEN' }),
                  codes: ['ZEROTIER_CENTRAL_TOKEN'],
                }
              : {
                  kind: 'not-configured',
                  text: t('settings.zerotier.discovery.notConfigured', { token: 'ZEROTIER_CENTRAL_TOKEN' }),
                  codes: ['ZEROTIER_CENTRAL_TOKEN'],
                };
          } else if (central.error === 'auto-disabled') {
            discovery = { kind: 'off', text: t('settings.zerotier.discovery.off'), codes: [] };
          } else if (central.error || central.ok === false) {
            const detail = zeroTierCentralError(central.error) || zeroTierCentralError('unknown');
            discovery = { kind: 'failed', text: t('settings.zerotier.discovery.failed', { error: detail }), codes: [] };
          } else {
            const count = Number(central.discovered);
            const safeCount = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
            discovery = { kind: 'found', text: t('settings.zerotier.discovery.found', { count: safeCount }), codes: [] };
          }
          children.push(h('p', {
            className: ((discovery.kind === 'not-configured' || discovery.kind === 'scan-empty') ? 'tn-hint' : 'tn-detail') + ' tn-zerotierDiscovery',
            key: 'discovery',
            'data-zerotier-central': discovery.kind,
          }, tailnetSettingsInlineCode(h, discovery.text, discovery.codes)));
        }
      }
      const ztError = textOf(z.error).trim();
      if (ztError) {
        children.push(h('p', { className: 'tn-detail tn-detail--error', key: 'error', 'data-zerotier-error': '' },
          t('settings.backend.errorDetail', { detail: ztError })
        ));
      }
      return h('div', {
        className: 'tn-card tn-cardPad tn-statusCard',
        'data-card': 'zerotier',
        'data-zerotier-state': cardState,
      }, children);
    }

    function serveCard(serve, cfg) {
      const s = isPlainObject(serve) ? serve : {};
      const serveState = s.state === 'running' ? 'running' : (s.state === 'inactive' ? 'inactive' : 'unknown');
      const serveTone = serveState === 'running' ? 'success' : (serveState === 'inactive' ? 'warn' : 'neutral');
      const serveLabel = serveState === 'running' ? t('settings.serve.running') : (serveState === 'inactive' ? t('settings.serve.inactive') : t('settings.serve.unknown'));
      const serveHintKey = serveState === 'running' ? 'settings.serve.runningHint' : (serveState === 'inactive' ? 'settings.serve.inactiveHint' : 'settings.serve.unknownHint');
      // Host reports funnel=false on unknown/parse-failure too; only a parsed
      // serve state can say whether Funnel is actually off. Never assert "off"
      // when the status itself is unknown.
      const funnelKnown = (serveState === 'running' || serveState === 'inactive') && typeof s.funnel === 'boolean';
      const funnelTone = !funnelKnown ? 'neutral' : (s.funnel ? 'error' : 'neutral');
      const funnelLabel = !funnelKnown ? t('settings.funnel.unknown') : (s.funnel ? t('settings.funnel.on') : t('settings.funnel.off'));
      const url = typeof s.url === 'string' && s.url.trim() ? s.url.trim() : '';
      const portNumber = Number.isFinite(Number(s.port)) ? Number(s.port) : Number(cfg.servePort);
      const port = Number.isFinite(portNumber) ? portNumber : null;

      const children = [];
      children.push(h('div', { className: 'tn-cardHead', key: 'head' },
        h('h3', { className: 'tn-cardTitle' },
          h('span', { className: 'tn-cardTitleIcon' }, iconNode('server', 14)),
          t('settings.serve.title')
        ),
        h('div', { className: 'tn-pills' },
          pill(serveTone, serveLabel, 'serve'),
          pill(funnelTone, funnelLabel, 'funnel')
        )
      ));
      if (url) {
        children.push(h('div', { className: 'tn-serveUrl', key: 'url' },
          h('span', { className: 'tn-kLabel' }, t('settings.serve.url')),
          h('code', { className: 'tn-url' }, url)
        ));
      } else if (port != null) {
        children.push(h('div', { className: 'tn-serveUrl', key: 'url' },
          h('span', { className: 'tn-kLabel' }, t('settings.serve.port', { port: String(port) }))
        ));
      }
      children.push(h('p', { className: 'tn-hint', key: 'hint' }, t(serveHintKey)));
      const serveError = s.error ? localizeErrorCode(s.error, 'serve') : '';
      if (serveError) children.push(h('p', { className: 'tn-detail tn-detail--error', key: 'error' }, t('settings.serve.detail', { detail: serveError })));
      if (funnelKnown && s.funnel) {
        children.push(h('p', { className: 'tn-warnText', key: 'funnel-warning' }, iconNode('alert', 13), h('span', null, t('settings.funnel.warning'))));
      }
      return h('div', { className: 'tn-card tn-cardPad', 'data-card': 'serve' }, children);
    }

    function hostRow(host, index) {
      const online = host.self ? true : !!host.online;
      // Host labels the self entry with a localized placeholder ("本机"), so
      // prefer the real host name there and let the badge carry the self tag.
      // That also keeps the name consistent when the UI language differs.
      const primary = host.self
        ? (textOf(host.hostName).trim() || textOf(host.name).trim())
        : textOf(host.name).trim();
      const name = primary || textOf(host.dnsName || host.ip).trim() || t('settings.hosts.noName');
      let badge = null;
      if (host.self) badge = h('span', { className: 'tn-badge tn-badge--self' }, t('settings.hosts.selfTag'));
      else if (host.source === 'manual') badge = h('span', { className: 'tn-badge' }, t('settings.hosts.manualTag'));
      else if (host.source === 'zerotier') badge = h('span', { className: 'tn-badge' }, t('settings.hosts.zerotierTag'));
      const seen = {};
      const parts = [];
      function add(value) {
        const text = textOf(value).trim();
        if (!text || seen[text]) return;
        seen[text] = true;
        parts.push(text);
      }
      if (host.hostName && textOf(host.hostName).trim() !== name) add(host.hostName);
      add(host.dnsName);
      add(host.ip);
      add(host.os);
      add(host.networkName);
      if (!textOf(host.networkName).trim()) add(host.networkId);
      return h('div', {
        className: 'tn-hostRow',
        key: host.id != null ? String(host.id) : 'host-' + index,
        'data-host-id': host.id == null ? '' : String(host.id),
        'data-host-name': name,
        'data-online': online ? 'true' : 'false',
        'data-self': host.self ? 'true' : 'false',
        'data-host-source': host.source == null ? '' : String(host.source),
      },
        h('span', { className: 'tn-hostDot' + (online ? ' is-online' : ''), 'aria-hidden': 'true' }),
        h('div', { className: 'tn-hostMain' },
          h('div', { className: 'tn-hostNameLine' },
            h('span', { className: 'tn-hostName' }, name),
            badge
          ),
          parts.length ? h('div', { className: 'tn-hostSub' }, parts.join(' · ')) : null
        ),
        h('span', { className: 'tn-hostState' }, online ? t('settings.hosts.online') : t('settings.hosts.offline'))
      );
    }

    function hostsSection(hosts) {
      const onlineCount = hosts.filter(function (host) { return host.self || host.online; }).length;
      const head = h('div', { className: 'tn-sectionHead', key: 'head' },
        h('h3', { className: 'tn-cardTitle' },
          h('span', { className: 'tn-cardTitleIcon' }, iconNode('server', 14)),
          t('settings.hosts.title')
        ),
        hosts.length ? h('span', { className: 'tn-hostSummary' }, t('settings.hosts.summary', { online: onlineCount, total: hosts.length })) : null
      );
      let body;
      if (!hosts.length) {
        body = h('div', { className: 'tn-empty', key: 'empty' },
          h('span', { className: 'tn-emptyIcon' }, iconNode('network', 22)),
          h('div', { className: 'tn-emptyTitle' }, t('settings.hosts.emptyTitle')),
          h('p', { className: 'tn-emptyText' }, t('settings.hosts.emptyHint'))
        );
      } else {
        body = h('div', { className: 'tn-card tn-hostList', key: 'list' }, hosts.map(hostRow));
      }
      return h('section', { className: 'tn-hosts', key: 'hosts', 'data-section': 'hosts' }, head, body);
    }

    function noticeBanner(notice, index) {
      const level = notice.level === 'error' ? 'error' : (notice.level === 'warn' ? 'warn' : 'info');
      return banner(level, level === 'info' ? 'info' : 'alert', 'notice-' + index,
        h('div', { className: 'tn-bannerText' }, localizeNotice(notice.message))
      );
    }

    function renderOverview() {
      const children = [];
      children.push(pageHead('settings.overview.title', 'settings.overview.intro',
        h('div', { className: 'tn-pageMeta' }, refreshedAt ? t('settings.lastRefreshed', { time: refreshedAt }) : t('settings.neverRefreshed')),
        refreshButton()
      ));
      const refreshBanner = refreshErrorBanner('refresh-error');
      if (refreshBanner) children.push(refreshBanner);
      if (!state) {
        const placeholderKey = 'settings.loading';
        children.push(h('div', { key: 'placeholder' }, renderStatePlaceholder(placeholderKey)));
        return children;
      }
      const stale = staleBanner('stale');
      if (stale) children.push(stale);
      const notices = Array.isArray(state.notices) ? state.notices : [];
      let noticeIndex = 0;
      for (const raw of notices) {
        let notice = null;
        if (typeof raw === 'string') notice = { level: 'info', message: raw };
        else if (isPlainObject(raw) && raw.message != null) {
          notice = { level: raw.level === 'error' || raw.level === 'warn' ? raw.level : 'info', message: textOf(raw.message) };
        }
        if (!notice || !notice.message.trim()) continue;
        children.push(noticeBanner(notice, noticeIndex++));
      }
      const allHosts = Array.isArray(state.hosts) ? state.hosts.filter(isPlainObject) : [];
      const showOffline = config.showOffline !== false;
      const hosts = allHosts.filter(function (host) { return !!host.self || !!host.online || showOffline; });
      let self = isPlainObject(state.self) ? state.self : null;
      if (!self) self = hosts.filter(function (host) { return !!host.self; })[0] || allHosts[0] || null;
      const cards = [];
      const backendNow = isPlainObject(state.backend) ? state.backend : null;
      const ztNow = isPlainObject(state.zerotier) ? state.zerotier : null;
      // With no usable Tailscale CLI the account and Serve/Funnel cards would
      // only repeat "unknown / not installed". Show the guidance banner, the
      // backend status and this computer, then get the host list into view.
      const backendDown = !backendNow || backendNow.installed === false || backendNow.state === 'Unavailable' || backendNow.state === 'CLIError';
      const tailscaleMissing = !backendNow || backendNow.installed === false || backendNow.state === 'Unavailable';
      // When Tailscale is simply absent, a ZeroTier connection can carry the
      // overview: lead with the ZeroTier card instead of nagging about a
      // Tailscale backend the user does not have. With both present, or only
      // Tailscale, the original backend/self grid stays.
      const zeroTierLeads = !!ztNow && ztNow.installed === true && tailscaleMissing;
      if (zeroTierLeads) {
        cards.push(h('div', { className: 'tn-overviewGrid', key: 'overview-top' },
          zerotierCard(ztNow),
          selfCard(self)
        ));
      } else {
        cards.push(h('div', { className: 'tn-overviewGrid', key: 'overview-top' },
          backendCard(state.backend, state.account),
          selfCard(self)
        ));
        if (ztNow) {
          cards.push(h('div', { className: 'tn-zerotierWrap', key: 'zerotier-wrap' }, zerotierCard(ztNow)));
        }
      }
      if (!backendDown) cards.push(h('div', { key: 'serve-wrap' }, serveCard(state.serve, config)));
      cards.push(hostsSection(hosts));
      return children.concat(cards);
    }

    /* ---------------- Settings ---------------- */

    function switchRow(field, labelKey, hintKey) {
      const checked = !!currentDraft[field];
      const label = t(labelKey);
      const hintId = uid + '-' + field + '-hint';
      const switchId = uid + '-' + field + '-switch';
      return h('div', { className: 'tn-toggleRow', key: field },
        h('label', { className: 'tn-toggleText', htmlFor: switchId },
          h('span', { className: 'tn-fieldLabel' }, label),
          h('span', { className: 'tn-fieldHint', id: hintId }, t(hintKey))
        ),
        h('button', {
          type: 'button',
          id: switchId,
          role: 'switch',
          'aria-checked': checked ? 'true' : 'false',
          'aria-label': label,
          'aria-describedby': hintId,
          className: 'tn-switch',
          'data-field': field,
          title: label,
          disabled: saving,
          onClick: function () { onToggle(field); },
        }, h('span', { className: 'tn-switchThumb', 'aria-hidden': 'true' }))
      );
    }

    function numberField(field, labelKey, hintKey, min, max) {
      const id = uid + '-' + field;
      const hintId = id + '-hint';
      const error = fieldErrors[field];
      const label = t(labelKey);
      return h('div', { className: 'tn-field', key: field },
        h('label', { className: 'tn-fieldLabel', htmlFor: id }, label),
        h('input', {
          id: id,
          name: field,
          type: 'number',
          min: min,
          max: max,
          step: 1,
          inputMode: 'numeric',
          className: 'tn-input',
          'data-field': field,
          value: currentDraft[field],
          disabled: saving,
          'aria-invalid': error ? 'true' : undefined,
          'aria-describedby': error ? id + '-error ' + hintId : hintId,
          onChange: function (event) { onFieldEdit(field, event.target.value); },
          onBlur: function (event) { onFieldBlur(field, event.target.value); },
        }),
        error ? h('div', { className: 'tn-fieldError', id: id + '-error', role: 'alert' }, error) : null,
        h('div', { className: 'tn-fieldHint', id: hintId }, t(hintKey))
      );
    }

    function renderSaveBar() {
      let statusNode;
      if (feedback) {
        const iconName = feedback.kind === 'error' ? 'alert' : (feedback.kind === 'saved' ? 'check' : 'info');
        statusNode = h('div', {
          className: 'tn-saveStatus tn-saveStatus--' + feedback.kind,
          role: feedback.kind === 'error' ? 'alert' : 'status',
          'data-feedback': feedback.kind,
        }, iconNode(iconName, 13), h('span', null, feedback.message));
      } else {
        if (draftDirty) {
          statusNode = h('div', { className: 'tn-saveStatus tn-saveStatus--muted' },
            h('span', { className: 'tn-unsavedDot', 'aria-hidden': 'true' }),
            t('settings.unsaved')
          );
        } else {
          statusNode = h('div', { className: 'tn-saveStatus tn-saveStatus--muted' }, t('settings.saveHint'));
        }
      }
      return h('div', {
        className: 'tn-saveBar',
        key: 'savebar',
        'data-save-state': saving ? 'saving' : (feedback ? feedback.kind : 'idle'),
      },
        statusNode,
        h('button', {
          type: 'button',
          className: 'tn-btn tn-btn--primary tn-saveBtn',
          'data-action': 'save',
          'data-saving': saving ? 'true' : 'false',
          disabled: saving || !state,
          'aria-busy': saving ? 'true' : undefined,
          onClick: handleSave,
        },
          saving ? h('span', { className: 'tn-spinner tn-spinner--btn', 'aria-hidden': 'true' }) : null,
          h('span', null, saving ? t('settings.saving') : t('settings.save'))
        )
      );
    }

    function renderSettingsForm() {
      const content = [];
      content.push(pageHead('settings.settings.title', 'settings.settings.intro', null, refreshButton()));
      const stale = staleBanner('stale-settings');
      if (stale) content.push(stale);
      const refreshBanner = refreshErrorBanner('refresh-error-settings');
      if (refreshBanner) content.push(refreshBanner);

      content.push(h('section', { className: 'tn-formSection', key: 'sec-connection' },
        h('h3', { className: 'tn-sectionLabel' }, t('settings.section.connection')),
        h('div', { className: 'tn-card tn-toggleCard' },
          switchRow('autoDiscover', 'settings.autoDiscover.label', 'settings.autoDiscover.hint'),
          switchRow('confirmBeforeOpen', 'settings.confirmBeforeOpen.label', 'settings.confirmBeforeOpen.hint'),
          switchRow('showOffline', 'settings.showOffline.label', 'settings.showOffline.hint')
        )
      ));

      content.push(h('section', { className: 'tn-formSection', key: 'sec-network' },
        h('h3', { className: 'tn-sectionLabel' }, t('settings.section.network')),
        h('div', { className: 'tn-card tn-cardPad' },
          h('div', { className: 'tn-numberGrid' },
            numberField('servePort', 'settings.servePort.label', 'settings.servePort.hint', 1, 65535),
            numberField('refreshSeconds', 'settings.refreshSeconds.label', 'settings.refreshSeconds.hint', 5, 300)
          )
        )
      ));

      const manualId = uid + '-manualHosts';
      const manualHintId = manualId + '-hint';
      const manualError = fieldErrors.manualHosts;
      content.push(h('section', { className: 'tn-formSection', key: 'sec-manual' },
        h('h3', { className: 'tn-sectionLabel' }, t('settings.section.manual')),
        h('div', { className: 'tn-card tn-cardPad tn-manualCard' },
          h('label', { className: 'tn-fieldLabel', htmlFor: manualId }, t('settings.manualHosts.label')),
          h('p', { className: 'tn-fieldHint tn-manualHint', id: manualHintId }, t('settings.manualHosts.hint')),
          h('p', { className: 'tn-warnText tn-manualWarn' },
            iconNode('shield', 13),
            h('span', null, t('settings.manualHosts.warning'))
          ),
          h('textarea', {
            id: manualId,
            name: 'manualHosts',
            className: 'tn-textarea',
            rows: 4,
            spellCheck: false,
            autoCapitalize: 'off',
            autoCorrect: 'off',
            autoComplete: 'off',
            placeholder: t('settings.manualHosts.placeholder'),
            value: currentDraft.manualHostsText,
            disabled: saving,
            'data-field': 'manualHosts',
            'aria-invalid': manualError ? 'true' : undefined,
            'aria-describedby': manualError ? manualHintId + ' ' + manualId + '-error' : manualHintId,
            onChange: function (event) { onFieldEdit('manualHosts', event.target.value); },
            onBlur: function (event) { onFieldBlur('manualHosts', event.target.value); },
          }),
          manualError ? h('div', { className: 'tn-fieldError', id: manualId + '-error', role: 'alert' }, manualError) : null
        )
      ));

      return [h('div', { className: 'tn-scroll', key: 'scroll' }, content), renderSaveBar()];
    }

    function renderSettingsBody() {
      const children = [];
      children.push(pageHead('settings.settings.title', 'settings.settings.intro', null, refreshButton()));
      const refreshBanner = refreshErrorBanner('refresh-error-settings');
      if (refreshBanner) children.push(refreshBanner);
      children.push(h('div', { key: 'placeholder' }, renderStatePlaceholder('settings.form.loading', 'settings.form.unavailableTitle', 'settings.form.unavailableHint')));
      return children;
    }

    /* ---------------- Deployment help ---------------- */

    function codeBlock(key, labelKey, command) {
      const copiedNow = copied === key;
      const label = t(labelKey);
      return h('div', { className: 'tn-codeBlock', key: 'code-' + key },
        h('div', { className: 'tn-codeHead' },
          h('span', { className: 'tn-codeLabel' }, label),
          h('button', {
            type: 'button',
            className: 'tn-copyBtn' + (copiedNow ? ' is-copied' : ''),
            'data-copy': key,
            'aria-label': t('settings.help.copyAria', { label: label }),
            title: t('settings.help.copyAria', { label: label }),
            onClick: function () { copyText(key, command); },
          },
            iconNode(copiedNow ? 'check' : 'copy', 13),
            h('span', null, copiedNow ? t('settings.help.copied') : t('settings.help.copy'))
          )
        ),
        h('pre', { className: 'tn-code', tabIndex: 0 }, h('code', null, command))
      );
    }

    function stepCard(number, titleKey, bodyKey, iconName, codeKey, codeLabelKey, command, sectionKey, bodySnippets) {
      const section = sectionKey || ('step-' + number);
      const bodyText = t(bodyKey);
      return h('section', { className: 'tn-card tn-cardPad tn-stepCard', key: section, 'data-section': section },
        h('div', { className: 'tn-stepHead' },
          h('span', { className: 'tn-stepNum', 'aria-hidden': 'true' }, String(number)),
          h('span', { className: 'tn-stepIcon' }, iconNode(iconName, 15)),
          h('h3', { className: 'tn-stepTitle' }, t(titleKey))
        ),
        h('p', { className: 'tn-stepBody' }, bodySnippets ? tailnetSettingsInlineCode(h, bodyText, bodySnippets) : bodyText),
        codeKey ? codeBlock(codeKey, codeLabelKey, command) : null
      );
    }

    function calloutCard(kind, iconName, titleKey, itemKeys, dataSection) {
      return h('section', { className: 'tn-card tn-cardPad tn-callout tn-callout--' + kind, key: dataSection, 'data-section': dataSection },
        h('div', { className: 'tn-calloutHead' },
          h('span', { className: 'tn-calloutIcon' }, iconNode(iconName, 15)),
          h('h3', { className: 'tn-calloutTitle' }, t(titleKey))
        ),
        h('ul', { className: 'tn-bullets' },
          itemKeys.map(function (key) { return h('li', { key: key }, t(key)); })
        )
      );
    }

    function helpSubhead(section, headingKey, introKey) {
      return h('div', { className: 'tn-helpSubhead', key: section + '-head', 'data-section': section },
        h('h3', { className: 'tn-helpSubheadTitle' }, t(headingKey)),
        h('p', { className: 'tn-helpSubheadText' }, t(introKey))
      );
    }

    function renderHelp() {
      const children = [];
      const quickSnippets = ['web / dsh-tailnet-web', 'TCP 3080', '3081', '/24', 'http://<ZeroTier IP>:3080/', 'owner', 'DSH Desktop'];
      const ztSnippets = ['<ZEROTIER-IP>', 'ZEROTIER_CENTRAL_TOKEN', 'zerotier-cli listnetworks', '0.0.0.0', 'http://<ZEROTIER-IP>:3080/', 'http://<ZEROTIER-IP>:3080', 'TCP 3080', 'ZEROTIER_SCAN=0', 'DSH_TAILNET_AUTOSERVE=0'];
      children.push(pageHead('settings.help.title', 'settings.help.intro'));
      children.push(helpSubhead('quick', 'settings.help.quick.heading', 'settings.help.quick.intro'));
      children.push(stepCard(1, 'settings.help.quick.step1.title', 'settings.help.quick.step1.body', 'server',
        null, null, null, 'quick-step-1', quickSnippets));
      children.push(stepCard(2, 'settings.help.quick.step2.title', 'settings.help.quick.step2.body', 'shield',
        null, null, null, 'quick-step-2', quickSnippets));
      children.push(stepCard(3, 'settings.help.quick.step3.title', 'settings.help.quick.step3.body', 'laptop',
        null, null, null, 'quick-step-3', quickSnippets));
      children.push(helpSubhead('zerotier', 'settings.help.zerotier.heading', 'settings.help.zerotier.intro'));
      children.push(stepCard(1, 'settings.help.zerotier.step1.title', 'settings.help.zerotier.step1.body', 'network',
        TAILNET_SETTINGS_ZEROTIER_COPY_KEY, 'settings.help.zerotier.command.label', TAILNET_SETTINGS_ZEROTIER_COMMAND,
        'zerotier-step-1', ztSnippets));
      children.push(stepCard(2, 'settings.help.zerotier.step2.title', 'settings.help.zerotier.step2.body', 'laptop',
        null, null, null, 'zerotier-step-2', ztSnippets));
      children.push(helpSubhead('tailscale', 'settings.help.tailscale.heading', 'settings.help.tailscale.intro'));
      children.push(stepCard(1, 'settings.help.step1.title', 'settings.help.step1.body', 'terminal', 'dsh', 'settings.help.dsh.label', TAILNET_SETTINGS_DSH_COMMAND));
      children.push(stepCard(2, 'settings.help.step2.title', 'settings.help.step2.body', 'server', 'serve', 'settings.help.serve.label', TAILNET_SETTINGS_SERVE_COMMAND));
      children.push(stepCard(3, 'settings.help.step3.title', 'settings.help.step3.body', 'laptop', null, null, null));
      children.push(calloutCard('warn', 'shield', 'settings.help.security.title', [
        'settings.help.security.1', 'settings.help.security.2', 'settings.help.security.3',
        'settings.help.security.4', 'settings.help.security.5', 'settings.help.security.6',
        'settings.help.security.7', 'settings.help.security.8',
      ], 'security'));
      children.push(calloutCard('info', 'info', 'settings.help.limits.title', [
        'settings.help.limits.1', 'settings.help.limits.2', 'settings.help.limits.3', 'settings.help.limits.4',
        'settings.help.limits.5', 'settings.help.limits.6', 'settings.help.limits.7', 'settings.help.limits.8',
      ], 'limits'));
      return children;
    }

    /* ---------------- Shell ---------------- */

    const isSettingsForm = activeTab === 'settings' && !!state;
    let tabBody;
    if (activeTab === 'overview') tabBody = renderOverview();
    else if (activeTab === 'settings') tabBody = isSettingsForm ? renderSettingsForm() : renderSettingsBody();
    else tabBody = renderHelp();

    void tick;

    return h('div', {
      className: 'dsh-tailnet-settings',
      'data-dsh-tailnet': 'settings',
      'data-snapshot-status': status,
      'data-active-tab': activeTab,
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': titleId,
      ref: modalRef,
      onClick: function (event) { if (event.target === event.currentTarget) requestCloseFromUI(); },
    },
      h('div', { className: 'tn-panel', role: 'document', tabIndex: -1 },
        h('div', { className: 'tn-header' },
          h('div', { className: 'tn-headingWrap' },
            h('span', { className: 'tn-brandMark', 'aria-hidden': 'true' }, iconNode('network', 16)),
            h('h2', { className: 'tn-title', id: titleId }, t('settings.title'))
          ),
          h('button', {
            type: 'button',
            className: 'tn-iconBtn tn-closeBtn',
            'aria-label': t('settings.close'),
            title: t('settings.close'),
            'data-action': 'close',
            onClick: requestCloseFromUI,
          }, iconNode('close', 16))
        ),
        h('div', { className: 'tn-nav', role: 'tablist', 'aria-orientation': 'vertical', 'aria-label': t('settings.tablistAria') },
          h('div', { className: 'tn-navList' },
            tabs.map(function (tab) {
              const active = activeTab === tab.id;
              return h('button', {
                key: tab.id,
                type: 'button',
                role: 'tab',
                id: tabId(tab.id),
                'aria-selected': active ? 'true' : 'false',
                'aria-controls': panelId(tab.id),
                tabIndex: active ? 0 : -1,
                className: 'tn-navItem' + (active ? ' is-active' : ''),
                'data-tab': tab.id,
                'data-active': active ? 'true' : 'false',
                ref: function (el) { if (el) tabRefs.current[tab.id] = el; },
                onClick: function () { setActiveTab(tab.id); },
                onKeyDown: onTabKeyDown,
              },
                h('span', { className: 'tn-navIcon' }, iconNode(tab.icon, 16)),
                h('span', { className: 'tn-navLabel' }, t(tab.labelKey))
              );
            })
          )
        ),
        h('div', {
          className: 'tn-content' + (isSettingsForm ? ' tn-content--form' : ''),
          role: 'tabpanel',
          id: panelId(activeTab),
          'aria-labelledby': tabId(activeTab),
          tabIndex: 0,
          'data-tabpanel': activeTab,
        }, tabBody)
      )
    );
  }

  return {
    open: open,
    close: close,
    isOpen: function () { return !!(openState && container && container.isConnected); },
    dispose: dispose,
    refresh: refresh,
  };
}
