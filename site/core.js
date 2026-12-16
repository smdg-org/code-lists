import { countries } from "./countries.js";

export const normalizeCode = value => String(value ?? "").trim().toUpperCase();

// Names of earlier copies of the form, still accepted by the importer (CountryCodes.FormerNames).
const formerNames = { "hong kong sar china": "HK", "macao sar china": "MO", "palestinian territories": "PS" };

/** ISO country code of a name in the form's country list, or undefined; matched like CountryCodes.FromName. */
export function countryCode(name) {
  const key = String(name ?? "").trim().replaceAll("'", "’").toLowerCase();
  return countries.find(country => country.name.toLowerCase() === key)?.code
    ?? formerNames[String(name ?? "").trim().toLowerCase()];
}

/** The form's spelling of a country name (e.g. "SINGAPORE" -> "Singapore"), or undefined. */
export const countryName = name => countries.find(country => country.code === countryCode(name))?.name;

export function validateRecords(records) {
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error("The code list is empty or is not an array.");
  }
  const codes = new Set();
  for (const record of records) {
    if (!record || !/^[A-Z0-9]{3}$/.test(record.linerSMDGCode)
        || typeof record.linerName !== "string" || !record.linerName.trim()
        || codes.has(record.linerSMDGCode)) {
      throw new Error("The code list contains an invalid or duplicate record.");
    }
    codes.add(record.linerSMDGCode);
  }
  return records;
}

export function prefill(record) {
  const location = record.addressLocation ?? {};
  const address = location.address ?? {};
  return {
    code: record.linerSMDGCode,
    linerName: record.linerName,
    carrierType: record.carrierType ?? "",
    parentCompany: record.parentCompany ?? "",
    unLocode: location.UnLocode ?? "",
    unCountryCode: location.UnCountryCode ?? "",
    street: address.street ?? "",
    streetNumber: address.streetNumber ?? "",
    floor: address.floor ?? "",
    postCode: address.postCode ?? "",
    city: address.city ?? "",
    state: address.state ?? "",
    country: address.country ?? "",
    website: record.website ?? "",
    remarks: record.remarks ?? "",
    validFrom: record.validFrom ?? "",
    validTo: record.validTo ?? ""
  };
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function localToday() {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map(part => String(part).padStart(2, "0")).join("-");
}

export function validEmail(value) {
  const email = String(value ?? "").trim();
  const [local, domain, extra] = email.split("@");
  return email.length <= 254 && local.length <= 64 && extra === undefined
    && /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/i.test(local)
    && typeof domain === "string"
    && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])$/i.test(domain);
}

export const parentCompanyLabel = record => `${record.linerSMDGCode} - ${record.linerName}`;

export function findParentCompany(value, records) {
  const input = String(value ?? "").trim();
  return records.find(record => record.linerSMDGCode === normalizeCode(input)
    || parentCompanyLabel(record) === input);
}

export function websiteHref(value) {
  const website = String(value ?? "").trim();
  if (!/^(www\.|https?:\/\/)/i.test(website) || /\s/.test(website)) return "";
  try {
    const withoutScheme = /^www\./i.test(website);
    const url = new URL(withoutScheme ? `https://${website}` : website);
    if (!["http:", "https:"].includes(url.protocol)
        || (withoutScheme && !/^www\.[^.]+\..+$/i.test(url.hostname))) return "";
    return url.href;
  } catch {
    return "";
  }
}

export function validateRequest(mode, values, records, { requireContact = true, applicationForm = false } = {}) {
  const errors = {};
  if (!["add", "update", "delete"].includes(mode)) {
    return { mode: "Choose Add, Update or Delete." };
  }
  const code = normalizeCode(values.code);
  const existing = records.find(record => record.linerSMDGCode === code);
  if (!/^[A-Z0-9]{3}$/.test(code)) {
    errors.code = "Enter exactly 3 letters or numbers.";
  } else if (mode === "add" && existing) {
    errors.code = `${code} already exists (${existing.linerName}). Choose another code.`;
  } else if (mode !== "add" && !existing) {
    errors.code = "Select an existing liner code.";
  }
  if (mode !== "add" && !values.reason?.trim()) {
    errors.reason = mode === "delete" ? "Enter a delete reason." : "Enter a change reason.";
  }
  if (requireContact && !values.contactName?.trim()) errors.contactName = "Enter your name.";
  if (requireContact && !values.contactEmail?.trim()) {
    errors.contactEmail = "Enter your email address.";
  } else if (requireContact && !validEmail(values.contactEmail)) {
    errors.contactEmail = "Enter a valid email address.";
  }
  if (mode === "delete") return errors;

  // Required fields shared with the V2 application form validator.
  for (const [field, label] of Object.entries({
    linerName: "Liner name", city: "City", country: "Country", website: "Website",
    validFrom: "Valid From", unCountryCode: "UN Country Code", unLocode: "UN/LOCODE location part"
  })) {
    if (!values[field]?.trim()) errors[field] = `${label} is required.`;
  }
  if (!["NVOCC", "VOCC"].includes(values.carrierType)) {
    errors.carrierType = "Select a carrier type.";
  }
  if (values.linerName?.length > 100) errors.linerName = "Use at most 100 characters.";
  if (applicationForm && values.parentCompany) {
    if (!records.some(record => record.linerSMDGCode === values.parentCompany)) {
      errors.parentCompany = "Select an existing liner code for the parent company or leave it blank.";
    }
  } else if (values.parentCompany?.length > 100) {
    errors.parentCompany = "Use at most 100 characters.";
  }
  if (values.unLocode && !/^[a-z2-9]{3}$/i.test(values.unLocode.trim())) {
    errors.unLocode = "Use exactly 3 letters or digits 2-9, without the country prefix.";
  }
  const selectedCountry = countryCode(values.country);
  if (values.country && !selectedCountry) {
    errors.country = "Select a country from the list.";
  }
  if (values.unCountryCode && !/^[a-z]{2}$/i.test(values.unCountryCode.trim())) {
    errors.unCountryCode = "Use exactly 2 letters.";
  } else if (values.unCountryCode && selectedCountry && normalizeCode(values.unCountryCode) !== selectedCountry) {
    errors.unCountryCode = `The country code of ${values.country} is ${selectedCountry}.`;
  }
  if (values.website && !websiteHref(values.website)) {
    errors.website = "Enter a website address starting with www., http:// or https://.";
  }
  for (const field of ["validFrom", "validTo"]) {
    if (values[field] && !validDate(values[field])) errors[field] = "Enter a valid date (YYYY-MM-DD).";
  }
  if (!errors.validFrom && !errors.validTo && values.validFrom && values.validTo
      && values.validTo < values.validFrom) {
    errors.validTo = "Valid To must not be before Valid From.";
  }
  if (applicationForm && !errors.validFrom && values.validFrom < localToday()) {
    errors.validFrom = "Valid From must be today or later.";
  }
  return errors;
}
