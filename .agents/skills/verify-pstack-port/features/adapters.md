# Portable adapters & local skills

The package ships agy and Codex installers, an OpenCode adapter for manual setup, and local skills under `local-skills/`.

## Sub-features

- Run `tools/install-agy.mjs` and `tools/install-codex.mjs` in temporary host directories. A second install must report that it is up to date. A dry run must report zero pending writes.
- Read the installed `pstack-lean/SKILL.md` and run `scripts/lean-probe.py --self-test` through each host's filesystem path. Check the agy skill-directory link and the Codex `scripts` link.

## How to get to it (user POV)

Run `node tools/install-agy.mjs` or `node tools/install-codex.mjs` as described in `docs/install.md`. For OpenCode, follow `adapter/opencode.md`. In Pi, invoke `/skill:pstack-lean`.

## Driving it with tmux

```bash
.agents/skills/verify-pstack-port/scripts/drive.sh drive adapters
```

Saves the full isolated installer and probe test transcript to `<run>/evidence/adapters.txt`. `drive skill-load` also drives `/skill:pstack-lean` live inside the Pi TUI (`skill-lean-menu.txt`, `skill-lean-run.txt`).

## Gotchas

- The check covers installer commands and generated files under `<run>/project`. Host login, interactive skill invocation, and drift in a user's real host directories require separate evidence.
