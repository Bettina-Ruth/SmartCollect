const ML_SERVICE_URL = process.env.ML_SERVICE_URL || 'http://localhost:8000';

const KNOWN_LOAN_TYPES = ['Auto Loan', 'Personal', 'Home Loan', 'Credit Card'];

/**
 * The database has no `income` or `credit_score` columns (per the existing
 * schema, kept intact), so these two ML features are estimated from data we
 * do have. These are simple, documented heuristics -- swap them out for real
 * bureau/income data if/when it becomes available.
 */
function estimateIncome(emiAmount) {
    // Assumes EMI is roughly 35% of monthly income (a common affordability rule of thumb).
    return Math.round(emiAmount / 0.35);
}

function estimateCreditScore(daysPastDue, missedPayments, utilizationPct) {
    const score = 750 - daysPastDue * 2 - missedPayments * 30 - (utilizationPct > 50 ? 40 : 0);
    return Math.max(300, Math.min(900, Math.round(score)));
}

/**
 * Builds the exact feature payload the FastAPI /predict endpoint expects,
 * from a Prisma borrower record (with its loans -> payments included).
 */
function buildFeaturesFromBorrower(borrower, loan, payments) {
    if (!loan) {
        const err = new Error(`Borrower ${borrower.id} has no associated loan; cannot build ML features.`);
        err.statusCode = 422;
        throw err;
    }

    const missedPayments = (payments || []).filter((p) => p.status === 'OVERDUE').length;
    const principal = Number(loan.principalAmount);
    const outstanding = Number(loan.outstandingAmount);
    const emi = Number(loan.emiAmount);

    const utilization = principal > 0 ? Math.min(100, (outstanding / principal) * 100) : 0;
    const tenureMonths = emi > 0 ? Math.max(1, Math.round(principal / emi)) : 12;
    const income = estimateIncome(emi);
    const creditScore = estimateCreditScore(borrower.daysPastDue, missedPayments, utilization);
    const loanType = KNOWN_LOAN_TYPES.includes(loan.loanType) ? loan.loanType : 'Personal';

    return {
        income,
        loan_amount: principal,
        emi_amount: emi,
        credit_score: creditScore,
        days_past_due: borrower.daysPastDue,
        previous_missed_payments: missedPayments,
        credit_utilization: Math.round(utilization * 100) / 100,
        loan_tenure_months: tenureMonths,
        loan_type: loanType,
    };
}

/**
 * Calls the FastAPI ML service and normalizes its snake_case response into
 * the camelCase shape the rest of this API (and the frontend) already uses.
 * Requires Node 18+ for the built-in global `fetch`.
 */
async function callMlPredict(features) {
    let response;
    try {
        response = await fetch(`${ML_SERVICE_URL}/predict`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(features),
        });
    } catch (err) {
        const error = new Error(
            `Could not reach ML service at ${ML_SERVICE_URL}. Is it running? (${err.message})`
        );
        error.statusCode = 502;
        throw error;
    }

    const data = await response.json().catch(() => null);

    if (!response.ok) {
        const message = (data && data.detail) || `ML service returned status ${response.status}`;
        const error = new Error(message);
        error.statusCode = response.status >= 400 && response.status < 600 ? response.status : 502;
        throw error;
    }

    return {
        riskScore: data.risk_score,
        riskCategory: data.risk_category,
        prediction: data.prediction,
        recommendedAction: data.recommended_action,
    };
}

module.exports = { buildFeaturesFromBorrower, callMlPredict, ML_SERVICE_URL };