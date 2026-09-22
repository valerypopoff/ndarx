export interface SupplyChainComponent {
  ecosystem: string;
  name: string;
  version: string;
  license?: string | null;
  source?: string;
}

export function npmPurl(name: string, version: string): string;

export function checkoutCommitTimestamp(root: string): string;

export function assertReviewedLicense(component: SupplyChainComponent): void;

export function nonDevCargoDependencyIds(cargoMetadata: {
  workspace_members: string[];
  resolve: {
    nodes: Array<{
      id: string;
      deps: Array<{
        pkg: string;
        dep_kinds: Array<{ kind: string | null }>;
      }>;
    }>;
  };
}): Set<string>;

export function generateSupplyChainArtifacts(options?: {
  root?: string;
  outputDirectory?: string;
}): Promise<{
  componentCount: number;
  outputDirectory: string;
}>;
