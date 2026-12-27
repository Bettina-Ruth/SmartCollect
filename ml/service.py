r"""
service.py

Simple FastAPI wrapper around predict.py's predict_borrower(). This is the
Python ML microservice in the architecture:

    React -> Express (:5001) -> PostgreSQL
                        \-> FastAPI ML service (:8000) -> RandomForest (model.pkl)

Run:
    uvicorn service:app --host 0.0.0.0 --port 8000 --reload

Requires model.pkl to already exist (run `python train_model.py` first).
"""

from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from predict import predict_borrower

app = FastAPI(title="SmartCollect ML Service", version="1.0.0")

# The Express backend (server-to-server) is the only intended caller, but
# CORS is enabled for localhost dev tools/direct testing (e.g. Swagger UI,
# curl from the browser, or hitting this service directly from Vite's dev
# server) without needing to relax it in production.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5001",  # Express backend
        "http://localhost:5173",  # Vite dev server (default port)
        "http://localhost:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class BorrowerFeatures(BaseModel):
    income: float = Field(..., gt=0, description="Estimated monthly income")
    loan_amount: float = Field(..., gt=0, description="Original principal amount")
    emi_amount: float = Field(..., gt=0, description="Current EMI amount")
    credit_score: float = Field(..., ge=300, le=900)
    days_past_due: int = Field(..., ge=0)
    previous_missed_payments: int = Field(..., ge=0)
    credit_utilization: float = Field(..., ge=0, le=100)
    loan_tenure_months: int = Field(..., gt=0)
    loan_type: Literal["Auto Loan", "Personal", "Home Loan", "Credit Card"]


class PredictionResponse(BaseModel):
    risk_score: int
    risk_category: Literal["Low", "Medium", "High"]
    prediction: str
    recommended_action: str


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/predict", response_model=PredictionResponse)
def predict(features: BorrowerFeatures):
    try:
        result = predict_borrower(features.model_dump())
    except FileNotFoundError as exc:
        # model.pkl hasn't been trained yet
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return result


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("service:app", host="0.0.0.0", port=8000, reload=True)