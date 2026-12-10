import { describe, expect, it } from "vitest";
import { forecastStockout } from "../../server/domain/forecast.js";
import { getDemoScenario } from "../../server/repositories/demoScenario.js";

describe("forecastStockout", () => {
  it("projects the Medicine X example to four days of cover", () => {
    const scenario = getDemoScenario();
    const position = scenario.positions.find(
      (entry) =>
        entry.facilityId === "facility-a" && entry.medicineId === "medicine-x",
    );
    const facility = scenario.facilities.find(
      (entry) => entry.id === "facility-a",
    );
    if (!position || !facility)
      throw new Error("Medicine X demo fixture is incomplete.");

    const result = forecastStockout(position, facility);

    expect(result.dailyDemand).toBe(1.25);
    expect(result.stockoutDays).toBe(4);
    expect(result.confidence).toBe("high");
  });

  it("marks empty consumption history low-confidence without inventing a stockout date", () => {
    const scenario = getDemoScenario();
    const position = { ...scenario.positions[0], units: 7, history: [] };
    const facility = scenario.facilities[0];
    if (!facility) throw new Error("Facility A demo fixture is incomplete.");

    const result = forecastStockout(position, facility);

    expect(result.dailyDemand).toBe(0);
    expect(result.stockoutDays).toBeNull();
    expect(result.lowConfidence).toBe(true);
  });

  it("raises the trend estimate when recent demand rises", () => {
    const scenario = getDemoScenario();
    const position = scenario.positions[0];
    const facility = scenario.facilities[0];
    if (!position || !facility)
      throw new Error("Medicine X demo fixture is incomplete.");

    const result = forecastStockout(
      {
        ...position,
        history: [
          ...Array.from({ length: 14 }, () => 1),
          ...Array.from({ length: 7 }, () => 2),
        ],
      },
      facility,
    );

    expect(result.trendPerDay).toBeGreaterThan(0);
    expect(result.stockoutDays).toBeLessThan(4);
  });

  it("ignores missing days rather than treating them as zero consumption", () => {
    const scenario = getDemoScenario();
    const position = scenario.positions[0];
    const facility = scenario.facilities[0];
    if (!position || !facility)
      throw new Error("Medicine X demo fixture is incomplete.");

    const result = forecastStockout(
      { ...position, history: [1, 1, null, 1, 1, null, 1] },
      facility,
    );

    expect(result.dailyDemand).toBe(1);
    expect(result.lowConfidence).toBe(true);
  });

  it("limits an isolated spike's influence and flags its uncertainty", () => {
    const scenario = getDemoScenario();
    const position = scenario.positions[0];
    const facility = scenario.facilities[0];
    if (!position || !facility)
      throw new Error("Medicine X demo fixture is incomplete.");

    const result = forecastStockout(
      { ...position, history: [...Array.from({ length: 27 }, () => 1), 100] },
      facility,
    );

    expect(result.dailyDemand).toBeLessThan(3);
    expect(result.lowConfidence).toBe(true);
    expect(result.upperDailyDemand).toBeGreaterThan(result.dailyDemand);
  });

  it("flags stockout risk when estimated cover is shorter than replenishment lead time", () => {
    const scenario = getDemoScenario();
    const position = scenario.positions[0];
    const facility = scenario.facilities[0];
    if (!position || !facility)
      throw new Error("Medicine X demo fixture is incomplete.");

    const result = forecastStockout(position, facility, 5);

    expect(result.leadTimeDays).toBe(5);
    expect(result.stockoutBeforeLeadTime).toBe(true);
  });
});
