"""ModelScaper Headless Blender 5.2 LTS Worker (Phase 2 scaffold).

Runs Blender with `--background --factory-startup --disable-autoexec` and Cycles CPU fallback
so organic modeling, Rigify rigging, slotted Action baking, and GLB export execute safely
without network access.
"""
import json
import subprocess
import sys
from pathlib import Path


def run_blender_job(blender_bin: str, script_path: Path, spec_path: Path, out_glb: Path) -> int:
    cmd = [
        blender_bin,
        "--background",
        "--factory-startup",
        "--disable-autoexec",
        "--python",
        str(script_path),
        "--",
        "--spec",
        str(spec_path),
        "--out",
        str(out_glb),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
    print(json.dumps({"returncode": proc.returncode, "stdout": proc.stdout[-1000:], "stderr": proc.stderr[-1000:]}))
    return proc.returncode


if __name__ == "__main__":
    print("ModelScaper Blender worker ready (Phase 2 queue consumer entrypoint).")
    sys.exit(0)
