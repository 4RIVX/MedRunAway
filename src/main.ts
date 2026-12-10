import {
  auditPageSchema,
  dashboardSchema,
  expiryReportsResponseSchema,
  procurementPlansResponseSchema,
  proposalRequestSchema,
  proposalResponseSchema,
  proposalsResponseSchema,
  roleSchema,
  transferProposalSchema,
} from "../shared/schemas.js";
import type {
  AuditPage,
  Dashboard,
  ExpiryReport,
  ForecastResult,
  InventoryPosition,
  ProcurementPlan,
  ProposalResponse,
  Role,
  TransferProposal,
  WorkflowDecision,
} from "../shared/types.js";
import "./styles.css";

const statusMessage = requiredElement("status-message", HTMLParagraphElement);
const errorMessage = requiredElement("error-message", HTMLParagraphElement);
const inventoryHead = requiredElement("inventory-head", HTMLTableRowElement);
const inventoryBody = requiredElement(
  "inventory-body",
  HTMLTableSectionElement,
);
const forecastList = requiredElement("forecast-list", HTMLUListElement);
const proposalContent = requiredElement("proposal-content", HTMLDivElement);
const explanationContent = requiredElement(
  "explanation-content",
  HTMLDivElement,
);
const explanationSource = requiredElement(
  "explanation-source",
  HTMLParagraphElement,
);
const earliestRisk = requiredElement("earliest-risk", HTMLParagraphElement);
const riskDetail = requiredElement("risk-detail", HTMLParagraphElement);
const transferSummary = requiredElement(
  "transfer-summary",
  HTMLParagraphElement,
);
const cancelButton = requiredElement("cancel-button", HTMLButtonElement);
const refreshButton = requiredElement("refresh-button", HTMLButtonElement);
const proposeButton = requiredElement("propose-button", HTMLButtonElement);
const demoRoleSelect = requiredElement("demo-role", HTMLSelectElement);
const demoMedicineSelect = requiredElement("demo-medicine", HTMLSelectElement);
const expirySummary = requiredElement("expiry-summary", HTMLParagraphElement);
const expiryList = requiredElement("expiry-list", HTMLUListElement);
const procurementSummary = requiredElement(
  "procurement-summary",
  HTMLParagraphElement,
);
const procurementList = requiredElement("procurement-list", HTMLUListElement);
const proposalHistory = requiredElement("proposal-history", HTMLUListElement);
const auditStatus = requiredElement("audit-status", HTMLParagraphElement);
const auditList = requiredElement("audit-list", HTMLOListElement);
const auditMoreButton = requiredElement("audit-more", HTMLButtonElement);
let activeRequest: AbortController | null = null;
let currentProposal: TransferProposal | null = null;
let auditCursor: string | null = null;

/** Load the dashboard and wire keyboard-operable demo actions. */
export function initializeDashboard(): void {
  refreshButton.addEventListener("click", () => void loadDashboard());
  proposeButton.addEventListener("click", () => void requestProposal());
  cancelButton.addEventListener("click", cancelActiveRequest);
  demoRoleSelect.addEventListener("change", () => void loadDashboard());
  auditMoreButton.addEventListener("click", () => void loadMoreAudit());
  updateRoleControls();
  void loadDashboard();
}

async function loadDashboard(): Promise<void> {
  const controller = beginRequest();
  setStatus("Loading synthetic inventory…");
  clearError();
  try {
    const response = await fetch("/api/dashboard", {
      signal: controller.signal,
    });
    const dashboard = dashboardSchema.parse(await readJson(response));
    renderDashboard(dashboard);
    const [expiryResponse] = await Promise.all([
      fetchJson("/api/expiry", undefined, controller.signal),
      loadWorkflowPanels(controller.signal, true),
    ]);
    const expiry = expiryReportsResponseSchema.parse(expiryResponse);
    renderExpiryReports(expiry.items);
    setStatus("Synthetic dashboard ready.");
  } catch (error: unknown) {
    showRequestError(error);
  } finally {
    finishRequest(controller);
  }
}

async function requestProposal(): Promise<void> {
  const controller = beginRequest();
  setStatus("Checking donor buffer and recipient stockout timing…");
  clearError();
  try {
    const result = proposalResponseSchema.parse(
      await fetchJson(
        "/api/proposals",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...getRoleHeaders(),
          },
          body: JSON.stringify(
            proposalRequestSchema.parse({
              scenarioId: demoMedicineSelect.value,
            }),
          ),
        },
        controller.signal,
      ),
    );
    renderProposal(result);
    await loadWorkflowPanels(controller.signal, false);
    setStatus("Proposal calculated. No stock has been moved.");
    requiredElement("explanation-heading", HTMLHeadingElement).focus();
  } catch (error: unknown) {
    showRequestError(error);
  } finally {
    finishRequest(controller);
  }
}

async function loadWorkflowPanels(
  signal: AbortSignal,
  renderCurrentProposal: boolean,
): Promise<void> {
  const headers = getRoleHeaders();
  const [proposalsResponse, auditResponse, procurementResponse] =
    await Promise.all([
      fetchJson("/api/proposals", { headers }, signal),
      fetchJson("/api/audit?limit=10", { headers }, signal),
      fetchJson("/api/procurement", { headers }, signal),
    ]);
  const proposals = proposalsResponseSchema.parse(proposalsResponse);
  const auditPage = auditPageSchema.parse(auditResponse);
  const procurement = procurementPlansResponseSchema.parse(procurementResponse);
  renderProposalHistory(proposals.items);
  renderAuditPage(auditPage, false);
  renderProcurementPlans(procurement.items);
  if (renderCurrentProposal) {
    renderSavedProposal(proposals.items.at(-1) ?? null);
  }
}

async function loadMoreAudit(): Promise<void> {
  if (!auditCursor) return;
  const controller = beginRequest();
  setStatus("Loading older audit events…");
  clearError();
  try {
    const response = await fetchJson(
      `/api/audit?cursor=${encodeURIComponent(auditCursor)}&limit=10`,
      { headers: getRoleHeaders() },
      controller.signal,
    );
    renderAuditPage(auditPageSchema.parse(response), true);
    setStatus("Audit events loaded.");
  } catch (error: unknown) {
    showRequestError(error);
  } finally {
    finishRequest(controller);
  }
}

async function fetchJson(
  url: string,
  options: RequestInit | undefined,
  signal: AbortSignal,
): Promise<unknown> {
  const response = await fetch(url, { ...options, signal });
  return readJson(response);
}

async function readJson(response: Response): Promise<unknown> {
  if (!response.ok)
    throw new Error(`Request failed with status ${String(response.status)}.`);
  return response.json() as Promise<unknown>;
}

function renderDashboard(dashboard: Dashboard): void {
  inventoryHead.replaceChildren(
    createTableHeading("Medicine"),
    ...dashboard.facilities.map((facility) =>
      createTableHeading(facility.name),
    ),
    createTableHeading("Signal"),
  );
  inventoryBody.replaceChildren(
    ...dashboard.medicines.map((medicine) =>
      createInventoryRow(medicine.id, medicine.name, dashboard),
    ),
  );
  const watchlist = dashboard.forecasts
    .filter((forecast) => forecast.stockoutDays !== null)
    .sort(
      (left, right) =>
        (left.stockoutDays ?? Infinity) - (right.stockoutDays ?? Infinity),
    )
    .slice(0, 8);
  forecastList.replaceChildren(
    ...watchlist.map((forecast) => createForecastItem(forecast, dashboard)),
  );
  if (watchlist.length === 0) {
    forecastList.append(
      createListItem("No usable consumption history is available."),
    );
  }
  const risk = watchlist[0];
  earliestRisk.textContent = risk
    ? [
        findMedicineName(dashboard, risk.medicineId),
        findFacilityName(dashboard, risk.facilityId),
      ].join(" · ")
    : "No estimate";
  riskDetail.textContent = risk
    ? [
        `${formatDays(risk.stockoutDays)} days of cover`,
        `${formatUnits(risk.dailyDemand)} units/day`,
      ].join(" · ")
    : "No usable demand history";
  const transfers = dashboard.redistributionPlan?.transfers ?? [];
  transferSummary.textContent =
    transfers.length > 0
      ? transfers.map(describeTransfer).join("; ")
      : "No feasible move";
}

function renderExpiryReports(reports: ExpiryReport[]): void {
  const atRisk = reports
    .filter((report) => report.result.projectedExpiredUnits > 0)
    .sort((left, right) => right.result.valueAtRisk - left.result.valueAtRisk)
    .slice(0, 8);
  expirySummary.textContent = [
    `${String(atRisk.length)} positions show projected expiry loss`,
    "in the 30-day simulation.",
  ].join(" ");
  expiryList.replaceChildren(...atRisk.map(createExpiryItem));
  if (atRisk.length === 0) {
    expiryList.append(
      createListItem(
        "No batches are projected to expire in the selected horizon.",
      ),
    );
  }
}

function createExpiryItem(report: ExpiryReport): HTMLLIElement {
  const item = document.createElement("li");
  const heading = document.createElement("h3");
  const action = report.result.rankedActions[0];
  const detail = document.createElement("p");
  const medicineName = humanizeIdentifier(report.medicineId);
  const facilityName = humanizeIdentifier(report.facilityId);
  heading.textContent = `${medicineName} at ${facilityName}`;
  const actionName = action ? humanizeIdentifier(action.action) : "";
  const expiryTiming = action
    ? action.daysUntilExpiry < 0
      ? `${String(Math.abs(action.daysUntilExpiry))} days past expiry`
      : `${String(action.daysUntilExpiry)} days until expiry`
    : "";
  const actionText = action
    ? [
        `${actionName} for ${String(action.units)} units`,
        expiryTiming,
        action.reason,
      ].join(": ")
    : "No recovery action is indicated.";
  detail.textContent = [
    `${String(report.result.projectedExpiredUnits)} units projected to expire`,
    `${formatCurrency(report.result.valueAtRisk)} at risk`,
    actionText,
  ].join(" · ");
  item.append(heading, detail);
  return item;
}

function renderProcurementPlans(plans: ProcurementPlan[]): void {
  const reorderNeeds = plans
    .filter((plan) => plan.recommendation.units > 0)
    .sort(
      (left, right) => right.recommendation.units - left.recommendation.units,
    )
    .slice(0, 8);
  procurementSummary.textContent = [
    `${String(reorderNeeds.length)} positions need replenishment`,
    "Approved receipts are netted in the planning horizon.",
  ].join("; ");
  procurementList.replaceChildren(...reorderNeeds.map(createProcurementItem));
  if (reorderNeeds.length === 0) {
    procurementList.append(
      createListItem("No reorder is indicated within the planning horizon."),
    );
  }
}

function createProcurementItem(plan: ProcurementPlan): HTMLLIElement {
  const item = document.createElement("li");
  const heading = document.createElement("h3");
  const detail = document.createElement("p");
  const reason = document.createElement("p");
  heading.textContent = [
    humanizeIdentifier(plan.medicineId),
    humanizeIdentifier(plan.facilityId),
  ].join(" · ");
  detail.textContent = [
    `Order ${String(plan.recommendation.units)} units`,
    `reorder point ${String(plan.recommendation.reorderPoint)}`,
    `lead-time demand ${String(plan.leadTimeDemandUnits)}`,
    `safety stock ${String(plan.safetyStockUnits)}`,
    `${String(plan.incomingOrderUnits)} due orders`,
    `${String(plan.acceptedTransferUnits)} approved transfer units`,
    `net available ${String(plan.netAvailableUnits)}`,
    humanizeIdentifier(plan.recommendation.supplierId),
  ].join(" · ");
  reason.textContent = plan.recommendation.reason;
  item.append(heading, detail, reason);
  return item;
}

function renderProposalHistory(proposals: TransferProposal[]): void {
  proposalHistory.replaceChildren(
    ...proposals.map((proposal) => {
      const item = document.createElement("li");
      item.textContent = describeProposal(proposal);
      return item;
    }),
  );
  if (proposals.length === 0) {
    proposalHistory.append(
      createListItem("No proposal has been created in this session."),
    );
  }
}

function describeProposal(proposal: TransferProposal): string {
  const medicineName = humanizeIdentifier(proposal.medicineId);
  const units = String(proposal.units);
  const route = [
    humanizeIdentifier(proposal.donorFacilityId),
    humanizeIdentifier(proposal.recipientFacilityId),
  ].join(" → ");
  return [`${medicineName}: ${units} units`, route, proposal.status].join(
    " · ",
  );
}

function renderSavedProposal(proposal: TransferProposal | null): void {
  currentProposal = proposal;
  if (!proposal) {
    const empty = document.createElement("p");
    empty.textContent = "Run the demo scenario to calculate a proposal.";
    proposalContent.replaceChildren(empty);
    return;
  }
  const summary = document.createElement("p");
  summary.textContent = [describeTransfer(proposal), proposal.status].join(
    " · ",
  );
  const reason = document.createElement("p");
  reason.textContent = proposal.reason;
  proposalContent.replaceChildren(
    summary,
    reason,
    createReviewActions(proposal),
  );
}

function createReviewActions(proposal: TransferProposal): HTMLDivElement {
  const actions = document.createElement("div");
  actions.className = "review-actions";
  if (proposal.status !== "pending") {
    const status = document.createElement("p");
    status.textContent = [
      `This proposal is ${proposal.status}`,
      "No physical action occurred.",
    ].join("; ");
    actions.append(status);
    return actions;
  }
  if (getSelectedRole() !== "approver") {
    const note = document.createElement("p");
    note.textContent =
      "Select the Approver role to review this simulated proposal.";
    actions.append(note);
    return actions;
  }
  actions.append(
    createActionButton(
      "Approve proposal",
      () => void reviewCurrentProposal("approve"),
    ),
    createActionButton(
      "Reject proposal",
      () => void reviewCurrentProposal("reject"),
    ),
  );
  return actions;
}

async function reviewCurrentProposal(
  decision: WorkflowDecision,
): Promise<void> {
  const proposal = currentProposal;
  if (!proposal || getSelectedRole() !== "approver") return;
  const controller = beginRequest();
  setStatus(`Submitting simulated ${decision}…`);
  clearError();
  try {
    const updated = transferProposalSchema.parse(
      await fetchJson(
        `/api/proposals/${encodeURIComponent(proposal.id)}/${decision}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...getRoleHeaders(),
          },
          body: JSON.stringify({}),
        },
        controller.signal,
      ),
    );
    currentProposal = updated;
    await loadWorkflowPanels(controller.signal, false);
    renderSavedProposal(updated);
    setStatus(`Proposal ${updated.status}. No stock was moved.`);
    requiredElement("proposal-heading", HTMLHeadingElement).focus();
  } catch (error: unknown) {
    showRequestError(error);
  } finally {
    finishRequest(controller);
  }
}

function createActionButton(
  label: string,
  action: () => void,
): HTMLButtonElement {
  const button = document.createElement("button");
  button.className = "button button-secondary";
  button.type = "button";
  button.textContent = label;
  button.disabled = activeRequest !== null;
  button.addEventListener("click", action);
  return button;
}

function renderAuditPage(page: AuditPage, append: boolean): void {
  if (!append) auditList.replaceChildren();
  for (const entry of page.items) {
    const item = document.createElement("li");
    const time = document.createElement("time");
    time.dateTime = entry.occurredAt;
    time.textContent = new Date(entry.occurredAt).toLocaleString();
    const detail = document.createElement("p");
    detail.textContent = [
      entry.action.replaceAll("_", " "),
      entry.actorRole,
      entry.details,
    ].join(" · ");
    item.append(time, detail);
    auditList.append(item);
  }
  if (auditList.childElementCount === 0) {
    auditList.append(createListItem("No audit events have been recorded."));
  }
  auditCursor = page.nextCursor;
  auditMoreButton.disabled = auditCursor === null || activeRequest !== null;
  const visibleEvents = String(auditList.childElementCount);
  auditStatus.textContent = `${visibleEvents} audit events shown.`;
}

function formatCurrency(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(value);
}

function getSelectedRole(): Role {
  return roleSchema.parse(demoRoleSelect.value);
}

function getRoleHeaders(): Record<string, string> {
  return { "X-Demo-Role": getSelectedRole() };
}

function updateRoleControls(): void {
  const isBusy = activeRequest !== null;
  const role = getSelectedRole();
  proposeButton.disabled = isBusy || role === "viewer";
  for (const button of proposalContent.querySelectorAll("button")) {
    button.disabled =
      isBusy || role !== "approver" || currentProposal?.status !== "pending";
  }
}

function createTableHeading(label: string): HTMLTableCellElement {
  const heading = document.createElement("th");
  heading.scope = "col";
  heading.textContent = label;
  return heading;
}

function createInventoryRow(
  medicineId: string,
  medicineName: string,
  dashboard: Dashboard,
): HTMLTableRowElement {
  const row = document.createElement("tr");
  const medicineCell = document.createElement("th");
  medicineCell.scope = "row";
  medicineCell.textContent = medicineName;
  row.append(medicineCell);
  for (const facility of dashboard.facilities) {
    row.append(createInventoryCell(medicineId, facility.id, dashboard));
  }
  row.append(createSignalCell(medicineId, dashboard));
  return row;
}

function createInventoryCell(
  medicineId: string,
  facilityId: string,
  dashboard: Dashboard,
): HTMLTableCellElement {
  const cell = document.createElement("td");
  const position = findPosition(dashboard, facilityId, medicineId);
  const forecast = findForecast(dashboard, facilityId, medicineId);
  const daysOfCover = formatDays(forecast?.stockoutDays ?? null);
  cell.textContent = position
    ? `${String(position.units)} units · ${daysOfCover} d cover`
    : "No record";
  return cell;
}

function createSignalCell(
  medicineId: string,
  dashboard: Dashboard,
): HTMLTableCellElement {
  const cell = document.createElement("td");
  const forecast = dashboard.forecasts
    .filter(
      (entry) => entry.medicineId === medicineId && entry.stockoutDays !== null,
    )
    .sort(
      (left, right) =>
        (left.stockoutDays ?? Infinity) - (right.stockoutDays ?? Infinity),
    )[0];
  const isRisk =
    forecast?.stockoutDays !== null &&
    forecast !== undefined &&
    forecast.stockoutDays <= 7;
  cell.textContent = isRisk
    ? `⚠ At risk · ${findFacilityName(dashboard, forecast.facilityId)}`
    : "Within horizon";
  cell.className = isRisk ? "risk-text" : "steady-text";
  return cell;
}

function createForecastItem(
  forecast: ForecastResult,
  dashboard: Dashboard,
): HTMLLIElement {
  const item = document.createElement("li");
  const title = document.createElement("h3");
  const detail = document.createElement("p");
  const marker =
    forecast.stockoutDays !== null && forecast.stockoutDays <= 7
      ? "⚠ At risk"
      : "Monitor";
  const demandRange = `${formatUnits(forecast.lowerDailyDemand)}–${formatUnits(forecast.upperDailyDemand)}`;
  title.textContent = [
    `${marker}: ${findMedicineName(dashboard, forecast.medicineId)}`,
    `at ${findFacilityName(dashboard, forecast.facilityId)}`,
  ].join(" ");
  detail.textContent = [
    `${formatDays(forecast.stockoutDays)} days of cover`,
    `${formatUnits(forecast.dailyDemand)} units/day`,
    `range ${demandRange}`,
    `${forecast.confidence} confidence`,
  ].join(" · ");
  item.append(title, detail);
  return item;
}

function renderProposal(result: ProposalResponse): void {
  const proposal = result.proposal;
  currentProposal = proposal;
  const plan = result.redistributionPlan;
  const proposalText = document.createElement("p");
  const transferDescription = plan.transfers.map(describeTransfer).join("; ");
  const transferNoun = plan.transfers.length === 1 ? "transfer" : "transfers";
  proposalText.textContent = proposal
    ? [
        `Proposed ${transferNoun}`,
        transferDescription,
        "Pending simulated approval",
      ].join(" · ")
    : "No safe transfer is proposed for this selected medicine.";
  const proposalReason = document.createElement("p");
  proposalReason.textContent =
    proposal?.reason ??
    "No transfer was created; review the constrained alternatives and procurement fallback.";
  const planSummary = document.createElement("p");
  const allocatedUnits = String(plan.allocatedUnits);
  const requestedUnits = String(plan.requestedUnits);
  const unallocatedUnits = String(plan.unallocatedUnits);
  planSummary.textContent = [
    `Plan allocated ${allocatedUnits} of ${requestedUnits} requested units`,
    `${unallocatedUnits} remain unallocated`,
  ].join("; ");
  const reasons = document.createElement("ul");
  reasons.setAttribute("aria-label", "Redistribution plan reasons");
  for (const reason of plan.reasons) reasons.append(createListItem(reason));
  const alternatives = document.createElement("ul");
  alternatives.setAttribute("aria-label", "Rejected donor alternatives");
  if (plan.rejectedAlternatives.length === 0) {
    alternatives.append(
      createListItem("No donor alternatives were rejected by this plan."),
    );
  }
  for (const alternative of plan.rejectedAlternatives) {
    alternatives.append(
      createListItem(
        [
          `${humanizeIdentifier(alternative.donorFacilityId)}:`,
          alternative.failedConstraint.replaceAll("_", " "),
          alternative.reason,
        ].join(" "),
      ),
    );
  }
  proposalContent.replaceChildren(
    proposalText,
    proposalReason,
    planSummary,
    reasons,
    alternatives,
    ...(proposal ? [createReviewActions(proposal)] : []),
    createProcurementFallback(result.procurementFallback),
  );
  const why = document.createElement("p");
  why.textContent = result.explanation.why;
  const facts = document.createElement("dl");
  facts.className = "fact-list";
  facts.setAttribute("aria-label", "Computed inputs behind this explanation");
  const computedFacts = [
    { label: "Medicine", value: result.facts.medicineName },
    { label: "Recipient", value: result.facts.recipientFacilityName },
    {
      label: "Affected facilities",
      value:
        result.explanation.affectedFacilities.join(", ") || "None identified",
    },
    {
      label: "Donor",
      value: result.facts.donorFacilityName ?? "No donor selected",
    },
    { label: "Days of cover", value: formatDays(result.facts.daysOfCover) },
    {
      label: "Daily demand",
      value: `${formatUnits(result.facts.dailyDemand)} units`,
    },
    {
      label: "Lead time",
      value: `${String(result.facts.leadTimeDays)} days`,
    },
    {
      label: "Transfer quantity",
      value: `${String(result.facts.transferUnits)} units`,
    },
    {
      label: "Donor reserve",
      value: `${String(result.facts.donorReserveUnits)} units`,
    },
    { label: "Forecast confidence", value: result.facts.confidence },
  ];
  for (const fact of computedFacts) appendFact(facts, fact.label, fact.value);
  const action = document.createElement("p");
  action.textContent = result.explanation.suggestedAction;
  const driverList = document.createElement("ul");
  driverList.setAttribute("aria-label", "Computed shortage drivers");
  for (const driver of result.facts.shortageDrivers) {
    driverList.append(createListItem(describeShortageDriver(driver)));
  }
  if (driverList.childElementCount === 0)
    driverList.append(
      createListItem("No computed near-term shortage drivers."),
    );
  const caveats = document.createElement("ul");
  for (const caveat of result.explanation.caveats)
    caveats.append(createListItem(caveat));
  explanationSource.textContent =
    result.source === "gemini"
      ? "Explanation source: Gemini (schema checked; computed facts only)."
      : "Explanation source: deterministic template.";
  explanationContent.replaceChildren(facts, why, driverList, action, caveats);
}

function createProcurementFallback(
  plan: ProcurementPlan,
): HTMLParagraphElement {
  const fallback = document.createElement("p");
  fallback.textContent = `Procurement fallback: ${String(plan.recommendation.units)} units recommended. ${plan.recommendation.reason}`;
  return fallback;
}

function describeShortageDriver(
  driver: ProposalResponse["facts"]["shortageDrivers"][number],
): string {
  const labels: Record<
    ProposalResponse["facts"]["shortageDrivers"][number]["reasons"][number],
    string
  > = {
    recent_demand_above_history: `recent demand ${formatUnits(driver.recentDailyDemand)} units/day exceeds historical ${formatUnits(driver.historicalDailyDemand)} units/day`,
    upward_trend: `demand trend is increasing by ${formatUnits(driver.trendPerDay)} units/day`,
    cover_below_lead_time: `${formatDays(driver.daysOfCover)} days of cover is below the ${String(driver.leadTimeDays)}-day supplier lead time`,
    no_incoming_order: "no incoming order is recorded",
    incoming_order_after_stockout:
      "the next incoming order is later than projected stockout",
    batch_expires_before_use: `${String(driver.expiringBatchCount)} batch(es) are projected to expire before use`,
  };
  return `${driver.facilityName}: ${driver.reasons.map((reason) => labels[reason]).join("; ")}`;
}

function createListItem(text: string): HTMLLIElement {
  const item = document.createElement("li");
  item.textContent = text;
  return item;
}

function appendFact(
  list: HTMLDListElement,
  label: string,
  value: string,
): void {
  const term = document.createElement("dt");
  const description = document.createElement("dd");
  term.textContent = label;
  description.textContent = value;
  list.append(term, description);
}

function humanizeIdentifier(value: string): string {
  return value
    .split("-")
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(" ");
}

function describeTransfer(transfer: TransferProposal): string {
  const route = [
    humanizeIdentifier(transfer.donorFacilityId),
    humanizeIdentifier(transfer.recipientFacilityId),
  ].join(" → ");
  return [`${String(transfer.units)} units`, route].join(" · ");
}

function findPosition(
  dashboard: Dashboard,
  facilityId: string,
  medicineId: string,
): InventoryPosition | undefined {
  return dashboard.positions.find(
    (position) =>
      position.facilityId === facilityId && position.medicineId === medicineId,
  );
}

function findForecast(
  dashboard: Dashboard,
  facilityId: string,
  medicineId: string,
): ForecastResult | undefined {
  return dashboard.forecasts.find(
    (forecast) =>
      forecast.facilityId === facilityId && forecast.medicineId === medicineId,
  );
}

function findMedicineName(dashboard: Dashboard, medicineId: string): string {
  return (
    dashboard.medicines.find((medicine) => medicine.id === medicineId)?.name ??
    medicineId
  );
}

function findFacilityName(dashboard: Dashboard, facilityId: string): string {
  return (
    dashboard.facilities.find((facility) => facility.id === facilityId)?.name ??
    facilityId
  );
}

function formatDays(days: number | null): string {
  return days === null ? "—" : days.toFixed(1);
}

function formatUnits(units: number): string {
  return units.toFixed(2);
}

function beginRequest(): AbortController {
  activeRequest?.abort();
  activeRequest = new AbortController();
  cancelButton.disabled = false;
  refreshButton.disabled = true;
  auditMoreButton.disabled = true;
  updateRoleControls();
  return activeRequest;
}

function finishRequest(controller: AbortController): void {
  if (activeRequest !== controller) return;
  activeRequest = null;
  cancelButton.disabled = true;
  refreshButton.disabled = false;
  auditMoreButton.disabled = auditCursor === null;
  updateRoleControls();
}

function cancelActiveRequest(): void {
  activeRequest?.abort();
  setStatus("Request cancelled.");
}

function setStatus(message: string): void {
  statusMessage.textContent = message;
}

function clearError(): void {
  errorMessage.hidden = true;
  errorMessage.textContent = "";
}

function showRequestError(error: unknown): void {
  if (error instanceof DOMException && error.name === "AbortError") {
    setStatus("Request cancelled.");
    return;
  }
  errorMessage.hidden = false;
  errorMessage.textContent =
    error instanceof Error
      ? error.message
      : "Unable to load the planning data.";
  setStatus("The request did not complete.");
}

function requiredElement<T extends HTMLElement>(
  id: string,
  expectedType: new () => T,
): T {
  const element = document.getElementById(id);
  if (!(element instanceof expectedType))
    throw new Error(
      `Required page element is missing or has the wrong type: ${id}`,
    );
  return element;
}

initializeDashboard();
