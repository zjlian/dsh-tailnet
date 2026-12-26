# 复审教训与防回归清单

> 来源：本仓库合并历史与 Review Agent 评论（重点 PR #21–#44）。目的不是列功劳，而是让下一次改动少踩同样的坑。能写成测试的优先补测试；测试覆盖不了的边界写进 [docs/VERIFICATION.md](VERIFICATION.md) 的「未验证 / 限制」。

## 1. 测试要锁住「真实接线」

- **只测 helper 会漏掉接线回归。** PR #40 的旧测试对哈希 helper 很完整，但删掉 spawn 参数里的 `-ScriptHash`、或关掉两处 `Test-ScriptHash` 判失败后，172/172 仍然全绿；reviewer 的变异测试证明了三处接线都没被锁住。
- **做法：** 断言真实边界——`spawn` 收到的 args 解码后逐字节等于 builder 输出；`promptFirewallAccess` / `promptAutoLoginConsent` 用 fake `spawnImpl` 捕获；对 exit code、错误框、consent 文件等副作用一并断言。
- 平台专属代码必须在对应平台真实运行（Windows PowerShell 5.1 走 `windows-latest` job，Linux 下 skip 不代表覆盖）。新增测试文件要确认进了 CI job，而不是只在本机跑过。
- 反向测试（去掉关键参数 / 关掉 fail-closed 检查 / 改坏返回值）应能让测试失败；否则测试可能恒真。

## 2. 安全声明不能超过机制覆盖范围

- **哈希校验不等于防篡改。** 旧方案在 UAC 弹窗前校验 `%TEMP%` 脚本，但 `Start-Process -Verb RunAs -Wait` 等待期间管理员子进程还会 `-File $PSCommandPath` 重读；父进程的校验覆盖不到这个窗口，且校验函数本身也在可替换脚本里。
- **首选不可变数据流。** 现在提示与提权载荷都经 `-EncodedCommand` 传入，`Start-Process` 只收内存里的 Base64，不再有可替换的临时脚本文件；编码长度也要留余量（`MAX_PROMPT_CIDRS = 48`，见 PR #42）。
- **fail closed 要连带副作用。** 校验失败不只是 exit code：绝不能调用提权入口、不能写 consent、不能先写误导日志或提示。
- **文档如实写边界。** 同用户恶意进程仍可在提示启动前伪造自己的 UAC 提示或替换 `powershell.exe`；这类系统层限制应写在「未验证 / 限制」，不要用“极小竞态”“彻底解决”之类措辞。
- **默认最小暴露。** 令牌不进日志/错误文本/确认弹窗（含嵌套 query 与畸形 URL）；3081 只接受 `Host: <本机 ZeroTier IP>:3081`；防火墙只放行 ZeroTier 子网；token 响应体 4 KiB 上限。

## 3. 异步状态的快照、失效与取消

- `useSyncExternalStore` 用 `Object.is`：`getState()` 始终返回同一个 snapshot 对象时，`setLocale()` 即使 emit 也不触发重渲染（PR #38）。状态更新要生产新对象/新字段，并写回归测试。
- 写操作（保存配置、切换语言等）后要主动失效在途缓存/复用 Promise，否则保存后的第一次 GET/刷新会拿到旧值（配置保存竞态、`refreshPromise`）。
- 跨 `await` 的流程先快照 generation/当前上下文；关闭、dispose、取消、超时之后返回的旧结果必须忽略（hostview lease、自动启动取消、扫描缓存、in-flight inspection 都是同类问题）。
- 卸载/更新时要清定时器、取消未启动步骤，并停止整棵子进程树；Cordis 的 disposer 要注册到 `ctx.effect`，返回的函数不会被收集。

## 4. Windows / PowerShell 5.1 的坑

- `-EncodedCommand` 要求 UTF-16LE Base64，且不能带 BOM（带 BOM 会 exit 1）；用于 `-File` 的脚本又需要 BOM。共享 `encodePowerShellCommand` 负责去 BOM。
- `-EncodedCommand` 过长会撞 Windows 约 32767 字符的命令行上限：给可增长输入设上限并用测试守住编码长度（PR #42）。
- 别依赖可能被宿主 `PSModulePath` 影响的 cmdlet；能用 .NET API 就用 .NET。测试直接调真实 `powershell.exe`，覆盖引号、中文、换行与 stub 函数覆盖顺序。
- 注意 PowerShell 函数返回值：`Write-Output` 会污染返回值（例如 `$proc = Start-ElevatedProcess ...`）；测试 stub 用 `[Console]::Out.WriteLine`。
- 换行用 `[Environment]::NewLine`；正则/字符串里的反斜杠按 PowerShell 语义实际跑过再提交。

## 5. 代理、头部与 URL 的顺序

- 先清理 hop-by-hop 头再改写 Host/Origin/Referer；否则恶意 `Connection: host` 会把刚注入的头删掉（PR #24）。
- Location 等重定向 URL 由请求 Host 派生，不能信任上游或回退默认；旧连接行为（`agent: false`、`Connection: close`）会破坏 keep-alive（PR #21）。
- 脱敏规则要单一来源并覆盖所有 secret key（`token/secret/api_key/key/auth` 等）、大小写与畸形 URL 回退；错误对象、嵌套 query、日志都算数据出口。

## 6. 资源有界、分配公平、复用常量

- 全局 254 个扫描候选按 adapter 顺序消耗，会让后面的 ZeroTier 网段几乎拿不到名额；改为跨网段 round-robin（PR #39）。
- 主机列表 40 上限、提示 CIDR 48 上限、令牌响应 4 KiB：用户规模可增长的输入都要有上界，并在 UI/文档说明截断行为。
- 同一语义的常量（端口、规则名、扫描上限、默认 config）只保留一处来源；重复实现容易漂移（IPv4 工具曾重复）。

## 7. 提交前验证与文档

- `npm test` 的 Windows 全量数字、Linux 的 pass/skip 预计数、构建后 `client.js` 是否无 diff、`git diff --check` 的结果，要与 PR 正文/`docs/VERIFICATION.md` 一致，并由 reviewer 复核。
- 修改 `src/client/*` 必须 `npm run build` 并提交 `client.js`；若出现 stat-only 的假 `M client.js`，`git add` 刷新 index 后确认 hash 未变。
- 合并 main 后要重跑测试并更新计数；PR 标题/正文过时会被要求同步（以最新 head 为准）。
- 「未验证 / 限制」不是免责口号，要写清楚到底没验证什么、有什么已知边界。

## 8. 自动化现状与缺口

- ESLint 已完成最小接入：`eslint.config.js` 使用 `@eslint/js` recommended + `globals`；`npm run lint` 走 Linux CI 的 `test` job。范围是 host/tests/scripts 与构建后的 `client.js`（`src/client/*` 是共享顶层名的拼接片段，不单独 lint）；有意关闭 `no-control-regex`（清洗控制字符的正则），`no-empty` 允许空 catch。首次接入修掉了 22 个发现（未用 helper/变量、无用初值、测试里失效的 Windows 路径转义）。
- 尚未启用 type-aware 的 `no-floating-promises`；真实 UAC 点击、真实 Tailscale/ZeroTier Central 账号、macOS/Linux 视觉矩阵等仍不可自动化，继续保留在限制清单。
