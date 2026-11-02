// Module 6.1 — shared seat-cap helpers. Tenant.staffSeatCap is NULL for Business tier
// (unlimited), never a large sentinel integer, per SRS 2.3.1a / this module's spec. Both the
// send-time pre-check (invite route) and the atomic accept-time increment use the SAME
// NULL-safe pattern this file documents, the identical shape Module 6.6 independently
// establishes for Discount.usageLimitGlobal.

export function isUnderSeatCap(staffSeatsUsed: number, staffSeatCap: number | null): boolean {
  return staffSeatCap === null || staffSeatsUsed < staffSeatCap;
}

export function seatLimitMessage(staffSeatsUsed: number, staffSeatCap: number | null): string {
  return `Seat limit reached (${staffSeatsUsed}/${staffSeatCap}) — upgrade or remove a staff member to invite more.`;
}
