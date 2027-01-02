# GimiMind MCP 画布第三期独立审查

2027-01-01 · **G-C3 通过（PASS）** · 限本次三仓工作区和隔离测试。已复现并修复几何越界、单次反转无法撤销、区块在浏览器写回后丢失身份等问题。未连接生产，未发布、提交或推送。

依据为[总计划](plan.md)、[跨仓契约](contracts.md)、[第三期设计](phase3Design.md)、[测试用例](testCases.md)及[进度记录](progress.md)。M、S、F 分别指 MCP、服务端、前端。三仓开始时已有未提交的 C3 改动，本次直接在其上核查和修复。

## 1. 阻断问题及复现

| 问题 | 修复前复现与影响 | 修复及回归 |
| --- | --- | --- |
| P0　合法操作数产生非法几何 | 节点在 x=50000 时按默认偏移复制得到 50024。泳池从 x=0 移到 1 使其成员到 50001。池长 200 单改表头到 300，前端以池长减表头得到 −100。极限坐标旁自动放池及框选 y=−50000 的节点也可越界。新增 Jest 反例首次实际放行列表为 `[duplicateNode, updatePool, updatePool, addPool, addCanvasArea]`。 | S 的两套引擎和 `canvas-c3-validator.ts` 对派生坐标、外扩区域及池长与表头差值再次检查。超大图默认落点到达边界后换行。测试每组先改名再触发失败，断言 HTTP 状态、字段路径、操作索引及源图不变。 |
| P0　反转后立即撤销失败 | A→B→C，仅反转 A→B，使 B 同时持有两条出边。用提交返回的 revision 调用撤销预演，实得 `409 REVISION_CONFLICT`。原脚本连续反转两次，掩盖了问题。 | S 的 `yjs-collaboration.service.ts` 将当前关系集合键序传给编辑事务。引擎迁移源节点时追加关系，Y.Map 保留原键序，故 `open-edit.service.ts` 先对齐顺序，再生成 revision 和补丁。冷预演和热提交均覆盖该逻辑。实测单独反转与删步接回均可预演、提交、撤销。 |
| P0　区块拖拽后无法继续按 ID 编辑 | 初始两池和一个 OrderEntity 区块。原前端把区块转换为第三个池。仅拖动“流程启动”后，服务端读回三个池，原区块节点消失，子节点列表多出 attributes、status: enum、id: string、operations、approve()。 | S 的新建及显式编辑区块带 `compartmentBlock.preserveAsNode`。F 的 `compartmentPool.js` 对该标记保留原生区块渲染，旧区块迁移规则保留。F 的 `yjsSheet.js` 先挂载集合项再写结构化值，避免读取尚未接入文档的 Y.Map。两端单测和真实拖拽均通过。 |

## 2. 兼容、容量与其他修复

- 原脚本将 Viewer 对 C3 的写请求按 404 验收，与 TC-REG-10 的 403 不符。S 的 `open-edit.service.ts` 和 `open-request.service.ts` 仅对 C3 新调用区分只读协作者。校验到该画布确实可读才返回 403。不可见、缺失画布以及旧版相同写操作仍返回 404。ReadOnlyToken、ShareOnly 为 403，Revoked 为 401，Editor 经实例 B 写入成功。
- 超限编辑原先只需任一画布类型开关就放宽两个引擎，还能传全图主题或画布配置。现在按导图 C1Node、流程图 C3FlowchartFull 分别与 largeEdit 组合。S 的 `open-content.ts` 拦截超限图的结构、主题、整画布配置和全图重排。该限制保守地覆盖整条 canvasConfig，包括只改背景的情况。
- V0.3 旧套件首次缺少 PDF 解析器，隔离安装 `pdfjs-dist@4.10.38` 后又在 `tests/v03Lab.mjs` 原断言复现拆字，导入结果包含 `["退","款","阻","塞","任","务"]`。S 的 `file-conversion.ts` 合并同基线、等高、紧邻且没有换行的横向汉字片段。原测试未放宽，XMind、PDF 及 V0.3 回退均通过。未改项目依赖清单。
- 原自验记录中的 405°、INVALID_GEOMETRY、区域宽高范围和含根计数已更正。405° 必须拒绝，−315° 才归一化为 45°。区域宽高为 8–10000，流程图节点宽高为 1–4000，坐标为 ±50000。
- C3 实验脚本要求新目录与真实 Chrome，校验 MySQL 的实际数据目录，结束时先关 Nest 再关隔离数据库。Windows 上早期运行遗留的测试实例已核对端口和目录后关停，临时目录已清理。

## 3. 验收证据

[末次 C3 运行输出摘录](evidence/phase3Lab.txt)保留原始指标和断言结果，省略 HTTP 请求日志及预期拒绝噪声。运行环境为 Windows、Node 22.12.0、MySQL 8.0.41、独立 Redis、双 Nest、Stdio 与 HTTP MCP、真实无头 Chrome 159.0.8154.113。数据库和服务绑定回环地址，编辑器使用本地构建，拦截外部资源。浏览器结论来自实际 SVG、鼠标事件、网络响应与服务端 Yjs 回读。

| 范围 | 复测结果 |
| --- | --- |
| TC-C3-01/02 | 带样式的普通分支及两个子节点脱离、挂回，整棵分支深比较一致。编辑器已打开时再次互转，脱离位移超过 100 px，挂回三个包围盒坐标偏差均小于 1 px，非空且无相交。 |
| TC-C3-03/04 | 区域样式、层级、删除预演和撤销通过。行列两种矩阵都在 Chrome 打开。非矩阵和删除唯一表头均为 400 INVALID_MATRIX_OPERATION。 |
| 几何与副作用 | NaN 和 Infinity 用 M 的 Zod 与 S 引擎直接注入，避免 JSON.stringify 把它们改为 null。真实 HTTP 另发合法 JSON 数值 `1e999`、空坐标、超界坐标、负尺寸、非法角度和嵌套样式，返回 400 INVALID_ARGUMENT。普通图形执行 updateCompartment 返回 400 INVALID_COMPARTMENT_OPERATION。拒绝组前后对比 mind_json 摘要、Yjs 快照与向量、更新序列与摘要、三张画布内存快照、历史、回执、变更及补丁行数、广播和封面计数，均未改变。 |
| TC-C3-05/06/07 | 审批节点 180×96，SVG 为 `rotate(45, 400, 148)`。真实上传 PNG 返回 200，任务与图片元素存在。连线有箭头、动画类及虚线 `10, 5`。反转后端点和控制点交换，删步后 A→C；两次预演均无写入，逐次撤销后对根树（含样式、任务、媒体和两条边）、泳池、区域做深比较。 |
| TC-C3-08/09/12 | 两个方向不同的泳池，折叠道宽 36、填色 #eff6ff。区块两组、三行及行背景可见。鼠标拖动普通节点从 (80,100) 到 (90,155)，区块从 (100,360) 到 (52,400)。过期版本写被 409 拒绝，重读后用原行 ID 修改，Chrome 显示新文本，重复请求命中重放。协同新增 42 ms，PNG 153,618 字节，页面与控制台错误各 0。 |
| TC-C3-10/11 | 密集画布自适应分页前两页 6、9 个节点。导图根加 349 个子节点，先改 10 个样式与备注并增 5，再以 30 次更新加 20 次新增达到两个上限。节点数 350→355→375，Chrome 读到两批新增及样式。51 操作和 150 节点流程图 autoRelayout 返回 413，净增 21 和整图换结构返回 422。 |
| TC-REG | 初始关闭及运行时回退分别验证 28 组 C3 调用，均为 FEATURE_UNAVAILABLE 且无业务写入。单泳池缺省 poolId 在开关两态均可新增，多泳池必须指定。旧版客户端、网页 AI 契约、C1/C2 及跨角色检查见下表。 |

## 4. 回归与复跑

| 仓库 | 实际命令 | 结果 |
| --- | --- | --- |
| M | `npm run check`、`npm pack --dry-run` | 11 文件 96/96，构建和打包预览退出 0 |
| S | `node node_modules/typescript/bin/tsc --noEmit --incremental false`、`node node_modules/jest/bin/jest.js --runInBand` | 类型检查退出 0，17 套 156/156 |
| F | `node .\node_modules\eslint\bin\eslint.js src --ext .vue`、`node --test --test-concurrency=1 (Get-ChildItem tests/*.test.mjs).FullName`、`npm run build:ssr` | ESLint、SSR 退出 0，191/191 |
| M 隔离 | `isolatedV02.mjs`、`isolatedV02.mjs --v03`、`isolatedCanvasLab.mjs`、`isolatedCanvasC2Lab.mjs`、`isolatedCanvasC3Lab.mjs` | 五次退出 0，V0.2 套件含原 0.1.0 客户端。V0.3 日志有测试配置 disabled-in-test 的浏览器启动诊断；独立 Chrome 编辑器、PNG 与 PDF 往返均实际通过。 |

在 M 根目录复跑 C3，各次使用不存在的新目录。其余脚本使用相同的位置参数，V0.3 另设置 `LAB_PDFJS` 指向隔离依赖的 `legacy/build/pdf.mjs` 并追加 `--v03`。

```powershell
$lab = Join-Path $env:TEMP ("c3review-" + [guid]::NewGuid().ToString("N"))
node tests/isolatedCanvasC3Lab.mjs $lab D:/projects/gmind-map-server D:/projects/gmind-map-front/dist/client D:/development_tools/mysql/bin/mysqld.exe D:/development_tools/redis/redis-server.exe "C:/Program Files/Google/Chrome/Application/chrome.exe"
```

三仓分别计算文件 SHA-256，四组全同。C3 夹具为输入样例，Yjs 往返由 S 的 `test/open/canvas-c3.spec.ts`、F 的 `tests/canvasC3Containers.test.mjs` 以及 M 实验脚本经 S 的 `test/open/v02Lab.ts` 读取真实 Yjs 物化数据验证。M 的 `tests/canvasC3.test.ts` 校验输入和开关。

| 文件 | SHA-256 |
| --- | --- |
| canvasSpec.json | `9bddbdbad628d416ffe80cd9fb2a9743f7f966ba6c4ed3626526f66cead99521` |
| c1.json | `ae681711b8a999b350a5eab4faea5a7cf6557c3263a6ce49adc22ab33fe7a387` |
| c2.json | `8c90770ef23359319a74d3f65431f7399a99f2c991a142745d6410bda63cdda7` |
| c3.json | `2ac0f5edd83e6260b575d72830205271b927a0afbc1aa4853a314a59571285f3` |

本结论覆盖上述用例和浏览器环境。未对已经被历史客户端迁移并保存成泳池的区块执行逆迁移，也未做生产部署或跨浏览器兼容性认证。
