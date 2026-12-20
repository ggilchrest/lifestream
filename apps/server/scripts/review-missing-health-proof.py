"""Place one reviewed, unmatched tail proof on hold. Default is read-only."""
import argparse
import hashlib
import json
import sqlite3
from pathlib import Path

def require(condition, message):
    if not condition:
        raise ValueError(message)

def inspect(conn, journal, expected):
    raw = journal.read_bytes()
    require(hashlib.sha256(raw).hexdigest() == expected, "Reviewed journal changed")
    safety = json.loads(raw)["sourceSafety"]
    pins = safety["acceptedImports"]
    require(not conn.execute("""SELECT 1 FROM mobile_context_records r WHERE NOT EXISTS
        (SELECT 1 FROM mobile_context_policy_records m WHERE r.principal_id=m.principal_id AND r.source_key=m.source_key) LIMIT 1""").fetchone(), "Stored record is missing its policy history")
    require(conn.execute("SELECT epoch FROM recovery_source_projection WHERE singleton=1").fetchone() == (safety["epoch"],), "Journal projection changed")
    markers = set(conn.execute("SELECT DISTINCT principal_id,source_key FROM mobile_context_policy_records"))
    identities = [(p["principalId"], p["sourceKey"]) for p in pins]
    require(markers == set(identities[:-1]) and identities[-1] not in markers, "Expected exactly one missing tail marker")
    p = pins[-1]
    require(not conn.execute("SELECT 1 FROM mobile_context_records WHERE principal_id=? AND source_key=?", identities[-1]).fetchone(), "Record exists for held key")
    require(not conn.execute("""SELECT 1 FROM mobile_context_deliveries d WHERE d.outcome='accepted' AND NOT EXISTS
        (SELECT 1 FROM mobile_context_records r WHERE r.principal_id=d.principal_id AND r.event_id=d.event_id) LIMIT 1""").fetchone(), "Unaccounted delivery")
    return (p["principalId"],p["sourceKey"],p["firstImportDigest"])

def review(database, journal, expected, apply=False):
    mode = "rw" if apply else "ro"
    conn = sqlite3.connect(database.resolve().as_uri()+"?mode="+mode, uri=True, isolation_level=None)
    try:
        if apply:
            conn.execute("PRAGMA synchronous=FULL")
        conn.execute("BEGIN IMMEDIATE" if apply else "BEGIN")
        pin = inspect(conn, journal, expected)
        if apply:
            conn.execute("""CREATE TABLE IF NOT EXISTS mobile_context_reviewed_missing_import(
                principal_id TEXT NOT NULL, source_key TEXT NOT NULL, proof_digest TEXT NOT NULL,
                PRIMARY KEY(principal_id,source_key))""")
            rows=conn.execute("SELECT principal_id,source_key,proof_digest FROM mobile_context_reviewed_missing_import").fetchall()
            require(not rows or rows==[pin], "Different prior review")
            if not rows:
                conn.execute("INSERT INTO mobile_context_reviewed_missing_import VALUES(?,?,?)",pin)
            inspect(conn, journal, expected)
        conn.commit()
    finally:
        conn.close()

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database",required=True,type=Path)
    parser.add_argument("--journal",required=True,type=Path)
    parser.add_argument("--expected-journal-sha256",required=True)
    parser.add_argument("--apply",action="store_true",help="Apply to a stopped installation after operator approval")
    args=parser.parse_args()
    review(args.database,args.journal,args.expected_journal_sha256,args.apply)
    print("Reviewed tail proof placed on hold." if args.apply else "Read-only review passed. One unmatched tail proof.")
