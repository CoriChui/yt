export const RETRY_ARGS: string[]
export const isBlock: (stderr: unknown) => boolean
export interface YtdlpResult {
  status: number | null
  stdout?: string | Buffer | null
  stderr?: string | Buffer | null
  error?: (Error & { code?: string }) | undefined
}
export type Spawn = (bin: string, args: string[], opts?: unknown) => YtdlpResult
export function runYtdlp(
  bin: string,
  args: string[],
  target: string,
  opts?: { spawn?: Spawn; spawnOpts?: unknown; log?: (line: string) => void },
): YtdlpResult
