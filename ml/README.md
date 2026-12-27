# SmartCollect ML Service

Simple RandomForest-based recovery-risk model plus a FastAPI wrapper, called
by the Express backend.

```
React (Vite, :5173)
   -> Express backend (:5001)
        -> PostgreSQL (via Prisma)
        -> FastAPI ML service (:8000)
             -> RandomForestClassifier (model.pkl)
```

## Files

- `train_model.py` — generates a 5,000-row synthetic loan-recovery dataset,
  trains a `RandomForestClassifier` inside an sklearn `Pipeline` (the
  pipeline includes the one-hot encoding for `loan_type`, so preprocessing
  and model are saved together), prints accuracy/precision/recall/F1/ROC-AUC,
  and writes `model.pkl`.
- `predict.py` — loads `model.pkl` once and exposes `predict_borrower(features)`,
  returning `{risk_score, risk_category, prediction, recommended_action}`.
  Run directly (`python predict.py`) for a quick sanity check.
- `service.py` — FastAPI app exposing `POST /predict` (and `GET /health`),
  meant to be called by the Express backend only.
- `requirements.txt` — Python dependencies for all of the above.
- `model.pkl` — already trained and included. Re-run `train_model.py` any
  time you want to retrain (e.g. after changing the synthetic data or
  feature set).

## Setup

```bash
cd ml
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt

# (model.pkl is already included; only needed if you want to retrain)
python train_model.py

# start the ML microservice
uvicorn service:app --host 0.0.0.0 --port 8000 --reload
```

Verify it's up:
```bash
curl http://localhost:8000/health
curl -X POST http://localhost:8000/predict \
  -H "Content-Type: application/json" \
  -d '{"income":28000,"loan_amount":520000,"emi_amount":14500,"credit_score":560,"days_past_due":45,"previous_missed_payments":2,"credit_utilization":78,"loan_tenure_months":36,"loan_type":"Auto Loan"}'
```

## Feature notes

The existing database (`Borrower`/`Loan`/`Payment` — kept unchanged) has no
`income` or `credit_score` columns, so `backend/mlClient.js` derives them
with simple, documented heuristics from data that *does* exist:

- `income` ≈ `emiAmount / 0.35` (assumes EMI is ~35% of monthly income)
- `credit_score` ≈ `750 - 2×daysPastDue - 30×missedPayments - (40 if utilization > 50%)`, clamped to 300–900
- `credit_utilization` = `outstandingAmount / principalAmount × 100`
- `loan_tenure_months` ≈ `principalAmount / emiAmount`
- `previous_missed_payments` = count of that loan's `Payment` rows with `status = OVERDUE`

Swap these for real bureau/income data whenever it becomes available — only
`buildFeaturesFromBorrower()` in `backend/mlClient.js` needs to change.

## Retraining

Re-running `python train_model.py` overwrites `model.pkl` in place. The
FastAPI service loads the model lazily on first request, so restart
`uvicorn` after retraining to pick up the new file.