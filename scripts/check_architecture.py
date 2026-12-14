"""Architecture guard rails for the backend.

1. `backend/shared/src` is infrastructure: it must not import any service's code.
2. A service must not import another service's code (cross-service calls go through HTTP/events).

Seed and migration tools live in shared/ but run outside the services; they are allowed to
read service files from disk, not to import service modules either.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
SERVICES = ("catalog-service", "commerce-service", "identity-store-service", "delivery-service")
IMPORT = re.compile(r"""(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"]([^'"]+)['"]""")


def owner(path: Path) -> str | None:
    rel = path.relative_to(BACKEND).parts
    return rel[0] if rel and rel[0] in SERVICES + ("shared",) else None


def check_imports() -> list[str]:
    errors: list[str] = []
    for folder in ("shared",) + SERVICES:
        for file in (BACKEND / folder / "src").rglob("*.ts"):
            source = owner(file)
            for target in IMPORT.findall(file.read_text(encoding="utf-8")):
                if not target.startswith("."):
                    continue
                resolved = (file.parent / target).resolve()
                try:
                    dest = owner(resolved)
                except ValueError:
                    continue
                if dest in SERVICES and dest != source:
                    errors.append(f"{file.relative_to(ROOT)} imports {dest} ({target})")
    return errors


def main() -> int:
    errors = check_imports()
    for error in errors:
        print("BOUNDARY:", error)
    if errors:
        print(f"{len(errors)} architecture violation(s)")
        return 1
    print("Architecture checks passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
