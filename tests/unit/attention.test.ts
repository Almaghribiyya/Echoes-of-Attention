import { describe, expect, it } from "vitest";
import { attentionMilestones, describeAttention, hasValidConfirmation } from "../../web/src/attention";
import { seriesIndex } from "../../web/src/catalog";

const observed = seriesIndex.find(row => row.event.id === "eclipse" && row.lang === "en")!;
describe("attention results", () => {
  it("only reports a duration for a valid observed crossing", () => {
    expect(describeAttention(observed, "en")).toContain("1 day");
    expect(describeAttention({ ...observed, metric: { ...observed.metric, half_days: 0 } }, "en")).toContain("too little data");
    for (const [status, message] of [
      ["gap", "Missing days"],
      ["right_censored", "before a drop by half"],
      ["weak_signal", "clear enough spike"],
      ["insufficient", "too little data"],
    ]) {
      expect(describeAttention({ ...observed, metric: { ...observed.metric, status } }, "en")).toContain(message);
    }
    expect(describeAttention({ ...observed, n: 0 }, "en")).toContain("edition is unavailable");
  });
});

describe("story milestones", () => {
  it("uses calendar dates, including peaks before the event", () => {
    expect(attentionMilestones(observed, "en").map(item => item.value)).toEqual(["2024-04-08", "2024-04-08", "2024-04-09"]);
    const apollo = seriesIndex.find(row => row.event.id === "apollo-50" && row.lang === "id")!;
    expect(attentionMilestones(apollo, "id").map(item => item.value)).toEqual(["2019-07-20", "2019-07-19", "2019-07-20"]);
    const artemis = seriesIndex.find(row => row.event.id === "artemis-ii-launch" && row.lang === "id")!;
    expect(attentionMilestones(artemis, "id")[2].value).toBe("2026-04-08");
  });
  it("does not invent an observed date for missing or censored data", () => {
    expect(attentionMilestones({ ...observed, n: 0 }, "en")).toHaveLength(1);
    expect(attentionMilestones({ ...observed, metric: { ...observed.metric, status: "gap", half_days: null } }, "en")).toHaveLength(2);
    expect(attentionMilestones({ ...observed, metric: { ...observed.metric, status: "right_censored", half_days: null } }, "en")[2].value).toContain("Not confirmed");
  });
  it("requires three real days below the threshold", () => {
    const views = Array<number | null>(456).fill(null);
    views[91] = 100;
    views[92] = 100;
    views[93] = 100;
    expect(hasValidConfirmation(observed, views)).toBe(true);
    views[93] = null;
    expect(hasValidConfirmation(observed, views)).toBe(false);
  });
});
