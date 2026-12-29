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
	category: 'basic' | 'data' | 'architecture' | 'annotation'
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
	{ shape: 'dataStorage', category: 'data', label: '数据存储', usage: '对象存储、队列、缓存区' },
	{ shape: 'manualInput', category: 'data', label: '人工输入', usage: '用户表单填写、人工审核输入' },
	{ shape: 'delay', category: 'data', label: '延迟/等待', usage: '异步回调等待、定时触发' },
	{ shape: 'server', category: 'architecture', label: '服务器', usage: '后端微服务、网关节点' },
	{ shape: 'computer', category: 'architecture', label: '桌面端/浏览器', usage: 'Web 前端、管理后台' },
	{ shape: 'mobilePhone', category: 'architecture', label: '移动端', usage: 'App、小程序终端' },
	{ shape: 'user', category: 'architecture', label: '用户/角色', usage: '发起者、审批人、外部客户' },
	{ shape: 'cloud', category: 'architecture', label: '云服务', usage: '第三方云平台、外部 API' },
	{ shape: 'folder', category: 'architecture', label: '目录/模块', usage: '文件归档、代码包' },
	{ shape: 'circle', category: 'annotation', label: '圆形连接点', usage: '流程汇合点、跳转锚点' },
	{ shape: 'polygonSide6', category: 'annotation', label: '六边形', usage: '准备步骤、初始化配置' },
	{ shape: 'stickyNote', category: 'annotation', label: '便签', usage: '补充说明、注意事项' },
	{ shape: 'annotation', category: 'annotation', label: '注释框', usage: '对关键步骤添加技术注释' }
]

export const FLOWCHART_DIRECTIONS = ['TB', 'LR', 'BT', 'RL'] as const

export const FLOWCHART_SHAPE_NAMES = FLOWCHART_SHAPES.map(item => item.shape)
