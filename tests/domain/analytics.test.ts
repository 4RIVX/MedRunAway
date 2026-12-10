import { describe, expect, it } from "vitest";
import {
  buildExpiryReports,
  buildProcurementPlans,
} from "../../server/domain/analytics.js";
import { buildDashboard } from "../../server/domain/decision.js";
import { getDemoScenario } from "../../server/repositories/demoScenario.js";

describe("dashboard analytics", () => {
  it("returns FEFO expiry reports for every synthetic stock position", () => {
    const dashboard = buildDashboard();
    const expiring = dashboard.expiryReports.find(
      (report) =>
        report.facilityId === "facility-b" &&
        report.medicineId === "medicine-x",
    );

    expect(dashboard.expiryReports).toHaveLength(48);
    expect(expiring?.result.projectedExpiredUnits).toBeGreaterThan(0);
    expect(expiring?.result.rankedActions[0]?.batchId).toBe(
      "facility-b-medicine-x-near-expiry",
    );
  });

  it("nets approved transfers into supplier reorder recommendations", () => {
    const dashboard = buildDashboard();
    const scenario = getDemoScenario(dashboard.generatedAt.slice(0, 10));
    const position = scenario.positions.find(
      (entry) =>
        entry.facilityId === "facility-a" && entry.medicineId === "medicine-x",
    );
    const forecast = dashboard.forecasts.find(
      (entry) =>
        entry.facilityId === "facility-a" && entry.medicineId === "medicine-x",
    );
    const withoutTransfer = buildProcurementPlans(
      scenario,
      dashboard.forecasts,
    ).find(
      (plan) =>
        plan.facilityId === "facility-a" && plan.medicineId === "medicine-x",
    );
    if (!position || !forecast || !withoutTransfer) {
      throw new Error("Medicine X procurement fixture is incomplete.");
    }

    const withTransfer = buildProcurementPlans(scenario, dashboard.forecasts, [
      {
        id: "accepted-transfer-x",
        medicineId: "medicine-x",
        recipientFacilityId: "facility-a",
        units: 4,
        expectedOn: scenario.incomingOrders[0]?.expectedOn ?? scenario.asOfDate,
        status: "approved",
      },
    ]).find(
      (plan) =>
        plan.facilityId === "facility-a" && plan.medicineId === "medicine-x",
    );
    if (!withTransfer) {
      throw new Error("Medicine X procurement plan is missing.");
    }

    expect(withTransfer.acceptedTransferUnits).toBe(4);
    expect(withTransfer.recommendation.units).toBe(
      withoutTransfer.recommendation.units - 4,
    );
  });

  it("rejects incomplete analytics inputs instead of fabricating reports", () => {
    const scenario = getDemoScenario("2026-12-10");
    const dashboard = buildDashboard();

    expect(() => buildExpiryReports(scenario, [])).toThrow(
      "Missing forecast for facility-a/medicine-x",
    );
    expect(() =>
      buildProcurementPlans(
        { ...scenario, supplierLeadTimes: [] },
        dashboard.forecasts,
      ),
    ).toThrow("Missing supplier lead time");
  });
});
