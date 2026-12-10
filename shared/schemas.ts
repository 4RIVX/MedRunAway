import { z } from "zod";

const identifier = z
  .string()
  .trim()
  .min(1)
  .max(48)
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/);
const shortLabel = z.string().trim().min(1).max(100);
const dateOnly = z.iso.date();

/** A facility's location, storage limit, and estimated transport context. */
export const facilitySchema = z.strictObject({
  id: identifier,
  name: shortLabel,
  distanceKm: z.number().min(0).max(100_000),
  transportTimeDays: z.number().int().min(0).max(365),
  storageCapacityUnits: z.number().int().positive().max(10_000_000),
});

/** A medicine and its normalized inventory unit. */
export const medicineSchema = z.strictObject({
  id: identifier,
  name: shortLabel,
  unit: z.string().trim().min(1).max(24),
  unitValue: z.number().min(0).max(10_000_000),
});

/** A dated batch used by expiry-aware stock calculations. */
export const batchSchema = z.strictObject({
  id: identifier,
  facilityId: identifier,
  medicineId: identifier,
  quantity: z.number().int().min(0).max(10_000_000),
  expiresOn: dateOnly,
});

/** Batch-level expiry simulation input with bounded horizon and demand. */
export const expirySimulationInputSchema = z.strictObject({
  asOfDate: dateOnly,
  horizonDays: z.number().int().min(1).max(365),
  dailyDemand: z.number().min(0).max(100_000),
  unitValue: z.number().min(0).max(10_000_000),
  transportDays: z.number().int().min(0).max(365),
  batches: z.array(batchSchema).max(500),
});

/** Suggested action for stock projected to expire. */
export const expiryActionSchema = z.strictObject({
  batchId: identifier,
  action: z.enum(["use-first", "transfer", "discount", "write-off"]),
  units: z.number().min(0).max(10_000_000),
  daysUntilExpiry: z.number().int(),
  priority: z.number().int().positive(),
  reason: z.string().trim().min(1).max(300),
});

/** Projected batch stock after FEFO depletion and any expiry loss. */
export const expiryBatchResultSchema = z.strictObject({
  batchId: identifier,
  remainingUnitsAtHorizon: z.number().min(0).max(10_000_000),
  projectedExpiredUnits: z.number().min(0).max(10_000_000),
  daysUntilExpiry: z.number().int(),
});

/** Complete FEFO expiry projection, value at risk, and ranked actions. */
export const expirySimulationResultSchema = z.strictObject({
  projectedExpiredUnits: z.number().min(0).max(10_000_000),
  valueAtRisk: z.number().min(0).max(100_000_000_000),
  batches: z.array(expiryBatchResultSchema).max(500),
  rankedActions: z.array(expiryActionSchema).max(500),
});

/** A daily facility consumption observation. */
export const consumptionRecordSchema = z.strictObject({
  facilityId: identifier,
  medicineId: identifier,
  date: dateOnly,
  units: z.number().min(0).max(100_000),
});

/** Supplier replenishment timing and minimum order constraint. */
export const supplierLeadTimeSchema = z.strictObject({
  supplierId: identifier,
  medicineId: identifier,
  leadTimeDays: z.number().int().min(0).max(365),
  minimumOrderQuantity: z.number().int().positive().max(10_000_000),
});

/** An expected order that has not yet been received. */
export const incomingOrderSchema = z.strictObject({
  id: identifier,
  facilityId: identifier,
  medicineId: identifier,
  quantity: z.number().int().positive().max(10_000_000),
  expectedOn: dateOnly,
  status: z.enum(["planned", "confirmed", "received", "cancelled"]),
});

/** Authorized application roles; physical inventory actions are out of scope. */
export const roleSchema = z.enum(["viewer", "planner", "approver"]);

/** A recommend-only redistribution proposal. */
export const transferProposalSchema = z.strictObject({
  id: identifier,
  medicineId: identifier,
  donorFacilityId: identifier,
  recipientFacilityId: identifier,
  units: z.number().int().positive().max(10_000_000),
  status: z.enum(["pending", "approved", "rejected"]),
  reason: z.string().trim().min(1).max(500),
});

/** Eligible donor inventory and its safety, buffer, route, and batch limits. */
export const redistributionDonorSchema = z.strictObject({
  donorFacilityId: identifier,
  medicineId: identifier,
  onHandUnits: z.number().int().min(0).max(10_000_000),
  dailyDemand: z.number().min(0).max(100_000),
  safetyStockUnits: z.number().int().min(0).max(10_000_000),
  postTransferBufferDays: z.number().int().min(0).max(365),
  distanceKm: z.number().min(0).max(100_000),
  transportDays: z.number().int().min(0).max(365),
  batches: z.array(batchSchema).max(500),
});

/** Request constraints for a deterministic, multi-donor transfer plan. */
export const redistributionInputSchema = z.strictObject({
  asOfDate: dateOnly,
  medicineId: identifier,
  recipientFacilityId: identifier,
  recipientStockoutDays: z.number().min(0).max(365),
  recipientDemandUnits: z.number().int().min(0).max(10_000_000),
  recipientAvailableCapacityUnits: z.number().int().min(0).max(10_000_000),
  minimumShelfLifeDaysOnArrival: z.number().int().min(1).max(365),
  donors: z.array(redistributionDonorSchema).max(100),
});

/** Batch-level quantities allocated to one recipient. */
export const batchTransferAllocationSchema = z.strictObject({
  batchId: identifier,
  donorFacilityId: identifier,
  recipientFacilityId: identifier,
  units: z.number().int().positive().max(10_000_000),
});

/** Constraint that excluded a donor candidate from a transfer plan. */
export const rejectedAlternativeSchema = z.strictObject({
  donorFacilityId: identifier,
  failedConstraint: z.enum([
    "medicine_mismatch",
    "same_facility",
    "donor_surplus",
    "donor_buffer",
    "transit_cutoff",
    "batch_shelf_life",
    "recipient_demand",
    "recipient_storage_capacity",
  ]),
  availableUnits: z.number().int().min(0).max(10_000_000),
  reason: z.string().trim().min(1).max(300),
});

/** Complete output from constrained redistribution planning. */
export const redistributionPlanSchema = z.strictObject({
  medicineId: identifier,
  recipientFacilityId: identifier,
  requestedUnits: z.number().int().min(0).max(10_000_000),
  allocatedUnits: z.number().int().min(0).max(10_000_000),
  unallocatedUnits: z.number().int().min(0).max(10_000_000),
  transfers: z.array(transferProposalSchema).max(100),
  batchAllocations: z.array(batchTransferAllocationSchema).max(500),
  reasons: z.array(z.string().trim().min(1).max(300)).max(100),
  rejectedAlternatives: z.array(rejectedAlternativeSchema).max(100),
});

/** A suggested purchase quantity with its deterministic rationale. */
export const procurementRecommendationSchema = z.strictObject({
  id: identifier,
  facilityId: identifier,
  medicineId: identifier,
  supplierId: identifier,
  units: z.number().int().min(0).max(10_000_000),
  reorderPoint: z.number().int().min(0).max(10_000_000),
  reason: z.string().trim().min(1).max(500),
});

/** An approved transfer with an expected arrival date for procurement netting. */
export const acceptedTransferSchema = z.strictObject({
  id: identifier,
  medicineId: identifier,
  recipientFacilityId: identifier,
  units: z.number().int().positive().max(10_000_000),
  expectedOn: dateOnly,
  status: z.literal("approved"),
});

/** Inputs for deterministic supplier-aware reorder planning. */
export const procurementPlanningInputSchema = z.strictObject({
  asOfDate: dateOnly,
  facilityId: identifier,
  medicineId: identifier,
  currentStockUnits: z.number().int().min(0).max(10_000_000),
  dailyDemand: z.number().min(0).max(9_000),
  safetyStockDays: z.number().int().min(0).max(180),
  planningHorizonDays: z.number().int().min(1).max(365),
  supplier: supplierLeadTimeSchema,
  incomingOrders: z.array(incomingOrderSchema).max(100),
  acceptedTransfers: z.array(acceptedTransferSchema).max(100),
});

/** Auditable quantities behind a supplier reorder recommendation. */
export const procurementPlanSchema = z.strictObject({
  asOfDate: dateOnly,
  facilityId: identifier,
  medicineId: identifier,
  planningHorizonDays: z.number().int().min(1).max(365),
  leadTimeDemandUnits: z.number().int().min(0),
  safetyStockUnits: z.number().int().min(0),
  targetStockUnits: z.number().int().min(0),
  incomingOrderUnits: z.number().int().min(0),
  acceptedTransferUnits: z.number().int().min(0),
  netAvailableUnits: z.number().int().min(0),
  recommendation: procurementRecommendationSchema,
});

/** An append-only record of a simulated workflow event. */
export const auditEntrySchema = z.strictObject({
  id: identifier,
  occurredAt: z.iso.datetime(),
  actorRole: roleSchema,
  action: z.enum([
    "proposal_created",
    "proposal_approved",
    "proposal_rejected",
    "data_changed",
  ]),
  entityId: identifier,
  details: z.string().trim().min(1).max(500),
});

/** Approval decision allowed for a pending transfer proposal. */
export const workflowDecisionSchema = z.enum(["approve", "reject"]);

/** Append-only in-memory workflow state used by the simulated demo. */
export const workflowStateSchema = z.strictObject({
  proposals: z.array(transferProposalSchema).max(10_000),
  auditEntries: z.array(auditEntrySchema).max(10_000),
});

/** Current medicine quantity and up to 90 recent daily observations. */
export const inventoryPositionSchema = z.strictObject({
  facilityId: identifier,
  medicineId: identifier,
  units: z.number().int().min(0).max(10_000_000),
  history: z.array(z.number().min(0).max(100_000).nullable()).max(90),
});

/** Request fields accepted by the safe, fixed demo workflow. */
export const proposalRequestSchema = z.strictObject({
  scenarioId: z.enum([
    "medicine-x-stockout",
    "medicine-y-stockout",
    "medicine-z-stockout",
  ]),
});
export const proposalIdSchema = identifier;

/** Computed deterministic forecast output for one facility and medicine. */
export const forecastResultSchema = z.strictObject({
  facilityId: identifier,
  medicineId: identifier,
  dailyDemand: z.number().min(0),
  lowerDailyDemand: z.number().min(0),
  upperDailyDemand: z.number().min(0),
  trendPerDay: z.number(),
  stockoutDays: z.number().min(0).nullable(),
  leadTimeDays: z.number().int().min(0),
  stockoutBeforeLeadTime: z.boolean(),
  confidence: z.enum(["low", "medium", "high"]),
  lowConfidence: z.boolean(),
});

/** Schema-checked explanation content; it contains no generated calculations. */
export const explanationSchema = z.strictObject({
  why: z.string().trim().min(1).max(500),
  affectedFacilities: z.array(shortLabel).max(10),
  suggestedAction: z.string().trim().min(1).max(300),
  caveats: z.array(z.string().trim().min(1).max(200)).max(10),
});

/** Batch-level expiry report tied to a synthetic facility and medicine. */
export const expiryReportSchema = z.strictObject({
  facilityId: identifier,
  medicineId: identifier,
  result: expirySimulationResultSchema,
});

/** Strict pagination contract for the append-only audit endpoint. */
export const auditQuerySchema = z.strictObject({
  cursor: z
    .string()
    .regex(/^\d{1,8}$/)
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

/** Page of audit entries and the next offset cursor, if any. */
export const auditPageSchema = z.strictObject({
  items: z.array(auditEntrySchema).max(100),
  nextCursor: z.string().nullable(),
});

/** Body accepted by the value-free simulated data-change audit endpoint. */
export const dataChangeRequestSchema = z.strictObject({
  entityId: identifier,
});

/** Empty strict body for approve/reject endpoints. */
export const emptyRequestSchema = z.strictObject({});

/** Fixed, computed facts permitted in an explanation request to Gemini. */
export const aiExplanationFactsSchema = z.strictObject({
  medicineName: z.enum([
    "Medicine X",
    "Medicine Y",
    "Medicine Z",
    "Medicine A",
    "Medicine B",
    "Medicine C",
    "Medicine D",
    "Medicine E",
    "Medicine F",
    "Medicine G",
    "Medicine H",
    "Medicine I",
  ]),
  recipientFacilityName: z.enum([
    "Facility A",
    "Facility B",
    "Facility C",
    "Facility D",
  ]),
  donorFacilityName: z
    .enum(["Facility A", "Facility B", "Facility C", "Facility D"])
    .nullable(),
  daysOfCover: z.number().min(0).max(365),
  dailyDemand: z.number().min(0).max(100_000),
  leadTimeDays: z.number().int().min(0).max(365),
  transferUnits: z.number().int().min(0).max(10_000_000),
  donorReserveUnits: z.number().int().min(0).max(10_000_000),
  confidence: z.enum(["low", "medium", "high"]),
  shortageDrivers: z
    .array(
      z.strictObject({
        facilityName: z.enum([
          "Facility A",
          "Facility B",
          "Facility C",
          "Facility D",
        ]),
        reasons: z
          .array(
            z.enum([
              "recent_demand_above_history",
              "upward_trend",
              "cover_below_lead_time",
              "no_incoming_order",
              "incoming_order_after_stockout",
              "batch_expires_before_use",
            ]),
          )
          .min(1)
          .max(6),
        recentDailyDemand: z.number().min(0).max(100_000),
        historicalDailyDemand: z.number().min(0).max(100_000),
        trendPerDay: z.number().min(-100_000).max(100_000),
        daysOfCover: z.number().min(0).max(365).nullable(),
        leadTimeDays: z.number().int().min(0).max(365),
        incomingOrderStatus: z.enum(["none", "late", "on_time"]),
        expiringBatchCount: z.number().int().min(0).max(500),
      }),
    )
    .max(20),
});

/** Complete synthetic dashboard payload rendered by the client. */
export const dashboardSchema = z.strictObject({
  generatedAt: z.iso.datetime(),
  source: z.literal("synthetic"),
  facilities: z.array(facilitySchema).max(20),
  medicines: z.array(medicineSchema).max(40),
  batches: z.array(batchSchema).max(500),
  positions: z.array(inventoryPositionSchema).max(500),
  forecasts: z.array(forecastResultSchema).max(500),
  expiryReports: z.array(expiryReportSchema).max(500),
  procurementPlans: z.array(procurementPlanSchema).max(500),
  proposal: transferProposalSchema.nullable(),
  redistributionPlan: redistributionPlanSchema.nullable(),
});

/** Bounded prediction list response, labelled as synthetic. */
export const predictionsResponseSchema = z.strictObject({
  source: z.literal("synthetic"),
  items: z.array(forecastResultSchema).max(500),
});

/** Bounded expiry report list response, labelled as synthetic. */
export const expiryReportsResponseSchema = z.strictObject({
  source: z.literal("synthetic"),
  items: z.array(expiryReportSchema).max(500),
});

/** Bounded procurement plan list response, labelled as synthetic. */
export const procurementPlansResponseSchema = z.strictObject({
  source: z.literal("synthetic"),
  items: z.array(procurementPlanSchema).max(500),
});

/** Bounded transfer list response for the simulated role workflow. */
export const proposalsResponseSchema = z.strictObject({
  items: z.array(transferProposalSchema).max(10_000),
});

/** Proposal response and its deterministic explanation provenance. */
export const proposalResponseSchema = z.strictObject({
  proposal: transferProposalSchema.nullable(),
  redistributionPlan: redistributionPlanSchema,
  facts: aiExplanationFactsSchema,
  explanation: explanationSchema,
  source: z.enum(["gemini", "template"]),
  procurementFallback: procurementPlanSchema,
});
