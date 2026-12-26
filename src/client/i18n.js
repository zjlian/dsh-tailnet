/* dsh-tailnet · client dictionaries. Kept as a fragment and concatenated into client.js. */

const TAILNET_NS = 'dsh-tailnet';
// Browsing-context name used by the Web fallback (a named tab) and read by the
// remote page. It survives the anonymous login page, which does not boot plugins.
const TAILNET_HOST_VIEW_NAME = 'dsh-tailnet-host-view';

const TAILNET_EN = {
  'group.title': 'My DSH',
  'group.aria': 'My DSH machines',
  'group.settings': 'My DSH settings',
  'footer.settings': 'My DSH settings',
  'host.this': 'This computer',
  'status.online': 'Online',
  'status.offline': 'Offline',
  'status.loading': 'Reading network status…',
  'hint.unavailable': 'Tailscale not installed · Open settings',
  'hint.notRunning': 'Tailscale not connected · Open settings',
  'hint.cliError': 'Cannot read Tailscale status · Open settings',
  'hint.fetchError': 'Cannot reach the local network service · Open settings',
  'hint.noRemotes': 'No other machines found',
  'hint.autoDiscoverOff': 'Automatic discovery is off · Open settings',
  'hint.allOfflineHidden': 'Offline machines hidden · Open settings',
  'hint.zerotierNotConnected': 'ZeroTier not connected · Open settings',
  'hint.unavailableBoth': 'Tailscale / ZeroTier not installed · Open settings',
  'toast.offline': '{name} is offline. Its remote DSH cannot be opened.',
  'toast.self': 'You are already on this computer.',
  'toast.noBridge': 'This environment does not support the full-screen remote view.',
  'toast.popupBlocked': 'The browser blocked the new tab. Allow pop-ups and try again.',
  'toast.invalidUrl': 'The remote address is invalid.',
  'toast.openFailed': 'Cannot open the remote DSH: {detail}',
  'confirm.title': 'Open remote DSH?',
  'confirm.body': 'This connects to {name} and shows that machine’s own DSH Web UI in the current window.',
  'confirm.target': 'Target: {url}',
  'confirm.warning': 'Opening it gives you that machine’s DSH permissions, including file access and command execution. Only open machines you trust.',
  'confirm.cancel': 'Cancel',
  'confirm.open': 'Open',
  'hostview.region': 'Remote DSH: {name}',
  'hostview.back': 'Back to this computer',
  'hostview.connecting': 'Connecting to {name}…',
  'hostview.loading': 'Loading the remote DSH…',
  'hostview.loginHint': 'If the remote asks you to sign in, do it inside this view. The sign-in is reused for this host’s partition.',
  'hostview.failedTitle': 'Could not load the remote DSH',
  'hostview.failedHint': 'Make sure the remote DSH is online and reachable: if the remote machine is on Windows + ZeroTier, its plugin exposes that Desktop automatically; or use Tailscale Serve or a manual DSH Web as described in Deployment help.',
  'hostview.retry': 'Retry',
  'hostview.errorCode': 'Error {code}',
  'hostview.status.connecting': 'Connecting',
  'hostview.status.loading': 'Loading',
  'hostview.status.ready': 'Connected',
  'hostview.status.failed': 'Failed',
  'hostview.err.connectionRefused': 'The connection was refused. The remote DSH may not be running.',
  'hostview.err.nameNotResolved': 'The remote host name could not be resolved. Check Tailscale / ZeroTier connectivity and DNS.',
  'hostview.err.timeout': 'The connection timed out. Check Tailscale / ZeroTier connectivity and the remote firewall.',
  'hostview.err.cert': 'The HTTPS certificate could not be verified. If using Tailscale Serve, check the Serve certificate and system trust.',
  'hostview.err.network': 'The network is unavailable.',
  'hostview.err.generic': 'The remote page failed to load (error {code}).',
};

const TAILNET_ZH = {
  'group.title': '我的 DSH',
  'group.aria': '我的 DSH 主机',
  'group.settings': '我的 DSH 设置',
  'footer.settings': '我的 DSH 设置',
  'host.this': '本机',
  'status.online': '在线',
  'status.offline': '离线',
  'status.loading': '正在读取网络状态…',
  'hint.unavailable': 'Tailscale 未安装 · 查看设置',
  'hint.notRunning': 'Tailscale 未连接 · 查看设置',
  'hint.cliError': '无法读取 Tailscale 状态 · 查看设置',
  'hint.fetchError': '无法连接本机网络服务 · 查看设置',
  'hint.noRemotes': '未发现其他设备',
  'hint.autoDiscoverOff': '自动发现已关闭 · 查看设置',
  'hint.allOfflineHidden': '离线设备已隐藏 · 查看设置',
  'hint.zerotierNotConnected': 'ZeroTier 未连接 · 查看设置',
  'hint.unavailableBoth': 'Tailscale / ZeroTier 未安装 · 查看设置',
  'toast.offline': '{name} 当前离线，无法打开远端 DSH',
  'toast.self': '当前就在本机',
  'toast.noBridge': '当前环境不支持整屏远端视图',
  'toast.popupBlocked': '浏览器拦截了新标签页，请允许弹窗后再试',
  'toast.invalidUrl': '远端地址无效，无法打开',
  'toast.openFailed': '无法打开远端 DSH：{detail}',
  'confirm.title': '打开远端 DSH？',
  'confirm.body': '将连接 {name}，并在当前窗口显示那台机器自己的 DSH WebUI。',
  'confirm.target': '目标：{url}',
  'confirm.warning': '打开后，你将获得那台机器的 DSH 权限（可读写文件、执行命令）。请只打开你信任的设备。',
  'confirm.cancel': '取消',
  'confirm.open': '打开',
  'hostview.region': '远端 DSH：{name}',
  'hostview.back': '返回本机',
  'hostview.connecting': '正在连接 {name}…',
  'hostview.loading': '正在加载远端 DSH…',
  'hostview.loginHint': '如果远端要求登录，请在这个视图里完成；之后会在此主机分区内复用登录状态。',
  'hostview.failedTitle': '无法加载远端 DSH',
  'hostview.failedHint': '请确认远端 DSH 在线且可达：若对方是 Windows + ZeroTier，其插件会自动暴露那台机器的 DSH Desktop；也可按「部署帮助」使用 Tailscale Serve 或手动启动 DSH Web。',
  'hostview.retry': '重试',
  'hostview.errorCode': '错误码 {code}',
  'hostview.status.connecting': '连接中',
  'hostview.status.loading': '加载中',
  'hostview.status.ready': '已连接',
  'hostview.status.failed': '加载失败',
  'hostview.err.connectionRefused': '连接被拒绝，远端 DSH 可能没有启动。',
  'hostview.err.nameNotResolved': '无法解析远端主机名，请检查 Tailscale / ZeroTier 连接与 DNS 设置。',
  'hostview.err.timeout': '连接超时，请检查 Tailscale / ZeroTier 连接与远端防火墙。',
  'hostview.err.cert': 'HTTPS 证书校验失败；如使用 Tailscale Serve，请检查 Serve 证书与系统信任。',
  'hostview.err.network': '网络不可用。',
  'hostview.err.generic': '远端页面加载失败（错误 {code}）。',
};

function tailnetTranslate(table, key, vars) {
  let text = table[key];
  if (typeof text !== 'string') text = key;
  if (vars && typeof vars === 'object') {
    for (const name of Object.keys(vars)) {
      text = text.split('{' + name + '}').join(String(vars[name]));
    }
  }
  return text;
}
