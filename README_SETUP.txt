CHANGE A LOT — SALON BOOKING WEB MVP

This repository contains the original Python CLI prototype and a new Flask web application.
The web application can run locally or on a Python host with persistent disk storage.

QUICK START
1. Use Python 3.10+.
2. Create and activate a virtual environment.
3. Install dependencies:
   pip install -r requirements.txt
4. Set an admin account before the first launch (PowerShell):
   $env:CHANGE_A_LOT_ADMIN_EMAIL="admin@example.com"
   $env:CHANGE_A_LOT_ADMIN_PASSWORD="use-a-long-unique-password"
   $env:CHANGE_A_LOT_SECRET="replace-with-a-long-random-secret"
5. Start the web app:
   python -m app.web
6. Open http://127.0.0.1:5000

On macOS/Linux, use export instead of PowerShell's $env: syntax.
The first launch creates data/change_a_lot.db and seeds sample salon services.
Admin creation is controlled by CHANGE_A_LOT_ADMIN_EMAIL and CHANGE_A_LOT_ADMIN_PASSWORD.
If an admin account does not exist yet, setting these variables and restarting creates it.

FEATURES IN THIS WEB MVP
- Customer registration and login; customers can only access their own bookings.
- Multi-service booking with customer-adjustable total duration.
- Opening-day and opening-hour validation, salon capacity and per-service capacity checks.
- Alternative time suggestions when a requested slot is unavailable.
- Customer cancellation and booking history.
- Printable booking receipt (browser print / Save as PDF).
- Individual ICS calendar download.
- Admin service catalog management (create, edit, activate/deactivate).
- Admin opening hours and capacity settings.
- Inventory records with low-stock warnings.
- Booking report export to Excel.
- SQLite database.

IMPORTANT LIMITATIONS / NEXT INTEGRATION WORK
- Google Calendar OAuth web integration is not yet wired into this Flask app. The existing
  desktop OAuth integration belongs to the CLI prototype and must not be exposed directly
  to a public multi-user web server. The web OAuth flow and secure token storage are a next step.
- Inventory currently tracks stock quantities and minimum thresholds; automatic stock deduction
  by service recipe is not implemented.
- This MVP does not yet include employee/stylist scheduling, online payments, email/WhatsApp
  notifications, or password reset.
- Capacity validation is a simple salon-wide and service-level model, not staff assignment.
- Before public deployment, configure a strong secret, HTTPS, secure admin credentials,
  persistent disk, backups, and a production WSGI server. Do not use Flask's development
  server for production. Do not commit database files, credentials, or secrets.
- SQLite is suitable for a small deployment with a single persistent application instance.
  For multiple application instances or higher concurrency, migrate to PostgreSQL.

DEPLOYMENT NOTE
GitHub Pages cannot run this Python backend or host its SQLite database. Deploy this app
to a Python-capable host or VPS with a persistent writable volume. Set the environment
variables above in the host's secret/environment settings and point CHANGE_A_LOT_DB to a
path on that persistent volume.

LEGACY CLI
The original terminal prototype remains available at:
   python app/main.py
It is retained for reference while the web application is developed.
