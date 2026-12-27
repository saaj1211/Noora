const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const { promisify } = require("node:util");

const ROOMS = ["Room 1", "Room 2", "Room 3"];
const SESSION_COOKIE = "noora_session";
const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000;
const PASSWORD_HASH_BYTES = 64;
const MAX_REQUEST_BYTES = 1024 * 1024;
const scrypt = promisify(crypto.scrypt);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(response, status, value, headers = {}) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow, noarchive",
    ...headers
  });
  response.end(JSON.stringify(value));
}

function parseCookies(header = "") {
  return Object.fromEntries(header.split(";").map((part) => {
    const separator = part.indexOf("=");
    if (separator < 0) return ["", ""];
    return [part.slice(0, separator).trim(), part.slice(separator + 1).trim()];
  }));
}

function hasSameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return true;
  try {
    const parsedOrigin = new URL(origin);
    const forwardedHosts = String(request.headers["x-forwarded-host"] || "")
      .split(",")
      .map((host) => host.trim())
      .filter(Boolean);
    const forwardedProtocol = String(request.headers["x-forwarded-proto"] || "")
      .split(",")[0]
      .trim();
    const codespaceHost = process.env.CODESPACE_NAME
      ? `${process.env.CODESPACE_NAME}-${process.env.PORT || 8000}.app.github.dev`
      : "";

    if (parsedOrigin.host === codespaceHost) return parsedOrigin.protocol === "https:";
    if (forwardedHosts.includes(parsedOrigin.host)) {
      return forwardedProtocol
        ? parsedOrigin.protocol === `${forwardedProtocol}:`
        : parsedOrigin.protocol === "https:";
    }

    return parsedOrigin.host === request.headers.host &&
      parsedOrigin.protocol === `${forwardedProtocol || "http"}:`;
  } catch {
    return false;
  }
}

async function readJson(request) {
  let body = "";
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > MAX_REQUEST_BYTES) throw new HttpError(413, "Request is too large.");
    body += chunk;
  }

  try {
    return JSON.parse(body);
  } catch {
    throw new HttpError(400, "Invalid JSON request.");
  }
}

function isIsoDate(value) {
  return typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`)) &&
    new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;
}

function validateBooking(booking) {
  if (!booking || typeof booking !== "object" || Array.isArray(booking)) {
    throw new HttpError(400, "Invalid booking.");
  }
  if (typeof booking.guestName !== "string" || !booking.guestName.trim()) {
    throw new HttpError(400, "Guest name is required.");
  }
  if (!ROOMS.includes(booking.room)) throw new HttpError(400, "Select a valid room.");
  if (!isIsoDate(booking.checkIn) || !isIsoDate(booking.checkOut) || booking.checkOut <= booking.checkIn) {
    throw new HttpError(400, "Check-out must be after check-in.");
  }
  if (typeof booking.confirmationNumber !== "string" || !booking.confirmationNumber.trim()) {
    throw new HttpError(400, "Booking confirmation is required.");
  }
  if (typeof booking.email !== "string" || typeof booking.phone !== "string") {
    throw new HttpError(400, "Invalid contact details.");
  }
  return booking;
}

function overlaps(first, second) {
  return first.checkIn < second.checkOut && first.checkOut > second.checkIn;
}

function createServer({ dataDir = path.join(__dirname, ".noora-data") } = {}) {
  const passwordFile = path.join(dataDir, "password.json");
  const bookingsFile = path.join(dataDir, "bookings.json");
  const sessions = new Map();
  const failedLogins = new Map();
  let passwordRecord = null;
  let credentialLoaded = false;
  let setupInProgress = false;
  let bookingsQueue = Promise.resolve();

  async function loadPasswordRecord() {
    if (credentialLoaded) return passwordRecord;
    try {
      passwordRecord = JSON.parse(await fs.readFile(passwordFile, "utf8"));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    credentialLoaded = true;
    return passwordRecord;
  }

  async function readBookings() {
    try {
      const bookings = JSON.parse(await fs.readFile(bookingsFile, "utf8"));
      if (!Array.isArray(bookings)) throw new Error("Stored bookings are not a list.");
      return bookings;
    } catch (error) {
      if (error.code === "ENOENT") return [];
      throw error;
    }
  }

  async function writeBookings(bookings) {
    await fs.mkdir(dataDir, { recursive: true, mode: 0o700 });
    const temporaryFile = `${bookingsFile}.tmp`;
    await fs.writeFile(temporaryFile, JSON.stringify(bookings, null, 2), { mode: 0o600 });
    await fs.rename(temporaryFile, bookingsFile);
  }

  function enqueueBookingWrite(operation) {
    const result = bookingsQueue.then(operation);
    bookingsQueue = result.catch(() => {});
    return result;
  }

  function currentSession(request) {
    const token = parseCookies(request.headers.cookie)[SESSION_COOKIE];
    const session = sessions.get(token);
    if (!session) return false;
    if (session.expiresAt <= Date.now()) {
      sessions.delete(token);
      return false;
    }
    return true;
  }

  function sessionCookie(request, token, maxAge) {
    const forwardedProtocol = String(request.headers["x-forwarded-proto"] || "")
      .split(",")[0]
      .trim();
    const secure = forwardedProtocol === "https" ? "; Secure" : "";
    return `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`;
  }

  function createSession(response, request) {
    const token = crypto.randomBytes(32).toString("hex");
    const expiresAt = Date.now() + SESSION_DURATION_MS;
    sessions.set(token, { expiresAt });
    response.setHeader("Set-Cookie", sessionCookie(
      request,
      token,
      Math.floor(SESSION_DURATION_MS / 1000)
    ));
  }

  async function handleApi(request, response, url) {
    if (url.pathname === "/api/auth/status" && request.method === "GET") {
      const record = await loadPasswordRecord();
      return sendJson(response, 200, {
        configured: Boolean(record),
        authenticated: Boolean(record) && currentSession(request)
      });
    }

    if (url.pathname === "/api/auth/setup" && request.method === "POST") {
      if (!hasSameOrigin(request)) throw new HttpError(403, "Request origin is not allowed.");
      const body = await readJson(request);
      if (typeof body.password !== "string" || body.password.length < 12 || body.password.length > 128) {
        throw new HttpError(400, "Use a password between 12 and 128 characters.");
      }
      if (setupInProgress || await loadPasswordRecord()) {
        throw new HttpError(409, "Noora is already set up. Sign in instead.");
      }

      setupInProgress = true;
      try {
        const salt = crypto.randomBytes(16).toString("hex");
        const hash = await scrypt(body.password, salt, PASSWORD_HASH_BYTES);
        await fs.mkdir(dataDir, { recursive: true, mode: 0o700 });
        const temporaryFile = `${passwordFile}.tmp`;
        await fs.writeFile(temporaryFile, JSON.stringify({ salt, hash: hash.toString("hex") }), {
          mode: 0o600
        });
        await fs.rename(temporaryFile, passwordFile);
        passwordRecord = { salt, hash: hash.toString("hex") };
        credentialLoaded = true;
      } finally {
        setupInProgress = false;
      }

      createSession(response, request);
      return sendJson(response, 200, { authenticated: true });
    }

    if (url.pathname === "/api/auth/login" && request.method === "POST") {
      if (!hasSameOrigin(request)) throw new HttpError(403, "Request origin is not allowed.");
      const client = request.socket.remoteAddress || "unknown";
      const attempts = failedLogins.get(client) || { count: 0, resetAt: Date.now() + 15 * 60 * 1000 };
      if (attempts.resetAt <= Date.now()) {
        attempts.count = 0;
        attempts.resetAt = Date.now() + 15 * 60 * 1000;
      }
      if (attempts.count >= 10) throw new HttpError(429, "Too many sign-in attempts. Try again later.");

      const body = await readJson(request);
      const record = await loadPasswordRecord();
      if (!record) throw new HttpError(409, "Set up a password before signing in.");
      const password = typeof body.password === "string" ? body.password : "";
      if (password.length > 128) throw new HttpError(400, "Password is too long.");
      const suppliedHash = await scrypt(password, record.salt, PASSWORD_HASH_BYTES);
      const expectedHash = Buffer.from(record.hash, "hex");
      const valid = expectedHash.length === suppliedHash.length &&
        crypto.timingSafeEqual(expectedHash, suppliedHash);
      if (!valid) {
        attempts.count += 1;
        failedLogins.set(client, attempts);
        throw new HttpError(401, "Password is incorrect.");
      }

      failedLogins.delete(client);
      createSession(response, request);
      return sendJson(response, 200, { authenticated: true });
    }

    if (url.pathname === "/api/auth/logout" && request.method === "POST") {
      if (!hasSameOrigin(request)) throw new HttpError(403, "Request origin is not allowed.");
      const token = parseCookies(request.headers.cookie)[SESSION_COOKIE];
      sessions.delete(token);
      response.setHeader("Set-Cookie", sessionCookie(request, "", 0));
      return sendJson(response, 200, { authenticated: false });
    }

    if (url.pathname.startsWith("/api/bookings")) {
      if (!currentSession(request)) throw new HttpError(401, "Sign in to access bookings.");
      if (!hasSameOrigin(request)) throw new HttpError(403, "Request origin is not allowed.");

      if (url.pathname === "/api/bookings" && request.method === "GET") {
        return sendJson(response, 200, { bookings: await readBookings() });
      }

      if (url.pathname === "/api/bookings" && request.method === "POST") {
        const booking = validateBooking(await readJson(request));
        const bookings = await enqueueBookingWrite(async () => {
          const current = await readBookings();
          const matchingConfirmation = current.find(
            (existing) => existing.confirmationNumber === booking.confirmationNumber
          );
          if (matchingConfirmation) return current;
          if (current.some((existing) =>
            existing.room === booking.room && overlaps(booking, existing)
          )) {
            throw new HttpError(409, "This room is already booked for those dates.");
          }
          const next = [...current, booking];
          await writeBookings(next);
          return next;
        });
        return sendJson(response, 200, { bookings });
      }

      const deleteMatch = url.pathname.match(/^\/api\/bookings\/([^/]+)$/);
      if (deleteMatch && request.method === "DELETE") {
        const confirmationNumber = decodeURIComponent(deleteMatch[1]);
        const bookings = await enqueueBookingWrite(async () => {
          const current = await readBookings();
          const next = current.filter((booking) =>
            booking.confirmationNumber !== confirmationNumber
          );
          if (next.length !== current.length) await writeBookings(next);
          return next;
        });
        return sendJson(response, 200, { bookings });
      }

      throw new HttpError(405, "Method not allowed.");
    }

    return sendJson(response, 404, { error: "Not found." });
  }

  async function handle(request, response) {
    try {
      const url = new URL(request.url, "http://localhost");
      if (url.pathname.startsWith("/api/")) {
        await handleApi(request, response, url);
        return;
      }

      if (request.method !== "GET" && request.method !== "HEAD") {
        throw new HttpError(405, "Method not allowed.");
      }
      const fileName = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      if (!["index.html", "app.js", "styles.css"].includes(fileName)) {
        throw new HttpError(404, "Not found.");
      }
      const contents = await fs.readFile(path.join(__dirname, fileName));
      const contentType = fileName.endsWith(".html")
        ? "text/html; charset=utf-8"
        : fileName.endsWith(".js")
          ? "text/javascript; charset=utf-8"
          : "text/css; charset=utf-8";
      response.writeHead(200, {
        "Content-Type": contentType,
        "Cache-Control": "no-store",
        "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        "X-Robots-Tag": "noindex, nofollow, noarchive"
      });
      response.end(request.method === "HEAD" ? undefined : contents);
    } catch (error) {
      if (response.headersSent) {
        response.destroy();
        return;
      }
      const status = error instanceof HttpError ? error.status : 500;
      if (status === 500) console.error("Noora server error:", error.message);
      sendJson(response, status, {
        error: status === 500 ? "The server could not complete the request." : error.message
      });
    }
  }

  return http.createServer((request, response) => {
    void handle(request, response);
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT || 8000);
  const server = createServer();
  server.listen(port, "0.0.0.0", () => {
    console.log(`Noora server listening on port ${port}`);
  });
  server.on("error", (error) => {
    console.error("Noora server failed to start:", error.message);
    process.exitCode = 1;
  });
}

module.exports = { createServer };
