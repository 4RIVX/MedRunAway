import { describe, expect, it } from "vitest";
import { getDemoScenario } from "../../server/repositories/demoScenario.js";

describe("synthetic demo scenario", () => {
  it("keeps the brief inventory quantities exact", () => {
    const scenario = getDemoScenario("2026-12-10");
    const expected = [
      ["facility-a", "medicine-x", 5],
      ["facility-b", "medicine-x", 100],
      ["facility-c", "medicine-x", 20],
      ["facility-a", "medicine-y", 80],
      ["facility-b", "medicine-y", 10],
      ["facility-c", "medicine-y", 15],
      ["facility-a", "medicine-z", 20],
      ["facility-b", "medicine-z", 15],
      ["facility-c", "medicine-z", 120],
    ];

    for (const [facilityId, medicineId, units] of expected) {
      expect(
        scenario.positions.find(
          (position) =>
            position.facilityId === facilityId &&
            position.medicineId === medicineId,
        )?.units,
      ).toBe(units);
    }
  });

  it("seeds 4 facilities, 12 medicines, and 90 days of consumption", () => {
    const scenario = getDemoScenario("2026-12-10");

    expect(scenario.facilities).toHaveLength(4);
    expect(scenario.medicines).toHaveLength(12);
    expect(scenario.positions).toHaveLength(48);
    expect(scenario.consumptionRecords).toHaveLength(48 * 90);
    expect(scenario.supplierLeadTimes).toHaveLength(12);
    expect(scenario.incomingOrders).toHaveLength(5);
    expect(scenario.consumptionRecords[0]?.date).toBe("2026-09-12");
    expect(scenario.consumptionRecords.at(-1)?.date).toBe("2026-12-10");
  });

  it("keeps batch totals within inventory and fixtures reproducible", () => {
    const first = getDemoScenario("2026-12-10");
    const second = getDemoScenario("2026-12-10");
    const batchTotals = new Map<string, number>();
    for (const batch of first.batches) {
      const key = `${batch.facilityId}|${batch.medicineId}`;
      batchTotals.set(key, (batchTotals.get(key) ?? 0) + batch.quantity);
    }

    for (const position of first.positions) {
      expect(
        batchTotals.get(`${position.facilityId}|${position.medicineId}`),
      ).toBe(position.units);
    }
    expect(first).toEqual(second);
  });
});
