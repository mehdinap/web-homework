"use strict";

// GitHub Pages demo API.
// The main homework flow calls the mock server (Prism) at API_BASE.
// Static GitHub Pages cannot run that server, so this file emulates the
// same OpenAPI contract in the browser using localStorage. It is only
// loaded as window.demoApi on *.github.io and is never used on localhost.

(function () {
  const STORAGE_KEY = "httpMonitorDemoData";

  function readDb() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const data = JSON.parse(raw);
        if (data && typeof data === "object") {
          data.users = data.users || [];
          data.tokens = data.tokens || {};
          data.urls = data.urls || [];
          data.nextUserId = data.nextUserId || 1;
          data.nextUrlId = data.nextUrlId || 1;
          return data;
        }
      }
    } catch (error) {
      // Ignore corrupted or unavailable storage and start fresh.
    }
    return { nextUserId: 1, nextUrlId: 1, users: [], tokens: {}, urls: [] };
  }

  function writeDb(db) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    } catch (error) {
      // Storage full or blocked; demo state will not persist across reloads.
    }
  }

  const json = (status, data) => ({ status, data });
  const invalid = () => json(400, { code: "invalid_request", message: "Invalid request" });
  const unauthorized = () =>
    json(401, { code: "unauthorized", message: "Authentication required or invalid credentials" });
  const notFound = () => json(404, { code: "not_found", message: "URL not found" });

  const isInt = (value) => Number.isInteger(value);
  const validUsername = (value) =>
    typeof value === "string" && value.length >= 3 && value.length <= 32 && /^[a-zA-Z0-9_]+$/.test(value);
  const validPassword = (value) =>
    typeof value === "string" && value.length >= 8 && value.length <= 64;
  const validUrl = (value) => {
    if (typeof value !== "string" || value.length > 2048 || !/^https?:\/\//.test(value)) return false;
    try {
      const parsed = new URL(value);
      return (parsed.protocol === "http:" || parsed.protocol === "https:") && Boolean(parsed.hostname);
    } catch (error) {
      return false;
    }
  };
  const validDate = (value) =>
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

  function publicUrl(row) {
    const copy = { ...row };
    delete copy.userId;
    return copy;
  }

  function currentUser(db, token) {
    if (!token) return null;
    const username = db.tokens[token];
    if (!username) return null;
    return db.users.find((user) => user.username === username) || null;
  }

  function handle(method, path, body, token) {
    const db = readDb();
    const [pathname, queryString = ""] = path.split("?");
    const query = new URLSearchParams(queryString);
    const segments = pathname.split("/").filter(Boolean).map(decodeURIComponent);

    if (method === "POST" && pathname === "/users") {
      if (!body || typeof body !== "object" || !validUsername(body.username) || !validPassword(body.password)) {
        return invalid();
      }
      if (db.users.some((user) => user.username === body.username)) {
        return json(409, { code: "conflict", message: "Username already exists" });
      }
      const user = { id: db.nextUserId++, username: body.username, password: body.password };
      db.users.push(user);
      writeDb(db);
      return json(201, { id: user.id, username: user.username });
    }

    if (method === "POST" && pathname === "/login") {
      if (!body || typeof body !== "object" || typeof body.username !== "string" || typeof body.password !== "string") {
        return invalid();
      }
      const user = db.users.find(
        (item) => item.username === body.username && item.password === body.password
      );
      if (!user) return unauthorized();
      const accessToken = `demo-${user.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      db.tokens[accessToken] = user.username;
      writeDb(db);
      return json(200, { access_token: accessToken, token_type: "Bearer", expires_in: 3600 });
    }

    const user = currentUser(db, token);
    if (!user) return unauthorized();

    if (method === "GET" && pathname === "/urls") {
      const rows = db.urls
        .filter((row) => row.userId === user.id)
        .sort((a, b) => a.id - b.id)
        .map(publicUrl);
      return json(200, rows);
    }

    if (method === "POST" && pathname === "/urls") {
      if (
        !body ||
        typeof body !== "object" ||
        !validUrl(body.url) ||
        !isInt(body.interval_seconds) ||
        body.interval_seconds < 30 ||
        body.interval_seconds > 300 ||
        !isInt(body.failure_threshold) ||
        body.failure_threshold < 0 ||
        body.failure_threshold > 100
      ) {
        return invalid();
      }
      if (db.urls.filter((row) => row.userId === user.id).length >= 20) {
        return json(409, { code: "url_limit_reached", message: "At most 20 URLs per user" });
      }
      const row = {
        id: db.nextUrlId++,
        userId: user.id,
        url: body.url,
        interval_seconds: body.interval_seconds,
        failure_threshold: body.failure_threshold,
        status: "pending",
        last_checked_at: null,
        last_status_code: null,
        consecutive_failures: 0,
        created_at: new Date().toISOString(),
      };
      db.urls.push(row);
      writeDb(db);
      return json(201, publicUrl(row));
    }

    if (segments[0] === "urls" && segments.length >= 2) {
      const id = Number(segments[1]);
      const owned = Number.isInteger(id)
        ? db.urls.find((row) => row.userId === user.id && row.id === id)
        : null;

      if (method === "PATCH" && segments.length === 2) {
        if (!owned) return notFound();
        if (!body || typeof body !== "object" || Array.isArray(body)) return invalid();
        const keys = Object.keys(body);
        if (
          keys.length === 0 ||
          keys.some((key) => key !== "interval_seconds" && key !== "failure_threshold")
        ) {
          return invalid();
        }
        if (
          "interval_seconds" in body &&
          (!isInt(body.interval_seconds) || body.interval_seconds < 30 || body.interval_seconds > 300)
        ) {
          return invalid();
        }
        if (
          "failure_threshold" in body &&
          (!isInt(body.failure_threshold) || body.failure_threshold < 0 || body.failure_threshold > 100)
        ) {
          return invalid();
        }
        if ("interval_seconds" in body) owned.interval_seconds = body.interval_seconds;
        if ("failure_threshold" in body) owned.failure_threshold = body.failure_threshold;
        writeDb(db);
        return json(200, publicUrl(owned));
      }

      if (method === "GET" && segments.length === 3 && segments[2] === "statistics") {
        if (!owned) return notFound();
        const date = query.get("date");
        if (!date || !validDate(date)) return invalid();
        return json(200, {
          url_id: owned.id,
          date,
          total_checks: 100,
          successful_checks: 96,
          failed_checks: 4,
        });
      }

      if (method === "GET" && segments.length === 3 && segments[2] === "alerts") {
        if (!owned) return notFound();
        return json(200, [
          {
            id: 1,
            url_id: owned.id,
            failure_count: 4,
            failure_threshold: owned.failure_threshold,
            created_at: owned.created_at,
          },
        ]);
      }
    }

    return json(404, { code: "not_found", message: "Not found" });
  }

  function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  if (location.hostname.endsWith(".github.io")) {
    window.demoApi = async function (method, path, body, token) {
      await delay(120);
      return handle(method, path, body, token);
    };
  }
})();
