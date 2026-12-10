import { describe, expect, it } from "vitest";
import { calculateProcurementPlan } from "../../server/domain/procurement.js";
import type { ProcurementPlanningInput } from "../../shared/types.js";

function makeInput(
  overrides: Partial<ProcurementPlanningInput> = {},
): ProcurementPlanningInput {
  return {
    asOfDate: "2026-01-01",
    facilityId: "facility-a",
    medicineId: "medicine-x",
    currentStockUnits: 10,
    dailyDemand: 1.5,
    safetyStockDays: 5,
    planningHorizonDays: 30,
    supplier: {
      supplierId: "supplier-1",
      medicineId: "medicine-x",
      leadTimeDays: 10,
      minimumOrderQuantity: 20,
    },
    incomingOrders: [],
    acceptedTransfers: [],
    ...overrides,
  };
}

describe("calculateProcurementPlan", () => {
  it("calculates lead-time demand and safety stock, net of due receipts", () => {
    const plan = calculateProcurementPlan(
      makeInput({
        incomingOrders: [
          {
            id: "order-due",
            facilityId: "facility-a",
            medicineId: "medicine-x",
            quantity: 5,
            expectedOn: "2026-01-05",
            status: "confirmed",
          },
          {
            id: "order-cancelled",
            facilityId: "facility-a",
            medicineId: "medicine-x",
            quantity: 90,
            expectedOn: "2026-01-06",
            status: "cancelled",
          },
        ],
        acceptedTransfers: [
          {
            id: "transfer-due",
            medicineId: "medicine-x",
            recipientFacilityId: "facility-a",
            units: 2,
            expectedOn: "2026-01-10",
            status: "approved",
          },
        ],
      }),
    );

    expect(plan.leadTimeDemandUnits).toBe(15);
    expect(plan.safetyStockUnits).toBe(8);
    expect(plan.recommendation.reorderPoint).toBe(23);
    expect(plan.incomingOrderUnits).toBe(5);
    expect(plan.acceptedTransferUnits).toBe(2);
    expect(plan.netAvailableUnits).toBe(17);
    expect(plan.targetStockUnits).toBe(68);
    expect(plan.recommendation.units).toBe(51);
    expect(plan.recommendation.reason).toContain("Supplier lead time: 10 days");
    expect(plan.recommendation.reason).toContain(
      "minimum order quantity: 20 units",
    );
  });

  it("applies supplier minimum quantity only when a reorder is needed", () => {
    const plan = calculateProcurementPlan(
      makeInput({
        currentStockUnits: 5,
        dailyDemand: 1,
        safetyStockDays: 0,
        planningHorizonDays: 5,
        supplier: {
          supplierId: "supplier-1",
          medicineId: "medicine-x",
          leadTimeDays: 2,
          minimumOrderQuantity: 10,
        },
      }),
    );
    const covered = calculateProcurementPlan(
      makeInput({ currentStockUnits: 100 }),
    );

    expect(plan.recommendation.units).toBe(10);
    expect(covered.recommendation.units).toBe(0);
  });

  it("does not count stale, out-of-scope, or out-of-horizon receipts", () => {
    const plan = calculateProcurementPlan(
      makeInput({
        incomingOrders: [
          {
            id: "order-other-facility",
            facilityId: "facility-b",
            medicineId: "medicine-x",
            quantity: 10,
            expectedOn: "2026-01-02",
            status: "planned",
          },
          {
            id: "order-late",
            facilityId: "facility-a",
            medicineId: "medicine-x",
            quantity: 11,
            expectedOn: "2026-02-01",
            status: "confirmed",
          },
          {
            id: "order-overdue",
            facilityId: "facility-a",
            medicineId: "medicine-x",
            quantity: 12,
            expectedOn: "2025-12-31",
            status: "planned",
          },
          {
            id: "order-received",
            facilityId: "facility-a",
            medicineId: "medicine-x",
            quantity: 13,
            expectedOn: "2026-01-02",
            status: "received",
          },
        ],
        acceptedTransfers: [
          {
            id: "transfer-other-medicine",
            medicineId: "medicine-y",
            recipientFacilityId: "facility-a",
            units: 15,
            expectedOn: "2026-01-02",
            status: "approved",
          },
          {
            id: "transfer-late",
            medicineId: "medicine-x",
            recipientFacilityId: "facility-a",
            units: 16,
            expectedOn: "2026-02-01",
            status: "approved",
          },
        ],
      }),
    );

    expect(plan.incomingOrderUnits).toBe(0);
    expect(plan.acceptedTransferUnits).toBe(0);
    expect(plan.netAvailableUnits).toBe(10);
  });

  it("filters expected receipts by the planning horizon and target medicine", () => {
    const plan = calculateProcurementPlan(
      makeInput({
        incomingOrders: [
          {
            id: "order-in-window",
            facilityId: "facility-a",
            medicineId: "medicine-x",
            quantity: 4,
            expectedOn: "2026-01-31",
            status: "planned",
          },
          {
            id: "order-wrong-medicine",
            facilityId: "facility-a",
            medicineId: "medicine-y",
            quantity: 40,
            expectedOn: "2026-01-10",
            status: "planned",
          },
        ],
        acceptedTransfers: [
          {
            id: "transfer-in-window",
            medicineId: "medicine-x",
            recipientFacilityId: "facility-a",
            units: 3,
            expectedOn: "2026-01-30",
            status: "approved",
          },
        ],
      }),
    );

    expect(plan.incomingOrderUnits).toBe(4);
    expect(plan.acceptedTransferUnits).toBe(3);
    expect(plan.netAvailableUnits).toBe(17);
  });

  it("is deterministic for identical planning input", () => {
    const input = makeInput();

    expect(calculateProcurementPlan(input)).toEqual(
      calculateProcurementPlan(input),
    );
  });

  it("rejects a supplier lead-time record for a different medicine", () => {
    expect(() =>
      calculateProcurementPlan(
        makeInput({
          supplier: {
            supplierId: "supplier-1",
            medicineId: "medicine-y",
            leadTimeDays: 10,
            minimumOrderQuantity: 20,
          },
        }),
      ),
    ).toThrow("Supplier lead-time record must match");
  });

  it("rejects duplicate IDs so the same expected receipt cannot be netted twice", () => {
    const order = {
      id: "duplicate-inbound",
      facilityId: "facility-a",
      medicineId: "medicine-x",
      quantity: 3,
      expectedOn: "2026-01-10",
      status: "planned" as const,
    };

    expect(() =>
      calculateProcurementPlan(
        makeInput({
          incomingOrders: [order, { ...order, facilityId: "facility-b" }],
        }),
      ),
    ).toThrow("Inbound transaction IDs must be unique");
    expect(() =>
      calculateProcurementPlan(
        makeInput({
          incomingOrders: [order],
          acceptedTransfers: [
            {
              id: order.id,
              medicineId: "medicine-x",
              recipientFacilityId: "facility-a",
              units: 3,
              expectedOn: "2026-01-10",
              status: "approved",
            },
          ],
        }),
      ),
    ).toThrow("Inbound transaction IDs must be unique");
  });
});
