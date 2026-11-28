import { config } from '../config.js';
import { sweepReserve } from '../session/sweep.js';
import { BudgetExceededError, QuotaExceededError, projectUnitsToday } from './api.js';

/**
 * Units the optional YouTube collectors (charts, network) may still spend today: the daily budget, minus what the project
 * spent, minus the reserve one idea-gather needs (the sweep's rule, docs/how-to/find-an-idea.md). Can be negative.
 */
export function headroom(now = new Date()): number {
  return config.ytDailyBudget - projectUnitsToday(now) - sweepReserve(now);
}

/** An error that means no more calls today: the loop stops and keeps what it has instead of failing. */
export const isStop = (e: unknown): boolean => e instanceof BudgetExceededError || e instanceof QuotaExceededError;
