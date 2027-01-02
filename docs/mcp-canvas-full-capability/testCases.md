# GimiMind MCP 画布全能力覆盖三期测试用例规格

[总计划](plan.md) · [跨仓契约](contracts.md) · [第一期 C1](phase1Design.md) · [第二期 C2](phase2Design.md) · [第三期 C3](phase3Design.md)

本文档覆盖 `gmind-map-mcp`（M）、`gmind-map-server`（S）、`gmind-map-front`（F）三仓在 C1–C3 三个开发阶段的 L1 单元测试、L2 接口与 Yjs 集成测试、L3 真实浏览器协作验收，以及**零影响兼容回归矩阵（TC-REG）**。

---

## 0. 测试分层与发布门槛

| 层级 | 载体与环境 | 目标范围 | 门槛 |
|---|---|---|---|
| **L1 单元测试** | M Vitest、S Jest、F Node `node --test` | Canvas Spec 哈希一致、Zod 严格校验、样式与结构互斥规则、KaTeX 校验、Markdown↔HTML 安全编解码、矩阵/区块/自由主题/泳池引擎纯函数、Yjs 序列化往返 | **100% 通过** |
| **L2 隔离集成测试** | 独立 MySQL + Redis + 双实例 S + HTTP/Stdio MCP | `/open/v2` 路由、功能开关隔离、预演 `dryRun + planId`、并发乐观锁、幂等重放、图片分块上传与越权拦截、`open-patch` 精确撤销与冲突检测 | **P0/P1 100% 通过** |
| **L3 浏览器端到端** | 本地真实 Chrome 编辑器 + Yjs Socket 协作 | 浏览器实时渲染所有新样式/公式/富文本/贴纸/图片/覆盖物/矩阵/区块/多泳池、无 Console 报错、双向手动继续编辑不冲突 | **所有关口 P0 闭环通过** |

固定隔离角色矩阵：所有者（Owner）、可编辑协作者（Editor）、只读协作者（Viewer）、无权限用户（Outsider）、已撤销令牌（Revoked）、仅 `mind:read` 令牌（ReadOnlyToken）。

---

## 1. 零影响兼容回归矩阵（`TC-REG`，每期必跑 · 一票阻断）

| 用例 ID | 适用期次 | 优先级 | 测试场景 | 操作与输入 | 预期结果 | 层级 |
|---|---|---:|---|---|---|---|
| **TC-REG-01** | C1/C2/C3 | P0 | 全部新开关关闭时零变化 | `mcp.features` 中 C1/C2/C3 开关全设为 `false`，运行既有 V0.1/V0.2/V0.3 全套自动化用例 | 1. 现有测试 100% 通过<br>2. `GET /capabilities` 新开关均为 `false` | L2 |
| **TC-REG-02** | C1/C2/C3 | P0 | 开关关闭时调用新能力显式拒绝 | 开关为 `false` 时分别调用 `manage_sheet`、`canvasConfig`、传 `textRuns` / `image` / `updateAnnotation` / `addFreeTopic` / `addPool` | 全部返回 `FEATURE_UNAVAILABLE`，数据库、Yjs、操作日志零写入，不静默丢字段 | L1 / L2 |
| **TC-REG-03** | C1/C2/C3 | P0 | 老路径 `/api/v1/open/*` 零破坏 | 使用旧版 M 客户端（0.1.0/0.2.0）通过旧路径创建、读取、编辑导图与流程图 | 行为、返回结构、错误语义与升级前完全一致 | L2 |
| **TC-REG-04** | C1/C2/C3 | P0 | 网页端内置 AI 聊天契约隔离 | 触发 `aiChat` 档位校验并传入仅 `openV2` 允许的新字段（如 `latex`、`fillPattern`、`textRuns`） | 网页端 AI 聊天契约按原白名单拦截，不污染网页 AI 行为 | L1 |
| **TC-REG-05** | C1 | P0 | `tools/list` Schema 体积防膨胀 | 开启 C1 后调用 MCP `tools/list` 测量 JSON 字节体积 | 不包含 72 标记、30+ 导图形状、40+ 骨架或 400+ 贴纸硬编码枚举；总 Schema 体积增幅受控（≤ 25%） | L1 |
| **TC-REG-06** | C2 | P0 | 历史旧文档向后兼容读取与局部编辑 | 加载未含 `summaryId` / `outBorderId` 且含旧 WangEditor HTML 备注的老文档，仅重命名其中一个节点 | 未触碰的备注、外框、概要原样保留零幽灵 diff；`get_diagram(include=['overlays'])` 正确给出 `legacy:` ID | L1 / L2 |
| **TC-REG-07** | C2 | P0 | 既有 `summary` / `outBorder` / `relate` 与 `comment` 旧语法兼容 | 使用 V0.2 原参数格式调用 `summary`、`outBorder`、`relate` 与纯文本 `comment` | 完全按原语义生效，与 C2 新一等覆盖物操作可混用 | L1 / L2 |
| **TC-REG-08** | C2 | P0 | 关闭 C2 开关恢复含媒体节点删除保护 | 将 `canvasC2Media` 切回 `false`，对含图片节点调用 `delete` 与 `move` | 恢复返回原有 `422` / `400` 保护拦截 | L2 |
| **TC-REG-09** | C3 | P0 | 既有流程图单泳池旧操作 100% 兼容 | 在单泳池流程图不传 `poolId` 调用旧 `addLane / renameLane / deleteLane / addGroup / updateGroup / deleteGroup` | 全部按既有逻辑通过，无破坏性必填项 | L1 / L2 |
| **TC-REG-10** | C1/C2/C3 | P0 | 跨角色越权统一拦截 | 对目标导图使用 Viewer、Outsider、Revoked、ReadOnlyToken 调用 manage_sheet、C1–C3 各类写操作及已上传图片绑定；另测个人 prepare_file(image) / finish、文件归属 | 目标导图 Outsider 404，Viewer / ReadOnlyToken 403，Revoked 401；拒绝操作零数据泄露与写入。个人预上传仅凭账号和 mind:write，允许 Viewer / Outsider 为自己上传并绑定自己的导图；跨账号完成或引用拒绝，ReadOnlyToken 403、Revoked 401 | L2 |

---

## 2. 第一期测试用例（`TC-C1` · 关口 G-C1）

| 用例 ID | 模块 | 优先级 | 测试场景 | 操作与输入 | 预期结果 | 层级 |
|---|---|---:|---|---|---|---|
| **TC-C1-01** | C1A | P0 | 三仓 Canvas Spec 一致性与 Resources 读取 | 对比 F/S/M 三份 `canvasSpec.json` SHA-256；通过 MCP 读取 `mindmap-shapes`、`markers`、`styles` 及原有 3 个资源 | 三仓哈希完全一致；所有资源返回完整非空目录；`GET /open/catalog?section=markers` 返回 7 大类 72 项 | L1 / L2 |
| **TC-C1-02** | C1A | P1 | 非法枚举值返回纠错候选 | 传入不存在的 `shape: "cloudx"`、`theme: "nordic-9"`、`backgroundTexture: "unknown"` | 返回 `400 INVALID_ENUM`，携带精确 `fieldPath` 和相近合法 `suggestions` | L1 / L2 |
| **TC-C1-03** | C1B | P0 | 单节点完整 20+ 样式字段读写与重置 | 对普通导图节点设置 8 位透明色 `backgroundColor: "#3366ff80"`、`fillPattern: "hachure"`、`shape: "cloud"`、`width: 260`、`fontFamily`、`fontStyle: "italic"`、`textDecoration: "underline"`、`textDirection: "ver"`、`align: "center"`、`strokeStyle: "dashed"`、`strokeWidth: 3`、`dot: "dashed"`、`branch: "lineElbow"`、`lineEndJoin: "arrow-end-triangle"`、`horizontalOutter: 40`，随后执行 `copyStyle` 与 `resetStyle` | 全部落库、浏览器正确渲染、`get_diagram(include=['style'])` 完整读回；`copyStyle` 正确复制；`resetStyle` 清空可重置样式回退主题 | L1 / L2 / L3 |
| **TC-C1-04** | C1B | P0 | 树表格/矩阵图样式互斥拦截 | 在 `treeTable-top` 与 `matrix-row` 画布尝试修改 `shape`、`branch`、`fillPattern`、`lineColor`、`horizontalOutter`；对非根节点设置渐细线宽 `lineWidth: "a-10"` | 全部返回 `400 STYLE_FIELD_FORBIDDEN` 或 `INVALID_ARGUMENT`，整批回滚零变更 | L1 / L2 |
| **TC-C1-05** | C1B | P0 | 全量 72 标记写入与 `marksPatch` 单删 | 给节点添加星期标记 + P12 + 人像蓝头像（3 个），再通过 `marksPatch: { removeTypes: ['xingqi'] }` 仅移除星期标记 | 首次写入 3 个均生效且浏览器正常显示；单删后保留其余 2 个标记；与 `marks` 同条混用报 `400` | L1 / L2 / L3 |
| **TC-C1-06** | C1B | P0 | 自动编号与子分支混合布局 | 对节点设置 `childSerial: "ChineseNumber"`、`childSerialLevel: 2`，并对另一分支设置 `childrenLayout: { skeleton: "orgChart-defaultSkeleton" }`；反例传入 `mindMap-defaultSkeleton` 作为子分支布局 | 正例落库并写入 `child-serial` / `child-serial-level` / `childrenLayout`，浏览器正确渲染混合布局与中文编号；反例返回 `400` | L1 / L2 / L3 |
| **TC-C1-07** | C1B | P0 | `delete(mode='onlySelf')` 与 `duplicate` | ① 对有 2 个子节点的中间节点执行 `dryRun + planId` 的 `delete(mode='onlySelf')`；② 对含内部 `topiclink` 与 `relations` 的分支执行 `duplicate(deep=true)`；③ 尝试对根节点执行 `onlySelf` 删除或 `duplicate` | ① 中间节点删除、2 个子节点原序提升至父节点原位置；② 副本全部新 `_id`、内部引用重映射到新 ID、原分支不变；③ 根节点反例报错拒绝 | L1 / L2 |
| **TC-C1-08** | C1B | P0 | LaTeX 方程式校验、渲染与清空 | ① 写入合法公式 `\frac{a+b}{c}`；② 写入非法语法 `\frac{a`；③ 对仅含公式无标题节点尝试清空 `latex: null` | ① 通过 KaTeX 校验并在浏览器正确渲染；② 返回 `400 INVALID_LATEX`；③ 拒绝清空防止空节点 | L1 / L2 / L3 |
| **TC-C1-09** | C1C | P0 | `tagLayout`、`showTaskDetails`、`taskNote` 与跨画布锚点 | ① 设置 `tag: "P0;后端"` + `tagLayout: "vertical"`；② 更新任务进度 40%→80% 并附 `taskNote: "联调通过"` + `showTaskDetails: true`；③ 无任务变化传 `taskNote`；④ 设置指向同文档第 2 画布节点的 `topiclink` | ① 标签纵向展示；② `taskHistory` 最新一条 `note === "联调通过"`、节点展示任务明细；③ 报错拒绝；④ 跨画布锚点落库，指向不存在画布或跨文档被拒 | L1 / L2 / L3 |
| **TC-C1-10** | C1D | P0 | 树表格/矩阵创建与 `canvasConfig` 全量更新 | 创建 `treeTable-cuboidLeft` 与 `matrix-row` 导图；对导图执行 `canvasConfig` 修改 `direction`、`backgroundColor`、`backgroundTexture: "papergrain"`、`compact: true`、`aligning: true`、`showComments: true`、`watermark: { show: true, text: "评审稿" }`、`lengendShow: true`、`globalNodeStyle`；反例尝试改 `flowchartMode: true` | 正例全部生效并在浏览器同步渲染；`watermark.text` 超 20 字或篡改 `flowchartMode` 被 `400` 拒绝 | L1 / L2 / L3 |
| **TC-C1-11** | C1E | P0 | 多画布 `manage_sheet` 生命周期与保护 | 依次执行：`create`（导图 + 流程图各 1）→ `rename` → `copy` → `reorder` → `delete`（经 `dryRun + planId`）→ 尝试删除最后 1 张画布 → 用过期 `expectedMetadataRevision` 执行 `rename` | 增改复制排序删除全链路正常且 `list_maps` 顺序一致；删最后一张报 `409 LAST_SHEET_FORBIDDEN`；过期版本报 `409`；删画布后搜索索引与 Yjs 数据同步清理 | L2 / L3 |
| **TC-C1-12** | C1F | P0 | C1 投影读回与字段级精确撤销 | 默认调用 `get_diagram`（不传 `include`）vs 传 `include: ['style','canvasConfig']`；对 `onlySelf` 删除、`duplicate`、`canvasConfig` 分别执行 `restore_history(mode='undoChange')` | 默认返回保持轻量兼容；分组投影精确返回新字段；三类操作撤销均 100% 还原原画布；他人改同字段时撤销报 `UNDO_CONFLICT` | L2 / L3 |

---

## 3. 第二期测试用例（`TC-C2` · 关口 G-C2）

| 用例 ID | 模块 | 优先级 | 测试场景 | 操作与输入 | 预期结果 | 层级 |
|---|---|---:|---|---|---|---|
| **TC-C2-01** | C2A | P0 | 局部富文本 `textRuns` 写入、归一化与读回 | 写入 4 段 `textRuns`（相邻两段同样式、包含加粗/斜体/下划线/删除线/字色/文字背景色/字号/字体），随后用 `get_diagram(include=['richText'])` 读回并在浏览器打开 | 相邻同样式自动合并、`node.text` 与拼接一致、浏览器局部富文本准确渲染；传 `textRuns: null` 清空局部样式仅留纯文本 | L1 / L2 / L3 |
| **TC-C2-02** | C2A | P0 | 纯文本 `rename` 保留原有 `textRuns` 样式 | 对含高亮关键词的节点 `"项目A：核心交付"` 执行 `rename("项目A：核心里程碑")` | 首尾未改动片段的原有局部样式经 `reconcileTopicRuns` 保留，不整段丢失 | L1 / L2 |
| **TC-C2-03** | C2B | P0 | 安全 Markdown 富文本备注双向往返 | 写入含段落、`**加粗**`、`*斜体*`、`__下划线__`、`- 无序列表`、`1. 有序列表` 的 `commentMarkdown`；浏览器打开备注面板查看并编辑；通过 `include=['richText']` 读回 | 服务端编译为无属性白名单 HTML，WangEditor 正常打开渲染无异常；读回 `commentMarkdown` 语义等价；搜索接口按纯文本命中关键字而非 HTML 标签 | L1 / L2 / L3 |
| **TC-C2-04** | C2B | P0 | 备注 XSS 与危险标签注入反例 | 分别传入 `<script>alert(1)</script>`、`<img src=x onerror=alert(1)>`、`<p style="color:red">hi</p>`、`[x](javascript:alert(1))`、同时传 `comment` 与 `commentMarkdown` | 全部返回 `400 UNSAFE_RICH_TEXT` 或 `INVALID_ARGUMENT`，零落库 | L1 / L2 |
| **TC-C2-05** | C2C | P0 | 贴纸与插画目录分页读取与写入 | 读取 `gimimind://catalog/assets` 与 `gimimind://catalog/assets/sticker/business`，给节点设置 `image: { source: "sticker", assetKey: "sticker:business/target", position: "left" }` 与插画 `position: "bottom"`；反例传任意外部 URL | 正例成功写入规范 `imageInfo` 并在浏览器正确布局显示；外部 URL 或非法 `assetKey` 返回 `400 INVALID_ASSET` | L1 / L2 / L3 |
| **TC-C2-06** | C2C | P0 | 本地图片分块上传、校验与绑定节点 | `prepare_file(purpose='image', format='png')` → 分块 `PUT` → `finish` 获取 `assetId` → `edit_mindmap` 引用 `assetId` 挂到节点并设 `position: "right", width: 200`；随后 `image: null` 删除 | 服务端解析真实宽高落盘，浏览器正常加载该图片，`get_diagram(include=['media'])` 正确读回；传 `null` 清除图片 | L2 / L3 |
| **TC-C2-07** | C2C | P0 | 本地图片安全反例（伪魔数/超限/跨账号窃取） | ① 传伪装成 `.png` 的纯文本文件；② 传 >5 MiB 文件；③ 用户 B 引用用户 A 上传的 `assetId`；④ 仅含图片无标题节点清空 `image: null` | ①②返回 `400 INVALID_ASSET`；③返回 `404` / `403` 禁止跨账号引用；④拒绝形成空节点 | L2 |
| **TC-C2-08** | C2D | P0 | 含图片/公式节点移动与预演确认删除 + 撤销 | ① 对含图片和公式的分支执行 `move` 到另一父节点；② 不带 `dryRun/planId` 直接 `delete` 该分支；③ `dryRun` 预演确认 `warnings` 后凭 `planId` 删除；④ 执行 `restore_history(mode='undoChange')` | ① 移动成功且图片/公式零丢失；② 返回 `409 PREVIEW_REQUIRED`；③ 删除成功；④ 撤销后节点、图片、公式 100% 恢复且浏览器显示正常 | L2 / L3 |
| **TC-C2-09** | C2D | P1 | 范围关联节点移动删除的 `rangePolicy` | 节点 B 位于某概要 `[A..C]` 内：① 默认 `rangePolicy='reject'` 删除 B；② `rangePolicy='adjust'` 预演并删除 B；③ 再撤销 | ① 保持原有拒绝报错；② 预演列出受影响概要、提交后概要边界自动调整；③ 撤销后原节点与原概要范围完整恢复 | L1 / L2 |
| **TC-C2-10** | C2E | P0 | 标注、概要、外框完整样式读写与重置 | 依次调用 `updateAnnotation`、`upsertSummary`（含 `lineShape`、`topicShape`、`isRough`、`width`、文字样式）、`upsertOutBorder`（含 `lineStyle: "long-dashed-dot"`、`isRough: true`），再执行 `resetStyle: true` 与按 ID 删除 | 所有样式精确落盘、浏览器实时渲染与前端面板完全一致、支持按 ID 删除与单次撤销 | L1 / L2 / L3 |
| **TC-C2-11** | C2E | P0 | 关联线一等 ID、完整样式、两点多线与反转方向 | 在节点 A→B 间创建 2 条不同样式关联线（一条 `curved + dashed + isAnimated`，一条 `rounded-zigzag + solid + arrow-end-diamond`）；按 `relationId` 仅修改第 1 条颜色、反转第 2 条方向（变成 B→A）、删除第 1 条 | 两条线互不干扰；反转后第 2 条正确迁移到节点 B 的 `relations` 并交换起止点；浏览器实时刷新方向；撤销后恢复原方向与两条线 | L1 / L2 / L3 |
| **TC-C2-12** | C2F | P0 | Yjs 双端实时协作并发编辑富内容与覆盖物 | 浏览器打开画布：用户在前端修改节点 A 文本，同时 MCP 用 `updateAnnotation` 给节点 A 改标注气泡色并给节点 B 加贴纸 | 双方在最新 revision 下互不覆盖、浏览器 2 秒内实时同步无报错 | L2 / L3 |

---

## 4. 第三期测试用例（`TC-C3` · 关口 G-C3）

| 用例 ID | 模块 | 优先级 | 测试场景 | 操作与输入 | 预期结果 | 层级 |
|---|---|---:|---|---|---|---|
| **TC-C3-01** | C3A | P0 | 导图自由主题创建、更新与双向互转 | ① `addFreeTopic(pos={x:420,y:-180}, skeleton='orgChart-defaultSkeleton', direction='bottom')` 并加子节点；② `updateFreeTopic` 改坐标与方向；③ 普通分支 `detachToFreeTopic`；④ 自由主题 `attachFreeTopic` 挂回主树 | ①②坐标与独立结构正确并在浏览器独立渲染；③④`childrenLayout` 与 `skeleton` 按前端规则无损互转，撤销后还原原归属 | L1 / L2 / L3 |
| **TC-C3-02** | C3A | P1 | 自由主题非法几何反例 | 传入 `pos: { x: NaN, y: 0 }`、`pos: { x: 999999, y: 0 }`、对普通节点调用 `updateFreeTopic`、对根节点调用 `detachToFreeTopic` | 全部返回 `400 INVALID_ARGUMENT`，零写入 | L1 |
| **TC-C3-03** | C3B | P0 | 导图画布区域完整样式、层级与撤销 | 在导图画布执行 `addCanvasArea` → `updateCanvasArea`（设 `stroke`、`strokeWidth: 3`、`strokeStyle: "dashed-dot"`、`fill: "#2563eb1a"`、`radius: 12`、`isAnimated: true`、`layerAction: "bottom"`）→ `deleteCanvasArea`（预演确认）→ 撤销 | 导图模式正确渲染带动画虚线圆角分区框，内部节点不受删除影响，撤销完整还原 | L1 / L2 / L3 |
| **TC-C3-04** | C3B | P0 | 矩阵图行列编辑与边界保护 | 在 `matrix-row` 与 `matrix-column` 画布依次执行 `matrixHeader` 的 `insertBefore`、`insertAfter`、`rename`、`movePrev`、`moveNext`、`delete`（预演确认）→ 删至仅剩 1 列后再删；在普通 `mindMap` 画布调用 `matrixHeader` | 合法行列操作准确同步单元格与表头、浏览器矩阵渲染正常且支持撤销；删最后 1 列和非矩阵画布均报 `400 INVALID_MATRIX_OPERATION` | L1 / L2 / L3 |
| **TC-C3-05** | C3C | P0 | 流程图单节点全几何、层级与完整样式 | 在流程图 `addNode` / `updateNode` 设置显式 `pos`、`width: 180`、`height: 96`、`rotation: 45`、`layerAction: "top"`、`fillPattern: "solid-hand-drawn"`、`strokeStyle: "dashed"`、`strokeWidth: 3`、8 位透明色、`fontFamily`、`align`、`textDirection`，并执行 `duplicateNode` / `copyNodeStyle` | 不开 `autoRelayout` 时坐标/尺寸/旋转精确落盘，浏览器正确旋转渲染且连接点跟随旋转，`get_diagram(include=['geometry','style'])` 完整读回 | L1 / L2 / L3 |
| **TC-C3-06** | C3C | P0 | 流程图节点复用全量富内容 | 给流程图节点写入 `textRuns`、`commentMarkdown`、`annotation`、`tag` + `tagLayout`、`marks`、`isTask` + 任务进度/备注、`latex` 与本地上传 `image` | 与导图节点一致地校验落盘并在浏览器正常渲染；撤销可逐字段还原 | L2 / L3 |
| **TC-C3-07** | C3C | P0 | 流程图连线全样式、显式端口、反转与删步接回 | ① 创建带 `sourcePort: 'right'`、`targetPort: 'left'`、`lineShape: 'rounded-zigzag'`、`lineStyle: 'long-dashed'`、`isAnimated: true`、`endPointShape: 'arrow-end-spearhead'` 的边；② `reverseEdge`；③ `resetEdgeRoute`；④ 对 `A → B → C` 中间节点 B 执行预演确认的 `deleteStepAndReconnect` | ①②③样式、端口与方向准确生效；④ B 删除且自动生成 `A → C` 连线；撤销后完整恢复 B 及原两条边 | L1 / L2 / L3 |
| **TC-C3-08** | C3D | P0 | 流程图区块节点（Compartment）分组/行全生命周期 | `addCompartmentNode(preset='sysmlBlock')` → `updateCompartment` 依次执行 `addSection`（group + 2 rows）、`updateSection`（改行文本、行高、背景色、字体、对齐）、`moveSection`、`deleteSection`；反例对普通 `rect` 节点调用 `updateCompartment` | 区块节点在浏览器正确分栏/分行渲染且可手动拖拽；反例返回 `400 INVALID_COMPARTMENT_OPERATION` | L1 / L2 / L3 |
| **TC-C3-09** | C3E | P0 | 多泳池创建、泳道折叠、排序与完整样式 | ① 同画布创建 2 个泳池（1 纵向、1 横向）；② `updatePool` 修改表头色/背景/分隔线样式/字体；③ `updateLane` 修改单泳道填充色、尺寸并设为 `collapsed: true`；④ `reorderLanes`；⑤ 多泳池时 `addLane` 不传 `poolId`（反例）与传 `poolId`（正例）；⑥ `deletePool`（预演确认） | 多泳池互不覆盖、浏览器正确显示折叠泳道与自定义样式；缺 `poolId` 清晰报错；删泳池保留原节点并解绑 `swimlaneId`，可完整撤销 | L1 / L2 / L3 |
| **TC-C3-10** | C3F | P0 | 几何与容器分组投影及大响应自适应分页 | 在含 2 泳池 + 3 画布区域 + 20 区块/图形节点的流程图调用 `get_diagram(include=['geometry','containers'])` 与默认 `get_diagram` | 默认响应紧凑；带 `include` 返回完整几何与容器结构；超 126 KiB 自动分页给出 `hasMore` 与 `cursor` | L1 / L2 |
| **TC-C3-11** | C3F | P0 | 超限画布 `largeEdit` 分级放开边界 | 构造 350 节点导图并开启 `largeEdit`：① 批量修改 10 节点样式与备注并新增 5 节点；② 单批传 51 操作；③ 单批净增 21 节点；④ 150 节点流程图传 `autoRelayout: true` | ① 成功提交并同步浏览器；②③④按分级红线拒绝返回 `413` / `422` | L2 |
| **TC-C3-12** | C3F | P0 | C1–C3 端到端全能力混合文档贯通 | 同一混合文档（Sheet1 导图含自由主题/分区/富文本/贴纸/图片/一等覆盖物、Sheet2 矩阵图、Sheet3 多泳池区块流程图）经双实例 S + HTTP/Stdio + 真实 Chrome 完成全量编辑、并发冲突重读、撤销与 PNG 导出 | 所有画布浏览器实时渲染零异常、PNG 导出正常、撤销精确、重放幂等 | L3 |

---

## 5. 三仓自动化测试落盘规划

| 仓库 | 测试文件与夹具规划 | 覆盖范围 |
|---|---|---|
| **`gmind-map-mcp`** | `tests/canvasSpec.test.ts`<br>`tests/canvasC1.test.ts`<br>`tests/canvasC2.test.ts`<br>`tests/canvasC3.test.ts`<br>`tests/fixtures/c1.json`、`c2.json`、`c3.json`<br>`tests/isolatedCanvasLab.mjs`（隔离双实例联调脚本） | Schema 体积、Resources 目录、严格入参、错误码透传、客户端调用契约与端到端隔离验收 |
| **`gmind-map-server`** | `test/open/canvas-spec.spec.ts`<br>`test/open/canvas-c1.spec.ts`<br>`test/open/canvas-c2.spec.ts`<br>`test/open/canvas-c3.spec.ts`<br>`test/open/rich-comment-security.spec.ts`<br>`test/open/c1.json`、`c2.json`、`c3.json` | 引擎校验与执行、开关隔离、XSS/图片安全反例、Yjs 序列化、Compare/Patch 撤销、多画布并发与权限矩阵 |
| **`gmind-map-front`** | `tests/canvasSpecSync.test.mjs`<br>`tests/canvasC1Render.test.mjs`<br>`tests/canvasC2RichAndOverlay.test.mjs`<br>`tests/canvasC3Containers.test.mjs`<br>`tests/c1.json`、`c2.json`、`c3.json` | Spec 导出确定性、Yjs `yjsSheet` 双端往返、局部富文本 `reconcileTopicRuns`、自由主题互转、矩阵/区块/多泳池渲染兼容 |
