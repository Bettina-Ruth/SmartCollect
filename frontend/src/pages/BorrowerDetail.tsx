import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
    ArrowLeft,
    MessageSquare,
    Phone,
    Calendar,
    IndianRupee,
    Activity,
    Clock,
    FileText,
    Send,
    CheckCircle2,
    Mail,
    Smartphone,
    RefreshCw
} from 'lucide-react';
import Card from '../components/Card';
import Badge from '../components/Badge';
import { apiService } from '../services/api';
import type { Borrower, MlPrediction } from '../services/api';
import './BorrowerDetail.css';

type MessageChannel = 'WhatsApp' | 'Email' | 'SMS';

export default function BorrowerDetail() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();

    const [borrower, setBorrower] = useState<Borrower | null>(null);
    const [loading, setLoading] = useState(true);

    const [mlPrediction, setMlPrediction] = useState<MlPrediction | null>(null);
    const [mlLoading, setMlLoading] = useState(false);

    const [messageChannel, setMessageChannel] = useState<MessageChannel>('WhatsApp');
    const [messageVersion, setMessageVersion] = useState(0);
    const [messageStatus, setMessageStatus] = useState<string | null>(null);

    const [mlError, setMlError] = useState(false);

    useEffect(() => {
        if (!id) return;

        const fetchBorrower = async () => {
            try {
                const data = await apiService.getBorrowerById(id);
                setBorrower(data || null);
            } catch (error) {
                console.error('Failed to fetch borrower:', error);
            } finally {
                setLoading(false);
            }
        };

        fetchBorrower();
    }, [id]);

    

useEffect(() => {
    if (!borrower) return;

    let cancelled = false;

    setMlPrediction(null);
    setMlError(false);
    setMlLoading(true);

    apiService
        .predictBorrowerRisk(borrower.id)
        .then((result) => {
            if (!cancelled) {
                setMlPrediction(result);
            }
        })
        .catch((error) => {
            console.error('ML prediction failed:', error);
            if (!cancelled) {
                setMlError(true);
            }
        })
        .finally(() => {
            if (!cancelled) {
                setMlLoading(false);
            }
        });

    return () => {
        cancelled = true;
    };
}, [borrower?.id]);

    const getCommunicationMessage = () => {
        if (!borrower) return '';

        const firstName = borrower.name.split(' ')[0];
        const emi = borrower.emiAmount.toLocaleString('en-IN');

        if (messageChannel === 'Email') {
            const emailMessages = [
                `Dear ${firstName},

This is a reminder regarding your ${borrower.loanType} EMI of ₹${emi}.

Our records indicate that your payment requires attention. If you are facing temporary financial difficulties, please contact our recovery team to discuss available assistance options.

You can make your payment or request assistance through the available repayment options.

Regards,
Recovery Team`,
                `Dear ${firstName},

We are reaching out regarding your ${borrower.loanType} loan EMI of ₹${emi}.

Please arrange the payment at your earliest convenience. If you are experiencing financial difficulties, our recovery team can help you explore suitable repayment options.

Regards,
Recovery Team`,
                `Dear ${firstName},

Your ${borrower.loanType} EMI of ₹${emi} requires your attention.

Please complete the payment or contact our recovery team if you need assistance with repayment arrangements.

Regards,
Recovery Team`,
            ];

            return emailMessages[messageVersion % emailMessages.length];
        }

        if (messageChannel === 'SMS') {
            const smsMessages = [
                `Dear ${firstName}, your ${borrower.loanType} EMI of ₹${emi} requires attention. Please make your payment or contact our recovery team for assistance.`,
                `Hi ${firstName}, this is a reminder regarding your ${borrower.loanType} EMI of ₹${emi}. Please complete your payment or contact us for repayment assistance.`,
                `${firstName}, your ${borrower.loanType} EMI of ₹${emi} is pending. Please make the payment at your earliest convenience or contact our recovery team for assistance.`,
            ];

            return smsMessages[messageVersion % smsMessages.length];
        }

        const whatsappMessages = [
            `This is a gentle reminder regarding your ${borrower.loanType} EMI of ₹${emi}, which requires attention. If you are facing temporary difficulties, we can help you explore available assistance options.`,
            `Your ${borrower.loanType} EMI of ₹${emi} requires your attention. Please complete the payment or request assistance if you are unable to pay at this time.`,
            `We are reaching out regarding your ${borrower.loanType} EMI of ₹${emi}. If you need help with repayment, our recovery team can assist you with available options.`,
        ];

        return whatsappMessages[messageVersion % whatsappMessages.length];
    };

    const handleRegenerateMessage = () => {
        setMessageVersion((current) => current + 1);
        setMessageStatus(null);
    };

    const handleApproveAndSend = () => {
        setMessageStatus(
            `${messageChannel} message approved and queued for sending.`
        );
    };

    if (loading) {
        return (
            <div className="page-container p-8 text-center">
                Loading borrower details...
            </div>
        );
    }

    if (!borrower) {
        return (
            <div className="page-container p-8 text-center">
                <h2>Borrower Not Found</h2>

                <button
                    className="btn btn-outline mt-4"
                    onClick={() => navigate('/borrowers')}
                >
                    Back to Directory
                </button>
            </div>
        );
    }

    const getRiskVariant = (category: string) => {
        if (category === 'High') return 'danger';
        if (category === 'Medium') return 'warning';
        return 'success';
    };

    const displayRiskScore = mlPrediction?.riskScore ?? borrower.riskScore;
    const displayRiskCategory = mlPrediction?.riskCategory ?? borrower.riskCategory;
    const displayRecommendedAction = mlPrediction?.recommendedAction ?? borrower.recommendedAction;

    const riskVariant = getRiskVariant(displayRiskCategory);
    const firstName = borrower.name.split(' ')[0];
    const emi = borrower.emiAmount.toLocaleString('en-IN');

    return (
        <div className="page-container fade-in detail-layout">
            <div className="detail-header">
                <button
                    className="back-btn"
                    onClick={() => navigate('/borrowers')}
                >
                    <ArrowLeft size={20} />
                    Back to Directory
                </button>

                <div className="detail-actions">
                    <button
                        className="btn btn-outline"
                        onClick={() =>
                            setMessageStatus(
                                'Call request created for the recovery agent.'
                            )
                        }
                    >
                        <Phone size={18} />
                        Call Agent
                    </button>

                    <button
                        className="btn btn-primary"
                        onClick={() =>
                            setMessageStatus(
                                'Notice prepared for this borrower.'
                            )
                        }
                    >
                        <MessageSquare size={18} />
                        Send Notice
                    </button>
                </div>
            </div>

            <div className="detail-grid">
                <div className="detail-sidebar">
                    <Card className="profile-card text-center relative overflow-hidden">
                        <div
                            className={`profile-accent bg-${riskVariant}`}
                        ></div>

                        <div className="avatar-large mx-auto mt-6 mb-4">
                            {borrower.name.charAt(0)}
                        </div>

                        <h2 className="profile-name text-xl font-bold">
                            {borrower.name}
                        </h2>

                        <p className="profile-id text-muted mb-4">
                            {borrower.id}
                        </p>

                        <Badge
                            variant={riskVariant}
                            className="mb-6"
                        >
                            {displayRiskCategory} Risk
                        </Badge>

                        <div className="contact-info border-t pt-4 text-left">
                            <div className="info-row">
                                <Phone
                                    size={16}
                                    className="text-muted"
                                />
                                <span>+91 98765 43210</span>
                            </div>

                            <div className="info-row">
                                <MessageSquare
                                    size={16}
                                    className="text-muted"
                                />
                                <span>
                                    {firstName.toLowerCase()}@email.com
                                </span>
                            </div>
                        </div>
                    </Card>

                    <Card
                        title="Loan Summary"
                        className="mt-6"
                    >
                        <div className="summary-grid">
                            <div className="summary-item">
                                <span className="summary-label">
                                    Loan Type
                                </span>

                                <div className="summary-value flex items-center gap-2">
                                    <FileText
                                        size={16}
                                        className="text-blue"
                                    />
                                    {borrower.loanType}
                                </div>
                            </div>

                            <div className="summary-item">
                                <span className="summary-label">
                                    EMI Amount
                                </span>

                                <div className="summary-value flex items-center gap-2">
                                    <IndianRupee
                                        size={16}
                                        className="text-orange"
                                    />
                                    ₹{emi}
                                </div>
                            </div>

                            <div className="summary-item">
                                <span className="summary-label">
                                    Next Due Date
                                </span>

                                <div className="summary-value flex items-center gap-2">
                                    <Calendar
                                        size={16}
                                        className="text-green"
                                    />
                                    15th Oct 2024
                                </div>
                            </div>

                            <div className="summary-item">
                                <span className="summary-label">
                                    Days Past Due
                                </span>

                                <div
                                    className={`summary-value flex items-center gap-2 ${
                                        borrower.daysPastDue > 0
                                            ? 'text-danger font-medium'
                                            : ''
                                    }`}
                                >
                                    <Clock size={16} />

                                    {borrower.daysPastDue > 0
                                        ? `${borrower.daysPastDue} Days`
                                        : 'On Time'}
                                </div>
                            </div>
                        </div>
                    </Card>
                </div>

                <div className="detail-main">
                    <Card
                        title="Risk Analysis"
                        className="mb-6"
                    >
                        {mlLoading && <p>Generating ML prediction...</p>}

                        {mlError && (
                            <p className="text-danger">
                                ML service unavailable. Showing stored risk information.
                            </p>
                        )}

                        <div className="flex items-center gap-6 mb-8">
                            <div className="risk-score-display">
                                <div
                                    className={`score-ring text-${riskVariant}`}
                                >
                                    <Activity size={32} />

                                    <span className="score-value">
                                        {displayRiskScore}
                                    </span>
                                </div>

                                <span className="score-desc">
                                    Risk Score (out of 100)
                                    {mlLoading && ' · updating…'}
                                </span>
                            </div>

                            <div className="flex-1 max-w-md">
                                <h4 className="mb-3 font-medium text-sm text-secondary uppercase tracking-wider">
                                    Model Assessment
                                </h4>

                                {mlPrediction?.prediction ? (
                                    <p>{mlPrediction.prediction}</p>
                                ) : (
                                    <p className="text-sm text-muted">
                                        {mlLoading
                                            ? 'Generating model assessment...'
                                            : mlError
                                                ? 'Model assessment unavailable. Displaying stored risk information.'
                                                : 'No model assessment available.'}
                                    </p>
                                )}
                            </div>
                        </div>

                        <div className="recommendation-box">
                            <h4>
                                {mlPrediction
                                    ? 'ML Recommended Action'
                                    : 'Stored Recommended Action'}
                            </h4>

                            <p className="font-medium text-blue mb-2">
                                {displayRecommendedAction}
                            </p>
                        </div>
                    </Card>

                    <Card title="Generated Communication Preview">
                        <div className="message-preview-container">
                            <div className="message-tabs">
                                <button
                                    className={`tab ${
                                        messageChannel === 'WhatsApp'
                                            ? 'active'
                                            : ''
                                    }`}
                                    onClick={() => {
                                        setMessageChannel('WhatsApp');
                                        setMessageStatus(null);
                                    }}
                                >
                                    WhatsApp
                                </button>

                                <button
                                    className={`tab ${
                                        messageChannel === 'Email'
                                            ? 'active'
                                            : ''
                                    }`}
                                    onClick={() => {
                                        setMessageChannel('Email');
                                        setMessageStatus(null);
                                    }}
                                >
                                    <Mail size={14} />
                                    Email
                                </button>

                                <button
                                    className={`tab ${
                                        messageChannel === 'SMS'
                                            ? 'active'
                                            : ''
                                    }`}
                                    onClick={() => {
                                        setMessageChannel('SMS');
                                        setMessageStatus(null);
                                    }}
                                >
                                    <Smartphone size={14} />
                                    SMS
                                </button>
                            </div>

                            <div className="message-content">
                                {messageChannel === 'WhatsApp' ? (
                                    <div className="whatsapp-bubble">
                                        <p>Dear {firstName},</p>

                                        <p>
                                            {getCommunicationMessage()}
                                        </p>

                                    </div>
                                ) : messageChannel === 'Email' ? (
                                    <div className="message-text-preview">
                                        <div className="email-preview-header">
                                            <strong>
                                                To:
                                            </strong>{' '}
                                            {firstName.toLowerCase()}@email.com
                                        </div>

                                        <div className="email-preview-header">
                                            <strong>
                                                Subject:
                                            </strong>{' '}
                                            Payment Reminder -{' '}
                                            {borrower.loanType} EMI
                                        </div>

                                        <div className="email-preview-body">
                                            {getCommunicationMessage()
                                                .split('\n')
                                                .map((line, index) => (
                                                    <p key={index}>
                                                        {line || '\u00A0'}
                                                    </p>
                                                ))}
                                        </div>
                                    </div>
                                ) : (
                                    <div className="message-text-preview">
                                        <div className="sms-preview-header">
                                            <Smartphone size={16} />
                                            <span>
                                                SMS to +91 98765 43210
                                            </span>
                                        </div>

                                        <p>
                                            {getCommunicationMessage()}
                                        </p>

                                        <span className="sms-character-count">
                                            {getCommunicationMessage().length}{' '}
                                            characters
                                        </span>
                                    </div>
                                )}
                            </div>

                            <div className="message-footer mt-4 flex justify-end gap-3">
                                <button
                                    className="btn btn-outline text-sm py-1"
                                    onClick={handleRegenerateMessage}
                                >
                                    <RefreshCw size={15} />
                                    Regenerate Message
                                </button>

                                <button
                                    className="btn btn-primary text-sm py-1"
                                    onClick={handleApproveAndSend}
                                >
                                    <Send size={15} />
                                    Approve & Send
                                </button>
                            </div>

                            {messageStatus && (
                                <div className="message-status mt-3">
                                    <CheckCircle2 size={16} />
                                    <span>{messageStatus}</span>
                                </div>
                            )}
                        </div>
                    </Card>

                </div>
            </div>
        </div>
    );
}