# CUSTOMIZATIONS —— 自定义开发机制说明

本目录是本仓库所有自定义开发内容的唯一家园。规则以本文档为唯一完整版（single source of truth），根目录 `AGENTS.md` 只保留会话级硬约束摘要。

## 目录结构

```
CUSTOMIZATIONS/
├── README.md        # 本文件：机制与规则完整版（唯一规则源）
├── architecture.md  # 代码链路图谱：文件职责 / 任务→代码位置 / 重点链路（面向 AI 的加速索引）
├── registry.md      # 账本：frontmatter 元数据 + 改动总览（按文件）+ 变更日志（按次）
├── docs/
│   └── pitfalls.md  # 历史坑点沉淀：现象→根因→解法→教训（动手前先扫标题）
├── release-notes/   # 各自定义版本的发布说明归档
├── src/             # 新增的自定义源码（独立模块，通过入口挂载）
├── patches/         # 对上游文件的补丁
└── scripts/         # manager.sh / build-*.bat / publish-release.mjs / check-registry.sh / init-repo / list-custom / sync-vendor 等
```

核心约定：**一处规则（README.md）、一处账本（registry.md）、一份代码地图（architecture.md）、一份坑点库（docs/pitfalls.md）**。规则改动只改本文件；改动登记只写 registry.md；代码结构变化同步 architecture.md；踩坑沉淀进 docs/pitfalls.md；自定义代码优先放 src/。

## registry.md 的两层结构

| 层 | 组织方式 | 回答什么 | 更新方式 |
|---|---|---|---|
| **改动总览** | 按文件（一文件一节，多轮演进合并） | "这个文件现在改了什么？冲突策略？" | 已有该文件就更新该节，演进链追加 id |
| **变更日志** | 按次（时间倒序 append-only） | "何时/为何/怎么验证" | 顶部追加，永不改写历史 |

总览与代码 `[CUSTOM-BEGIN]` 标记一一对应（同一文件的"当前状态"镜像），`sh CUSTOMIZATIONS/scripts/check-registry.sh` 做双向一致性自检——**每次登记后必须跑到全绿**。

## 必须遵守的铁律

1. **开发前先读 `registry.md` 的改动总览**（不必通读变更日志）：了解相关文件已有什么改动、合并时怎么处理。
2. **改动后必须登记**：调用 `chatbox-record-change` skill（总览按文件合并更新 + 日志按次追加 + check-registry 全绿）。
3. **变更日志只增不改**；总览条目整体废弃时标 `deprecated` 而非删除。
4. **禁止手动 git merge/rebase**：跨上游合并必须走 `chatbox-merge-upstream` skill；禁止 rebase 改写 custom/main 历史。
5. **写代码前先读 `architecture.md`**：按 §0.5 任务路由只读相关文件，省上下文；改了代码结构后同步该文件。
6. **排查问题前先扫 `docs/pitfalls.md`**：新踩的坑解决后回写一条（现象→根因→解法→教训）。

## change-id 与代码标记

每个逻辑改动分配唯一 id：`CUSTOM-YYYYMMDD-NNN`（日期+序号），不可复用（同一标记块内追加修改除外）。

修改上游文件时，改动区域必须用标记包裹：

```
// [CUSTOM-BEGIN] CUSTOM-YYYYMMDD-NNN - <简要描述>
... 自定义代码 ...
// [CUSTOM-END] CUSTOM-YYYYMMDD-NNN
```

合并上游时：标记外的区域优先使用上游版本；`[CUSTOM-BEGIN]...[CUSTOM-END]` 块必须保留，上游重构导致位置漂移时按函数/组件名找新位置。

## 冲突策略速查

合并上游时，对冲突文件按以下策略处理（按优先级从高到低）：

| 优先级 | 条件 | 策略 |
|--------|------|------|
| 1 | 文件在 `CUSTOMIZATIONS/src/` 目录下 | `keep-ours`（保留我们的） |
| 2 | 文件在 `CUSTOMIZATIONS/patches/` 目录下 | `keep-ours` |
| 3 | registry.md 条目标记 `keep-ours` | `keep-ours` |
| 4 | registry.md 条目标记 `keep-theirs` | `keep-theirs`（使用上游的） |
| 5 | 文件是 `pnpm-lock.yaml` | 接受上游版本后 `pnpm install` 重新生成 |
| 6 | 文件包含 `[CUSTOM-BEGIN]` 标记 | `merge-manual`（按标记块保留自定义代码） |
| 7 | 其他文件 | `merge-manual`（AI 分析后合并） |

- `keep-ours`：始终保留自定义版本，上游改动放弃
- `keep-theirs`：始终使用上游版本，自定义改动放弃
- `merge-manual`：需要 AI 逐块分析合并（默认）

`registry.md` 自身冲突必须人工决策后手动合并，并检查 frontmatter 合法性。本文件（README.md）策略为 `keep-ours`。

## 条目类型与状态字典

改动总览以文件为单位，不再使用独立的 type 字段；纯自定义路径（`CUSTOMIZATIONS/`、`.agents/`、`AGENTS.md` 等）按 keep-ours 处理，上游文件按标记逐块合并。历史变更日志中的 type 字段（new-file / modified-upstream / config / asset / dependency / script）作为历史数据保留，含义不变。

状态（status）字段：

- `active`：当前生效中
- `deprecated`：已废弃/被替代
- `merged-upstream`：已被上游原生支持，无需保留
- `needs-migration`：跨大版本升级时需要适配迁移

## registry.md frontmatter 字段职责

| 字段 | 更新时机 | 负责方 |
|---|---|---|
| `current_upstream_version` / `current_upstream_commit` | 上游合并后 | chatbox-merge-upstream |
| `vendor_branch` | 上游合并后（跨版本线时） | chatbox-merge-upstream |
| `last_merge_date` | 上游合并后 | chatbox-merge-upstream |
| `last_release_version` / `last_release_date` | 发布后 | chatbox-publish |
| `custom_version` | 发布后 | chatbox-publish |
| `upstream_remote` | 首次 clone 初始化 | init-repo.ps1 |

## 辅助脚本

```bash
# 初始化仓库（首次 clone 后）
pwsh ./CUSTOMIZATIONS/scripts/init-repo.ps1 -BaseVersion v1.22.3

# 查看当前自定义改动（读 registry.md 的 vendor_branch 定位基线）
pwsh ./CUSTOMIZATIONS/scripts/list-custom.ps1

# 同步 vendor 分支到指定版本
pwsh ./CUSTOMIZATIONS/scripts/sync-vendor.ps1 -Version v1.22.4 -Push

# 本地打包（7za shim / 杀 Chatbox / 杀软退避重试 已内置）
sh ./CUSTOMIZATIONS/scripts/manager.sh setup

# 发布到 GitHub Release（GCM token + REST API，幂等可重跑；先 --dry-run 校验）
node ./CUSTOMIZATIONS/scripts/publish-release.mjs v1.23.0-custom.N --dry-run
node ./CUSTOMIZATIONS/scripts/publish-release.mjs v1.23.0-custom.N
```

## 打包规则（约定）

- **自定义打包输出目录统一为 `dist/`**：`build-unpacked.bat` / `build-setup.bat` 通过 `-c.directories.output=dist` 覆盖 electron-builder 默认的 `release/build/`。上游 `pnpm run package` 仍按 `electron-builder.yml` 的 `directories.output` 输出到 `release/build/`（历史/上游路径）。
- **Windows 安装包是单个「合一」安装包**：`dist/Chatbox-<版本>-Setup.exe`（内含 x64 + arm64 两套负载）+ 同名 `.blockmap`。`electron-builder.yml` 的 `win.artifactName` 保持 `${productName}-${version}-Setup.${ext}`，**不要**加 `${arch}`；多架构目标下 electron-builder 会生成合一安装包（日志 `archs=x64, arm64`），加 `${arch}` 会额外产出按架构安装包，改变发布资产集。
- **免安装目录包**：`dist/win-unpacked/`（x64，`--dir` 默认构建宿主架构）与 `dist/win-arm64-unpacked/`（额外传 `--arm64` 时），同时生成 `dist/Chatbox-<版本>-portable-win-<arch>.zip`。
- **构建入口**：优先用 `manager.sh setup` / `manager.sh unpacked`（内置 7za shim 检查、结束运行中的 Chatbox、electron-builder 失败后 15s 退避重试×3）。`setup` 在预期的 `dist/...-Setup.exe` 或 `.blockmap` 缺失时以非 0 退出；`unpacked` 在 `dist/` 下没有任何 unpacked 输出时以非 0 退出。
- **旧产物清理**：两个 bat 在打包前删除 `dist/win-unpacked`、`dist/win-arm64-unpacked` 与同版本 Setup.exe/blockmap。否则 electron-builder 失败时，上一轮的旧产物会让脚本误报成功（CUSTOM-20261211-003）。
- **npm registry**：根 `.npmrc` 必须显式配置 `registry=`（如 `https://registry.npmjs.org/`）。上游 v1.24.4 的 `ensure-app-deps` 会读取该值执行 `npm ci`；缺失会直接中止打包。
- **发布**：`publish-release.mjs` 默认优先使用 `dist/Chatbox-<版本>-Setup.exe`，不存在时回退 `release/build/`；只上传合一的 `Setup.exe` 与其 `.blockmap`。未签名产物可能触发 SmartScreen 提示。
- **版本源**：`package.json` 与 `release/app/package.json` 同步修改；产物名来自 `release/app/package.json` 的 version。
- **清理**：`manager.sh clean` 删除 `dist/`、`release/build/`、`out/` 等构建产物；发布前不要手动清理已打好的包。
