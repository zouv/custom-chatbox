# 代码链路图谱 · chatbox-custom

> **本文件的目的**：给 AI（及人类）一份「读这一份就能定位代码」的导航地图，
> 避免每次改动/排查都全量扫描源码，节省上下文与 token。
>
> **维护铁律**：改了代码结构（新增函数 / 移动逻辑 / 改数据流 / 改接口），必须同步更新本文件。
> **体量铁律**：超过 ~400 行即拆分——保留 §0 / §0.5 / §1，各模块细节拆到 `docs/arch/<module>.md`。
>
> **配套**：历史坑点见 [`docs/pitfalls.md`](./docs/pitfalls.md)；改动账本见 [`registry.md`](./registry.md)。

---

## 0. 一句话架构

Electron + React + TypeScript：**主进程**（src/main）管窗口/托盘/全局快捷键/IPC/sandbox；
**渲染进程**（src/renderer）是全部业务 UI，会话数据存 **IndexedDB**（localforage `chatboxstore`）、
设置存**主进程文件**（config.json，经 IPC）；可复用领域逻辑在 `packages/chatbox-core`（SessionService / NamingService 等）、
React 绑定在 `packages/chatbox-react`。

```
renderer (React, hash 路由 /#/session/:id)
   │  useSessionList / sessionQueryBridge (React Query)
   ▼
chatbox-react (createChatApplication: 组装 store + service + hooks)
   ▼
chatbox-core  SessionService / SessionWriteCoordinator / SessionNamingService / ThreadService
   ▼
CurrentSessionRepository (renderer adapter) ── IndexedDB(localforage) + meta 分页
设置: RendererSettingsStorage ──IPC setStoreValue──▶ main store-node(electron-store→config.json)
快捷键/托盘/更新: main.ts ──IPC──▶ preload(contextBridge) ──▶ renderer platform
```

技术栈 / 关键约束：pnpm（禁 npm/yarn）；Biome；Vitest；vitest 项目级 include 限 `src/**`、`packages/**`；
上游同步走 `chatbox-merge-upstream` skill（禁手动 merge vendor）。

---

## 0.5 任务作用域路由（先定范围，避免污染上下文）

| 任务类型 | 该读（仅限） | 可忽略 | 入口 |
|---|---|---|---|
| 会话/话题自动命名 | `SessionNamingService.ts` + `auto-title.ts` + `session-ui-effects.ts` | UI 组件、main | §2.1 |
| 发消息链路（发了没回复/生成失败） | `messages.ts` → `generation.ts` → `GenerationService`（core） | 设置页、导出 | §2.2 |
| 设置读写（settings store 相关） | `createSettingsStore.ts`、`settingsStore.ts`(renderer)、`RendererSettingsEffects.ts` | 业务组件 | §2.3 |
| 全局快捷键 | `main.ts(registerShortcuts)`、`Shortcut.tsx`、`useShortcut.tsx` | 生成/会话 | §2.4 |
| 新建会话/新建话题 | `routes/index.tsx`、`sessionHelpers.ts(initEmptyChatSession)`、`ThreadService.ts` | main | §2.5 |
| 打包/发布 | `CUSTOMIZATIONS/scripts/*`、`electron-builder.yml`、`.erb/scripts/*` | 全部业务代码 | §2.6 |
| 搭档（Copilot）相关 | `routes/index.tsx`、`agent-harness.ts`、`copilotStore.ts` | 打包脚本 | §2.7 |
| 联网搜索 / MCP 搜索 | `packages/web-search/*`、`packages/model-calls/toolsets/web-search.ts`、`packages/mcp/controller.ts`、`routes/settings/web-search.tsx` | 会话命名/打包 | §2.8 |

> 定位优先级：**函数名 grep > 本表**。表过期时以代码为准并顺手订正本表。

---

## 1. 文件职责速查

| 文件/目录 | 职责 | 何时改它 |
|---|---|---|
| `src/main/main.ts` | 主进程入口：窗口、托盘、全局快捷键注册、IPC 注册 | 快捷键/托盘/新 IPC 通道 |
| `src/main/app-updater.ts` | 官方 electron-updater 封装；CUSTOM-20261211-004 在自定义构建中整体禁用 | 更新/关于页 |
| `src/main/store-node.ts` | electron-store 封装；config.json 读写与自动备份 | 设置持久化问题 |
| `src/preload/index.ts` | contextBridge：IPC 通道白名单 + 事件订阅 | 新增 main→renderer 推送 |
| `src/shared/electron-types.ts` | ElectronIPC 接口（invoke + on* 事件） | 同上（preload/renderer/main 三处同步改） |
| `src/renderer/app/renderer-application.ts` | 渲染端组合根：createRendererApplication + settings-runtime 门面 | 应用装配/初始化顺序 |
| `src/renderer/stores/settingsStore.ts` | settings 门面（zustand store + `getSettingsSnapshot` 安全访问） | 设置读取方式 |
| `src/renderer/stores/session/` | 会话 store：crud/messages/generation/threads/naming/forks | 会话与消息流 |
| `src/renderer/presentation/session/session-ui-effects.ts` | session-updated 事件 → 自动命名触发 | 命名触发时机 |
| `packages/chatbox-core/src/application/session/` | SessionService / **SessionNamingService** / ThreadService / WriteCoordinator | 会话领域逻辑（命名规则改这里） |
| `packages/chatbox-core/src/session/auto-title.ts` | 命名资格判定（resolveAutoTitleAction / threadName 语义） | 命名触发条件 |
| `packages/chatbox-react/src/stores/createSettingsStore.ts` | settings zustand store 工厂（subscribe 回声、setState 桥接） | store state/action 行为 |
| `packages/chatbox-core/src/domain/settings/settings-schema.ts` | Settings zod schema（含 CUSTOM 快捷键枚举/ openThreadHistory、autoNameCopilotThreads） | 新设置字段 |
| `packages/chatbox-core/src/domain/settings/settings-defaults.ts` | createDefaultSettings | 同上（默认值必须同步） |
| `src/renderer/routes/settings/chat.tsx` | 设置→对话设置页（功能开关区） | 新开关 UI |
| `src/renderer/routes/settings/hotkeys.tsx` + `components/Shortcut.tsx` | 快捷键设置页与键位显示 | 快捷键 UI（含 openThreadHistory 条目） |
| `packages/chatbox-core/src/mcp/` | MCP 控制器/传输/错误/OAuth 核心实现（v1.24.4 从 renderer 迁移） | MCP 核心逻辑 |
| `src/renderer/packages/mcp/controller.ts` | `@chatbox/core/mcp` 的渲染端薄包装；`getServer(id)` 返回原始工具 | MCP 运行时 |
| `src/renderer/packages/web-search/` | 内置联网搜索供应商（build-in/bing/tavily/bocha/querit/searxng/**mcp**）与执行器 | 搜索后端/结果归一化 |
| `src/renderer/packages/web-search/mcp-search.ts` | **CUSTOM**：把指定 MCP server 的 tool 适配为 WebSearch provider | MCP 搜索 |
| `src/renderer/routes/settings/web-search.tsx` | Web Search 设置页（含 MCP server/tool/参数/测试） | 搜索设置 UI |
| `packages/chatbox-i18n/src/locales/*/translation.json` | 14+ 种语言翻译的实际上游路径（v1.24.4 起；旧 `src/renderer/i18n/locales` 已移除） | 新 UI 文案（**bat 脚本禁忌见 pitfalls #6**） |

---

## 2. 任务 → 代码位置反查

### 2.1 会话/话题自动命名

| 我要改的东西 | 关键函数 / 锚点 | 备注 |
|---|---|---|
| 命名触发门槛（何时调度 AI 命名） | `SessionNamingService.syncAutoTitle`（v1.24.4 起 async，入参 sessionId） | CUSTOM 块在此：copilot 会话首轮升级 name-and-thread 的判定（`getCurrentThreadIdentity().lastArchivedThreadId` 为空才升级） |
| 命名资格（Untitled/threadName 语义） | `resolveAutoTitleAction`（auto-title.ts） | `name==='Untitled'` → session-and-thread；否则 threadName 待填 → thread |
| 写回（只写 threadName 还是连 name） | `SessionNamingService.writeGeneratedName` | mode: 'name-and-thread' \| 'thread' |
| 命名用哪个模型 | `SessionNamingService.buildSettings` | 优先 globalSettings.threadNamingModel |
| 事件入口（消息持久化后触发） | `registerSessionUiEffects`（session-ui-effects.ts）→ `syncSessionAutoTitle` | 只信 meta!=null 且非 hidden 的 session-updated |
| 渲染端包装 | `stores/session/naming.ts` | namingService 单例在此组装 |

### 2.2 发消息链路（排查"发出无回复"必读）

| 我要改的东西 | 关键函数 / 锚点 | 备注 |
|---|---|---|
| 发送入口（用户+assistant 消息插入顺序） | `submitNewUserMessageUnlocked`（messages.ts） | **user 消息 insert 后、assistant 消息 insert 前**的任何抛错都会造成"发出无回复"（见 pitfalls #1） |
| 生成编排 | `_generateWithoutSessionLock`（generation.ts）→ `currentGenerationService.orchestrate` | 生成锁 withSessionGenerationLock 包裹 |
| 生成核心（core） | `GenerationService.orchestrate` | agent-mode 建议调用在首条消息时 |
| 生成锁 | `withSessionGenerationLock`（@chatbox/core/generation） | 异常会被锁的 catch 部分吞掉——排查时看渲染 console |
| 流式持久化 | `persistStreamingMessage` / `updateStreamingCache`（messages.ts） | 2s 节流 |

### 2.3 设置读写

| 我要改的东西 | 关键函数 / 锚点 | 备注 |
|---|---|---|
| 加新设置字段 | `SettingsSchema`（settings-schema.ts）+ `createDefaultSettings` + UI + 14 语言翻译 | 字段放 SettingsSchema 层（不进 GlobalSessionSettingsSchema）则不随会话下发 |
| 命令式读设置（**必须用安全访问器**） | `getSettingsSnapshot()`（stores/settingsStore.ts） | 严禁 `settingsStore.getState().getSettings()` 裸调用（pitfalls #1） |
| store 回声 | `createSettingsStore` 内 `service.subscribe` | 现为函数式合并保 action |
| 设置→主进程联动 | `RendererSettingsEffects.start`（subscribe 后 ensureShortcutConfig/proxy/autoLaunch） | 只在值变化时触发 |
| 持久化路径 | `SettingsService.updateSettings` → RendererSettingsStorage → IPC `setStoreValue` | config.json，10 分钟自动备份 |

### 2.4 全局快捷键

| 我要改的东西 | 关键函数 / 锚点 | 备注 |
|---|---|---|
| 预设组合列表 | `shortcutToggleWindowValues`（settings-schema.ts） | 同时是 UI 下拉与 zod 枚举 |
| 键位显示映射 | `formatKey`（components/Shortcut.tsx） | Windows 上 `super`→Win 需显式映射 |
| 主进程注册 | `registerShortcuts`（main.ts） | 只管 quickToggle 窗口显隐；结果已记录日志；失败经 `shortcut-registration-failed` 推送渲染层 toast |
| 自愈重试 | `retryQuickToggleRegistrationIfFailed` + mainWindow 'focus' 事件 | 注册被占后焦点恢复时重试 |
| 渲染层通知 | `useShortcut.tsx` 里 `platform.onShortcutRegistrationFailed` 订阅 | |
| 应用内快捷键（key 值 mod+X） | `useShortcut.keyboardShortcut` → `isShortcutPressed` | openThreadHistory（mod+h，打开历史话题抽屉）等都在渲染层 keydown 处理，不走主进程 |
| 历史话题面板开关 | `openThreadHistoryDrawer`（useShortcut.tsx）→ `uiStore.openSessionPanel(sessionId, 'threads')` | 经 `sessions.getSessionHeader` + `isActionAvailableInMode('thread-history', ...)` 或归档话题存在性判定（v1.24.4 起上游已删除 ThreadHistoryDrawer） |

### 2.5 新建会话/新建话题

| 我要改的东西 | 关键函数 / 锚点 | 备注 |
|---|---|---|
| 新会话初始（含搭档） | `routes/index.tsx`：session state + `createPersistedChatSession` | copilot 会话：name=搭档名、threadName=''、copilotId |
| 空会话工厂 | `initEmptyChatSession`（sessionHelpers.ts） | 已用 getSettingsSnapshot 容错 |
| 会话内新话题 | `startNewThread`（threads.ts）→ `ThreadService.refreshContextAndCreateNew` | 归档旧对话进 threads、threadName 置 '' |
| 会话创建（core） | `SessionService.createSession` | threadName 默认 ''（pending 语义） |

### 2.6 打包/发布

| 我要改的东西 | 关键函数 / 锚点 | 备注 |
|---|---|---|
| 本地打包 | `CUSTOMIZATIONS/scripts/manager.sh`（unpacked/setup）| bat 全 ASCII（pitfalls #6） |
| electron-builder 配置 | `electron-builder.yml` | UPDATE_CHANNEL=alpha 必须注入 |
| 版本号 | `release/app/package.json` 的 version | 产物名用它 |
| 正式发布 | `chatbox-release` skill | 本地脚本不含 git/release 操作 |

### 2.7 搭档（Copilot）

| 我要改的东西 | 关键函数 / 锚点 | 备注 |
|---|---|---|
| 新建会话选搭档 | `routes/index.tsx`（search 参数 copilotId/copilot + selectedCopilot effect） | |
| 生成时记忆/人格 | `agent-harness.ts`（getCopilotMemorySelection、resolveSessionPromptContextSnapshot） | 上游代码 |
| 搭档列表存储 | `stores/copilotStore.ts`（myCopilotsAtom，IndexedDB 'myCopilots'） | |

### 2.8 联网搜索 / MCP 搜索

| 我要改的东西 | 关键函数 / 锚点 | 备注 |
|---|---|---|
| 搜索供应商选择 | `getSearchProviders`（web-search/index.ts） | CUSTOM 块新增 `case 'mcp'`；校验 server 已启用 + tool 已配置 |
| MCP 工具 → 搜索执行 | `MCPSearch.search`（web-search/mcp-search.ts） | `mcpController.getServer(serverId).getAvailableTools()[toolName].execute` |
| 结果归一化 | `structuredItems` / `textFallbackItems` / `dedupeAndLimit` | structuredContent → JSON text → 散文兜底 |
| 结果长度 | `WebSearch.snippetMaxLength` + `_searchRelatedResults` | MCP 4000，其他 150 |
| 设置字段 | `ExtensionSettingsSchema.webSearch`（settings-schema.ts） | `mcpServerId` / `mcpToolName` / `mcpQueryArg` / `mcpMaxResults` |
| 设置 UI | `MCPProviderSettings`（routes/settings/web-search.tsx） | server/tool 下拉来自 `useMcpSettings` + `mcpController` |
| 配置缺失提示 | `getWebSearchConfigurationIssue` | `mcp-server` / `mcp-tool` |
| MCP 服务器运行时 | `mcpController`（packages/mcp/controller.ts → core/mcp） | 独立于 Agent Mode；`getServer(id)` 返回原始工具 |

---

## 3. 重点链路详解（高频改动区）

### 3.1 搭档会话自动命名（本次自定义核心）

- **需求语义**：`autoNameCopilotThreads` 开启时，搭档会话**首轮对话**用 threadNamingModel 生成话题名并**同时写 name+threadName**（侧栏可见）；后续 New-Thread 轮次回到上游行为（只写 threadName，不动会话名）；关闭时完全跳过命名。
- **关键坑**：上游 `syncAutoTitle` 对 copilot 会话永远走 `thread` 路径（name 非 Untitled）——若只写 threadName，侧栏/标题（读 `header.name`）看不到任何变化；但无条件升级 session-and-thread 会让 New-Thread 也改会话名。v1.24.4 起 `SessionHeader` 不再携带 `threads`，首轮判定必须走 `getCurrentThreadIdentity().lastArchivedThreadId`。
- **正确实现**：`syncAutoTitle` 中 `header.copilotId && autoNameCopilotThreads && !lastArchivedThreadId` 才走 `scheduleCopilotAwareNameAndThreadName`；写保护用该方法的 `isEligible` 放宽 name 写权限，并以 `generate(..., onlyPending=false)` 绕过 `thread-title-commit` 命令层的 Untitled 守卫。
- **调用链**：`persistStreamingMessage` → session-updated 事件 → `session-ui-effects` → `syncSessionAutoTitle` → `SessionNamingService.syncAutoTitle` → schedule(1s) → `generate`（threadNamingModel.chat）→ `writeGeneratedName`。

### 3.2 发送→生成链（排查"发出无回复"）

- **需求语义**：user 消息 insert → assistant 空消息 insert(generating) → orchestrate → 流式回写。
- **关键坑**：`submitNewUserMessageUnlocked` 中两段 insert 之间的任何同步抛错（尤其读 settings）会静默中断链路——用户消息已入库、assistant 消息永远不出现。
- **正确实现**：链上读设置一律 `getSettingsSnapshot()`；新增代码不要在这两段 insert 之间插入可抛错的调用。
- **调用链**：`InputBox.handleSubmit` → `submitNewUserMessage`（锁+guard）→ `submitNewUserMessageUnlocked` → `generate` → `GenerationService.orchestrate`。

### 3.3 设置 store 事件回声

- **需求语义**：UI setSettings → service.updateSettings → publish → subscribe 回声合并进 zustand store。
- **关键坑**：回声直接 `setState(裸对象)` 曾导致 action 方法丢失（'getSettings is not a function'）。
- **正确实现**：v1.24.4 上游已用 `replaceSettingsProjection(current, settings)` 显式保留 action/metadata；`getSettingsSnapshot()` 仍是渲染层命令式读设置的安全入口。
- **调用链**：见 §0 架构图设置线。

### 3.4 MCP 作为联网搜索后端

- **需求语义**：用户设置 `webSearch.provider='mcp'` 后，输入框「联网搜索」开关仍注入 `web_search` 工具，但执行交给指定 MCP server 的指定 tool；模型与结果 UI 无感。
- **关键坑**：
  1. MCP 工具只在 Agent Mode 暴露给模型，但 `mcpController` 本身在应用启动时就运行——所以 provider 直接调 controller，不需要 Agent Mode；
  2. MCP 返回格式不统一（structuredContent / JSON 文本 / 散文），必须归一化并保留长文本；
  3. server 未启用/未运行时 `getAvailableTools()` 为空，必须报明确错误，不能静默返回空结果；
  4. 不要用 `mcp__server__tool` 规范化名，provider 从 `getServer(id).getAvailableTools()` 取原始 tool 名。
- **调用链**：`web_search` 工具 → `webSearchExecutor` → `getSearchProviders().mcp` → `MCPSearch.search` → `mcpController.getServer` → MCP tool execute → 归一化 `{ items: [...] }`。

---

## 4. 数据/契约铁律

- 会话数据在 IndexedDB `chatboxstore`（keyvaluepairs store，键 `session:<id>`）；**多个 Electron 实例共用同一 userData 会损坏该库**（见 pitfalls #2）。
- settings 只存主进程 config.json（renderer 经 IPC `setStoreValue`/`getStoreValue`，键 'settings'）。
- `threadName === ''` 是「待命名」哨兵；`undefined` 表示历史字段缺失（会触发 backfill）。**写 '' 而非 undefined**。
- userData 目录：`%APPDATA%/xyz.chatboxapp.ce`（productName 决定）；main 日志在 `<userData>/logs/main.log`。
