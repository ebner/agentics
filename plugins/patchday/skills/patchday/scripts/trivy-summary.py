#!/usr/bin/env python3
"""Summarize Trivy JSON (stdin): one line per (package, installed, fixed) with its CVE ids.

Exit status: 0 no findings, 1 findings, 2 unreadable input. Used by trivy-scan.sh.
"""
import json
import sys


def main() -> int:
    raw = sys.stdin.read()
    try:
        doc = json.loads(raw)
    except ValueError:
        sys.stderr.write(raw[-2000:])
        return 2
    meta = doc.get("Metadata", {})
    os_info = meta.get("OS") or {}
    created = (meta.get("ImageConfig") or {}).get("created", "")[:10]
    if os_info or created:
        family = os_info.get("Family", "?")
        name = os_info.get("Name", "?")
        print(f"  base: {family} {name}  image created: {created or '?'}")
    found = 0
    for result in doc.get("Results", []):
        vulns = result.get("Vulnerabilities") or []
        if not vulns:
            continue
        rows: dict[tuple[str, str, str], set[str]] = {}
        for v in vulns:
            key = (v["PkgName"], v["InstalledVersion"], v.get("FixedVersion", ""))
            rows.setdefault(key, set()).add(v["Severity"] + ":" + v["VulnerabilityID"])
        print(f"  {result['Target']} [{result.get('Type', '')}]")
        for (pkg, installed, fixed), ids in sorted(rows.items()):
            found += 1
            print(f"    {pkg} {installed} -> {fixed}  {' '.join(sorted(ids))}")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main())
