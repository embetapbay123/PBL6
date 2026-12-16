/** D-249: one definition of "an open dispute waiting on Admin", used by the queue and the dashboard. */
export const isOpenDispute = (request: { fault_party?: string | null; status: string }) =>
  request.fault_party === "DISPUTED" && !["COMPLETED", "REJECTED"].includes(request.status);
