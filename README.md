# Noora

A dependency-free browser app for managing bookings for three rooms and printing a confirmation voucher.

## Run

Start the app server:

```bash
npm run dev
```

Then visit `http://localhost:8000`. On first use, create a password of at least 12 characters. Use that password to open Noora on other devices.

Bookings are stored by the app server in `.noora-data/` and sync between devices using the same app link and password. Keep the Codespace running to use the link. A room cannot have overlapping reservations; back-to-back stays are allowed. Use the availability search to check a date range across all rooms or a specific room, then choose an available room to fill the booking form. The calendar can also be filtered by room and used to select booking dates. Check-in dates are occupied, while check-out dates are available for a new stay.