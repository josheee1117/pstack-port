#!/usr/bin/env python3
"""Find structural readability hotspots in methods touched by a Git diff."""
import argparse
import ast
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import tokenize
from bisect import bisect_right
from pathlib import Path

BRACE_SUFFIXES = {".java", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"}
SOURCE_SUFFIXES = BRACE_SUFFIXES | {".py"}
PY_FUNCTIONS = (ast.FunctionDef, ast.AsyncFunctionDef)
PY_TRIES = (ast.Try,) + ((ast.TryStar,) if hasattr(ast, "TryStar") else ())
PY_CONTROL = (ast.If, ast.For, ast.AsyncFor, ast.While, ast.With, ast.AsyncWith, ast.Match) + PY_TRIES
OUTCOMES = {"outcome", "status", "result"}


def method_metrics(name, start, end, lines, nesting, outer_try, sentinels):
    return {
        "name": name,
        "start_line": start,
        "end_line": end,
        "effective_lines": len(lines),
        "max_nesting": nesting,
        "outer_try_lines": outer_try,
        "outer_try_ratio": round(outer_try / len(lines), 2) if lines else 0.0,
        "sentinels": sentinels,
    }


def sentinel_at(source, line):
    return f"L{line}: {source[line - 1].strip()[:80]}"


def is_none(node):
    return isinstance(node, ast.Constant) and node.value is None


def python_sentinel(node):
    if isinstance(node, ast.Return):
        value = node.value
        if isinstance(value, ast.Call) and len(value.args) >= 2:
            value = value.args[-1]
        return is_none(value)
    return (isinstance(node, ast.Compare) and isinstance(node.left, ast.Name)
            and node.left.id in OUTCOMES and isinstance(node.ops[0], (ast.Is, ast.Eq))
            and is_none(node.comparators[0]))


def python_facts(nodes, depth=0):
    for node in nodes:
        if isinstance(node, PY_FUNCTIONS + (ast.ClassDef, ast.Lambda)):
            continue
        level = depth + isinstance(node, PY_CONTROL)
        yield node, level
        for child in ast.iter_child_nodes(node):
            # The AST uses a nested If for an elif at the same indentation.
            elif_clause = (isinstance(node, ast.If) and isinstance(child, ast.If)
                           and child.col_offset == node.col_offset)
            yield from python_facts((child,), depth if elif_clause else level)


def python_code_lines(text, tree):
    doc_ranges = {}
    for node in ast.walk(tree):
        if not isinstance(node, PY_FUNCTIONS + (ast.Module, ast.ClassDef)) or ast.get_docstring(node) is None:
            continue
        doc = node.body[0]
        for line in range(doc.lineno, doc.end_lineno + 1):
            start = doc.col_offset if line == doc.lineno else 0
            end = doc.end_col_offset if line == doc.end_lineno else float("inf")
            doc_ranges[line] = (start, end)
    ignored = {tokenize.COMMENT, tokenize.INDENT, tokenize.DEDENT, tokenize.NL,
               tokenize.NEWLINE, tokenize.ENDMARKER}
    lines = set()
    for token in tokenize.generate_tokens(io.StringIO(text).readline):
        if token.type in ignored or token.string == ";":
            continue
        line, column = token.start
        start, end = doc_ranges.get(line, (0, 0))
        if not start <= len(token.line[:column].encode()) < end:
            lines.add(line)
    return lines


def python_methods(text):
    tree = ast.parse(text)
    source = text.split("\n")
    code_lines = python_code_lines(text, tree)
    for node in sorted((node for node in ast.walk(tree) if isinstance(node, PY_FUNCTIONS)),
                       key=lambda node: (node.lineno, node.col_offset)):
        body = node.body[1:] if ast.get_docstring(node) is not None else node.body
        lines = code_lines.intersection(range(body[0].lineno, node.end_lineno + 1)) if body else set()
        facts = list(python_facts(body))
        nesting = max((depth for _, depth in facts), default=0)
        sentinels = sorted({item.lineno for item, _ in facts if python_sentinel(item)})
        outer_try = max((sum(item.lineno <= line <= item.end_lineno for line in lines)
                         for item in body if isinstance(item, PY_TRIES)), default=0)
        yield method_metrics(node.name, node.lineno, node.end_lineno, lines, nesting, outer_try,
                             [sentinel_at(source, line) for line in sentinels])


TOKEN = re.compile(r"[\w$]+|===|!==|=>|==|!=|\+\+|--|\?\.|\s+|.")
IDENTIFIER = re.compile(r"[^\W\d]\w*|[$\w]*\$[$\w]*")
AFTER_CONTROL_HEADER = object()
AFTER_BLOCK = object()
REGEX_PREFIX = {"", "(", "[", "{", "=", ",", ":", ";", "?", "=>", "return", "throw",
                "yield", "case", "typeof", "void", "delete", "in", "of", "else", "do",
                "await", "new", "instanceof", "==", "===", "!=", "!==", AFTER_CONTROL_HEADER, AFTER_BLOCK}
REGEX_PREFIX.update("!~&|+-*/%^<>")
CONDITIONS = {"if", "for", "while", "switch", "catch", "with", "synchronized"}
CONTROL_WORDS = CONDITIONS | {"try", "else", "finally", "do"}
STATEMENT_BLOCK = {"", ";", ")", "else", "try", "finally", "do", AFTER_CONTROL_HEADER, AFTER_BLOCK}


def quoted_end(text, start, marker):
    position = start + len(marker)
    in_class = False
    while position < len(text):
        char = text[position]
        if char == "\\":
            position += 2
            continue
        if marker == "/" and char in "[]\n":
            if char == "\n":
                return start
            in_class = char == "["
        if not in_class and text.startswith(marker, position):
            return position + len(marker)
        position += 1
    return start if marker == "/" else len(text)


def interpolation_end(text, position, jsx):
    for _, _, position in lex_braces(text, False, jsx, position, interpolation=True):
        pass
    return position


def template_end(text, start, jsx):
    position = start + 1
    while position < len(text):
        if text[position] == "`":
            return position + 1
        if text.startswith("${", position):
            position = interpolation_end(text, position + 2, jsx)
            continue
        position += 2 if text[position] == "\\" else 1
    return len(text)


JSX_TAG = re.compile(r"<(/?)([\w$][\w$.:-]*|(?=>))(?=[\s/<>])")


def jsx_type_end(text, position):
    depth = 0
    for token, _, end in lex_braces(text, False, False, position):
        depth += (token == "<") - (token == ">")
        if not depth:
            return end
    return len(text)


def jsx_tag_end(text, position):
    while position < len(text):
        char = text[position]
        if char == ">":
            return position + 1
        if char == "<":
            position = jsx_type_end(text, position)
        elif char in "\"'":
            position = quoted_end(text, position, char)
        elif char == "{":
            position = interpolation_end(text, position + 1, True)
        else:
            position += 1
    return position


def jsx_end(text, start):
    tags = []
    position = start
    while position < len(text):
        tag = JSX_TAG.match(text, position)
        if tag:
            closing, name = tag.groups()
            end = jsx_tag_end(text, tag.end())
            if closing and (not tags or tags.pop() != name):
                break
            if not closing and not text.startswith("/>", end - 2):
                tags.append(name)
            if not tags and text[end - 1:end] == ">":
                return end
            position = end
        elif not tags or text[position] == "<":
            break
        elif text[position] == "{":
            position = interpolation_end(text, position + 1, True)
        else:
            position += 1
    return start


def literal_end(text, start, java, jsx, previous):
    char = text[start]
    if char in "\"'":
        marker = '"""' if java and text.startswith('"""', start) else char
        return quoted_end(text, start, marker)
    if not java and char == "`":
        return template_end(text, start, jsx)
    if jsx and char == "<" and previous in REGEX_PREFIX:
        return jsx_end(text, start)
    if not java and char == "/" and previous in REGEX_PREFIX:
        end = quoted_end(text, start, "/")
        while end > start and end < len(text) and text[end].isalpha():
            end += 1
        return end
    return start


def comment_end(text, start):
    if text.startswith("//", start) or (start == 0 and text.startswith("#!")):
        end = text.find("\n", start)
        return len(text) if end < 0 else end
    if text.startswith("/*", start):
        end = text.find("*/", start + 2)
        return len(text) if end < 0 else end + 2
    return start


def lex_braces(text, java, jsx, position=0, interpolation=False):
    previous = ""
    parens, braces = [], []
    while position < len(text):
        start = position
        position = comment_end(text, start)
        if position > start:
            continue
        position = literal_end(text, start, java, jsx, previous)
        if position > start:
            previous = '""'
            yield previous, start, position
            continue
        match = TOKEN.match(text, start)
        token = match[0]
        position = match.end()
        if token.isspace():
            continue
        yield token, start, position
        if interpolation and token == "}" and not braces:
            return
        previous = after_token(token, previous, parens, braces)


def after_token(token, previous, parens, braces):
    if token == "(":
        parens.append(previous in CONDITIONS)
    if token == ")" and parens and parens.pop():
        return AFTER_CONTROL_HEADER
    if token == "{":
        braces.append(previous in STATEMENT_BLOCK)
    if token == "}" and braces and braces.pop():
        return AFTER_BLOCK
    return token


def brace_tokens(text, suffix):
    tokens = []
    masked = list(text)
    position = 0
    for token, start, end in lex_braces(text, suffix == ".java", suffix in {".jsx", ".tsx"}):
        if token == '""':
            mask_span(masked, start, end)
        mask_span(masked, position, start)
        tokens.append((token, start))
        position = end
    mask_span(masked, position, len(text))
    return tokens, "".join(masked)


def mask_span(masked, start, end):
    for offset in range(start, end):
        if masked[offset] != "\n":
            masked[offset] = " "


CLOSE = {")": "(", "]": "[", "}": "{"}


def delimiter_pairs(code):
    stack, pairs, parents = [], {}, []
    for index, token in enumerate(code):
        parents.append(stack[-1] if stack else -1)
        if token in CLOSE.values():
            stack.append(index)
        if stack and code[stack[-1]] == CLOSE.get(token):
            opening = stack.pop()
            pairs[opening] = index
            pairs[index] = opening
    return pairs, parents


def skip_type_params(code, pairs, start):
    if code[start] != "<":
        return start
    depth = 1
    index = start + 1
    while index < len(code):
        token = code[index]
        if token == ";" or (token in CLOSE.values() and index not in pairs):
            break
        if token == ">":
            depth -= 1
            if not depth:
                return index + 1
        depth += token == "<"
        index = skip_group(code, pairs, index)
    return start


def skip_group(code, pairs, index):
    return pairs.get(index, index) + 1 if code[index] in CLOSE.values() else index + 1


def after_type(code, pairs, start, stops):
    index = start
    while index < len(code):
        token = code[index]
        if token in stops and (token != "{" or code[index - 1] not in {":", "|", "&", "?", "=>"}):
            break
        if token in {";", "=", "}"}:
            break
        angle_end = skip_type_params(code, pairs, index)
        index = angle_end if angle_end != index else skip_group(code, pairs, index)
    return index


def callable_body(code, pairs, after_parameters):
    index = after_parameters
    if code[index] in {":", "throws"}:
        index = after_type(code, pairs, index + 1, {"{"})
    return index if index in pairs and code[index] == "{" else None


def parameter_end(code, pairs, start):
    index = skip_type_params(code, pairs, start)
    if index in pairs and code[index] == "(":
        return pairs[index] + 1
    return None


def function_body(code, pairs, function):
    index = function + 1 + (code[function + 1] == "*")
    name = code[index] if IDENTIFIER.fullmatch(code[index]) else ""
    after_parameters = parameter_end(code, pairs, index + bool(name))
    return name, callable_body(code, pairs, after_parameters) if after_parameters else None


JS_MODIFIERS = {"async", "private", "public", "protected", "static", "readonly", "get", "set",
                "override", "abstract", "declare", "accessor", "*", "#"}
JAVA_CLASSES = {"class", "interface", "enum", "record"}
NOT_METHODS = CONDITIONS | {"else", "new", "return", "throw", "super", "this"}


def find_class_bodies(code, pairs, java):
    class_words = JAVA_CLASSES if java else {"class"}
    return {body for index, token in enumerate(code[:-1]) if token in class_words
            and code[index + 1] not in {";", ")", "=", ":", ".", "}"}
            if (body := after_type(code, pairs, index + 1, {"{"})) in pairs}


def class_method(code, pairs, start, java):
    index = start
    while not java and code[index] in JS_MODIFIERS and code[index + 1] != "(":
        index += 1
    name = code[index]
    if (java and name in NOT_METHODS) or not IDENTIFIER.fullmatch(name):
        return name, None
    if not java and code[index - 1] == "#":
        name = "#" + name
    after_parameters = parameter_end(code, pairs, index + 1)
    return name, callable_body(code, pairs, after_parameters) if after_parameters else None


def expression_end(code, pairs, lines, start):
    index = start
    while code[index] and code[index] not in {";", ",", "}", "else"}:
        if index > start and lines[index] != lines[index - 1] and code[index] in STATEMENT_STARTS:
            break
        index = skip_group(code, pairs, index)
    return index - 1


STATEMENT_STARTS = CONTROL_WORDS | {"const", "let", "var", "function", "export", "import", "class", "return", "throw"}


def named_binding(code, pairs, lines, index):
    name = code[index + 1]
    start = index + 2
    if code[start] == ":":
        start = after_type(code, pairs, start + 1, {"="})
    if code[start] != "=" or not IDENTIFIER.fullmatch(name):
        return name, None, None
    start += 1
    if code[start] == "async" and code[start + 1] != "=>":
        start += 1
    if code[start] == "function":
        _, body = function_body(code, pairs, start)
        return name, body, pairs[body] if body is not None else None
    arrow = parameter_end(code, pairs, start)
    if arrow is None and IDENTIFIER.fullmatch(code[start]):
        arrow = start + 1
    if arrow is not None and code[arrow] == ":":
        arrow = after_type(code, pairs, arrow + 1, {"=>"})
    if arrow is None or code[arrow] != "=>":
        return name, None, None
    body = arrow + 1
    if not code[body] or (code[body] == "{" and body not in pairs):
        return name, None, None
    end = pairs[body] if code[body] == "{" else expression_end(code, pairs, lines, body)
    return name, body, end


def brace_declarations(code, pairs, parents, lines, java):
    classes = find_class_bodies(code, pairs, java)
    seen = set()
    for index, token in enumerate(code[:-3]):
        parent = parents[index]
        if not java and parent == -1 and token in {"const", "let", "var"}:
            name, body, end = named_binding(code, pairs, lines, index)
        else:
            name, body = brace_method_at(code, pairs, index, parent, classes, java)
            end = pairs[body] if body is not None else None
        if name and body is not None and body not in seen:
            seen.add(body)
            yield name, index, body, end


def brace_method_at(code, pairs, index, parent, classes, java):
    if not java and code[index] == "function" and code[index - 1] not in {"=", "async"}:
        return function_body(code, pairs, index)
    if not java and code[index] == "async" and code[index + 1] == "function" and code[index - 1] != "=":
        return function_body(code, pairs, index + 1)
    if parent in classes:
        return class_method(code, pairs, index, java)
    return "", None


BRACE_SENTINEL = re.compile(r"\breturn\s+null\b(?!\s*[?.!=+*/-])|\b(?:outcome|status|result)\s*={2,3}\s*null\b")


def brace_sentinel_lines(code, pairs, lines, start, end, masked, offsets, line_at):
    sentinels = {line_at(match.start()) for match in BRACE_SENTINEL.finditer(masked, offsets[start], offsets[end])}
    for index in range(start, end):
        if code[index:index + 2] != ["return", "new"]:
            continue
        params = skip_type_params(code, pairs, index + 3)
        close = pairs.get(params, params)
        if code[params] == "(" and code[close - 2:close] == [",", "null"]:
            sentinels.add(lines[index])
    return sorted(sentinels)


def control_body(code, pairs, index):
    token = code[index]
    opening = index + 1
    if token == "for" and code[opening] == "await":
        opening += 1
    if token == "catch" and code[opening] == "{":
        return opening
    if token in CONDITIONS and code[opening] != "(":
        return index
    if token in CONDITIONS or (token == "try" and code[opening] == "("):
        return skip_group(code, pairs, opening)
    return opening


def control_end(code, pairs, lines, opening):
    # Unbraced branches can start with another control statement.
    while code[opening] in CONDITIONS:
        nested_body = control_body(code, pairs, opening)
        if nested_body == opening:
            break
        opening = nested_body
    if code[opening] == "{" and opening in pairs:
        return pairs[opening]
    return expression_end(code, pairs, lines, opening)


def control_ranges(code, pairs, lines, start, end):
    for index in range(start, end):
        token = code[index]
        if token not in CONTROL_WORDS or code[index - 1] in {".", "?."}:
            continue
        opening = control_body(code, pairs, index)
        if opening == index or (token == "else" and code[opening] == "if"):
            continue
        closing = control_end(code, pairs, lines, opening)
        if opening <= closing <= end:
            yield index, opening, closing


def max_brace_nesting(ranges):
    ends = []
    maximum = 0
    for _, opening, closing in ranges:
        while ends and ends[-1] < opening:
            ends.pop()
        ends.append(closing)
        maximum = max(maximum, len(ends))
    return maximum


def outer_try_lines(code, parents, lines, ranges, body, effective):
    sizes = []
    blocks = {start: close for start, _, close in ranges}
    for start, _, close in ranges:
        if code[start] != "try" or parents[start] != body:
            continue
        while close + 1 in blocks and code[close + 1] in {"catch", "finally"}:
            close = blocks[close + 1]
        sizes.append(sum(lines[start] <= line <= lines[close] for line in effective))
    return max(sizes, default=0)


def brace_metrics(code, pairs, parents, lines, declaration):
    _, _, body, end = declaration
    if code[body] != "{":
        return set(lines[body:end + 1]), 0, 0
    effective = {lines[i] for i in range(body + 1, end) if code[i] not in {"}", ";"}}
    ranges = list(control_ranges(code, pairs, lines, body + 1, end))
    nesting = max_brace_nesting(ranges)
    return effective, nesting, outer_try_lines(code, parents, lines, ranges, body, effective)


def brace_methods(text, suffix):
    tokens, masked = brace_tokens(text, suffix)
    line_offsets = [match.start() for match in re.finditer("\n", text)]
    source = text.split("\n")
    code = [token for token, _ in tokens] + [""] * 3
    offsets = [offset for _, offset in tokens] + [len(text)] * 3
    line_at = lambda offset: bisect_right(line_offsets, offset) + 1
    lines = [line_at(offset) for offset in offsets]
    pairs, parents = delimiter_pairs(code)
    for declaration in brace_declarations(code, pairs, parents, lines, suffix == ".java"):
        name, start, body, end = declaration
        effective, nesting, outer_try = brace_metrics(code, pairs, parents, lines, declaration)
        block = code[body] == "{"
        sentinels = brace_sentinel_lines(code, pairs, lines, body + block, end if block else end + 1,
                                         masked, offsets, line_at)
        yield method_metrics(name, lines[start], lines[end], effective, nesting, outer_try,
                             [sentinel_at(source, line) for line in sentinels])


HUNK = re.compile(rb"^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@", re.MULTILINE)
TEST_SOURCE = re.compile(r"(?:Test|Tests|\.test|\.spec)\.")


def git(cwd, *args, required=True):
    result = subprocess.run(["git", *args], cwd=cwd, capture_output=True)
    if result.returncode and required:
        message = result.stderr.decode(errors="replace").strip().splitlines()
        raise ValueError(message[0] if message else f"git {args[0]} exited {result.returncode}")
    return result.stdout if not result.returncode else b""


def diff_base(root):
    for branch in ("origin/HEAD", "main", "master", "dev"):
        base = git(root, "merge-base", branch, "HEAD", required=False).strip()
        if base:
            return base.decode()
    head = git(root, "rev-parse", "--verify", "HEAD", required=False).strip()
    if head:
        return head.decode()
    return git(root, "hash-object", "-t", "tree", os.devnull).strip().decode()


def source_paths(output):
    for entry in output.rstrip(b"\0").split(b"\0"):
        path = Path(os.fsdecode(entry))
        if path.suffix in SOURCE_SUFFIXES and not TEST_SOURCE.search(path.name):
            yield path


def collect_diff_ranges(root, target):
    if target.startswith("-"):
        raise ValueError("Git diff target must be a ref or range")
    # Git compares the ref with the working tree, including changes already in the index.
    diff = ("--literal-pathspecs", "diff", "--no-color", "--no-ext-diff", "--no-textconv", "--no-renames", "--no-relative")
    paths = source_paths(git(root, *diff, "--name-only", "-z", "--diff-filter=ACMRT", target, "--"))
    touched = {path: diff_hunks(git(root, *diff, "--unified=0", "--inter-hunk-context=0", target, "--", str(path)))
               for path in paths}
    untracked = git(root, "ls-files", "--others", "--exclude-standard", "-z")
    touched.update(dict.fromkeys(source_paths(untracked)))
    return dict(sorted(touched.items()))


def diff_hunks(patch):
    return [(int(start), int(count or b"1")) for start, count in HUNK.findall(patch)]


def method_touched(method, hunks):
    start, end = method["start_line"], method["end_line"]
    return any(start <= line + count - 1 and end >= line if count else start <= line < end
               for line, count in hunks)


def thresholds(method, max_lines, max_nesting, max_outer_try):
    flags = []
    effective, nesting = method["effective_lines"], method["max_nesting"]
    ratio = method["outer_try_ratio"]
    if effective > max_lines:
        flags.append(f"effective_lines={effective}>{max_lines}")
    if nesting > max_nesting:
        flags.append(f"max_nesting={nesting}>{max_nesting}")
    if effective >= 12 and ratio >= max_outer_try:
        flags.append(f"outer_try={ratio:.0%}>={max_outer_try:.0%}")
    if method["sentinels"]:
        flags.append(f"null_sentinel({len(method['sentinels'])})")
    return flags


def scan(root, paths, args):
    for path, hunks in paths.items():
        if hunks == [] or path.suffix not in SOURCE_SUFFIXES or not (root / path).is_file():
            continue
        raw = (root / path).read_bytes()
        if b"\0" in raw:
            continue
        text = raw.decode("utf-8", errors="replace").replace("\r\n", "\n").replace("\r", "\n")
        methods = python_methods(text) if path.suffix == ".py" else brace_methods(text, path.suffix)
        try:
            yield from scoped_methods(path, methods, hunks, args)
        except SyntaxError as error:
            raise ValueError(f"{path}:{error.lineno}: {error.msg}") from error


def scoped_methods(path, methods, hunks, args):
    for method in methods:
        if hunks is None or method_touched(method, hunks):
            method["flags"] = thresholds(method, args.max_lines, args.max_nesting, args.max_outer_try)
            method["file"] = str(path)
            yield method


def run_self_test():
    clean = """class SyncService {
    Result sync(Command cmd) {
        if (cmd.single()) {
            return syncSingle(cmd.id());
        }
        return scanAll(cmd);
    }
    Result syncSingle(String id) { return Result.ok(id); }
}
"""
    flat = """class FlatSyncService {
    WriteAttempt syncAll(List<Item> items) {
        try {
            int ok = 0;
            for (Item item : items) {
                if (item != null) {
                    for (String tag : item.tags()) {
                        if (!tag.isEmpty()) {
                            ok++;
                        }
                    }
                }
            }
""" + "".join(f"            int l{i:02} = {i};\n" for i in range(24)) + """            return new WriteAttempt(ok, null);
        } catch (Exception e) {
            return new WriteAttempt(0, null);
        }
    }
}
"""
    with tempfile.TemporaryDirectory(prefix="lean-probe-test-") as tmp:
        root = Path(tmp)
        (root / "SyncService.java").write_text(clean, encoding="utf-8")
        (root / "FlatSyncService.java").write_text(flat, encoding="utf-8")
        command = [sys.executable, str(Path(__file__).resolve()), "--json"]
        output = subprocess.check_output([*command, "SyncService.java", "FlatSyncService.java"], cwd=root)
    methods = json.loads(output)["methods"]
    assert len(methods) == 3 and all(not method["flags"] for method in methods[:2]), methods
    assert len(methods[2]["flags"]) == 4, methods
    print("lean-probe self-test: ok")


def print_results(methods, as_json):
    flagged = sum(bool(method["flags"]) for method in methods)
    if as_json:
        print(json.dumps({"total_methods": len(methods), "flagged_count": flagged, "methods": methods}, ensure_ascii=False, indent=2))
        return
    print(f"lean-probe: scanned {len(methods)} methods, flagged {flagged}")
    for method in methods:
        mark = "HOTSPOT " + ", ".join(method["flags"]) if method["flags"] else "OK"
        path = Path(method["file"]).name
        print(f"  {path}:{method['start_line']}-{method['end_line']} {method['name']}() | "
              f"eff={method['effective_lines']} nest={method['max_nesting']} "
              f"try={method['outer_try_ratio']:.0%} | {mark}")


def main():
    parser = argparse.ArgumentParser(description="Diff-scoped structural readability probe for pstack-lean")
    parser.add_argument("files", nargs="*")
    parser.add_argument("--diff", nargs="?", const="", help="Scan Git changes from the base branch merge base or an explicit ref")
    parser.add_argument("--max-lines", type=int, default=30)
    parser.add_argument("--max-nesting", type=int, default=3)
    parser.add_argument("--max-outer-try", type=float, default=0.70)
    parser.add_argument("--json", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()

    if args.self_test:
        run_self_test()
        return 0
    root = Path.cwd()
    try:
        if args.diff is not None and not args.files:
            root = Path(os.fsdecode(git(root, "rev-parse", "--show-toplevel").rstrip(b"\n")))
            paths = collect_diff_ranges(root, args.diff or diff_base(root))
        else:
            paths = dict.fromkeys(map(Path, args.files))
        methods = list(scan(root, paths, args))
    except (OSError, ValueError) as error:
        print(f"lean-probe: {error}", file=sys.stderr)
        return 2
    print_results(methods, args.json)
    return 0


if __name__ == "__main__":
    sys.exit(main())
