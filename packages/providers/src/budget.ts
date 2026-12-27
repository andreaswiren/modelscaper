import {
  type ProviderCapability,
  type ProviderCostEstimate,
  type ProviderEstimateRequest,
  type ProviderInstanceConfig
} from './types';
import type { ProviderRegistry } from './registry';

export interface BudgetPolicy {
  currency: 'USD' | 'EUR' | 'SEK';
  maxPerJobUsd: number;
  maxDailyUsd: number;
  maxMonthlyUsd: number;
  requireManualApprovalForPaid: boolean;
  emergencyStopActive: boolean;
}

export interface BudgetReservation {
  id: string;
  providerInstanceId: string;
  operation: ProviderCapability;
  reservedUsd: number;
  actualUsd?: number;
  status: 'reserved' | 'settled' | 'released';
  createdAt: string;
}

export const DEFAULT_BUDGET_POLICY: BudgetPolicy = {
  currency: 'EUR',
  maxPerJobUsd: 2.0,
  maxDailyUsd: 10.0,
  maxMonthlyUsd: 50.0,
  requireManualApprovalForPaid: true,
  emergencyStopActive: false
};

export function checkBudgetGuard(
  policy: BudgetPolicy,
  estimate: ProviderCostEstimate,
  spentTodayUsd: number,
  spentMonthUsd: number,
  reservedUsd: number
): { allowed: boolean; reason?: string } {
  if (estimate.estimatedUsd === 0) return { allowed: true };
  if (policy.emergencyStopActive) {
    return { allowed: false, reason: 'Emergency stop is active. Paid provider jobs are paused.' };
  }
  if (estimate.estimatedUsd > policy.maxPerJobUsd) {
    return {
      allowed: false,
      reason: `Estimated cost ($${estimate.estimatedUsd.toFixed(2)}) exceeds per-job limit ($${policy.maxPerJobUsd.toFixed(2)}).`
    };
  }
  if (spentTodayUsd + reservedUsd + estimate.estimatedUsd > policy.maxDailyUsd) {
    return {
      allowed: false,
      reason: `Would exceed daily limit ($${policy.maxDailyUsd.toFixed(2)}).`
    };
  }
  if (spentMonthUsd + reservedUsd + estimate.estimatedUsd > policy.maxMonthlyUsd) {
    return {
      allowed: false,
      reason: `Would exceed monthly limit ($${policy.maxMonthlyUsd.toFixed(2)}).`
    };
  }
  return { allowed: true };
}

export function compareProvidersForOperation(
  registry: ProviderRegistry,
  instances: ProviderInstanceConfig[],
  request: ProviderEstimateRequest,
  currency: 'USD' | 'EUR' | 'SEK' = 'EUR'
): ProviderCostEstimate[] {
  const results: ProviderCostEstimate[] = [];
  for (const instance of instances) {
    const adapter = registry.get(instance.adapterId);
    if (!adapter) continue;
    if (!adapter.capabilities(instance).includes(request.operation)) continue;
    results.push(adapter.estimate(instance, request, currency));
  }
  return results.sort((a, b) => a.estimatedUsd - b.estimatedUsd);
}
