"""Portable entry point for the existing Claude template."""
import pathlib
import subprocess
ROOT = pathlib.Path(__file__).resolve().parent.parent
subprocess.run(["node", str(ROOT / "build.mjs")], cwd=ROOT, check=True)
