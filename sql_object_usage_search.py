#!/usr/bin/env python3
"""
sql_object_usage_search.py

Recursively scans a Delphi/C# source tree (project/version subfolders and all)
for references to SQL objects: tables, views, stored procedures, AND
scalar/table-valued functions, e.g.:

    dbo.SP_BUDRepAreaManpowerList     (stored procedure)
    dbo.FN_GetManpowerRate            (function)

Handles:
- Optional schema prefix (dbo., or any other schema) and optional [brackets]
- Word-boundary matching so SP_BUDDPManpower doesn't false-match SP_BUDDPManpowerSave
- Mixed file encodings common in Delphi (cp1251/cp1252) and C# (utf-8/utf-8-sig)
- Delphi (.pas, .dfm, .dpr, .dpk, .inc) and C# (.cs, .designer.cs, .xaml, .resx) files,
  plus .sql if you have embedded scripts
- Skips noisy folders (.git, bin, obj, __history, __recovery, backup)
- Object type (Table / View / StoredProcedure / Function / Unknown) is
  auto-detected from common naming prefixes (sp_/usp_, fn_/ufn_/tvf_, vw_/v_,
  tbl_/tb_), or you can force it explicitly, see objects file format below.

OBJECTS FILE FORMAT
--------------------
One object per line. Type is optional; if omitted it is auto-detected:

    SP_BUDRepAreaManpowerList
    FN_BUDManpowerRate:Function
    VW_BUDManpowerSummary:View
    Tbl_BUDManpower:Table

USAGE
-----
Search for a list of objects passed on the command line:

    python sql_object_usage_search.py --root "S:\\ManasProjectsSource" ^
        --objects SP_BUDRepAreaManpowerList SP_BUDDPManpowerSave SP_BUDDPManpowerImport ^
                  SP_BUDDPManpowerImportJSON SP_BUDRepManpowerExcel FN_BUDManpowerRate

Or from a text file (one object per line, "dbo." prefix optional, type optional):

    python sql_object_usage_search.py --root "S:\\ManasProjectsSource" --objects-file objects.txt

Output:
- Console summary (object -> type -> number of files referencing it)
- CSV report with every matching line: Object, Type, File, Line, Text
"""

import argparse
import csv
import os
import re
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from pathlib import Path

DEFAULT_EXTENSIONS = {
    ".pas", ".dfm", ".dpr", ".dpk", ".inc",    # Delphi
    ".cs", ".designer.cs", ".xaml", ".resx",   # C#
    ".sql",                                     # embedded sql scripts, if any
}

SKIP_DIRS = {".git", "bin", "obj", "__history", "__recovery", "backup", "backups"}

# encodings to try, in order, when reading a source file
ENCODINGS_TO_TRY = ("utf-8-sig", "utf-8", "cp1251", "cp1252", "latin-1")

# common naming-convention prefixes used to auto-detect object type when the
# user hasn't specified one explicitly (longest/most-specific prefixes first)
TYPE_PREFIXES = [
    ("usp_", "StoredProcedure"),
    ("sp_", "StoredProcedure"),
    ("ufn_", "Function"),
    ("tvf_", "Function"),
    ("fn_", "Function"),
    ("vw_", "View"),
    ("v_", "View"),
    ("tbl_", "Table"),
    ("tb_", "Table"),
]


@dataclass
class Match:
    object_name: str
    object_type: str
    file_path: str
    line_number: int
    line_text: str


def detect_object_type(bare_name: str) -> str:
    lname = bare_name.lower()
    for prefix, obj_type in TYPE_PREFIXES:
        if lname.startswith(prefix):
            return obj_type
    return "Unknown"


def parse_object_spec(raw: str):
    """
    Parse one line/entry from the objects list.
    Accepts:
        Name
        Name:Type
        Name,Type
    Returns (name, type).
    """
    raw = raw.strip()
    for sep in (":", ","):
        if sep in raw:
            name, _, forced_type = raw.partition(sep)
            return name.strip(), forced_type.strip()
    return raw, None


def build_patterns(objects):
    """
    Build one compiled regex + resolved type per object name.
    Matches an optional schema prefix (dbo. or any other schema) and optional
    [bracketed] identifiers, with a word boundary after the name so partial
    matches (e.g. a shorter proc/function name that is a prefix of a longer
    one) are not counted. Works identically for tables, views, stored
    procedures, and functions - only the name matters for matching.
    """
    patterns = {}
    types = {}
    for raw in objects:
        name, forced_type = parse_object_spec(raw)
        if not name:
            continue
        bare = name.split(".")[-1].strip("[]")
        bare_escaped = re.escape(bare)
        pattern = re.compile(
            r"(?:\[?\w+\]?\.)?\[?" + bare_escaped + r"\]?\b",
            re.IGNORECASE,
        )
        patterns[name] = pattern
        types[name] = forced_type or detect_object_type(bare)
    return patterns, types


def read_text(path: Path):
    for enc in ENCODINGS_TO_TRY:
        try:
            return path.read_text(encoding=enc)
        except (UnicodeDecodeError, UnicodeError):
            continue
        except Exception:
            return None
    return None


def file_extension(fn: str) -> str:
    # special-case "*.designer.cs" so it is matched as a whole extension
    if fn.lower().endswith(".designer.cs"):
        return ".designer.cs"
    return Path(fn).suffix.lower()


def iter_source_files(root: Path, extensions):
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d.lower() not in SKIP_DIRS]
        for fn in filenames:
            if file_extension(fn) in extensions:
                yield Path(dirpath) / fn


def scan_file(path: Path, patterns, types):
    text = read_text(path)
    if text is None:
        return []
    results = []
    lines = text.splitlines()
    for obj_name, pattern in patterns.items():
        obj_type = types.get(obj_name, "Unknown")
        for i, line in enumerate(lines, start=1):
            if pattern.search(line):
                results.append(Match(obj_name, obj_type, str(path), i, line.strip()))
    return results


def main():
    parser = argparse.ArgumentParser(
        description="Search a Delphi/C# source tree for SQL object usage (tables, views, stored procedures)."
    )
    parser.add_argument("--root", default=r"S:\ManasProjectsSource", help="Root source folder to scan")
    parser.add_argument("--objects", nargs="*", default=[], help="SQL object names to search for")
    parser.add_argument("--objects-file", help="Text file with one object name per line")
    parser.add_argument("--ext", nargs="*", default=None,
                         help="File extensions to include (default: Delphi/C# set)")
    parser.add_argument("--csv", default="sql_object_usage.csv", help="Output CSV path")
    parser.add_argument("--workers", type=int, default=8, help="Parallel worker threads")
    args = parser.parse_args()

    objects = list(args.objects)
    if args.objects_file:
        with open(args.objects_file, encoding="utf-8") as f:
            objects += [line.strip() for line in f if line.strip() and not line.strip().startswith("#")]

    if not objects:
        print("No objects given. Use --objects NAME1 NAME2 ... or --objects-file file.txt")
        sys.exit(1)

    if args.ext:
        extensions = {e.lower() if e.startswith(".") else "." + e.lower() for e in args.ext}
    else:
        extensions = DEFAULT_EXTENSIONS

    root = Path(args.root)
    if not root.exists():
        print(f"Root path does not exist: {root}")
        sys.exit(1)

    patterns, types = build_patterns(objects)

    print(f"Scanning: {root}")
    print(f"Objects ({len(patterns)}):")
    for name in patterns:
        print(f"  {name}  [{types[name]}]")
    print(f"Extensions: {sorted(extensions)}")

    files = list(iter_source_files(root, extensions))
    print(f"Found {len(files)} candidate files.")

    all_matches = []
    with ThreadPoolExecutor(max_workers=args.workers) as executor:
        futures = {executor.submit(scan_file, f, patterns, types): f for f in files}
        done = 0
        for fut in as_completed(futures):
            done += 1
            if done % 200 == 0 or done == len(files):
                print(f"  scanned {done}/{len(files)} files...", end="\r")
            try:
                res = fut.result()
                if res:
                    all_matches.extend(res)
            except Exception as e:
                print(f"\nError scanning {futures[fut]}: {e}")

    print(f"\nDone. Found {len(all_matches)} matching lines.")

    with open(args.csv, "w", newline="", encoding="utf-8-sig") as f:
        writer = csv.writer(f)
        writer.writerow(["Object", "Type", "File", "Line", "Text"])
        for m in sorted(all_matches, key=lambda m: (m.object_name, m.file_path, m.line_number)):
            writer.writerow([m.object_name, m.object_type, m.file_path, m.line_number, m.line_text])

    print(f"Results saved to: {args.csv}")

    summary = {}
    for m in all_matches:
        summary.setdefault(m.object_name, set()).add(m.file_path)

    print("\nSummary (object [type] -> number of files referencing it):")
    for name in patterns:
        count = len(summary.get(name, []))
        print(f"  {name} [{types[name]}]: {count} file(s)")


if __name__ == "__main__":
    main()
