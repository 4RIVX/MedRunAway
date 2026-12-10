import {
  batchSchema,
  facilitySchema,
  inventoryPositionSchema,
  medicineSchema,
} from "../../shared/schemas.js";
import type {
  Batch,
  Facility,
  InventoryPosition,
  Medicine,
} from "../../shared/types.js";

const HISTORY_DAYS = 90;
const DEFAULT_EXPIRY_DAYS = 180;
const AT_RISK_EXPIRY_DAYS = 12;
const AT_RISK_BATCH_UNITS = 50;

/** Read-only demo fixture; every quantity and history value is synthetic. */
export interface DemoScenario {
  asOfDate: string;
  facilities: Facility[];
  medicines: Medicine[];
  positions: InventoryPosition[];
  batches: Batch[];
}

/** Provide the exact brief inventory table and reproducible recent histories. */
export function getDemoScenario(
  asOfDate = new Date().toISOString().slice(0, 10),
): DemoScenario {
  const facilities = [
    facilitySchema.parse({
      id: "facility-a",
      name: "Facility A",
      distanceKm: 18,
      transportTimeDays: 1,
      storageCapacityUnits: 1_000,
    }),
    facilitySchema.parse({
      id: "facility-b",
      name: "Facility B",
      distanceKm: 26,
      transportTimeDays: 1,
      storageCapacityUnits: 1_500,
    }),
    facilitySchema.parse({
      id: "facility-c",
      name: "Facility C",
      distanceKm: 42,
      transportTimeDays: 2,
      storageCapacityUnits: 1_200,
    }),
  ];
  const medicines = [
    medicineSchema.parse({
      id: "medicine-x",
      name: "Medicine X",
      unit: "units",
      unitValue: 4.5,
    }),
    medicineSchema.parse({
      id: "medicine-y",
      name: "Medicine Y",
      unit: "units",
      unitValue: 2.25,
    }),
    medicineSchema.parse({
      id: "medicine-z",
      name: "Medicine Z",
      unit: "units",
      unitValue: 8.1,
    }),
  ];
  const positions = [
    position("facility-a", "medicine-x", 5, 1.25),
    position("facility-b", "medicine-x", 100, 1),
    position("facility-c", "medicine-x", 20, 1),
    position("facility-a", "medicine-y", 80, 1),
    position("facility-b", "medicine-y", 10, 0.5),
    position("facility-c", "medicine-y", 15, 0.75),
    position("facility-a", "medicine-z", 20, 0.5),
    position("facility-b", "medicine-z", 15, 0.5),
    position("facility-c", "medicine-z", 120, 0.8),
  ];

  return {
    asOfDate,
    facilities,
    medicines,
    positions,
    batches: buildBatches(positions, asOfDate),
  };
}

function buildBatches(
  positions: InventoryPosition[],
  asOfDate: string,
): Batch[] {
  return positions.flatMap((position) => {
    if (
      position.facilityId === "facility-b" &&
      position.medicineId === "medicine-x"
    ) {
      return buildAtRiskBatches(position, asOfDate);
    }
    return [
      batchSchema.parse({
        id: `${position.facilityId}-${position.medicineId}-batch`,
        facilityId: position.facilityId,
        medicineId: position.medicineId,
        quantity: position.units,
        expiresOn: addDays(asOfDate, DEFAULT_EXPIRY_DAYS),
      }),
    ];
  });
}

function buildAtRiskBatches(
  position: InventoryPosition,
  asOfDate: string,
): Batch[] {
  const expiringUnits = Math.min(position.units, AT_RISK_BATCH_UNITS);
  const laterUnits = position.units - expiringUnits;
  const batches = [
    batchSchema.parse({
      id: `${position.facilityId}-${position.medicineId}-near-expiry`,
      facilityId: position.facilityId,
      medicineId: position.medicineId,
      quantity: expiringUnits,
      expiresOn: addDays(asOfDate, AT_RISK_EXPIRY_DAYS),
    }),
  ];
  if (laterUnits > 0) {
    batches.push(
      batchSchema.parse({
        id: `${position.facilityId}-${position.medicineId}-later-expiry`,
        facilityId: position.facilityId,
        medicineId: position.medicineId,
        quantity: laterUnits,
        expiresOn: addDays(asOfDate, DEFAULT_EXPIRY_DAYS),
      }),
    );
  }
  return batches;
}

function addDays(date: string, days: number): string {
  const timestamp = Date.parse(`${date}T00:00:00.000Z`) + days * 86_400_000;
  return new Date(timestamp).toISOString().slice(0, 10);
}

function position(
  facilityId: string,
  medicineId: string,
  units: number,
  dailyUse: number,
): InventoryPosition {
  return inventoryPositionSchema.parse({
    facilityId,
    medicineId,
    units,
    history: Array.from({ length: HISTORY_DAYS }, () => dailyUse),
  });
}
