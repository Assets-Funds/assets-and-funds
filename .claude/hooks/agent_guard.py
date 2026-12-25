"""PreToolUse hook that keeps the planner, builder and explorer agents inside their role.

Usage (from the agent frontmatter): python3 .claude/hooks/agent_guard.py {planner|builder|explorer}

It stops mistakes, not a determined attacker: the builder needs a general shell, so its Bash
checks cover the usual ways to read a file or reach the database, not every possible one.
"""

import json
import os
import re
import shlex
import sys
from pathlib import Path

ROOT = Path(
    os.environ.get("CLAUDE_PROJECT_DIR") or Path(__file__).resolve().parents[2]
).resolve()
SCRIPTS = ROOT / ".claude" / "scripts"
INDEXES = {"CODEBASE.md", "DOCUMENTS.md"}
MAX_LINES = 300
MAX_BYTES = 40_000
DOCUMENT = re.compile(r"\.(pdf|docx?|pptx?|xls[xm]?|csv|tsv|dump|enc)$", re.IGNORECASE)
SECRET = re.compile(r"(^|/)\.env(?!\.template)(\.|$)|(^|/)secrets(/|$)|\.pem$")

ASK_EXPLORER = (
    "Only the explorer agent reads this. State what you need so it is delegated to it."
)
READERS = {
    "awk",
    "bat",
    "cat",
    "grep",
    "head",
    "jq",
    "less",
    "more",
    "nl",
    "rg",
    "sed",
    "strings",
}
READERS |= {"tail"}
DATABASE = re.compile(
    r"(?:^|[;&|\n(])\s*(?:\w+=\S*\s+)*"
    r"(?:\S*/)?(?:psql|pgcli|pg_dump|db_query\.sh|docker[ -]compose\b.*\bexec\b.*\bdb\b"
    r"|docker\s+exec\b.*\bpsql\b)(?=\s|$)"
)

EXPLORER_COMMANDS = {
    "cat",
    "cut",
    "file",
    "find",
    "grep",
    "head",
    "jq",
    "ls",
    "rg",
    "tail",
    "wc",
}
EXPLORER_GIT = {"blame", "diff", "grep", "log", "ls-files", "show", "status"}
# Options of the allowed commands that write files, run programs or read ignored files.
UNSAFE_OPTIONS = {
    "find": re.compile(r"^-(exec|ok|delete|fprint|fls)"),
    "git": re.compile(r"^(-O|--op|--ou|--ext)"),
    "grep": re.compile(r"^(-[a-zA-Z]*[rR]|--recursive|--dereference-recursive)"),
    "rg": re.compile(r"^(--pre|--hostname-bin|--no-ignore|--unrestricted|-u+$)"),
}


def is_large(path: Path) -> bool:
    """Tell whether a file is over the limits; the generated indexes never are."""
    if path.name in INDEXES or not path.is_file():
        return False
    if path.stat().st_size > MAX_BYTES:
        return True
    with path.open("rb") as file:
        return sum(1 for _ in file) > MAX_LINES


def is_reserved(path: Path) -> bool:
    """Tell whether a file is a document or belongs to the user's private data."""
    return bool(DOCUMENT.search(path.name)) or path.is_relative_to(ROOT / "data")


def check_read(role: str, path: Path, limit: int | None) -> str | None:
    """Return why this read is not allowed, if so."""
    if SECRET.search(str(path)):
        return "Credentials are never read."
    if role == "explorer":
        return None
    if is_reserved(path):
        return ASK_EXPLORER
    if is_large(path):
        if role == "builder" and limit and limit <= MAX_LINES:
            return None
        hint = f" To edit it, read only the lines you change (offset, limit <= {MAX_LINES})."
        return f"{path.name} is a large file. {ASK_EXPLORER}{hint if role == 'builder' else ''}"
    return None


def check_builder_bash(command: str, cwd: Path) -> str | None:
    """Return why the builder may not run this command, if so."""
    if DATABASE.search(command):
        return f"The builder does not query the database. {ASK_EXPLORER}"
    for segment in re.split(r"[;&|\n]+", command):
        words = segment.split()
        if not words or Path(words[0]).name not in READERS:
            continue
        for word in words[1:]:
            path = (cwd / word.strip("\"'")).resolve()
            if not path.exists():
                continue
            if SECRET.search(str(path)):
                return "Credentials are never read."
            # Searches and slices of a large source file are fine; dumping it is not.
            dumps = Path(words[0]).name in {
                "bat",
                "cat",
                "less",
                "more",
                "nl",
                "strings",
            }
            if is_reserved(path) or (dumps and is_large(path)):
                return f"{word}: {ASK_EXPLORER}"
    return None


def check_explorer_segment(words: list[str], cwd: Path) -> str | None:
    """Return why the explorer may not run one simple command, if so."""
    name, args = words[0], words[1:]
    if (cwd / name).resolve() == SCRIPTS / "db_query.sh":
        return None
    if (
        name == "python3"
        and args
        and (cwd / args[0]).resolve() == SCRIPTS / "codebase_map.py"
    ):
        return None
    extracts = words[:3] == ["uv", "run", "--script"] and len(words) > 3
    if extracts and (cwd / words[3]).resolve() == SCRIPTS / "extract_document.py":
        secret = any(SECRET.search(w) for w in words[4:])
        return "Credentials are never read." if secret else None
    if name == "git" and args and args[0] not in EXPLORER_GIT:
        return f"The explorer only runs git {', '.join(sorted(EXPLORER_GIT))}."
    if name != "git" and name not in EXPLORER_COMMANDS:
        return (
            f"'{name}' is not allowed: the explorer only runs "
            f"{', '.join(sorted(EXPLORER_COMMANDS))}, git and the scripts in .claude/scripts/."
        )
    if any(SECRET.search(w) for w in args):
        return "Credentials are never read."
    unsafe = UNSAFE_OPTIONS.get(name)
    if unsafe and (bad := next((w for w in args if unsafe.search(w)), None)):
        return f"Option {bad} of {name} is not allowed; to search recursively, use rg."
    return None


def check_explorer_bash(command: str, cwd: Path) -> str | None:
    """Return why the explorer may not run this command, if so."""
    if "`" in command or "$(" in command:
        return "Command substitution is not allowed for the explorer."
    command = re.sub(r"\s2>\s*(/dev/null|&1)", " ", command.strip())
    lexer = shlex.shlex(command, posix=True, punctuation_chars="();<>|&\n")
    lexer.whitespace = " \t"
    lexer.whitespace_split = True
    lexer.commenters = ""
    segment: list[str] = []
    try:
        tokens = list(lexer)
    except ValueError:
        return "The command has unbalanced quotes."
    for token in [*tokens, ";"]:
        if token and set(token) <= set("();<>|&\n"):
            if set(token) & set("()<>") or token == "&":
                return "Redirections, subshells and background jobs are not allowed."
            if segment and (reason := check_explorer_segment(segment, cwd)):
                return reason
            segment = []
        else:
            segment.append(token)
    return None


def check(role: str, payload: dict) -> str | None:
    """Return why the tool call is not allowed for the role, or None to let it follow."""
    tool, data = payload["tool_name"], payload["tool_input"]
    cwd = Path(payload.get("cwd") or ROOT)
    match tool:
        case "Read":
            return check_read(
                role, (cwd / data["file_path"]).resolve(), data.get("limit")
            )
        case "Grep":
            path = (cwd / (data.get("path") or ".")).resolve()
            # A search returns matches, not the file: only documents and secrets are out.
            if SECRET.search(str(path)):
                return "Credentials are never read."
            return ASK_EXPLORER if role != "explorer" and is_reserved(path) else None
        case "Agent" | "Task":
            if data.get("subagent_type") not in {"builder", "explorer"}:
                return "The planner only delegates to builder and explorer."
            if data.get("model"):
                return "Leave model out: each agent defines its own."
        case "Write" | "Edit" if role == "explorer":
            if (cwd / data["file_path"]).resolve() != ROOT / "DOCUMENTS.md":
                return "The explorer only writes DOCUMENTS.md (CODEBASE.md comes from its script)."
        case "Bash":
            run = check_explorer_bash if role == "explorer" else check_builder_bash
            return run(data["command"], cwd)
    return None


if __name__ == "__main__":
    try:
        reason = check(sys.argv[1], json.load(sys.stdin))
    except Exception as error:  # noqa: BLE001 - any other exit code lets the call through
        reason = f"agent_guard failed: {error!r}"
    if reason:
        print(reason, file=sys.stderr)
        sys.exit(2)
