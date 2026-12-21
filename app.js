(() => {
  "use strict";

  const LENDERS = [
    "Bank of Baroda", "Union Bank of India", "State bank of India", "Central Bank of India", "UCO Bank",
    "Punjab & Sind Bank", "Yes Bank", "Indian Bank", "Canara Bank", "Axis Bank", "Bank of India (BoI)",
    "Bank of Maharashtra", "ICICI Bank", "IDFC FIRST Bank", "Punjab National Bank (PNB)",
    "AVANSE FINANCIAL SEVICES", "Kotak Mahindra Bank", "RBL Bank", "Indian Overseas Bank (IOB)"
  ];
  const LENDER_LABELS = {
    "State bank of India": "State Bank of India",
    "AVANSE FINANCIAL SEVICES": "Avanse Financial Services"
  };
  const CURRENCIES = ["INR", "USD", "EUR", "GBP", "CAD", "AUD", "NZD", "SEK", "SGD", "CHF", "HKD", "DKK"];
  const DEFAULT_RATES = { INR: 1, USD: 83.5, EUR: 90.5, GBP: 105.5, CAD: 61.2, AUD: 54.7, NZD: 50.8, SEK: 7.9, SGD: 62.1, CHF: 94.2, HKD: 10.7, DKK: 12.1 };
  const PAGE_SIZE = 24;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const state = {
    universities: [], universityById: new Map(), courses: [], courseById: new Map(), fees: [],
    view: "universities", page: 1, sort: "name", layout: "grid", filters: freshFilters(),
    globalSearch: "", selectedBanks: new Set(), bankMatch: "any", comparison: [], activeBank: "",
    courseSearch: "", courseType: "", courseDuration: "", coursePage: 1, courseOfferPage: 1, activeCourseId: "", bankSearch: "", bankCountry: "", bankCourseType: "",
    rates: readRates(), displayCurrency: "native", detailId: "", detailSearch: "", detailFeeCurrency: "native",
    detailPage: 1, theme: localStorage.getItem("campusatlas-theme") || "light", loadToken: 0,
    loading: false
  };

  function freshFilters() {
    return { region: "All", countries: new Set(), city: "", courseTypes: new Set(), durations: new Set(), currencies: new Set(), minFee: "", maxFee: "" };
  }
  function readRates() {
    try {
      const saved = JSON.parse(localStorage.getItem("campusatlas-rates") || "{}");
      return { ...DEFAULT_RATES, ...Object.fromEntries(CURRENCIES.map(c => [c, positiveNumber(saved[c]) || DEFAULT_RATES[c]])) };
    } catch {
      return { ...DEFAULT_RATES };
    }
  }
  function positiveNumber(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
  function clean(value) { return value == null ? "" : String(value).trim(); }
  function key(value) { return clean(value).toLowerCase().replace(/\s+/g, " "); }
  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  }
  function numberValue(value) {
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    const normalized = clean(value).replace(/,/g, "").replace(/[^\d.-]/g, "");
    if (!normalized || !/^-?(?:\d+\.?\d*|\.\d+)$/.test(normalized)) return null;
    const number = Number(normalized);
    return Number.isFinite(number) ? number : null;
  }
  function normalizeCountry(value) {
    const country = clean(value);
    if (key(country) === "usa") return "United States";
    if (key(country) === "uk") return "United Kingdom";
    return country;
  }
  function normalizeCourseType(value) {
    const type = clean(value).toUpperCase().replace(/\s+/g, " ");
    if (!type) return "";
    if (type === "GRADUATE" || type === "GRADUATE MASTER'S DEGREE" || type === "POST GRADUATE" || type === "POSTGRADUATE") return "PG";
    if (type === "UNDERGRADUATE" || type === "UNDER GRADUATE") return "UG";
    if (type.includes("DOCTOR")) return "Doctorate";
    if (type.includes("DIPLOMA")) return "Diploma";
    if (type.includes("CERTIFICATE")) return "Certificate";
    if (type === "PG" || type === "UG") return type;
    return type.charAt(0) + type.slice(1).toLowerCase();
  }
  function formatNumber(value) {
    return Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 1 });
  }
  function currencySymbol(currency) {
    return ({ INR: "₹", USD: "$", EUR: "€", GBP: "£", CAD: "CA$", AUD: "A$", NZD: "NZ$", SEK: "kr", SGD: "S$", CHF: "CHF ", HKD: "HK$", DKK: "kr " })[currency] || `${currency} `;
  }
  function formatMoney(value, currency, fallbackCurrency = "INR") {
    if (value == null || !Number.isFinite(value)) return "Not published";
    const code = currency || fallbackCurrency;
    return `${currencySymbol(code)}${formatNumber(value)}`;
  }
  function feeForDisplay(university, amount, sourceCurrency, mode = state.displayCurrency) {
    if (amount == null) return "Not published";
    if (!mode || mode === "native") return formatMoney(amount, sourceCurrency || university.currency);
    const from = state.rates[sourceCurrency || university.currency] || 1;
    const to = state.rates[mode] || 1;
    return formatMoney(amount * from / to, mode);
  }
  function feeInr(amount, currency) {
    if (amount == null) return null;
    return amount * (state.rates[currency] || 1);
  }
  function courseFeeTotal(fee) {
    if (fee.totalFee != null) return fee.totalFee;
    if (fee.publishedFee != null) {
      const basis = key(fee.feeBasis);
      if (basis.includes("total") || basis.includes("programme") || basis.includes("program")) return fee.publishedFee;
      if (basis.includes("year") || basis.includes("annual") || basis.includes("semester") || basis.includes("term")) {
        return fee.publishedFee * (fee.duration || 1);
      }
    }
    return null;
  }
  function buildIndexes(sheets) {
    const universities = sheets.Universities || [];
    const courses = sheets.Courses || [];
    const feeRows = sheets["Course Fees List"] || [];
    const fallbackRows = sheets["University Course Fees"] || [];
    const courseById = new Map();
    const universityById = new Map();
    const fees = [];

    courses.forEach(row => {
      const id = clean(row["Course ID"]);
      if (!id) return;
      const course = {
        id, name: clean(row["Course Name"]), type: normalizeCourseType(row["Course Type"]),
        duration: numberValue(row.Duration)
      };
      courseById.set(id, course);
    });

    universities.forEach(row => {
      const id = clean(row["University ID"]);
      if (!id) return;
      const university = {
        id, name: clean(row["Official Name"]) || clean(row["University Name"]) || "University name unavailable",
        short: clean(row["Short Form"]), country: normalizeCountry(row.Country), city: clean(row.City),
        currency: clean(row.Currency).toUpperCase(), website: clean(row.Website), logo: clean(row["Logo URL"]),
        lenders: new Map(LENDERS.map(lender => [lender, key(row[lender]) === "yes"])),
        courses: [], courseIds: new Set(), _search: ""
      };
      universityById.set(id, university);
    });

    function addFee(row, fromWide = false) {
      const universityId = clean(row["University ID"]);
      const university = universityById.get(universityId);
      const courseId = clean(row["Course ID"]);
      const course = courseById.get(courseId);
      if (!university || !courseId || university.courseIds.has(courseId)) return;
      const courseName = clean(row["Course Name"]) || (course && course.name) || `Course ${courseId}`;
      const type = normalizeCourseType(row["Course Type"]) || (course && course.type) || "";
      const duration = numberValue(row.Duration) ?? (course && course.duration) ?? null;
      const currency = clean(row.Currency).toUpperCase() || university.currency;
      const publishedFee = numberValue(row["Fee as Published"]) ?? (fromWide ? null : null);
      const totalFee = numberValue(fromWide ? row.Fees : row["Total Programme Fee"]);
      const item = {
        universityId, universityName: university.name, courseId, courseName,
        courseType: type, duration, publishedFee, feeBasis: clean(row["Fee Basis"]),
        totalFee, currency, feeYear: clean(row["Fee Year"]), sourceUrl: clean(row["Source URL"]),
        fromWide
      };
      university.courseIds.add(courseId);
      university.courses.push(item);
      fees.push(item);
    }

    feeRows.forEach(row => addFee(row));
    fallbackRows.forEach(row => {
      for (let i = 1; i <= 13; i++) {
        const courseId = clean(row[`Course ID ${i}`]);
        if (!courseId) continue;
        addFee({
          "University ID": row["University ID"], "Course ID": courseId,
          "Course Name": "", "Fees": row[`Fees ${i}`]
        }, true);
      }
    });

    universityById.forEach(university => {
      university.courses.sort((a, b) => a.courseName.localeCompare(b.courseName));
      university._search = key([
        university.name, university.short, university.city, university.country, university.id,
        ...university.courses.map(c => c.courseName)
      ].join(" "));
    });
    const courseOfferings = new Map();
    fees.forEach(fee => {
      if (!courseOfferings.has(fee.courseId)) courseOfferings.set(fee.courseId, []);
      courseOfferings.get(fee.courseId).push(fee);
    });
    state.universities = [...universityById.values()];
    state.universityById = universityById;
    state.courses = [...courseById.values()];
    state.courseById = courseById;
    state.fees = fees;
    state.courseOfferings = courseOfferings;
  }
  function updateLoadProgress(percent, message) {
    $("#load-progress").style.width = `${Math.max(0, Math.min(100, percent))}%`;
    if (message) $("#loading-message").textContent = message;
  }
  async function loadWorkbook(file) {
    const token = ++state.loadToken;
    state.loading = true;
    $("#loading-state").hidden = false;
    $(".loader").hidden = false;
    $(".progress-track").hidden = false;
    $("#portal").hidden = true;
    $("#loading-message").textContent = file ? `Reading ${file.name}…` : "Loading workbook…";
    updateLoadProgress(15);
    try {
      if (!window.XLSX) throw new Error("SheetJS did not load. Check your internet connection and reload the page.");
      let buffer;
      if (file) buffer = await file.arrayBuffer();
      else {
        const response = await fetch("./data%20univerty%20website.xlsx");
        if (!response.ok) throw new Error(`Workbook request failed (${response.status}). Upload the workbook to continue.`);
        buffer = await response.arrayBuffer();
      }
      if (token !== state.loadToken) return;
      updateLoadProgress(48, "Parsing workbook sheets…");
      await new Promise(resolve => setTimeout(resolve, 0));
      const workbook = XLSX.read(buffer, { type: "array", cellDates: false });
      const requiredSheets = ["Universities", "Courses", "Course Fees List", "University Course Fees"];
      const missing = requiredSheets.filter(name => !workbook.SheetNames.includes(name));
      if (missing.length) throw new Error(`Workbook is missing required sheet${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}.`);
      const sheets = {};
      requiredSheets.forEach(name => {
        sheets[name] = XLSX.utils.sheet_to_json(workbook.Sheets[name], { defval: "", raw: true });
      });
      updateLoadProgress(70, "Cleaning records and building fast lookup indexes…");
      await new Promise(resolve => setTimeout(resolve, 0));
      buildIndexes(sheets);
      if (token !== state.loadToken) return;
      updateLoadProgress(100, "Workbook ready");
      state.filters = freshFilters();
      state.page = 1;
      $("#loading-state").hidden = true;
      $("#portal").hidden = false;
      $("#data-status").textContent = `${formatNumber(state.universities.length)} universities · ${formatNumber(state.fees.length)} course links`;
      render();
    } catch (error) {
      if (token !== state.loadToken) return;
      $("#loading-state").hidden = false;
      $("#portal").hidden = true;
      $(".loader").hidden = true;
      $(".progress-track").hidden = true;
      $("#loading-message").textContent = error.message || "The workbook could not be loaded.";
      updateLoadProgress(0);
      $("#data-status").textContent = "Workbook unavailable";
    } finally {
      if (token === state.loadToken) state.loading = false;
    }
  }
  function launchAutoLoad() {
    if (location.protocol === "file:") {
      $("#loading-message").textContent = "This page is opened directly from disk. Choose the Excel workbook to load it.";
      return;
    }
    loadWorkbook(null);
  }
  function currencyCounts() {
    const counts = new Map();
    state.universities.forEach(u => counts.set(u.currency || "Unknown", (counts.get(u.currency || "Unknown") || 0) + 1));
    return counts;
  }
  function lenderCounts() {
    const counts = new Map(LENDERS.map(b => [b, 0]));
    state.universities.forEach(u => LENDERS.forEach(b => { if (u.lenders.get(b)) counts.set(b, counts.get(b) + 1); }));
    return counts;
  }
  function countriesForRegion(region) {
    return [...new Set(state.universities.filter(u => region === "All" || (region === "India" ? key(u.country) === "india" : key(u.country) !== "india")).map(u => u.country).filter(Boolean))].sort();
  }
  function candidateUniversities(skip = "") {
    let rows = state.universities;
    const f = state.filters;
    if (f.region !== "All") rows = rows.filter(u => f.region === "India" ? key(u.country) === "india" : key(u.country) !== "india");
    if (skip !== "countries" && f.countries.size) rows = rows.filter(u => f.countries.has(u.country));
    if (skip !== "city" && f.city) rows = rows.filter(u => u.city === f.city);
    if (skip !== "banks" && state.selectedBanks.size) {
      rows = rows.filter(u => state.bankMatch === "all"
        ? [...state.selectedBanks].every(b => u.lenders.get(b))
        : [...state.selectedBanks].some(b => u.lenders.get(b)));
    }
    if (skip !== "types" && f.courseTypes.size) rows = rows.filter(u => u.courses.some(c => f.courseTypes.has(c.courseType)));
    if (skip !== "durations" && f.durations.size) rows = rows.filter(u => u.courses.some(c => f.durations.has(String(c.duration))));
    if (skip !== "currencies" && f.currencies.size) rows = rows.filter(u => f.currencies.has(u.currency));
    if (skip !== "fees" && (f.minFee !== "" || f.maxFee !== "")) {
      const low = f.minFee === "" ? -Infinity : Number(f.minFee);
      const high = f.maxFee === "" ? Infinity : Number(f.maxFee);
      rows = rows.filter(u => {
        const fees = u.courses.map(c => feeInr(courseFeeTotal(c), c.currency)).filter(n => n != null);
        return fees.some(n => n >= low && n <= high);
      });
    }
    if (state.globalSearch.trim()) {
      const query = key(state.globalSearch);
      rows = rows.filter(u => u._search.includes(query));
    }
    return rows;
  }
  function sortUniversities(rows) {
    const sorted = [...rows];
    const approvals = u => LENDERS.reduce((count, lender) => count + (u.lenders.get(lender) ? 1 : 0), 0);
    const minFee = u => {
      const values = u.courses.map(c => feeInr(courseFeeTotal(c), c.currency)).filter(n => n != null && n > 0);
      return values.length ? Math.min(...values) : Infinity;
    };
    const maxFee = u => {
      const values = u.courses.map(c => feeInr(courseFeeTotal(c), c.currency)).filter(n => n != null && n > 0);
      return values.length ? Math.max(...values) : -Infinity;
    };
    if (state.sort === "banks") sorted.sort((a, b) => approvals(b) - approvals(a) || a.name.localeCompare(b.name));
    else if (state.sort === "fee-low") sorted.sort((a, b) => minFee(a) - minFee(b) || a.name.localeCompare(b.name));
    else if (state.sort === "fee-high") sorted.sort((a, b) => maxFee(b) - maxFee(a) || a.name.localeCompare(b.name));
    else if (state.sort === "courses") sorted.sort((a, b) => b.courses.length - a.courses.length || a.name.localeCompare(b.name));
    else sorted.sort((a, b) => a.name.localeCompare(b.name));
    return sorted;
  }
  function averageApprovedCount(rows) {
    return rows.filter(u => LENDERS.some(l => u.lenders.get(l))).length;
  }
  function distinctCourseTypes() {
    return [...new Set(state.courses.map(c => c.type).filter(Boolean))].sort();
  }
  function makeLogo(university, compact = false) {
    const monogram = (university.short || university.name).split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join("").toUpperCase() || "U";
    const fallback = `<span class="logo-slot${compact ? " compact-logo" : ""}" aria-label="${escapeHtml(monogram)}">${escapeHtml(monogram)}</span>`;
    if (!university.logo) return fallback;
    return `<span class="logo-slot${compact ? " compact-logo" : ""}"><img src="${escapeHtml(university.logo)}" alt="${escapeHtml(university.name)} logo" loading="lazy" onerror="this.parentElement.innerHTML=this.parentElement.dataset.fallback" data-fallback="${escapeHtml(fallback.replace(/"/g, "&quot;"))}"></span>`;
  }
  function feeRangeLabel(university) {
    const entries = university.courses.map(course => ({ course, amount: courseFeeTotal(course) }));
    const hasZeroFee = entries.some(entry => entry.amount === 0);
    const values = entries.filter(entry => entry.amount != null && entry.amount > 0);
    if (!values.length) return hasZeroFee ? "No Tuition / Varies" : "Fees unavailable";
    const low = Math.min(...values.map(entry => entry.amount));
    const high = Math.max(...values.map(entry => entry.amount));
    const currency = values.find(entry => entry.amount === low).course.currency || university.currency;
    const highCurrency = values.find(entry => entry.amount === high).course.currency || university.currency;
    let range;
    if (state.displayCurrency === "native") {
      const lowText = formatMoney(low, currency), highText = formatMoney(high, highCurrency);
      range = low === high && currency === highCurrency ? lowText : `${lowText} – ${highText}`;
    } else {
      const converted = values.map(entry => entry.amount * (state.rates[entry.course.currency || university.currency] || 1) / (state.rates[state.displayCurrency] || 1));
      const min = Math.min(...converted), max = Math.max(...converted);
      range = min === max ? formatMoney(min, state.displayCurrency) : `${formatMoney(min, state.displayCurrency)} – ${formatMoney(max, state.displayCurrency)}`;
    }
    return hasZeroFee ? `No Tuition / Varies · ${range}` : range;
  }
  function kpiMarkup(rows) {
    const countries = new Set(rows.map(u => u.country).filter(Boolean)).size;
    const courses = new Set(rows.flatMap(u => u.courses.map(c => c.courseId))).size;
    const currencies = new Set(rows.map(u => u.currency).filter(Boolean)).size;
    return `<div class="kpi-grid">
      ${kpiCard("Matching universities", formatNumber(rows.length), "◉")}
      ${kpiCard("Countries", formatNumber(countries), "⌖")}
      ${kpiCard("Courses represented", formatNumber(courses), "▤")}
      ${kpiCard("Currencies", formatNumber(currencies), "¤")}
      ${kpiCard("Bank-approved", formatNumber(averageApprovedCount(rows)), "✓")}
    </div>`;
  }
  function kpiCard(label, value, icon) { return `<div class="kpi-card"><div class="kpi-label"><span class="kpi-icon">${icon}</span>${label}</div><div class="kpi-value">${value}</div></div>`; }
  function filterCheckboxes(items, selected, type, counts = null) {
    return `<div class="check-list">${items.map(item => `<label class="check-option"><input type="checkbox" data-filter="${type}" value="${escapeHtml(item)}" ${selected.has(item) ? "checked" : ""}><span>${escapeHtml(LENDER_LABELS[item] || item)}</span>${counts ? `<small>${formatNumber(counts.get(item) || 0)}</small>` : ""}</label>`).join("") || `<span class="muted small">No options available</span>`}</div>`;
  }
  function renderFilterPanel() {
    const countryCounts = new Map();
    candidateUniversities("countries").forEach(u => countryCounts.set(u.country, (countryCounts.get(u.country) || 0) + 1));
    const bankCounts = new Map(LENDERS.map(l => [l, 0]));
    candidateUniversities("banks").forEach(u => LENDERS.forEach(l => { if (u.lenders.get(l)) bankCounts.set(l, bankCounts.get(l) + 1); }));
    const cityOptions = [...new Set(candidateUniversities("city").map(u => u.city).filter(Boolean))].sort();
    const durationOptions = [...new Set(state.courses.map(c => c.duration).filter(v => v != null))].sort((a, b) => a - b);
    const currencyOptions = [...new Set([...CURRENCIES, ...state.universities.map(u => u.currency).filter(Boolean)])].sort();
    const f = state.filters;
    return `<aside class="filter-panel" id="filter-panel">
      <div class="filter-head"><h2>Filters</h2><button class="text-link" data-action="reset-filters">Reset all</button></div>
      <div class="filter-body">
        <div class="filter-group"><div class="filter-title">Study destination</div><div class="region-toggle">${["All", "India", "Study Abroad"].map(r => `<button class="${f.region === r ? "selected" : ""}" data-action="region" data-value="${r}">${r}</button>`).join("")}</div></div>
        <div class="filter-group"><div class="filter-title">Country <small>${f.countries.size ? `${f.countries.size} selected` : ""}</small></div>${filterCheckboxes(countriesForRegion(f.region), f.countries, "countries", countryCounts)}</div>
        <div class="filter-group"><div class="filter-title">City</div><select class="filter-select" data-filter="city"><option value="">All cities</option>${cityOptions.map(city => `<option ${f.city === city ? "selected" : ""} value="${escapeHtml(city)}">${escapeHtml(city)}</option>`).join("")}</select></div>
        <div class="filter-group"><div class="filter-title">Approved bank / NBFC</div><div class="segmented"><button class="${state.bankMatch === "any" ? "selected" : ""}" data-action="bank-match" data-value="any">Match ANY</button><button class="${state.bankMatch === "all" ? "selected" : ""}" data-action="bank-match" data-value="all">Match ALL</button></div><div style="height:9px"></div>${filterCheckboxes(LENDERS, state.selectedBanks, "banks", bankCounts)}</div>
        <div class="filter-group"><div class="filter-title">Course type</div>${filterCheckboxes(distinctCourseTypes(), f.courseTypes, "courseTypes")}</div>
        <div class="filter-group"><div class="filter-title">Duration <small>years</small></div>${filterCheckboxes(durationOptions.map(String), f.durations, "durations")}</div>
        <div class="filter-group"><div class="filter-title">Currency</div>${filterCheckboxes(currencyOptions, f.currencies, "currencies", currencyCounts())}</div>
        <div class="filter-group"><div class="filter-title">Total programme fee <small>INR equivalent</small></div><div class="fee-range"><label>Minimum<input class="filter-input" type="number" min="0" step="10000" placeholder="Any" data-filter="minFee" value="${escapeHtml(f.minFee)}"></label><label>Maximum<input class="filter-input" type="number" min="0" step="10000" placeholder="Any" data-filter="maxFee" value="${escapeHtml(f.maxFee)}"></label></div></div>
      </div>
    </aside>`;
  }
  function activeFilterMarkup() {
    const chips = [];
    const add = (label, action, value) => chips.push(`<span class="filter-chip">${escapeHtml(label)}<button aria-label="Remove ${escapeHtml(label)}" data-action="${action}" data-value="${escapeHtml(value)}">×</button></span>`);
    if (state.filters.region !== "All") add(state.filters.region, "clear-region", state.filters.region);
    state.filters.countries.forEach(v => add(v, "clear-country", v));
    if (state.filters.city) add(state.filters.city, "clear-city", "");
    state.selectedBanks.forEach(v => add(LENDER_LABELS[v] || v, "clear-bank", v));
    state.filters.courseTypes.forEach(v => add(v, "clear-type", v));
    state.filters.durations.forEach(v => add(`${v} years`, "clear-duration", v));
    state.filters.currencies.forEach(v => add(v, "clear-currency", v));
    if (state.filters.minFee || state.filters.maxFee) add("Fee range", "clear-fees", "");
    return chips.join("");
  }
  function renderUniversityCard(university) {
    const approved = LENDERS.filter(l => university.lenders.get(l));
    const banks = approved.slice(0, 4).map(l => `<span class="badge approved">${escapeHtml(LENDER_LABELS[l] || l)}</span>`).join("");
    const extras = approved.length > 4 ? `<span class="badge">+${approved.length - 4} more</span>` : "";
    const fee = feeRangeLabel(university);
    const currency = university.currency || "Currency n/a";
    const website = validUrl(university.website);
    return `<article class="university-card">
      <div class="card-top">${makeLogo(university)}<div class="card-title-wrap"><h3 class="card-title">${escapeHtml(university.name)}</h3><div class="short-form">${escapeHtml(university.short || university.id)} · ${escapeHtml(university.id)}</div></div><input class="compare-check" type="checkbox" aria-label="Add ${escapeHtml(university.name)} to comparison" data-compare="${escapeHtml(university.id)}" ${state.comparison.includes(university.id) ? "checked" : ""} ${state.comparison.length >= 4 && !state.comparison.includes(university.id) ? "disabled" : ""}></div>
      <div class="location-line">⌖ ${escapeHtml([university.city, university.country].filter(Boolean).join(", ") || "Location not listed")}</div>
      <div class="card-meta"><span class="badge primary">${escapeHtml(currency)}</span><span class="badge">${formatNumber(university.courses.length)} courses</span><span class="badge">${approved.length} / 19 lenders</span></div>
      <div class="fee-summary"><div><small>Programme fee range</small><strong>${escapeHtml(fee)}</strong></div>${website ? `<a class="text-link" href="${escapeHtml(website)}" target="_blank" rel="noopener noreferrer" aria-label="Open official website">↗ Website</a>` : ""}</div>
      <div class="card-banks">${banks || `<span class="badge">No listed approvals</span>`}${extras}</div>
      <div class="card-actions"><span class="muted small">${university.courses.length ? "Tuition details available" : "Course fee details unavailable"}</span><button class="text-link" data-action="detail" data-id="${escapeHtml(university.id)}">View full details →</button></div>
    </article>`;
  }
  function validUrl(value) {
    try {
      const url = new URL(value.startsWith("http") ? value : `https://${value}`);
      return ["http:", "https:"].includes(url.protocol) ? url.href : "";
    } catch { return ""; }
  }
  function renderUniversityTable(rows) {
    return `<div class="table-scroll"><table class="data-table"><thead><tr><th>University</th><th>Location</th><th>Currency</th><th>Courses</th><th>Approved lenders</th><th>Fee range</th><th>Compare</th><th></th></tr></thead><tbody>${rows.map(u => `<tr><td><div class="university-name-cell">${makeLogo(u, true)}<span><strong>${escapeHtml(u.name)}</strong><br><span class="muted small">${escapeHtml(u.short || u.id)}</span></span></div></td><td>${escapeHtml([u.city, u.country].filter(Boolean).join(", "))}</td><td>${escapeHtml(u.currency)}</td><td>${u.courses.length}</td><td>${LENDERS.filter(l => u.lenders.get(l)).length} / 19</td><td>${escapeHtml(feeRangeLabel(u))}</td><td><input type="checkbox" data-compare="${escapeHtml(u.id)}" ${state.comparison.includes(u.id) ? "checked" : ""} ${state.comparison.length >= 4 && !state.comparison.includes(u.id) ? "disabled" : ""}></td><td><button class="text-link" data-action="detail" data-id="${escapeHtml(u.id)}">Details</button></td></tr>`).join("")}</tbody></table></div>`;
  }
  function renderPagination(total, page, action) {
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const start = total ? (page - 1) * PAGE_SIZE + 1 : 0;
    const end = Math.min(total, page * PAGE_SIZE);
    const currentSet = new Set([1, pages, page - 1, page, page + 1].filter(p => p >= 1 && p <= pages));
    const buttons = [...currentSet].sort((a, b) => a - b).map(n => `<button class="${n === page ? "current" : ""}" data-action="${action}" data-page="${n}">${n}</button>`).join("");
    return `<div class="pagination"><span>Showing ${formatNumber(start)}–${formatNumber(end)} of ${formatNumber(total)}</span><div class="pagination-controls"><button aria-label="Previous page" data-action="${action}" data-page="${page - 1}" ${page <= 1 ? "disabled" : ""}>‹</button>${buttons}<button aria-label="Next page" data-action="${action}" data-page="${page + 1}" ${page >= pages ? "disabled" : ""}>›</button></div></div>`;
  }
  function renderUniversities() {
    const filtered = sortUniversities(candidateUniversities());
    const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    state.page = Math.min(state.page, pages);
    const slice = filtered.slice((state.page - 1) * PAGE_SIZE, state.page * PAGE_SIZE);
    const content = slice.length
      ? (state.layout === "grid" ? `<div class="university-grid">${slice.map(renderUniversityCard).join("")}</div>` : renderUniversityTable(slice))
      : `<div class="empty-state"><strong>No universities match these filters</strong>Try adjusting your search or reset filters.</div>`;
    const countries = countriesForRegion(state.filters.region);
    return `<div class="page-heading"><div><div class="eyebrow">Explore your next destination</div><h1>Universities around the world</h1><p>Compare tuition, courses and education loan eligibility across global institutions.</p></div><div class="heading-actions"><button class="button filter-mobile-button" data-action="mobile-filters">☷ Filters</button><button class="button" data-action="export">↓ Export filtered CSV</button></div></div>
      ${kpiMarkup(filtered)}
      <div class="explorer-layout">${renderFilterPanel()}<section class="content-panel">
        <div class="toolbar"><div class="search-wrap"><span>⌕</span><input class="search-input" type="search" placeholder="Search university, city, country, ID or course…" data-input="global-search" value="${escapeHtml(state.globalSearch)}"></div>
          <select class="filter-select" data-change="sort" aria-label="Sort universities"><option value="name" ${state.sort === "name" ? "selected" : ""}>Name: A–Z</option><option value="banks" ${state.sort === "banks" ? "selected" : ""}>Most approved banks</option><option value="fee-low" ${state.sort === "fee-low" ? "selected" : ""}>Lowest fee</option><option value="fee-high" ${state.sort === "fee-high" ? "selected" : ""}>Highest fee</option><option value="courses" ${state.sort === "courses" ? "selected" : ""}>Most courses</option></select>
          <div class="view-toggle" aria-label="Result layout"><button class="${state.layout === "grid" ? "selected" : ""}" data-action="layout" data-value="grid" aria-label="Card grid">▦</button><button class="${state.layout === "table" ? "selected" : ""}" data-action="layout" data-value="table" aria-label="Compact table">☷</button></div><span class="toolbar-count">${formatNumber(filtered.length)} results</span>
        </div><div class="active-filters">${activeFilterMarkup()}</div>${content}${renderPagination(filtered.length, state.page, "page")}</section></div>`;
  }
  function renderCourses() {
    const query = key(state.courseSearch);
    let courses = state.courses.filter(c => (!query || key(`${c.id} ${c.name}`).includes(query))
      && (!state.courseType || c.type === state.courseType)
      && (!state.courseDuration || String(c.duration) === state.courseDuration));
    courses.sort((a, b) => a.name.localeCompare(b.name));
    const pages = Math.max(1, Math.ceil(courses.length / PAGE_SIZE));
    state.coursePage = Math.min(state.coursePage, pages);
    const selected = courses.slice((state.coursePage - 1) * PAGE_SIZE, state.coursePage * PAGE_SIZE);
    const types = distinctCourseTypes();
    return `<div class="page-heading"><div><div class="eyebrow">Find your programme</div><h1>Courses explorer</h1><p>Search ${formatNumber(state.courses.length)} indexed courses and compare universities offering them.</p></div></div>
      <div class="subpage-grid"><section class="content-panel"><div class="list-toolbar"><div class="search-wrap"><span>⌕</span><input class="search-input" data-input="course-search" value="${escapeHtml(state.courseSearch)}" placeholder="Search course name or ID…"></div><select class="filter-select" data-change="course-type"><option value="">All course types</option>${types.map(t => `<option ${state.courseType === t ? "selected" : ""}>${escapeHtml(t)}</option>`).join("")}</select><select class="filter-select" data-change="course-duration"><option value="">Any duration</option>${[...new Set(state.courses.map(c => c.duration).filter(v => v != null))].sort((a,b)=>a-b).map(d=>`<option value="${d}" ${state.courseDuration === String(d) ? "selected" : ""}>${d} years</option>`).join("")}</select></div><div class="simple-list">${selected.length ? selected.map(c => {
        const offers = state.courseOfferings.get(c.id) || [];
        return `<div class="course-row"><div><h3>${escapeHtml(c.name || `Course ${c.id}`)}</h3><p>${escapeHtml(c.id)} · <span class="badge course-${escapeHtml(c.type)}">${escapeHtml(c.type || "Type n/a")}</span> ${c.duration != null ? `· ${c.duration} years` : ""}</p></div><div class="course-row-side"><strong>${formatNumber(offers.length)} universities</strong><button class="text-link" data-action="course-details" data-id="${escapeHtml(c.id)}">Explore offers →</button></div></div>`;
      }).join("") : `<div class="empty-state"><strong>No courses found</strong>Try another keyword or filter.</div>`}</div>${renderPagination(courses.length, state.coursePage, "course-page")}</section><aside class="panel side-stat"><h3>Course catalogue</h3><p><strong>${formatNumber(state.courses.length)}</strong> distinct courses are indexed.<br><br>Course type and duration use the Courses sheet as the canonical source, filling missing metadata in the fee list.</p></aside></div>`;
  }
  function renderBanks() {
    const counts = lenderCounts();
    const filtered = state.activeBank ? state.universities.filter(u => u.lenders.get(state.activeBank)) : [];
    const query = key(state.bankSearch);
    const bankRows = filtered.filter(u => (!query || u._search.includes(query))
      && (!state.bankCountry || u.country === state.bankCountry)
      && (!state.bankCourseType || u.courses.some(c => c.courseType === state.bankCourseType)))
      .sort((a,b)=>a.name.localeCompare(b.name));
    return `<div class="page-heading"><div><div class="eyebrow">Education financing network</div><h1>Banks &amp; lenders</h1><p>Explore institutions with a listed education loan eligibility relationship.</p></div></div>
      <div class="bank-grid">${LENDERS.map(l => {
        const approved = state.universities.filter(u => u.lenders.get(l));
        const india = approved.filter(u => key(u.country) === "india").length;
        const abroad = approved.length - india;
        const countryCounts = new Map();
        approved.forEach(u => countryCounts.set(u.country, (countryCounts.get(u.country) || 0) + 1));
        const top = [...countryCounts.entries()].sort((a,b)=>b[1]-a[1]).slice(0,3);
        return `<article class="bank-card ${state.activeBank === l ? "selected" : ""}" data-action="select-bank" data-value="${escapeHtml(l)}"><h3>${escapeHtml(LENDER_LABELS[l] || l)}</h3><div class="bank-total">${formatNumber(counts.get(l) || 0)}</div><p>approved universities</p><span class="badge primary">India ${formatNumber(india)}</span><span class="badge">Abroad ${formatNumber(abroad)}</span>${top.map(([country,n])=>`<span class="badge">${escapeHtml(country)} ${formatNumber(n)}</span>`).join("")}</article>`;
      }).join("")}</div>
      ${state.activeBank ? `<section class="content-panel" style="margin-top:16px"><div class="list-toolbar"><div><strong>${escapeHtml(LENDER_LABELS[state.activeBank] || state.activeBank)}</strong> <span class="muted small">· ${formatNumber(bankRows.length)} universities</span></div><div class="search-wrap"><span>⌕</span><input class="search-input" data-input="bank-search" value="${escapeHtml(state.bankSearch)}" placeholder="Search name, city or course…"></div><select class="filter-select" data-change="bank-country"><option value="">All countries</option>${[...new Set(filtered.map(u=>u.country).filter(Boolean))].sort().map(country=>`<option value="${escapeHtml(country)}" ${state.bankCountry===country?"selected":""}>${escapeHtml(country)}</option>`).join("")}</select><select class="filter-select" data-change="bank-course-type"><option value="">All course types</option>${distinctCourseTypes().map(type=>`<option value="${escapeHtml(type)}" ${state.bankCourseType===type?"selected":""}>${escapeHtml(type)}</option>`).join("")}</select><button class="button" data-action="clear-bank-selection">Clear</button></div><div class="table-scroll"><table class="data-table"><thead><tr><th>University</th><th>Country</th><th>Courses</th><th>Currency</th><th>Other approved lenders</th><th></th></tr></thead><tbody>${bankRows.slice((state.page-1)*PAGE_SIZE,state.page*PAGE_SIZE).map(u=>`<tr><td>${escapeHtml(u.name)}</td><td>${escapeHtml(u.country)}</td><td>${u.courses.length}</td><td>${escapeHtml(u.currency)}</td><td>${LENDERS.filter(l=>l!==state.activeBank&&u.lenders.get(l)).length}</td><td><button class="text-link" data-action="detail" data-id="${escapeHtml(u.id)}">Details</button></td></tr>`).join("")}</tbody></table></div>${renderPagination(bankRows.length,state.page,"page")}</section>` : ""}`;
  }
  function barChart(title, subtitle, entries) {
    const max = Math.max(1, ...entries.map(e => e[1]));
    return `<section class="panel insight-panel"><h2>${escapeHtml(title)}</h2><p>${escapeHtml(subtitle)}</p><div class="bar-list">${entries.length ? entries.map(([label,value])=>`<div class="bar-row"><span class="bar-label" title="${escapeHtml(label)}">${escapeHtml(label)}</span><div class="bar-track"><span style="width:${Math.max(1, value/max*100)}%"></span></div><span class="bar-value">${formatNumber(value)}</span></div>`).join("") : `<div class="muted small">No data</div>`}</div></section>`;
  }
  function renderInsights() {
    const country = new Map(), currencies = new Map(), types = new Map(), bank = lenderCounts();
    state.universities.forEach(u => { if (u.country) country.set(u.country, (country.get(u.country)||0)+1); if (u.currency) currencies.set(u.currency,(currencies.get(u.currency)||0)+1); });
    state.courses.forEach(c => { if(c.type) types.set(c.type,(types.get(c.type)||0)+1); });
    const top = map => [...map.entries()].sort((a,b)=>b[1]-a[1]);
    return `<div class="page-heading"><div><div class="eyebrow">A clearer view of global education</div><h1>Currency &amp; data insights</h1><p>Explore coverage distributions and adjust exchange rates used for fee comparisons.</p></div></div>
      <div class="insight-grid">${barChart("Universities by country","Top 10 by number of listed universities",top(country).slice(0,10))}${barChart("Lender coverage","Universities listed as eligible by lender",top(bank).map(([l,count])=>[LENDER_LABELS[l]||l,count]).slice(0,10))}${barChart("Currency distribution","Universities grouped by native currency",top(currencies).slice(0,10))}${barChart("Course type breakdown","Courses grouped by normalized type",top(types).slice(0,10))}</div>
      <section class="panel settings-panel"><h2>Exchange rate settings</h2><p>Enter the value of one unit of each currency in INR. Rates are stored in this browser and used for INR/USD conversions and fee filters.</p><div class="rates-grid">${CURRENCIES.map(c=>`<label class="rate-field"><span>${c} → INR</span><input class="filter-input" type="number" min="0.000001" step="any" data-rate="${c}" value="${state.rates[c]}"></label>`).join("")}</div><div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px"><button class="button" data-action="reset-rates">Reset defaults</button><button class="button button-primary" data-action="save-rates">Save rates</button></div></section>`;
  }
  function render() {
    if (state.theme === "dark") document.documentElement.classList.add("theme-dark");
    else document.documentElement.classList.remove("theme-dark");
    $("#display-currency").value = state.displayCurrency;
    $$(".nav-link").forEach(button => button.classList.toggle("active", button.dataset.view === state.view));
    if (!state.universities.length) return;
    const activeInput = document.activeElement;
    const inputKey = activeInput && activeInput.dataset ? activeInput.dataset.input : "";
    const selection = inputKey && typeof activeInput.selectionStart === "number"
      ? [activeInput.selectionStart, activeInput.selectionEnd] : null;
    const root = $("#view-root");
    root.innerHTML = state.view === "universities" ? renderUniversities()
      : state.view === "courses" ? renderCourses()
      : state.view === "banks" ? renderBanks() : renderInsights();
    if (inputKey) {
      const replacement = $$("[data-input]", root).find(input => input.dataset.input === inputKey);
      if (replacement) {
        replacement.focus();
        if (selection && replacement.setSelectionRange) replacement.setSelectionRange(selection[0], selection[1]);
      }
    }
    renderComparisonTray();
    if (state.detailId) renderDetail();
  }
  function renderComparisonTray() {
    let tray = $("#comparison-tray");
    if (!state.comparison.length) { if (tray) tray.remove(); return; }
    if (!tray) {
      tray = document.createElement("div");
      tray.id = "comparison-tray";
      tray.className = "comparison-tray";
      document.body.appendChild(tray);
    }
    tray.innerHTML = `<span>${state.comparison.length} / 4 universities selected</span><button class="button button-primary" data-action="compare">Compare now</button><button class="button" data-action="clear-comparison">Clear</button>`;
  }
  function renderDetail() {
    const university = state.universityById.get(state.detailId);
    if (!university) return;
    let root = $("#modal-root");
    const activeInput = document.activeElement;
    const inputKey = activeInput && activeInput.dataset ? activeInput.dataset.input : "";
    const selection = inputKey === "detail-search" && typeof activeInput.selectionStart === "number"
      ? [activeInput.selectionStart, activeInput.selectionEnd] : null;
    const approved = LENDERS.filter(l => university.lenders.get(l));
    const search = key(state.detailSearch);
    const rows = university.courses.filter(c => !search || key(`${c.courseId} ${c.courseName} ${c.courseType}`).includes(search));
    const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    state.detailPage = Math.min(state.detailPage, pages);
    const list = rows.slice((state.detailPage-1)*PAGE_SIZE, state.detailPage*PAGE_SIZE);
    const website = validUrl(university.website);
    const profile = `<div class="profile-card">${makeLogo(university)}<div><h1>${escapeHtml(university.name)}</h1><div class="profile-meta">${escapeHtml(university.short || "Short form not listed")} · ID ${escapeHtml(university.id)}<br>${escapeHtml([university.city, university.country].filter(Boolean).join(", ") || "Location not listed")} · Native currency ${escapeHtml(university.currency || "not listed")}</div></div><div class="profile-actions">${website ? `<a class="button button-primary" href="${escapeHtml(website)}" target="_blank" rel="noopener noreferrer">↗ Official website</a>` : ""}</div></div>`;
    const lenders = `<section class="drawer-section"><div class="drawer-section-head"><div><h2>Education loan eligibility</h2><p>Eligibility as listed in the workbook</p></div><span class="badge approved">${approved.length} / 19 lenders</span></div><div class="lender-grid">${LENDERS.map(l=>`<div class="lender-item ${university.lenders.get(l)?"yes":""}"><span class="lender-dot"></span>${escapeHtml(LENDER_LABELS[l]||l)}</div>`).join("")}</div></section>`;
    const courseTable = `<section class="drawer-section"><div class="drawer-section-head"><div><h2>Courses &amp; fee breakdown</h2><p>${university.courses.length ? `${formatNumber(university.courses.length)} linked course${university.courses.length===1?"":"s"}` : "Course fee details unavailable — visit official website."}</p></div><div class="segmented"><button class="${state.detailFeeCurrency==="native"?"selected":""}" data-action="detail-currency" data-value="native">Native</button><button class="${state.detailFeeCurrency==="INR"?"selected":""}" data-action="detail-currency" data-value="INR">INR</button></div></div>
      ${university.courses.length ? `<div class="drawer-table-tools"><div class="search-wrap"><span>⌕</span><input class="search-input" data-input="detail-search" value="${escapeHtml(state.detailSearch)}" placeholder="Search course name, type or ID…"></div></div>
      <div class="table-scroll"><table class="data-table"><thead><tr><th>Course</th><th>Type</th><th>Duration</th><th>Published fee / basis</th><th>Total programme fee</th><th>Year</th><th>Source</th></tr></thead><tbody>${list.map(c=> {
        const total = courseFeeTotal(c);
        const zero = total === 0;
        const displayed = state.detailFeeCurrency === "native" ? formatMoney(total, c.currency) : feeForDisplay(university, total, c.currency, "INR");
        const feeValue = zero ? "No Tuition / Varies" : displayed;
        return `<tr><td><strong>${escapeHtml(c.courseName)}</strong><br><span class="muted small">${escapeHtml(c.courseId)}</span></td><td>${escapeHtml(c.courseType || "Not listed")}</td><td>${c.duration != null ? `${c.duration} yrs` : "—"}</td><td>${c.publishedFee == null ? "—" : escapeHtml(formatMoney(c.publishedFee,c.currency))}<br><span class="muted small">${escapeHtml(c.feeBasis || "")}</span></td><td>${escapeHtml(feeValue)}${zero && c.feeBasis ? `<br><span class="muted small">${escapeHtml(c.feeBasis)}</span>` : ""}</td><td>${escapeHtml(c.feeYear || "—")}</td><td>${validUrl(c.sourceUrl) ? `<a class="text-link" href="${escapeHtml(validUrl(c.sourceUrl))}" target="_blank" rel="noopener noreferrer">Source ↗</a>` : "—"}</td></tr>`;
      }).join("")}</tbody></table></div>${renderPagination(rows.length,state.detailPage,"detail-page")}</div>` : `<div class="empty-state">No course fee records are linked to this university.</div>`}</section>`;
    root.innerHTML = `<div class="modal-backdrop" data-action="close-detail-backdrop"><aside class="detail-drawer" role="dialog" aria-modal="true" aria-label="University details"><div class="drawer-head"><strong>University profile</strong><button class="close-button" data-action="close-detail" aria-label="Close details">×</button></div><div class="drawer-content">${profile}${lenders}${courseTable}</div></aside></div>`;
    if (inputKey === "detail-search") {
      const replacement = $("[data-input='detail-search']", root);
      if (replacement) {
        replacement.focus();
        if (selection) replacement.setSelectionRange(selection[0], selection[1]);
      }
    }
  }
  function renderCourseOfferings(courseId) {
    const course = state.courseById.get(courseId);
    const offers = state.courseOfferings.get(courseId) || [];
    const root = $("#modal-root");
    if (!course) return;
    const pages = Math.max(1, Math.ceil(offers.length / PAGE_SIZE));
    state.courseOfferPage = Math.min(state.courseOfferPage, pages);
    const visibleOffers = offers.slice((state.courseOfferPage - 1) * PAGE_SIZE, state.courseOfferPage * PAGE_SIZE);
    root.innerHTML = `<div class="modal-backdrop" data-action="close-detail-backdrop"><aside class="detail-drawer" role="dialog" aria-modal="true" aria-label="Course offers"><div class="drawer-head"><strong>Course offers</strong><button class="close-button" data-action="close-detail" aria-label="Close">×</button></div><div class="drawer-content"><div class="page-heading"><div><div class="eyebrow">${escapeHtml(course.id)} · ${escapeHtml(course.type)}</div><h1>${escapeHtml(course.name)}</h1><p>${course.duration == null ? "Duration not listed" : `${course.duration} years`} · ${formatNumber(offers.length)} universities offer this course</p></div></div><section class="content-panel"><div class="table-scroll"><table class="data-table"><thead><tr><th>University</th><th>Location</th><th>Fee</th><th>Course banks</th><th></th></tr></thead><tbody>${visibleOffers.map(f=>{const u=state.universityById.get(f.universityId);return `<tr><td>${escapeHtml(u.name)}</td><td>${escapeHtml([u.city,u.country].filter(Boolean).join(", "))}</td><td>${f.totalFee===0?"No Tuition / Varies":escapeHtml(feeForDisplay(u,courseFeeTotal(f),f.currency))}</td><td>${LENDERS.filter(l=>u.lenders.get(l)).length} / 19</td><td><button class="text-link" data-action="detail" data-id="${escapeHtml(u.id)}">Details</button></td></tr>`}).join("")}</tbody></table></div>${renderPagination(offers.length,state.courseOfferPage,"course-offer-page")}</section></div></aside></div>`;
  }
  function compareModal() {
    const universities = state.comparison.map(id=>state.universityById.get(id)).filter(Boolean);
    const fields = [
      ["Location", u=>[u.city,u.country].filter(Boolean).join(", ")||"Not listed"],
      ["Native currency", u=>u.currency||"Not listed"],
      ["Course count", u=>formatNumber(u.courses.length)],
      ["Fee range", u=>feeRangeLabel(u)],
      ["Overlapping approved banks", (u, all)=>{const shared=LENDERS.filter(l=>all.every(v=>v.lenders.get(l)));return shared.length?shared.map(l=>LENDER_LABELS[l]||l).join(", "):"None"}]
    ];
    const rows=fields.map(([label,fn])=>`<tr><th>${escapeHtml(label)}</th>${universities.map(u=>`<td>${escapeHtml(fn(u,universities))}</td>`).join("")}</tr>`).join("");
    const lenderRows=LENDERS.map(l=>`<tr><th>${escapeHtml(LENDER_LABELS[l]||l)}</th>${universities.map(u=>`<td>${u.lenders.get(l)?`<span class="badge approved">Approved</span>`:`<span class="muted">Not listed</span>`}</td>`).join("")}</tr>`).join("");
    $("#modal-root").innerHTML=`<div class="modal-backdrop" data-action="close-detail-backdrop"><aside class="detail-drawer" role="dialog" aria-modal="true" aria-label="University comparison"><div class="drawer-head"><strong>Compare universities (${universities.length})</strong><button class="close-button" data-action="close-detail" aria-label="Close">×</button></div><div class="drawer-content"><section class="drawer-section"><div class="table-scroll"><table class="data-table compare-table"><thead><tr><th>Comparison</th>${universities.map(u=>`<th>${escapeHtml(u.name)}</th>`).join("")}</tr></thead><tbody>${rows}<tr><th colspan="${universities.length+1}">Lender eligibility</th></tr>${lenderRows}</tbody></table></div></section></div></aside></div>`;
  }
  function renderComparisonTrayAgain() {
    renderComparisonTray();
  }
  let searchTimer = 0;
  function toast(message) {
    const element=$("#toast");
    element.textContent=message;
    element.classList.add("show");
    clearTimeout(toast.timer);
    toast.timer=setTimeout(()=>element.classList.remove("show"),3200);
  }
  function downloadCsv() {
    const rows=sortUniversities(candidateUniversities());
    const headers=["University ID","Official Name","Short Form","City","Country","Currency","Course Count","Fee Range","Approved Lenders","Website"];
    const records=rows.map(u=>[u.id,u.name,u.short,u.city,u.country,u.currency,u.courses.length,feeRangeLabel(u),LENDERS.filter(l=>u.lenders.get(l)).map(l=>LENDER_LABELS[l]||l).join("; "),u.website]);
    const escape=value=>`"${String(value??"").replace(/"/g,'""')}"`;
    const csv=[headers,...records].map(row=>row.map(escape).join(",")).join("\r\n");
    const blob=new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8"});
    const url=URL.createObjectURL(blob);
    const link=document.createElement("a");
    link.href=url;link.download="campusatlas-filtered-universities.csv";link.click();
    URL.revokeObjectURL(url);
    toast(`Exported ${formatNumber(rows.length)} universities to CSV.`);
  }
  function setFilterCheckbox(input) {
    const type=input.dataset.filter, value=input.value;
    const set=type==="banks"?state.selectedBanks:state.filters[type];
    if(input.checked)set.add(type==="durations"?String(value):value);else set.delete(type==="durations"?String(value):value);
    state.page=1;
  }
  function closeModal() {
    $("#modal-root").innerHTML="";
    state.detailId="";
    state.detailSearch="";
    state.detailPage=1;
  }
  function handleClick(event) {
    const target=event.target.closest("[data-action]");
    if(!target)return;
    const action=target.dataset.action;
    if(action==="upload")$("#file-input").click();
    else if(action==="home"){event.preventDefault();state.view="universities";render();}
    else if(action==="theme"){state.theme=state.theme==="dark"?"light":"dark";localStorage.setItem("campusatlas-theme",state.theme);render();}
    else if(action==="region"){state.filters.region=target.dataset.value;state.filters.countries.clear();state.filters.city="";state.page=1;render();}
    else if(action==="reset-filters"){state.filters=freshFilters();state.selectedBanks.clear();state.bankMatch="any";state.globalSearch="";state.page=1;render();}
    else if(action==="bank-match"){state.bankMatch=target.dataset.value;state.page=1;render();}
    else if(action==="layout"){state.layout=target.dataset.value;render();}
    else if(action==="page"){state.page=Math.max(1,Number(target.dataset.page)||1);render();}
    else if(action==="course-page"){state.coursePage=Math.max(1,Number(target.dataset.page)||1);render();}
    else if(action==="detail-page"){state.detailPage=Math.max(1,Number(target.dataset.page)||1);renderDetail();}
    else if(action==="course-offer-page"){state.courseOfferPage=Math.max(1,Number(target.dataset.page)||1);renderCourseOfferings(state.activeCourseId);}
    else if(action==="detail"){state.detailId=target.dataset.id;state.detailSearch="";state.detailPage=1;state.detailFeeCurrency="native";renderDetail();}
    else if(action==="close-detail"){closeModal();render();}
    else if(action==="close-detail-backdrop"&&event.target===target){closeModal();render();}
    else if(action==="detail-currency"){state.detailFeeCurrency=target.dataset.value;renderDetail();}
    else if(action==="clear-region"){state.filters.region="All";state.filters.countries.clear();state.page=1;render();}
    else if(action==="clear-country"){state.filters.countries.delete(target.dataset.value);state.page=1;render();}
    else if(action==="clear-city"){state.filters.city="";state.page=1;render();}
    else if(action==="clear-bank"){state.selectedBanks.delete(target.dataset.value);state.page=1;render();}
    else if(action==="clear-type"){state.filters.courseTypes.delete(target.dataset.value);state.page=1;render();}
    else if(action==="clear-duration"){state.filters.durations.delete(target.dataset.value);state.page=1;render();}
    else if(action==="clear-currency"){state.filters.currencies.delete(target.dataset.value);state.page=1;render();}
    else if(action==="clear-fees"){state.filters.minFee="";state.filters.maxFee="";render();}
    else if(action==="export")downloadCsv();
    else if(action==="select-bank"){state.activeBank=state.activeBank===target.dataset.value?"":target.dataset.value;state.page=1;state.bankSearch="";state.bankCountry="";state.bankCourseType="";render();}
    else if(action==="clear-bank-selection"){state.activeBank="";state.bankSearch="";state.bankCountry="";state.bankCourseType="";render();}
    else if(action==="course-details"){state.activeCourseId=target.dataset.id;state.courseOfferPage=1;renderCourseOfferings(state.activeCourseId);}
    else if(action==="compare")compareModal();
    else if(action==="clear-comparison"){state.comparison=[];render();renderComparisonTrayAgain();}
    else if(action==="mobile-filters")openMobileFilters();
    else if(action==="save-rates")saveRates();
    else if(action==="reset-rates"){state.rates={...DEFAULT_RATES};localStorage.setItem("campusatlas-rates",JSON.stringify(state.rates));render();}
  }
  function openMobileFilters() {
    const overlay=document.createElement("div");
    overlay.className="filter-drawer-overlay";
    overlay.innerHTML=`${renderFilterPanel()}<button class="close-button" data-action="close-filter-drawer" aria-label="Close filters" style="position:absolute;top:12px;left:265px">×</button>`;
    document.body.appendChild(overlay);
    overlay.addEventListener("click",event=>{
      if(event.target===overlay||event.target.closest('[data-action="close-filter-drawer"]'))overlay.remove();
      else if(event.target.closest("[data-action]")||event.target.closest("[data-filter]")){
        setTimeout(()=>{overlay.remove();render();},0);
      }
    });
    overlay.addEventListener("change",event=>{
      if(event.target.matches('[data-filter="countries"],[data-filter="banks"],[data-filter="courseTypes"],[data-filter="durations"],[data-filter="currencies"]'))setFilterCheckbox(event.target);
      else if(event.target.dataset.filter==="city"){state.filters.city=event.target.value;state.page=1;}
      render();
      setTimeout(()=>overlay.remove(),0);
    });
  }
  function saveRates() {
    const updated={...state.rates};
    let invalid=false;
    $$("[data-rate]").forEach(input=>{
      const value=positiveNumber(input.value);
      if(!value){invalid=true;input.setCustomValidity("Enter a rate greater than zero.");input.reportValidity();}
      else{input.setCustomValidity("");updated[input.dataset.rate]=value;}
    });
    if(invalid)return;
    state.rates=updated;localStorage.setItem("campusatlas-rates",JSON.stringify(updated));render();toast("Exchange rates saved for this browser.");
  }
  document.addEventListener("click",handleClick);
  document.addEventListener("change",event=>{
    const target=event.target;
    if(target.id==="file-input"){const file=target.files&&target.files[0];if(file)loadWorkbook(file);target.value="";}
    else if(target.id==="display-currency"){state.displayCurrency=target.value;render();}
    else if(target.matches('[data-filter="countries"],[data-filter="banks"],[data-filter="courseTypes"],[data-filter="durations"],[data-filter="currencies"]')){setFilterCheckbox(target);render();}
    else if(target.dataset.filter==="city"){state.filters.city=target.value;state.page=1;render();}
    else if(target.dataset.filter==="minFee"||target.dataset.filter==="maxFee"){state.filters[target.dataset.filter]=target.value;state.page=1;render();}
    else if(target.dataset.change==="sort"){state.sort=target.value;render();}
    else if(target.dataset.change==="course-type"){state.courseType=target.value;state.coursePage=1;render();}
    else if(target.dataset.change==="course-duration"){state.courseDuration=target.value;state.coursePage=1;render();}
    else if(target.dataset.change==="bank-country"){state.bankCountry=target.value;state.page=1;render();}
    else if(target.dataset.change==="bank-course-type"){state.bankCourseType=target.value;state.page=1;render();}
    else if(target.matches("[data-compare]")){
      const id=target.dataset.compare;
      if(target.checked){if(state.comparison.length>=4){target.checked=false;toast("Compare up to four universities at a time.");}else state.comparison.push(id);}
      else state.comparison=state.comparison.filter(item=>item!==id);
      renderComparisonTray();render();
    }
  });
  document.addEventListener("input",event=>{
    const target=event.target;
    if(target.dataset.input==="global-search"){
      state.globalSearch=target.value;state.page=1;
      clearTimeout(searchTimer);searchTimer=setTimeout(render,200);
    }else if(target.dataset.input==="course-search"){
      state.courseSearch=target.value;state.coursePage=1;
      clearTimeout(searchTimer);searchTimer=setTimeout(render,200);
    }else if(target.dataset.input==="bank-search"){
      state.bankSearch=target.value;state.page=1;
      clearTimeout(searchTimer);searchTimer=setTimeout(render,200);
    }else if(target.dataset.input==="detail-search"){
      state.detailSearch=target.value;state.detailPage=1;
      clearTimeout(searchTimer);searchTimer=setTimeout(renderDetail,200);
    }else if(target.dataset.filter==="minFee"||target.dataset.filter==="maxFee"){
      state.filters[target.dataset.filter]=target.value;state.page=1;
      clearTimeout(searchTimer);searchTimer=setTimeout(render,250);
    }
  });
  document.querySelectorAll(".nav-link").forEach(button=>button.addEventListener("click",()=>{
    state.view=button.dataset.view;state.page=1;render();
  }));
  document.addEventListener("dragenter",event=>{event.preventDefault();$("#drop-overlay").hidden=false;});
  document.addEventListener("dragover",event=>event.preventDefault());
  document.addEventListener("dragleave",event=>{if(event.relatedTarget===null)$("#drop-overlay").hidden=true;});
  document.addEventListener("drop",event=>{
    event.preventDefault();$("#drop-overlay").hidden=true;
    const file=[...event.dataTransfer.files].find(item=>/\.(xlsx|xls|xlsm)$/i.test(item.name));
    if(file)loadWorkbook(file);else toast("Choose an Excel workbook (.xlsx, .xls or .xlsm).");
  });
  launchAutoLoad();
})();
