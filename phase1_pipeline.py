#!/usr/bin/env python3
"""FedDefender - Phase 1 pipeline (real CICIDS2017).

Auto-detects the dataset, cleans & scales it, builds non-IID client partitions
for Phase 2, trains the centralized binary-NIDS baseline, and writes all
artifacts into the project's existing folders.

Run:
    python phase1_pipeline.py
    python phase1_pipeline.py --data data/raw/cicids2017_combined.csv --epochs 15

Artifacts:
    data/processed/scaler.pkl            fitted StandardScaler (joblib)
    data/processed/feature_names.json    column order the scaler/model expect
    data/processed/clients/client_N.pt   non-IID client tensors (X, y_binary, y_multi)
    data/processed/test.pt               central test split: no row occurs in any client
    models/centralized_baseline.pth      trained baseline weights
    logs/phase1_summary.json             metrics = Phase 2 target upper bound
"""
from __future__ import annotations

import argparse
import json
import logging
import sys
from dataclasses import dataclass
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import torch
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from backend.ml.model import CentralizedNIDS  # noqa: E402
from backend.ml.train import evaluate, train_model  # noqa: E402

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%H:%M:%S",
)
log = logging.getLogger("phase1")

SEED = 42
# Non-numeric identifiers that leak the label. Absent from the ISCX
# "MachineLearningCVE" CSVs (which start at 'Destination Port') -> dropped only if present.
# NOTE: 'Destination Port' is a KEPT feature; only 'Source Port' is a leak.
LEAKAGE_COLS = ["Flow ID", "Source IP", "Source Port", "Destination IP", "Timestamp"]


@dataclass
class Config:
    data_csv: Path | None
    root: Path = ROOT
    num_clients: int = 3
    alpha: float = 0.5
    batch_size: int = 2048
    lr: float = 1e-3
    epochs: int = 15
    patience: int = 3
    val_frac: float = 0.15
    test_frac: float = 0.15

    @property
    def data_dir(self) -> Path:
        return self.root / "data"

    @property
    def processed_dir(self) -> Path:
        return self.data_dir / "processed"

    @property
    def clients_dir(self) -> Path:
        return self.processed_dir / "clients"

    @property
    def models_dir(self) -> Path:
        return self.root / "models"

    @property
    def logs_dir(self) -> Path:
        return self.root / "logs"


# --------------------------------------------------------------------------- #
# 1. Auto-detect + load
# --------------------------------------------------------------------------- #
def resolve_dataset(cfg: Config) -> pd.DataFrame:
    """Find and load the dataset. Priority: --data > a *combined*.csv in
    data/raw or data/CICIDS_2017 > concatenate the raw CICIDS_2017 CSVs."""
    if cfg.data_csv:
        if not cfg.data_csv.exists():
            log.error("--data not found: %s", cfg.data_csv)
            sys.exit(1)
        log.info("using --data %s", cfg.data_csv)
        return pd.read_csv(cfg.data_csv, low_memory=False)

    search = [cfg.data_dir / "raw", cfg.data_dir / "CICIDS_2017"]
    for d in search:
        combined = sorted(d.glob("*combined*.csv")) if d.exists() else []
        if combined:
            log.info("found combined dataset: %s", combined[0])
            return pd.read_csv(combined[0], low_memory=False)

    # Fallback: no pre-combined file -> concatenate the raw CICIDS_2017 CSVs.
    folder = cfg.data_dir / "CICIDS_2017"
    parts = sorted(folder.glob("*.csv")) if folder.exists() else []
    if parts:
        log.info("no combined file; concatenating %d CICIDS_2017 CSVs", len(parts))
        return pd.concat((pd.read_csv(p, low_memory=False) for p in parts), ignore_index=True)

    log.error("no dataset found under %s. Put the combined CSV in data/raw/.", cfg.data_dir)
    sys.exit(1)


# --------------------------------------------------------------------------- #
# 2. Clean & label  (memory-conscious: pop label early, coerce only object cols)
# --------------------------------------------------------------------------- #
def clean(df: pd.DataFrame):
    """Return (X_df float32, y_binary, y_multi, class_map)."""
    df.columns = df.columns.str.strip()  # ' Flow Duration' -> 'Flow Duration'
    log.info("raw shape: %s rows x %s cols", f"{len(df):,}", df.shape[1])

    if "Label" not in df.columns:
        log.error("no 'Label' column. columns: %s", list(df.columns)[:25])
        sys.exit(1)
    labels = df.pop("Label").astype(str).str.strip()  # remove object col from numeric frame

    dropped = [c for c in LEAKAGE_COLS if c in df.columns]
    df.drop(columns=dropped, inplace=True, errors="ignore")
    log.info("leakage columns dropped: %s", dropped or "none present")

    # Coerce only object-dtype feature cols (e.g. 'Flow Bytes/s' with 'Infinity').
    obj_cols = df.select_dtypes(include="object").columns
    if len(obj_cols):
        df[obj_cols] = df[obj_cols].apply(pd.to_numeric, errors="coerce")
    df.replace([np.inf, -np.inf], np.nan, inplace=True)

    empty = df.columns[df.isna().all()].tolist()
    if empty:
        log.info("dropped fully non-numeric columns: %s", empty)
        df.drop(columns=empty, inplace=True)

    before = len(df)
    keep = df.notna().all(axis=1)
    df = df.loc[keep].copy()  # .copy(): kill SettingWithCopyWarning on the drop below
    labels = labels.loc[keep]
    log.info("dropped %s rows with inf/nan (%s -> %s)",
             f"{before - int(keep.sum()):,}", f"{before:,}", f"{len(df):,}")

    const = df.columns[df.std(numeric_only=True) == 0].tolist()
    if const:
        log.info("dropped %d zero-variance columns", len(const))
        df.drop(columns=const, inplace=True)

    if df.empty or df.shape[1] == 0:
        log.error("no usable features/rows after cleaning")
        sys.exit(1)

    df = df.astype(np.float32).reset_index(drop=True)
    # Normalize labels to ASCII (CICIDS 'Web Attack' labels carry a non-ASCII dash).
    labels = (labels.reset_index(drop=True)
              .str.encode("ascii", "ignore").str.decode("ascii")
              .str.replace(r"\s+", " ", regex=True).str.strip())

    # Label_Binary: 0 for BENIGN, 1 for any attack. Multi-class ints drive the non-IID skew.
    y_binary = (labels.str.upper() != "BENIGN").astype(np.int64).to_numpy()
    codes, uniques = pd.factorize(labels, sort=True)
    y_multi = codes.astype(np.int64)
    class_map = {int(i): name for i, name in enumerate(uniques)}

    log.info("features=%d  Label_Binary: benign=%s attack=%s  attack_types=%d",
             df.shape[1], f"{int((y_binary == 0).sum()):,}",
             f"{int((y_binary == 1).sum()):,}", len(class_map))
    return df, y_binary, y_multi, class_map


def unseen_rows(test_ids: np.ndarray, *other_ids: np.ndarray) -> np.ndarray:
    """Mask of test rows with no exact copy in the other splits."""
    return ~np.isin(test_ids, np.concatenate(other_ids))


def make_splits(X_df, y_binary, y_multi, cfg: Config):
    """Stratified 70/15/15 split, then StandardScaler FIT ON TRAIN ONLY (no leakage).

    CICIDS2017 repeats many flows exactly, so test rows that also occur in train or
    val are dropped: otherwise the score would partly reward memorization.
    """
    feature_names = list(X_df.columns)
    row_ids = pd.util.hash_pandas_object(X_df, index=False).to_numpy()
    X = X_df.to_numpy(dtype=np.float32)

    tmp = cfg.val_frac + cfg.test_frac
    Xtr, Xtmp, ybtr, ybtmp, ymtr, ymtmp, idtr, idtmp = train_test_split(
        X, y_binary, y_multi, row_ids, test_size=tmp, stratify=y_binary, random_state=SEED)
    Xval, Xte, ybval, ybte, ymval, ymte, idval, idte = train_test_split(
        Xtmp, ybtmp, ymtmp, idtmp, test_size=cfg.test_frac / tmp, stratify=ybtmp, random_state=SEED)

    unseen = unseen_rows(idte, idtr, idval)
    log.info("dropped %s of %s test rows that repeat a train/val row",
             f"{int((~unseen).sum()):,}", f"{len(unseen):,}")
    Xte, ybte, ymte = Xte[unseen], ybte[unseen], ymte[unseen]

    scaler = StandardScaler().fit(Xtr)
    trans = lambda a: scaler.transform(a).astype(np.float32)
    log.info("split: train=%s val=%s test=%s", f"{len(Xtr):,}", f"{len(Xval):,}", f"{len(Xte):,}")
    splits = {
        "train": (trans(Xtr), ybtr, ymtr),
        "val": (trans(Xval), ybval, ymval),
        "test": (trans(Xte), ybte, ymte),
    }
    return splits, scaler, feature_names


# --------------------------------------------------------------------------- #
# 3. Non-IID Dirichlet split
# --------------------------------------------------------------------------- #
def split_non_iid_dirichlet(X, y, num_clients=3, alpha=0.5, seed=SEED):
    """Partition indices across clients by Dirichlet label skew (Hsu et al. 2019).

    Low alpha -> each client is dominated by a few classes. y is the multi-class
    label vector so clients get different attack types. Returns a list of index
    arrays, one per client.
    """
    rng = np.random.default_rng(seed)
    y = np.asarray(y)
    clients = [[] for _ in range(num_clients)]
    for c in np.unique(y):
        idx = np.where(y == c)[0]
        rng.shuffle(idx)
        props = rng.dirichlet([alpha] * num_clients)
        cuts = (np.cumsum(props)[:-1] * len(idx)).astype(int)
        for i, part in enumerate(np.split(idx, cuts)):
            clients[i].extend(part.tolist())
    return [np.array(sorted(c)) for c in clients]


def save_test_split(splits, cfg: Config) -> None:
    """Save the central test split: it scores the baseline and every federated round."""
    X, yb, ym = splits["test"]
    torch.save({"X": torch.tensor(X), "y_binary": torch.tensor(yb, dtype=torch.float32).unsqueeze(1),
                "y_multi": torch.tensor(ym)}, cfg.processed_dir / "test.pt")


def save_client_partitions(splits, cfg: Config, class_map):
    """Split the TRAIN set across clients (FL clients hold local training data;
    val/test stay central) and save + print the skew table."""
    Xtr, ybtr, ymtr = splits["train"]
    parts = split_non_iid_dirichlet(Xtr, ymtr, cfg.num_clients, cfg.alpha)

    cfg.clients_dir.mkdir(parents=True, exist_ok=True)
    rows = {}
    for i, idx in enumerate(parts, start=1):
        torch.save(
            {
                "X": torch.tensor(Xtr[idx], dtype=torch.float32),
                "y_binary": torch.tensor(ybtr[idx], dtype=torch.float32).unsqueeze(1),
                "y_multi": torch.tensor(ymtr[idx], dtype=torch.long),
            },
            cfg.clients_dir / f"client_{i}.pt",
        )
        rows[f"client_{i}"] = np.bincount(ymtr[idx], minlength=len(class_map))

    table = pd.DataFrame(rows, index=[class_map[i] for i in range(len(class_map))]).T
    table["TOTAL"] = table.sum(axis=1)
    log.info("saved %d non-IID client partitions -> %s", len(parts), cfg.clients_dir)
    print(f"\nNon-IID class distribution per client (alpha={cfg.alpha}):")
    print(table.to_string())
    print()


# --------------------------------------------------------------------------- #
# Orchestration
# --------------------------------------------------------------------------- #
def _tensors(split):
    X, yb, _ = split
    return (torch.tensor(X, dtype=torch.float32),
            torch.tensor(yb, dtype=torch.float32).unsqueeze(1))


def parse_args() -> Config:
    p = argparse.ArgumentParser(description="FedDefender Phase 1 pipeline")
    p.add_argument("--data", type=Path, default=None, help="CSV path (default: auto-detect)")
    p.add_argument("--clients", type=int, default=3)
    p.add_argument("--alpha", type=float, default=0.5)
    p.add_argument("--epochs", type=int, default=15)
    p.add_argument("--batch-size", type=int, default=2048)
    a = p.parse_args()
    return Config(data_csv=a.data, num_clients=a.clients, alpha=a.alpha,
                  epochs=a.epochs, batch_size=a.batch_size)


def main():
    cfg = parse_args()
    try:  # Windows consoles default to cp1252; make all prints UTF-8 safe.
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    torch.manual_seed(SEED)
    np.random.seed(SEED)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    log.info("device=%s", device)
    for d in (cfg.processed_dir, cfg.models_dir, cfg.logs_dir):
        d.mkdir(parents=True, exist_ok=True)

    # 1-2. load + clean + split + scale
    df = resolve_dataset(cfg)
    X_df, y_binary, y_multi, class_map = clean(df)
    del df
    splits, scaler, feature_names = make_splits(X_df, y_binary, y_multi, cfg)
    del X_df

    joblib.dump(scaler, cfg.processed_dir / "scaler.pkl")
    (cfg.processed_dir / "feature_names.json").write_text(json.dumps(feature_names, indent=2))
    log.info("saved scaler + feature_names (%d features)", len(feature_names))

    # 2b. non-IID client partitions (+ printed skew table)
    save_client_partitions(splits, cfg, class_map)
    save_test_split(splits, cfg)

    # 3. centralized baseline (Adam + BCEWithLogitsLoss + early stopping)
    Xtr, ytr = _tensors(splits["train"])
    Xval, yval = _tensors(splits["val"])
    Xte, yte = _tensors(splits["test"])
    # pos_weight = n_neg/n_pos so attack recall isn't sacrificed to the BENIGN majority.
    n_pos, n_neg = float((ytr == 1).sum()), float((ytr == 0).sum())
    pos_weight = torch.tensor([n_neg / max(n_pos, 1.0)], device=device)

    model = CentralizedNIDS(in_dim=len(feature_names))
    model, best_epoch = train_model(
        model, Xtr, ytr, Xval, yval,
        epochs=cfg.epochs, lr=cfg.lr, batch_size=cfg.batch_size,
        patience=cfg.patience, pos_weight=pos_weight, device=device, log=log.info,
    )
    torch.save(model.state_dict(), cfg.models_dir / "centralized_baseline.pth")
    log.info("saved baseline weights -> %s", cfg.models_dir / "centralized_baseline.pth")

    # 4. evaluate + summary
    metrics = evaluate(model, Xte, yte, device=device, batch_size=cfg.batch_size)
    summary = {
        "task": "binary NIDS (0=BENIGN, 1=ATTACK)",
        "n_features": len(feature_names),
        "n_samples": {k: int(len(splits[k][0])) for k in ("train", "val", "test")},
        "epochs_trained": best_epoch,
        "class_mapping": class_map,
        "metrics": metrics,
        "target_upper_bound": {"accuracy": metrics["accuracy"], "f1": metrics["f1"]},
    }
    (cfg.logs_dir / "phase1_summary.json").write_text(json.dumps(summary, indent=2))

    print("\n" + "=" * 62)
    print("PHASE 1 CENTRALIZED BASELINE  (Phase 2 target upper bound)")
    print("=" * 62)
    for k in ("accuracy", "precision", "recall", "f1", "roc_auc"):
        v = metrics[k]
        print(f"  {k:<10}: {v:.4f}" if v is not None else f"  {k:<10}: n/a")
    print(f"  confusion : {metrics['confusion_matrix']}  [[TN,FP],[FN,TP]]")
    print(f"  gate(>=0.95 acc): {'PASS' if metrics['accuracy'] >= 0.95 else 'BELOW 0.95'}")
    print("=" * 62)
    log.info("logs/phase1_summary.json written. Phase 1 complete.")


if __name__ == "__main__":
    main()
