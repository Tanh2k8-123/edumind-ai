import { evaluateStudentRisk } from './risk-engine';
import { RiskLevel } from '../enums';

describe('evaluateStudentRisk', () => {
  it('returns LOW risk for healthy student metrics', () => {
    const result = evaluateStudentRisk({
      studentId: 's-1',
      courseId: 'c-1',
      totalSessions: 15,
      attendedSessions: 14,
      midtermScore: 8.2,
      assignmentScores: [8.0, 8.5, 8.2, 8.8],
      totalAssignments: 4,
      lateOrMissingCount: 0,
    });

    expect(result.riskLevel).toBe(RiskLevel.LOW);
    expect(result.riskScore).toBe(0);
    expect(result.factors).toHaveLength(0);
  });

  it('returns HIGH risk when attendance, midterm, and submissions are all poor', () => {
    const result = evaluateStudentRisk({
      studentId: 's-2',
      courseId: 'c-1',
      totalSessions: 15,
      attendedSessions: 6, // 40%
      midtermScore: 3.0,
      assignmentScores: [7.5, 6.0, 4.0, 3.0],
      totalAssignments: 5,
      lateOrMissingCount: 3,
    });

    expect(result.riskLevel).toBe(RiskLevel.HIGH);
    expect(result.riskScore).toBeGreaterThanOrEqual(55);
    expect(result.factors.map((f) => f.code)).toEqual(
      expect.arrayContaining([
        'LOW_ATTENDANCE',
        'LOW_MIDTERM_SCORE',
        'LATE_OR_MISSING_SUBMISSIONS',
        'DECLINING_GRADE_TREND',
      ]),
    );
  });

  it('returns MEDIUM risk for moderate warning signs', () => {
    const result = evaluateStudentRisk({
      studentId: 's-3',
      courseId: 'c-1',
      totalSessions: 10,
      attendedSessions: 7, // 70%
      midtermScore: 6.5,
      assignmentScores: [6.5, 6.5, 6.0],
      totalAssignments: 4,
      lateOrMissingCount: 2,
    });

    expect(result.riskLevel).toBe(RiskLevel.MEDIUM);
    expect(result.riskScore).toBeGreaterThanOrEqual(25);
    expect(result.riskScore).toBeLessThan(55);
  });

  it('handles zero sessions and null midterm safely', () => {
    const result = evaluateStudentRisk({
      studentId: 's-4',
      courseId: 'c-1',
      totalSessions: 0,
      attendedSessions: 0,
      midtermScore: null,
      assignmentScores: [],
      totalAssignments: 0,
      lateOrMissingCount: 0,
    });

    expect(result.riskLevel).toBe(RiskLevel.LOW);
    expect(result.attendanceRate).toBe(1);
    expect(result.averageGrade).toBeNull();
  });
});
