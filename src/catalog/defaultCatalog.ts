export interface StructureFamilyInfo {
	family: string
	label: string
	description: string
	recommendedFor: string
	variants: string[]
	exampleStructures: string[]
}

export interface ThemeFamilyInfo {
	family: string
	label: string
	tone: string
	recommendedFor: string
	variants: string[]
}

export interface FlowchartShapeInfo {
	shape: string
	category: 'basic' | 'geometry' | 'data' | 'architecture' | 'annotation' | 'arrow'
	label: string
	usage: string
}

export const STRUCTURE_FAMILIES: StructureFamilyInfo[] = [
	{
		family: 'mindMap',
		label: '思维导图',
		description: '中心主题向四周发散的经典脑图结构',
		recommendedFor: '头脑风暴、知识体系梳理、读书笔记、产品全景规划',
		variants: [
			'defaultSkeleton',
			'underlinePlain',
			'circleRect',
			'boldUnderline',
			'thinUnderline',
			'plainArrow',
			'singleBreakangleRough',
			'defaultRough',
			'ellipseRough'
		],
		exampleStructures: ['mindMap-defaultSkeleton', 'mindMap-circleRect', 'mindMap-underlinePlain']
	},
	{
		family: 'logicChart',
		label: '逻辑结构图',
		description: '自左向右单向展开的严谨逻辑层级图',
		recommendedFor: '技术方案拆解、代码库模块分析、PRD 需求拆解、因果推理',
		variants: [
			'defaultSkeleton',
			'fillText',
			'fillUnderlineText',
			'doubleRect',
			'doubleQuotes',
			'circleRectUnderlineRough',
			'defaultRough'
		],
		exampleStructures: ['logicChart-defaultSkeleton', 'logicChart-fillText', 'logicChart-doubleRect']
	},
	{
		family: 'orgChart',
		label: '组织架构图',
		description: '自上而下展开的层级架构图',
		recommendedFor: '团队组织架构、系统分层拓扑、WBS 工作分解结构',
		variants: ['defaultSkeleton', 'fillText', 'underlineText', 'defaultRough'],
		exampleStructures: ['orgChart-defaultSkeleton', 'orgChart-fillText']
	},
	{
		family: 'fishBone',
		label: '鱼骨图',
		description: '主干指向结果、鱼刺展开归因的根因分析图',
		recommendedFor: '线上故障复盘（Postmortem）、质量归因、人机料法环分析',
		variants: ['defaultSkeleton', 'defaultFill', 'fishFill', 'fillUnderline', 'defaultRough'],
		exampleStructures: ['fishBone-defaultSkeleton', 'fishBone-fishFill']
	},
	{
		family: 'timeLineMap',
		label: '时间轴',
		description: '沿时间线依次排列阶段与里程碑',
		recommendedFor: '产品路线图（Roadmap）、版本迭代计划、项目排期、历史演进',
		variants: ['defaultSkeleton', 'lineCircle'],
		exampleStructures: ['timeLineMap-defaultSkeleton', 'timeLineMap-lineCircle']
	},
	{
		family: 'braceMap',
		label: '括号图',
		description: '通过大括号清晰表达整体与局部组成关系',
		recommendedFor: '系统组成拆解、预算/指标构成、概念分类归并',
		variants: ['defaultSkeleton', 'polygonSide6Dashed', 'boldUnderline', 'doubleUnderline'],
		exampleStructures: ['braceMap-defaultSkeleton', 'braceMap-boldUnderline']
	},
	{
		family: 'treeMap',
		label: '树形图',
		description: '紧凑缩进式目录树布局，适合高密度层级',
		recommendedFor: '目录结构、API 路由清单、测试用例大纲、Checklist',
		variants: ['defaultSkeleton', 'doubleTree'],
		exampleStructures: ['treeMap-defaultSkeleton', 'treeMap-doubleTree']
	}
]

const THEME_FAMILY_DEFINITIONS: Array<{
	family: string
	label: string
	tone: string
	recommendedFor: string
}> = [
	{ family: 'rainbow', label: '彩虹', tone: '鲜明多彩', recommendedFor: '通用脑图、多分支区分' },
	{ family: 'energy', label: '活力', tone: '明亮暖色', recommendedFor: '营销策划、活动复盘' },
	{ family: 'dancing', label: '舞动', tone: '灵动活泼', recommendedFor: '创意发散、设计评审' },
	{ family: 'dawn', label: '晨曦', tone: '柔和暖光', recommendedFor: '产品规划、年度总结' },
	{ family: 'forest', label: '森屿', tone: '清新自然绿', recommendedFor: '工程架构、知识整理、技术文档' },
	{ family: 'aurora', label: '极光', tone: '科技冷色', recommendedFor: '系统设计、研发方案、AI 专题' },
	{ family: 'graphite', label: '石墨', tone: '克制中性灰', recommendedFor: '正式汇报、审计文档、管理架构' },
	{ family: 'paper', label: '纸本', tone: '极简米白', recommendedFor: '读书笔记、论文梳理、打印导出' },
	{ family: 'ocean', label: '海盐', tone: '清爽海蓝', recommendedFor: '数据架构、SaaS 产品设计' },
	{ family: 'code', label: '代码', tone: '深色极客', recommendedFor: '代码库分析、后端架构、研发演示' },
	{ family: 'sakura', label: '樱花', tone: '柔粉雅致', recommendedFor: '内容运营、品牌策划' },
	{ family: 'kimono', label: '和风', tone: '沉稳东方色', recommendedFor: '文化专题、专题研究' },
	{ family: 'innocence', label: '纯真', tone: '轻盈浅色', recommendedFor: '教学课件、入门指南' },
	{ family: 'mint', label: '薄荷', tone: '清透蓝绿', recommendedFor: '敏捷迭代、需求拆解' },
	{ family: 'retro', label: '复古', tone: '暖棕复古', recommendedFor: '历史时间轴、案例复盘' },
	{ family: 'terminal', label: '终端', tone: '暗色命令行', recommendedFor: '运维链路、DevOps、安全分析' },
	{ family: 'dessert', label: '甜点', tone: '柔和暖彩', recommendedFor: '用户旅程、体验设计' },
	{ family: 'vanilla', label: '香草', tone: '淡雅奶油', recommendedFor: '长文总结、会议纪要' },
	{ family: 'candy', label: '糖果', tone: '高饱和明快', recommendedFor: '头脑风暴、视觉分区' },
	{ family: 'neon', label: '亮虹', tone: '深底霓虹', recommendedFor: '黑客松、大屏演说' },
	{ family: 'hearth', label: '壁炉', tone: '温润陶红', recommendedFor: '复盘总结、故事线' },
	{ family: 'wisteria', label: '紫藤', tone: '优雅淡紫', recommendedFor: '战略规划、商业模式' },
	{ family: 'iris', label: '魅影', tone: '深邃紫蓝', recommendedFor: '高阶架构、演说展示' },
	{ family: 'classicsPrimary', label: '经典', tone: '传统商务蓝', recommendedFor: '政企汇报、标准组织架构' }
]

export const THEME_FAMILIES: ThemeFamilyInfo[] = THEME_FAMILY_DEFINITIONS.map(item => ({
	...item,
	variants: Array.from({ length: 6 }, (_, index) => `${item.family}-${index}`)
}))

export const ALL_THEMES: string[] = THEME_FAMILIES.flatMap(item => item.variants)

// 离线元数据与 Open API 的 flowchartShapes 顺序一致，Zod 和资源目录共用此表。
export const FLOWCHART_SHAPES: FlowchartShapeInfo[] = [
	{ shape: 'ellipticRect', category: 'basic', label: '圆角胶囊/起止框', usage: '开始、结束节点' },
	{ shape: 'rect', category: 'basic', label: '矩形', usage: '标准处理步骤、操作任务' },
	{ shape: 'circleRect', category: 'basic', label: '圆角矩形', usage: '柔和步骤节点、服务动作' },
	{ shape: 'diamond', category: 'basic', label: '菱形', usage: '条件判断、分支决策（是/否）' },
	{ shape: 'parallelogram', category: 'basic', label: '平行四边形', usage: '输入/输出数据' },
	{ shape: 'subprocess', category: 'basic', label: '子流程', usage: '可展开的封装子流程' },
	{ shape: 'database', category: 'data', label: '数据库', usage: 'MySQL/Redis/持久化存储' },
	{ shape: 'documentShape', category: 'data', label: '文档', usage: '单份报告、合同、配置文件' },
	{ shape: 'multipleDocuments', category: 'data', label: '多文档', usage: '批量单据、日志集合' },
	{ shape: 'dataStorage', category: 'data', label: '数据存储', usage: '对象存储、缓存区' },
	{ shape: 'manualInput', category: 'data', label: '人工输入', usage: '用户表单填写、人工审核输入' },
	{ shape: 'delay', category: 'data', label: '延迟/等待', usage: '异步回调等待、流程暂停' },
	{ shape: 'server', category: 'architecture', label: '服务器', usage: '后端微服务、网关节点' },
	{ shape: 'computer', category: 'architecture', label: '桌面端/浏览器', usage: 'Web 前端、管理后台' },
	{ shape: 'mobilePhone', category: 'architecture', label: '移动端', usage: 'App、小程序终端' },
	{ shape: 'user', category: 'architecture', label: '用户/角色', usage: '发起者、审批人、外部客户' },
	{ shape: 'cloud', category: 'architecture', label: '云服务', usage: '第三方云平台、外部 API' },
	{ shape: 'folder', category: 'architecture', label: '目录/模块', usage: '文件归档、代码包' },
	{ shape: 'circle', category: 'annotation', label: '圆形连接点', usage: '流程汇合点、跳转锚点' },
	{ shape: 'polygonSide6', category: 'annotation', label: '六边形', usage: '准备步骤、初始化配置' },
	{ shape: 'stickyNote', category: 'annotation', label: '便签', usage: '补充说明、注意事项' },
	{ shape: 'annotation', category: 'annotation', label: '注释框', usage: '对关键步骤添加技术注释' },
	{ shape: 'trapezoid', category: 'geometry', label: '正梯形', usage: '上窄下宽的分层结构、容量扩展' },
	{ shape: 'pentagon', category: 'geometry', label: '正五边形', usage: '五项要素、阶段标识' },
	{ shape: 'rightTriangle', category: 'geometry', label: '直角三角形', usage: '递增趋势、斜坡与角标' },
	{ shape: 'cross', category: 'geometry', label: '十字', usage: '加法、补充项或急救标识' },
	{ shape: 'doubleCircle', category: 'basic', label: '同心双圆', usage: '状态机或工作流的终止态' },
	{ shape: 'horizontalCylinder', category: 'data', label: '横向圆柱体', usage: 'MQ、Kafka 消息队列、管道或直接存取存储' },
	{ shape: 'upDownArrow', category: 'arrow', label: '上下双向箭头', usage: '上下层双向交互、同步' },
	{ shape: 'horizontalDivider', category: 'geometry', label: '水平分割线', usage: '分隔上下两组内容，适合短标签' },
	{ shape: 'verticalDivider', category: 'geometry', label: '垂直分割线', usage: '分隔左右两栏，适合短标签' },
	{ shape: 'sequentialData', category: 'data', label: '顺序数据', usage: '磁带、依次读写的归档记录' },
	{ shape: 'collate', category: 'basic', label: '整理', usage: '按次序整理、配对或校对记录' },
	{ shape: 'singleCutCard', category: 'data', label: '单切角卡片', usage: '左上切角的标准穿孔卡片输入' },
	{ shape: 'standardDisplay', category: 'data', label: '标准显示', usage: '左尖右圆的屏幕输出、结果展示' },
	{ shape: 'doubleRect', category: 'basic', label: '双矩形', usage: '批处理或多实例任务' },
	{ shape: 'topRoundedRect', category: 'geometry', label: '上圆角矩形', usage: '面板标题与顶部区块' },
	{ shape: 'chamferedRect', category: 'geometry', label: '四角切角矩形', usage: '突出边界明确的功能块' },
	{ shape: 'ring', category: 'geometry', label: '圆环', usage: '环形标记、占位或强调区域' },
	{ shape: 'halfCircle', category: 'geometry', label: '半圆', usage: '拱形入口、半圆模块' },
	{ shape: 'frameBox', category: 'geometry', label: '标题栏容器框', usage: '说明带标题的分区，实际分组使用 groups' },
	{ shape: 'packageBox', category: 'architecture', label: '包容器框', usage: '软件包、命名空间、模块边界' },
	{ shape: 'ovalCallout', category: 'annotation', label: '椭圆对话气泡', usage: '对话、反馈与引语' },
	{ shape: 'thoughtCloud', category: 'annotation', label: '思考气泡', usage: '假设、思路与待确认事项' },
	{ shape: 'leaderAnnotation', category: 'annotation', label: '引导线注释框', usage: '用折线指向被说明的细节' },
	{ shape: 'banner', category: 'annotation', label: '横幅', usage: '标出阶段名称、里程碑或提示' },
	{ shape: 'curvedArrow', category: 'arrow', label: '弯曲箭头', usage: '单向转折、路径转向' },
	{ shape: 'cycleArrow', category: 'arrow', label: '循环箭头', usage: '重试、刷新与周期迭代' },
	{ shape: 'timer', category: 'architecture', label: '定时器', usage: '时钟、定时任务、延时触发' },
	{ shape: 'messageEnvelope', category: 'architecture', label: '消息信封', usage: '事件通知、邮件或异步消息' },
	{ shape: 'lock', category: 'architecture', label: '锁', usage: '访问权限、鉴权或互斥保护' },
	{ shape: 'gear', category: 'architecture', label: '齿轮', usage: '配置处理、后台服务与自动化任务' },
	{ shape: 'flowchartTree', category: 'architecture', label: '角色（Actor）', usage: '外部角色、用例参与者或发起系统' },
	{ shape: 'summingJunction', category: 'basic', label: '或连接点（Or）', usage: '圆内正十字（+），任一分支可继续' },
	{ shape: 'orJunction', category: 'basic', label: '汇总连接点（Summing Junction）', usage: '圆内斜叉（×），多路结果汇总' },
	{ shape: 'chamferedTopRect', category: 'basic', label: '循环开始（上切角）', usage: '标记循环入口，与 loopStart 配对' },
	{ shape: 'loopStart', category: 'basic', label: '循环结束（下切角）', usage: '标记循环出口，与 chamferedTopRect 配对' },
	{ shape: 'concaveHexagon', category: 'geometry', label: '凹六边形', usage: '内收的分段或过渡模块' },
	{ shape: 'card', category: 'data', label: '卡片', usage: '传统双切角卡片或单据' },
	{ shape: 'display', category: 'data', label: '显示', usage: '保留原有内凹右边的显示符号' },
	{ shape: 'invertedTrapezoid', category: 'basic', label: '倒梯形', usage: '手工操作、上宽下窄的收敛过程' },
	{ shape: 'label', category: 'arrow', label: '箭头标签', usage: '阶段标志、非对称标签' },
	{ shape: 'default', category: 'geometry', label: '小圆角矩形', usage: '通用节点、轻微圆角的步骤' },
	{ shape: 'ellipse', category: 'geometry', label: '椭圆', usage: '描绘用例或概念' },
	{ shape: 'rightArrow', category: 'arrow', label: '向右箭头', usage: '向右推进的阶段' },
	{ shape: 'shield', category: 'geometry', label: '盾形', usage: '保护区域或跨页连接' },
	{ shape: 'leftRightArrow', category: 'arrow', label: '左右双向箭头', usage: '两侧交换、双向关联' },
	{ shape: 'diamondDivider', category: 'basic', label: '分隔菱形', usage: '数据排序、上下区分的判断' },
	{ shape: 'parallelProcess', category: 'basic', label: '并行处理', usage: '并发活动或任务同步' },
	{ shape: 'internalStorage', category: 'data', label: '内部存储', usage: '内存或程序内部数据' },
	{ shape: 'merge', category: 'basic', label: '合并', usage: '多个分支合并为一条路径' },
	{ shape: 'extract', category: 'basic', label: '提取', usage: '筛选或提取所需数据' },
	{ shape: 'speechBubble', category: 'annotation', label: '对话气泡', usage: '用户对话、回复' },
	{ shape: 'horizontalBrace', category: 'annotation', label: '横向大括号', usage: '汇总并列项' },
	{ shape: 'verticalBrace', category: 'annotation', label: '纵向大括号', usage: '归纳纵向列表' },
	{ shape: 'isometricCube', category: 'geometry', label: '等距立方体', usage: '等距视角的组件或实体' },
	{ shape: 'paperTape', category: 'data', label: '纸带', usage: '顺序输入输出的纸带介质' },
	{ shape: 'triangleRight', category: 'geometry', label: '右向三角形', usage: '播放、方向或推进标记' },
	{ shape: 'cuboid', category: 'geometry', label: '立方体', usage: '立体模块或物理设备' },
	{ shape: 'octagon', category: 'geometry', label: '八边形', usage: '停止或警示标记' },
	{ shape: 'leftArrow', category: 'arrow', label: '向左箭头', usage: '向左回退的步骤' },
	{ shape: 'upArrow', category: 'arrow', label: '向上箭头', usage: '向上汇报、提升' },
	{ shape: 'downArrow', category: 'arrow', label: '向下箭头', usage: '向下分发、下钻' },
	{ shape: 'notchedArrow', category: 'arrow', label: '燕尾箭头', usage: '依次衔接的阶段' },
	{ shape: 'slenderArrow', category: 'arrow', label: '细长箭头', usage: '跨较长距离指示方向' },
	{ shape: 'bendArrow', category: 'arrow', label: '直角转弯箭头', usage: '直角转向' },
	{ shape: 'roundedBendArrow', category: 'arrow', label: '圆角转弯箭头', usage: '平滑转向' },
	{ shape: 'doubleBendArrow', category: 'arrow', label: '双向转弯箭头', usage: '转角处的双向沟通' },
	{ shape: 'uTurnArrow', category: 'arrow', label: 'U形回转箭头', usage: '返回前序步骤' },
	{ shape: 'jumpInArrow', category: 'arrow', label: '弧形箭头', usage: '跨步骤跳入流程' },
	{ shape: 'quadArrow', category: 'arrow', label: '四向箭头', usage: '四方分发' },
	{ shape: 'triadArrow', category: 'arrow', label: '三向箭头', usage: '三路扩散' },
	{ shape: 'arrowCallout', category: 'arrow', label: '单向箭头标注框', usage: '指向单个对象的说明' },
	{ shape: 'doubleArrowCallout', category: 'arrow', label: '双向箭头标注框', usage: '比较两端对象' },
	{ shape: 'stylisedArrow', category: 'arrow', label: '异形箭头', usage: '突出方向或快速推进' },
	{ shape: 'diagonalRoundedRect', category: 'geometry', label: '斜向圆角矩形', usage: '斜对角圆角的步骤卡片' },
	{ shape: 'ticket', category: 'geometry', label: '票券', usage: '订单凭证、入场券' },
	{ shape: 'sideBorders', category: 'geometry', label: '双侧边框', usage: '强调左右边界' },
	{ shape: 'leftBorder', category: 'geometry', label: '单侧边框', usage: '标出左侧边界' },
	{ shape: 'topLeftCorner', category: 'geometry', label: '左上直角框', usage: '标出区域左上角' },
	{ shape: 'bottomRightCorner', category: 'geometry', label: '右下直角框', usage: '标出区域右下角' },
	{ shape: 'openOctagon', category: 'geometry', label: '开口八边形', usage: '未闭合的多边形区域' },
	{ shape: 'star', category: 'geometry', label: '五角星', usage: '重点、收藏或评级' },
	{ shape: 'fourPointStar', category: 'geometry', label: '四角星', usage: '亮点与创新' },
	{ shape: 'sixPointStar', category: 'geometry', label: '六角星', usage: '六向要素与标志' },
	{ shape: 'burst', category: 'geometry', label: '爆裂形', usage: '突发事件与警报' },
	{ shape: 'heart', category: 'geometry', label: '心形', usage: '偏好或满意度' }
]

export const FLOWCHART_DIRECTIONS = ['TB', 'LR', 'BT', 'RL'] as const

export const FLOWCHART_SHAPE_NAMES = FLOWCHART_SHAPES.map(item => item.shape)
