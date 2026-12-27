"""
predict.py

Loads the trained pipeline (model.pkl) once and exposes predict_borrower(),
which turns a dict of borrower features into the response shape the backend
expects:

    {
        "risk_score": 82,
        "risk_category": "High",
        "prediction": "High recovery risk",
        "recommended_action": "Immediate recovery contact"
    }

Can also be run directly for a quick manual check:
    python predict.py
"""

import os

import joblib
import pandas as pd

from train_model import FEATURE_COLUMNS

_MODEL_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "model.pkl")
_model = None  # lazily loaded so importing this module doesn't require model.pkl to exist yet


def _load_model():
    global _model
    if _model is None:
        if not os.path.exists(_MODEL_PATH):
            raise FileNotFoundError(
                f"model.pkl not found at {_MODEL_PATH}. Run `python train_model.py` first."
            )
        _model = joblib.load(_MODEL_PATH)
    return _model


def _risk_category(risk_score: int) -> str:
    if risk_score >= 70:
        return "High"
    if risk_score >= 40:
        return "Medium"
    return "Low"


def _prediction_label(category: str) -> str:
    return {
        "High": "High recovery risk",
        "Medium": "Medium recovery risk",
        "Low": "Low recovery risk",
    }[category]


def _recommended_action(category: str) -> str:
    return {
        "High": "Immediate recovery contact",
        "Medium": "Schedule follow-up call",
        "Low": "Monitor account",
    }[category]


REQUIRED_FEATURES = FEATURE_COLUMNS  # re-exported for convenience/validation elsewhere


def predict_borrower(features: dict) -> dict:
    """
    features must contain (see FEATURE_COLUMNS in train_model.py):
        income, loan_amount, emi_amount, credit_score, days_past_due,
        previous_missed_payments, credit_utilization, loan_tenure_months,
        loan_type
    """
    missing = [f for f in FEATURE_COLUMNS if f not in features]
    if missing:
        raise ValueError(f"Missing required feature(s): {', '.join(missing)}")

    model = _load_model()

    row = pd.DataFrame([{col: features[col] for col in FEATURE_COLUMNS}])
    probability_of_default = float(model.predict_proba(row)[0, 1])

    risk_score = int(round(probability_of_default * 100))
    risk_score = max(0, min(100, risk_score))

    category = _risk_category(risk_score)

    return {
        "risk_score": risk_score,
        "risk_category": category,
        "prediction": _prediction_label(category),
        "recommended_action": _recommended_action(category),
    }


if __name__ == "__main__":
    sample = {
        "income": 28000,
        "loan_amount": 520000,
        "emi_amount": 14500,
        "credit_score": 560,
        "days_past_due": 45,
        "previous_missed_payments": 2,
        "credit_utilization": 78,
        "loan_tenure_months": 36,
        "loan_type": "Auto Loan",
    }
    print(predict_borrower(sample))