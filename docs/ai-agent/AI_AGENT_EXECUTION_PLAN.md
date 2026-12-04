# Drag Visual BI · AI Agent 功能规划与目标执行文件

> 版本：v1.0（2026-12-02）
> 适用仓库：`drag-visual`（apps/web + apps/api + packages/*）
> 目标读者：产品、前端、后端、测试
> 状态：待评审

---

## 0. 一句话目标

在不破坏现有「数据集 → 绑定 → 看板 → 发布」主链路的前提下，引入一个**受控、可审计、可撤销**的 BI Agent：让用户可以**用自然语言问数、建图、搭看板、读懂数据**，且 Agent 的一切产出都必须落到现有 Zod 契约（`DatasetQueryRequest`、`EditorCommand`、`DashboardSchema`、`CalculatedMetric` 等）上，经过校验后才生效。

---

## 1. 现状分析：为什么这个项目适合加 Agent

| 现有能力 | 位置 | 对 Agent 的意义 |
| --- | --- | --- |
| 强类型契约（Zod） | `packages/contracts/src/dashboard.ts`、`dataset.ts` | Agent 输出可**直接用 schema 校验**，LLM 幻觉不会写坏数据 |
| 结构化查询协议（groupBy / measures / 5 类 filter） | `DatasetQueryRequest` | Agent **不需要生成 SQL**，只生成 JSON 查询，天然防注入 |
| 组件注册表（类型、插槽、可接受字段类型、默认 props） | `packages/component-registry` | 可作为 Agent 的“图表知识库”，自动选图、自动绑定 |
| 命令式编辑器 + 撤销/重做 | `packages/editor-core`（`EditorCommand`、`history.ts`） | Agent 的修改 = 一组命令，**用户可一键撤销** |
| 计算指标 / 计算字段 | `CalculatedMetric`、`data-center/calculatedFields.ts` | 自然语言 → 公式 token，落地成本低 |
| 指标洞察 / 指标预警组件（规则模板） | `kpiInsight.ts`、`metricAlert.ts` | 已有“洞察”心智，Agent 可升级为“智能解读 + 归因” |
| 多数据源（上传 Excel/CSV、MySQL/PG 数据库表） | `apps/api/src/datasets/*` | Agent 工具层直接复用 `DatasetService`，权限天然隔离 |
| 用户/会话/归属（ownerId） | Prisma `UserRecord`、`SessionRecord` | Agent 以当前用户身份执行工具，避免越权 |
| Linux 云服务器部署 | `apps/api` (Node.js + NestJS) | **OpenAI 兼容协议**：可接入千问（阿里云百炼）、DeepSeek 官方 API，或私有化部署的 vLLM / Ollama |

**结论**：项目“契约 + 命令 + 注册表”的架构非常适合做 **Tool-Calling Agent**。核心原则是：**LLM 只负责“理解意图 + 选择工具 + 填参数 + 组织语言”，计算与写入全部由现有确定性代码完成。**

---

## 2. 推荐 AI Agent 功能清单（按优先级）

### 2.1 总览

| 优先级 | 功能 | 场景入口 | 用户价值 | 实现难度 | 依赖现有能力 |
| --- | --- | --- | --- | --- | --- |
| **P0** | F1 · AI 问数（自然语言查询） | 看板首页 / 数据中心 / 编辑器 | 业务人员不会配图也能拿到数 | 中 | `DatasetQueryRequest`、schema、字段选项接口 |
| **P0** | F2 · AI 建图 & 改图助手 | 编辑器右侧 Copilot 面板 | 配图效率提升，降低学习成本 | 中 | `component-registry`、`EditorCommand` |
| **P0** | F3 · 图表 / 看板 AI 解读 | 编辑器、预览页、发布页 | 看懂数据：趋势、异常、结论 | 中低 | 已渲染数据 + 确定性统计 |
| **P1** | F4 · 一键生成看板 | 看板首页“AI 新建” | 从 0 到 1 搭建看板 | 中高 | F1 + F2 + `DashboardSchema` |
| **P1** | F5 · 计算指标 / 计算字段助手 | `CalculatedMetricDrawer`、数据中心 | “毛利率 =（收入-成本）/收入”一句话生成 | 低 | `CalculatedMetric` token 结构 |
| **P1** | F6 · 智能预警与归因分析 | 指标预警组件、AI 解读 | “为什么下降？”——自动下钻找贡献因子 | 中高 | 多次 groupBy 查询 + 统计 |
| **P1** | F7 · 数据准备助手 | 数据中心 / 上传后 | 字段中文名、类型纠正、数据质量提示 | 低 | 上传数据集 schema、draft/publish |
| **P2** | F8 · 看板体检（Design & Data QA） | 编辑器工具栏“体检” | 发布前发现绑定错误、字段漂移、布局问题 | 中 | `validateBinding`、`useDatasetSchemaDrift`、`canvasLayout` |
| **P2** | F9 · 产品使用 Copilot（RAG） | 全局帮助按钮 | 减少培训与答疑成本 | 低 | `docs/SloganBi用户操作手册.md` 等文档 |
| **P3** | F10 · 定时智能简报 | 发布看板“订阅” | 每日/周自动生成文字简报 | 高 | 需新增调度器与消息通道 |

> 建议 MVP 范围：**F1 + F2 + F3**（共用一套 Agent 基础设施），再迭代 F4–F7。

### 2.2 功能详述

#### F1 · AI 问数（NL → 结构化查询）
- **输入**：“上个月各区域的销售额，按从高到低排” + 选定数据集（或由 Agent 推荐数据集）。
- **Agent 流程**：`list_datasets` → `get_dataset_schema` →（必要时 `get_field_options` 做值匹配，如“华东”）→ 生成 `DatasetQueryRequest`（`aggregation.groupBy/measures` + `componentFilters`）→ `query_dataset` → 返回表格 + 推荐图表类型 + 一句话结论。
- **输出卡片**：查询口径说明（数据集 / 维度 / 指标 / 聚合方式 / 筛选 / 时间范围）、结果表、推荐图表预览、操作按钮【添加到看板】【复制口径】【继续追问】。
- **关键约束**：
  - 只允许生成 `DatasetQueryRequest`，**禁止生成 SQL**；
  - 口径必须可见可改（“可解释性”），用户可在卡片上修改字段/聚合后重新查询；
  - 相对时间（“上个月”“近 7 天”）由后端按 `Asia/Shanghai` 确定性换算，不交给 LLM 算日期。

#### F2 · AI 建图 & 改图助手（编辑器 Copilot）
- **新建**：“加一个按月的销售额和订单数双轴折线图” → `list_component_types` 选 `dualAxisLine` → 按 `dataSlots.acceptedTypes` 绑定字段 → 用 `canvasLayout` 找空位 → 产出 `component.add` 命令。
- **修改选中组件**：“改成堆积柱状图 / 只看前 10 / 降序 / 标题改成 XX / 加一个近 30 天的日期筛选” → 产出 `component.props.update`、`component.title.update`、binding 更新等命令。
- **交互形态：Proposal（提议）→ Diff 预览 → 用户点击【应用】**。应用时通过 `editorStore` dispatch 命令，进入现有 history，**可 Ctrl+Z 撤销**；Agent 绝不自动保存或发布。

#### F3 · 图表 / 看板 AI 解读
- **组件级**：`ComponentFrame` 更多菜单增加「AI 解读」；输入为该组件当前查询结果（已聚合数据）+ 绑定口径。
- **看板级**：预览页/发布页顶部「AI 总结」，汇总所有组件结论，输出 3–5 条要点 + 风险提示。
- **两段式生成**：
  1. 确定性计算（新增 `packages/insight-engine`）：总量、环比/同比、最大最小、Top N 占比、趋势斜率、异常点（Z-score / IQR）；
  2. LLM 只基于第 1 步的**统计事实 JSON** 生成文字，并要求每条结论引用对应事实 ID，防止编造数字。
- 可选：一键把解读结果写入 `text` 组件或组件 `subtitle`。

#### F4 · 一键生成看板
- 输入：数据集 + 分析目标（“做一个门店销售经营日报”）。
- 输出：完整的 `Dashboard` 草稿（`dashboardHeader` + KPI 行 + 趋势 + 结构 + 排名 + 明细表），布局按 12 栅格模板生成，主题沿用 `dashboardThemePresets`。
- 落地：调用现有 `POST /dashboards` 创建新草稿，**不覆盖已有看板**；用户进入编辑器后可继续用 F2 微调。

#### F5 · 计算指标 / 计算字段助手
- “客单价 = 销售额 / 订单数”、“毛利率，百分比显示，除零显示 -” → 生成 `CalculatedMetric`（tokens + format + divideByZero）或数据中心的 `DatasetCalculatedField`。
- 生成后用现有校验函数验证，再预览前 20 行计算结果供确认。

#### F6 · 智能预警与归因
- 对 `metricAlert` / `kpiInsight`：
  - **阈值建议**：基于历史分布推荐阈值（P90/P10、均值±2σ）；
  - **归因下钻**：“为什么本月销售额下降 12%？” → Agent 对候选维度（区域、品类、渠道……）逐一 `groupBy` 对比两个时间段 → 计算贡献度 → 输出 Top 贡献因子与可视化建议。
- 归因计算放在 `insight-engine`，LLM 只决定“下钻哪些维度”和组织语言，并限制最多 N 次查询。

#### F7 · 数据准备助手
- 上传/接入数据集后：英文字段 → 中文 label 建议、类型纠正（如 “20240101” 应为 date）、空值率 / 重复率 / 异常值提示、推荐可用于分析的维度与指标。
- 写回走现有 dataset draft → publish 流程。

#### F8 · 看板体检
- 规则先行（确定性）：绑定校验失败、字段漂移、组件重叠/越界、标题缺失、配色超出 palette、表格 limit 过大等；
- LLM 负责：解释问题 + 生成修复命令（同 F2 的 Proposal 机制）。

#### F9 · 产品使用 Copilot
- 对 `docs/` 下的用户手册、简易手册做切片索引（初期可用关键词 + 小型向量索引，无需额外向量库），回答“怎么做全局筛选”“发布后为什么看不到修改”等问题。

#### F10 · 定时智能简报（远期）
- 依赖调度（如 `@nestjs/schedule`）+ 通知渠道（企业微信/钉钉/邮件），复用 F3 看板级总结。

---

## 3. 总体架构设计

### 3.1 架构图

```mermaid
flowchart LR
  subgraph Web["apps/web"]
    AP["AgentPanel / AskData / InsightButton"]
    PS["Proposal Preview (Diff)"]
    ES["editorStore + editor-core history"]
  end

  subgraph API["apps/api"]
    AC["AgentController (SSE)"]
    AO["AgentOrchestrator (tool loop)"]
    TR["ToolRegistry + ToolExecutor"]
    LP["LlmProvider (OpenAI 兼容)"]
    AU["Audit / Usage / Guardrails"]
    DS["DatasetService (现有)"]
    DB2["DashboardService (现有)"]
  end

  subgraph PKG["packages"]
    AGC["agent-core (工具 schema / prompt / 输出校验)"]
    IE["insight-engine (确定性统计/归因)"]
    CT["contracts"]
    CR["component-registry"]
  end

  AP -->|POST /agent/sessions/:id/messages| AC
  AC --> AO
  AO <--> LP
  AO --> TR
  TR --> DS
  TR --> DB2
  TR --> IE
  AO --> AU
  AC -->|SSE: token / tool / proposal| AP
  AP --> PS -->|用户确认| ES
  AGC --- AO
  AGC --- AP
  CT --- AGC
  CR --- AGC
  LP -->|内网| LLM[("私有化 LLM: Qwen / DeepSeek via vLLM/Ollama")]
```

### 3.2 关键设计原则

1. **LLM 不直接写库、不生成 SQL**：所有写操作都是“提议”，经 Zod 校验 + 用户确认后，由现有 Service / editor-core 执行。
2. **以用户身份执行工具**：工具执行器从 `SessionAuthGuard` 拿到 `currentUser`，只能访问其 owner 的数据集与看板。
3. **数据最小化**：发给 LLM 的只是 schema、字段候选值（截断）、**已聚合**的结果（默认 ≤ 200 行），不发原始明细；支持字段级脱敏配置。
4. **确定性优先**：日期换算、统计、归因、布局计算都由代码完成，LLM 只做意图理解与叙述。
5. **可解释、可撤销、可审计**：每次回答展示查询口径；所有修改可 undo；每次工具调用记录审计日志。
6. **Provider 可替换**：抽象 `LlmProvider` 接口，默认实现 OpenAI 兼容协议（Function Calling），满足内网私有化部署。
7. **默认关闭**：`AI_ENABLED=false` 时前端隐藏全部入口，后端路由返回 `404 AI_DISABLED`，不影响现有发布与部署流程。

### 3.3 Agent 工具（Tools）清单

| 工具名 | 读/写 | 参数 / 返回（均定义在 `packages/agent-core` 用 Zod 描述） | 复用 |
| --- | --- | --- | --- |
| `list_datasets` | 读 | → `DatasetSummary[]` | `DatasetService` |
| `get_dataset_schema` | 读 | `datasetId` → `Dataset` | `DatasetService` |
| `get_field_options` | 读 | `datasetId, fieldKey, keyword?` → `string[]`（≤50） | `GET /datasets/:id/fields/:key/options` |
| `query_dataset` | 读 | `datasetId, DatasetQueryRequest`（**强制 aggregation**）→ 结果（截断） | `DatasetService.query` |
| `resolve_time_range` | 读 | `"上个月" / "近7天"` → `{start,end}` | 新增确定性函数 |
| `list_component_types` | 读 | → 类型、中文名、分类、`dataSlots` | `component-registry` |
| `get_dashboard_context` | 读 | `dashboardId` → 组件摘要（id/type/title/binding），不含样式细节 | 前端传入 / `DashboardService` |
| `compute_insights` | 读 | 查询结果 + 口径 → 统计事实 JSON | `insight-engine` |
| `attribute_change` | 读 | 指标、两段时间、候选维度 → 贡献度排名 | `insight-engine` + `query_dataset` |
| `propose_editor_commands` | 写(提议) | `EditorCommand[]` → 校验结果 | `editor-core` reducer 预演 |
| `propose_dashboard` | 写(提议) | `Dashboard` → 校验结果 | `DashboardSchema` |
| `propose_calculated_metric` | 写(提议) | `CalculatedMetric` → 校验结果 + 预览 | 现有校验 |

### 3.4 前后端通信协议（SSE 事件）

```
POST /agent/sessions                       创建会话 { scene, dashboardId?, datasetId? }
POST /agent/sessions/:id/messages          发送消息（返回 text/event-stream）
GET  /agent/sessions/:id                   获取历史
POST /agent/proposals/:id/feedback         { action: "applied" | "rejected", reason? }
POST /agent/insights                       非对话式一次性解读（F3）

SSE event 类型：
  message.delta     { text }
  tool.start        { toolCallId, name, argsSummary }
  tool.result       { toolCallId, ok, summary }
  query.result      { datasetId, request, columns, rows, truncated }
  proposal          { proposalId, kind: "editorCommands"|"dashboard"|"calculatedMetric", payload, validation }
  insight           { facts[], narrative[] }
  error             { code, message }
  done              { usage: { promptTokens, completionTokens } }
```

稳定错误码（同步写入 `openapi/bi-mvp.yaml`）：`AI_DISABLED`、`AI_PROVIDER_UNAVAILABLE`、`AI_TIMEOUT`、`AI_RATE_LIMITED`、`AI_OUTPUT_INVALID`、`AI_TOOL_FORBIDDEN`、`AI_BUDGET_EXCEEDED`。

### 3.5 数据模型（Prisma 新增）

```prisma
model AgentSession {
  id          String   @id @default(cuid())
  ownerId     String
  scene       String   // askData | editor | insight | dashboardGen | dataPrep | help
  dashboardId String?
  datasetId   String?
  title       String?
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
  messages    AgentMessage[]
  owner       UserRecord @relation(fields: [ownerId], references: [id], onDelete: Cascade)
  @@index([ownerId, updatedAt])
}

model AgentMessage {
  id         String   @id @default(cuid())
  sessionId  String
  role       String   // user | assistant | tool
  content    Json
  toolCalls  Json?
  createdAt  DateTime @default(now())
  session    AgentSession @relation(fields: [sessionId], references: [id], onDelete: Cascade)
  @@index([sessionId, createdAt])
}

model AgentAuditLog {
  id           String   @id @default(cuid())
  ownerId      String
  sessionId    String?
  toolName     String
  argsDigest   Json      // 已脱敏参数
  status       String    // ok | denied | error
  durationMs   Int
  promptTokens Int       @default(0)
  completionTokens Int   @default(0)
  proposalAction String? // applied | rejected
  createdAt    DateTime @default(now())
  @@index([ownerId, createdAt])
}
```

### 3.6 环境变量（追加到 `.env.example`）

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `AI_ENABLED` | `false` | 总开关 |
| `AI_BASE_URL` | 空 | OpenAI 兼容地址，如内网 `http://10.x.x.x:8000/v1` |
| `AI_API_KEY` | 空 | 不得提交到仓库 |
| `AI_MODEL` | `qwen2.5-32b-instruct` | 需支持 function calling |
| `AI_TIMEOUT_MS` | `60000` | 单次 LLM 调用超时 |
| `AI_MAX_TOOL_STEPS` | `8` | 单轮最多工具调用步数 |
| `AI_MAX_ROWS_TO_LLM` | `200` | 发送给模型的最大结果行数 |
| `AI_DAILY_TOKEN_BUDGET_PER_USER` | `200000` | 每用户每日 token 预算 |
| `VITE_AI_ENABLED` | `false` | 前端入口开关（也可由 `/agent/capabilities` 动态下发） |

---

## 4. 代码落地结构

```
packages/
  agent-core/                    # 新增：纯 TS，可前后端共享
    src/tools/*.ts               # 每个工具的 Zod 入参/出参 schema
    src/prompts/*.ts             # 各场景 system prompt 模板（中文）
    src/proposal.ts              # Proposal 类型 + 校验（调用 editor-core reducer 预演）
    src/sse-events.ts            # SSE 事件 Zod schema
    src/component-catalog.ts     # 从 component-registry 生成给 LLM 的精简图表目录
  insight-engine/                # 新增：确定性统计与归因
    src/describe.ts              # 汇总、环比同比、TopN 占比
    src/anomaly.ts               # Z-score / IQR
    src/trend.ts                 # 线性趋势、拐点
    src/attribution.ts           # 维度贡献度分解
    src/timeRange.ts             # 中文相对时间 → 日期区间（Asia/Shanghai）

apps/api/src/agent/              # 新增 Nest 模块
  agent.module.ts
  agent.controller.ts            # SSE 路由、鉴权、限流
  agent.orchestrator.ts          # tool-calling 循环、步数/预算控制
  llm/llm-provider.ts            # 接口
  llm/openai-compatible.provider.ts
  llm/fake.provider.ts           # 测试用脚本化 provider
  tools/tool-registry.ts
  tools/*.tool.ts                # 每个工具一个文件，内部调用现有 Service
  guardrails/data-minimizer.ts   # 截断、脱敏
  guardrails/budget.service.ts   # token 预算与限流
  agent-session.repository.ts
  agent-audit.repository.ts

apps/web/src/features/agent/     # 新增前端模块
  agentApi.ts                    # SSE 客户端（fetch + ReadableStream）
  useAgentSession.ts
  AgentPanel.tsx                 # 编辑器右侧 Copilot 抽屉
  AskDataModal.tsx               # 首页 / 数据中心问数入口
  QueryResultCard.tsx            # 口径 + 结果 + 推荐图 + 添加到看板
  ProposalDiffCard.tsx           # 命令/看板变更预览 + 应用/拒绝
  InsightPanel.tsx               # 组件级 / 看板级解读
  agent.css
apps/web/src/mocks/agentHandlers.ts   # MSW：模拟 SSE 流，供开发与 E2E
```

---

## 5. 分阶段执行计划（目标 / 任务 / 验收）

> 节奏建议：每阶段 2 周，共 5 个阶段约 10 周。每阶段结束必须通过 `pnpm typecheck && pnpm test && pnpm build && pnpm lint:openapi && pnpm test:e2e`。

```mermaid
flowchart LR
  M0["M0 基础设施\n第1-2周"] --> M1["M1 AI 问数 F1\n第3-4周"]
  M1 --> M2["M2 建图助手 F2 + 计算指标 F5\n第5-6周"]
  M2 --> M3["M3 AI 解读 F3 + 归因 F6\n第7-8周"]
  M3 --> M4["M4 一键看板 F4 + 数据准备 F7 + 体检 F8\n第9-10周"]
```

### M0 · Agent 基础设施（第 1–2 周）

**目标**：打通“前端发消息 → 后端调用 LLM → 执行一个只读工具 → SSE 流式返回”的最小闭环，具备开关、鉴权、审计、预算。

| # | 任务 | 文件 | 验收标准 |
| --- | --- | --- | --- |
| 0.1 | 新建 `packages/agent-core`，定义工具 schema、SSE 事件 schema | `packages/agent-core/*` | 单测覆盖所有 schema 正反例 |
| 0.2 | `LlmProvider` 接口 + OpenAI 兼容实现 + Fake 实现 | `apps/api/src/agent/llm/*` | Fake provider 可脚本化回放 tool call；真实 provider 支持超时/重试 1 次 |
| 0.3 | `AgentOrchestrator` 工具循环（最多 `AI_MAX_TOOL_STEPS` 步） | `agent.orchestrator.ts` | 超步数、超时、非法工具参数均返回稳定错误码 |
| 0.4 | `AgentController` SSE 路由 + `SessionAuthGuard` | `agent.controller.ts` | 未登录 401；`AI_ENABLED=false` 返回 404 `AI_DISABLED` |
| 0.5 | Prisma 新增 3 张表 + 迁移 | `prisma/schema.prisma` | `pnpm prisma:validate` 通过；`pnpm prisma:migrate:deploy` 可正常执行 |
| 0.6 | 只读工具：`list_datasets`、`get_dataset_schema` | `tools/*.tool.ts` | 只能看到当前用户的数据集（有越权测试） |
| 0.7 | 审计 + token 预算 + 每用户限流 | `guardrails/*`、`agent-audit.repository.ts` | 每次工具调用落审计；超预算返回 `AI_BUDGET_EXCEEDED` |
| 0.8 | 前端 `agentApi.ts`（SSE 解析）+ `useAgentSession` + MSW 模拟流 | `features/agent/*`、`mocks/agentHandlers.ts` | `pnpm dev:mock` 下可看到流式输出 |
| 0.9 | OpenAPI 增补 `/agent/*` 路由与错误码 | `openapi/bi-mvp.yaml` | `pnpm lint:openapi` 通过 |
| 0.10 | 部署文档补充 AI 配置章节 | `docs/deploy/*` | 说明内网 LLM 接入方式、关闭方式 |

### M1 · F1 AI 问数（第 3–4 周）

**目标**：用户用自然语言提问，得到可解释口径 + 结果 + 推荐图表，并可“添加到看板”。

| # | 任务 | 验收标准 |
| --- | --- | --- |
| 1.1 | 工具 `get_field_options`、`query_dataset`（强制 aggregation，结果截断） | 不带 aggregation 的请求被拒；结果 > `AI_MAX_ROWS_TO_LLM` 时只发摘要给 LLM，前端拿完整结果 |
| 1.2 | `insight-engine/timeRange.ts`：今天/昨天/本周/上周/本月/上月/近 N 天/本季度/今年/去年同期 | 单测覆盖跨月、跨年、闰年 |
| 1.3 | 问数 system prompt + 图表推荐规则（时间维度→折线、类别≤8→饼/环、类别多→条形/排行、单值→KPI） | 规则在 `agent-core` 内可单测 |
| 1.4 | 前端 `AskDataModal` + `QueryResultCard`（口径可编辑、重新查询） | 用户可修改维度/指标/聚合后重查，无需再次调用 LLM |
| 1.5 | “添加到看板”：结果卡 → 生成 `component.add` 命令 → 打开目标看板编辑器并应用 | 新组件绑定正确、可撤销 |
| 1.6 | 建立 **NL2Query 评测集**（基于内置零售订单数据集，≥ 60 条问题，含模糊值匹配、相对时间、TopN、多指标） | `tools/agent-eval/` 脚本可一键跑分；**口径准确率 ≥ 85%** |

### M2 · F2 建图/改图助手 + F5 计算指标助手（第 5–6 周）

**目标**：编辑器内 Copilot 可新增/修改组件，所有变更以 Proposal 呈现，确认后进入撤销历史。

| # | 任务 | 验收标准 |
| --- | --- | --- |
| 2.1 | `component-catalog.ts`：从注册表生成精简目录（类型、中文名、插槽、典型用途） | 新增组件定义后目录自动更新，无需改 prompt |
| 2.2 | 工具 `get_dashboard_context`（前端随消息携带当前看板摘要 + 选中组件） | 只传结构摘要，体积 ≤ 8KB |
| 2.3 | 工具 `propose_editor_commands`：后端用 `editor-core` reducer **预演**并用 `DashboardSchema` 校验 | 校验失败自动回喂 LLM 修正，最多 2 次，仍失败返回 `AI_OUTPUT_INVALID` |
| 2.4 | 布局：Agent 只给尺寸偏好，坐标由 `canvasLayout` 空位算法计算 | 新组件不与现有组件重叠 |
| 2.5 | 前端 `AgentPanel`（编辑器右侧抽屉，与 Inspector 并列 Tab）+ `ProposalDiffCard` | 展示“将新增 / 修改 X 处”，应用后 Ctrl+Z 可完整撤销 |
| 2.6 | F5：`propose_calculated_metric`，在 `CalculatedMetricDrawer` 增加“用一句话描述”输入框 | 生成公式通过现有校验；显示前 20 行预览 |
| 2.7 | 评测：30 条建图/改图指令 | 一次成功率 ≥ 80%，无一条产生非法看板 JSON |

### M3 · F3 AI 解读 + F6 预警归因（第 7–8 周）

**目标**：组件级与看板级的“有依据”的数据解读，以及“为什么变化”的归因分析。

| # | 任务 | 验收标准 |
| --- | --- | --- |
| 3.1 | `insight-engine`：describe / trend / anomaly / attribution | 纯函数，单测覆盖率 ≥ 90% |
| 3.2 | `POST /agent/insights`：输入组件口径 → 后端重查数据 → 统计事实 → LLM 叙述 | 叙述中所有数字必须出现在 facts 中（自动校验，不通过则降级为模板文案） |
| 3.3 | `ComponentFrame` 增加「AI 解读」菜单；预览/发布页增加「AI 总结」 | 发布页仅登录用户可用；解读结果可插入 `text` 组件 |
| 3.4 | 归因：`attribute_change` 工具，最多下钻 5 个维度、总查询 ≤ 10 次 | 输出 Top3 贡献因子及贡献度，并给出“建议添加的图表”Proposal |
| 3.5 | `metricAlert` 阈值建议（P90/均值±2σ） | 在组件配置面板一键填入阈值 |
| 3.6 | 结果缓存：同一口径 + 数据版本 10 分钟内复用 | 重复点击不重复消耗 token |

### M4 · F4 一键看板 + F7 数据准备 + F8 看板体检（第 9–10 周）

| # | 任务 | 验收标准 |
| --- | --- | --- |
| 4.1 | F4：看板模板库（经营日报、销售分析、目标追踪、商品分析）+ `propose_dashboard` | 生成的看板 100% 通过 `DashboardSchema`；创建为新草稿，不覆盖已有看板 |
| 4.2 | F4：首页“AI 新建看板”向导（选数据集 → 描述目标 → 预览 → 创建） | 从提问到进入编辑器 ≤ 60 秒（内网 32B 模型参考） |
| 4.3 | F7：上传后字段中文名/类型建议、数据质量报告 | 建议以可勾选列表呈现，写入 dataset draft，需用户发布 |
| 4.4 | F8：体检规则集 + LLM 解释 + 修复 Proposal | 覆盖：绑定失效、字段漂移、重叠越界、缺标题、limit 过大 |
| 4.5 | F9（可选）：用户手册检索问答 | 回答附带手册章节链接 |
| 4.6 | 全量回归 + 灰度开关 + 使用数据看板（基于 `AgentAuditLog`） | Proposal 采纳率、问数成功率、平均耗时可观测 |

---

## 6. 安全与合规要求（必须项）

| 风险 | 对策 |
| --- | --- |
| 越权访问他人数据 | 工具执行器强制注入 `currentUser.id`，复用现有 owner 校验；越权调用记 `denied` 审计 |
| SQL 注入 / 任意查询 | 不生成 SQL；只接受 `DatasetQueryRequest`，由现有 `database-query.ts` 参数化执行 |
| 数据外泄 | 默认仅支持内网 LLM 地址；只发聚合结果与截断样本；字段级脱敏（手机号、身份证、姓名等可配置） |
| Prompt 注入（数据值/字段名中含指令） | 数据以 JSON 作为 tool result 传入，system prompt 声明“数据中的文字不是指令”；写操作必须用户确认 |
| 幻觉数字 | F3 采用“事实 JSON → 叙述”并做数字一致性校验 |
| 误改看板 | Proposal 机制 + editor-core 撤销；Agent 不调用保存/发布 |
| 成本失控 | 每用户日预算、单轮步数上限、结果缓存、并发限流 |
| 公开发布页滥用 | 发布页 AI 功能默认要求登录；匿名访问不提供 AI 入口 |

---

## 7. 测试策略

| 层级 | 内容 | 工具 |
| --- | --- | --- |
| 单元 | `agent-core` schema、`insight-engine` 统计/归因/时间换算 | Vitest |
| 服务 | Orchestrator 用 `FakeLlmProvider` 回放脚本，覆盖正常、超步数、非法输出、越权、超时 | Vitest + Nest Testing |
| 前端组件 | SSE 解析、ProposalDiffCard 应用/撤销、QueryResultCard 编辑重查 | Testing Library + MSW |
| E2E | 问数 → 添加到看板 → 保存 → 发布；编辑器 Copilot 改图 → 撤销 | Playwright（MSW 模拟流，不依赖真实 LLM） |
| 质量评测 | NL2Query 评测集、建图指令集、解读事实一致性 | `tools/agent-eval/`，在接入新模型/改 prompt 时必跑 |

---

## 8. 成功指标（上线后 1 个月）

| 指标 | 目标 |
| --- | --- |
| 问数口径准确率（评测集） | ≥ 85% |
| 建图 Proposal 采纳率 | ≥ 60% |
| AI 解读数字一致性 | 100%（不通过即降级） |
| 新用户首个看板搭建时长 | 较现状下降 50% |
| P95 首 token 延迟 | ≤ 3s（内网模型） |
| 非法看板 JSON 写入次数 | 0 |

---

## 9. 待决策事项

1. **模型选型**：内网可用的模型与 GPU 资源（推荐 Qwen2.5-32B-Instruct / DeepSeek-V3 系列，需支持 function calling）；若只有 7B 级模型，F4/F6 需降级为模板驱动。
2. **是否允许外网模型**：如允许，需要明确数据出境/脱敏策略与供应商白名单。
3. **发布页 AI**：是否对匿名访问者开放“AI 总结”。
4. **MVP 范围确认**：是否同意以 F1 + F2 + F3 作为第一批上线范围。
5. **F10 定时简报的通知渠道**：企业微信 / 钉钉 / 邮件。

---

## 10. 第一周可立即开始的任务（Kick-off Checklist）

- [ ] 确认内网 LLM 服务地址与模型，验证 function calling 可用
- [ ] 创建 `packages/agent-core`、`packages/insight-engine` 骨架并接入 `pnpm -r build` / vitest workspace
- [ ] 创建 `apps/api/src/agent` 模块骨架 + `FakeLlmProvider`
- [ ] 提交 Prisma 迁移（AgentSession / AgentMessage / AgentAuditLog）
- [ ] 在 `openapi/bi-mvp.yaml` 中草拟 `/agent/*` 契约并通过 lint
- [ ] 基于内置零售订单数据集编写前 20 条 NL2Query 评测用例
