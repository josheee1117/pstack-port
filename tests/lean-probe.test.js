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

test("probe CLI counts JSX tags and attribute lines and scans only code in JSX interpolations", (t) => {
  const cwd = scratch(t);
  const file = source(cwd, "component.jsx", [
    "export const Card = () => (",
    "  <Panel",
    '    title="return null"',
    "    caption={<strong />}",
    "    read={() => {",
    "      if (ready) return null;",
    "      return value;",
    "    }}",
    "  >",
    "    return null",
    "    <span>return null</span>",
    "    {(() => {",
    "      if (busy) {",
    "        if (status === null) return null;",
    "      }",
    "      return status;",
    "    })()}",
    "  </Panel>",
    ");",
    "export const next = () => <><span /></>;",
  ].join("\n"));
  const methods = scan(cwd, file);
  assert.deepEqual(spans(methods), [["Card", 1, 19], ["next", 20, 20]]);
  assert.equal(methods[0].effective_lines, 16);
  assert.equal(methods[0].max_nesting, 2);
  assert.deepEqual(methods[0].sentinels, ["L6: if (ready) return null;", "L14: if (status === null) return null;"]);
});

test("probe CLI skips line and block comments inside a JSX opening tag", (t) => {
  const cwd = scratch(t);
  const file = source(cwd, "comments.jsx", [
    "export const PanelView = () => <Panel",
    "  // onClose={() => { if (a) return null; }}",
    '  title="panel" /* ignored={() => { if (a) return null; }} */',
    "  live={() => { if (b) return null; }}",
    "/>;",
  ].join("\n"));
  const methods = scan(cwd, file);
  assert.deepEqual(spans(methods), [["PanelView", 1, 5]]);
  assert.deepEqual(methods[0].sentinels, ["L4: live={() => { if (b) return null; }}"]);
  assert.equal(methods[0].effective_lines, 4);
});

test("probe CLI keeps both methods after a JSX tag comment with an apostrophe", (t) => {
  const cwd = scratch(t);
  const file = source(cwd, "apostrophe.tsx", [
    "function show() {",
    "  return <Panel",
    "    // don't close",
    "    read={() => { if (ready) return null; }}",
    "  >it's open</Panel>;",
    "}",
    "function following() { return true; }",
  ].join("\n"));
  const methods = scan(cwd, file);
  assert.deepEqual(spans(methods), [["show", 1, 6], ["following", 7, 7]]);
  assert.deepEqual(methods[0].sentinels, ["L4: read={() => { if (ready) return null; }}"]);
  assert.equal(methods[0].effective_lines, 3);
});

test("probe CLI separates nested JS declarations from the enclosing method metrics", (t) => {
  const cwd = scratch(t);
  const file = source(cwd, "nested.js", [
    "function outer() {",
    "  function inner() {",
    "    if (ready) return null;",
    "    if (outcome == null) use();",
    "    return value;",
    "  }",
    "  const callback = () => {",
    "    if (busy) return null || fallback;",
    "    if (result === null) return fallback;",
    "    return inner();",
    "  };",
    "  return callback();",
    "}",
  ].join("\n"));
  const [outer, inner, callback] = scan(cwd, file);
  assert.equal(outer.effective_lines, 3);
  assert.equal(outer.max_nesting, 0);
  assert.deepEqual(outer.sentinels, []);
  assert.deepEqual([inner.name, callback.name], ["inner", "callback"]);
  assert.deepEqual([inner, callback].map(({ sentinels }) => sentinels), [
    ["L3: if (ready) return null;", "L4: if (outcome == null) use();"],
    ["L9: if (result === null) return fallback;"],
  ]);
});

test("probe CLI keeps generic get and set methods and typed guard bodies", (t) => {
  const cwd = scratch(t);
  const file = source(cwd, "queue.ts", [
    "class Queue {",
    "  get<T>(x: T) { return x; }",
    "  set<T>(x: T) { this.value = x; }",
    "  guard(x: unknown): x is { id: string } {",
    "    if (x) return true;",
    "    return false;",
    "  }",
    "  readonlyList(): readonly { id: string }[] { return []; }",
    "}",
  ].join("\n"));
  const methods = scan(cwd, file);
  assert.deepEqual(spans(methods), [["get", 2, 2], ["set", 3, 3], ["guard", 4, 7], ["readonlyList", 8, 8]]);
  assert.equal(methods[2].max_nesting, 1);
});

test("probe CLI distinguishes a TS non-null assertion before division from prefix negation before regex", (t) => {
  const cwd = scratch(t);
  const file = source(cwd, "divide.ts", [
    "function divide(a: number | undefined, b: number) {",
    "  const r = a! / b; // }}}}",
    "  if (!/}/.test('ok')) return r;",
    "  return null;",
    "}",
    "function following() { return true; }",
  ].join("\n"));
  const methods = scan(cwd, file);
  assert.deepEqual(spans(methods), [["divide", 1, 5], ["following", 6, 6]]);
  assert.deepEqual(methods[0].sentinels, ["L4: return null;"]);
});

test("probe CLI ignores Java class literals and record variables when identifying class bodies", (t) => {
  const cwd = scratch(t);
  const file = source(cwd, "Service.java", [
    "class Service {",
    "  boolean check(Class<?> cls, Object record) {",
    "    if (cls == Service.class && new Task() {",
    "      public boolean literalGhost() { return true; }",
    "    }.ready()) return true;",
    "    if (record != null && new Task() {",
    "      public boolean recordGhost() { return true; }",
    "    }.ready()) return true;",
    "    if (record instanceof Foo && new Task() {",
    "      public boolean instanceGhost() { return true; }",
    "    }.ready()) return true;",
    "    return false;",
    "  }",
    "}",
    "record Actual(int id) { boolean valid() { return id > 0; } }",
  ].join("\n"));
  assert.deepEqual(spans(scan(cwd, file)), [["check", 2, 13], ["valid", 15, 15]]);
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
    "      return",
    "          null;",
    "    }",
    "  }",
    "  private int next() { return 1; }",
    "}",
  ].join("\n"));
  const methods = scan(cwd, file);
  assert.deepEqual(spans(methods), [["run", 2, 21], ["next", 22, 22]]);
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
    "        class Local:",
    "            def method(self): return None",
    "        if result is None:",
    "            use(inner)",
    "    except ValueError:",
    "        return Result(1, None)",
    "    finally:",
    "        finish()",
  ].join("\n"));
  const [outer, inner, method] = scan(cwd, file);
  assert.equal(outer.effective_lines, 9);
  assert.equal(outer.outer_try_lines, 9);
  assert.equal(outer.outer_try_ratio, 1);
  assert.equal(outer.max_nesting, 2);
  assert.deepEqual(outer.sentinels, ["L7: if result is None:", "L10: return Result(1, None)"]);
  assert.deepEqual(inner.sentinels, ["L4: return None"]);
  assert.deepEqual(method.sentinels, ["L6: def method(self): return None"]);
});

test("probe CLI distinguishes Python default arguments from constructor and tuple sentinels", (t) => {
  const cwd = scratch(t);
  const file = source(cwd, "sentinels.py", [
    'def lookup(d): return d.get("k", None)',
    'def iterate(it): return next(it, None)',
    'def attribute(o): return getattr(o, "x", None)',
    'def tuple_result(ok): return ok, None',
    'def constructor_result(ok): return dto.Result(ok, None)',
  ].join("\n"));
  const methods = scan(cwd, file);
  assert.deepEqual(methods.map(({ sentinels }) => sentinels.length), [0, 0, 0, 1, 1]);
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

test("probe CLI scans historical ranges at their committed endpoint and excludes worktree changes", (t) => {
  const { cwd, original } = repository(t);
  git(cwd, "branch", "baseline");
  source(cwd, "sub/pkg/tracked.py", original.replace("return 1", "return 3"));
  source(cwd, "历史文件.py", "def committed_only(): return 4\n");
  git(cwd, "add", ".");
  commit(cwd, "version to scan");
  git(cwd, "branch", "snapshot");
  git(cwd, "switch", "-qc", "diverged", "baseline");
  source(cwd, "baseline-only.py", "def baseline_only(): return 0\n");
  git(cwd, "add", ".");
  commit(cwd, "diverged base");
  source(cwd, "sub/pkg/tracked.py", "def workspace(): return 9\n" + original);
  source(cwd, "untracked.py", "def untracked(): return 8\n");
  const expected = [["existing", 1, 2], ["committed_only", 1, 1]];
  assert.deepEqual(spans(scan(cwd, "--diff", "diverged..snapshot")), expected);
  git(cwd, "rm", "-qf", "sub/pkg/tracked.py");
  assert.deepEqual(spans(scan(cwd, "--diff", "diverged...snapshot")), expected);
  git(cwd, "switch", "-qf", "snapshot");
  assert.deepEqual(spans(scan(cwd, "--diff", "baseline...")), expected);
});

test("probe CLI finds remote base branch candidates without origin/HEAD or local main", (t) => {
  const { cwd, original } = repository(t);
  const base = git(cwd, "rev-parse", "HEAD").trim();
  git(cwd, "branch", "-m", "topic");
  source(cwd, "sub/pkg/tracked.py", original.replace("return 1", "return 3"));
  git(cwd, "add", ".");
  commit(cwd, "topic change");
  git(cwd, "branch", "dev");
  for (const branch of ["main", "master", "dev"]) {
    const remoteRef = `refs/remotes/origin/${branch}`;
    git(cwd, "update-ref", remoteRef, base);
    assert.deepEqual(sources(scan(cwd, "--diff")), ["sub/pkg/tracked.py:existing"], remoteRef);
    git(cwd, "update-ref", "-d", remoteRef);
  }
});

test("probe CLI includes a method when a deletion is anchored at its final surviving line", (t) => {
  const { cwd, original } = repository(t);
  source(cwd, "sub/pkg/tracked.py", original.replace("return 1", "return 1\n    # deleted tail\n    finish()"));
  git(cwd, "add", ".");
  commit(cwd, "add method tail");
  source(cwd, "sub/pkg/tracked.py", original);
  assert.deepEqual(spans(scan(cwd, "--diff", "HEAD")), [["existing", 1, 2]]);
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
