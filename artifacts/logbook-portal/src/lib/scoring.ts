import type {
  Customer,
  LoanWithDetails,
  PaymentWithDetails,
  Vehicle,
} from "@workspace/api-client-react";

export interface DecisionTier {
  grade: "A+" | "A" | "B" | "C";
  label: string;
  verdict: string;
  maxLtv: number;
  suggestedRate: number;
  tone: "ok" | "info" | "warn" | "bad";
  badgeCls: string;
  bannerCls: string;
  barCls: string;
}

export interface ScoreFactor {
  name: string;
  score: number; // 0-100
  detail: string;
  tone: "ok" | "info" | "warn" | "bad";
}

export interface BorrowerScorecard {
  tier: DecisionTier;
  suggestedScore: number;
  maxRecommendedLimit: number;
  totalValuation: number;
  factors: ScoreFactor[];
}

export function getDecisionTier(score: number): DecisionTier {
  if (score >= 760) {
    return {
      grade: "A+",
      label: "Prime Borrower",
      verdict: "Auto-approve & fast-track disbursement",
      maxLtv: 70,
      suggestedRate: 3.0,
      tone: "ok",
      badgeCls: "bg-emerald-50 text-emerald-700 ring-emerald-600/25",
      bannerCls: "from-emerald-50/90 via-emerald-50/40 to-white border-emerald-200/80",
      barCls: "bg-emerald-500",
    };
  }
  if (score >= 680) {
    return {
      grade: "A",
      label: "Standard Approval",
      verdict: "Recommended for approval on standard terms",
      maxLtv: 60,
      suggestedRate: 3.5,
      tone: "info",
      badgeCls: "bg-blue-50 text-blue-700 ring-blue-600/25",
      bannerCls: "from-blue-50/90 via-indigo-50/30 to-white border-blue-200/80",
      barCls: "bg-blue-600",
    };
  }
  if (score >= 600) {
    return {
      grade: "B",
      label: "Manual Review",
      verdict: "Approve with reduced LTV & collateral verification",
      maxLtv: 50,
      suggestedRate: 4.2,
      tone: "warn",
      badgeCls: "bg-amber-50 text-amber-800 ring-amber-600/25",
      bannerCls: "from-amber-50/90 via-amber-50/30 to-white border-amber-200/80",
      barCls: "bg-amber-500",
    };
  }
  return {
    grade: "C",
    label: "High Risk",
    verdict: "Decline or escalate to senior credit committee",
    maxLtv: 35,
    suggestedRate: 5.0,
    tone: "bad",
    badgeCls: "bg-rose-50 text-rose-700 ring-rose-600/25",
    bannerCls: "from-rose-50/90 via-rose-50/30 to-white border-rose-200/80",
    barCls: "bg-rose-500",
  };
}

export function evaluateBorrower(
  customer: Customer,
  vehicles: Vehicle[],
  loans: LoanWithDetails[],
  payments: PaymentWithDetails[],
): BorrowerScorecard {
  const tier = getDecisionTier(customer.creditScore);

  const completedPayments = payments.filter((p) => p.status === "completed").length;
  const overdueLoans = loans.filter((l) => l.status === "overdue").length;
  const paidOffLoans = loans.filter((l) => l.status === "paid_off").length;
  const activeLoans = loans.filter(
    (l) => l.status === "active" || l.status === "overdue",
  );
  const outstanding = activeLoans.reduce((s, l) => s + l.remainingBalance, 0);
  const totalValuation = vehicles.reduce((s, v) => s + v.valuationAmount, 0);
  const vaultCount = vehicles.filter(
    (v) =>
      v.logbookCustodyStatus === "in_vault" ||
      v.logbookCustodyStatus === "under_lien",
  ).length;
  const activeTrackers = vehicles.filter((v) => v.trackerStatus === "active").length;

  // 1. Repayment track record (0-100)
  let repaymentScore = 72;
  repaymentScore += Math.min(20, completedPayments * 5);
  repaymentScore += paidOffLoans * 12;
  repaymentScore -= overdueLoans * 38;
  repaymentScore = Math.max(15, Math.min(100, repaymentScore));
  const repaymentDetail =
    overdueLoans > 0
      ? `${overdueLoans} overdue account${overdueLoans > 1 ? "s" : ""} weighing on standing`
      : paidOffLoans > 0
        ? `${paidOffLoans} settled loan${paidOffLoans > 1 ? "s" : ""} & ${completedPayments} verified payments`
        : completedPayments > 0
          ? `${completedPayments} on-time completed repayment${completedPayments > 1 ? "s" : ""}`
          : "No repayment history yet — neutral baseline";

  // 2. Collateral strength (0-100)
  let collateralScore = vehicles.length > 0 ? 55 : 25;
  if (totalValuation >= 4000000) collateralScore += 25;
  else if (totalValuation >= 2000000) collateralScore += 18;
  else if (totalValuation > 0) collateralScore += 10;
  if (vaultCount > 0) collateralScore += 12;
  if (activeTrackers > 0) collateralScore += 8;
  collateralScore = Math.max(20, Math.min(100, collateralScore));
  const collateralDetail =
    vehicles.length === 0
      ? "No pledged vehicle registered yet"
      : `${vehicles.length} vehicle${vehicles.length > 1 ? "s" : ""} · ${vaultCount} logbook${vaultCount === 1 ? "" : "s"} secured · ${activeTrackers} GPS live`;

  // 3. KYC & Identity (0-100)
  const kycScore =
    customer.kycStatus === "verified"
      ? 95
      : customer.kycStatus === "pending"
        ? 60
        : 25;
  const kycDetail =
    customer.kycStatus === "verified"
      ? "National ID & contact verified for disbursement"
      : customer.kycStatus === "pending"
        ? "KYC verification still pending review"
        : "Account flagged — requires compliance clearance";

  // 4. Debt-to-Collateral ratio (0-100)
  const exposureRatio =
    totalValuation > 0 ? (outstanding / totalValuation) * 100 : outstanding > 0 ? 100 : 0;
  const exposureScore =
    exposureRatio === 0
      ? 95
      : exposureRatio <= 45
        ? 88
        : exposureRatio <= 65
          ? 70
          : exposureRatio <= 80
            ? 48
            : 25;
  const exposureDetail =
    totalValuation === 0
      ? "No valuation on file to calculate headroom"
      : `${exposureRatio.toFixed(0)}% of collateral value currently utilized`;

  const weighted =
    repaymentScore * 0.35 +
    collateralScore * 0.25 +
    kycScore * 0.2 +
    exposureScore * 0.2;
  const suggestedScore = Math.round(300 + (weighted / 100) * 550);

  const maxRecommendedLimit = Math.max(
    0,
    Math.round((totalValuation * (tier.maxLtv / 100)) - outstanding),
  );

  const toTone = (s: number): "ok" | "info" | "warn" | "bad" =>
    s >= 80 ? "ok" : s >= 62 ? "info" : s >= 45 ? "warn" : "bad";

  return {
    tier,
    suggestedScore: Math.max(300, Math.min(850, suggestedScore)),
    maxRecommendedLimit,
    totalValuation,
    factors: [
      {
        name: "Repayment track record",
        score: repaymentScore,
        detail: repaymentDetail,
        tone: toTone(repaymentScore),
      },
      {
        name: "Collateral strength",
        score: collateralScore,
        detail: collateralDetail,
        tone: toTone(collateralScore),
      },
      {
        name: "KYC & identity",
        score: kycScore,
        detail: kycDetail,
        tone: toTone(kycScore),
      },
      {
        name: "Exposure headroom",
        score: exposureScore,
        detail: exposureDetail,
        tone: toTone(exposureScore),
      },
    ],
  };
}
