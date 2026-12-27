# Security Policy / 安全策略

## 报告漏洞

请不要在公开 issue 中披露漏洞细节。优先使用 GitHub 的私有报告渠道：打开仓库的 **Security → Report a vulnerability**（如果该入口不可用，请直接私信 [@zjlian](https://github.com/zjlian)）。

请尽量包含：受影响版本与场景、复现步骤、影响（例如 token 泄露、越权访问），以及可选的修复建议。

## 支持范围

- 适用：最新发布版本与 `main` 分支上尚未公开的安全问题。
- 不适用：需要本机管理员/物理访问的问题；由 DSH、Tailscale、ZeroTier、浏览器等外部软件造成且非本插件引入的问题；没有可复现证据的猜测。
- 本插件把远端 DSH 的访问等同于该机器的 owner 权限，安全边界见 [README 的「安全边界」](README.md#安全边界)。

## 处理

确认后会尽快修复，并在修复发版后公开说明（感谢方式尊重报告者意愿）。
