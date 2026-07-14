export const ALLOWED_COMPATIBILITY_STATUSES: readonly [
  'exists',
  'supported subset',
  'parity-tested',
  'intentional analogue',
  'stub',
  'unsupported',
];

export interface Tier1ManifestValidationReport {
  errors: string[];
  operationCount: number;
  statusCounts: Record<string, number>;
}

export function validateTier1ManifestData(
  manifest: unknown,
  options?: { root?: string },
): Tier1ManifestValidationReport;

export function validateTier1Manifest(options?: {
  root?: string;
  manifestPath?: string;
}): Tier1ManifestValidationReport;
