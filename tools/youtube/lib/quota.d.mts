export const DAILY: number
export const WARN_AT: number
export function ledgerDir(project: string, home?: string): string
export function projectId(keyItem: { service: string; account: string }): string
export function quotaDay(now?: Date): string
export function readUsed(dir: string, now?: Date): number
export function addUnits(dir: string, method: string, units: number, now?: Date): number
export function quotaWarning(used: number, limit?: number): string | null
