#!/usr/bin/env python3
"""Regenerate the CIE 1931 spectral locus in gamut-data.js.

Run with: uv run --with colour-science python scripts/generate_spectral_locus.py
"""

from pathlib import Path
import re

import colour


ROOT = Path(__file__).resolve().parents[1]
DATA_FILE = ROOT / "gamut-data.js"
CMFS = colour.MSDS_CMFS["CIE 1931 2 Degree Standard Observer"]

rows = []
for wavelength in range(380, 781):
    x, y = colour.XYZ_to_xy(CMFS[wavelength])
    rows.append(f"  [{wavelength}, {x:.7f}, {y:.7f}],")

replacement = (
    "// CIE 1931 2-degree standard observer spectral locus (1 nm steps), generated\n"
    "// from colour-science's CIE 1931 2 Degree Standard Observer CMFs.\n"
    "// [wavelength nm, x, y], rounded to 7 decimals for stable plotting.\n"
    "const SPECTRAL_LOCUS = [\n" + "\n".join(rows) + "\n];"
)

source = DATA_FILE.read_text()
pattern = re.compile(
    r"// CIE 1931 2-degree standard observer spectral locus.*?"
    r"^const SPECTRAL_LOCUS = \[\n.*?^\];",
    re.MULTILINE | re.DOTALL,
)
updated, replacements = pattern.subn(replacement, source, count=1)
if replacements != 1:
    raise RuntimeError("Could not find the SPECTRAL_LOCUS block in gamut-data.js")

DATA_FILE.write_text(updated)
print(f"Wrote {len(rows)} spectral locus points to {DATA_FILE}")
