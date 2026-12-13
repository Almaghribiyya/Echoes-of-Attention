import { describe, expect, it } from "vitest";
import { describeAttention } from "../../web/src/attention";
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
