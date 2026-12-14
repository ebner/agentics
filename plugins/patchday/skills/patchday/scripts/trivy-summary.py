#!/usr/bin/env python3
"""Summarize a Trivy JSON report (stdin): one line per (package, installed, fixed) with its CVE ids.

Exit status: 0 no findings, 1 findings, 2 the input is not a Trivy report (unparsable, no
SchemaVersion, a result or vulnerability without its required fields, or a field of the wrong
type). A null optional field counts as absent. Used by trivy-scan.sh; a malformed report must
never read as "clean", and never as "findings" either.
"""
from __future__ import annotations

import json
import sys

REQUIRED_VULN_FIELDS = ("PkgName", "InstalledVersion", "VulnerabilityID", "Severity")


def fail(why: str) -> int:
    print(f"trivy-summary: not a Trivy report: {why}", file=sys.stderr)
    return 2


def main() -> int:
    raw = sys.stdin.read()
    try:
        doc = json.loads(raw)
    except ValueError:
        sys.stderr.write(raw[-2000:])
        return fail("unparsable JSON")
    if not isinstance(doc, dict) or "SchemaVersion" not in doc:
        return fail("no SchemaVersion")
    results = doc.get("Results") or []
    if not isinstance(results, list):
        return fail("Results is not a list")
    meta = doc.get("Metadata") or {}
    os_info = meta.get("OS") or {}
    created = ((meta.get("ImageConfig") or {}).get("created") or "")[:10]
    if os_info or created:
        family = os_info.get("Family", "?")
        name = os_info.get("Name", "?")
        print(f"  base: {family} {name}  image created: {created or '?'}")
    found = 0
    for result in results:
        if not isinstance(result, dict) or "Target" not in result:
            return fail("a result without Target")
        vulns = result.get("Vulnerabilities") or []
        if not isinstance(vulns, list):
            return fail("Vulnerabilities is not a list")
        rows: dict[tuple[str, str, str], set[str]] = {}
        for v in vulns:
            if not isinstance(v, dict) or any(not isinstance(v.get(k), str) for k in REQUIRED_VULN_FIELDS):
                return fail("a vulnerability without " + "/".join(REQUIRED_VULN_FIELDS))
            key = (v["PkgName"], v["InstalledVersion"], v.get("FixedVersion", ""))
            rows.setdefault(key, set()).add(v["Severity"] + ":" + v["VulnerabilityID"])
        if not rows:
            continue
        print(f"  {result['Target']} [{result.get('Type', '')}]")
        for (pkg, installed, fixed), ids in sorted(rows.items()):
            found += 1
            print(f"    {pkg} {installed} -> {fixed}  {' '.join(sorted(ids))}")
    return 1 if found else 0


if __name__ == "__main__":
    try:
        status = main()
    except (AttributeError, KeyError, TypeError) as error:
        status = fail(f"a field of the wrong type ({error})")
    sys.exit(status)
