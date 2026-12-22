export function readConfigString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}
