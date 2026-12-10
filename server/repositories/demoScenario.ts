import {
  batchSchema,
  consumptionRecordSchema,
  facilitySchema,
  incomingOrderSchema,
  inventoryPositionSchema,
  medicineSchema,
  supplierLeadTimeSchema,
} from "../../shared/schemas.js";
import type {
  Batch,
  ConsumptionRecord,
  Facility,
  IncomingOrder,
  InventoryPosition,
  Medicine,
  SupplierLeadTime,
} from "../../shared/types.js";

const HISTORY_DAYS = 90;
const HISTORY_VARIATION = 0.08;
const WEEKLY_USAGE_FACTORS = [0.92, 1.04, 0.98, 1.08, 1.02, 0.94, 1];
const DEFAULT_EXPIRY_DAYS = 180;
const AT_RISK_EXPIRY_DAYS = 12;
const AT_RISK_BATCH_UNITS = 50;
const BRIEF_INVENTORY: Record<string, Record<string, number>> = {
  "medicine-x": {
    "facility-a": 5,
    "facility-b": 100,
    "facility-c": 20,
    "facility-d": 22,
  },
  "medicine-y": {
    "facility-a": 80,
    "facility-b": 10,
    "facility-c": 15,
    "facility-d": 40,
  },
  "medicine-z": {
    "facility-a": 20,
    "facility-b": 15,
    "facility-c": 120,
    "facility-d": 25,
  },
};
const BRIEF_DAILY_USE: Record<string, Record<string, number>> = {
  "medicine-x": {
    "facility-a": 1.25,
    "facility-b": 1,
    "facility-c": 1,
    "facility-d": 0.65,
  },
  "medicine-y": {
    "facility-a": 1,
    "facility-b": 0.5,
    "facility-c": 0.75,
    "facility-d": 0.4,
  },
  "medicine-z": {
    "facility-a": 0.5,
    "facility-b": 0.5,
    "facility-c": 0.8,
    "facility-d": 0.4,
  },
};

/** Read-only demo fixture; every quantity and history value is synthetic. */
export interface DemoScenario {
  asOfDate: string;
  facilities: Facility[];
  medicines: Medicine[];
  positions: InventoryPosition[];
  batches: Batch[];
  consumptionRecords: ConsumptionRecord[];
  supplierLeadTimes: SupplierLeadTime[];
  incomingOrders: IncomingOrder[];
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
    facilitySchema.parse({
      id: "facility-d",
      name: "Facility D",
      distanceKm: 31,
      transportTimeDays: 2,
      storageCapacityUnits: 1_100,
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
    ...buildAdditionalMedicines(),
  ];
  const positions = facilities.flatMap((facility, facilityIndex) =>
    medicines.map((medicine, medicineIndex) =>
      position(
        facility.id,
        medicine.id,
        getInventoryUnits(
          facilityIndex,
          medicineIndex,
          facility.id,
          medicine.id,
        ),
        getDailyUse(facility.id, medicine.id, facilityIndex, medicineIndex),
      ),
    ),
  );

  return {
    asOfDate,
    facilities,
    medicines,
    positions,
    batches: buildBatches(positions, asOfDate),
    consumptionRecords: buildConsumptionRecords(positions, asOfDate),
    supplierLeadTimes: buildSupplierLeadTimes(medicines),
    incomingOrders: buildIncomingOrders(asOfDate),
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

function buildAdditionalMedicines(): Medicine[] {
  return Array.from({ length: 9 }, (_, index) => {
    const suffix = String.fromCharCode(97 + index);
    return medicineSchema.parse({
      id: `medicine-${suffix}`,
      name: `Medicine ${suffix.toUpperCase()}`,
      unit: "units",
      unitValue: 1.5 + index * 0.75,
    });
  });
}

function getInventoryUnits(
  facilityIndex: number,
  medicineIndex: number,
  facilityId: string,
  medicineId: string,
): number {
  const briefValue = BRIEF_INVENTORY[medicineId]?.[facilityId];
  if (briefValue !== undefined) return briefValue;
  const scaledIndex = (facilityIndex + 2) * (medicineIndex + 3) * 11;
  return 24 + (scaledIndex % 120);
}

function getDailyUse(
  facilityId: string,
  medicineId: string,
  facilityIndex: number,
  medicineIndex: number,
): number {
  const briefValue = BRIEF_DAILY_USE[medicineId]?.[facilityId];
  if (briefValue !== undefined) return briefValue;
  return 0.35 + ((facilityIndex * 3 + medicineIndex * 2) % 7) * 0.12;
}

function buildConsumptionRecords(
  positions: InventoryPosition[],
  asOfDate: string,
): ConsumptionRecord[] {
  return positions.flatMap((position) =>
    position.history.map((units, dayIndex) =>
      consumptionRecordSchema.parse({
        facilityId: position.facilityId,
        medicineId: position.medicineId,
        date: addDays(asOfDate, dayIndex - (HISTORY_DAYS - 1)),
        units: units ?? 0,
      }),
    ),
  );
}

function buildSupplierLeadTimes(medicines: Medicine[]): SupplierLeadTime[] {
  return medicines.map((medicine, index) =>
    supplierLeadTimeSchema.parse({
      supplierId: `supplier-${medicine.id}`,
      medicineId: medicine.id,
      leadTimeDays: 8 + (index % 13),
      minimumOrderQuantity: 10 + (index % 4) * 5,
    }),
  );
}

function buildIncomingOrders(asOfDate: string): IncomingOrder[] {
  const orders = [
    {
      id: "order-a-x-confirmed",
      facilityId: "facility-a",
      medicineId: "medicine-x",
      quantity: 12,
      daysUntil: 2,
      status: "confirmed",
    },
    {
      id: "order-a-y-planned",
      facilityId: "facility-a",
      medicineId: "medicine-y",
      quantity: 35,
      daysUntil: 15,
      status: "planned",
    },
    {
      id: "order-b-x-confirmed",
      facilityId: "facility-b",
      medicineId: "medicine-x",
      quantity: 20,
      daysUntil: 40,
      status: "confirmed",
    },
    {
      id: "order-c-z-received",
      facilityId: "facility-c",
      medicineId: "medicine-z",
      quantity: 10,
      daysUntil: 1,
      status: "received",
    },
    {
      id: "order-d-a-cancelled",
      facilityId: "facility-d",
      medicineId: "medicine-a",
      quantity: 25,
      daysUntil: 5,
      status: "cancelled",
    },
  ];
  return orders.map((order) =>
    incomingOrderSchema.parse({
      id: order.id,
      facilityId: order.facilityId,
      medicineId: order.medicineId,
      quantity: order.quantity,
      expectedOn: addDays(asOfDate, order.daysUntil),
      status: order.status,
    }),
  );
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
    history: buildHistory(dailyUse, facilityId, medicineId),
  });
}

function buildHistory(
  dailyUse: number,
  facilityId: string,
  medicineId: string,
): number[] {
  if (facilityId === "facility-a" && medicineId === "medicine-x") {
    return Array.from({ length: HISTORY_DAYS }, () => dailyUse);
  }
  return Array.from({ length: HISTORY_DAYS }, (_, dayIndex) => {
    const trend =
      dayIndex < 60 ? 1 : 1 + ((dayIndex - 60) / 30) * HISTORY_VARIATION;
    const weeklyFactor = WEEKLY_USAGE_FACTORS[dayIndex % 7] ?? 1;
    return Math.round(dailyUse * trend * weeklyFactor * 100) / 100;
  });
}
