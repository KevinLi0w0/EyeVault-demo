import type { Summary } from '../types'

/**
 * Compact longitudinal context for the AI report prompt. Keep it small: the
 * model needs trends and adherence, not every raw trial.
 */
export function buildReportHistory(
  summary: Summary | null,
  fallbackCount = 0,
): Record<string, unknown> {
  if (!summary) {
    return { screeningCount: fallbackCount }
  }
  return {
    screeningCount: summary.screenings.length,
    trainingCount: summary.training.length,
    trainingMinutes: Math.round(
      summary.training.reduce((sum, item) => sum + (item.durationSec || 0), 0) / 60,
    ),
    planCompletion: summary.planCompletion,
    lastScreenings: summary.screenings.slice(0, 12).map((item) => ({
      type: item.type,
      eye: item.eye,
      at: item.completedAt,
      score: item.score,
      lensMode: item.lensMode,
      distanceSource: item.distanceSource,
      metrics: item.metrics,
    })),
    latestReport: summary.latestReport
      ? {
          overallRisk: summary.latestReport.overallRisk,
          headline: summary.latestReport.headline,
          createdAt: summary.latestReport.createdAt,
        }
      : null,
  }
}