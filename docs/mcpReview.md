# GimiMind MCP 全链路审查与回归

## 范围和可复查的基线

2026-12-29，在 D 盘 projects 下三个仓库本地执行。先按文件检查 diff、Git 状态和前端规范，核对 PAT 示例均为占位符，前端全量 Vue ESLint 通过后提交。无新增依赖、环境变量、凭据、缓存或临时产物进入提交。未推送、切换分支、合并、打标或部署。下文行号均为基线文件行号。

|简称|仓库|分支|基线提交|处理|
|---|---|---|---|---|
|F|gmind-map-front|dev|da6cf9592af8c8b4a03bf9938e4fb453ee721266|原 bd9ea60 的账号页、MCP 页和配置，共 3 个文件|
|S|gmind-map-server|dev|91e352e6b22412aa6cb686df9c2a6d8338290a2e|工作区干净，保留原提交|
|M|gmind-map-mcp|main|30e1c7aee1a4c6b3422a3c7b98a2b2c4eab25239|原 96b92c7 的中文 README 修改|

三个仓库基线后均干净。系统默认 Node 18.20.8，M 要求 20 以上，使用本机已安装 Node 24.22.1，仅对命令进程调整 PATH。

- M 全部 src、6 个测试套件、打包入口、清单、CI 和反向代理示例。覆盖 Stdio、Streamable HTTP、CLI 登录与轮询、凭证优先级、注销、8 个工具、3 个资源、3 个提示、API 信封、超时、日志、信号退出。
- S 全部 src/module/open、test/open 及其关联的 Nest 路由前缀、拦截器、异常过滤器、日志、实体、权限、图表创建、Yjs 增量与快照、预览和 PNG 导出。覆盖 OAuth 发现、动态注册、授权、换码、PAT、CLI、目录、列表、两类创建与编辑、分享、导出。下文 S 的文件名默认相对 src/module/open。
- F 检查 MCP 相关页面、账号令牌、接口、工具、登录回跳、路由和导航、SSR、桌面路由和 API 许可、剪贴板与示例配置。第三方客户端自身运行行为及线上基础设施不在本机代码验证范围。
- 基线 M 类型检查通过，Vitest 6 套 51/51。S 类型检查通过，Jest 串行 8 套 70/70。F 的 Node 测试并发启动 Vite 出现端口占用提示，改用 `node --test --test-concurrency=1 --test-reporter=tap` 枚举 tests/*.test.mjs。157 项中 152 通过，5 项失败，MCP 原有 3 项通过。失败为区块分类预设、区块多行高度、区间高度收缩、ProcessOn 圆角组及无标签框导入（基线序号 26、28、32、67、68）。保留原断言，复测按名称对比。

## 已确认的问题与处置方案

高为权限、数据完整性或主要路径错误，中为边界功能、负载或资源问题。证据标注为本机复现或静态路径。下列结论在改动源代码前记录。

### 01 高 · 授权确认未约束到申请范围

S mcp-oauth.service.ts L368–408、470–498。用内存事务仅含 mind:read，在服务方法中确认 mind:write，基线实际写入的授权码携带 mind:write。当前 UI 会筛选选项，但服务仅检查系统全局枚举，且重复传入的 scope 被当作未传、会回落全部权限，非数组确认也可能抛异常。先验证单值请求与确认数组，确认时只允许事务申请范围的非空子集，再用原子状态转换竞争授权，拒绝后仍可重新确认。长 state 当前被静默截断，回跳校验会失败，应按原值传回并明确拒绝异常输入。

### 02 高 · 公开分享和建图参数被静默改写

S open-mind.service.ts L53–77、156–176，src/utils/mind-permission.util.ts L12–33。M src/tools/registerTools.ts L96–105、246–256。服务实测接受 permission=2 和两个过期参数，旧权限兼容逻辑会将 2 转成可编辑。工具会丢掉冲突的过期天数或 Mermaid 旁的 edges。限制开放接口为 1 或 3，校验密码、时间和互斥字段，保留显式 null 清除密码。对非法新建参数与不合规批次在写入前报业务错误，保持既有有效请求格式。

### 03 高 · 分页漏数且每次读取最多千份完整文档

S open-mind.service.ts L39–51。专用临时 MySQL 8.0.41，Sequelize 下划线命名，1,200 条合成数据，每份文本 16,000 字节，半数流程图，部分无类型标记。第 51 页每页 20，实际 total=1000、返回 0，分类各 500，应为 1200、20、各 600。抓取的 SQL 投影含 mind_json、LIMIT 1000，无 OFFSET。预热一次后 6 次耗时 47、50、58、62、67、73 ms，中位数 60 ms。改为数据库端投影首画布类型、过滤、计数、稳定排序和分页，保留 Sequelize 日期 getter，避免拉取 JSON 和内存切片。校验正整数、限制 pageSize 并保留关键字转义。预期消除单次约 16 MB 的文档文本传输。分类过滤仍可能扫描用户记录。

### 04 中 · 重复读取整份文档与长期缓存

S open-mind.service.ts L108–125，src/module/map/map.service.ts L30–49，src/module/collaboration/yjs-collaboration.service.ts L500–507、571–640、696–710。静态跟踪一次冷大纲读取，选画布、读取权限、缓存装载分别读取 mindJson，热路径仍两次。documents 对正常读完的每张图无空闲淘汰。仅投影 ID 确认画布归属，权限二次检查不带内容，冷装载保留完整文档。仅释放闲置、已持久化、无排队编辑和加载的 Y.Doc，覆盖协作并发和关闭。src/utils/puppeteer.util.ts L116–166 的 PNG 缓存只限制 256 条，队列无限等待。按总字节限制保留量并对排队设置上限和超时，保留同哈希合并及并发 2。

### 05 中 · HTTP 并发验证、异常与关闭

M src/server/http.ts L46–56、183–268、306–398、408–419。回环端口、模拟 60 ms 的 /open/auth/me，24 个相同令牌并发 ping 全部成功但触发 24 次验证，合计 120 ms。传入 options.env.GIMIMIND_MCP_PATH 时自定义路由实测 404。静态检查还发现验证失败未释放响应体，非成功业务响应记录整个对象，过期时间未限制缓存，429 变成 502，请求体流异常在外层没有接收者，重复启停会积累信号监听。按令牌摘要合并在途验证，限制有效期，不缓存失败，保留限流提示，过滤异常日志，兜底处理连接中断并回收监听器，统一读取注入环境及有限请求上限。

### 06 中 · CLI 授权入口和 SSE 资源释放

S mcp-auth.service.ts L120–123、183–205 与 mcp-oauth.service.ts L187–200。配置了公共 issuer 和内部预览 localhost:8008，实测 CLI 返回内部地址，用户电脑无法打开。与远程授权统一，优先显式配置和公共签发站点，支持单独配置前端。验证 Redis 等待中断开的连接错过 close 会残留计时器，应在建流前检查连接状态。M src/cli/login.ts L184–200 检查服务返回的浏览器 URL 再自动打开，避免无效协议。

### 07 中 · 导入导出与编辑丢失信息

S engines/server-mind-op.engine.ts L60–93，engines/server-flowchart.engine.ts L181–189、332–369、522–526，open-mind.service.ts L179–194 及 engines/mermaid-flowchart.parser.ts L51–85。实测纯文本 Markdown 静默建成“中心主题”，连续两行引用只保留第二行。流程图 laneId 设 null 后自动重排仍有泳道。Mermaid 导出 A[B] 和边标签 A|B 会丢方括号并无法重新导入，虚线会变实线。对无可识别内容明确报错，保留多行备注，区分创建时自动分配和编辑时显式脱离，使用可逆的 Mermaid 文本转义与虚线表示，回归验证往返。

### 08 中 · 令牌创建和授权页面异步竞态

F src/pages/account/tokens/index.vue L164–176、214–268，src/pages/mcp/Authorize.vue L324–449。静态时间序列为先后触发两次创建，两次均在异步表单校验前通过 creating 判断，校验完成后各自发出请求。旧列表响应也可覆盖新列表，离开页面后确认框或迟到的授权响应可以继续工作。校验前上锁，校验后重新检查会话，对刷新请求和异步确认校验所属会话，卸载时阻断迟到回调。

### 09 中 · 成功响应校验和资源回退

M src/client/apiClient.ts L416–433、544–625，src/tools/registerTools.ts L81–84、147–150、169–195、278–305，src/resources/registerResources.ts L16–26。静态路径中 code=0 且 data={} 可输出 undefined 的成功创建结果，缺失 PNG 数据会输出成功 JSON，错误目录字段进入 map 而不走内置回退。对影响返回语义的关键字段检查类型；失败返回已有的结构化错误，资源按内置目录回退。限制高成本批次与服务端对齐。

## 进度与逐项修复结果

2026-12-30（本机时间）续跑后核实三个 HEAD 与基线一致。下列 9 项均已在工作区实现。修复、测试和本报告留待审阅，未作第二轮提交。新增文件包括 S 的 `src/module/open/mcp-endpoints.ts` 及 M 的本报告。

|编号|处理与回归证据|
|---|---|
|01|S 以原申请权限为上界，校验单值参数、确认数组及重复项，原样传递 state。保留 Redis 原子状态迁移。长 state 回跳、越界拒绝后按原权限重试、重复换码均符合预期。|
|02|M 与 S 拒绝冲突的建图参数及有效期，S 拒绝错误类型、非法权限、过期时间和超长口令，保留显式 null 清除密码。回归覆盖无效输入写入前失败、只读分享和缺少分享权限。|
|03|S 改为 SQL 分类、计数、按更新时间和 ID 倒序及 LIMIT/OFFSET。保留用户名下非回收站过滤、日期格式和 LIKE 转义。分类、空结果及第 51 页均正确，详见下表。|
|04|S 仅投影画布 ID，二次鉴权不取正文。Yjs 每 5 分钟检查，空闲 30 分钟且无待写、无加载、无排队变更的文档才释放，模块退出清定时器。PNG 保留同内容去重、并发 2 和 10 分钟缓存，增加 64 MiB 总量上限、256 项上限、最多 32 个等待任务和 30 秒队列超时，满载或超时返回 503。测试覆盖清洁文档重载、脏文档保护、缓存淘汰与等待者移除。|
|05|M 按令牌摘要合并在途鉴权，缓存成功结果至 TTL 与令牌到期时间中较早者。失败不缓存，透传 429 和 Retry-After，校验身份字段。修正环境注入、请求体大小、断开和重复启停，工具及资源传递 SDK 取消信号。测试覆盖忽略 abort 的上游、预期超时、取消、失败后重试、信号监听回收及注入路径从 404 恢复 200。|
|06|S 统一 CLI 和 OAuth 前端授权地址，优先显式 authorizeUrl，其次公共 issuer 的 /mcp/authorize，模拟内部 localhost:8008 场景改为预期公共域。SSE 建流前检查断连，M 校验待打开链接。实际登录、凭据读取和注销通过。|
|07|S 拒绝无标题或列表的 Markdown，保留连续备注，修正显式脱离泳道后自动排版、流程图大纲 mapId、Mermaid 引号与分隔符转义和虚线恢复。M 与 S 单次编辑上限均为 1,000 项。测试覆盖括号、竖线、引号、虚线往返和泳道脱离。|
|08|F 创建令牌时在校验前上锁，按会话和请求序号刷新列表，离开页面后丢弃过期确认和迟到响应。浏览器验证双击只有一次创建，正常授权回跳生效，离开后不再跳转。|
|09|M 验证目录、列表、创建、大纲、编辑及导出关键字段，畸形成功响应走已有的结构化错误或目录回退。测试包含 code=0 且 data 为空对象的情况，真实 SDK 正常响应也已复测。|

## 实测性能与正确性

|场景|基线|修复后|
|---|---|---|
|MySQL 8.0.41，同一批 1,200 条，第 51 页，每页 20|总数 1,000，列表空，两类各 500|总数 1,200，20 行，首条 ID 为 199，两类各 600|
|上述查询预热 1 次、测量 6 次，单位 ms|47、50、58、62、67、73，中位数 60|33、33、33、33、33、34，中位数 33，下降 45%|
|本地 HTTP 同令牌 24 并发 ping，模拟 /me 等待 60 ms|24 次上游请求，24 成功，整批 120 ms|1 次上游请求，24 成功，整批 98 ms|

分类数据含 12 份缺失标志的旧导图。字面量 % 查询为 12 条，不存在的文件夹为 0 条。SQL 投影不再返回完整 mind_json，按模拟正文估算每次可少传约 16 MB。数据库仍需计算 JSON 中的类型。此处时间只反映本机样本，HTTP 的主要收益是减少重复请求，不推算线上吞吐。

## 回归矩阵

|项目|基线|修复后与执行方式|
|---|---|---|
|M|类型检查通过，6 套 51/51|类型检查通过，Vitest 6 套 57/57。tsup ESM 和声明文件构建通过，dist/index.js --version 为 0.1.0，npm pack --dry-run 为 10 个文件。|
|S|类型检查通过，8 套 70/70|类型检查通过，Jest 串行 8 套 80/80。|
|F|Vue ESLint 通过，Node 串行 152/157，MCP 3/3|Vue ESLint、Vite 客户端和 SSR 构建通过。Node 串行 152/157，MCP 3/3。失败名称与基线一致。|

本机使用 Node 24.22.1，在各仓库的 PowerShell 中分别执行以下复测命令。

```powershell
# M
node node_modules/typescript/bin/tsc --noEmit
node node_modules/vitest/vitest.mjs run
node node_modules/tsup/dist/cli-default.js
node dist/index.js --version
npm pack --dry-run
# S
node node_modules/typescript/bin/tsc --noEmit --incremental false
node node_modules/jest/bin/jest.js --runInBand
# F
node node_modules/eslint/bin/eslint.js src --ext .vue
node --test --test-concurrency=1 --test-reporter=tap (Get-ChildItem tests/*.test.mjs).FullName
```

F 仍失败的 5 个用例，未调整其断言或无关业务逻辑。

- 区块分类的预设生成可编辑的区间与文本
- 区块内多行文字撑开行和区间，删去换行后恢复原高度
- 区间按文本高度撑开并在删除或移出文本后收缩
- rounded group becomes an area without a duplicate topic and retains both connector endpoints
- solid unlabelled frames require two enclosed shapes; business nodes and images stay topics

## 入口与隔离集成验证

1. 构建 F 客户端和 SSR 到专用临时目录。/mcp 服务端渲染得到 HTML 长度 14,341，预加载内容长度 5,318。无头 Chrome 加载客户端，在 390 px 宽度无横向溢出。检查 9 项客户端选择、Codex 配置复制、未登录转登录并保留目标、令牌创建和撤销刷新、CLI 的单权限确认、OAuth 正常与离开后的迟到回跳。该组浏览器交互使用隔离的 API 和剪贴板替身。
2. 本机回环地址启动独立 MySQL 和 Redis，使用项目 Sequelize 实体建临时库和合成用户。测试 Nest 模块装配实际 Open 控制器、JWT 和 Open API 守卫、拦截器、异常过滤器、鉴权服务、MindService、MapService 和 Yjs。验证发现、动态注册、S256 PKCE 换码、重放拒绝、只读申请拒绝写入授权后按只读重试。
3. 实际 MCP SDK 分别连接编译产物的 Stdio 及 Streamable HTTP /mcp-server。两端各枚举 8 工具、3 资源、3 提示。HTTP 读取 3 份服务端目录，Stdio 取 3 个提示。跨两种传输合计实际调用全部 8 个工具，包括两类创建与编辑、读取大纲、列表分类、分享、Markdown / Mermaid / JSON / PNG 导出。
4. 同一导图 dryRun 后仍为 Leaf，提交后为 New。两种传输并发向同一根节点新增子节点，末态为 3 个子节点，连同之前两类编辑共有 4 条 Yjs 增量记录。使用发布计数替身，未连接实际 WebSocket 集群。封面写入也已隔离。
5. CLI runLogin 在打开浏览器处用合成 JWT 调用本机批准接口，SSE 路径成功，未触发轮询回退。实际 dist CLI 的 whoami 能读取环境和临时文件两种凭据，logout 后文件清除，令牌撤销并超过测试 TTL 120 ms 后 HTTP 返回 401。
6. 实际 Puppeteer 和 Chrome 113 访问 F 的 /preview-mind-map 页面，经工具返回图片块。校验 PNG 签名前缀并读取 IHDR。导图 764×326，13,954 字节。流程图 696×112，2,451 字节。查看实图确认 Root、New、Concurrent0、Concurrent1 与预期一致，流程图显示 Start 和 Done。两节点间抽查连续 88 列，每列都存在非透明像素，确认连线可见。未做全图像素差异比对。
7. 在独立的一轮复测中将浏览器的 /api/v1/open/* 原样转到回环 Nest 路由，保留页面发出的鉴权头，使用本地合成的 Bearer 登录态，普通用户资料等非 Open API 用测试数据。通过 Vue /mcp/authorize 页面点击同意，浏览器回调得到原 state 和授权码，实际换码和后续 SDK 调用通过。通过 /account/tokens 连续两次触发表单提交，只发出 1 次 POST，MySQL 新增 1 行。确认注销后页面显示已注销，数据库该名称活跃令牌为 0。初次夹具漏带登录令牌的 Bearer 前缀，另一次自动化过早点击尚有遮罩的页面，均已修正夹具并从头跑通。
8. 复测结束后已关闭隔离 MySQL、Redis、Nest、前端静态服务、MCP 传输及无头 Chrome。再次核对进程，原有 MySQL 和 Redis 早于本次任务启动，未操作这些服务。核实路径后已移除 12 个测试数据库目录及 1 个临时构建目录，剩余 0 个。三仓 git diff --check 均通过。

## 剩余风险及交接

- F 全量套件保留 5 个基线失败，未观察到新增失败。对接线上反向代理、外部 AI 客户端、Electron 客户端、真实账号和多实例协作广播未实测。以上集成使用本机一次性夹具和隔离服务，仓库内保留单元和接口回归用例。
- 分类过滤与深分页在更大数据集上仍可能有扫描开销，计数与列表为独立 SQL，在并发增删时可能出现短时差异。Yjs 优先保护未保存变更，持续写入时无法保证固定内存上限。
- 鉴权成功缓存默认 30 秒，撤销后元数据入口可能有短窗口，业务 API 仍由服务端逐次鉴权。自托管应显式配置 mcp.authorizeUrl 或公共 issuer，前后端分域时还应核对 MIND_FRONT_URL。队列和缓存阈值需结合真实并发与内存观测。
