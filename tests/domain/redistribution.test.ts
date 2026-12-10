import { describe, expect, it } from "vitest";
import {
  buildDashboard,
  buildProposalResponse,
} from "../../server/domain/decision.js";
import { forecastStockout } from "../../server/domain/forecast.js";
import { proposeTransfer } from "../../server/domain/redistribution.js";
import { getDemoScenario } from "../../server/repositories/demoScenario.js";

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

  it("is deterministic for identical input and reports a template explanation", () => {
    const first = buildDashboard().proposal;
    const second = buildDashboard().proposal;

    expect(first).toEqual(second);
    expect(buildProposalResponse()?.explanation.why).toContain("4.0 days");
  });

  it("rejects a proposal when donor inventory cannot preserve its modeled buffer", () => {
    const scenario = getDemoScenario();
    const donor = scenario.positions.find(
      (entry) =>
        entry.facilityId === "facility-b" && entry.medicineId === "medicine-x",
    );
    const recipient = scenario.positions.find(
      (entry) =>
        entry.facilityId === "facility-a" && entry.medicineId === "medicine-x",
    );
    const donorFacility = scenario.facilities.find(
      (entry) => entry.id === "facility-b",
    );
    const recipientFacility = scenario.facilities.find(
      (entry) => entry.id === "facility-a",
    );
    if (!donor || !recipient || !donorFacility || !recipientFacility)
      throw new Error("Medicine X demo fixture is incomplete.");
    const donorStock = { ...donor, units: 10 };

    const proposal = proposeTransfer(
      donorStock,
      recipient,
      donorFacility,
      recipientFacility,
      forecastStockout(donorStock, donorFacility),
      forecastStockout(recipient, recipientFacility),
    );

    expect(proposal).toBeNull();
  });
});
