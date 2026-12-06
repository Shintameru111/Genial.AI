# Change A Lot

**Salon Booking & Management System**

Change A Lot is a salon management application for customers and salon administrators. Customers can browse salon services, create appointments, manage their bookings, and print receipts. Administrators can manage the service catalog, opening hours, booking capacity, and inventory.

> **Project status:** Development / MVP. The GitHub Pages URL serves the public project landing page in `index.html`. The interactive Flask booking application is available for local testing but has not yet been deployed as a public booking service.

## What it can do

### For customers
- Create an account and sign in.
- Enter the app through a dedicated login screen with a cinematic Change A Lot logo reveal and “by RemuStudio” credit.
- Customer accounts are directed to their customer dashboard; administrator accounts are directed to the admin dashboard.
- Passwords are stored as secure one-way hashes using Werkzeug's password hashing utilities, never as plain text.
- Browse active salon services and their prices.
- Book one or multiple services in a single appointment.
- Choose an appointment date and time.
- Adjust the total appointment duration before confirming.
- See alternative time suggestions when a requested slot is unavailable.
- View booking details and booking history.
- Cancel a confirmed booking.
- Print or save a booking receipt as PDF.
- Download an `.ics` calendar event.

### For administrators
- View a dashboard overview with today's confirmed bookings, registered customers, active services, and low-stock items.
- View recent bookings.
- Add, edit, and activate/deactivate salon services.
- Set opening days, opening hours, and concurrent booking capacity.
- Manage inventory quantities and minimum-stock warnings.
- Export booking records to Excel.

## Public project page

The root `index.html` is the static project landing page served by GitHub Pages. The Flask application itself opens at a login-first screen (`/` redirects to `/login`) and routes each account to its role-based dashboard. GitHub Pages only serves static files; it cannot run Flask or connect to the SQLite database. The customer booking routes become publicly usable only after the Flask backend is deployed to a Python host with persistent database storage.

## Technology

- Python
- Flask
- SQLite
- HTML, CSS, and JavaScript
- openpyxl for Excel exports

## Run locally

Requirements: Python 3.10 or newer.

1. Clone this repository and open its folder.
2. Create and activate a virtual environment.
3. Install dependencies:

   ```bash
   pip install -r requirements.txt
   ```

4. Configure the first administrator account and a secret key.

   **PowerShell:**
   ```powershell
   $env:CHANGE_A_LOT_ADMIN_EMAIL="admin@example.com"
   $env:CHANGE_A_LOT_ADMIN_PASSWORD="use-a-long-unique-password"
   $env:CHANGE_A_LOT_SECRET="replace-with-a-long-random-secret"
   ```

   **macOS / Linux:**
   ```bash
   export CHANGE_A_LOT_ADMIN_EMAIL="admin@example.com"
   export CHANGE_A_LOT_ADMIN_PASSWORD="use-a-long-unique-password"
   export CHANGE_A_LOT_SECRET="replace-with-a-long-random-secret"
   ```

5. Start the web application:

   ```bash
   python -m app.web
   ```

6. Open [http://127.0.0.1:5000](http://127.0.0.1:5000).

The administrator account is created only when the configured email does not already exist. Set the administrator environment variables before the first launch.

## Existing database and terminal application

The web application is integrated with the original salon application's SQLite database at `data/genial.db`. It does not intentionally create a separate `change_a_lot.db` file or replace an existing service catalog.

- Back up `data/genial.db` before the first web launch on an existing installation because the application performs an in-place schema migration.
- The original terminal interface remains available with `python app/main.py`.
- The web and terminal interfaces share data when they run against the same database file.
- The GitHub Pages landing page is informational and does not accept or store bookings.
- A separately hosted online instance has its own database unless shared persistent storage is deliberately configured. Local and online data do not synchronize automatically.

## Current limitations

The following are not implemented yet:
- Google Calendar OAuth for the multi-user web application. The existing Google Calendar integration is a local/desktop flow.
- Online payments.
- Stylist/employee scheduling.
- Email or WhatsApp notifications.
- Password reset.
- Automatic inventory deduction based on services performed.

Inventory currently supports manual stock updates and low-stock warnings. Booking capacity is based on salon-wide and service-level limits, not individual stylist availability.

## Deployment

GitHub Pages cannot run this Python/Flask backend or host its SQLite database. To make the application available online, deploy it to a Python-capable host or VPS with persistent storage and a production WSGI server.

For production:
- Use HTTPS and set `CHANGE_A_LOT_COOKIE_SECURE=1`.
- Set a strong, private `CHANGE_A_LOT_SECRET`.
- Keep administrator credentials and secrets out of source control.
- Back up the database regularly.
- Do not use Flask's development server for public production traffic.

See **[README_SETUP.txt](README_SETUP.txt)** for the detailed setup and deployment notes.
