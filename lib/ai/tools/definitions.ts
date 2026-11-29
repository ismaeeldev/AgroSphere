import { pickByName } from "@/lib/ai/tools/pick-match";
import { z } from "zod";
import { withTenantContext } from "@/lib/auth-db";
import { likeLiteral } from "@/lib/dashboard-list-params";
import { SEVERITY_LEVELS } from "@/lib/dosage/shared";
import { computeServerDosePlan } from "@/lib/dosage/storefront";
import { ORDER_STATUS_LABELS } from "@/lib/orders/transitions";
import { isLowStock } from "@/lib/low-stock";
import type { ToolDef, ToolName, ToolOutcome } from "./types";

// The six read-only tools. NONE of the schemas has a tenant / user / customer field: identity comes from ToolContext.
// Each returns small, PII-minimised objects (no phone / email / address / staff notes / payment ids).

const text = (max: number) => z.string().trim().min(1).max(max);
const LIVE = { isActive: true, archivedAt: null } as const;

export const STOCK_COUNT_BAND = 20;
/** F-2713: the same low-stock rule as the product page and dashboard (product override, else the store default). */
function stockLabel(stock: number, productThreshold?: number | null, tenantDefault = 5): "in_stock" | "low_stock" | "out_of_stock" {
  return stock <= 0 ? "out_of_stock" : isLowStock(stock, productThreshold, tenantDefault) ? "low_stock" : "in_stock";
}
async function tenantLowStockDefault(tx: { tenant: { findUnique(a: { where: { id: string }; select: { defaultLowStockThreshold: true } }): Promise<{ defaultLowStockThreshold: number } | null> } }, tenantId: string): Promise<number> {
  return (await tx.tenant.findUnique({ where: { id: tenantId }, select: { defaultLowStockThreshold: true } }))?.defaultLowStockThreshold ?? 5;
}

/** Splits a free-text query into up to 4 literal search terms (>= 3 chars), for OR-matching with in-memory ranking. */
export function searchTerms(q: string): string[] {
  const seen = new Set<string>();
  for (const t of q.toLowerCase().split(/[^\p{L}\p{N}]+/u)) if (t.length >= 3) seen.add(t);
  return [...seen].slice(0, 4);
}

// ---- search_documents -------------------------------------------------------------------------------------
const searchDocumentsSchema = z.object({ query: text(300).describe("What to look up in the store's documents, in the farmer's own words.") }).strict();

export const searchDocuments: ToolDef<typeof searchDocumentsSchema> = {
  name: "search_documents",
  description: "Search this store's uploaded documents (product guides, labels, FAQs). Use for how-to, usage, safety and policy questions.",
  schema: searchDocumentsSchema,
  async run(ctx, args): Promise<ToolOutcome> {
    const embedding = await ctx.embed(args.query);
    const chunks = (await ctx.retrieve(ctx.tenantId, embedding, { query: args.query, embed: ctx.embed })).filter((c) => !!c.id).slice(0, 4);
    const seen = new Map<string, string>();
    for (const c of chunks) if (!seen.has(c.documentId)) seen.set(c.documentId, c.documentName);
    return {
      ok: true,
      paidCostUsd: 0.00002,
      data: {
        excerpts: chunks.map((c, i) => ({ n: i + 1, document: c.documentName, text: c.content.slice(0, 700), ...(c.content.length > 700 ? { truncated: true } : {}) })), // F-3302: say so when an excerpt is cut
        note: chunks.length ? undefined : "No relevant excerpt found.",
      },
      chunkIds: chunks.map((c) => c.id),
      sources: [...seen].map(([documentId, name]) => ({ documentId, name })),
    };
  },
};

// ---- search_products --------------------------------------------------------------------------------------
const searchProductsSchema = z
  .object({
    query: text(120).describe("Product name, active ingredient, pest or problem, e.g. 'glyphosate' or 'aphids on cotton'."),
    crop: text(60).optional().describe("Optional crop the farmer grows."),
    maxPrice: z.number().positive().max(1_000_000).optional().describe("Optional price ceiling."),
  })
  .strict();

export const searchProducts: ToolDef<typeof searchProductsSchema> = {
  name: "search_products",
  description: "Search this store's live products by name, active ingredient, crop or problem. Returns price, stock status and a product link.",
  schema: searchProductsSchema,
  async run(ctx, args): Promise<ToolOutcome> {
    const terms = [...new Set([...searchTerms(args.query), ...(args.crop ? searchTerms(args.crop) : [])])];
    if (!terms.length) return { ok: false, error: "Query too short; use at least one word of 3 letters." };
    const { rows, lowDefault } = await withTenantContext(ctx.tenantId, async (tx) => ({ lowDefault: await tenantLowStockDefault(tx, ctx.tenantId), rows: await
      tx.product.findMany({
        where: {
          tenantId: ctx.tenantId,
          ...LIVE,
          ...(args.maxPrice !== undefined ? { price: { lte: args.maxPrice } } : {}),
          OR: terms.flatMap((t) => [
            { name: { contains: likeLiteral(t), mode: "insensitive" as const } },
            { description: { contains: likeLiteral(t), mode: "insensitive" as const } },
            { category: { is: { name: { contains: likeLiteral(t), mode: "insensitive" as const } } } },
          ]),
        },
        select: { id: true, name: true, description: true, price: true, currency: true, stock: true, lowStockThreshold: true, regulatoryClass: true, requiresApplicatorCredential: true, category: { select: { name: true } } },
        take: 40,
      }) }),
    );
    const scored = rows
      .map((p) => {
        const hay = `${p.name} ${p.description} ${p.category.name}`.toLowerCase();
        const nameHay = p.name.toLowerCase();
        return { p, score: terms.reduce((s, t) => s + (hay.includes(t) ? 1 : 0) + (nameHay.includes(t) ? 2 : 0), 0) };
      })
      .sort((a, b) => b.score - a.score || a.p.name.localeCompare(b.p.name))
      .slice(0, 5);
    return {
      ok: true,
      data: {
        products: scored.map(({ p }) => ({
          id: p.id,
          name: p.name,
          category: p.category.name,
          price: p.price.toString(),
          currency: p.currency,
          stock: stockLabel(p.stock, p.lowStockThreshold, lowDefault),
          about: p.description.slice(0, 220),
          link: `/products/${p.id}`,
          // F-2711: restricted-use products are only sold to licensed applicators; the model must say so instead of presenting them like any other product.
          ...(p.regulatoryClass === "restricted_use" ? { restrictedUse: true, licenceRequired: p.requiresApplicatorCredential, notice: "Restricted-use product: sold only with a valid applicator licence; the label and a licensed applicator apply." } : {}),
        })),
        note: scored.length ? (scored.some(({ p }) => p.regulatoryClass === "restricted_use") ? "Some results are restricted-use products: tell the farmer a licence is required and never suggest buying one without it." : undefined) : "No matching product in this store.",
      },
      products: scored.map(({ p }) => ({ productId: p.id, name: p.name })),
    };
  },
};

// ---- check_stock ------------------------------------------------------------------------------------------
const checkStockSchema = z
  .object({
    productId: z.string().trim().min(1).max(60).optional().describe("Product id from a previous search_products result."),
    productName: text(120).optional().describe("Product name when no id is known."),
  })
  .strict()
  .refine((v) => !!v.productId || !!v.productName, { message: "productId or productName is required" });

export const checkStock: ToolDef<typeof checkStockSchema> = {
  name: "check_stock",
  description: "Check whether one product is in stock in this store.",
  schema: checkStockSchema,
  async run(ctx, args): Promise<ToolOutcome> {
    const select = { id: true, name: true, stock: true, lowStockThreshold: true, price: true, currency: true } as const;
    const { found, lowDefault } = await withTenantContext(ctx.tenantId, async (tx) => {
      const lowDefault = await tenantLowStockDefault(tx, ctx.tenantId);
      if (args.productId) {
        const byId = await tx.product.findFirst({ where: { id: args.productId, tenantId: ctx.tenantId, ...LIVE }, select });
        if (byId) return { found: byId, lowDefault };
      }
      if (args.productName)
        return { lowDefault, found: await tx.product.findFirst({
          where: { tenantId: ctx.tenantId, ...LIVE, name: { contains: likeLiteral(args.productName), mode: "insensitive" } },
          orderBy: { name: "asc" },
          select,
        }) };
      return { found: null, lowDefault };
    });
    if (!found) return { ok: false, error: "No such product in this store." };
    return {
      ok: true,
      data: {
        id: found.id,
        name: found.name,
        stock: stockLabel(found.stock, found.lowStockThreshold, lowDefault),
        unitsAvailable: found.stock > STOCK_COUNT_BAND ? `more than ${STOCK_COUNT_BAND}` : found.stock, // F-2713: a coarse band, not exact inventory for any visitor
        price: found.price.toString(),
        currency: found.currency,
        link: `/products/${found.id}`,
      },
      products: [{ productId: found.id, name: found.name }],
    };
  },
};

// ---- order_status -----------------------------------------------------------------------------------------
const orderStatusSchema = z
  .object({
    orderNumber: z
      .string()
      .trim()
      .regex(/^#?[A-Za-z0-9]{8}$/, "order number is the 8 characters shown in the order, like #AB12CD34")
      .describe("The customer's order number, e.g. #AB12CD34."),
  })
  .strict();

export const orderStatus: ToolDef<typeof orderStatusSchema> = {
  name: "order_status",
  description: "Look up the status of the signed-in customer's OWN order by its order number. Not available to visitors who are not logged in.",
  schema: orderStatusSchema,
  async run(ctx, args): Promise<ToolOutcome> {
    const customerId = ctx.customerId;
    if (!customerId) return { ok: false, loginRequired: true, error: "The customer is not logged in. Ask them to log in to see their orders." };
    const suffix = args.orderNumber.replace(/^#/, "").toLowerCase();
    const found = await withTenantContext(ctx.tenantId, (tx) =>
      tx.order.findMany({
        // customerId comes from the SESSION; a number that belongs to anybody else simply does not match.
        // F-2724: the full 8-character displayed number only; two orders sharing it are reported as ambiguous, never guessed.
        where: { tenantId: ctx.tenantId, customerId, id: { endsWith: suffix } },
        take: 2,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          status: true,
          total: true,
          currency: true,
          createdAt: true,
          items: { select: { name: true, quantity: true }, take: 6 },
        },
      }),
    );
    if (found.length > 1) return { ok: false, error: "More than one order matches that number. Ask the customer to open the order in their account, or to contact the store." };
    const order = found[0];
    if (!order) return { ok: false, error: "No order with that number was found on this account." };
    return {
      ok: true,
      data: {
        orderNumber: `#${order.id.slice(-8).toUpperCase()}`,
        status: ORDER_STATUS_LABELS[order.status],
        total: order.total.toString(),
        currency: order.currency,
        placedOn: order.createdAt.toISOString().slice(0, 10),
        items: order.items.map((i) => ({ name: i.name, quantity: i.quantity })),
      },
    };
  },
};

// ---- dose_calculator --------------------------------------------------------------------------------------
const doseSchema = z
  .object({
    product: text(120).describe("Product name (it must have a dosage set up by the store)."),
    crop: text(60).describe("The crop, as the store lists it."),
    severity: z.enum(SEVERITY_LEVELS).describe("How bad the problem is."),
    areaAcres: z.number().min(0.1).max(100_000).describe("Field area in acres."),
  })
  .strict();

export const doseCalculator: ToolDef<typeof doseSchema> = {
  name: "dose_calculator",
  description: "Work out how much of a product to use from the store's VERIFIED dosage settings, with the same engine as the Precision Dose page (label maximum, packs). If guidance is not verified it refuses; never estimate a dose yourself.",
  schema: doseSchema,
  async run(ctx, args): Promise<ToolOutcome> {
    const data = await withTenantContext(ctx.tenantId, async (tx) => {
      const [configs, crops] = await Promise.all([
        tx.productDosageConfig.findMany({
          where: { tenantId: ctx.tenantId, product: { tenantId: ctx.tenantId, ...LIVE, name: { contains: likeLiteral(args.product), mode: "insensitive" } } },
          include: { product: { select: { id: true, name: true } } },
          orderBy: { product: { name: "asc" } },
          take: 6,
        }),
        tx.cropOption.findMany({ where: { tenantId: ctx.tenantId }, orderBy: { name: "asc" }, take: 100 }),
      ]);
      return { configs, crops };
    });
    const picked = pickByName(data.configs, args.product, (c) => c.product.name);
    if (picked.kind === "none") return { ok: false, error: "That product has no dosage set up in this store. Suggest asking a field officer." };
    if (picked.kind === "ambiguous") return { ok: false, error: `Several products match "${args.product}": ${picked.names.join("; ")}. Ask the farmer which one they mean (use the full product name) before giving any dose.` };
    const cfg = picked.item;
    const wantedLc = args.crop.trim().toLowerCase();
    const cropCandidates = data.crops.filter((c) => c.name.toLowerCase().includes(wantedLc));
    const wantCrop = pickByName(cropCandidates, args.crop, (c) => c.name);
    if (wantCrop.kind === "ambiguous") return { ok: false, error: `Several crops match "${args.crop}": ${wantCrop.names.join(", ")}. Ask the farmer which crop.` };
    const crop = wantCrop.kind === "one" ? wantCrop.item : undefined;
    if (!crop) return { ok: false, error: `Crop not set up in this store. Known crops: ${data.crops.slice(0, 20).map((c) => c.name).join(", ") || "none"}.` };
    // F-2700: ONE dose engine. The chat must never print a number the Precision Dose page would refuse or cap, so this calls the
    // same server engine (verified guidance, label maximum, method, pack maths) and returns its refusal text verbatim.
    const plan = await computeServerDosePlan(ctx.tenantId, {
      productId: cfg.product.id,
      cropId: crop.id,
      severity: args.severity,
      areaText: String(args.areaAcres),
      areaUnit: "acre",
      method: "foliar",
    });
    if (!plan) return { ok: false, error: "That product's dose guidance is not available right now. Suggest contacting the store." };
    if (!plan.ok) return { ok: false, error: plan.message };
    return {
      ok: true,
      data: {
        product: cfg.product.name,
        crop: crop.name,
        severity: args.severity,
        areaAcres: args.areaAcres,
        headline: plan.headline,
        cappedAtLabel: plan.cappedAtLabel,
        packs: plan.packs,
        warnings: plan.warnings.map((w) => w.message).slice(0, 5),
        working: plan.working.slice(0, 6).map((w) => w.label + ": " + w.formula + " = " + w.result),
        storeNote: cfg.description.slice(0, 300),
        reminder: "Check the product label and ask a licensed applicator or field officer before applying.",
        link: `/precision-dose?areaAcres=${encodeURIComponent(String(args.areaAcres))}`,
      },
      products: [{ productId: cfg.product.id, name: cfg.product.name }],
    };
  },
};

// ---- nearby_field_officer ---------------------------------------------------------------------------------
const officerSchema = z.object({ topic: text(60).optional().describe("Optional crop or speciality, e.g. 'cotton'.") }).strict();

export const nearbyFieldOfficer: ToolDef<typeof officerSchema> = {
  name: "nearby_field_officer",
  description:
    "List this store's field officers (name, role, specialities, availability). Contact details are never included: send the farmer to the Nearby Help page.",
  schema: officerSchema,
  async run(ctx, args): Promise<ToolOutcome> {
    const rows = await withTenantContext(ctx.tenantId, async (tx) => {
      const page = await tx.pageConfig.findFirst({ where: { tenantId: ctx.tenantId, pageKey: "nearby-help" }, select: { isEnabled: true } });
      if (page && page.isEnabled === false) return null;
      return tx.officerTenantListing.findMany({
        where: { tenantId: ctx.tenantId, isActive: true },
        orderBy: { createdAt: "asc" },
        take: 50,
        select: { role: true, availability: true, isVerified: true, officer: { select: { name: true, specializations: true, experience: true } } },
      });
    });
    if (rows === null) return { ok: false, error: "The field officer page is not available in this store." };
    const topic = args.topic?.toLowerCase();
    const filtered = (
      topic ? rows.filter((r) => r.officer.specializations.some((s) => s.toLowerCase().includes(topic)) || r.role.toLowerCase().includes(topic)) : rows
    ).slice(0, 5);
    return {
      ok: true,
      data: {
        officers: filtered.map((r) => ({
          name: r.officer.name,
          role: r.role,
          specialities: r.officer.specializations.slice(0, 5),
          experience: r.officer.experience,
          availability: r.availability,
          verified: r.isVerified,
        })),
        note: filtered.length ? "Contact details are shown on the Nearby Help page (/nearby-help)." : "No field officer is listed for that topic.",
        link: "/nearby-help",
      },
    };
  },
};

export const ALL_TOOLS = [searchDocuments, searchProducts, checkStock, orderStatus, doseCalculator, nearbyFieldOfficer] as unknown as ReadonlyArray<ToolDef>;
export const TOOL_BY_NAME: ReadonlyMap<ToolName, ToolDef> = new Map(ALL_TOOLS.map((t) => [t.name, t]));
