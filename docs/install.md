# 安装范围与可选组件

## 支持范围

本包没有 npm 运行时依赖，不携带模型密钥、不写死开发者家目录、不自动安装外部工具。

当前版本的测试和真实界面检查都在 `@earendil-works/pi-coding-agent 1.1.0` 上完成，51 个技能加载时没有任何诊断警告。控制台视图用到 `registerTool`、`setActiveTools`、`setWidget` 和工具的 `defaultActive` 选项。按代码推断，不认识 `defaultActive` 的 Pi 会让 `pstack_plan` 一直留在工具列表里，没有 `setWidget` 的 Pi 不显示视图；这两点没有在老版本上实测。有 `systemPromptOptions.sections` 时使用分段提示；缺少它时使用 `systemPrompt` 回退。回退路径有本地测试，不代表所有历史版本都兼容。

**本包早期版本在原版 Pi 0.73.1 上检查时，会提示 name 与目录名不同的警告（当时 46 条），但仍加载并展开这些命令。**这是保留上游目录、使用 `pstack-` 命令前缀的取舍；没有隐藏或篡改宿主诊断。earendil 0.87.0 和 1.1.0 不报这类警告。真正的重名、文件缺失和扩展加载错误仍须修复。不能把这一状态描述成“所有 Pi 版本零警告无缝安装”。

实际执行环境为 macOS。Node 实现已移除 macOS 专用 stat/date，测试覆盖 Windows 风格路径编码，但 Windows/Linux 真机以及不同版本的外部插件尚未端到端验证。Pi 本身的 Node、Git、shell 和平台要求，以所装版本为准。

## agy（Antigravity）

把同一份 pstack 技能装成 agy 插件，T3 里的 agy 会话不用给路径就能用 `pstack-<名>`。装的是当前检出，要指向 Pi 实际加载的那一份；合入 main 后再装，不要指向临时 worktree。

```bash
node /path/to/pstack-port/tools/install-agy.mjs
```

脚本默认写 `~/.gemini/config/plugins/pstack`：`plugin.json`、`rules/AGENTS.md`（由 `adapter/agy.md` 填成本机绝对路径）和 `skills/pstack-<名>` 软链。入口技能是 `pstack`（对应 `skills/poteto-mode`），其余技能按 `SKILL.md` 里的 `name` 建链，所以 `setup-pstack` 是 `pstack-setup`，不是 `pstack-setup-pstack`。

它还会读 `~/.t3/userdata/settings.json`，给每个 `driver` 为 `antigravity` 且启用的实例建 `config/plugins/pstack` 软链，指向同一个插件目录。

插件目录里有一份 `.pstack-install.json`，记录包根、本脚本生成的文件和软链。首次安装时，如果 `plugins/pstack` 已存在、不是本脚本装的（没有清单、目录非空），或本身是软链，脚本在写盘前退出、打印冲突路径、退出码非 0；先移走它再装。早期版本装的插件没有清单，靠 `plugin.json` 里的 `name` 和已渲染的 `rules/AGENTS.md` 识别，重跑一次就补上。

重跑同一条命令即可更新：正确的软链不动，指错的改对，包里删掉的技能对应软链清掉；用户自己放进 `skills/`、指向别处的链接不动。

```bash
node /path/to/pstack-port/tools/install-agy.mjs --dry-run
node /path/to/pstack-port/tools/install-agy.mjs --uninstall
```

`--gemini-dir`、`--t3-home`、`--root` 分别改 agy 配置目录、T3 数据目录和包根，默认是 `~/.gemini/config`、`~/.t3` 和脚本所在仓库。测试只在临时目录里跑，见 `tests/install-agy.test.js`。

`--uninstall` 只删清单里、且内容或目标仍匹配的条目，再删空目录；用户自己加的文件（如 `rules/team.md`）保留。账号侧只删指向本插件目录的 `config/plugins/pstack` 软链，普通目录或指向别处的软链跳过并打印原因。没有清单的目录不会被删，脚本只打印一行说明。

## Codex

把同一份技能装进 Codex 的全局技能目录，直接聊天时按 `pstack-<名>` 用，不用先给路径。装的是当前检出，要指向 Pi 实际加载的那一份；合入 main 后再装，不要指向临时 worktree。

```bash
node /path/to/pstack-port/tools/install-codex.mjs
```

脚本默认写 `$CODEX_HOME`（没设就是 `~/.codex`）：

| 位置 | 内容 |
|---|---|
| `skills/pstack` | 软链到 `skills/poteto-mode`。入口技能，留在 Codex 的自动技能清单里 |
| `skills/pstack-<名>/` | 真实目录：`SKILL.md` 是包内文件的副本，同目录其余文件（如 `references/`、`scripts/`）建软链，`agents/openai.yaml` 写 `allow_implicit_invocation: false`。这些技能不进自动清单，用 `$pstack-<名>` 点名 |
| `pstack/codex.md` | 由 `adapter/codex.md` 填成本机绝对路径的适配层 |
| `AGENTS.md` | 带 `pstack:begin` / `pstack:end` 标记的托管块，指向上面的适配层和 `adapter/overrides.md` |
| `hooks.json` | 在 `UserPromptSubmit` 末尾追加一条托管钩子，跑包内 `tools/codex-mode-hook.mjs`；其他工具的钩子内容和下标都不变，文件原有缩进保留 |
| `pstack/mode/<会话 ID>` | 钩子写的会话模式标记，30 天没动的自动清掉 |
| `.pstack-install.json` | 所有权清单：包根、本脚本写的文件（含 sha256）和软链 |

`pstack-report` 指向 `local-skills/`。

不装到 `~/.agents/skills`：Pi 也读那里，会和 Pi 已加载的包重复。Codex 自己也会扫 `~/.agents/skills`，那边已有的技能保持原样。

托管块之外的内容一字不动；`AGENTS.md` 不存在就新建。首次安装时，同名路径已被占用（软链、目录或文件，哪怕指向包内技能），或 `pstack/` 目录非空且没有清单，脚本在写盘前退出、打印冲突路径、退出码非 0；标记只有一半同样拒绝改写。重跑幂等：清单记过且目标没变的软链不动，指错的改对；包里删掉的技能，只按清单清掉它的目录，目录里还有用户文件就保留。清单之外的条目一律不动，包括用户自己建、指向包内技能的链接。

**pstack 模式**：Codex 没有模式概念，`$pstack` 本来只管当轮。钩子补上这一点：提示里出现 `$pstack`（不含 `$pstack-<名>`）就为本会话开模式，之后每轮注入模式提醒和写作规则；`$pstack off` 关，`$pstack status` 查。模式关着时钩子不输出，不占上下文，只多一次进程启动（实测约 0.1 秒）。钩子命令写死 `CODEX_HOME` 和 node 的绝对路径（优先 PATH 上指向同一个 node 的链接，如 `/opt/homebrew/bin/node`，升级 node 不失效）；包挪了位置或换了 node，重跑安装器会原地替换清单记过的旧命令。命令只按 POSIX shell 写，Windows 没有适配。

Codex 按「文件:事件:组下标:钩子下标」记录对钩子的信任，所以安装器只在末尾追加，不删别人的空组；卸载时我们的组若不在末尾，留一个 `{"hooks": []}` 占位，后面别人的钩子下标不变、不用重新信任。`hooks.json` 是软链时安装器拒绝改写。新钩子首次启动 Codex 时要用户本人在信任提示里确认，未信任前不会运行。

安装前若 `hooks.json` 不是合法 JSON，脚本在写盘前退出。`--uninstall` 只删清单记过的那条命令和 `pstack/mode/`，文件因这条钩子才存在时连文件一起删。

若 `$CODEX_HOME/AGENTS.override.md` 存在，Codex 读它而不读 `AGENTS.md`，托管块不会生效；把块放进 override 文件，或删掉它。

```bash
node /path/to/pstack-port/tools/install-codex.mjs --dry-run
node /path/to/pstack-port/tools/install-codex.mjs --uninstall
```

`--uninstall` 只遍历清单，删内容或目标仍匹配的条目，再删空目录；`AGENTS.md` 只摘掉托管块，块外内容保留，文件因托管块才有内容时连文件一起删。没有清单时只删托管块，`skills/` 下什么都不动。

`--codex-home`、`--root` 分别改 Codex 配置目录和包根，默认 `$CODEX_HOME` 或 `~/.codex`、脚本所在仓库。测试只在临时目录里跑，见 `tests/install-codex.test.js`。

Codex 0.171.0 不认 `SKILL.md` frontmatter 里的 `disable-model-invocation: true`，`skills.enabled=false`、`skills.bundled.include_instructions=false`、`--enable skip_host_skill_discovery` 也关不掉自动清单，但它认每个技能目录里的 `agents/openai.yaml`：`policy.allow_implicit_invocation: false` 让这个技能不进系统提示的自动清单，`$pstack-<名>` 点名仍可用（`codex app-server` 的 `skills/list` 里还是 `enabled: true`）。包内 `skills/` 是上游同步内容，所以安装器给除入口外的每个技能建真实目录再写这份 policy。实测 `codex debug prompt-input`：自动清单里的 pstack 条目从 59 条、9397 字符降到 1 条、221 字符（只剩入口 `pstack`），整个技能清单从 14331 字符降到 5155 字符。`SKILL.md` 必须是真实文件，0.171.0 会跳过 `SKILL.md` 是软链的技能，连 `skills/list` 都不出现；所以安装器复制它，更新包后重跑安装器，内容没变不会重写。

## 按需组件

以下命令是操作者自行选择的安装示例，不会由本包自动执行。`brew` 示例仅适用于装了 Homebrew 的环境；其他平台按对应项目官方安装文档操作。

| 功能 | 组件及示例 | 边界 |
|---|---|---|
| 子代理：调查、审查、并行工作者 | `pi install npm:pi-subagents` | 装后才有子代理工具，自带子代理向主会话提问的通道；需要独立判词而后端缺失时必须停下 |
| MCP 数据源及浏览器 | `pi install npm:pi-mcp-adapter` | 接入服务器还需要独立安装、认证和授权 |
| 自主任务 | 可选 `pi install npm:@narumitw/pi-goal` | 工具名、自动续跑上限按安装版本确认；缺失时不承诺自动唤醒 |
| PR、CI、代码历史 | Git；GitHub 使用 `gh` 并由用户运行 `gh auth login` | 未授权不创建、修改或合并 PR |
| 上游 watch-pr 脚本 | Bun，见 <https://bun.sh/docs/installation> | 不想装可用 gh 做有界 PR 查询 |
| 浏览器驱动 | Chrome，或 Playwright 支持的浏览器 | 浏览器安装与首次下载由用户确认 |

可选插件的版本和接口会变化。先看工具列表与 schema，再执行下面的示例。装完后 `/reload` 或重启 Pi；子代理依赖的插件还必须在子会话环境里加载。

## 模型配置

`/skill:pstack-setup` 按会话中实际可选的模型给出配置建议，**确认写入位置后**再保存。默认读取 `$PI_CODING_AGENT_DIR/pstack-models.md`，环境变量没设时是 `~/.pi/agent/pstack-models.md`。旧 `pstack-roles.md` 作为兼容读取项。

可以使用 `auto`/`inherit-parent`，不需要任何开发者私有 provider。`cpa` 等名称只是某些用户自己的配置，不能复制成所有人的默认值。模型出现在列表里也不证明账户有余额；调用失败要报告，不循环换模型花钱。

pi-subagents 的 agentOverrides 可能钉住其他模型。适配说明要求明确选择模型并显式使用 fresh context，但这是给模型的指令，不是运行时强制保证。多模型面板只用单模型时要说明多样性减少；用户明确要求多模型时不能自行降级。

## 子代理

所有子代理都走 pi-subagents：每个子代理一次单独的后台调用，写代码的并行工作者各用一个 git worktree。上游的云端工作者、PR 负责人和验证者也这样映射，见 [`../adapter/notes/cloud-agents.md`](../adapter/notes/cloud-agents.md)。

运行中输入 `/subagents-fleet` 打开检查器：看每个子代理的实时对话、模型和花费，按 `s` 给正在运行的子代理发调整指令，按 `D` 停掉它。调整指令在子代理当前那条命令结束后生效。

已验证：pi-subagents 0.76.1、Pi 1.1.0，在 tmux 里真实运行，确认了面板显示、检查器和中途调整。升级 pi-subagents 后按同样方法再试一次。

没有能自己醒来、跨天运行的长期负责人。子代理做完一件事就结束，结果只交给正在运行的主会话。需要 Herdr 之类的长期工作者时，在项目的 `AGENTS.md` 能力映射里自己接入，见本包 [`AGENTS.md`](../AGENTS.md)。

## 浏览器

Playwright MCP 适合点击、输入、截图、多浏览器及可重放操作。Chrome DevTools MCP 适合 Chrome 的性能 trace、堆快照和运行时取证，两者都能做页面内执行。优先用项目已有且验证过的工具，不必同时安装两种。

以下是候选配置，版本曾验证能启动 `--help`，**尚未做带登录态网站或 Electron 的完整验收**。按需合并进项目 `.pi/mcp.json` 或自己的 MCP 配置，不要覆盖已有文件：

```json
{
  "mcpServers": {
    "chrome-devtools": {
      "command": "npx",
      "args": ["-y", "chrome-devtools-mcp@1.10.1", "--isolated"],
      "lifecycle": "lazy-keep-alive"
    },
    "playwright": {
      "command": "npx",
      "args": ["-y", "@playwright/mcp@0.0.82", "--isolated"],
      "lifecycle": "lazy-keep-alive"
    }
  }
}
```

Chrome DevTools 的内存分析工具可能需要 `--memoryDebugging`；连接已开的浏览器/Electron 使用 `--browserUrl http://127.0.0.1:9222` 时，应替换自启动用的 `--isolated`，不是盲目把两组选项叠加。调试端口只绑定本机，不开放到公网。先核对安装版本的 `--help`。

像素对比另用项目的 Playwright `toHaveScreenshot` 或 pixelmatch 测试；截图存在不等于像素一致。没有可驱动的浏览器就标记该步骤受阻，不用编译结果代替。

## why 的数据源

复用已有 `pi-mcp-adapter`，不另造一套 MCP 客户端。`mcp({})` 看状态、`mcp({server: "名称"})` 看工具，实际调用前读参数 schema。git 是基础证据，gh、工单、文档、聊天、遥测都按真实可用性报告。

| 类别 | 可选接入 | 认证/验证边界 |
|---|---|---|
| GitHub | git + gh；GitHub MCP 可选 | 用自己的仓库授权，缺认证只报告缺口 |
| 工单 | Linear 官方 MCP `https://mcp.linear.app/mcp/readonly`；Atlassian `https://mcp.atlassian.com/v2/mcp` | 需账号 OAuth，未在本任务登录验收 |
| 文档 | Notion `https://mcp.notion.com/mcp` | OAuth 与页面权限 |
| 错误 | Sentry `https://mcp.sentry.dev/mcp` | OAuth 与组织范围 |
| 聊天 | Slack 官方 `https://mcp.slack.com/mcp`，或社区 `slack-mcp-server` | 官方需已注册 Slack app；社区版需自行审查 token 权限 |
| 监控 | 组织批准的 Datadog MCP | 本任务未验证具体组织端点，不提供猜测配置 |
| 数据仓库 | 组织的 Databricks SQL MCP | 工作区特定端点与只读凭据，未验证 |

最小 OAuth 示例：

```json
{"mcpServers":{"linear":{"url":"https://mcp.linear.app/mcp/readonly","auth":"oauth"}}}
```

由用户 `/mcp-auth linear` 完成授权，再 `/mcp` 看状态。端点返回 401 只证明需要认证，不是功能已验收。密钥用环境变量或宿主秘密存储，别提交进仓库。

本包还声明一个可选的 `pstack-investigator` agent，工具包含 MCP 代理，默认 fresh context；pi-subagents 未安装时这份元数据不会变成硬依赖。需要 MCP 的调查者必须后台运行并加载 MCP adapter。只读提示不是安全隔离，应同时使用只读凭据、服务器工具过滤和宿主权限。没有子代理时可以逐类顺序查询，但不能称作独立并行调查。详见 [`../adapter/notes/sources.md`](../adapter/notes/sources.md)。

## worktree 清理

```bash
node adapter/worktree-audit.mjs /path/to/repo
node adapter/worktree-audit.mjs /path/to/repo --session-dir /explicit/project/sessions --base refs/heads/main
# 可选，才会通过 gh 查询远端 PR
node adapter/worktree-audit.mjs /path/to/repo --prs
```

保留原来的 shell 入口，但 Windows 可直接运行 Node。脚本不 fetch、不删文件或分支。缺会话记录、未知状态、未跟踪文件、locked/prunable 都不会判成可直接删除；输出只供人工审查。
