"""
train_model.py

Builds a small, realistic synthetic loan-recovery dataset, trains a
RandomForestClassifier to predict default/recovery risk, prints evaluation
metrics, and saves the fitted pipeline (preprocessing + model together) to
model.pkl so the FastAPI service can load it without retraining.

Run:
    python train_model.py
"""

import os

import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import (
    accuracy_score,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

RANDOM_STATE = 42
N_RECORDS = 5000

LOAN_TYPES = ["Auto Loan", "Personal", "Home Loan", "Credit Card"]

# Rough (mean, std, min, max) tenure-in-months per loan type, used only to
# generate plausible synthetic data.
LOAN_TYPE_PROFILE = {
    "Auto Loan": {"amount": (400000, 120000), "tenure": (48, 12, 24, 84)},
    "Personal": {"amount": (150000, 60000), "tenure": (24, 8, 6, 48)},
    "Home Loan": {"amount": (4500000, 1500000), "tenure": (180, 40, 60, 300)},
    "Credit Card": {"amount": (120000, 60000), "tenure": (12, 6, 6, 36)},
}

# Slight baseline risk offset per loan type (unsecured products carry a bit
# more risk than secured ones like Home/Auto loans).
LOAN_TYPE_RISK_OFFSET = {
    "Auto Loan": -0.15,
    "Personal": 0.10,
    "Home Loan": -0.30,
    "Credit Card": 0.25,
}

FEATURE_COLUMNS = [
    "income",
    "loan_amount",
    "emi_amount",
    "credit_score",
    "days_past_due",
    "previous_missed_payments",
    "credit_utilization",
    "loan_tenure_months",
    "loan_type",
]

NUMERIC_FEATURES = [c for c in FEATURE_COLUMNS if c != "loan_type"]
CATEGORICAL_FEATURES = ["loan_type"]

TARGET_COLUMN = "default"


def _sigmoid(x: np.ndarray) -> np.ndarray:
    return 1 / (1 + np.exp(-x))


def generate_synthetic_dataset(n_records: int = N_RECORDS, seed: int = RANDOM_STATE) -> pd.DataFrame:
    """Generates a synthetic-but-plausible loan recovery dataset.

    The target ("default") is derived from a weighted combination of the
    features passed through a sigmoid, with noise added so the classes are
    not perfectly separable -- similar to how a real recovery/default
    outcome would relate to these signals.
    """
    rng = np.random.default_rng(seed)

    loan_type = rng.choice(LOAN_TYPES, size=n_records, p=[0.30, 0.30, 0.20, 0.20])

    loan_amount = np.zeros(n_records)
    loan_tenure_months = np.zeros(n_records, dtype=int)
    for lt in LOAN_TYPES:
        mask = loan_type == lt
        n = mask.sum()
        amt_mean, amt_std = LOAN_TYPE_PROFILE[lt]["amount"]
        ten_mean, ten_std, ten_min, ten_max = LOAN_TYPE_PROFILE[lt]["tenure"]
        loan_amount[mask] = np.clip(rng.normal(amt_mean, amt_std, n), amt_mean * 0.2, amt_mean * 2.5)
        loan_tenure_months[mask] = np.clip(
            rng.normal(ten_mean, ten_std, n).astype(int), ten_min, ten_max
        )

    # Income correlates loosely with loan size (bigger loans tend to go to
    # higher-income borrowers), which keeps the EMI-to-income ratio below
    # from blowing up unrealistically for large, long-tenure loans.
    income = np.clip(
        rng.normal(32000 + 0.0035 * loan_amount, 15000, n_records), 8000, 250000
    )

    # Simple amortization-style EMI approximation with a bit of noise to
    # imitate interest-rate variation across borrowers.
    interest_factor = rng.uniform(1.05, 1.35, n_records)
    emi_amount = np.clip(
        (loan_amount * interest_factor) / loan_tenure_months + rng.normal(0, 300, n_records),
        500,
        None,
    )

    credit_score = np.clip(rng.normal(650, 95, n_records), 300, 900)

    # Most borrowers are current; a meaningful minority are overdue.
    is_overdue = rng.random(n_records) < 0.35
    days_past_due = np.where(
        is_overdue, rng.integers(1, 120, n_records), 0
    )

    previous_missed_payments = np.where(
        is_overdue,
        rng.poisson(1.8, n_records),
        rng.poisson(0.15, n_records),
    )
    previous_missed_payments = np.clip(previous_missed_payments, 0, 12)

    credit_utilization = np.clip(rng.beta(2, 3, n_records) * 100, 0, 100)

    emi_to_income_ratio = np.clip(emi_amount / income, 0, 1.2)
    loan_type_offset = np.array([LOAN_TYPE_RISK_OFFSET[lt] for lt in loan_type])

    z = (
        0.032 * days_past_due
        + 0.50 * previous_missed_payments
        + 0.022 * credit_utilization
        + 2.2 * emi_to_income_ratio
        - 0.009 * (credit_score - 650)
        - 0.000010 * (income - 45000)
        + loan_type_offset
        - 4.2  # intercept: centers the base default rate around ~15-20%
    )
    prob_default = _sigmoid(z)
    prob_default = np.clip(prob_default + rng.normal(0, 0.05, n_records), 0.01, 0.99)
    target = rng.binomial(1, prob_default)

    df = pd.DataFrame(
        {
            "income": income.round(2),
            "loan_amount": loan_amount.round(2),
            "emi_amount": emi_amount.round(2),
            "credit_score": credit_score.round(0),
            "days_past_due": days_past_due.astype(int),
            "previous_missed_payments": previous_missed_payments.astype(int),
            "credit_utilization": credit_utilization.round(2),
            "loan_tenure_months": loan_tenure_months.astype(int),
            "loan_type": loan_type,
            TARGET_COLUMN: target,
        }
    )
    return df


def build_pipeline() -> Pipeline:
    preprocessor = ColumnTransformer(
        transformers=[
            ("loan_type_ohe", OneHotEncoder(handle_unknown="ignore"), CATEGORICAL_FEATURES),
        ],
        remainder="passthrough",  # numeric features pass through untouched (fine for tree models)
    )

    model = RandomForestClassifier(
        n_estimators=300,
        max_depth=10,
        min_samples_leaf=5,
        class_weight="balanced",
        random_state=RANDOM_STATE,
        n_jobs=-1,
    )

    return Pipeline(steps=[("preprocess", preprocessor), ("model", model)])


def main():
    print(f"Generating {N_RECORDS} synthetic loan-recovery records...")
    df = generate_synthetic_dataset(N_RECORDS)
    print(f"Class balance -> default=1: {df[TARGET_COLUMN].mean():.2%}, default=0: {(1 - df[TARGET_COLUMN].mean()):.2%}")

    X = df[FEATURE_COLUMNS]
    y = df[TARGET_COLUMN]

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=RANDOM_STATE, stratify=y
    )

    pipeline = build_pipeline()
    print("Training RandomForestClassifier...")
    pipeline.fit(X_train, y_train)

    y_pred = pipeline.predict(X_test)
    y_proba = pipeline.predict_proba(X_test)[:, 1]

    accuracy = accuracy_score(y_test, y_pred)
    precision = precision_score(y_test, y_pred, zero_division=0)
    recall = recall_score(y_test, y_pred, zero_division=0)
    f1 = f1_score(y_test, y_pred, zero_division=0)
    roc_auc = roc_auc_score(y_test, y_proba)

    print("\n=== Model Evaluation (held-out test set) ===")
    print(f"Accuracy : {accuracy:.4f}")
    print(f"Precision: {precision:.4f}")
    print(f"Recall   : {recall:.4f}")
    print(f"F1-score : {f1:.4f}")
    print(f"ROC-AUC  : {roc_auc:.4f}")

    out_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "model.pkl")
    joblib.dump(pipeline, out_path)
    print(f"\nSaved trained pipeline (preprocessing + model) to: {out_path}")


if __name__ == "__main__":
    main()