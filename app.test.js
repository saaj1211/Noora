const test = require("node:test");
const assert = require("node:assert/strict");
const {
  findAvailableRooms,
  hasOverlap,
  isBookedDate,
  nightsBetween,
  validateBooking
} = require("./app.js");

test("detects overlapping reservations", () => {
  assert.equal(hasOverlap("2026-01-10", "2026-01-15", "2026-01-14", "2026-01-20"), true);
});

test("allows back-to-back reservations", () => {
  assert.equal(hasOverlap("2026-01-15", "2026-01-20", "2026-01-10", "2026-01-15"), false);
});

test("calculates nights", () => {
  assert.equal(nightsBetween("2026-01-10", "2026-01-13"), 3);
});

test("treats check-in as booked and check-out as available", () => {
  const booking = { checkIn: "2026-01-10", checkOut: "2026-01-13" };
  assert.equal(isBookedDate("2026-01-10", booking), true);
  assert.equal(isBookedDate("2026-01-12", booking), true);
  assert.equal(isBookedDate("2026-01-13", booking), false);
});

test("finds rooms free for the entire requested stay", () => {
  const bookings = [{
    room: "Room 1",
    checkIn: "2026-01-10",
    checkOut: "2026-01-15"
  }];
  assert.deepEqual(
    findAvailableRooms("2026-01-12", "2026-01-16", bookings),
    ["Room 2", "Room 3"]
  );
  assert.deepEqual(
    findAvailableRooms("2026-01-15", "2026-01-18", bookings, ["Room 1"]),
    ["Room 1"]
  );
});

test("rejects invalid stay length", () => {
  const result = validateBooking({
    guestName: "Alex",
    room: "Room 1",
    checkIn: "2026-01-15",
    checkOut: "2026-01-15"
  }, []);
  assert.match(result, /Check-out/);
});

test("rejects a conflict for the same room", () => {
  const result = validateBooking({
    guestName: "Alex",
    room: "Room 2",
    checkIn: "2026-01-12",
    checkOut: "2026-01-16"
  }, [{
    guestName: "Sam",
    room: "Room 2",
    checkIn: "2026-01-10",
    checkOut: "2026-01-13"
  }]);
  assert.match(result, /Room 2 is already booked/);
});
