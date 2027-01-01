# FedDefender

A network intrusion detection system trained by federated learning: three simulated
organizations train one shared model on [CICIDS2017](https://www.unb.ca/cic/datasets/ids-2017.html)
without pooling their traffic. Training can be differentially private, and every alert can
be explained.

## Results

| Setup | Accuracy | Precision | Recall | F1 |
|---|---|---|---|---|
| Baseline: all data pooled | 97.3% | 86.3% | 99.6% | 92.5% |
| Federated, no privacy | 97.5% | 88.9% | 97.0% | 92.8% |
| Federated, ε = 0.5 | 96.6% | 91.9% | 86.8% | 89.3% |
| Federated, ε = 1 | 96.8% | 90.7% | 89.4% | 90.0% |
| Federated, ε = 2 | 97.2% | 92.8% | 89.6% | 91.2% |
| Federated, ε = 5 | 97.2% | 93.0% | 89.9% | 91.4% |

Ten rounds, three clients, scored on 362,109 test flows with no exact copy in the training data.
Full round-by-round numbers are in [`logs/experiments.json`](logs/experiments.json).

- **Federation costs little here.** The federated model matches the pooled baseline on accuracy
  and F1. It misses more attacks (3.0% against 0.4%) but raises fewer false alarms. Its small
  accuracy lead is not meaningful: an earlier run with the same settings scored 97.1%.
- **Privacy costs missed attacks.** Accuracy barely moves, because most traffic is benign, but
  recall drops: the baseline misses 0.4% of attacks, the private models 10-13%. In exchange
  they raise fewer false alarms.
- **Not all of that drop is noise.** The non-private models weight attacks more heavily to
  offset the class imbalance. The private ones do not, because that weight is computed from
  private data.

## How it works

```
client 1 ─┐  weights only   ┌──────────────┐   run state    ┌───────────┐
client 2 ─┼───────────────▶ │ Flower server │ ─────────────▶ │  FastAPI  │ ──▶ Next.js
client 3 ─┘  (Opacus DP)    │ FedAvg, score │   (WebSocket)  │  gateway  │     dashboard
                            └──────────────┘                └───────────┘
```

- **Data.** `phase1_pipeline.py` cleans CICIDS2017 (70 features), splits it 70/15/15, and
  gives the training rows to three clients with different attack mixes (Dirichlet, α = 0.5).
  Test rows that also occur in training data are dropped, because CICIDS2017 repeats many
  flows exactly.
- **Training.** Each client trains the same small neural network locally. The server averages
  the weights, then scores the combined model on the test split after every round.
- **Privacy.** With privacy on, clients train with DP-SGD ([Opacus](https://opacus.ai)). ε is
  the budget for the whole run (δ = 10⁻⁶), and the dashboard shows how much has been spent.
- **Explanations.** The dashboard shows SHAP values for real test flows that the latest model
  flagged, including its false alarms.
- **Dashboard.** The opening 3D scene is the result itself: 100 dots for 100 attacks, where dark
  ones stop at the shield and red ones get through. Below it you can compare what each privacy
  budget costs, or launch a run and follow it round by round.

## Run it

You need Python 3.10+, Node 20+ and about 8 GB of memory. Put the CICIDS2017
"MachineLearningCVE" CSVs in `data/CICIDS_2017/`.

```bash
python -m venv venv
venv/Scripts/activate            # Linux/macOS: source venv/bin/activate
pip install -r backend/requirements.txt
python phase1_pipeline.py        # prepares the data and trains the baseline, ~3 minutes
```

Then start the two halves in separate terminals:

```bash
cd backend && uvicorn main:app --port 8000
cd frontend && npm install && npm run dev
```

Open http://localhost:3000. It starts on the saved results above; launch a run to watch one live.

The headline font, [Neofolia](https://befonts.com/neofolia-font.html), is not in this repository.
Put `neofolia.woff` in `frontend/public/fonts/` to use it; otherwise headlines use Manrope.

Without the dashboard:

```bash
python backend/run_phase2.py --rounds 10 --enable-dp --epsilon 1
python backend/run_experiments.py      # reruns the results table, ~35 minutes
python -m pytest backend/tests         # needs no dataset
```

For more than three clients, run `python phase1_pipeline.py --clients 5`.

## Limits

- **What the privacy covers.** The guarantee is per traffic record, not per organization, and
  covers the weights each client sends. The shared feature scaling and the reported row counts
  are computed without noise. Opacus runs with its fast random generator, not the
  cryptographic one that production use would need.
- **Simulated federation.** All clients run on one machine, and connections are not encrypted.
- **One dataset, one run per setting.** Differences of about half a point may be noise. The test
  traffic comes from the same capture week as the training traffic, so these scores do not show
  how the model would do on another network.
- **Binary detector.** The model says attack or benign. Attack names in the dashboard come from
  the dataset's labels.
