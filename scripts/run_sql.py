"""
Run StressCare SQL files against Supabase Postgres in one command.

Usage (from stress-care-mobile-app):
  python scripts/run_sql.py

Needs env SUPABASE_DB_URL  OR  args:
  python scripts/run_sql.py --password "YOUR_DB_PASSWORD" --region ap-south-1

Get URI from: Supabase → Project Settings → Database → Connection string (URI)
Example:
  postgresql://postgres.PROJECT:PASSWORD@aws-0-REGION.pooler.supabase.com:6543/postgres
"""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

try:
    import psycopg2
except ImportError:
    print("Install: pip install psycopg2-binary")
    sys.exit(1)

ROOT = Path(__file__).resolve().parents[1]
SQL_DIR = ROOT / "supabase"
MIGRATIONS = SQL_DIR / "migrations"
# Prefer CLI-style migrations/ (sorted); fallback to loose SQL files
DEFAULT_FILES = sorted(MIGRATIONS.glob("*.sql")) if MIGRATIONS.is_dir() else [
    SQL_DIR / "ml_feature_windows.sql",
    SQL_DIR / "firmware_releases.sql",
]
REF = "eoumrpsjuqyteqbqzcsv"


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--url", default=os.environ.get("SUPABASE_DB_URL", ""))
    p.add_argument("--password", default=os.environ.get("SUPABASE_DB_PASSWORD", ""))
    p.add_argument("--region", default=os.environ.get("SUPABASE_DB_REGION", "ap-south-1"))
    p.add_argument("--files", nargs="*", default=[str(f) for f in DEFAULT_FILES])
    args = p.parse_args()

    if args.url:
        dsn = args.url
    elif args.password:
        user = f"postgres.{REF}"
        host = f"aws-0-{args.region}.pooler.supabase.com"
        dsn = f"host={host} port=6543 dbname=postgres user={user} password={args.password} sslmode=require"
    else:
        print("Set SUPABASE_DB_URL or pass --password (+ optional --region)")
        print("Copy URI from Supabase → Settings → Database → Connection string")
        return 2

    print("Connecting…")
    conn = psycopg2.connect(dsn, connect_timeout=20)
    conn.autocommit = True
    cur = conn.cursor()
    for path in args.files:
        f = Path(path)
        print(f"RUN {f.name}")
        cur.execute(f.read_text(encoding="utf-8"))
        print(f"OK  {f.name}")
    cur.execute(
        """
        select table_name from information_schema.tables
        where table_schema='public'
          and table_name in ('ml_feature_windows','firmware_releases','profiles')
        order by 1
        """
    )
    print("TABLES", cur.fetchall())
    cur.close()
    conn.close()
    print("DONE")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
