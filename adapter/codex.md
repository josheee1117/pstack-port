# pstack on Codex

The pstack skills were written for Cursor. This install adds them to Codex. Read this map, then `{{adapter}}/overrides.md` before the first skill you use; the overrides are the package rules and they win over a skill's own wording. Use only tools present in your session, and check their schema before calling them. This map grants no permissions.

## Finding files

- The package root is `{{root}}`. Skill bodies write a path as a placeholder: a name in double braces. This file is generated, so each name below already points at this machine's absolute path.

| Placeholder name | Absolute path |
|---|---|
| root | `{{root}}` |
| skills | `{{skills}}` |
| adapter | `{{adapter}}` |
| agentDir | `{{agentDir}}` |

- Codex installs the skills as `pstack-<name>`; the entry skill is `pstack` (`{{skills}}/poteto-mode/SKILL.md`). Only `pstack` stays in Codex's automatic catalog: every other skill has `agents/openai.yaml` with `allow_implicit_invocation: false`, so the user names it with `$pstack-<name>`. When the user names one, find the directory under `{{skills}}` or `{{root}}/local-skills` whose `SKILL.md` frontmatter `name` is that id, read the file, and follow it.
- Codex ignores `disable-model-invocation` in `SKILL.md`, so the installer hides the other skills from the catalog itself. Apply a pstack skill when the user names it or the task clearly matches, not on keyword overlap alone.
- A pstack skill may tell you to create a project skill. Codex discovers project skills in `.agents/skills/<name>/SKILL.md`, so put it there.
- Role model settings live in `{{agentDir}}/pstack-models.md`. Read `{{agentDir}}/pstack-roles.md` when the first is missing. This map only says where the choices are recorded; Codex still owns model selection.

## Mode

- `$pstack` turns on pstack mode for the session and `$pstack off` turns it off; a hook keeps the flag and adds the mode reminder to every prompt while it is on. That reminder is the mode's only signal: without it, `$pstack` applies to the current turn.

## Tools

- `pstack_plan` is a Pi tool. In Codex the todolist is `update_plan`: pass the same short step labels in order, and update it as steps start, finish, or get skipped. Do not write the steps into the reply.
- `AskQuestion`: ask in your reply.
- `/skill:pstack-<name>` is Pi syntax. In Codex, use the skill id `pstack-<name>`, or the path in the table above.
- Cursor's `Task` tool is Codex's `spawn_agent`. Its companions differ by surface (Codex 0.177.4): the interactive session has `send_message`, `followup_task`, `wait_agent`, `interrupt_agent` and `list_agents`; `codex exec` exposes `collaboration.spawn_agent` and `wait`. Use the names in the session's own tool list, call them directly and never from inside `functions.exec`, and read the schema before calling: the brief is one task string. Codex has no separate `readonly` flag; give a read-only child a read-only task. If the session has no such tool, do bounded work yourself and say so, and a step whose product is an independent verdict stops and names the gap.
- `isolation: "worktree"`, and every set of parallel writers: create one worktree per writer with `git worktree add <path> -b pstack/<name> <base>` and give the child `<path>` as its working directory. Remove only worktrees you created, and only after you kept their diff.
- A skill may name a subagent, arena, or another tool Codex does not provide. Do not invent it. `{{adapter}}/overrides.md` decides the rest, and a substitute counts only when it allows one and the tool is actually present.

## Models

- A role line's value is written for Pi as `provider/model` with an optional `:thinking` suffix, such as `magpie/auto/gpt-6.1-sol:high`.
- In Codex, drop the provider segment before the first `/`: that line means model `auto/gpt-6.1-sol` with reasoning effort `high`. Check the id against the session's model list, and pass a model only where the tool or `codex -m` takes one; a role line naming a model is the user's ask.
- When the subagent tool takes neither a model nor a reasoning effort, run the child on the session model and say the model diversity was lost. Independence was not.
