import type { z } from "zod";
import type {
  auditEntrySchema,
  acceptedTransferSchema,
  auditPageSchema,
  auditQuerySchema,
  aiExplanationFactsSchema,
  batchSchema,
  batchTransferAllocationSchema,
  consumptionRecordSchema,
  dashboardSchema,
  explanationSchema,
  expiryReportSchema,
  expiryActionSchema,
  expiryBatchResultSchema,
  expirySimulationInputSchema,
  expirySimulationResultSchema,
  expiryReportsResponseSchema,
  facilitySchema,
  forecastResultSchema,
  incomingOrderSchema,
  inventoryPositionSchema,
  medicineSchema,
  procurementRecommendationSchema,
  procurementPlanSchema,
  procurementPlanningInputSchema,
  procurementPlansResponseSchema,
  proposalRequestSchema,
  proposalResponseSchema,
  proposalsResponseSchema,
  predictionsResponseSchema,
  redistributionDonorSchema,
  redistributionInputSchema,
  redistributionPlanSchema,
  rejectedAlternativeSchema,
  roleSchema,
  supplierLeadTimeSchema,
  transferProposalSchema,
  dataChangeRequestSchema,
  emptyRequestSchema,
  workflowDecisionSchema,
  workflowStateSchema,
} from "./schemas.js";

export type AuditEntry = z.infer<typeof auditEntrySchema>;
export type AuditPage = z.infer<typeof auditPageSchema>;
export type AuditQuery = z.infer<typeof auditQuerySchema>;
export type AIExplanationFacts = z.infer<typeof aiExplanationFactsSchema>;
export type AcceptedTransfer = z.infer<typeof acceptedTransferSchema>;
export type Batch = z.infer<typeof batchSchema>;
export type BatchTransferAllocation = z.infer<
  typeof batchTransferAllocationSchema
>;
export type ConsumptionRecord = z.infer<typeof consumptionRecordSchema>;
export type Dashboard = z.infer<typeof dashboardSchema>;
export type ExpiryReportsResponse = z.infer<typeof expiryReportsResponseSchema>;
export type PredictionsResponse = z.infer<typeof predictionsResponseSchema>;
export type ProcurementPlansResponse = z.infer<
  typeof procurementPlansResponseSchema
>;
export type ProposalsResponse = z.infer<typeof proposalsResponseSchema>;
export type DecisionExplanation = z.infer<typeof explanationSchema>;
export type ExpiryAction = z.infer<typeof expiryActionSchema>;
export type ExpiryBatchResult = z.infer<typeof expiryBatchResultSchema>;
export type ExpirySimulationInput = z.infer<typeof expirySimulationInputSchema>;
export type ExpirySimulationResult = z.infer<
  typeof expirySimulationResultSchema
>;
export type ExpiryReport = z.infer<typeof expiryReportSchema>;
export type Facility = z.infer<typeof facilitySchema>;
export type ForecastResult = z.infer<typeof forecastResultSchema>;
export type IncomingOrder = z.infer<typeof incomingOrderSchema>;
export type InventoryPosition = z.infer<typeof inventoryPositionSchema>;
export type Medicine = z.infer<typeof medicineSchema>;
export type ProcurementRecommendation = z.infer<
  typeof procurementRecommendationSchema
>;
export type ProcurementPlan = z.infer<typeof procurementPlanSchema>;
export type ProcurementPlanningInput = z.infer<
  typeof procurementPlanningInputSchema
>;
export type ProposalRequest = z.infer<typeof proposalRequestSchema>;
export type ProposalResponse = z.infer<typeof proposalResponseSchema>;
export type RedistributionDonor = z.infer<typeof redistributionDonorSchema>;
export type RedistributionInput = z.infer<typeof redistributionInputSchema>;
export type RedistributionPlan = z.infer<typeof redistributionPlanSchema>;
export type RejectedAlternative = z.infer<typeof rejectedAlternativeSchema>;
export type Role = z.infer<typeof roleSchema>;
export type SupplierLeadTime = z.infer<typeof supplierLeadTimeSchema>;
export type TransferProposal = z.infer<typeof transferProposalSchema>;
export type DataChangeRequest = z.infer<typeof dataChangeRequestSchema>;
export type EmptyRequest = z.infer<typeof emptyRequestSchema>;
export type WorkflowDecision = z.infer<typeof workflowDecisionSchema>;
export type WorkflowState = z.infer<typeof workflowStateSchema>;
