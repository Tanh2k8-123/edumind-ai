import { RiskLevel } from '../enums';
import { RiskFactor } from '../schemas';

export interface StudentCourseMetrics {
  studentId: string;
  courseId: string;
  totalSessions: number;
  attendedSessions: number;
  midtermScore: number | null; // 0..10 scale
  assignmentScores: number[]; // chronological, 0..10 scale
  totalAssignments: number;
  lateOrMissingCount: number;
}

export interface RiskRuleThresholds {
  minAttendanceRate: number; // default 0.8 (80%)
  minMidtermScore: number; // default 5.0 / 10
  maxLateOrMissing: number; // default 2
  minTrendDrop: number; // default 1.5 points drop
}

export interface RiskEvaluationResult {
  studentId: string;
  courseId: string;
  riskScore: number; // 0..100
  riskLevel: RiskLevel;
  attendanceRate: number;
  averageGrade: number | null;
  factors: RiskFactor[];
}

export const DEFAULT_RISK_THRESHOLDS: RiskRuleThresholds = {
  minAttendanceRate: 0.8,
  minMidtermScore: 5.0,
  maxLateOrMissing: 2,
  minTrendDrop: 1.5,
};

/**
 * Deterministic weighted risk scoring engine.
 * Deliberately separated from LLM inference so risk classification is transparent,
 * auditable, reproducible, and free of LLM hallucination.
 *
 * Weights sum to 100:
 *  - Attendance deficit:       35 pts
 *  - Midterm score deficit:    35 pts
 *  - Late/missing submissions: 20 pts
 *  - Declining grade trend:    10 pts
 */
export function evaluateStudentRisk(
  metrics: StudentCourseMetrics,
  thresholds: RiskRuleThresholds = DEFAULT_RISK_THRESHOLDS,
): RiskEvaluationResult {
  const factors: RiskFactor[] = [];

  // 1. Attendance factor (weight 35)
  const attendanceRate =
    metrics.totalSessions > 0 ? metrics.attendedSessions / metrics.totalSessions : 1;
  if (attendanceRate < thresholds.minAttendanceRate) {
    const deficitRatio = Math.min(
      1,
      (thresholds.minAttendanceRate - attendanceRate) / thresholds.minAttendanceRate,
    );
    // Floor at 40% of weight once threshold is crossed, scaling linearly up to 100%
    const contribution = Number((35 * (0.4 + 0.6 * deficitRatio)).toFixed(2));
    factors.push({
      code: 'LOW_ATTENDANCE',
      label: `Attendance rate ${(attendanceRate * 100).toFixed(1)}% is below ${(thresholds.minAttendanceRate * 100).toFixed(0)}% threshold`,
      observedValue: Number((attendanceRate * 100).toFixed(1)),
      threshold: Number((thresholds.minAttendanceRate * 100).toFixed(0)),
      weight: 35,
      contribution,
    });
  }

  // 2. Midterm score factor (weight 35)
  if (metrics.midtermScore !== null && metrics.midtermScore < thresholds.minMidtermScore) {
    const deficitRatio = Math.min(
      1,
      (thresholds.minMidtermScore - metrics.midtermScore) / thresholds.minMidtermScore,
    );
    const contribution = Number((35 * (0.45 + 0.55 * deficitRatio)).toFixed(2));
    factors.push({
      code: 'LOW_MIDTERM_SCORE',
      label: `Midterm score ${metrics.midtermScore.toFixed(1)}/10 is below ${thresholds.minMidtermScore.toFixed(1)}`,
      observedValue: Number(metrics.midtermScore.toFixed(2)),
      threshold: thresholds.minMidtermScore,
      weight: 35,
      contribution,
    });
  }

  // 3. Late / missing submissions factor (weight 20)
  if (metrics.lateOrMissingCount >= thresholds.maxLateOrMissing) {
    const denominator = Math.max(metrics.totalAssignments, thresholds.maxLateOrMissing + 2);
    const ratio = Math.min(1, metrics.lateOrMissingCount / denominator);
    const contribution = Number((20 * (0.5 + 0.5 * ratio)).toFixed(2));
    factors.push({
      code: 'LATE_OR_MISSING_SUBMISSIONS',
      label: `${metrics.lateOrMissingCount} late or missing submissions (threshold >= ${thresholds.maxLateOrMissing})`,
      observedValue: metrics.lateOrMissingCount,
      threshold: thresholds.maxLateOrMissing,
      weight: 20,
      contribution,
    });
  }

  // 4. Declining grade trend factor (weight 10)
  let averageGrade: number | null = null;
  if (metrics.assignmentScores.length > 0) {
    const sum = metrics.assignmentScores.reduce((acc, s) => acc + s, 0);
    averageGrade = Number((sum / metrics.assignmentScores.length).toFixed(2));
  }
  if (metrics.assignmentScores.length >= 3) {
    const mid = Math.floor(metrics.assignmentScores.length / 2);
    const firstHalf = metrics.assignmentScores.slice(0, mid);
    const secondHalf = metrics.assignmentScores.slice(mid);
    const firstAvg = firstHalf.reduce((a, b) => a + b, 0) / firstHalf.length;
    const secondAvg = secondHalf.reduce((a, b) => a + b, 0) / secondHalf.length;
    const drop = firstAvg - secondAvg;
    if (drop >= thresholds.minTrendDrop) {
      const contribution = Number(Math.min(10, 5 + (drop - thresholds.minTrendDrop) * 2).toFixed(2));
      factors.push({
        code: 'DECLINING_GRADE_TREND',
        label: `Recent assignment average dropped by ${drop.toFixed(1)} points (${firstAvg.toFixed(1)} -> ${secondAvg.toFixed(1)})`,
        observedValue: Number(drop.toFixed(2)),
        threshold: thresholds.minTrendDrop,
        weight: 10,
        contribution,
      });
    }
  }

  const rawScore = factors.reduce((sum, f) => sum + f.contribution, 0);
  const riskScore = Math.min(100, Math.round(rawScore));

  let riskLevel: RiskLevel = RiskLevel.LOW;
  if (riskScore >= 55) {
    riskLevel = RiskLevel.HIGH;
  } else if (riskScore >= 25) {
    riskLevel = RiskLevel.MEDIUM;
  }

  return {
    studentId: metrics.studentId,
    courseId: metrics.courseId,
    riskScore,
    riskLevel,
    attendanceRate: Number(attendanceRate.toFixed(4)),
    averageGrade,
    factors,
  };
}
