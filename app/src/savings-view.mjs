// Pure Savings view model. No DOM, no fetch, so tests can use it directly.
// All money figures are estimates. No numbers are hard-coded here; every
// figure derives from the data object (./data/savings.json via the engine).

export function formatSavings(data) {
  if (!data || typeof data !== "object") {
    throw new Error("Savings data missing.");
  }
  const counts = data.counts || {};
  const need = ["answeredLocally", "blockedInjection", "blockedSafety", "sentRedacted", "detailsKept"];
  for (const k of need) {
    if (typeof counts[k] !== "number" || counts[k] < 0) {
      throw new Error("Savings count '" + k + "' missing or invalid.");
    }
  }
  const rate = data.costPer1kPrompts;
  if (typeof rate !== "number" || rate < 0) {
    throw new Error("costPer1kPrompts missing or invalid.");
  }
  const volumes = Array.isArray(data.volumes) && data.volumes.length > 0 ? data.volumes : [1000];

  const blocked = counts.blockedInjection + counts.blockedSafety;
  const total = counts.answeredLocally + blocked + counts.sentRedacted;
  const avoided = counts.answeredLocally + blocked;
  const money = (n) => Math.round(n * 100) / 100;

  return {
    example: data.example === true,
    period: data.period || "",
    currency: data.currency || "USD",
    cards: {
      cloudCallsAvoided: avoided,
      costAvoided: money((avoided / 1000) * rate),
      detailsKept: counts.detailsKept,
      promptsStopped: blocked,
    },
    breakdown: total === 0 ? [] : [
      { label: "Answered locally", value: counts.answeredLocally, share: counts.answeredLocally / total, tone: "green" },
      { label: "Blocked locally (safety / injection)", value: blocked, share: blocked / total, tone: "amber" },
      { label: "Sent to cloud (redacted)", value: counts.sentRedacted, share: counts.sentRedacted / total, tone: "blue" },
    ],
    scale: volumes.map((v) => {
      const without = (v / 1000) * rate;
      return {
        volume: v,
        without: money(without),
        withHandoff: money(without * (total === 0 ? 0 : counts.sentRedacted / total)),
      };
    }),
    methods: [
      "Cloud calls avoided = answered locally + blocked locally.",
      "Cost avoided = cloud calls avoided / 1000 x cost per 1k prompts.",
      "Scale table: cost without Handoff = volume / 1000 x cost per 1k prompts. " +
        "Cost with Handoff uses the same rate times the observed redacted share.",
      "All money figures are estimates in " + (data.currency || "USD") + ".",
    ],
  };
}
