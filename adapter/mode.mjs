/**
 * The pstack mode's words, shared by every host that keeps the mode: the Pi
 * extension (extensions/pstack.js) and the Codex hook (tools/codex-mode-hook.mjs).
 * A host passes only what differs between hosts: the entry skill's path, the
 * tool that shows the plan, and how the user types the off command.
 *
 * This file reads nothing at import, so a hook can load it on every prompt.
 */

// Words that turn the mode off after the mode command.
export const OFF_WORDS = ["off", "disable", "stop", "exit"];
export const isOffWord = (word) => OFF_WORDS.includes(String(word).toLowerCase());

/**
 * The mode reminder. Upstream's own reminder, with the entry skill's path. The
 * skill body is not re-sent: the model reads it once, when a task needs it.
 */
export const modeText = ({ entrySkill, planTool, offCommand }) => [
  "pstack mode is on for this session.",
  "",
  `On a new task, if a playbook matches or the work needs rigor, apply the mode's skill, ${entrySkill}. Read it if its text is missing from your current context, including after compaction. Reuse it while present. On a casual turn, or when the user opts out, work normally.`,
  "",
  `While you follow a playbook, the user watches its steps through ${planTool}. Call it again each time a step finishes, before you start the next one.`,
  "",
  `Use \`${offCommand}\` to turn the persistent mode off.`,
].join("\n");
