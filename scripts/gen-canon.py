#!/usr/bin/env python3
"""Generate the canon skeleton: file tree, schema tables, API routes, tests.
Output feeds publications/SYSTEM-REFERENCE.md (completed by hand)."""
import os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def file_tree():
    entries = []
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if d not in (".git", "node_modules", ".next", "coverage")]
        for f in sorted(filenames):
            if f.endswith(".tsbuildinfo") or f == "next-env.d.ts":
                continue
            rel = os.path.relpath(os.path.join(dirpath, f), ROOT)
            entries.append(rel)
    return sorted(entries)

def schema_tables():
    src = open(os.path.join(ROOT, "src/db/schema.ts")).read()
    tables = re.findall(r'export const (\w+) = pgTable\(\s*"(\w+)"', src)
    enums = re.findall(r'export const (\w+) = pgEnum\("(\w+)",\s*\[(.*?)\]', src, re.S)
    return tables, enums

def api_routes():
    routes = []
    api_dir = os.path.join(ROOT, "src/app/api")
    for dirpath, dirnames, filenames in os.walk(api_dir):
        for f in sorted(filenames):
            if f == "route.ts":
                rel = os.path.relpath(dirpath, api_dir)
                src = open(os.path.join(dirpath, f)).read()
                exports = re.findall(r"export (?:async )?function (GET|POST|PUT|PATCH|DELETE)", src)
                consts = re.findall(r"export const (GET|POST|PUT|PATCH|DELETE) =", src)
                methods = sorted(set(exports + consts))
                routes.append(("/api/" + rel.replace(os.sep, "/"), methods))
    return sorted(routes)

def test_files():
    return sorted(f for f in os.listdir(os.path.join(ROOT, "tests")) if f.endswith(".test.ts"))

def count_lines():
    total = 0
    files = 0
    for dirpath, dirnames, filenames in os.walk(os.path.join(ROOT, "src")):
        for f in filenames:
            if f.endswith((".ts", ".tsx")):
                total += sum(1 for _ in open(os.path.join(dirpath, f)))
                files += 1
    return files, total

out = []
out.append("# Greymatter Conductor Console — SYSTEM REFERENCE (canon)")
out.append("")
out.append("> Generated from the real repository by scripts/gen-canon.py. Every publication")
out.append("> MUST agree with this file. If code changes, regenerate and update the canon first.")
out.append("")

files, lines = count_lines()
out.append(f"- Source files: {files} TypeScript files, ~{lines} lines (src/ only)")
out.append("")

tables, enums = schema_tables()
out.append("## Database tables (Drizzle schema)")
out.append("")
for name, table in tables:
    out.append(f"- `{table}` (`{name}`)")
out.append("")
out.append("## Enums")
out.append("")
for name, label, _values in enums:
    out.append(f"- `{label}`")
out.append("")

out.append("## API routes")
out.append("")
for path, methods in api_routes():
    out.append(f"- `{'/'.join(methods)} {path}`")
out.append("")

out.append("## Test files")
out.append("")
for t in test_files():
    out.append(f"- `tests/{t}`")
out.append("")

out.append("## Full file tree")
out.append("")
out.append("```text")
for rel in file_tree():
    out.append(rel)
out.append("```")

print("\n".join(out))
