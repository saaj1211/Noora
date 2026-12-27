const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { createServer } = require("./server.js");

async function startServer(t) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "noora-server-test-"));
  const server = createServer({ dataDir });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();

  t.after(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  return { baseUrl: `http://127.0.0.1:${address.port}`, dataDir };
}

async function postJson(url, body, cookie, additionalHeaders = {}) {
  return fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { Cookie: cookie } : {}),
      ...additionalHeaders
    },
    body: JSON.stringify(body)
  });
}

test("bookings are inaccessible until password setup and sign-in", async (t) => {
  const { baseUrl, dataDir } = await startServer(t);
  const denied = await fetch(`${baseUrl}/api/bookings`);
  assert.equal(denied.status, 401);

  const password = "my-private-test-password";
  const rejectedOrigin = await postJson(`${baseUrl}/api/auth/setup`, { password }, undefined, {
    Origin: "https://attacker.example",
    "X-Forwarded-Host": "noora-8000.app.github.dev",
    "X-Forwarded-Proto": "https"
  });
  assert.equal(rejectedOrigin.status, 403);

  const forwardedHost = "noora-8000.app.github.dev";
  const setup = await postJson(`${baseUrl}/api/auth/setup`, { password }, undefined, {
    Origin: `https://${forwardedHost}`,
    "X-Forwarded-Host": forwardedHost,
    "X-Forwarded-Proto": "https"
  });
  assert.equal(setup.status, 200);
  const passwordFile = await fs.readFile(path.join(dataDir, "password.json"), "utf8");
  assert.equal(passwordFile.includes(password), false);
  const cookie = setup.headers.get("set-cookie").split(";")[0];

  const bookings = await fetch(`${baseUrl}/api/bookings`, {
    headers: { Cookie: cookie }
  });
  assert.deepEqual(await bookings.json(), { bookings: [] });
});

test("server stores bookings, prevents conflicts, and allows back-to-back stays", async (t) => {
  const { baseUrl } = await startServer(t);
  const setup = await postJson(`${baseUrl}/api/auth/setup`, {
    password: "my-private-test-password"
  });
  const cookie = setup.headers.get("set-cookie").split(";")[0];
  const booking = {
    guestName: "Alex",
    room: "Room 1",
    checkIn: "2027-01-10",
    checkOut: "2027-01-15",
    email: "",
    phone: "",
    confirmationNumber: "NR-123456"
  };

  const created = await postJson(`${baseUrl}/api/bookings`, booking, cookie);
  assert.equal(created.status, 200);
  assert.equal((await created.json()).bookings.length, 1);

  const conflict = await postJson(`${baseUrl}/api/bookings`, {
    ...booking,
    checkIn: "2027-01-14",
    checkOut: "2027-01-17",
    confirmationNumber: "NR-234567"
  }, cookie);
  assert.equal(conflict.status, 409);

  const adjacent = await postJson(`${baseUrl}/api/bookings`, {
    ...booking,
    checkIn: "2027-01-15",
    checkOut: "2027-01-18",
    confirmationNumber: "NR-345678"
  }, cookie);
  assert.equal(adjacent.status, 200);
  assert.equal((await adjacent.json()).bookings.length, 2);

  const failedLogin = await postJson(`${baseUrl}/api/auth/login`, { password: "wrong-password" });
  assert.equal(failedLogin.status, 401);
  const secondDeviceLogin = await postJson(`${baseUrl}/api/auth/login`, {
    password: "my-private-test-password"
  });
  assert.equal(secondDeviceLogin.status, 200);
  const secondDeviceCookie = secondDeviceLogin.headers.get("set-cookie").split(";")[0];
  const syncedBookings = await fetch(`${baseUrl}/api/bookings`, {
    headers: { Cookie: secondDeviceCookie }
  });
  assert.equal((await syncedBookings.json()).bookings.length, 2);
});
