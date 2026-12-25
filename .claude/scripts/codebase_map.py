"""Write CODEBASE.md: the source tree with sizes, symbols and import dependencies.

Usage: python3 .claude/scripts/codebase_map.py [path ...]

With paths, print only the entries under them instead of writing the file.
"""

import ast
import re
import subprocess
import sys
from collections import defaultdict
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / "CODEBASE.md"
PY_SRC = "backend/src/"
TS_SRC = "frontend/src/"
SOURCE = re.compile(r"^(backend|frontend)/.*\.(py|ts|tsx|mjs)$")
TS_IMPORT = re.compile(r"""(?:from\s+|import\s*\(\s*|import\s+)["']([^"']+)["']""")
TS_SYMBOL = re.compile(
    r"^export\s+(?:default\s+)?(?:async\s+)?"
    r"(?:function|const|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)",
    re.MULTILINE,
)
MAX_SYMBOLS = 12


def list_sources() -> list[str]:
    """Return the tracked and new source files, without the ignored ones."""
    command = ["git", "ls-files", "--cached", "--others", "--exclude-standard"]
    listed = subprocess.run(
        command, cwd=ROOT, capture_output=True, text=True, check=True
    )
    return sorted(
        {
            f
            for f in listed.stdout.splitlines()
            if SOURCE.match(f) and (ROOT / f).is_file()
        }
    )


def resolve_python(module: str, files: set[str]) -> str | None:
    """Return the file that defines a dotted module, if it belongs to the backend."""
    for base in (PY_SRC, "backend/"):
        stem = base + module.replace(".", "/")
        for candidate in (f"{stem}.py", f"{stem}/__init__.py"):
            if candidate in files:
                return candidate
    return None


def read_python(
    path: str, text: str, files: set[str]
) -> tuple[str, list[str], set[str]]:
    """Return the summary, symbols and imported files of a Python module."""
    tree = ast.parse(text)
    summary = (ast.get_docstring(tree) or "").split("\n")[0]
    kinds = (ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)
    symbols = [f"{n.name}:{n.lineno}" for n in tree.body if isinstance(n, kinds)]
    package = PurePosixPath(
        path.removeprefix(PY_SRC).removeprefix("backend/")
    ).parent.parts
    modules: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            modules.update(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom):
            parts = package[: len(package) - node.level + 1] if node.level else ()
            base = ".".join([*parts, *([node.module] if node.module else [])])
            # "from package import module" depends on the module; otherwise on the package.
            for alias in node.names:
                name = f"{base}.{alias.name}"
                modules.add(name if resolve_python(name, files) else base)
    return summary, symbols, {f for m in modules if (f := resolve_python(m, files))}


def resolve_typescript(path: str, target: str, files: set[str]) -> str | None:
    """Return the file behind a relative or "@/" import, if it is in the frontend."""
    if target.startswith("@/"):
        base = PurePosixPath(TS_SRC) / target[2:]
    elif target.startswith("."):
        base = PurePosixPath(path).parent
        for part in PurePosixPath(target).parts:
            base = base.parent if part == ".." else base / part
    else:
        return None
    suffixes = ("", ".ts", ".tsx", ".mjs", "/index.ts", "/index.tsx")
    return next((f"{base}{s}" for s in suffixes if f"{base}{s}" in files), None)


def read_typescript(
    path: str, text: str, files: set[str]
) -> tuple[str, list[str], set[str]]:
    """Return the summary, exports and imported files of a TypeScript module."""
    comment = re.match(r"""(?:["']use \w+["'];?\s*)?/\*\*?\s*\*?\s*([^\n*]+)""", text)
    symbols = [
        f"{m[1]}:{text.count(chr(10), 0, m.start()) + 1}"
        for m in TS_SYMBOL.finditer(text)
    ]
    targets = (resolve_typescript(path, t, files) for t in TS_IMPORT.findall(text))
    return comment[1].strip() if comment else "", symbols, {t for t in targets if t}


def shorten(path: str) -> str:
    """Drop the source root so the dependency lists stay readable."""
    return path.removeprefix(PY_SRC + "assets_and_funds/").removeprefix(TS_SRC)


def build_map(scopes: list[str]) -> str:
    """Return the Markdown tree for the files under the scopes, or for all of them."""
    paths = list_sources()
    files = set(paths)
    entries: dict[str, tuple[int, str, list[str], set[str]]] = {}
    users: defaultdict[str, set[str]] = defaultdict(set)
    for path in paths:
        text = (ROOT / path).read_text(encoding="utf-8")
        reader = read_python if path.endswith(".py") else read_typescript
        try:
            summary, symbols, uses = reader(path, text, files)
        except SyntaxError as error:
            summary, symbols, uses = f"(does not parse: line {error.lineno})", [], set()
        uses.discard(path)
        entries[path] = (len(text.splitlines()), summary, symbols, uses)
        for used in uses:
            users[used].add(path)

    lines = [
        "# CODEBASE",
        "",
        "Generated by `.claude/scripts/codebase_map.py`; do not edit.",
        "`(N)` lines of the file · `name:line` symbols · `→` imports · `←` imported by.",
        f"Paths after the arrows are relative to `{PY_SRC}assets_and_funds/` or `{TS_SRC}`.",
    ]
    shown: tuple[str, ...] = ()
    for path in paths:
        if scopes and not any(path == s or path.startswith(s + "/") for s in scopes):
            continue
        folders = PurePosixPath(path).parts[:-1]
        common = 0
        while (
            common < min(len(shown), len(folders)) and shown[common] == folders[common]
        ):
            common += 1
        if not common:
            lines.append("")
        for depth in range(common, len(folders)):
            lines.append(f"{'  ' * depth}- **{folders[depth]}/**")
        shown = folders
        size, summary, symbols, uses = entries[path]
        line = f"{'  ' * len(folders)}- `{PurePosixPath(path).name}` ({size})"
        if summary:
            line += f" {summary}"
        if symbols:
            extra = (
                f" +{len(symbols) - MAX_SYMBOLS}" if len(symbols) > MAX_SYMBOLS else ""
            )
            line += f" · {', '.join(symbols[:MAX_SYMBOLS])}{extra}"
        if uses:
            line += f" → {', '.join(map(shorten, sorted(uses)))}"
        if users[path]:
            line += f" ← {', '.join(map(shorten, sorted(users[path])))}"
        lines.append(line)
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    selected = [s.removeprefix("./").rstrip("/") for s in sys.argv[1:]]
    if selected:
        print(build_map(selected), end="")
    else:
        OUTPUT.write_text(build_map([]), encoding="utf-8")
        print(f"Wrote {OUTPUT.relative_to(ROOT)}")
