import { describe, expect, it } from "vitest";
import {
  buildDashboard,
  buildMedicineXRedistributionPlan,
  buildProposalResponse,
} from "../../server/domain/decision.js";
import { forecastStockout } from "../../server/domain/forecast.js";
import { proposeTransfer } from "../../server/domain/redistribution.js";
import { getDemoScenario } from "../../server/repositories/demoScenario.js";
import type { RedistributionInput } from "../../shared/types.js";

describe("Medicine X redistribution", () => {
  it("proposes donor B's surplus for Facility A without using the donor buffer", () => {
    const dashboard = buildDashboard();
    const proposal = dashboard.proposal;

    expect(proposal).not.toBeNull();
    expect(proposal).toMatchObject({
      donorFacilityId: "facility-b",
      recipientFacilityId: "facility-a",
      status: "pending",
    });
    expect(proposal?.units).toBeLessThan(100 - 30);
    expect(proposal?.units).toBeGreaterThan(0);
    expect(
      dashboard.forecasts.find(
        (entry) =>
          entry.facilityId === "facility-a" &&
          entry.medicineId === "medicine-x",
      )?.stockoutDays,
    ).toBe(4);
  });

  it("is deterministic and uses the template when Gemini is unavailable", async () => {
    const first = buildDashboard().proposal;
    const second = buildDashboard().proposal;

    expect(first).toEqual(second);
    const response = await buildProposalResponse();
    expect(response?.explanation.why).toContain("4.0 days");
    expect(response?.source).toBe("template");
    const driver = response?.facts.shortageDrivers[0];
    expect(driver?.facilityName).toBe("Facility A");
    expect(driver?.reasons).toContain("cover_below_lead_time");
    expect(driver?.daysOfCover).toBe(4);
    expect(driver?.leadTimeDays).toBe(8);
  });

  it.each([
    ["medicine-x-stockout", true],
    ["medicine-y-stockout", false],
    ["medicine-z-stockout", false],
  ] as const)(
    "returns an honest plan for %s",
    async (scenarioId, hasTransfer) => {
      const result = await buildProposalResponse(scenarioId);

      expect(result).not.toBeNull();
      expect(Boolean(result?.proposal)).toBe(hasTransfer);
      expect(result?.procurementFallback.facilityId).toBe("facility-a");
      if (!hasTransfer) {
        expect(result?.redistributionPlan.transfers).toEqual([]);
        expect(result?.explanation.suggestedAction).toMatch(/No safe transfer/);
      }
    },
  );

  it("returns the constrained plan and short-dated donor batches in the dashboard", () => {
    const dashboard = buildDashboard();
    const plan = dashboard.redistributionPlan;

    expect(plan).not.toBeNull();
    expect(plan?.requestedUnits).toBe(13);
    expect(plan?.allocatedUnits).toBe(13);
    expect(plan?.batchAllocations[0]).toMatchObject({
      batchId: "facility-b-medicine-x-near-expiry",
      units: 13,
    });
    expect(plan?.rejectedAlternatives[0]?.failedConstraint).toBe(
      "recipient_demand",
    );
    expect(
      dashboard.batches.filter(
        (batch) =>
          batch.facilityId === "facility-b" &&
          batch.medicineId === "medicine-x",
      ),
    ).toHaveLength(2);
  });

  it("rejects a proposal when donor inventory cannot preserve its modeled buffer", () => {
    const scenario = getDemoScenario("2026-12-10");
    const batch = scenario.batches.find(
      (entry) =>
        entry.facilityId === "facility-b" && entry.medicineId === "medicine-x",
    );
    if (!batch) throw new Error("Medicine X donor batch is missing.");
    const request: RedistributionInput = {
      asOfDate: scenario.asOfDate,
      medicineId: "medicine-x",
      recipientFacilityId: "facility-a",
      recipientStockoutDays: 4,
      recipientDemandUnits: 13,
      recipientAvailableCapacityUnits: 895,
      minimumShelfLifeDaysOnArrival: 2,
      donors: [
        {
          donorFacilityId: "facility-b",
          medicineId: "medicine-x",
          onHandUnits: 10,
          dailyDemand: 1,
          safetyStockUnits: 7,
          postTransferBufferDays: 30,
          distanceKm: 26,
          transportDays: 1,
          batches: [{ ...batch, quantity: 10 }],
        },
      ],
    };

    const plan = proposeTransfer(request);

    expect(plan.transfers).toHaveLength(0);
    expect(plan.rejectedAlternatives[0]?.failedConstraint).toBe("donor_buffer");
  });

  it("returns no plan when the target or forecast cannot be found", () => {
    const scenario = getDemoScenario("2026-12-10");
    const forecasts = makeForecasts(scenario);
    const withoutRecipient = {
      ...scenario,
      positions: scenario.positions.filter(
        (position) =>
          position.facilityId !== "facility-a" ||
          position.medicineId !== "medicine-x",
      ),
    };

    expect(
      buildMedicineXRedistributionPlan(withoutRecipient, forecasts),
    ).toBeNull();
    expect(
      buildMedicineXRedistributionPlan(
        scenario,
        forecasts.filter((forecast) => forecast.facilityId !== "facility-a"),
      ),
    ).toBeNull();
  });

  it("omits donors without forecasts and rejects unknown donor facilities", () => {
    const scenario = getDemoScenario("2026-12-10");
    const forecasts = makeForecasts(scenario);
    const recipientForecasts = forecasts.filter(
      (forecast) =>
        forecast.facilityId === "facility-a" &&
        forecast.medicineId === "medicine-x",
    );
    const noDonors = buildMedicineXRedistributionPlan(
      scenario,
      recipientForecasts,
    );
    const donorPosition = scenario.positions.find(
      (position) =>
        position.facilityId === "facility-b" &&
        position.medicineId === "medicine-x",
    );
    const donorForecast = forecasts.find(
      (forecast) =>
        forecast.facilityId === "facility-b" &&
        forecast.medicineId === "medicine-x",
    );
    if (!donorPosition || !donorForecast)
      throw new Error("Medicine X donor fixture is incomplete.");
    const invalidScenario = {
      ...scenario,
      positions: [
        ...scenario.positions,
        { ...donorPosition, facilityId: "unknown-facility" },
      ],
    };

    expect(noDonors?.transfers).toEqual([]);
    expect(() =>
      buildMedicineXRedistributionPlan(invalidScenario, [
        ...recipientForecasts,
        { ...donorForecast, facilityId: "unknown-facility" },
      ]),
    ).toThrow("Unknown facility: unknown-facility");
  });
});

function makeForecasts(scenario: ReturnType<typeof getDemoScenario>) {
  return scenario.positions.map((position) => {
    const facility = scenario.facilities.find(
      (entry) => entry.id === position.facilityId,
    );
    if (!facility)
      throw new Error("Medicine X facility fixture is incomplete.");
    return forecastStockout(position, facility);
  });
}
