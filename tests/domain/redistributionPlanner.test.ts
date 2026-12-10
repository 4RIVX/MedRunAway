import { describe, expect, it } from "vitest";
import { recommendRedistribution } from "../../server/domain/redistributionPlanner.js";
import type {
  RedistributionDonor,
  RedistributionInput,
} from "../../shared/types.js";

function makeDonor(
  donorFacilityId: string,
  overrides: Partial<RedistributionDonor> = {},
): RedistributionDonor {
  const medicineId = overrides.medicineId ?? "medicine-x";
  const onHandUnits = overrides.onHandUnits ?? 10;
  return {
    donorFacilityId,
    medicineId,
    onHandUnits,
    dailyDemand: overrides.dailyDemand ?? 1,
    safetyStockUnits: overrides.safetyStockUnits ?? 0,
    postTransferBufferDays: overrides.postTransferBufferDays ?? 0,
    distanceKm: overrides.distanceKm ?? 10,
    transportDays: overrides.transportDays ?? 1,
    batches: overrides.batches ?? [
      {
        id: `${donorFacilityId}-lot`,
        facilityId: donorFacilityId,
        medicineId,
        quantity: onHandUnits,
        expiresOn: "2026-02-01",
      },
    ],
  };
}

function makeInput(
  donors: RedistributionDonor[],
  overrides: Partial<Omit<RedistributionInput, "donors">> = {},
): RedistributionInput {
  return {
    asOfDate: "2026-01-01",
    medicineId: "medicine-x",
    recipientFacilityId: "facility-a",
    recipientStockoutDays: 4,
    recipientDemandUnits: 8,
    recipientAvailableCapacityUnits: 12,
    minimumShelfLifeDaysOnArrival: 2,
    donors,
    ...overrides,
  };
}

describe("recommendRedistribution", () => {
  it("preserves stock, donor reserve, transit, and expiry invariants across inputs", () => {
    for (let caseNumber = 1; caseNumber <= 24; caseNumber += 1) {
      const donor = makeDonor("facility-b", {
        onHandUnits: 20 + caseNumber,
        dailyDemand: caseNumber % 3,
        safetyStockUnits: caseNumber % 4,
        postTransferBufferDays: caseNumber % 5,
        transportDays: (caseNumber % 4) + 1,
        batches: [
          {
            id: `lot-${String(caseNumber)}`,
            facilityId: "facility-b",
            medicineId: "medicine-x",
            quantity: 20 + caseNumber,
            expiresOn: "2026-02-01",
          },
        ],
      });
      const input = makeInput([donor], {
        recipientStockoutDays: donor.transportDays + 4,
        recipientDemandUnits: caseNumber + 2,
        recipientAvailableCapacityUnits: caseNumber + 1,
      });
      const plan = recommendRedistribution(input);
      const requiredReserve =
        donor.safetyStockUnits +
        Math.ceil(donor.dailyDemand * donor.postTransferBufferDays);
      const expiryDays =
        (Date.parse("2026-02-01T00:00:00.000Z") -
          Date.parse(`${input.asOfDate}T00:00:00.000Z`)) /
        86_400_000;

      expect(plan.allocatedUnits).toBeGreaterThanOrEqual(0);
      expect(plan.unallocatedUnits).toBeGreaterThanOrEqual(0);
      expect(plan.allocatedUnits).toBeLessThanOrEqual(
        input.recipientDemandUnits,
      );
      expect(plan.allocatedUnits).toBeLessThanOrEqual(
        input.recipientAvailableCapacityUnits,
      );
      for (const transfer of plan.transfers) {
        expect(transfer.units).toBeGreaterThan(0);
        expect(donor.onHandUnits - transfer.units).toBeGreaterThanOrEqual(
          requiredReserve,
        );
        expect(donor.transportDays).toBeLessThan(input.recipientStockoutDays);
        expect(expiryDays - donor.transportDays).toBeGreaterThanOrEqual(
          input.minimumShelfLifeDaysOnArrival,
        );
      }
      for (const allocation of plan.batchAllocations) {
        expect(allocation.units).toBeGreaterThan(0);
      }
    }
  });

  it("splits demand across reachable donors while preserving each donor buffer", () => {
    const input = makeInput([
      makeDonor("facility-b", {
        onHandUnits: 10,
        safetyStockUnits: 2,
        postTransferBufferDays: 2,
        batches: [
          {
            id: "b-expiring",
            facilityId: "facility-b",
            medicineId: "medicine-x",
            quantity: 6,
            expiresOn: "2026-01-10",
          },
        ],
      }),
      makeDonor("facility-c", {
        onHandUnits: 10,
        dailyDemand: 0,
        transportDays: 2,
        distanceKm: 20,
        batches: [
          {
            id: "c-longer-life",
            facilityId: "facility-c",
            medicineId: "medicine-x",
            quantity: 10,
            expiresOn: "2026-01-20",
          },
        ],
      }),
    ]);

    const plan = recommendRedistribution(input);

    expect(plan.allocatedUnits).toBe(8);
    expect(plan.unallocatedUnits).toBe(0);
    expect(
      plan.transfers.map((transfer) => [
        transfer.donorFacilityId,
        transfer.units,
      ]),
    ).toEqual([
      ["facility-b", 6],
      ["facility-c", 2],
    ]);
    expect(plan.batchAllocations.map((allocation) => allocation.units)).toEqual(
      [6, 2],
    );
    expect(plan.transfers[0]?.units).toBeLessThanOrEqual(10 - 2 - 2);
  });

  it("rejects donors whose transit is not strictly before stockout", () => {
    const plan = recommendRedistribution(
      makeInput([makeDonor("facility-b", { transportDays: 4 })]),
    );

    expect(plan.allocatedUnits).toBe(0);
    expect(plan.rejectedAlternatives[0]).toMatchObject({
      donorFacilityId: "facility-b",
      failedConstraint: "transit_cutoff",
    });
  });

  it("rejects donor stock at or below safety stock plus the post-transfer buffer", () => {
    const plan = recommendRedistribution(
      makeInput([
        makeDonor("facility-b", {
          onHandUnits: 4,
          safetyStockUnits: 2,
          postTransferBufferDays: 2,
        }),
      ]),
    );

    expect(plan.transfers).toHaveLength(0);
    expect(plan.rejectedAlternatives[0]?.failedConstraint).toBe("donor_buffer");
  });

  it("rejects a batch that lacks required shelf life after transit", () => {
    const plan = recommendRedistribution(
      makeInput([
        makeDonor("facility-b", {
          batches: [
            {
              id: "short-life",
              facilityId: "facility-b",
              medicineId: "medicine-x",
              quantity: 10,
              expiresOn: "2026-01-03",
            },
          ],
        }),
      ]),
    );

    expect(plan.allocatedUnits).toBe(0);
    expect(plan.rejectedAlternatives[0]?.failedConstraint).toBe(
      "batch_shelf_life",
    );
  });

  it("rejects eligible lots with no units available to transfer", () => {
    const plan = recommendRedistribution(
      makeInput([
        makeDonor("facility-b", {
          dailyDemand: 0,
          batches: [
            {
              id: "empty-lot",
              facilityId: "facility-b",
              medicineId: "medicine-x",
              quantity: 0,
              expiresOn: "2026-02-01",
            },
          ],
        }),
      ]),
    );

    expect(plan.transfers).toHaveLength(0);
    expect(plan.rejectedAlternatives[0]?.failedConstraint).toBe(
      "batch_shelf_life",
    );
  });

  it("rejects batch records that mismatch or exceed donor inventory", () => {
    const mismatchedBatch = makeDonor("facility-b", {
      batches: [
        {
          id: "wrong-facility-lot",
          facilityId: "facility-c",
          medicineId: "medicine-x",
          quantity: 1,
          expiresOn: "2026-02-01",
        },
      ],
    });
    const excessBatch = makeDonor("facility-c", {
      onHandUnits: 5,
      batches: [
        {
          id: "over-counted-lot",
          facilityId: "facility-c",
          medicineId: "medicine-x",
          quantity: 6,
          expiresOn: "2026-02-01",
        },
      ],
    });

    expect(() => recommendRedistribution(makeInput([mismatchedBatch]))).toThrow(
      "Donor batches must match",
    );
    expect(() => recommendRedistribution(makeInput([excessBatch]))).toThrow(
      "Donor batch totals cannot exceed",
    );
  });

  it("caps allocations at recipient storage capacity and reports the unmet need", () => {
    const plan = recommendRedistribution(
      makeInput([makeDonor("facility-b"), makeDonor("facility-c")], {
        recipientAvailableCapacityUnits: 3,
      }),
    );

    expect(plan.allocatedUnits).toBe(3);
    expect(plan.unallocatedUnits).toBe(5);
    expect(plan.reasons).toContain(
      "Recipient storage capacity limits the requested quantity.",
    );
    expect(plan.rejectedAlternatives[0]?.failedConstraint).toBe(
      "recipient_storage_capacity",
    );
  });

  it("rejects extra donors after recipient demand has been met", () => {
    const plan = recommendRedistribution(
      makeInput(
        [makeDonor("facility-b", { onHandUnits: 3 }), makeDonor("facility-c")],
        { recipientDemandUnits: 3 },
      ),
    );

    expect(plan.allocatedUnits).toBe(3);
    expect(plan.rejectedAlternatives[0]?.failedConstraint).toBe(
      "recipient_demand",
    );
  });

  it("reports a donor with no surplus even when no reserve is configured", () => {
    const plan = recommendRedistribution(
      makeInput([
        makeDonor("facility-b", {
          onHandUnits: 0,
          dailyDemand: 0,
          safetyStockUnits: 0,
          postTransferBufferDays: 0,
        }),
      ]),
    );

    expect(plan.rejectedAlternatives[0]?.failedConstraint).toBe(
      "donor_surplus",
    );
  });

  it("rejects a different medicine and a self-transfer with explicit constraints", () => {
    const plan = recommendRedistribution(
      makeInput([
        makeDonor("facility-b", { medicineId: "medicine-y" }),
        makeDonor("facility-a"),
      ]),
    );

    expect(
      plan.rejectedAlternatives.map(
        (alternative) => alternative.failedConstraint,
      ),
    ).toEqual(["same_facility", "medicine_mismatch"]);
  });

  it("uses deterministic donor, expiry, and batch-id ordering", () => {
    const donors = [
      makeDonor("facility-z", { onHandUnits: 3, distanceKm: 5 }),
      makeDonor("facility-b", {
        onHandUnits: 3,
        distanceKm: 5,
        batches: [
          {
            id: "b-late",
            facilityId: "facility-b",
            medicineId: "medicine-x",
            quantity: 1,
            expiresOn: "2026-01-20",
          },
          {
            id: "b-early",
            facilityId: "facility-b",
            medicineId: "medicine-x",
            quantity: 2,
            expiresOn: "2026-01-10",
          },
        ],
      }),
    ];
    const input = makeInput(donors, { recipientDemandUnits: 5 });

    const first = recommendRedistribution(input);
    const second = recommendRedistribution(input);

    expect(first).toEqual(second);
    expect(first.transfers.map((transfer) => transfer.donorFacilityId)).toEqual(
      ["facility-b", "facility-z"],
    );
    expect(
      first.batchAllocations
        .slice(0, 2)
        .map((allocation) => allocation.batchId),
    ).toEqual(["b-early", "b-late"]);
  });

  it.each([0, 1, 4, 9, 20])(
    "never allocates above the donor surplus for %i on-hand units",
    (onHandUnits) => {
      const donor = makeDonor("facility-b", {
        onHandUnits,
        safetyStockUnits: 2,
        postTransferBufferDays: 3,
      });
      const plan = recommendRedistribution(makeInput([donor]));
      const maximumSurplus = Math.max(0, onHandUnits - 5);

      expect(plan.allocatedUnits).toBeLessThanOrEqual(maximumSurplus);
      expect(
        plan.batchAllocations.every((allocation) => allocation.units >= 0),
      ).toBe(true);
      expect(plan.allocatedUnits).toBeLessThanOrEqual(
        Math.min(plan.requestedUnits, 12),
      );
    },
  );

  it("rejects duplicate donor and batch inventory rather than allocating it twice", () => {
    const donor = makeDonor("facility-b");

    expect(() => recommendRedistribution(makeInput([donor, donor]))).toThrow(
      "Each donor facility must appear once",
    );
    expect(() =>
      recommendRedistribution(
        makeInput([
          donor,
          makeDonor("facility-c", {
            batches: [
              {
                id: "facility-b-lot",
                facilityId: "facility-c",
                medicineId: "medicine-x",
                quantity: 1,
                expiresOn: "2026-02-01",
              },
            ],
          }),
        ]),
      ),
    ).toThrow("A batch can only appear once");
  });
});
