# Completing FedDefender: design

**Why:** FedDefender is a portfolio project. Its claims (federated,
differentially private, explainable) must hold when someone runs it. Today the launch
button is blocked by the gateway, privacy mode yields NaN, and the SHAP panel is fixtures.

**Goals**
- Launch works from the browser and from the documented commands. Only client counts with
  data are offered. Failures appear on screen.
- Privacy is record-level DP-SGD (Opacus). Epsilon is the budget for the whole run, per
  client, with delta = 1e-6. The amount spent is shown each round.
- Each round scores the *combined* model on the Phase 1 test split, which is not given to
  any client, and saves it. The centralized baseline is drawn on the chart.
- The explanation panel shows real flagged flows with real SHAP values.
- Results table (baseline, federated, federated at eps 0.5/1/2/5), tests, README.

**Non-goals:** live packet capture, logins, hosting, repeated-seed studies.
**Anti-goal:** any number on screen or in the README that no run produced.

**Constraints:** CICIDS2017 CSVs have no source IPs. Opacus rejects BatchNorm. Weights and
datasets stay out of git. No attribution trailers in commits.

## Approaches
1. **Opacus DP-SGD per client (chosen).** Protects each traffic record; with 180k-1M records
   per client the noise is small. Costs a dependency, a norm-layer swap and a retrain.
2. Keep noising whole updates (client-level DP). Stronger promise, but with 3 clients the
   noise (sigma 4.8 per weight against a clipped update of norm 1) destroys the model.
3. Hide privacy mode. Cheapest, but drops the project's main claim.

**Left to the builder:** module layout, SHAP explainer choice, visual details within the
existing dashboard style.
