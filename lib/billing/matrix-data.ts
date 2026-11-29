import { prisma } from "@/lib/prisma";
import { MATRIX_ROWS, TIERS } from "./feature-matrix";
import type { MatrixRow } from "@/components/platform/billing/FeatureMatrixClient";

export async function loadMatrixRows(): Promise<MatrixRow[]> {
  const flags = await prisma.featureFlag.findMany();
  return MATRIX_ROWS.map((r) => {
    const cells = {} as MatrixRow["cells"];
    for (const t of TIERS) {
      const f = flags.find((x) => x.tier === t && x.featureKey === r.key);
      cells[t] = { enabled: f?.enabled ?? false, numericLimit: f?.numericLimit ?? null };
    }
    return { key: r.key, label: r.label, kind: r.kind, unit: r.unit, core: r.core, cells };
  });
}
