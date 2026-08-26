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
  randomizedCaseCount: number;
}

export interface RandomizedAlphaValidationReport {
  errors: string[];
  caseCount: number;
  familyCount: number;
}

export function validateTier1ManifestData(
  manifest: unknown,
  options?: { root?: string },
): Tier1ManifestValidationReport;

export function validateTier1Manifest(options?: {
  root?: string;
  manifestPath?: string;
}): Tier1ManifestValidationReport;

export function validateRandomizedAlphaContractData(
  manifest: unknown,
  corpus: unknown,
  options?: {
    testSource?: string | null;
    directCorpus?: unknown;
  },
): RandomizedAlphaValidationReport;
