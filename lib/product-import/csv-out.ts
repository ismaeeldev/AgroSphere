import { prisma } from "@/lib/prisma";
import { likeLiteral } from "@/lib/dashboard-list-params";
import { withTenantContext } from "@/lib/auth-db";
import { escapeCsvCell, generateCsv } from "@/lib/csv";
import { matchesStockFilter } from "@/lib/low-stock";
import { FAILURE_COLUMN, TEMPLATE_COLUMNS } from "./constants";
import * as db from "./db";

// Module 12.1 - CSV output: template, streaming catalog export, streaming rejected-rows report.
// All use lib/csv.ts escaping (RFC 4180 quoting, formula-injection guard) and a UTF-8 BOM.

const BOM = "﻿";
const EOL = "\r\n";
const line = (cells: (string | number | boolean | null | undefined)[]) => cells.map((c) => escapeCsvCell(c)).join(",") + EOL;
const encoder = new TextEncoder();

export function templateCsv(): string {
  const example = {
    name: "Neem Oil 250ml",
    description: "Cold pressed neem oil concentrate for organic pest control on vegetables fruit trees and ornamentals. Mix with water and spray in the evening.",
    price: "12.50",
    currency: "USD",
    category: "Pesticides",
    stock: "40",
    sku: "NEEM-250",
    roleTag: "pest",
    isActive: "true",
    regulatoryClass: "general_use",
    labelDocumentUrl: "",
    requiresApplicatorCredential: "false",
    imageUrls: "https://example.com/images/neem-front.jpg|https://example.com/images/neem-back.jpg",
    registrationNumber: "",
    registrationCountry: "",
    activeIngredient: "Azadirachtin",
    formulation: "EC",
  } as Record<string, string>;
  return generateCsv([example], TEMPLATE_COLUMNS.map((c) => ({ header: c, value: (r: Record<string, string>) => r[c] })));
}

export interface ExportFilters {
  search?: string;
  categoryId?: string;
  status?: "active" | "inactive" | "archived";
  stock?: "in_stock" | "low_stock" | "out_of_stock";
  regulatoryClass?: "general_use" | "restricted_use";
}

const STATUS = ["active", "inactive", "archived"];
const STOCK = ["in_stock", "low_stock", "out_of_stock"];
const REG = ["general_use", "restricted_use"];

/** Same filter vocabulary as the Product list (ProductsListClient); unknown values are ignored. */
export function parseExportFilters(sp: URLSearchParams): ExportFilters {
  const pick = <T extends string>(k: string, allowed: string[]) => {
    const v = sp.get(k);
    return v && allowed.includes(v) ? (v as T) : undefined;
  };
  const search = sp.get("search")?.trim().slice(0, 200);
  const category = sp.get("category");
  return {
    search: search || undefined,
    categoryId: category && category !== "all" ? category.slice(0, 64) : undefined,
    status: pick<"active" | "inactive" | "archived">("status", STATUS),
    stock: pick<"in_stock" | "low_stock" | "out_of_stock">("stock", STOCK),
    regulatoryClass: pick<"general_use" | "restricted_use">("regulatory", REG),
  };
}

const PAGE = 500;

/** Cursor-paginated (id keyset) product stream; memory is bounded by one page regardless of catalog size. */
export function exportCsvStream(tenantId: string, filters: ExportFilters, pageSize = PAGE): ReadableStream<Uint8Array> {
  let cursor: string | undefined;
  let started = false;
  let finished = false;
  let defaultThreshold: number | null = null;
  let names = new Map<string, string>();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (finished) return controller.close();
      if (!started) {
        started = true;
        controller.enqueue(encoder.encode(BOM + line([...TEMPLATE_COLUMNS])));
        const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { defaultLowStockThreshold: true } });
        defaultThreshold = t?.defaultLowStockThreshold ?? 5;
        names = new Map((await db.categoriesForTenant(tenantId)).map((c) => [c.id, c.name]));
        return;
      }
      const stockFilter = filters.stock;
      const fetchPage = () => withTenantContext(tenantId, async (tx) => {
        const products = await tx.product.findMany({
            where: {
              tenantId,
              ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
              ...(filters.regulatoryClass ? { regulatoryClass: filters.regulatoryClass } : {}),
              ...(filters.search ? { name: { contains: likeLiteral(filters.search), mode: "insensitive" as const } } : {}),
              ...(filters.status === "archived" ? { archivedAt: { not: null } } : {}),
              ...(filters.status === "active" ? { archivedAt: null, isActive: true } : {}),
              ...(filters.status === "inactive" ? { archivedAt: null, isActive: false } : {}),
            },
            orderBy: { id: "asc" },
            take: pageSize,
            ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        });
        return { products };
      });
      // One retry: a pooled-connection hiccup must not truncate a large download.
      const rows = await fetchPage().catch(() => fetchPage());
      if (rows.products.length === 0) {
        finished = true;
        return controller.close();
      }
      cursor = rows.products[rows.products.length - 1].id;
      if (rows.products.length < pageSize) finished = true;
      let out = "";
      for (const p of rows.products) {
        if (stockFilter && !matchesStockFilter(p, stockFilter, defaultThreshold ?? 5)) continue;
        out += line([
          p.name, p.description, Number(p.price).toFixed(2), p.currency, names.get(p.categoryId) ?? "", p.stock, p.sku ?? "",
          p.roleTag ?? "", p.isActive, p.regulatoryClass, p.approvedLabelUrl ?? "", p.requiresApplicatorCredential, p.images.join("|"),
          p.registrationNumber ?? "", p.registrationCountry ?? "", p.activeIngredient ?? "", p.formulation ?? "",
        ]);
      }
      if (out) controller.enqueue(encoder.encode(out));
      if (finished) controller.close();
    },
  });
}

/** Original columns exactly as uploaded (so the file re-uploads as-is) plus a trailing failureReason column. */
export function rejectedCsvStream(tenantId: string, jobId: string, headers: string[], pageSize = PAGE): ReadableStream<Uint8Array> {
  let after = 0;
  let started = false;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (!started) {
        started = true;
        controller.enqueue(encoder.encode(BOM + line([...headers, FAILURE_COLUMN])));
        return;
      }
      const rows = await db.failedRowsAfter(tenantId, jobId, after, pageSize);
      if (rows.length === 0) return controller.close();
      after = rows[rows.length - 1].rowNumber;
      let out = "";
      for (const r of rows) {
        const cells = r.cells as string[];
        const padded = headers.map((_, i) => cells[i] ?? "");
        out += line([...padded, r.failureReason ?? ""]);
      }
      controller.enqueue(encoder.encode(out));
    },
  });
}
