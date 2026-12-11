#!/usr/bin/env python3
"""Repository checks that neither harness's plugin validator makes.

1. A plugin agent kept in two manifests (agents/ in Antigravity's schema and
   claude-code/agents/ in Claude Code's) must have the same body in both: only
   the frontmatter, where the tool names differ, may differ.
2. No SKILL.md body (the text after the frontmatter) may exceed 24,000 bytes:
   Antigravity loads only that much. `agy plugin validate` warns about this,
   but only for skills inside a plugin; the skills under skills/ are installed
   with `npx skills` and no validator sees them.
"""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SKILL_LIMIT = 24000
SKIP = {"node_modules", ".git"}


def body(path):
    """Return the text after the YAML frontmatter."""
    text = path.read_bytes()
    if text.startswith(b"---\n"):
        end = text.find(b"\n---\n", 4)
        if end != -1:
            return text[end + 5 :]
    return text


def walk(pattern):
    for p in sorted(ROOT.rglob(pattern)):
        if not SKIP.intersection(p.relative_to(ROOT).parts):
            yield p


errors = []

for cc_agent in walk("claude-code/agents/*.md"):
    plugin = cc_agent.parent.parent.parent
    twin = plugin / "agents" / cc_agent.name
    rel = cc_agent.relative_to(ROOT)
    if not twin.exists():
        errors.append(f"{rel}: no {twin.relative_to(ROOT)} to match")
    elif body(cc_agent) != body(twin):
        errors.append(f"{rel}: body differs from {twin.relative_to(ROOT)}")

for skill in walk("SKILL.md"):
    size = len(body(skill))
    if size > SKILL_LIMIT:
        errors.append(f"{skill.relative_to(ROOT)}: body is {size} bytes, over the {SKILL_LIMIT}-byte limit")

for e in errors:
    print(f"error: {e}")
print("ok" if not errors else f"{len(errors)} error(s)")
sys.exit(1 if errors else 0)
