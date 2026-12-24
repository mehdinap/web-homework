"use strict";

// Base URL of the HTTP Monitor API.
// For the real backend (homework 4), change it to e.g. "http://localhost:8080".
const API_BASE = "http://localhost:4010";
const TOKEN_KEY = "httpMonitorToken";
const USERNAME_KEY = "httpMonitorUsername";
const MAX_URLS = 20;

const STATUS = { up: "فعال", down: "قطع", pending: "در انتظار بررسی" };
const LRI = "\u2066";
const PDI = "\u2069";

// Keep LTR values (dates, URLs, #ids) intact inside RTL sentences.
const ltr = (value) => `${LRI}${value}${PDI}`;

const state = {
  token: localStorage.getItem(TOKEN_KEY) || "",
  username: localStorage.getItem(USERNAME_KEY) || "",
};
let urls = [];

// On static GitHub Pages there is no mock server (and browsers block calls
// to localhost from a public HTTPS page), so demo-api.js answers the same
// API contract in the browser. Local runs still use real fetch to API_BASE.
const DEMO_MODE =
  location.hostname.endsWith(".github.io") &&
  /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(API_BASE) &&
  typeof window.demoApi === "function";

const $ = (id) => document.getElementById(id);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}

function fmtDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const pad = (n) => String(n).padStart(2, "0");
  return (
    `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ` +
    `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())} UTC`
  );
}

const todayUtc = () => new Date().toISOString().slice(0, 10);

/* ---------- Elements ---------- */

const authView = $("auth-view");
const dashboardView = $("dashboard-view");
const userBox = $("user-box");
const currentUser = $("current-user");
const logoutBtn = $("logout-btn");
const authNotice = $("auth-notice");

const loginForm = $("login-form");
const loginUsername = $("login-username");
const loginPassword = $("login-password");
const loginUsernameError = $("login-username-error");
const loginPasswordError = $("login-password-error");
const loginMessage = $("login-message");
const loginSubmit = $("login-submit");

const registerForm = $("register-form");
const registerUsername = $("register-username");
const registerPassword = $("register-password");
const registerUsernameError = $("register-username-error");
const registerPasswordError = $("register-password-error");
const registerMessage = $("register-message");
const registerSubmit = $("register-submit");

const refreshUrlsBtn = $("refresh-urls-btn");
const urlCount = $("url-count");
const urlsMessage = $("urls-message");
const urlsList = $("urls-list");

const addUrlForm = $("add-url-form");
const addUrlInput = $("add-url-input");
const addUrlInterval = $("add-url-interval");
const addUrlThreshold = $("add-url-threshold");
const addUrlUrlError = $("add-url-url-error");
const addUrlIntervalError = $("add-url-interval-error");
const addUrlThresholdError = $("add-url-threshold-error");
const addUrlResult = $("add-url-result");
const addUrlSubmit = $("add-url-submit");

const statsForm = $("stats-form");
const statsUrl = $("stats-url");
const statsDate = $("stats-date");
const statsMessage = $("stats-message");
const statsResult = $("stats-result");
const statsSubmit = $("stats-submit");

const alertsForm = $("alerts-form");
const alertsUrl = $("alerts-url");
const alertsMessage = $("alerts-message");
const alertsResult = $("alerts-result");
const alertsSubmit = $("alerts-submit");

/* ---------- Helpers ---------- */

function showMessage(node, type, text) {
  node.className = `message message-${type}`;
  node.textContent = text;
  node.hidden = false;
}

function hideMessage(node) {
  node.hidden = true;
  node.textContent = "";
}

function setError(input, errorNode, message) {
  errorNode.textContent = message || "";
  input.classList.toggle("invalid", Boolean(message));
}

function clearErrors(form) {
  form.querySelectorAll(".error").forEach((node) => {
    node.textContent = "";
  });
  form.querySelectorAll(".invalid").forEach((input) => {
    input.classList.remove("invalid");
  });
}

function setBusy(button, busy, text) {
  button.disabled = busy;
  button.textContent = text;
}

/* ---------- Validation (same limits as http-monitor.yaml) ---------- */

function usernameError(value) {
  if (!value) return "نام کاربری را وارد کنید.";
  if (value.length < 3 || value.length > 32) return "نام کاربری باید بین ۳ تا ۳۲ نویسه باشد.";
  if (!/^[a-zA-Z0-9_]+$/.test(value)) return "نام کاربری فقط حروف انگلیسی، عدد و _ می‌پذیرد.";
  return "";
}

function passwordError(value) {
  if (!value) return "گذرواژه را وارد کنید.";
  if (value.length < 8 || value.length > 64) return "گذرواژه باید بین ۸ تا ۶۴ نویسه باشد.";
  return "";
}

function urlError(value) {
  if (!value) return "نشانی آدرس را وارد کنید.";
  if (value.length > 2048) return "نشانی آدرس حداکثر ۲۰۴۸ نویسه است.";
  if (!/^https?:\/\//.test(value)) return "نشانی باید با http:// یا https:// شروع شود.";
  try {
    const parsed = new URL(value);
    if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || !parsed.hostname) {
      return "نشانی آدرس معتبر نیست.";
    }
  } catch (error) {
    return "نشانی آدرس معتبر نیست.";
  }
  return "";
}

function numberError(rawValue, min, max, label) {
  const value = String(rawValue).trim();
  if (value === "") return `${label} را وارد کنید.`;
  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) {
    return `${label} باید عدد صحیح بین ${min} تا ${max} باشد.`;
  }
  return "";
}

function dateError(value) {
  if (!value) return "تاریخ را انتخاب کنید.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "تاریخ باید به قالب YYYY-MM-DD باشد.";
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    return "تاریخ واردشده معتبر نیست.";
  }
  return "";
}

/* ---------- API client ---------- */

function errorText(status, data) {
  const code = data && data.code;
  if (status === 400) return "درخواست نامعتبر است.";
  if (status === 401) return "احراز هویت ناموفق بود یا نشست منقضی شده است.";
  if (status === 404) return "آدرس مورد نظر پیدا نشد.";
  if (status === 409 && code === "conflict") return "این نام کاربری قبلاً ثبت شده است.";
  if (status === 409 && code === "url_limit_reached") return "حداکثر ۲۰ آدرس برای هر کاربر مجاز است.";
  if (status === 409) return "تداخل در داده‌ها رخ داد.";
  if (status === 415) return "قالب درخواست باید application/json باشد.";
  if (status === 500) return "خطای داخلی سرور رخ داد.";
  return `خطای سرور (کد ${status}).`;
}

async function api(method, path, body, auth = true) {
  let status;
  let data = null;

  if (DEMO_MODE) {
    const result = await window.demoApi(method, path, body, auth ? state.token : "");
    status = result.status;
    data = result.data;
  } else {
    const headers = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (auth && state.token) headers.Authorization = `Bearer ${state.token}`;

    let response;
    try {
      response = await fetch(API_BASE + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (error) {
      throw {
        status: 0,
        message: `خطا در ارتباط با سرور. مطمئن شوید سرور شبیه‌سازی‌شده در ${API_BASE} در حال اجرا است.`,
      };
    }

    status = response.status;
    const text = await response.text();
    if (text) {
      try {
        data = JSON.parse(text);
      } catch (error) {
        data = null;
      }
    }
  }

  if (status < 200 || status >= 300) {
    if (status === 401 && auth) expireSession();
    const base = errorText(status, data);
    const detail = data && typeof data.message === "string" ? data.message : "";
    throw { status, message: detail ? `${base} (${detail})` : base };
  }
  return data;
}

/* ---------- Session and views ---------- */

function saveSession(token, username) {
  state.token = token;
  state.username = username;
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USERNAME_KEY, username);
}

function clearSession() {
  state.token = "";
  state.username = "";
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USERNAME_KEY);
}

function showAuthView() {
  authView.hidden = false;
  dashboardView.hidden = true;
  userBox.hidden = true;
}

function showDashboardView() {
  authView.hidden = true;
  dashboardView.hidden = false;
  userBox.hidden = false;
  currentUser.textContent = state.username || "—";
}

function resetDashboard() {
  urls = [];
  urlsList.replaceChildren();
  urlCount.textContent = "";
  hideMessage(urlsMessage);
  hideMessage(addUrlResult);
  hideMessage(statsMessage);
  hideMessage(alertsMessage);
  statsResult.replaceChildren();
  alertsResult.replaceChildren();
  fillSelect(statsUrl, [], "آدرسی ثبت نشده است");
  fillSelect(alertsUrl, [], "آدرسی ثبت نشده است");
  statsDate.value = todayUtc();
  addUrlForm.reset();
  clearErrors(addUrlForm);
}

function expireSession() {
  clearSession();
  resetDashboard();
  showAuthView();
  showMessage(authNotice, "info", "نشست شما منقضی شده است. لطفاً دوباره وارد شوید.");
}

function enterDashboard() {
  hideMessage(authNotice);
  resetDashboard();
  showDashboardView();
  loadUrls();
}

/* ---------- Register / login / logout ---------- */

registerForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideMessage(registerMessage);

  const username = registerUsername.value.trim();
  const password = registerPassword.value;
  const usernameProblem = usernameError(username);
  const passwordProblem = passwordError(password);
  setError(registerUsername, registerUsernameError, usernameProblem);
  setError(registerPassword, registerPasswordError, passwordProblem);
  if (usernameProblem || passwordProblem) return;

  setBusy(registerSubmit, true, "در حال ثبت‌نام...");
  try {
    const user = await api("POST", "/users", { username, password }, false);
    showMessage(
      registerMessage,
      "success",
      `ثبت‌نام موفق بود — شناسه کاربر: ${user.id} — نام کاربری: ${ltr(user.username)}`
    );
    registerForm.reset();
    clearErrors(registerForm);
  } catch (error) {
    showMessage(registerMessage, "error", error.message);
  } finally {
    setBusy(registerSubmit, false, "ثبت‌نام");
  }
});

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideMessage(loginMessage);

  const username = loginUsername.value.trim();
  const password = loginPassword.value;
  const usernameProblem = usernameError(username);
  const passwordProblem = passwordError(password);
  setError(loginUsername, loginUsernameError, usernameProblem);
  setError(loginPassword, loginPasswordError, passwordProblem);
  if (usernameProblem || passwordProblem) return;

  setBusy(loginSubmit, true, "در حال ورود...");
  try {
    const result = await api("POST", "/login", { username, password }, false);
    saveSession(result.access_token, username);
    loginForm.reset();
    clearErrors(loginForm);
    hideMessage(loginMessage);
    hideMessage(registerMessage);
    enterDashboard();
  } catch (error) {
    showMessage(
      loginMessage,
      "error",
      error.status === 401 ? "نام کاربری یا گذرواژه نادرست است." : error.message
    );
  } finally {
    setBusy(loginSubmit, false, "ورود");
  }
});

logoutBtn.addEventListener("click", () => {
  clearSession();
  resetDashboard();
  hideMessage(loginMessage);
  hideMessage(registerMessage);
  showAuthView();
  showMessage(authNotice, "info", "از حساب کاربری خارج شدید.");
});

/* ---------- URLs ---------- */

function fillSelect(select, list, emptyText) {
  const previous = select.value;
  select.replaceChildren();

  if (!list.length) {
    const option = el("option", "", emptyText);
    option.value = "";
    select.appendChild(option);
    select.disabled = true;
    return;
  }

  select.disabled = false;
  const placeholder = el("option", "", "— انتخاب آدرس —");
  placeholder.value = "";
  select.appendChild(placeholder);
  for (const item of list) {
    const option = el("option", "", `#${item.id} — ${item.url}`);
    option.value = String(item.id);
    option.dir = "ltr";
    select.appendChild(option);
  }
  if (previous && list.some((item) => String(item.id) === previous)) {
    select.value = previous;
  }
}

async function loadUrls(keepMessages = false) {
  if (!keepMessages) {
    hideMessage(urlsMessage);
    hideMessage(addUrlResult);
  }
  setBusy(refreshUrlsBtn, true, "در حال بارگذاری...");
  urlsList.replaceChildren(el("p", "empty", "در حال بارگذاری..."));

  try {
    const list = await api("GET", "/urls");
    urls = Array.isArray(list) ? list : [];
    renderUrls();
    fillSelect(statsUrl, urls, "آدرسی ثبت نشده است");
    fillSelect(alertsUrl, urls, "آدرسی ثبت نشده است");
    urlCount.textContent = `${urls.length} از ${MAX_URLS} آدرس`;
  } catch (error) {
    urls = [];
    urlsList.replaceChildren(el("p", "empty", "دریافت فهرست آدرس‌ها ناموفق بود."));
    fillSelect(statsUrl, [], "آدرسی ثبت نشده است");
    fillSelect(alertsUrl, [], "آدرسی ثبت نشده است");
    urlCount.textContent = "";
    showMessage(urlsMessage, "error", error.message);
  } finally {
    setBusy(refreshUrlsBtn, false, "به‌روزرسانی فهرست");
  }
}

function metaItem(label, value, isLtr = false, className = "") {
  const box = el("div", "meta-item");
  box.appendChild(el("span", "meta-label", label));
  const valueNode = el("span", `meta-value ${className}`.trim(), value);
  if (isLtr) valueNode.dir = "ltr";
  box.appendChild(valueNode);
  return box;
}

function renderUrls() {
  urlsList.replaceChildren();
  if (!urls.length) {
    urlsList.appendChild(el("p", "empty", "هنوز آدرسی ثبت نشده است."));
    return;
  }
  for (const item of urls) urlsList.appendChild(buildUrlCard(item));
}

function buildUrlCard(item) {
  const card = el("div", "url-card");

  const top = el("div", "url-top");
  const urlText = el("span", "url-text", item.url);
  urlText.dir = "ltr";
  top.appendChild(urlText);
  top.appendChild(el("span", `badge status-${item.status}`, STATUS[item.status] || item.status));
  card.appendChild(top);

  const checked = item.last_checked_at !== null && item.last_checked_at !== undefined;
  const meta = el("div", "url-meta");
  meta.appendChild(metaItem("بازه پایش", `${item.interval_seconds} ثانیه`));
  meta.appendChild(metaItem("آستانه خطا", item.failure_threshold));
  meta.appendChild(
    metaItem(
      "آخرین بررسی",
      checked ? fmtDate(item.last_checked_at) : "هنوز بررسی نشده است",
      checked,
      checked ? "" : "meta-pending"
    )
  );
  meta.appendChild(
    metaItem(
      "کد وضعیت آخرین بررسی",
      item.last_status_code === null || item.last_status_code === undefined
        ? "—"
        : item.last_status_code,
      true
    )
  );
  meta.appendChild(metaItem("خطاهای متوالی", item.consecutive_failures));
  meta.appendChild(metaItem("شناسه", item.id, true));
  card.appendChild(meta);

  if (!checked) {
    card.appendChild(el("p", "pending-note", "هنوز هیچ بررسی‌ای برای این آدرس انجام نشده است."));
  }

  const editButton = el("button", "btn btn-light btn-small", "ویرایش بازه و آستانه");
  editButton.type = "button";
  card.appendChild(editButton);

  const editForm = buildEditForm(item, editButton);
  card.appendChild(editForm);
  editButton.addEventListener("click", () => {
    editForm.hidden = !editForm.hidden;
    editButton.textContent = editForm.hidden ? "ویرایش بازه و آستانه" : "بستن ویرایش";
  });

  return card;
}

function numberField(id, labelText, value, min, max) {
  const wrapper = el("div");
  const label = el("label", "", labelText);
  label.htmlFor = id;
  const input = el("input");
  input.id = id;
  input.type = "number";
  input.min = String(min);
  input.max = String(max);
  input.step = "1";
  input.dir = "ltr";
  input.value = String(value);
  const error = el("p", "error");
  wrapper.append(label, input, error);
  return { wrapper, input, error };
}

function buildEditForm(item, toggleButton) {
  const form = el("form", "edit-form");
  form.hidden = true;
  form.noValidate = true;
  form.appendChild(
    el("p", "hint", "نشانی آدرس قابل ویرایش نیست؛ فقط بازه پایش و آستانه خطا را می‌توانید تغییر دهید.")
  );

  const grid = el("div", "form-grid");
  const interval = numberField(`edit-interval-${item.id}`, "بازه پایش (ثانیه)", item.interval_seconds, 30, 300);
  const threshold = numberField(`edit-threshold-${item.id}`, "آستانه خطا", item.failure_threshold, 0, 100);
  grid.append(interval.wrapper, threshold.wrapper);
  form.appendChild(grid);

  const actions = el("div", "row");
  const saveButton = el("button", "btn btn-small", "ذخیره تغییرات");
  saveButton.type = "submit";
  const cancelButton = el("button", "btn btn-light btn-small", "انصراف");
  cancelButton.type = "button";
  actions.append(saveButton, cancelButton);
  form.appendChild(actions);

  const message = el("div", "message");
  message.hidden = true;
  form.appendChild(message);

  cancelButton.addEventListener("click", () => {
    form.hidden = true;
    toggleButton.textContent = "ویرایش بازه و آستانه";
    interval.input.value = String(item.interval_seconds);
    threshold.input.value = String(item.failure_threshold);
    setError(interval.input, interval.error, "");
    setError(threshold.input, threshold.error, "");
    hideMessage(message);
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    hideMessage(message);

    const intervalProblem = numberError(interval.input.value, 30, 300, "بازه پایش");
    const thresholdProblem = numberError(threshold.input.value, 0, 100, "آستانه خطا");
    setError(interval.input, interval.error, intervalProblem);
    setError(threshold.input, threshold.error, thresholdProblem);
    if (intervalProblem || thresholdProblem) return;

    setBusy(saveButton, true, "در حال ذخیره...");
    try {
      const updated = await api("PATCH", `/urls/${item.id}`, {
        interval_seconds: Number(interval.input.value.trim()),
        failure_threshold: Number(threshold.input.value.trim()),
      });
      await loadUrls(true);
      showMessage(
        urlsMessage,
        "success",
        `تنظیمات آدرس ${ltr(`#${updated.id}`)} ذخیره شد — بازه پایش: ${updated.interval_seconds} ثانیه — آستانه خطا: ${updated.failure_threshold} — وضعیت: ${STATUS[updated.status] || updated.status} — نشانی: ${ltr(updated.url)}`
      );
    } catch (error) {
      showMessage(message, "error", error.message);
      setBusy(saveButton, false, "ذخیره تغییرات");
    }
  });

  return form;
}

addUrlForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideMessage(addUrlResult);

  const urlValue = addUrlInput.value.trim();
  const intervalValue = addUrlInterval.value;
  const thresholdValue = addUrlThreshold.value;
  const urlProblem = urlError(urlValue);
  const intervalProblem = numberError(intervalValue, 30, 300, "بازه پایش");
  const thresholdProblem = numberError(thresholdValue, 0, 100, "آستانه خطا");

  setError(addUrlInput, addUrlUrlError, urlProblem);
  setError(addUrlInterval, addUrlIntervalError, intervalProblem);
  setError(addUrlThreshold, addUrlThresholdError, thresholdProblem);
  if (urlProblem || intervalProblem || thresholdProblem) return;

  setBusy(addUrlSubmit, true, "در حال ثبت...");
  try {
    const created = await api("POST", "/urls", {
      url: urlValue,
      interval_seconds: Number(intervalValue.trim()),
      failure_threshold: Number(thresholdValue.trim()),
    });
    showMessage(
      addUrlResult,
      "success",
      `آدرس ثبت شد — شناسه: ${created.id} — نشانی: ${ltr(created.url)} — وضعیت: ${STATUS[created.status] || created.status} — بازه پایش: ${created.interval_seconds} ثانیه — آستانه خطا: ${created.failure_threshold}`
    );
    addUrlForm.reset();
    clearErrors(addUrlForm);
    await loadUrls(true);
  } catch (error) {
    showMessage(addUrlResult, "error", error.message);
  } finally {
    setBusy(addUrlSubmit, false, "افزودن آدرس");
  }
});

refreshUrlsBtn.addEventListener("click", () => loadUrls());

/* ---------- Daily statistics ---------- */

function statBox(label, value) {
  const box = el("div", "stat");
  box.appendChild(el("span", "stat-num", value));
  box.appendChild(el("span", "stat-label", label));
  return box;
}

function barRow(label, count, total, className) {
  const row = el("div", "bar-row");
  row.appendChild(el("span", "bar-label", label));

  const track = el("div", "bar-track");
  const bar = el("div", `bar ${className}`);
  const percentage = total > 0 ? (count / total) * 100 : 0;
  bar.style.width = `${percentage}%`;
  if (count > 0) bar.classList.add("bar-nonzero");
  track.appendChild(bar);

  row.appendChild(track);
  row.appendChild(el("span", "bar-val", count));
  return row;
}

function renderStatistics(stats) {
  statsResult.replaceChildren();
  statsResult.appendChild(
    el("p", "stats-title", `آمار روز ${ltr(stats.date)} (UTC) برای آدرس ${ltr(`#${stats.url_id}`)}`)
  );

  const summary = el("div", "stats-summary");
  summary.appendChild(statBox("کل بررسی‌ها", stats.total_checks));
  summary.appendChild(statBox("موفق", stats.successful_checks));
  summary.appendChild(statBox("ناموفق", stats.failed_checks));
  statsResult.appendChild(summary);

  const total = Number(stats.total_checks) || 0;
  if (total === 0) {
    statsResult.appendChild(el("p", "empty", "برای این روز هیچ بررسی‌ای ثبت نشده است؛ نموداری وجود ندارد."));
    return;
  }
  statsResult.appendChild(barRow("موفق", Number(stats.successful_checks) || 0, total, "bar-ok"));
  statsResult.appendChild(barRow("ناموفق", Number(stats.failed_checks) || 0, total, "bar-fail"));
}

statsForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideMessage(statsMessage);
  statsResult.replaceChildren();

  const urlId = statsUrl.value;
  const dateValue = statsDate.value;
  if (!urlId) {
    showMessage(statsMessage, "error", urls.length ? "یک آدرس انتخاب کنید." : "ابتدا یک آدرس ثبت کنید.");
    return;
  }
  const dateProblem = dateError(dateValue);
  if (dateProblem) {
    showMessage(statsMessage, "error", dateProblem);
    return;
  }

  setBusy(statsSubmit, true, "در حال دریافت...");
  statsResult.appendChild(el("p", "empty", "در حال دریافت آمار..."));
  try {
    const stats = await api(
      "GET",
      `/urls/${encodeURIComponent(urlId)}/statistics?date=${encodeURIComponent(dateValue)}`
    );
    renderStatistics(stats);
  } catch (error) {
    statsResult.replaceChildren();
    showMessage(statsMessage, "error", error.message);
  } finally {
    setBusy(statsSubmit, false, "دریافت آمار");
  }
});

statsUrl.addEventListener("change", () => {
  statsResult.replaceChildren();
  hideMessage(statsMessage);
});

/* ---------- Alerts ---------- */

function renderAlerts(alerts, urlId) {
  alertsResult.replaceChildren();
  if (!Array.isArray(alerts) || alerts.length === 0) {
    alertsResult.appendChild(el("p", "empty", "هیچ هشداری برای این آدرس ثبت نشده است."));
    return;
  }

  alertsResult.appendChild(
    el("p", "stats-title", `${alerts.length} هشدار برای آدرس ${ltr(`#${urlId}`)} (جدیدترین اول)`)
  );
  for (const alert of alerts) {
    const card = el("div", "alert-card");
    card.appendChild(el("div", "alert-title", `هشدار ${ltr(`#${alert.id}`)}`));
    const meta = el("div", "url-meta");
    meta.appendChild(metaItem("زمان ایجاد", fmtDate(alert.created_at), true));
    meta.appendChild(metaItem("تعداد خطاهای ثبت‌شده", alert.failure_count));
    meta.appendChild(metaItem("آستانه خطا در زمان هشدار", alert.failure_threshold));
    card.appendChild(meta);
    alertsResult.appendChild(card);
  }
}

alertsForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideMessage(alertsMessage);
  alertsResult.replaceChildren();

  const urlId = alertsUrl.value;
  if (!urlId) {
    showMessage(alertsMessage, "error", urls.length ? "یک آدرس انتخاب کنید." : "ابتدا یک آدرس ثبت کنید.");
    return;
  }

  setBusy(alertsSubmit, true, "در حال دریافت...");
  alertsResult.appendChild(el("p", "empty", "در حال دریافت هشدارها..."));
  try {
    const alerts = await api("GET", `/urls/${encodeURIComponent(urlId)}/alerts`);
    renderAlerts(alerts, urlId);
  } catch (error) {
    alertsResult.replaceChildren();
    showMessage(alertsMessage, "error", error.message);
  } finally {
    setBusy(alertsSubmit, false, "دریافت هشدارها");
  }
});

alertsUrl.addEventListener("change", () => {
  alertsResult.replaceChildren();
  hideMessage(alertsMessage);
});

/* ---------- Startup ---------- */

statsDate.value = todayUtc();
fillSelect(statsUrl, [], "آدرسی ثبت نشده است");
fillSelect(alertsUrl, [], "آدرسی ثبت نشده است");
if (state.token) {
  enterDashboard();
} else {
  showAuthView();
}
