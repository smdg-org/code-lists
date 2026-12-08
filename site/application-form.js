import { unzipSync, zipSync, strFromU8, strToU8 } from "./vendor/fflate.js";
import { countryName, prefill } from "./core.js";

const spreadsheet = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const SHEET = "xl/worksheets/sheet1.xml";
const DATA_ROW = 10;

// Columns of the V2 application form; the CLI importer reads the same layout (LinerCodeFormExcelV2.cs).
export const formColumns = [
  ["A", "code"], ["B", "linerName"], ["C", "parentCompany"], ["D", "carrierType"],
  ["E", "validFrom", true], ["F", "validTo", true], ["G", "website"], ["H", "street"],
  ["I", "streetNumber"], ["J", "floor"], ["K", "postCode"], ["L", "city"], ["M", "state"],
  ["N", "country"], ["O", "unLocode"], ["P", "contactName"], ["Q", "contactEmail"], ["R", "remarks"]
];

const banner = {
  add: {
    type: "NEW CODE", label: "Please use 3 character codes!",
    intro: "Application for a new Liner Code, prepared with the SMDG liner code request form. Row 10 contains the requested values."
  },
  update: {
    type: "UPDATE", label: "UPDATE: changed values are highlighted",
    intro: "Application to amend a Liner Code. Row 10 contains every value of the code; the highlighted cells contain the values to update."
  },
  delete: {
    type: "DELETE", label: "DELETE: this liner code is to be deleted",
    intro: "Application to delete a Liner Code. Row 10 contains the current published values of the code to be deleted."
  }
};
const fills = { changed: "FFFFE699", delete: "FFF8CBCF" };
const BOLD_FONT = 19;

// The country is written as spelled in the form's dropdown, so the importer accepts it.
const cellValue = (values, key) => key === "unLocode"
  ? `${values.unCountryCode ?? ""}${values.unLocode ?? ""}`.trim()
  : key === "country"
    ? countryName(values.country) ?? String(values.country ?? "").trim()
    : String(values[key] ?? "").trim();

/** Form columns whose requested value differs from the published record. */
export function changedColumns(values, baseline) {
  const original = prefill(baseline);
  return new Set(formColumns
    .filter(([, key]) => !["contactName", "contactEmail"].includes(key))
    .filter(([, key]) => cellValue(values, key) !== cellValue(original, key))
    .map(([column]) => column));
}

function parse(bytes) {
  const doc = new DOMParser().parseFromString(strFromU8(bytes), "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("The application form template contains invalid XML.");
  return doc;
}

const serialize = doc => strToU8(new XMLSerializer().serializeToString(doc));
const child = (node, name) => [...node.children].find(item => item.localName === name);

function excelDate(value) {
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(timestamp)) throw new Error(`Invalid date: ${value}`);
  return (timestamp - Date.UTC(1899, 11, 30)) / 86400000;
}

function findCell(doc, reference) {
  const cell = [...doc.getElementsByTagNameNS(spreadsheet, "c")].find(node => node.getAttribute("r") === reference);
  if (!cell) throw new Error(`The application form template cell ${reference} is missing.`);
  return cell;
}

function setCell(doc, reference, value, { date = false, style } = {}) {
  const cell = findCell(doc, reference);
  if (style !== undefined) cell.setAttribute("s", style);
  cell.removeAttribute("t");
  cell.replaceChildren();
  if (!value) return;
  if (date) {
    const number = doc.createElementNS(spreadsheet, "v");
    number.textContent = String(excelDate(value));
    cell.append(number);
    return;
  }
  cell.setAttribute("t", "inlineStr");
  const string = doc.createElementNS(spreadsheet, "is");
  const text = doc.createElementNS(spreadsheet, "t");
  text.setAttributeNS("http://www.w3.org/XML/1998/namespace", "xml:space", "preserve");
  text.textContent = value;
  string.append(text);
  cell.append(string);
}

/** Adds highlighted variants of existing cell formats to styles.xml and returns a lookup. */
function highlightStyles(styles) {
  const root = styles.documentElement;
  const fillList = child(root, "fills");
  const xfList = child(root, "cellXfs");
  const fillIds = {};
  for (const [name, color] of Object.entries(fills)) {
    const fill = styles.createElementNS(spreadsheet, "fill");
    const pattern = styles.createElementNS(spreadsheet, "patternFill");
    pattern.setAttribute("patternType", "solid");
    const foreground = styles.createElementNS(spreadsheet, "fgColor");
    foreground.setAttribute("rgb", color);
    pattern.append(foreground);
    fill.append(pattern);
    fillList.append(fill);
    fillIds[name] = fillList.children.length - 1;
  }
  fillList.setAttribute("count", fillList.children.length);
  const cache = new Map();
  return (base, kind) => {
    const key = `${base}:${kind}`;
    if (!cache.has(key)) {
      const xf = xfList.children[Number(base)].cloneNode(true);
      xf.setAttribute("fillId", fillIds[kind]);
      xf.setAttribute("applyFill", "1");
      if (kind === "changed") {
        xf.setAttribute("fontId", BOLD_FONT);
        xf.setAttribute("applyFont", "1");
      }
      xfList.append(xf);
      xfList.setAttribute("count", xfList.children.length);
      cache.set(key, String(xfList.children.length - 1));
    }
    return cache.get(key);
  };
}

/**
 * Fills the V2 application form template with one request.
 * Update forms contain every value and highlight the changed ones; delete forms contain the published values.
 */
export function createApplicationForm(template, mode, values, baseline = null) {
  if (!banner[mode]) throw new Error("Unknown request type.");
  if (mode !== "add" && !baseline) throw new Error("The published record is missing.");
  const files = unzipSync(new Uint8Array(template));
  const sheet = parse(files[SHEET]);
  const styles = parse(files["xl/styles.xml"]);
  const highlight = highlightStyles(styles);
  const changed = mode === "update" ? changedColumns(values, baseline) : new Set();
  const rowValues = mode === "delete"
    ? { ...prefill(baseline), contactName: values.contactName, contactEmail: values.contactEmail }
    : values;

  const { type, label, intro } = banner[mode];
  setCell(sheet, "D1", `Application for SMDG Liner Codes - ${type}`);
  setCell(sheet, "B4", intro);
  setCell(sheet, "A7", label);
  if (mode !== "add") {
    const reason = [values.reason && `Reason: ${values.reason}`, values.comments && `Comments: ${values.comments}`]
      .filter(Boolean).join(" | ");
    setCell(sheet, "D2", reason, { style: findCell(sheet, "A7").getAttribute("s") });
  }

  for (const [column, key, date] of formColumns) {
    const reference = `${column}${DATA_ROW}`;
    const base = findCell(sheet, reference).getAttribute("s");
    const kind = mode === "delete" ? "delete" : changed.has(column) ? "changed" : null;
    setCell(sheet, reference, cellValue(rowValues, key), { date, style: kind ? highlight(base, kind) : base });
  }

  files[SHEET] = serialize(sheet);
  files["xl/styles.xml"] = serialize(styles);
  openOnFormSheet(files);
  return zipSync(files);
}

/** The template opens on the Description tab; a filled form opens on the application form. */
function openOnFormSheet(files) {
  const workbook = parse(files["xl/workbook.xml"]);
  const view = workbook.getElementsByTagNameNS(spreadsheet, "workbookView")[0];
  if (view) view.setAttribute("activeTab", "0");
  files["xl/workbook.xml"] = serialize(workbook);
  for (const path of Object.keys(files).filter(name => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))) {
    const doc = parse(files[path]);
    const sheetView = doc.getElementsByTagNameNS(spreadsheet, "sheetView")[0];
    if (!sheetView) continue;
    if (path === SHEET) sheetView.setAttribute("tabSelected", "1");
    else sheetView.removeAttribute("tabSelected");
    files[path] = serialize(doc);
  }
}

export function applicationFormName(mode, code) {
  return `SMDG-liner-code-${banner[mode].type.replace(" ", "-")}-${code}.xlsx`;
}

export async function downloadApplicationForm(mode, values, baseline) {
  const response = await fetch("liner-code-application-form.xlsx", { cache: "no-store" });
  if (!response.ok) throw new Error(`Application form request failed (HTTP ${response.status}).`);
  const bytes = createApplicationForm(await response.arrayBuffer(), mode, values, baseline);
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = applicationFormName(mode, values.code);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
