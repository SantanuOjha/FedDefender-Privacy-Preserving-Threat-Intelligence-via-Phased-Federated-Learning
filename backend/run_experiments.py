#!/usr/bin/env python3
"""Measure what federation and privacy cost, against the centralized baseline.

Trains one federated run without privacy and one per epsilon, all on the full
partitions and scored on the same central test split. Writes logs/experiments.json
and prints the README table.

    python backend/run_experiments.py                  # about 35 minutes on 8 cores
    python backend/run_experiments.py --rounds 2 --epsilons 1
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Dict, Optional

ROOT = Path(__file__).resolve().parents[1]
RESULTS = ROOT / "logs" / "experiments.json"
METRICS = ("accuracy", "precision", "recall", "f1")


def run_one(epsilon: Optional[float], rounds: int, port: int, workdir: Path) -> Dict[str, Any]:
    """One federated run in its own process (own Flower port, own RUN state)."""
    name = "federated" if epsilon is None else f"federated, eps={epsilon:g}"
    history = workdir / f"{port}.json"
    cmd = [sys.executable, str(ROOT / "backend" / "run_phase2.py"), "--rounds", str(rounds),
           "--host", f"127.0.0.1:{port}", "--history", str(history), "--model", str(workdir / f"{port}.pth")]
    if epsilon is not None:
        cmd += ["--enable-dp", "--epsilon", str(epsilon)]
    print("start:", name, flush=True)
    with open(workdir / f"{port}.log", "w", encoding="utf-8") as out:
        code = subprocess.run(cmd, stdout=out, stderr=subprocess.STDOUT,
                              env={**os.environ, "PYTHONUTF8": "1"}).returncode
    if code:
        raise RuntimeError(f"{name} failed:\n" + (workdir / f"{port}.log").read_text(encoding="utf-8")[-2000:])
    rows = json.loads(history.read_text())
    last = rows[-1]
    print("done: ", name, last, flush=True)
    return {"name": name, "epsilon": epsilon, "epsilon_spent": last["epsilon_spent"],
            **{m: last["f1_score" if m == "f1" else m] for m in METRICS}, "history": rows}


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--rounds", type=int, default=10)
    p.add_argument("--epsilons", type=float, nargs="*", default=[0.5, 1, 2, 5])
    p.add_argument("--parallel", type=int, default=2, help="runs at once (~2 GB of memory each)")
    a = p.parse_args()

    base = json.loads((ROOT / "logs" / "phase1_summary.json").read_text())["metrics"]
    results = [{"name": "centralized baseline", **{m: round(base[m], 4) for m in METRICS}}]
    with tempfile.TemporaryDirectory() as d, ThreadPoolExecutor(a.parallel) as pool:
        jobs = [pool.submit(run_one, eps, a.rounds, 8110 + i, Path(d))
                for i, eps in enumerate([None, *a.epsilons])]
        results += [j.result() for j in jobs]

    RESULTS.write_text(json.dumps({"rounds": a.rounds, "results": results}, indent=2))
    print("\n| Setup | " + " | ".join(m.capitalize() for m in METRICS) + " |")
    print("|---|" + "---|" * len(METRICS))
    for r in results:
        print(f"| {r['name']} | " + " | ".join(f"{r[m] * 100:.2f}%" for m in METRICS) + " |")


if __name__ == "__main__":
    main()
