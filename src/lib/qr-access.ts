/** What a new QR sign-up gets. Approval switch ON: waits, no access (old flow). OFF: approved, Book Distribution on. */
/** Access a new devotee gets from the Chakra Sevak's defaults. Nothing until they are approved. */
export function newDevoteeAccess(approved: boolean, d: { dhamSales: boolean; availability: boolean }) {
  return approved ? { canViewDhamSales: d.dhamSales, canSeeAvailability: d.availability } : { canViewDhamSales: false, canSeeAvailability: false };
}

export function qrJoinAccess(needsApproval: boolean, now = new Date()) {
  return needsApproval
    ? { approvalStatus: "pending" as const, canDistributeBooks: false, reviewedAt: null, reviewNote: null }
    : { approvalStatus: "approved" as const, canDistributeBooks: true, reviewedAt: now, reviewNote: "Joined by QR — access given at once" };
}
