(function () {
  const ROOMS = ["Room 1", "Room 2", "Room 3"];
  const STORAGE_KEY = "noora-bookings";

  function parseDate(value) {
    return new Date(`${value}T00:00:00`);
  }

  function hasOverlap(checkIn, checkOut, existingCheckIn, existingCheckOut) {
    const start = parseDate(checkIn);
    const end = parseDate(checkOut);
    const existingStart = parseDate(existingCheckIn);
    const existingEnd = parseDate(existingCheckOut);
    return start < existingEnd && end > existingStart;
  }

  function nightsBetween(checkIn, checkOut) {
    const milliseconds = parseDate(checkOut) - parseDate(checkIn);
    return Math.round(milliseconds / 86400000);
  }

  function isBookedDate(date, booking) {
    return date >= booking.checkIn && date < booking.checkOut;
  }

  function findAvailableRooms(checkIn, checkOut, bookings, rooms = ROOMS) {
    return rooms.filter((room) => !bookings.some((booking) =>
      booking.room === room &&
      hasOverlap(checkIn, checkOut, booking.checkIn, booking.checkOut)
    ));
  }

  function toDateKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function validateBooking(booking, bookings) {
    if (!booking.guestName.trim()) return "Guest name is required.";
    if (!ROOMS.includes(booking.room)) return "Select a valid room.";
    if (!booking.checkIn || !booking.checkOut) return "Check-in and check-out dates are required.";

    const nights = nightsBetween(booking.checkIn, booking.checkOut);
    if (!Number.isFinite(nights) || nights < 1) {
      return "Check-out must be after check-in.";
    }

    const conflict = bookings.find((existing) =>
      existing.room === booking.room &&
      hasOverlap(
        booking.checkIn,
        booking.checkOut,
        existing.checkIn,
        existing.checkOut
      )
    );

    if (conflict) {
      return `${booking.room} is already booked from ${formatDate(conflict.checkIn)} to ${formatDate(conflict.checkOut)}.`;
    }

    return "";
  }

  function formatDate(value) {
    return parseDate(value).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric"
    });
  }

  function createConfirmationNumber() {
    const random = Math.floor(100000 + Math.random() * 900000);
    return `NR-${random}`;
  }

  function loadBookings() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
    } catch {
      return [];
    }
  }

  function saveBookings(bookings) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(bookings));
  }

  function escapeHtml(value) {
    const element = document.createElement("div");
    element.textContent = value;
    return element.innerHTML;
  }

  function setMinimumDates() {
    const localToday = toDateKey(new Date());
    [
      "#check-in",
      "#check-out",
      "#availability-check-in",
      "#availability-check-out"
    ].forEach((selector) => {
      document.querySelector(selector).min = localToday;
    });
  }

  function init() {
    if (typeof document === "undefined") return;

    const form = document.querySelector("#booking-form");
    const roomList = document.querySelector("#room-list");
    const bookingsList = document.querySelector("#bookings-list");
    const printButton = document.querySelector("#print-voucher");
    const checkIn = document.querySelector("#check-in");
    const checkOut = document.querySelector("#check-out");
    const availabilitySearchForm = document.querySelector("#availability-search-form");
    const availabilityCheckIn = document.querySelector("#availability-check-in");
    const availabilityCheckOut = document.querySelector("#availability-check-out");
    const availabilityRoom = document.querySelector("#availability-room");
    const availabilitySearchResults = document.querySelector("#availability-search-results");
    const roomSelect = document.querySelector("#room");
    const calendarRoom = document.querySelector("#calendar-room");
    const calendarGrid = document.querySelector("#calendar-grid");
    const calendarMonthLabel = document.querySelector("#calendar-month");
    const calendarHint = document.querySelector("#calendar-hint");
    const error = document.querySelector("#form-error");
    let bookings = loadBookings();
    let latestBooking = null;
    let calendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    let calendarSelection = { checkIn: "", checkOut: "" };

    setMinimumDates();

    availabilityCheckIn.addEventListener("change", () => {
      availabilityCheckOut.min = availabilityCheckIn.value || toDateKey(new Date());
      availabilitySearchResults.hidden = true;
    });

    availabilityCheckOut.addEventListener("change", () => {
      availabilitySearchResults.hidden = true;
    });

    availabilityRoom.addEventListener("change", () => {
      availabilitySearchResults.hidden = true;
    });

    availabilitySearchForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const searchStart = availabilityCheckIn.value;
      const searchEnd = availabilityCheckOut.value;

      if (searchEnd <= searchStart) {
        availabilitySearchResults.className = "availability-search-results search-error";
        availabilitySearchResults.textContent = "Check-out must be after check-in.";
        availabilitySearchResults.hidden = false;
        return;
      }

      const roomsToCheck = availabilityRoom.value === "all"
        ? ROOMS
        : [availabilityRoom.value];
      const availableRooms = findAvailableRooms(searchStart, searchEnd, bookings, roomsToCheck);
      availabilitySearchResults.className = "availability-search-results";
      availabilitySearchResults.innerHTML = `
        <p class="search-summary">
          ${availableRooms.length} of ${roomsToCheck.length} room${roomsToCheck.length === 1 ? "" : "s"}
          available for ${formatDate(searchStart)} to ${formatDate(searchEnd)}.
        </p>
        <div class="search-room-results">
          ${roomsToCheck.map((room) => availableRooms.includes(room)
            ? `<div class="search-room-result">
                <div><strong>${room}</strong><span>Available for these dates</span></div>
                <button class="select-room-button" type="button" data-book-room="${room}"
                  data-check-in="${searchStart}" data-check-out="${searchEnd}">Choose room</button>
              </div>`
            : `<div class="search-room-result is-unavailable">
                <div><strong>${room}</strong><span>Booked for these dates</span></div>
                <span class="status status-booked">Unavailable</span>
              </div>`
          ).join("")}
        </div>
      `;
      availabilitySearchResults.hidden = false;
    });

    availabilitySearchResults.addEventListener("click", (event) => {
      const button = event.target.closest("[data-book-room]");
      if (!button) return;

      const room = button.dataset.bookRoom;
      const selectedCheckIn = button.dataset.checkIn;
      const selectedCheckOut = button.dataset.checkOut;
      if (!ROOMS.includes(room)) return;

      roomSelect.value = room;
      checkIn.value = selectedCheckIn;
      checkOut.value = selectedCheckOut;
      checkOut.min = selectedCheckIn;
      calendarRoom.value = room;
      calendarSelection = { checkIn: selectedCheckIn, checkOut: selectedCheckOut };
      const selectedMonth = parseDate(selectedCheckIn);
      calendarMonth = new Date(selectedMonth.getFullYear(), selectedMonth.getMonth(), 1);
      error.textContent = "";
      calendarHint.textContent = `${room} selected: ${formatDate(selectedCheckIn)} to ${formatDate(selectedCheckOut)}.`;
      renderCalendar();
      form.scrollIntoView({ behavior: "smooth", block: "start" });
      document.querySelector("#guest-name").focus({ preventScroll: true });
    });

    function renderCalendar() {
      const year = calendarMonth.getFullYear();
      const month = calendarMonth.getMonth();
      const firstWeekday = new Date(year, month, 1).getDay();
      const daysInMonth = new Date(year, month + 1, 0).getDate();
      const selectedRoom = calendarRoom.value;
      const today = toDateKey(new Date());
      const monthName = calendarMonth.toLocaleDateString(undefined, {
        month: "long",
        year: "numeric"
      });

      calendarMonthLabel.textContent = monthName;
      const headers = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
        .map((day) => `<span class="calendar-weekday">${day}</span>`)
        .join("");
      const blanks = Array.from({ length: firstWeekday }, () =>
        '<span class="calendar-blank" aria-hidden="true"></span>'
      ).join("");
      const days = Array.from({ length: daysInMonth }, (_, index) => {
        const date = new Date(year, month, index + 1);
        const dateKey = toDateKey(date);
        const dayBookings = bookings.filter((booking) =>
          (selectedRoom === "all" || booking.room === selectedRoom) &&
          isBookedDate(dateKey, booking)
        );
        const isPast = dateKey < today;
        const isBooked = dayBookings.length > 0;
        const checkoutRoom = selectedRoom === "all" ? roomSelect.value : selectedRoom;
        const choosingCheckout = Boolean(
          calendarSelection.checkIn &&
          !calendarSelection.checkOut &&
          dateKey > calendarSelection.checkIn &&
          ROOMS.includes(checkoutRoom)
        );
        const checkoutConflict = choosingCheckout && bookings.some((booking) =>
          booking.room === checkoutRoom &&
          hasOverlap(calendarSelection.checkIn, dateKey, booking.checkIn, booking.checkOut)
        );
        const isSelected = dateKey === calendarSelection.checkIn ||
          dateKey === calendarSelection.checkOut ||
          (calendarSelection.checkOut &&
            dateKey > calendarSelection.checkIn &&
            dateKey < calendarSelection.checkOut);
        const isFullyBooked = selectedRoom === "all"
          ? dayBookings.length === ROOMS.length
          : isBooked;
        const disabled = isPast ||
          (choosingCheckout ? checkoutConflict : isFullyBooked);
        const stateLabel = selectedRoom === "all"
          ? (dayBookings.length === ROOMS.length
            ? "Fully booked"
            : dayBookings.length
              ? `${dayBookings.length} room${dayBookings.length === 1 ? "" : "s"} booked`
              : "Available")
          : (isBooked ? "Booked" : "Available");
        const accessibleState = choosingCheckout && !checkoutConflict
          ? `${stateLabel}; available as check-out`
          : stateLabel;
        const classes = [
          "calendar-day",
          isBooked ? "is-booked" : "is-available",
          isPast ? "is-past" : "",
          dateKey === today ? "is-today" : "",
          isSelected ? "is-selected" : ""
        ].filter(Boolean).join(" ");

        return `
          <button class="${classes}" type="button"
            data-date="${dateKey}" aria-label="${formatDate(dateKey)}: ${accessibleState}"
            aria-pressed="${Boolean(isSelected)}" ${disabled ? "disabled" : ""}>
            <span class="day-number">${date.getDate()}</span>
            <span class="day-status">${stateLabel}</span>
          </button>
        `;
      }).join("");

      calendarGrid.innerHTML = headers + blanks + days;
    }

    function render() {
      roomList.innerHTML = ROOMS.map((room) => `
        <div class="room-item">
          <div>
            <strong>${escapeHtml(room)}</strong>
            <span>${bookings.filter((booking) => booking.room === room).length} confirmed booking(s)</span>
          </div>
          <span class="status ${bookings.some((booking) => isBookedDate(toDateKey(new Date()), booking) && booking.room === room) ? "status-booked" : ""}">
            ${bookings.some((booking) => isBookedDate(toDateKey(new Date()), booking) && booking.room === room) ? "Occupied today" : "Available today"}
          </span>
        </div>
      `).join("");

      renderCalendar();

      if (!bookings.length) {
        bookingsList.innerHTML = '<p class="empty-state">No bookings yet.</p>';
        return;
      }

      bookingsList.innerHTML = [...bookings]
        .sort((a, b) => a.checkIn.localeCompare(b.checkIn))
        .map((booking) => `
          <div class="booking-item">
            <div>
              <strong>${escapeHtml(booking.guestName)} - ${escapeHtml(booking.room)}</strong>
              <span>${formatDate(booking.checkIn)} to ${formatDate(booking.checkOut)} - ${escapeHtml(booking.confirmationNumber)}</span>
            </div>
            <button class="cancel-button" type="button" data-confirmation="${escapeHtml(booking.confirmationNumber)}">Cancel</button>
          </div>
        `).join("");
    }

    function showVoucher(booking) {
      latestBooking = booking;
      document.querySelector("#voucher").hidden = false;
      document.querySelector("#voucher-number").textContent = booking.confirmationNumber;
      document.querySelector("#voucher-guest").textContent = booking.guestName;
      document.querySelector("#voucher-room").textContent = booking.room;
      document.querySelector("#voucher-check-in").textContent = formatDate(booking.checkIn);
      document.querySelector("#voucher-check-out").textContent = formatDate(booking.checkOut);
      document.querySelector("#voucher-nights").textContent = nightsBetween(booking.checkIn, booking.checkOut);
      document.querySelector("#voucher-contact").textContent =
        [booking.email, booking.phone].filter(Boolean).join(" / ") || "Not provided";
      printButton.disabled = false;
    }

    checkIn.addEventListener("change", () => {
      checkOut.min = checkIn.value || toDateKey(new Date());
      calendarSelection = { checkIn: checkIn.value, checkOut: checkOut.value };
      renderCalendar();
    });

    checkOut.addEventListener("change", () => {
      calendarSelection = { checkIn: checkIn.value, checkOut: checkOut.value };
      renderCalendar();
    });

    roomSelect.addEventListener("change", () => {
      if (roomSelect.value) calendarRoom.value = roomSelect.value;
      calendarSelection = { checkIn: checkIn.value, checkOut: checkOut.value };
      renderCalendar();
      calendarHint.textContent = roomSelect.value
        ? `Choose available dates for ${roomSelect.value}.`
        : "Select a room, then choose a check-in and check-out date.";
    });

    calendarRoom.addEventListener("change", () => {
      if (calendarRoom.value !== "all") roomSelect.value = calendarRoom.value;
      calendarSelection = { checkIn: checkIn.value, checkOut: checkOut.value };
      renderCalendar();
      calendarHint.textContent = calendarRoom.value === "all"
        ? "Choose a room in the booking form to select dates from this view."
        : `Choose available dates for ${calendarRoom.value}.`;
    });

    calendarGrid.addEventListener("click", (event) => {
      const dayButton = event.target.closest("[data-date]");
      if (!dayButton || dayButton.disabled) return;

      const selectedRoom = calendarRoom.value === "all"
        ? roomSelect.value
        : calendarRoom.value;
      if (!ROOMS.includes(selectedRoom)) {
        calendarHint.textContent = "Select a room in the booking form before choosing dates.";
        roomSelect.focus();
        return;
      }
      roomSelect.value = selectedRoom;

      const date = dayButton.dataset.date;
      const isStartingNewSelection = !calendarSelection.checkIn ||
        calendarSelection.checkOut ||
        date <= calendarSelection.checkIn;
      const dayConflict = bookings.find((booking) =>
        booking.room === selectedRoom && isBookedDate(date, booking)
      );
      if (isStartingNewSelection && dayConflict) {
        calendarHint.textContent = `${selectedRoom} is already booked on ${formatDate(date)}. Choose another check-in date.`;
        return;
      }

      if (!calendarSelection.checkIn || calendarSelection.checkOut || date <= calendarSelection.checkIn) {
        calendarSelection = { checkIn: date, checkOut: "" };
        checkIn.value = date;
        checkOut.value = "";
        checkOut.min = date;
        error.textContent = "";
        calendarHint.textContent = `Check-in selected: ${formatDate(date)}. Now choose your check-out date.`;
        renderCalendar();
        return;
      }

      const conflict = bookings.find((booking) =>
        booking.room === selectedRoom &&
        hasOverlap(calendarSelection.checkIn, date, booking.checkIn, booking.checkOut)
      );
      if (conflict) {
        calendarHint.textContent = `Those dates overlap a booking in ${selectedRoom}. Choose another check-out date.`;
        return;
      }

      calendarSelection.checkOut = date;
      checkOut.value = date;
      error.textContent = "";
      calendarHint.textContent = `${selectedRoom} selected: ${formatDate(calendarSelection.checkIn)} to ${formatDate(date)}.`;
      renderCalendar();
    });

    document.querySelector("#previous-month").addEventListener("click", () => {
      calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1);
      renderCalendar();
    });

    document.querySelector("#next-month").addEventListener("click", () => {
      calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1);
      renderCalendar();
    });

    document.querySelector("#current-month").addEventListener("click", () => {
      calendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
      renderCalendar();
    });

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(form);
      const booking = {
        guestName: String(data.get("guestName")).trim(),
        room: String(data.get("room")),
        checkIn: String(data.get("checkIn")),
        checkOut: String(data.get("checkOut")),
        email: String(data.get("email")).trim(),
        phone: String(data.get("phone")).trim(),
        confirmationNumber: createConfirmationNumber()
      };

      const message = validateBooking(booking, bookings);
      error.textContent = message;
      if (message) return;

      bookings.push(booking);
      saveBookings(bookings);
      availabilitySearchResults.hidden = true;
      form.reset();
      calendarSelection = { checkIn: "", checkOut: "" };
      calendarHint.textContent = "Select a room, then choose a check-in and check-out date.";
      setMinimumDates();
      render();
      showVoucher(booking);
      document.querySelector("#voucher").scrollIntoView({ behavior: "smooth" });
    });

    bookingsList.addEventListener("click", (event) => {
      const button = event.target.closest("[data-confirmation]");
      if (!button) return;
      bookings = bookings.filter(
        (booking) => booking.confirmationNumber !== button.dataset.confirmation
      );
      saveBookings(bookings);
      availabilitySearchResults.hidden = true;
      if (latestBooking?.confirmationNumber === button.dataset.confirmation) {
        document.querySelector("#voucher").hidden = true;
        printButton.disabled = true;
        latestBooking = null;
      }
      render();
    });

    printButton.addEventListener("click", () => window.print());
    render();
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      findAvailableRooms,
      hasOverlap,
      isBookedDate,
      nightsBetween,
      validateBooking,
      formatDate
    };
  }

  if (typeof document !== "undefined") {
    document.addEventListener("DOMContentLoaded", init);
  }
})();
