# GimiMind MCP 画布 C1–C3 联合回归与发版前检查

2027-01-02 · [联合回归提示词](plan.md#三期联合回归提示词) · [跨仓契约](contracts.md) · [测试规格](testCases.md) · [运行证据](evidence/releaseLab.txt) · [进度](progress.md)

## 2027-01-02 11:15 发布前补充验收

- 所有者确认保留账号级图片预上传，绑定图片时严格校验目标导图写权限和资产归属；显式更新契约与 TC-REG-10 的边界，不放宽拒写断言。
- 双实例隔离实测 Viewer/Outsider 正常创建并完成个人图片会话且可绑定自己的新文档；对他人目标导图绑定分别返回 403/404，其他账号引用或完成会话返回 404，拒写前后数据库、Yjs、请求/历史计数、广播及封面指标一致。ReadOnly/ShareOnly 403、Revoked 401。TC-REG-10 通过。
- 合入已上线的旧版平铺泳道索引保护与回归；Server 157/157、MCP 96/96、Front 192/192，三仓类型/标准检查、SSR、构建与 npm pack 预检通过；C3 再次隔离通过，包括 8 种组合、10 个子开关与 130 禁用探针、12 项 C3 用例、Chrome 实时协同和 PNG。375 节点 P95 98.88 ms，实时同步 48 ms，浏览器错误 0。此前历史客户端对照通过，本次未重跑历史快照。
- 发布剩余风险：PDF 偶发超时根因未明，保持生产 PDF 和大图功能关闭。以下保留原审查记录与当时的规格结论，补充验收解决预上传契约阻塞。

## 结论（原始审查记录）

**三仓标准检查、三期 36 项功能用例和同文档端到端验证通过。按现有 P0 矩阵，暂缓无条件放行。** TC-REG-01 至 09 通过。TC-REG-10 的文档写入和跨账号隔离通过，图片预上传的两项状态码与规格字面要求不符，详见下表。没有改动原验收标准。

[第一期](phase1Review.md)、[第二期](phase2Review.md)、[第三期](phase3Review.md) 独立审查均为 PASS。本次按实际工作树验收，保留既有未提交改动。只在本机隔离环境执行，未访问生产、未发布、未提交或推送 Git。

## 修复与回归

| 复现 | 最小修复 | 新增或加强的验证 |
| --- | --- | --- |
| 可读共享画布的 Viewer 调用 C2 `updateAnnotation` 实返 404 RESOURCE_NOT_FOUND。原脚本错误地接受了 404，服务端只对 C3 区分 Viewer | S `src/module/open/open-edit.service.ts` 复用 C1、C2、C3 使用检测，沿用精确到画布的可读性核验 | M `tests/isolatedCanvasC2Lab.mjs` 改验 403，联合矩阵覆盖 9 种文档写入 × 5 种受限身份。旧编辑、不可见画布和不存在画布保持 404 |
| MCP 打开水印与图例后，Chrome 初始化侧栏可能触发保存。Yjs 增加 `alignGuide: false`，丢失 `lengendShow: true`，后续预期版本写返回 409 | F `src/pages/mind-map/components/CanvasSettings.vue` 复制水印表单值，仅响应用户变更事件，合并实际修改字段并保留其余配置 | Chrome 打开编辑器前后对整张画布深比较，原版本可直接用于脱离分支，挂回后三个 SVG 包围盒位置差均小于 1 px |
| 手动关再开水印后配置虽恢复，5 个节点多出渲染时补齐的 `themeColorIndex`，版本未复原 | F `src/pages/mind-map/index.vue`、`composables/useMindMapInteractions.js`、`utils/yjsCollaboration.js` 让非布局画布设置基于当前协作基线仅提交配置，复用原有 Yjs 事务和撤销机制 | F `tests/canvasRegression.test.mjs` 验证重复保存只写一次、撤销回原值。M `tests/isolatedCanvasC3Lab.mjs` 在 Chrome 点击两次，逐次校验配置，最终整图和版本均等于点击前 |

S `test/open/v02Lab.ts` 仅在隔离宿主补齐 C1 运行时切换。M `tests/canvasRelease.mjs` 为联合检查入口模块，接入 C3 套件。C1、C2 套件只接受新目录，并在建库前校验 MySQL 实际数据目录，先关闭 Nest，再关闭已核实的隔离实例。未修改三仓依赖清单、开关默认值、AI 聊天白名单或上传协议。

## 兼容矩阵

| 用例 | 结论 | 实测 |
| --- | --- | --- |
| TC-REG-01 | 通过 | 全关时 10 个 features 均为 false，V0.1、V0.2、V0.3 回归通过。按 C1/C2/C3 三位布尔值跑完 000 至 111，并额外逐一只开 10 个子开关。每组核对 capabilities 与正向调用，结束后恢复全开 |
| TC-REG-02 | 通过 | 18 组开关配置共 130 次禁用探针返回 FEATURE_UNAVAILABLE。C3 初始关闭、运行时回退各另测 28 组。对比 mind_json、Yjs 快照/向量/更新序列及摘要、回执、变更、补丁、历史、文件记录和广播/封面计数，均未变化 |
| TC-REG-03 | 通过 | V0.1.0 旧路径 8 工具、3 资源、3 提示通过。V0.2.0、画布扩展前 V0.3 实现、C1 快照及 V0.3.1 以各自原协议执行导图和流程图创建、读取、编辑、回读，校验文本与版本。V0.2 起写入走 /open/v2，另测旧 /open 路径拒绝新增字段。V0.3 搜索、任务、历史、组合、XMind/PDF、撤权和回退通过 |
| TC-REG-04 | 通过 | F/S 分别直接调用 `validateAiProperties`，合法文字颜色通过，latex、fillPattern、textRuns、commentMarkdown、image、pos、rotation、childSerial 分别被拒。原 AI 契约文件无变更 |
| TC-REG-05 | 通过，限规格所列 C1 | 同 SDK 实测 C1 相对扩展前增长 24.30%，符合 ≤25%。当前全关、仅 C1 和全开三态 tools 数组深比较一致，无大枚举展开，低于现行套件 120 KiB 断言。累计增长另列 |
| TC-REG-06 | 通过 | 仅改名旧节点 C，差异仅 1 项。数据库原始节点 A 的 HTML、targetSummarys、outBorder 与夹具深比较一致，投影返回 `legacy:leg_a:leg_b`、`legacy:leg_a`，可按旧 ID 升级样式 |
| TC-REG-07 | 通过 | S `test/open/canvas-c2.spec.ts` 验证旧 summary、outBorder、relate、comment 语义及歧义拒绝。隔离库实测旧概要、外框及一等对象更新、反转和撤销 |
| TC-REG-08 | 通过 | C2 回退后含图片节点移动、删除恢复保护，在途图片完成、富文本及覆盖物更新被拒 |
| TC-REG-09 | 通过 | 旧单泳池不传 poolId，新增、改名、删泳道与分组增改删通过。C3 开启仍能无 poolId 增加两个泳道，多泳池缺池 ID 被拒 |
| TC-REG-10 | 文档权限通过，预上传有规格差异 | Viewer 403、Outsider 404、Revoked 401、ReadOnlyToken 403、ShareOnly 403，45 个文档写请求全部按预期拒绝且无副作用。Owner 经 Stdio 写，Editor 经 HTTP 在另一实例写。预上传结果见下方 |

**TC-REG-10 的边界**　`prepare_file(purpose='image')` 严格入参不含 mindId 或 mapId。S `open-files.controller.ts` 和 `open-files.service.ts` 按账号及令牌的 `mind:write` 权限创建个人会话。ReadOnlyToken、ShareOnly 返回 403，Revoked 返回 401。对目标文档分别为 Viewer 和 Outsider 的两个账号拥有个人写权限，各自创建会话成功，均为 200，规格列出的 403 / 404 无法由该请求判定。用其他账号完成这两个会话均为 404，跨账号引用已上传图片为 404，目标文档和 Yjs 未变化。

发版前需明确这一条的验收对象。若沿用账号级预上传，应将文档角色断言放在绑定图片的写操作，并保留文件归属、令牌权限断言。若要求预上传就按文档角色拒绝，需要先定义文档目标参数和兼容行为。直接禁止这两类账号上传会影响其自有文档及建图前上传。

## 同一混合文档端到端结果

在同一 mindId 上创建四张画布，行矩阵和列矩阵使用各自的结构。操作经真实 MCP、Open API、Yjs 和浏览器回读验证。

| 场景 | 验证结果 |
| --- | --- |
| 导图 | 深比较 21 项节点样式，核对中文编号、子分支结构、局部粗体与颜色、Markdown、LaTeX、贴纸、分块上传 PNG、自由主题和两个画布区域。整画布写入 `gloabConfig` 的背景、纹理、紧凑、对齐、备注、水印和图例。标注、外框、概要、关联线样式按夹具核对，反转后核对两端 ID。Chrome 实际显示四类覆盖物及公式 |
| 删除与精确撤销 | 同一分支含上传图片和公式。删除媒体节点、onlySelf 删除父节点均先验证无预演拒绝，再预演、提交、撤销。检查子节点升到根下，两次撤销均恢复完整画布。单独撤销文字颜色保留后来追加的备注，随后同字段被修改时返回 UNDO_CONFLICT，快照不变 |
| 矩阵 | 行、列均实际插入、移动、删除。行删除后撤销，列删除后检查维数，继续删至最后一列时拦截。Chrome 验证行内容及改名后的单列表头 |
| 流程图 | 回读 17 项样式及几何，坐标 (310,100)、180×96、45°、层级重排。两个方向不同的泳池、折叠道宽 36、区块 2 组 3 行，含行样式和移动。实测箭头与动画虚线、图片 HTTP 200、连线反转和删步接回的精确撤销 |
| 实时协作 | 浏览器打开时新增流程步骤，42 ms 可见。鼠标拖动普通节点及区块，旧版本写入被拒，重读后用原行 ID 修改并验证重放。另在 C2 套件实测浏览器改标题/备注与 MCP 更新标注、贴纸，实时同步 51 ms。C3 导出 PNG 153,588 B。三期 Chrome 页面与控制台错误均为 0，拦截的站外资源请求不计入应用错误 |

## 性能和响应体积

按 UTF-8 字节统计。Tools 取 SDK `listTools().tools` 紧凑 JSON，输入单列取所有 inputSchema 组成的数组。Catalog 取 GET /open/catalog 的 data，资源取 MCP contents[0].text 原文。读图取 structuredContent，不计传输头、重复文本或压缩。每张图两次读取要求同一 revision、全量未分页。

| 指标 | 实测 |
| --- | --- |
| Tools | 26 工具 111,088 B，输入 Schema 93,130 B。全关、仅开 C1、全开相同。静态注册使关闭功能不缩小 tools/list |
| 版本比较 | 画布扩展前 `cd747b7` 53,191 B → C1 `fb303db` 66,115 B（+24.30%）→ 含 C2 的 `v0.3.1` 79,373 B（+20.05%）→ 当前 111,088 B（+39.96%）。三期累计 +108.85%。25% 在测试规格中标为 C1，若作为每期或累计门槛，当前值超出，须先精简 Schema |
| Catalog | 主目录 4,057 B。Structures 7,719、Themes 15,460、Flowchart Shapes 18,158、Mindmap Shapes 3,030、Markers 7,876、Styles 6,384、Assets 摘要 2,163 B。七项均来自隔离服务器，贴纸分类首批 15 项且有下一页 |
| 分页 | 密集流程图前两页分别 6、9 个节点，验证响应体积上限与游标续读 |

| get_diagram | 默认 B | 八组投影 B | 两次返回节点数 |
| --- | ---: | ---: | ---: |
| 导图 | 1,572 | 9,286 | 10 / 10 |
| 行矩阵 | 568 | 3,126 | 4 / 4 |
| 流程图 | 1,678 | 9,681 | 5 / 5 |
| 列矩阵 | 358 | 1,171 | 1 / 1 |

八组为 base、style、canvasConfig、richText、media、overlays、geometry、containers。随机 ID 等字段可能使不同轮次字节数略有变化。

**大画布局部编辑**　计时从 Stdio 发起 edit_mindmap 到成功响应，含本地双实例环境中的服务端提交，不含浏览器绘制。350 节点改 10 个节点的样式/备注并新增 5 个耗时 42.08 ms。355 节点改 30 个并新增 20 个耗时 44.92 ms。375 节点固定批量改 10 个节点的颜色和备注，预热 1 批后串行测 20 批，每批确认 10 项更新并在最后回读。最小 35.15 ms、中位数 38.32 ms、平均 53.07 ms、P95 98.17 ms（最近秩）、最大 103.56 ms。51 操作、净增 21、整图结构切换、超限流程图自动重排均拒绝。样本来自本机隔离联调，部分时间与旧版回归重叠，不能推断生产吞吐或服务等级。

## 三仓检查和 SHA-256

| 仓库 | 命令 | 实际结果 |
| --- | --- | --- |
| M | `npm run check`、`npm pack --dry-run` | 11 文件 96/96，类型、构建及打包预览退出 0，12 文件，155.0 kB |
| S | `node node_modules/typescript/bin/tsc --noEmit --incremental false`、`node node_modules/jest/bin/jest.js --runInBand` | 类型通过，17 套 156/156 |
| F | `node scripts/exportCanvasSpec.mjs --sync --check`、`node .\node_modules\eslint\bin\eslint.js src --ext .vue`、`node --test --test-concurrency=1 (Get-ChildItem tests/*.test.mjs).FullName`、`npm run build:ssr` | 导出核对、ESLint、双端构建退出 0，192/192。构建自动改写的 components.d.ts 已按运行前备份还原 |

三仓逐文件计算，以下六组各三份均完全相同。F 目录为 `src/pages/mind-map/config` 与 `tests`，S 为 `src/module/open/spec` 与 `test/open`，M 为 `src/catalog` 与 `tests/fixtures`。V0.2、V0.3 在 F 分别名为 mcpV02.json、mcpV03.json。

| 文件 | SHA-256 |
| --- | --- |
| canvasSpec.json | `9bddbdbad628d416ffe80cd9fb2a9743f7f966ba6c4ed3626526f66cead99521` |
| v02.json | `772482312a0be29b95c65ff19450034d8fc511c9ed9176b5ae1726ba4ca1c751` |
| v03.json | `28941295ec0c8978e31e55b2fdb5ddd4f44de7befeae16a3b782db1b574f8f4b` |
| c1.json | `ae681711b8a999b350a5eab4faea5a7cf6557c3263a6ce49adc22ab33fe7a387` |
| c2.json | `8c90770ef23359319a74d3f65431f7399a99f2c991a142745d6410bda63cdda7` |
| c3.json | `2ac0f5edd83e6260b575d72830205271b927a0afbc1aa4853a314a59571285f3` |

## 隔离环境与复跑

Windows、Node 22.12.0、MySQL 8.0.41、Redis 3.0.504、Chrome 159.0.8154.113。独立临时数据目录、随机库名、回环地址、双 Nest、Stdio 和 HTTP MCP。Chrome 加载 F 本地构建并限制外部请求。预演探针每轮清理自己创建的未提交计划，画布套件分组重置隔离 Redis 内测试账号的速率计数，不修改服务端配额。旧版套件按原逻辑等待真实速率窗口。

- 下列 6 次集成命令末次均退出 0。默认 `node_modules/v02Baseline` 虽标记 0.1.0，与本地 `v0.1.0` 标签的 19 个源文件中有 8 个内容不同，另将实际标签显式传入重跑，结果相同。
- 一次中间运行在 `tests/v03Lab.mjs` 的 PDF 导入预演轮询 60 秒后超时。原时限、依赖及断言不变，随后三轮含 PDF 往返的 V0.3 全套通过。未稳定复现，根因未定，保留为稳定性风险。
- 初次受限执行中 Node realpath 返回 EPERM，改在本机隔离测试目录执行。V0.3 使用单独安装的 pdfjs-dist@4.10.38。仅使用本地 Git 历史快照，共用工作区 SDK，未验证不同 SDK 版本的组合。

在 M 根目录使用 PowerShell 7，先完成前述三仓构建。下列路径按本次机器配置，历史客户端放在 M 的 node_modules 下以便解析现有依赖。

```powershell
$aux = Join-Path (Resolve-Path node_modules).Path ('canvas-review-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory $aux | Out-Null
foreach ($rev in 'v0.1.0','v0.2.0','cd747b7','fb303db','v0.3.1') {
    New-Item -ItemType Directory "$aux/$rev" | Out-Null
    git archive --output="$aux/$rev.tar" $rev src package.json
    tar -xf "$aux/$rev.tar" -C "$aux/$rev"
}
npm install --prefix "$aux/pdf" --no-audit --no-fund --ignore-scripts pdfjs-dist@4.10.38
$env:LAB_PDFJS = "$aux/pdf/node_modules/pdfjs-dist/legacy/build/pdf.mjs"
$env:LAB_CLIENTS = $aux
$bins = @('D:/projects/gmind-map-server','D:/projects/gmind-map-front/dist/client',
    'D:/development_tools/mysql/bin/mysqld.exe','D:/development_tools/redis/redis-server.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe')
function New-CanvasReviewLabPath {
    Join-Path $env:TEMP ('canvas-review-' + [guid]::NewGuid().ToString('N'))
}
node tests/isolatedV02.mjs (New-CanvasReviewLabPath) @bins
node tests/isolatedV02.mjs (New-CanvasReviewLabPath) @bins '' "$aux/v0.1.0/src/index.ts"
node tests/isolatedV02.mjs (New-CanvasReviewLabPath) @bins --v03
node tests/isolatedCanvasLab.mjs (New-CanvasReviewLabPath) @bins
node tests/isolatedCanvasC2Lab.mjs (New-CanvasReviewLabPath) @bins
node tests/isolatedCanvasC3Lab.mjs (New-CanvasReviewLabPath) @bins
```

未设置 LAB_CLIENTS 会跳过历史快照对照，不能据此认定已完成联合回归。脚本中的 PASS 对应其断言范围，预上传与规格差异以本报告 TC-REG-10 记录为准。
