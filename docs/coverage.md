# 技能清单

下面列的是**适配后的预期用途和前置条件**，不是逐项端到端验收报告。全部技能已做加载/展开检查；日常合成任务的历史记录见 [evaluation.md](evaluation.md)。真实多工作者编排、带认证 MCP、浏览器、远端 PR/长期编排尚未完整验收。表中的“可用”均以组件存在、已认证、获准且实际验证为条件；缺口必须明确报告。

可选组件的安装方法见 [install.md](install.md)。本包不会自动安装它们，也不保证各版本接口一致。

## 技能

| 命令 | 做什么 | 在 Pi 上 | 可选组件 |
|---|---|---|---|
| `/skill:pstack` | 工作流入口：判断任务大小，匹配 22 个流程之一 | 可用。另见下面的"流程" | 看具体流程 |
| `/skill:pstack-report` | 收尾报告，讲清改了什么、验证了哪些场景、证据和没覆盖的 | 可用。本包自有技能，流程收尾时由对照规则自动套用 | 无 |
| `/skill:pstack-help` | 使用向导：怎么配置、怎么开模式、该用哪个技能 | 可用。上游按 Cursor 写（Custom Mode、插件安装、指南页），对照说明把这些换成 Pi 的命令和本包文档 | 无 |
| `/skill:pstack-setup` | 配置各角色用哪个模型 | 可用。写入 `~/.pi/agent/pstack-models.md` | 无 |
| `/skill:pstack-how` | 讲清系统怎么工作 | 可用。派一个只读子代理一次探查并讲解（上游 0.15.42 起不再分多个探查者） | pi-subagents |
| `/skill:pstack-why` | 追查代码为什么这样写 | 可用。先读引入目标和后续改动的提交、PR 讨论，引用作者原话；记录不够再看其他来源，回答不了的写明（上游 0.15.42 起不再按来源分派调查者） | gh；需要时 pi-mcp-adapter |
| `/skill:pstack-recall` | 恢复工作上下文 | 可用。读本项目的 Pi 会话记录（`adapter/notes/sessions.md`）；共享记录每个来源派一个调查者（`pstack-investigator`，见 `adapter/notes/sources.md`），没接的来源写明 | gh；pi-mcp-adapter 和对应 MCP 服务；pi-subagents |
| `/skill:pstack-blast-radius` | 检查改动会波及哪里 | 可用 | gh（查 PR） |
| `/skill:pstack-architect` | 先设计再实现 | 可用。大或有争议的设计转 arena 多方案比较（上游 0.15.43 起 architect 自身不再并行探索） | 无；转 arena 时 pi-subagents |
| `/skill:pstack-arena` | 多方案竞赛，选底版再嫁接 | 可用 | pi-subagents |
| `/skill:pstack-swarm` | 并行分工再汇总 | 可用。每个工作者是一个后台子代理，写代码的各用一个 git worktree。在 pm 里派的多单并行写代码改走 pm 的 `tools/swarm`（队列、worker、列车合并，见 pm ADR 0030、0031），这里只管单个会话内的分工 | pi-subagents |
| `/skill:pstack-interrogate` | 对手各自在独立 worktree 里设法弄坏改动或设计，用实际运行证明问题，主审重跑确认，只报告证实的问题，不修代码 | 可用。只有一个模型时仍用独立上下文和 worktree 运行取证，主审重跑确认，结论注明少了模型多样性 | pi-subagents |
| `/skill:pstack-correct` | 把反复出现的同类错误变成架构、类型、lint 或测试层面的硬约束 | 可用 | 无 |
| `/skill:pstack-no-prose` | 精简面向代理的说明文字：能强制的改成代码、类型、lint 或测试并删掉原文，剩下的用三组盲测消融对照决定去留 | 可用。上游列的 `.cursor/rules/**`、`.cursor/skills/**` 在 Pi 上对应项目的 `.agents/skills/`、`.claude/skills/` 和各平台规则文件；消融步骤要多个隔离的子代理和别家判分模型，只有一个模型时注明少了模型多样性 | 消融步骤需 pi-subagents |
| `/skill:pstack-benchmark-checklist` | 报告性能数字前逐项核对测量是否可信 | 可用。部分命令（`nproc`、`strace`）只在 Linux 上有，macOS 用 `sysctl -n hw.ncpu`、`dtruss` 等对应工具 | 无 |
| `/skill:pstack-tdd` | 先写失败测试再修 | 可用 | 无 |
| `/skill:pstack-bro` | 用大白话重说上一条回复 | 可用 | 无 |
| `/skill:pstack-in-your-own-words` | 动手前用自己的话复述用户的目标和要解决的问题，确认理解一致 | 可用 | 无 |
| `/skill:pstack-sharpen` | 把任务做深而不是做大：专家会怎么做、该从哪些原始材料入手、用什么方法和工具、什么能证明结果正确，再按这四点重写提示词；只交回改写后的提示词，不自己开工 | 可用 | 无 |
| `/skill:pstack-reframe` | 说不清自己在做什么时用：从你的文件和描述出发；描述可能指多个问题时先列出两三个候选及区分信号，挑最可能的一个；再给出 8–12 个专业术语（按对产出的影响排序，每个附一个核实过链接的真实项目），从 2–3 个相邻领域借词并说明类比在哪里不成立，再用新词重写你的描述 | 可用。要打开每个引用链接核实，Pi 上需有能读网页的工具；没有就删掉核实不了的引用并写明 | 读网页的工具（如浏览器 MCP） |
| `/skill:pstack-ketchup` | 追进度：用大白话加小图示讲清你上次发消息之后变了什么，列出每一件等你决定的事 | 可用。上游的 `/visualize` 图表在 Pi 上改用 mermaid 或文字示意图 | 无 |
| `/skill:pstack-ketchup-video` | 同 ketchup 的追进度，但把发生了什么做成一段带字幕的幻灯片短视频，视频下方用文字列出在等你决定的事 | **实验性**。要本机有能把幻灯片渲染成带字幕视频的工具（如 ffmpeg），Pi 上未验证；渲染失败时按技能写法只列出待决事项 | 渲染带字幕视频的工具 |
| `/skill:pstack-unslop` | 去掉文字里的机器腔 | 可用。高频规则由 extension 常驻注入 | 无 |
| `/skill:pstack-technical-writing` | 规范文档、PR、提交信息的写法 | 可用 | 无 |
| `/skill:pstack-no-comments` | 精简无价值的注释 | 可用。审查者用独立上下文的子代理 | pi-subagents |
| `/skill:pstack-typescript-best-practices` | TypeScript 类型与建模规范 | 可用。上游按文件类型自动挂载，Pi 没有这个机制，改由对照说明提醒模型编辑 `.ts` 时去读 | 无 |
| `/skill:pstack-figure-it-out` | 为没有现成流程的复杂任务设计流程 | 可用。负责人就是当前会话，每轮派新的子代理；会话关掉流程就停 | pi-subagents |
| `/skill:pstack-show-me-your-work` | 用 TSV 日志记录决策过程 | 可用 | 无 |
| `/skill:pstack-create-formal-verification-skill` | 为最怕出错、测试又难覆盖的代码（并发、重试、状态机、解析器）生成形式化验证技能，默认用 TLA+ | 可用。生成到项目的 `.agents/skills/verify-<app>/`，并建 `.claude/skills/verify-<app>` 相对软链；验证工具（如 TLA+ 的 TLC）需要本机自备 | 对应的验证工具 |
| `/skill:pstack-statechart` | 用 `scripts/statechart SPEC.tla` 检查 TLA+ 模型，画成 Mermaid 状态图，并在报告里给出走到每个违规状态的最短路径；或用 `scripts/statechart FILE.lean THEOREM` 把 Lean 4 证明画成引理依赖图和证明树，标出未证明缺口、失败步骤、原生代码和自定义公理 | 可用。工作目录在仓库外的临时目录。运行时需 Node 22.18+（23.x 需 23.6+）、Bun 1.1.5+ 或 Deno 2.0+。首次运行用 mise 下载 TLC 和 Java（约 305 MB，需联网并先征求用户同意）；没有 mise 时设 `TLA2TOOLS` 为 tla2tools.jar 路径、`JAVA` 为 Java 11+ 的 java 来跳过安装。Lean 4 只支持 `v4.34.1`：按 `LEAN_SYSROOT`、PATH 上的 `lean`/`lake`、mise 的 `http:lean` 顺序查找，版本不符退出码 2；前两项都不是 `v4.34.1` 时由 mise 从 leanprover/lean4 GitHub releases 下载官方包（macOS 约 800 MB、Linux 约 900 MB，需联网并先征求用户同意，用户拒绝就停下并说明没画图）；输出目录用 `--out` 指到仓库外的临时目录；交互运行会在 Lean 包里执行 `lake setup-file`，写入 `.lake/`，包里没有 `lake-manifest.json` 时还会新建它，用户仓库里遇到这种情况要先说明或把包复制到临时目录再跑 | 支持 TypeScript 的运行时；TLC、Java（由 mise 安装或用 `TLA2TOOLS` / `JAVA` 指定）；Lean 4 证明另需 Lean `v4.34.1` 与 lake |
| `/skill:pstack-create-verification-skill` | 为项目生成真实驱动应用的验证技能 | 可用。生成到项目的 `.agents/skills/verify-<app>/`，并建 `.claude/skills/verify-<app>` 相对软链；网页和 Electron 应用用浏览器 MCP | Chrome DevTools MCP（界面类应用） |
| `/skill:pstack-maintain-formal-verification-skill` | 代码改动后让形式化验证重新对上代码：找出动过被验证代码的提交，更新模型、harness 或性质，重跑并说清每个失败是验证跑偏还是代码有 bug | 可用。与 `create-formal-verification-skill` 配套，验证工具本机自备 | 对应的验证工具 |
| `/skill:pstack-maintain-verification-skill` | 维护验证技能与功能地图 | 可用 | 同上；gh（开 PR） |
| `/skill:pstack-reflect` | 复盘并把教训落到技能里 | 可用。自己读本项目的 Pi 会话记录，列出采纳、不采纳和待办，批准后才改技能（上游 0.15.43 起不再派审查子代理） | 无 |
| `/skill:pstack-automate-me` | 把个人习惯做成技能 | 可用。挖掘本项目的 Pi 会话记录 | pi-subagents |
| `/skill:pstack-teach-me` | 把改动或子系统讲明白 | 可用。上游用生图工具画空间类的图，这里改用 mermaid 或文字示意图。改名是为了不被项目里的同名 `teach` 技能盖掉 | 无 |
| `/skill:pstack-principle-*` | 24 条原则，如 `pstack-principle-fix-root-causes` | 可用，原样 | 无 |

## 流程（入口技能的 22 个 playbook）

| 流程 | 在 Pi 上 | 可选组件 |
|---|---|---|
| investigation、feature、refactoring、hillclimb、prototype、authoring-a-skill、session-pickup、pause-safely、multi-phase-plan、trace-forensics | 可用 | 无；并行步骤用 pi-subagents |
| eval | 可用。候选和评审都在独立上下文里跑 | pi-subagents |
| autonomous-run | 可用。"跑到完成为止"用 `/goal`，固定节拍用 pi-subagents 的定时任务，都没有就按上限轮询 | pi-goal 或 pi-subagents |
| bug-fix、perf-issue、runtime-forensics、visual-parity | 可用。命令行和服务用 bash 驱动；网页和 Electron 用 Chrome DevTools MCP；像素对比写 Playwright 脚本 | Chrome DevTools MCP（界面类问题） |
| opening-a-pr、babysit、shipping | 可用，只在你要求时开 PR。盯 CI 用上游脚本（要 bun）或 `gh pr checks --watch`；上游的 Origin（`origin pr`）分支不适用 | gh；bun（可选）；pi-subagents（shipping 的逐 PR 验证者） |
| autopilot-full、autopilot-stack | 可用。当前会话统筹，每个 PR 每轮派一个新的后台子代理；没有能自己醒来的长期负责人，会话关掉流程就停。上游 0.15.43 删了 orchestrate，程序级的活走 figure-it-out | pi-subagents、gh；pi-goal（自动续跑） |
| worktree-cleanup | 已做本地只读审计测试。按 Pi 会话头核对项目，未知证据不判 safe，不 fetch、不删除 | Node + git；`--prs` 才使用 gh |

## 已去掉

| 上游条目 | 原因 |
|---|---|
| `make-bot-ui` | 靠 Cursor 的 Grok Bot webhook 唤醒，还要 Tailscale 交接密钥，Pi 上没有对应的运行时 |
| `automations/` | Cursor 的定时自动化运行时专属 |
| `docs/`、`assets/` | 上游插件自己的文档和图片，本包有自己的文档 |
