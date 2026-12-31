"""Preflight for this repository. Run locally before pushing a new export."""
import subprocess
from pathlib import Path

paths = subprocess.check_output(["git", "ls-files", "-z"]).decode().split("\0")
forbidden = (".pem", ".key", ".p12", ".pfx", ".age", ".dump", ".db", ".sqlite", ".sqlite3", ".sql", ".tar", ".tgz", ".gz", ".zip", ".xlsx", ".csv")
for item in filter(None, paths):
    file = Path(item)
    name = file.name.lower()
    dotenv = name == ".env" or name.startswith(".env.") and name != ".env.example"
    if dotenv or name.endswith(forbidden) or "uploads" in item.lower().split("/") or file.is_symlink():
        raise SystemExit("A private file type or link needs review before publication")
    if (b"PRIVATE " + b"KEY-----") in file.read_bytes():
        raise SystemExit("Potential private key in source")
