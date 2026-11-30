import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const probe = fileURLToPath(new URL("../local-skills/pstack-lean/scripts/lean-probe.py", import.meta.url));

function scratch(t) {
  const cwd = mkdtempSync(join(tmpdir(), "lean-probe-e2e-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  return cwd;
}

function source(cwd, path, body) {
  const file = join(cwd, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, body);
  return file;
}

function scan(cwd, ...args) {
  const output = execFileSync("python3", [probe, "--json", ...args], { cwd, encoding: "utf8", timeout: 5000 });
  return JSON.parse(output).methods;
}

function spans(methods) {
  return methods.map(({ name, start_line, end_line }) => [name, start_line, end_line]);
}

test("probe CLI ignores comment, string, regex and nested template braces without swallowing later methods", (t) => {
  const cwd = scratch(t);
  const file = source(cwd, "installer.mjs", [
    "function scan(input) {",
    "  // }}}} return null",
    "  /* } return null",
    "     { */",
    '  const s = "{";',
    String.raw`  const re = /\{{1,3/;`,
    "  const tpl = `literal { ${`nested ${ {k: '}'} }`} tail`;",
    "  const result = 12 / 2 / 3;",
    "  if (input) /[{}]/.test(tpl);",
    "  if (input) {} /}/.test(tpl);",
    "  if (result === null) return null;",
    "  return re.test(s + tpl);",
    "}",
    "function second() { if (input) if (ready) return true; return false; }",
  ].join("\n"));
  const methods = scan(cwd, file);
  assert.deepEqual(spans(methods), [["scan", 1, 13], ["second", 14, 14]]);
  assert.equal(methods[0].effective_lines, 8);
  assert.equal(methods[0].sentinels.length, 1);
  assert.match(methods[0].sentinels[0], /^L11:/);
  assert.equal(methods[1].max_nesting, 2);
  const draft = source(cwd, "draft.js", "function kept() {}\nconst draft = `${");
  assert.deepEqual(spans(scan(cwd, draft)), [["kept", 1, 1]]);
});

test("probe CLI recognizes TS class methods and named arrows and function expressions in supported suffixes", (t) => {
  const cwd = scratch(t);
  const file = source(cwd, "view.tsx", [
    "export class Queue<T> {",
    "  constructor(private readonly tasks: T[]) {}",
    "  public static async open<T>(tasks: T[]): Promise<Queue<T>> { return new Queue(tasks); }",
    "  private readonly size(): number { return this.tasks.length; }",
    "  protected get head(): T { return this.tasks[0]; }",
    "  set head(task: T) { this.tasks[0] = task; }",
    "}",
    "export const render = async (x: string): Promise<JSX.Element> => {",
    "  return <Select<Array<string>>><span>Don't read this as code: return null</span>{x}</Select>;",
    "};",
    "const build = <T,>(x: T): {x: T} => { return {x}; };",
    "export const load = function internal(x: string) { return x; };",
    "const wrap = async x => { return x; };",
    "export default function after(): () => {ready: boolean} {",
    "  return () => ({ready: true});",
    "}",
  ].join("\n"));
  const methods = scan(cwd, file);
  assert.equal(methods.find(({ name }) => name === "render").sentinels.length, 0);
  assert.deepEqual(spans(methods), [
    ["constructor", 2, 2], ["open", 3, 3], ["size", 4, 4], ["head", 5, 5],
    ["head", 6, 6], ["render", 8, 10], ["build", 11, 11], ["load", 12, 12],
    ["wrap", 13, 13], ["after", 14, 16],
  ]);
  for (const ext of ["js", "jsx", "mjs", "cjs", "ts"]) {
    const moduleFile = source(cwd, `module.${ext}`, "const task = async () => { return true; };\n");
    assert.deepEqual(spans(scan(cwd, moduleFile)), [["task", 1, 1]], ext);
  }
});

test("probe CLI preserves Java method boundaries and counts braced control flow, outer try and null returns", (t) => {
  const cwd = scratch(t);
  const file = source(cwd, "Worker.java", [
    "class Worker {",
    "  private Result run() {",
    "    try (var resource = open()) {",
    "      // }}}}",
    '      var text = "{";',
    "      if (ready()) {",
    "        for (var item : resource) {",
    "          if (item.active()) {",
    "            use(item);",
    "            use(item);",
    "            use(item);",
    "            use(item);",
    "          }",
    "        }",
    "      }",
    "      return new Result(load(text), null);",
    "    } catch (Exception e) {",
    "      return null;",
    "    }",
    "  }",
    "  private int next() { return 1; }",
    "}",
  ].join("\n"));
  const methods = scan(cwd, file);
  assert.deepEqual(spans(methods), [["run", 2, 20], ["next", 21, 21]]);
  assert.equal(methods[0].max_nesting, 4);
  assert.equal(methods[0].outer_try_ratio, 1);
  assert.deepEqual(methods[0].flags, ["max_nesting=4>3", "outer_try=100%>=70%", "null_sentinel(2)"]);
});

test("probe CLI uses Python function spans and AST control depth, excluding docstrings and comments", (t) => {
  const cwd = scratch(t);
  const file = source(cwd, "worker.py", [
    "class Worker:",
    "    async def run(",
    "        self,",
    "        a,", "        b,", "        c,", "        d,", "        e,", "        f,", "        g,",
    "    ):",
    '        """Indented example:',
    "                    if result is None: return None",
    '        """',
    "        # if result is None: return None",
    '        sql = """',
    "SELECT * FROM items",
    '"""',
    "        if a:",
    "            match b:",
    "                case 1:",
    "                    async for item in c:",
    "                        await use(item,",
    "                                  sql)",
    "        return Result(a, None)",
    "",
    "def second(): return 1",
    "def doc_only():",
    '    ("first "',
    '     "second")',
    "def dispatch(item):",
    "    if item == 1:",
    "        run()",
    "    elif item == 2:",
    "        run()",
    "    elif item == 3:",
    "        if active(): run()",
  ].join("\n"));
  const methods = scan(cwd, file);
  assert.deepEqual(spans(methods), [["run", 2, 25], ["second", 27, 27], ["doc_only", 28, 30], ["dispatch", 31, 37]]);
  assert.equal(methods[0].effective_lines, 8);
  assert.equal(methods[0].max_nesting, 3);
  assert.equal(methods[0].outer_try_lines, 0);
  assert.deepEqual(methods[0].sentinels, ["L25: return Result(a, None)"]);
  assert.equal(methods[1].effective_lines, 1);
  assert.equal(methods[2].effective_lines, 0);
  assert.equal(methods[3].max_nesting, 2);
});

test("probe CLI counts Python outer try and does not attribute nested function sentinels to its caller", (t) => {
  const cwd = scratch(t);
  const file = source(cwd, "tries.py", [
    "def outer():",
    "    try:",
    "        def inner():",
    "            return None",
    "        if result is None:",
    "            use(inner)",
    "    except ValueError:",
    "        return Result(1, None)",
    "    finally:",
    "        finish()",
  ].join("\n"));
  const [outer, inner] = scan(cwd, file);
  assert.equal(outer.outer_try_ratio, 1);
  assert.equal(outer.max_nesting, 2);
  assert.deepEqual(outer.sentinels, ["L5: if result is None:", "L8: return Result(1, None)"]);
  assert.deepEqual(inner.sentinels, ["L4: return None"]);
});

function git(cwd, ...args) {
  return execFileSync("git", ["-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd, encoding: "utf8" });
}

function repository(t) {
  const cwd = scratch(t);
  git(cwd, "init", "-q", "-b", "main");
  const original = "def existing():\n    return 1\n\ndef untouched():\n    return 2\n";
  source(cwd, "sub/pkg/tracked.py", original);
  git(cwd, "add", ".");
  commit(cwd, "base");
  return { cwd, original };
}

function commit(cwd, message) {
  git(cwd, "-c", "user.name=CLI", "-c", "user.email=cli@example.invalid", "commit", "-qm", message);
}

function sources(methods) {
  return methods.map(({ file, name }) => `${file}:${name}`);
}

test("probe CLI combines staged, unstaged and untracked sources and anchors a subdirectory at the Git root", (t) => {
  const { cwd, original } = repository(t);
  git(cwd, "config", "color.ui", "always");
  source(cwd, "sub/pkg/tracked.py", original.replace("return 1", "return 3"));
  source(cwd, "staged λ.py", "def staged(): return 4\n");
  git(cwd, "add", ".");
  source(cwd, "sub/pkg/tracked.py", original.replace("return 1", "return 5"));
  source(cwd, "new file.mjs", "export const fresh = () => { return 6; };\n");
  source(cwd, ".gitignore", "ignored.py\n");
  source(cwd, "ignored.py", "def ignored(): return 7\n");
  const expected = ["new file.mjs:fresh", "staged λ.py:staged", "sub/pkg/tracked.py:existing"];
  assert.deepEqual(sources(scan(cwd, "--diff")), expected);
  assert.deepEqual(sources(scan(join(cwd, "sub/pkg"), "--diff", "HEAD")), expected);
});

test("probe CLI uses the merge base on committed branches and honors an explicit ref", (t) => {
  const { cwd, original } = repository(t);
  git(cwd, "branch", "trunk");
  git(cwd, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/heads/trunk");
  git(cwd, "switch", "-qc", "topic");
  source(cwd, "sub/pkg/tracked.py", original.replace("return 1", "return 3"));
  git(cwd, "add", ".");
  commit(cwd, "topic change");
  // Move local main to HEAD so only origin/HEAD's merge base includes the commit.
  git(cwd, "branch", "-f", "main", "HEAD");
  assert.deepEqual(sources(scan(join(cwd, "sub/pkg"), "--diff")), ["sub/pkg/tracked.py:existing"]);
  assert.deepEqual(sources(scan(cwd, "--diff", "HEAD")), []);
  source(cwd, "later.tsx", "export const later = () => { return 1; };\n");
  assert.deepEqual(sources(scan(cwd, "--diff", "HEAD")), ["later.tsx:later"]);
  assert.deepEqual(sources(scan(cwd, "--diff", "trunk")), ["later.tsx:later", "sub/pkg/tracked.py:existing"]);
});

test("probe CLI handles deletions, binary paths, and non-Git directories without a traceback", (t) => {
  const { cwd, original } = repository(t);
  source(cwd, "sub/pkg/tracked.py", original.replace("    return 1", "    use()\n    return 1"));
  git(cwd, "add", ".");
  commit(cwd, "add a line before return");
  source(cwd, "sub/pkg/tracked.py", original);
  source(cwd, "binary.py", "\0\u0001");
  assert.deepEqual(sources(scan(cwd, "--diff")), ["sub/pkg/tracked.py:existing"]);
  rmSync(join(cwd, "sub/pkg/tracked.py"));
  assert.deepEqual(sources(scan(cwd, "--diff")), []);
  const result = spawnSync("python3", [probe, "--diff"], { cwd: scratch(t), encoding: "utf8" });
  assert.equal(result.status, 2);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^lean-probe: [^\n]*not a Git repository[^\n]*\n$/i);
});
