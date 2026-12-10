import { describe, expect, it } from "vitest";
import { simulateExpiry } from "../../server/domain/expiry.js";
import { batchSchema } from "../../shared/schemas.js";
import type { ExpirySimulationInput } from "../../shared/types.js";

function makeInput(
  batches: ExpirySimulationInput["batches"],
  overrides: Partial<Omit<ExpirySimulationInput, "batches">> = {},
): ExpirySimulationInput {
  return {
    asOfDate: "2026-01-01",
    horizonDays: 7,
    dailyDemand: 3,
    unitValue: 2.5,
    transportDays: 1,
    batches,
    ...overrides,
  };
}

describe("simulateExpiry", () => {
  it("depletes earlier batches first and calculates projected value at risk", () => {
    const result = simulateExpiry(
      makeInput([
        {
          id: "batch-early",
          facilityId: "facility-a",
          medicineId: "medicine-x",
          quantity: 10,
          expiresOn: "2026-01-03",
        },
        {
          id: "batch-later",
          facilityId: "facility-a",
          medicineId: "medicine-x",
          quantity: 20,
          expiresOn: "2026-02-01",
        },
      ]),
    );

    expect(result.projectedExpiredUnits).toBe(1);
    expect(result.valueAtRisk).toBe(2.5);
    expect(result.batches).toEqual([
      {
        batchId: "batch-early",
        remainingUnitsAtHorizon: 0,
        projectedExpiredUnits: 1,
        daysUntilExpiry: 2,
      },
      {
        batchId: "batch-later",
        remainingUnitsAtHorizon: 8,
        projectedExpiredUnits: 0,
        daysUntilExpiry: 31,
      },
    ]);
    expect(result.rankedActions[0]).toMatchObject({
      batchId: "batch-early",
      action: "transfer",
      units: 1,
      priority: 2,
    });
  });

  it("ranks expired stock for write-off instead of proposing transfer", () => {
    const result = simulateExpiry(
      makeInput(
        [
          {
            id: "expired-lot",
            facilityId: "facility-a",
            medicineId: "medicine-x",
            quantity: 4,
            expiresOn: "2025-12-31",
          },
        ],
        { dailyDemand: 0 },
      ),
    );

    expect(result.projectedExpiredUnits).toBe(4);
    expect(result.rankedActions[0]).toMatchObject({
      action: "write-off",
      units: 4,
      priority: 1,
    });
  });

  it("recommends discount when there is no demand and transfer cannot arrive in time", () => {
    const result = simulateExpiry(
      makeInput(
        [
          {
            id: "short-dated-lot",
            facilityId: "facility-a",
            medicineId: "medicine-x",
            quantity: 3,
            expiresOn: "2026-01-04",
          },
        ],
        { dailyDemand: 0, transportDays: 5 },
      ),
    );

    expect(result.rankedActions[0]).toMatchObject({
      action: "discount",
      units: 3,
      daysUntilExpiry: 3,
    });
  });

  it("recommends use-first when local demand exists but transit misses expiry", () => {
    const result = simulateExpiry(
      makeInput(
        [
          {
            id: "use-first-lot",
            facilityId: "facility-a",
            medicineId: "medicine-x",
            quantity: 5,
            expiresOn: "2026-01-04",
          },
        ],
        { dailyDemand: 1, transportDays: 5 },
      ),
    );

    expect(result.rankedActions[0]).toMatchObject({
      action: "use-first",
      units: 1,
      daysUntilExpiry: 3,
    });
  });

  it("rejects an impossible calendar date in batch data", () => {
    expect(() =>
      batchSchema.parse({
        id: "bad-date",
        facilityId: "facility-a",
        medicineId: "medicine-x",
        quantity: 2,
        expiresOn: "2026-02-30",
      }),
    ).toThrow();
  });

  it("uses deterministic tie-breaking for batches with the same expiry date", () => {
    const input = makeInput([
      {
        id: "batch-z",
        facilityId: "facility-a",
        medicineId: "medicine-x",
        quantity: 2,
        expiresOn: "2026-01-02",
      },
      {
        id: "batch-a",
        facilityId: "facility-a",
        medicineId: "medicine-x",
        quantity: 2,
        expiresOn: "2026-01-02",
      },
    ]);

    expect(simulateExpiry(input).batches.map((batch) => batch.batchId)).toEqual(
      ["batch-a", "batch-z"],
    );
    expect(simulateExpiry(input)).toEqual(simulateExpiry(input));
  });
});
