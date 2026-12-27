# Noora

A dependency-free browser app for managing bookings for three rooms and printing a confirmation voucher.

## Run

Start the app server:

```bash
npm run dev
```

Then visit `http://localhost:8000`. On first use, create a password of at least 12 characters. Use that password to open Noora on other devices.

Bookings are stored by the app server in `.noora-data/` and sync between devices using the same app link and password. Keep the Codespace running to use the link. A room cannot have overlapping reservations; back-to-back stays are allowed. Use the availability search to check a date range across all rooms or a specific room, then choose an available room to fill the booking form. The calendar can also be filtered by room and used to select booking dates. Check-in dates are occupied, while check-out dates are available for a new stay.

## Render hosting

The included `render.yaml` prepares a Render web service with a 1 GB persistent disk mounted at `/var/data`. The selected service plan is currently listed at $7/month, plus $0.25/month for the disk, before any applicable taxes or additional usage. Confirm the current price and billing details in Render before creating the service. No hosting service is created by this repository.

To deploy, create a Blueprint in your Render account from this repository and review the service and disk charges before confirming. Render generates `NOORA_SETUP_KEY`; retrieve it from the service environment settings and enter it on Noora's first-use setup screen along with a new app password. Keep the setup key private. It is only required for the initial password setup.

Render's persistent disk keeps bookings across restarts and deploys, but it is not a guarantee of lifetime availability. Keep independent backups of your booking data and maintain access to the Render account and billing method.