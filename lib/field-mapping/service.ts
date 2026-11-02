import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import { prisma } from "@/lib/prisma";
import {
  MAX_FIELDS_PER_CUSTOMER, isGeoJsonPolygon, polygonAreaAcres, polygonPerimeterMeters,
  simulateAnalysis, toGeoJsonPolygon, type FieldDTO, type LatLng, type SimulatedAnalysis,
} from "./shared";

// Module 10.4 - FieldData persistence. Every row has a non-null customerId (SRS 4.11 resolution).
// Reads/writes are scoped by (tenantId, customerId) AND run under withTenantContext (RLS).

export class FieldLimitError extends Error {}

type Row = Prisma.FieldDataGetPayload<object>;
function toDTO(r: Row): FieldDTO {
  return {
    id: r.id, name: r.name, boundary: r.boundary as unknown as FieldDTO["boundary"],
    areaAcres: Number(r.areaAcres), perimeter: Number(r.perimeter),
    simulatedAnalysis: r.simulatedAnalysis as unknown as SimulatedAnalysis, createdAt: r.createdAt.toISOString(),
  };
}

export async function addFieldData(
  tenantId: string, customerId: string, params: { name: string; points: LatLng[] }
): Promise<FieldDTO> {
  const { points } = params;
  // Fast path (no lock): a customer already at the cap gets 409 at once instead of queueing behind the lock.
  const existing = await withTenantContext(tenantId, (tx) => tx.fieldData.count({ where: { tenantId, customerId } }));
  if (existing >= MAX_FIELDS_PER_CUSTOMER) throw new FieldLimitError();
  // Same RLS context as withTenantContext, but with a longer queue/timeout budget: concurrent saves by
  // ONE customer are serialised by the advisory lock below and each waits its turn on a remote DB.
  const row = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
    // Atomic cap: a per-(tenant, customer) advisory lock is held until this transaction ends, so
    // concurrent saves by one customer queue up. The guarded INSERT ... SELECT runs as a NEW statement
    // after the lock is granted (READ COMMITTED => fresh snapshot, sees rows committed by earlier
    // waiters), and inserts nothing once the customer already has MAX_FIELDS_PER_CUSTOMER rows.
    // Only 2 statements inside the lock keeps the queue short on a remote database.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"field-cap:" + tenantId + ":" + customerId}))`;
    const boundary = JSON.stringify(toGeoJsonPolygon(points));
    const areaAcres = Math.max(0.01, Number(polygonAreaAcres(points).toFixed(2)));
    const perimeter = Math.max(0.01, Number(polygonPerimeterMeters(points).toFixed(2)));
    const analysis = JSON.stringify(simulateAnalysis(points));
    const rows = await tx.$queryRaw<Row[]>`
      INSERT INTO "FieldData" ("id","tenantId","customerId","name","boundary","areaAcres","perimeter","simulatedAnalysis")
      SELECT ${randomUUID()}::text, ${tenantId}::text, ${customerId}::text, ${params.name}::text, ${boundary}::jsonb, ${areaAcres}::numeric, ${perimeter}::numeric, ${analysis}::jsonb
      WHERE (SELECT count(*) FROM "FieldData" WHERE "tenantId" = ${tenantId} AND "customerId" = ${customerId}) < ${MAX_FIELDS_PER_CUSTOMER}::int
      RETURNING *`;
    if (rows.length === 0) throw new FieldLimitError();
    return rows[0];
  }, { maxWait: 60_000, timeout: 60_000 });
  return toDTO(row);
}

export async function getFieldsForCustomer(tenantId: string, customerId: string): Promise<FieldDTO[]> {
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.fieldData.findMany({ where: { tenantId, customerId }, orderBy: { createdAt: "desc" } })
  );
  return rows.filter((r) => isGeoJsonPolygon(r.boundary)).map(toDTO);
}

export async function getFieldForCustomer(tenantId: string, customerId: string, id: string): Promise<FieldDTO | null> {
  const r = await withTenantContext(tenantId, (tx) => tx.fieldData.findFirst({ where: { id, tenantId, customerId } }));
  return r && isGeoJsonPolygon(r.boundary) ? toDTO(r) : null;
}

/** Genuine hard delete; false when not found / not the caller's (indistinguishable -> 404). */
export async function deleteFieldData(tenantId: string, customerId: string, id: string): Promise<boolean> {
  const res = await withTenantContext(tenantId, (tx) => tx.fieldData.deleteMany({ where: { id, tenantId, customerId } }));
  return res.count > 0;
}
