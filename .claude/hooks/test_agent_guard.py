"""Run with: python3 .claude/hooks/test_agent_guard.py"""

import tempfile
import unittest
from pathlib import Path

import agent_guard


def bash(role: str, command: str) -> str | None:
    return agent_guard.check(
        role, {"tool_name": "Bash", "tool_input": {"command": command}}
    )


def read(role: str, path: str, **extra: int) -> str | None:
    data = {"file_path": path, **extra}
    return agent_guard.check(role, {"tool_name": "Read", "tool_input": data})


class AgentGuardTest(unittest.TestCase):
    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name).resolve()
        for name, lines in {"big.py": 301, "small.py": 3, "CODEBASE.md": 900}.items():
            (root / name).write_text("x\n" * lines)
        (root / "data").mkdir()
        (root / "data" / "a.csv").write_text("x\n")
        original = agent_guard.ROOT, agent_guard.SCRIPTS
        self.addCleanup(
            lambda: vars(agent_guard).update(ROOT=original[0], SCRIPTS=original[1])
        )
        agent_guard.ROOT, agent_guard.SCRIPTS = root, root / ".claude" / "scripts"

    def test_read_large_file_only_explorer(self) -> None:
        self.assertIsNone(read("explorer", "big.py"))
        self.assertIsNotNone(read("planner", "big.py"))
        self.assertIsNotNone(read("planner", "big.py", limit=50))
        self.assertIsNotNone(read("builder", "big.py"))
        self.assertIsNone(read("builder", "big.py", limit=50))

    def test_read_small_file_and_index_allowed(self) -> None:
        for role in ("planner", "builder"):
            self.assertIsNone(read(role, "small.py"))
            self.assertIsNone(read(role, "CODEBASE.md"))

    def test_read_documents_and_secrets(self) -> None:
        for path in ("report.pdf", "data/a.csv"):
            self.assertIsNotNone(read("builder", path, limit=10))
            self.assertIsNone(read("explorer", path))
        for role in ("planner", "builder", "explorer"):
            self.assertIsNotNone(read(role, ".env"))
            self.assertIsNotNone(read(role, "secrets/db_password"))

    def test_builder_bash_database_and_dumps_denied(self) -> None:
        for command in (
            "psql -c 'select 1'",
            "cd backend && PGPASSWORD=x psql",
            "docker compose exec -T db psql -U aaf",
            ".claude/scripts/db_query.sh 'select 1'",
            "cat big.py",
            "head data/a.csv",
        ):
            self.assertIsNotNone(bash("builder", command), command)

    def test_builder_bash_normal_work_allowed(self) -> None:
        for command in (
            "git commit -m 'fix(db): explain why psql isn\"t used'",
            "uv run --project backend pytest -q",
            "sed -n 1,20p big.py",
            "docker compose up -d --wait db",
            "gh pr create --title x --body-file plan.md",
        ):
            self.assertIsNone(bash("builder", command), command)

    def test_explorer_bash_reads_allowed(self) -> None:
        for command in (
            "rg -n 'foo|bar' backend | head -20",
            "git log --oneline -5 2>/dev/null",
            "find . -name '*.py'",
            "python3 .claude/scripts/codebase_map.py backend/src",
            "uv run --script .claude/scripts/extract_document.py data/a.csv --units 1-3",
            ".claude/scripts/db_query.sh \"SELECT a || 'x' FROM t WHERE n > 1\"",
        ):
            self.assertIsNone(bash("explorer", command), command)

    def test_explorer_bash_writes_denied(self) -> None:
        for command in (
            "rm -rf x",
            "ls\nrm x",
            "ls; rm x",
            "ls & rm x",
            "echo $(rm x)",
            "cat a > b",
            "git commit -m x",
            "git diff --output=x",
            "find . -delete",
            "rg --pre sh x",
            "grep -rn password .",
            "cat .env",
            "python3 -c 'print(1)'",
            "docker compose exec db psql",
        ):
            self.assertIsNotNone(bash("explorer", command), command)

    def test_explorer_write_only_documents_index(self) -> None:
        for path, allowed in {"DOCUMENTS.md": True, "small.py": False}.items():
            payload = {"tool_name": "Write", "tool_input": {"file_path": path}}
            payload["cwd"] = str(agent_guard.ROOT)
            self.assertEqual(agent_guard.check("explorer", payload) is None, allowed)

    def test_planner_delegates_only_to_its_agents(self) -> None:
        for data, allowed in (
            ({"subagent_type": "builder"}, True),
            ({"subagent_type": "general-purpose"}, False),
            ({"subagent_type": "explorer", "model": "opus"}, False),
        ):
            for tool in ("Agent", "Task"):
                payload = {"tool_name": tool, "tool_input": data}
                self.assertEqual(agent_guard.check("planner", payload) is None, allowed)


if __name__ == "__main__":
    unittest.main()
