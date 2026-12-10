import { dashboardSchema, proposalResponseSchema } from "../shared/schemas.js";
import type {
  Dashboard,
  ForecastResult,
  InventoryPosition,
  ProposalResponse,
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
let activeRequest: AbortController | null = null;

/** Load the dashboard and wire keyboard-operable demo actions. */
export function initializeDashboard(): void {
  refreshButton.addEventListener("click", () => void loadDashboard());
  proposeButton.addEventListener("click", () => void requestProposal());
  cancelButton.addEventListener("click", cancelActiveRequest);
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
    const response = await fetch("/api/proposals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scenarioId: "medicine-x-stockout" }),
      signal: controller.signal,
    });
    const result = proposalResponseSchema.parse(await readJson(response));
    renderProposal(result);
    setStatus("Proposal calculated. No stock has been moved.");
    requiredElement("explanation-heading", HTMLHeadingElement).focus();
  } catch (error: unknown) {
    showRequestError(error);
  } finally {
    finishRequest(controller);
  }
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
    ? `${findMedicineName(dashboard, risk.medicineId)} · ${findFacilityName(dashboard, risk.facilityId)}`
    : "No estimate";
  riskDetail.textContent = risk
    ? `${formatDays(risk.stockoutDays)} days of cover · ${formatUnits(risk.dailyDemand)} units/day`
    : "No usable demand history";
  const transfers = dashboard.redistributionPlan?.transfers ?? [];
  transferSummary.textContent =
    transfers.length > 0
      ? transfers
          .map(
            (transfer) =>
              `${String(transfer.units)} units · ${humanizeIdentifier(transfer.donorFacilityId)} → ${humanizeIdentifier(transfer.recipientFacilityId)}`,
          )
          .join("; ")
      : "No feasible move";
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
  cell.textContent = position
    ? `${String(position.units)} units · ${formatDays(forecast?.stockoutDays ?? null)} d cover`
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
  title.textContent = `${marker}: ${findMedicineName(dashboard, forecast.medicineId)} at ${findFacilityName(dashboard, forecast.facilityId)}`;
  detail.textContent = `${formatDays(forecast.stockoutDays)} days of cover · ${formatUnits(forecast.dailyDemand)} units/day · range ${formatUnits(forecast.lowerDailyDemand)}–${formatUnits(forecast.upperDailyDemand)} · ${forecast.confidence} confidence`;
  item.append(title, detail);
  return item;
}

function renderProposal(result: ProposalResponse): void {
  const proposal = result.proposal;
  const plan = result.redistributionPlan;
  const proposalText = document.createElement("p");
  const transferDescription = plan.transfers
    .map(
      (transfer) =>
        `${String(transfer.units)} units of ${humanizeIdentifier(transfer.medicineId)} from ${humanizeIdentifier(transfer.donorFacilityId)} to ${humanizeIdentifier(transfer.recipientFacilityId)}`,
    )
    .join("; ");
  const transferNoun = plan.transfers.length === 1 ? "transfer" : "transfers";
  proposalText.textContent = `Proposed ${transferNoun}: ${transferDescription} · Pending simulated approval`;
  const proposalReason = document.createElement("p");
  proposalReason.textContent = proposal.reason;
  const planSummary = document.createElement("p");
  planSummary.textContent = `Plan allocated ${String(plan.allocatedUnits)} of ${String(plan.requestedUnits)} requested units; ${String(plan.unallocatedUnits)} remain unallocated.`;
  const reasons = document.createElement("ul");
  reasons.setAttribute("aria-label", "Redistribution plan reasons");
  for (const reason of plan.reasons) reasons.append(createListItem(reason));
  const alternatives = document.createElement("ul");
  alternatives.setAttribute("aria-label", "Rejected donor alternatives");
  if (plan.rejectedAlternatives.length === 0) {
    alternatives.append(createListItem("No donor alternatives were rejected."));
  }
  for (const alternative of plan.rejectedAlternatives) {
    alternatives.append(
      createListItem(
        `${humanizeIdentifier(alternative.donorFacilityId)}: ${alternative.failedConstraint.replaceAll("_", " ")} — ${alternative.reason}`,
      ),
    );
  }
  proposalContent.replaceChildren(
    proposalText,
    proposalReason,
    planSummary,
    reasons,
    alternatives,
  );
  const why = document.createElement("p");
  why.textContent = result.explanation.why;
  const action = document.createElement("p");
  action.textContent = result.explanation.suggestedAction;
  const caveats = document.createElement("ul");
  for (const caveat of result.explanation.caveats)
    caveats.append(createListItem(caveat));
  explanationSource.textContent =
    result.source === "gemini"
      ? "Explanation source: Gemini (schema checked; computed facts only)."
      : "Explanation source: deterministic template.";
  explanationContent.replaceChildren(why, action, caveats);
}

function createListItem(text: string): HTMLLIElement {
  const item = document.createElement("li");
  item.textContent = text;
  return item;
}

function humanizeIdentifier(value: string): string {
  return value
    .split("-")
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(" ");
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
  proposeButton.disabled = true;
  return activeRequest;
}

function finishRequest(controller: AbortController): void {
  if (activeRequest !== controller) return;
  activeRequest = null;
  cancelButton.disabled = true;
  refreshButton.disabled = false;
  proposeButton.disabled = false;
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
