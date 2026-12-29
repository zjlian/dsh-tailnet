# 复审教训与防回归清单

> 来源：本仓库合并历史与 Review Agent 评论（重点 PR #21–#81）。目的不是列功劳，而是让下一次改动少踩同样的坑。能写成测试的优先补测试；测试覆盖不了的边界写进 [docs/VERIFICATION.md](VERIFICATION.md) 的「未验证 / 限制」。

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

- **skip 探测不要依赖可能超时的 PowerShell 冷启动。** 3 个 Windows-only 测试文件原先各自用 5s `spawnSync('powershell.exe', … 'exit 0')` 判断能不能跑；并发测试负载下冷启动超时会让对应文件判定 `windowsPowerShell=false`，其 Windows 用例静默 skip（三个文件共 9 个用例；本地观察到 181+8 / 184+5 / 185+4）。现在共享 `test/host/powershell-test-helper.mjs` 用 `where.exe powershell.exe` 查 PATH；PATH 中能找到 PowerShell 但跑不起来时，让真实测试失败，不再静默跳过。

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

## 9. PR #45–#50 复审补充

- **修 lint 发现要保留原语义。** PR #45 初版为消除 `no-useless-escape`，把 `discovery.js` 的 `(?=\s*[,\}\]])` 一起改成了 `(?=\s*[,}])`，看似只删反斜杠，实际把 `]` 也从字符类里删了；reviewer 恢复为 `(?=\s*[,}\]])`（只删 `\}`，保留 `\]`）。做法：字符类只删多余的反斜杠本身，不改变成员集合；`wrapBigUserIds` 已加 `]` 分隔符断言。
- **lockfile 要锁官方源。** 本地生成的 `package-lock.json` 会带当前 npm registry（PR #45 初版全是 `registry.npmmirror.com`）。入仓前让所有 `resolved` 指向 `https://registry.npmjs.org/`，并用全新 npm cache 实跑 `npm ci`；reviewer 会逐包核对版本与 integrity 未变。
- **workflow 顶层 `permissions` 会授予所有 job。** 发布链路的 `id-token: write` 只放在 `publish` job（`verify` 继承 `contents: read`），checkout 设 `persist-credentials: false`；发布前加无 OIDC 的 `verify` job 跑 `npm ci`/test/build/lint（PR #48/#49），并写清它只覆盖 Ubuntu、不含 Windows-only 用例。
- **模态打开后 DOM 仍会变。** 只对打开时的 `body` 子节点设 `inert` 会漏掉后续 portal；用 MutationObserver 跟踪新增并在关闭时 disconnect、按原值恢复（#46）。已记录节点被外部清 `inert` 后移除重插也要重新设 `inert`；回归测试要断言 observer disconnect（#47）。
- **不要用一次性的文档措辞代替验证。** 发布 run 结果写清「verify 通过；publish job 成功执行，发布步骤因版本已存在而跳过」；真正 OIDC 发布仍需下次版本 bump 验证（#50）。

## 10. PR #61–#64 复审补充（i18n 重复 key、状态路由错误分支）

- **对象字面量会静默吞掉重复 key，求值后的 `Object.keys` 查不出来。** PR #61 的字典测试在求值前按源码文本统计声明 key 数，再与求值后的 key 数比较；初始正则只认行首，reviewer 指出同一行写两个 `"a": 1, "a": 2` 会漏检，PR #62 改为匹配行首或逗号后的带引号 key，并对「复制一行」与「同一行重复」各做一次负对照。文本扫描只覆盖当前「每行/逗号后带引号 key」的写法；若未来文案值里出现形似 key 的文本，需要改用 AST 或更严格的解析。文档措辞也要与断言的时机一致：写「求值前统计声明 key 数，再与求值后的 key 数比较」，不要写成「求值前就会失败」（#61 审阅修正）。
- **错误分支要按「每个失败点」逐个断言不泄露。** `createStateHandler` 的 `getState` 抛错 → `getFallbackState` 成功；fallback 也抛错 → 500；peer 的 `principal` getter 抛错 → 外层 catch 500——三处都用 fake service/response 直接调 handler 覆盖，且 500 要同时断言不泄露当次触发的所有异常文本（`state exploded` / `fallback exploded` / `peer exploded`，#63 → #64 的复审补充）。只断言最后抛出的异常，会漏掉先触发错误文本的泄露。
- **覆盖率补测优先补在最相关用例，测试数量本身不是目标。** #63/#64 都在现有 inspection 异常用例末尾追加 handler 断言，用例总数保持 190；用单文件覆盖率核实 routes.js 88.73% → 92.00% → 92.73%（104–109、111–113、116–117）。reviewer 的变异负对照（把 `getFallbackState` 临时改成 `state=null` 应让用例失败）用来确认断言真的押在该路径上。

## 11. DSH 升级后的兼容冒烟（PR #68）

- **新 DSH pre-release 先隔离冒烟，不动本机 Desktop。** DSH 0.4.0-rc.1（当时 npm `next`，2026-12-27 起 `latest` 也是它）带有 Cordis 服务键分隔符 `.`→`:`、`ctx.on()` 仅接受 EventOptions 等插件 API 变更。做法：临时 `DSH_HOME` 里安装 `@deepseek-ai/dsh@0.4.0-rc.1`，`dsh plugin --profile web add <本地 worktree>`（link 到要测的代码）后 `dsh web --no-open --port <临时端口>`；用日志里的 token 登录后 curl `/__dsh_tailnet/info`、`/state`（匿名 401 / 登录 200 / 错方法 405）与 `/config` 往返，再看 `/` 是否含 `dsh-tailnet/client.js`，以及 ego-browser 里侧栏有没有「我的 DSH」。
- **记录只写实际测到的边界。** 只在 `dsh web` 上做了冒烟，就写「`dsh web` 兼容冒烟」，并明说 Desktop 0.4.0（WebView、3081 自动登录、进程内代理、Tailscale Serve 探测）未真机复测；审阅也按同一口径复现。
- **两个环境小坑。** 本机 Node 25.9.0 不满足 0.4.0-rc.1 的 engines（`^24.22.3 || >=26.13.1`）：`npm install --ignore-engines` 有警告但 `dsh web` 可运行；当时 `dsh plugin --profile web add dsh-tailnet` 解析到 0.6.8（当时 npmjs 上已是 0.6.10，现为 0.6.12；0.6.8 应为镜像/缓存旧版本所致），要测当前 main 应直接 `add <worktree>`（生成为 `link:`）。
- **`latest` 每次前移都要重测，不只测第一个 rc。** 0.4.0-rc.2 虽只是权限与分叉按钮的 bugfix，但 npm `latest` 已指向它（2026-12-29）；仍用同一套隔离冒烟确认 `dsh web` 的路由、配置往返与侧栏可用，再同步 README / VERIFICATION 的「当前 latest」口径。
- **重复冒烟先清掉上一次的测试进程。** 上次遗留的 `dsh web` 会占住临时端口（`EADDRINUSE: 127.0.0.1:39082`）并锁住 `node_modules` 原生文件（`npm install` 报 `EBUSY: rename ... dsh-cua-windows`）。先用 `Get-NetTCPConnection -LocalPort <端口>` 与 `Win32_Process` 命令行确认是本仓库 `_test` 目录的测试进程再结束；用 `taskkill /T /F` 结束整棵进程树后再起新服务，并在结束时确认端口已释放。

## 12. PR #69–#76 复审补充（供应链固定、对外简介）

- **GitHub Actions 固定到完整 commit SHA（PR #72）。** `ci.yml` / `publish.yml` 的 `actions/checkout@v7`、`actions/setup-node@v7` 共 8 处改为 40 位 commit SHA（行内注释 v7.0.1 / v7.2.0），防上游 tag 被改指向；升级时 SHA 与注释一起改。用 `git ls-remote` 核对 v7 与版本 tag 同 SHA，PR CI 在固定 SHA 下 success 证明可用。
- **对外简介只留「做什么、在哪、一句风险」。** PR #75 把 `locale/zh.json` 的 `meta.description` 从 533 字砍到 118 字、`locale/en.json` 从 1071 到 262 字符，并同步 npm 简介；端口、环境变量、代理、自动登录等细节留在 README。数量词要写全：「同一 Tailscale 账号或同一 ZeroTier 网络」（PR #76）。
- **无人引用的导出别留着（PR #71）。** 全仓扫 export 发现 `LEGACY_MIRRORED_PROFILE` 只在声明处出现、`isLegacyAutoServedProfile()` 又内联同字面量 → 改为引用常量，并在现有测试断言常量值（用例数仍 190）。
- **复审 nit 小步跟进：** #69→#70、#73→#74、#75→#76。每个 follow-up 只改对应文案/文档并同步 VERIFICATION。`SECURITY.md` 只有 reviewer 启用 GitHub Private vulnerability reporting 后才能写「已启用」；不要写不可达的「直接私信」fallback。
