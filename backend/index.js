const express = require('express');
const cors = require('cors');
const { PrismaClient } = require('@prisma/client');
const { buildFeaturesFromBorrower, callMlPredict } = require('./mlClient');

const app = express();
const prisma = new PrismaClient();

app.use(cors());
app.use(express.json());

/**
 * Converts Prisma's Decimal fields to plain JS numbers so the response is
 * safe to JSON.stringify and matches what the frontend expects.
 */
function serializeLoan(loan) {
    return {
        id: loan.id,
        loanType: loan.loanType,
        principalAmount: Number(loan.principalAmount),
        emiAmount: Number(loan.emiAmount),
        outstandingAmount: Number(loan.outstandingAmount),
        status: loan.status,
        payments: (loan.payments || []).map((p) => ({
            id: p.id,
            amount: Number(p.amount),
            dueDate: p.dueDate,
            paidDate: p.paidDate,
            status: p.status,
        })),
    };
}

/**
 * Flattens a Borrower + Loans[] record into the shape the frontend's
 * `Borrower` interface already expects (loanType/emiAmount at the top
 * level, taken from the borrower's primary/first loan), while also
 * including the full `loans` array for anything that needs more detail.
 */
function serializeBorrower(borrower) {
    const [primaryLoan] = borrower.loans;

    return {
        id: borrower.id,
        name: borrower.name,
        loanType: primaryLoan ? primaryLoan.loanType : null,
        emiAmount: primaryLoan ? Number(primaryLoan.emiAmount) : 0,
        riskScore: borrower.riskScore,
        riskCategory: borrower.riskCategory,
        daysPastDue: borrower.daysPastDue,
        recommendedAction: borrower.recommendedAction,
        loans: borrower.loans.map(serializeLoan),
    };
}

app.get('/api/borrowers', async (req, res) => {
    try {
        const borrowers = await prisma.borrower.findMany({
            include: {
                loans: {
                    orderBy: { createdAt: 'asc' },
                },
            },
            orderBy: { createdAt: 'asc' },
        });

        res.json(borrowers.map(serializeBorrower));
    } catch (error) {
        console.error('Failed to fetch borrowers:', error);
        res.status(500).json({ error: 'Failed to fetch borrowers' });
    }
});

app.get('/api/borrowers/:id', async (req, res) => {
    try {
        const borrower = await prisma.borrower.findUnique({
            where: { id: req.params.id },
            include: {
                loans: {
                    orderBy: { createdAt: 'asc' },
                    include: {
                        payments: {
                            orderBy: { dueDate: 'asc' },
                        },
                    },
                },
            },
        });

        if (!borrower) {
            return res.status(404).json({ error: 'Borrower not found' });
        }

        res.json(serializeBorrower(borrower));
    } catch (error) {
        console.error(`Failed to fetch borrower ${req.params.id}:`, error);
        res.status(500).json({ error: 'Failed to fetch borrower' });
    }
});

// --- ML endpoints -----------------------------------------------------
// These call out to the Python FastAPI ML service (see ml/service.py).
// Architecture: React -> Express (:5001) -> Postgres
//                                  \-> FastAPI ML service (:8000) -> RandomForest

app.post('/api/ml/predict', async (req, res) => {
    const { borrowerId } = req.body || {};

    if (!borrowerId) {
        return res.status(400).json({ error: 'borrowerId is required' });
    }

    try {
        const borrower = await prisma.borrower.findUnique({
            where: { id: borrowerId },
            include: {
                loans: {
                    orderBy: { createdAt: 'asc' },
                    include: { payments: true },
                },
            },
        });

        if (!borrower) {
            return res.status(404).json({ error: 'Borrower not found' });
        }

        const [primaryLoan] = borrower.loans;
        const features = buildFeaturesFromBorrower(
            borrower,
            primaryLoan,
            primaryLoan ? primaryLoan.payments : []
        );
        const prediction = await callMlPredict(features);

        res.json({ borrowerId: borrower.id, ...prediction });
    } catch (error) {
        console.error(`ML prediction failed for borrower ${borrowerId}:`, error);
        const status = error.statusCode || 500;
        res.status(status).json({ error: error.message || 'ML prediction failed' });
    }
});

app.post('/api/ml/predict-all', async (req, res) => {
    try {
        const borrowers = await prisma.borrower.findMany({
            include: {
                loans: {
                    orderBy: { createdAt: 'asc' },
                    include: { payments: true },
                },
            },
        });

        const results = await Promise.all(
            borrowers.map(async (borrower) => {
                try {
                    const [primaryLoan] = borrower.loans;
                    const features = buildFeaturesFromBorrower(
                        borrower,
                        primaryLoan,
                        primaryLoan ? primaryLoan.payments : []
                    );
                    const prediction = await callMlPredict(features);
                    return { borrowerId: borrower.id, ...prediction };
                } catch (error) {
                    console.error(`ML prediction failed for borrower ${borrower.id}:`, error);
                    return {
                        borrowerId: borrower.id,
                        error: error.message || 'ML prediction failed',
                    };
                }
            })
        );

        res.json(results);
    } catch (error) {
        console.error('Failed to run predict-all:', error);
        res.status(500).json({ error: 'Failed to run predictions for all borrowers' });
    }
});

// Basic health check so it's easy to confirm the DB connection is alive.
app.get('/api/health', async (req, res) => {
    try {
        await prisma.$queryRaw`SELECT 1`;
        res.json({ status: 'ok' });
    } catch (error) {
        console.error('Health check failed:', error);
        res.status(500).json({ status: 'error' });
    }
});

const PORT = process.env.PORT || 5001;
app.listen(PORT, () => {
    console.log(`Backend server running on http://localhost:${PORT}`);
});

process.on('SIGINT', async () => {
    await prisma.$disconnect();
    process.exit(0);
});