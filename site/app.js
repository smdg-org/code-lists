import { findParentCompany, localToday, normalizeCode, parentCompanyLabel, prefill, validateRecords, validateRequest } from "./core.js";
import { countries } from "./countries.js";
import { downloadApplicationForm } from "./application-form.js";
import { linkedValue, websiteShortcut } from "./links.js";

const form = document.querySelector("#request-form");
const controls = document.querySelector("#form-controls");
const result = document.querySelector("#validation-result");
const selector = document.querySelector("#existing-code");
const nameSelector = document.querySelector("#existing-name");
const countrySelect = document.querySelector("#country");
const field = id => document.getElementById(id);
const parentSelect = field("parentCompany");
let records = [];
let mode = "add";
let pendingRequest;
const updateWebsiteShortcut = websiteShortcut(field("website"));

function updateDateLimits() {
  const today = localToday();
  field("validFrom").min = today;
  field("validTo").min = field("validFrom").value > today ? field("validFrom").value : today;
}

for (const country of countries) {
  countrySelect.add(new Option(country.name, country.name));
}
for (const input of form.querySelectorAll("[name]:not([type=radio])")) {
  if (input.name === "code") continue;
  const error = document.createElement("span");
  error.id = `${input.id}-error`;
  error.className = "error";
  error.setAttribute("aria-live", "polite");
  input.setAttribute("aria-describedby", [input.getAttribute("aria-describedby"), error.id].filter(Boolean).join(" "));
  input.closest(".field").append(error);
}

function clearFeedback() {
  result.hidden = true;
  result.classList.remove("has-errors");
  result.replaceChildren();
  for (const error of form.querySelectorAll(".error")) error.textContent = "";
  for (const input of form.querySelectorAll("[aria-invalid]")) input.removeAttribute("aria-invalid");
}

function showParentOptions(selected) {
  const options = document.createDocumentFragment();
  options.append(parentSelect.options[0]);
  for (const record of records) {
    options.append(new Option(parentCompanyLabel(record), record.linerSMDGCode));
  }
  if (selected && !findParentCompany(selected, records)) {
    options.append(new Option(`${selected} (existing value)`, selected));
  }
  parentSelect.replaceChildren(options);
  parentSelect.value = selected;
}

function showCodeOptions() {
  const selected = selector.value;
  selector.replaceChildren(new Option("----- Select a code -----", ""));
  nameSelector.replaceChildren(new Option("----- Select a name -----", ""));
  for (const record of records) {
    selector.add(new Option(record.linerSMDGCode, record.linerSMDGCode));
  }
  for (const record of records.slice().sort((a, b) =>
    a.linerName.localeCompare(b.linerName, "en") || a.linerSMDGCode.localeCompare(b.linerSMDGCode, "en"))) {
    nameSelector.add(new Option(record.linerName, record.linerSMDGCode));
  }
  selector.value = selected;
  nameSelector.value = selected;
}

function renderMode() {
  pendingRequest = null;
  form.reset();
  showParentOptions("");
  updateWebsiteShortcut();
  updateDateLimits();
  form.hidden = false;
  field("request-confirmation").hidden = true;
  field("summary-submit").disabled = false;
  field("entry-step").hidden = false;
  field("review-step").hidden = true;
  field("submit-result").hidden = true;
  field("country").querySelectorAll("[data-existing]").forEach(option => option.remove());
  form.querySelector(`[name=mode][value=${mode}]`).checked = true;
  selector.value = "";
  nameSelector.value = "";
  showCodeOptions();
  clearFeedback();
  const isAdd = mode === "add";
  const isDelete = mode === "delete";
  field("existing-section").hidden = isAdd;
  field("details").hidden = !isAdd;
  field("actions").hidden = !isAdd;
  field("code").readOnly = !isAdd;
  field("company-section").hidden = isDelete;
  field("address-section").hidden = isDelete;
  field("additional-section").hidden = isDelete;
  field("delete-summary").hidden = !isDelete;
  field("reason-section").hidden = isAdd;
  field("reason-label").textContent = isDelete ? "Delete reason" : "Change reason";
  field("comments-label").textContent = isDelete ? "Delete comments (optional)" : "Change comments (optional)";
  field("reason").required = !isAdd;
  field("validFrom").required = !isDelete;
  field("details-title").textContent = isAdd ? "2. Liner details" : "3. Amend liner details";
}

function renderSummary(requestValues) {
  const labels = {
    mode: "Request type",
    code: "Liner code",
    linerName: "Liner name",
    carrierType: "Carrier type",
    parentCompany: "Parent company",
    unCountryCode: "UN Country Code",
    unLocode: "UN/LOCODE location part",
    website: "Website",
    street: "Street",
    streetNumber: "Street number",
    floor: "Building / Floor",
    postCode: "ZIP Code",
    city: "City",
    state: "State",
    country: "Country",
    validFrom: "Valid From",
    validTo: "Valid To",
    remarks: "Remarks",
    reason: mode === "delete" ? "Delete reason" : "Change reason",
    comments: mode === "delete" ? "Delete comments" : "Change comments",
    contactName: "Contact name",
    contactEmail: "Contact email"
  };
  const fields = mode === "delete"
    ? ["mode", "code", "linerName", "reason", "comments", "contactName", "contactEmail"]
    : ["mode", "code", "linerName", "carrierType", "parentCompany", "website",
      "unCountryCode", "unLocode", "street", "streetNumber", "floor", "postCode",
      "city", "state", "country", "validFrom", "validTo", "remarks",
      ...(mode === "update" ? ["reason", "comments"] : []), "contactName", "contactEmail"];
  const summary = field("review-summary");
  const original = mode === "update"
    ? prefill(records.find(record => record.linerSMDGCode === requestValues.code))
    : {};
  summary.replaceChildren();
  for (const name of fields) {
    const term = document.createElement("dt");
    term.textContent = labels[name];
    const description = document.createElement("dd");
    description.textContent = name === "mode"
      ? { add: "Request code", update: "Update code", delete: "Delete code" }[mode]
      : (name === "parentCompany" ? parentLabel(requestValues[name]) : requestValues[name]) || "Not provided";
    if (["website", "contactEmail"].includes(name)) linkedValue(description, name, requestValues[name], requestValues);
    if (Object.hasOwn(original, name) && String(original[name]).trim() !== requestValues[name]) {
      term.classList.add("changed");
      description.classList.add("changed");
      const marker = document.createElement("strong");
      marker.className = "change-marker";
      marker.textContent = "Changed";
      const previous = document.createElement("span");
      previous.className = "previous-value";
      previous.textContent = `Previously: ${original[name] || "Not provided"}`;
      description.prepend(marker);
      description.append(previous);
    }
    summary.append(term, description);
  }
}

function showError(name, message) {
  const target = name === "code" && mode !== "add" ? selector : field(name);
  const error = name === "code" ? field(mode === "add" ? "new-code-error" : "code-error") : field(`${name}-error`);
  if (target && error) {
    error.textContent = message;
    if (message) target.setAttribute("aria-invalid", "true");
    else target.removeAttribute("aria-invalid");
    if (name === "code" && mode !== "add") {
      if (message) nameSelector.setAttribute("aria-invalid", "true");
      else nameSelector.removeAttribute("aria-invalid");
    }
  }
}

function values() {
  const data = Object.fromEntries(new FormData(form));
  for (const [key, value] of Object.entries(data)) data[key] = value.trim();
  data.code = normalizeCode(mode === "add" ? data.code : selector.value);
  return data;
}

function parentLabel(value) {
  const record = findParentCompany(value, records);
  return record ? parentCompanyLabel(record) : value;
}

function formErrors() {
  return validateRequest(mode, values(), records, { applicationForm: true });
}

async function load() {
  controls.disabled = true;
  field("retry").hidden = true;
  field("data-status").hidden = false;
  field("data-status").textContent = "Loading the public code-list snapshot...";
  try {
    const response = await fetch("./data/_combined.json", {
      cache: "no-store",
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    records = validateRecords(await response.json()).slice()
      .sort((a, b) => a.linerSMDGCode.localeCompare(b.linerSMDGCode, "en"));
    renderMode();
    controls.disabled = false;
    field("data-status").hidden = true;
  } catch (error) {
    field("data-status").textContent = `Code list could not be loaded: ${error.message}. Validation is disabled to avoid missing duplicates.`;
    field("retry").hidden = false;
  }
}

form.addEventListener("change", event => {
  if (event.target.name === "mode") {
    mode = event.target.value;
    renderMode();
  } else if (event.target.name === "country") {
    showError("country", "");
    showError("unCountryCode", formErrors().unCountryCode ?? "");
  }
});
function selectRecord(code) {
  clearFeedback();
  selector.value = code;
  nameSelector.value = code;
  const record = records.find(item => item.linerSMDGCode === code);
  field("details").hidden = !record;
  field("actions").hidden = !record;
  field("reason").value = "";
  field("comments").value = "";
  if (!record) return;
  countrySelect.querySelectorAll("[data-existing]").forEach(option => option.remove());
  const initial = prefill(record);
  showParentOptions(initial.parentCompany);
  if (initial.country && !countries.some(country => country.name === initial.country)) {
    const option = new Option(`${initial.country} (existing value)`, initial.country);
    option.dataset.existing = "true";
    countrySelect.add(option);
  }
  for (const [name, value] of Object.entries(initial)) {
    if (name === "parentCompany") continue;
    const input = field(name);
    if (name === "carrierType" && value && !["NVOCC", "VOCC"].includes(value)) {
      input.value = "";
    } else input.value = value;
  }
  field("selected-liner").textContent = `${record.linerSMDGCode} - ${record.linerName}`;
  updateWebsiteShortcut();
  updateDateLimits();
}
selector.addEventListener("change", () => selectRecord(selector.value));
nameSelector.addEventListener("change", () => selectRecord(nameSelector.value));
form.addEventListener("input", event => {
  result.hidden = true;
  const { name, value } = event.target;
  if (name === "unCountryCode") {
    event.target.value = value.replace(/[^a-z]/gi, "").toUpperCase();
  } else if (name === "unLocode") {
    event.target.value = value.replace(/[^a-z2-9]/gi, "").toUpperCase();
  } else if (name === "code") {
    event.target.value = value.toUpperCase();
  }
  if (event.target.name === "code" && mode === "add") {
    const code = normalizeCode(event.target.value);
    const errors = formErrors();
    showError("code", code ? errors.code ?? "" : "");
  } else if (["unCountryCode", "validFrom", "validTo"].includes(name)) {
    if (name === "validFrom") updateDateLimits();
    const errors = formErrors();
    showError(name, errors[name] ?? "");
    if (name === "validFrom") showError("validTo", field("validTo").value ? errors.validTo ?? "" : "");
  } else if (event.target.name) {
    showError(event.target.name, "");
  }
});
form.addEventListener("submit", event => {
  event.preventDefault();
  if (controls.disabled) return;
  clearFeedback();
  const requestValues = values();
  const errors = validateRequest(mode, requestValues, records, { applicationForm: true });
  for (const [name, message] of Object.entries(errors)) showError(name, message);
  const count = Object.keys(errors).length;
  if (count) {
    result.classList.add("has-errors");
    const title = document.createElement("strong");
    title.textContent = `Please correct ${count} field${count === 1 ? "" : "s"}.`;
    result.append(title);
    const list = document.createElement("ul");
    for (const message of Object.values(errors)) {
      const item = document.createElement("li");
      item.textContent = message;
      list.append(item);
    }
    result.append(list);
    result.hidden = false;
    result.focus();
    return;
  }
  renderSummary(requestValues);
  pendingRequest = {
    mode, values: structuredClone(requestValues),
    baseline: structuredClone(records.find(record => record.linerSMDGCode === requestValues.code) ?? null)
  };
  field("entry-step").hidden = true;
  field("review-step").hidden = false;
  field("review-step").focus();
});
field("back-to-form").addEventListener("click", () => {
  field("review-step").hidden = true;
  field("entry-step").hidden = false;
  field("submit-result").hidden = true;
  field("actions").querySelector('[type="submit"]').focus();
});
field("summary-submit").addEventListener("click", async () => {
  const message = field("submit-result");
  message.hidden = true;
  field("summary-submit").disabled = true;
  field("back-to-form").disabled = true;
  try {
    if (!pendingRequest) throw new Error("Return to the form and review your request again.");
    const pending = pendingRequest;
    try {
      await downloadApplicationForm(pending.mode, pending.values, pending.baseline);
    } catch (error) {
      throw new Error(`The application form could not be generated: ${error.message}`);
    }
    pendingRequest = null;
    form.hidden = true;
    field("request-confirmation").hidden = false;
    field("request-confirmation").focus();
  } catch (error) {
    message.textContent = `${error.message} Your entries are retained. Please try again.`;
    message.hidden = false;
  } finally {
    field("summary-submit").disabled = false;
    field("back-to-form").disabled = false;
  }
});
field("clear").addEventListener("click", renderMode);
field("retry").addEventListener("click", load);
field("submit-another").addEventListener("click", load);
load();
