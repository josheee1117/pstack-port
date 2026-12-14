#!/usr/bin/env node
/**
 * Codex UserPromptSubmit hook: the pstack mode for Codex.
 *
 * Codex has no mode concept, so `$pstack` applies to one turn only. This hook
 * keeps a per-session flag: a prompt that mentions `$pstack` turns it on,
 * `$pstack off` turns it off, `$pstack status` reports it. While the flag is on,
 * every prompt gets the mode reminder and the writing rules as additional
 * context. While it is off the hook prints nothing, so a session that never
 * uses pstack pays one process start per prompt and no context.
 *
 * tools/install-codex.mjs registers it in $CODEX_HOME/hooks.json.
 */
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const CODEX_HOME = process.env.CODEX_HOME || join(homedir(), ".codex");
const MODE_DIR = join(CODEX_HOME, "pstack", "mode");
const ADAPTER = join(CODEX_HOME, "pstack", "codex.md");
// A flag untouched this long belongs to a session nobody will resume.
const STALE_MS = 30 * 24 * 3600 * 1000;

// `$pstack` alone, not `$pstack-how`: only the entry skill enters the mode.
// The mention may sit in backticks, brackets or bold, so the left edge is any
// character that cannot continue a name.
const ENTRY = /(?:^|[^\w$-])\$pstack(?![\w-])/;
const COMMAND = /(?:^|[^\w$-])\$pstack\s+(off|disable|stop|exit|status)\b/i;

// Loaded only while the mode is on: the extension reads the adapter files on import.
const modeText = async () => {
  const { ENTRY_SKILL, PROSE_TEXT } = await import("../extensions/pstack.js");
  return [
    "pstack mode is on for this session.",
    "",
    `On a new task, if a playbook matches or the work needs rigor, apply the entry skill \`pstack\` (${ENTRY_SKILL}). Read it if its text is missing from your current context, including after compaction. Reuse it while present. On a casual turn, or when the user opts out, work normally.`,
    `Before the first pstack skill in this session, read ${ADAPTER}; it maps the skills to Codex.`,
    "",
    "While you follow a playbook, keep its steps in update_plan and update it each time a step finishes, before you start the next one.",
    "",
    "The user types `$pstack off` to leave the mode.",
    "",
    "Writing rules:",
    PROSE_TEXT,
  ].join("\n");
};

function readInput() {
  try {
    return JSON.parse(readFileSync(0, "utf8"));
  } catch {
    return {};
  }
}

function prune() {
  let names;
  try { names = readdirSync(MODE_DIR); } catch { return; }
  const now = Date.now();
  for (const name of names) {
    const path = join(MODE_DIR, name);
    try { if (now - statSync(path).mtimeMs > STALE_MS) rmSync(path, { force: true }); } catch { /* raced */ }
  }
}

function say(additionalContext) {
  process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext } })}\n`);
}

async function main() {
  const input = readInput();
  const session = String(input.session_id ?? "");
  const prompt = String(input.prompt ?? "");
  // The session id names a file; anything else would escape the directory.
  if (!/^[\w-]+$/.test(session)) return;
  const flag = join(MODE_DIR, session);
  let on = false;
  try { on = statSync(flag).isFile(); } catch { on = false; }

  const command = prompt.match(COMMAND)?.[1].toLowerCase();
  if (command === "status") {
    say(`pstack mode is ${on ? "on" : "off"} for this session. Tell the user that in one line.`);
    return;
  }
  if (command) {
    if (!on) {
      say("pstack mode was already off for this session. Tell the user that in one line.");
      return;
    }
    rmSync(flag, { force: true });
    say("pstack mode is now off for this session. Work normally; confirm to the user in one line.");
    return;
  }
  if (ENTRY.test(prompt) && !on) {
    mkdirSync(MODE_DIR, { recursive: true });
    prune();
    on = true;
  }
  if (!on) return;
  // Rewriting every turn refreshes the mtime, so an active session never looks stale.
  writeFileSync(flag, "on\n");
  say(await modeText());
}

// A hook failure must not block the prompt; Codex shows stderr to the user.
main().catch((error) => process.stderr.write(`pstack mode hook: ${error.message}\n`));
