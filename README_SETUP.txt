CHANGE A LOT — SALON BOOKING MANAGEMENT

This repository is one salon booking system with two ways to use it:
- Web application for customers and administrators.
- Original terminal interface for local administration and legacy workflows.

Both interfaces use the same SQLite database: data/genial.db. Existing salon services,
bookings, settings, payment records, and history are preserved. The web startup performs
an in-place schema migration; it does not create a second database or reseed an existing
service catalog.

QUICK START
1. Use Python 3.10+.
2. Create and activate a virtual environment.
3. Install dependencies:
   pip install -r requirements.txt
4. Set an admin account before the first web launch (PowerShell):
   $env:CHANGE_A_LOT_ADMIN_EMAIL="admin@example.com"
   $env:CHANGE_A_LOT_ADMIN_PASSWORD="use-a-long-unique-password"
   $env:CHANGE_A_LOT_SECRET="a-long-random-secret"
5. Start the web app:
   python -m app.web
6. Open http://127.0.0.1:5000

On macOS/Linux, use export instead of PowerShell's $env: syntax.
Before the first web launch on an existing installation, stop the app and make a backup
copy of data/genial.db. The web startup performs an in-place migration. It creates the
admin account only if the configured email does not already exist. Existing records and
the existing service catalog are retained.

RUN THE ORIGINAL TERMINAL INTERFACE
   python app/main.py

Both interfaces share the same service catalog, bookings, operational settings, and
booking history when they run against the same installation/database file. A separately
deployed online instance has its own database unless you deliberately configure shared
persistent storage; local and online database files do not synchronize automatically.
Do not delete data/genial.db when updating the application.

WEB FEATURES
- Customer registration and login; customers can access only their own web bookings.
- Multi-service booking with customer-adjustable appointment duration.
- Opening-day and opening-hour validation, salon capacity and service-capacity checks.
- Alternative time suggestions when a requested slot is unavailable.
- Customer cancellation and booking history.
- Printable receipts and individual ICS calendar downloads.
- Admin service catalog management (create, edit, activate/deactivate).
- Admin opening hours and capacity settings, synchronized with CLI settings.
- Inventory records with low-stock warnings.
- Booking report export to Excel.

INTEGRATION NOTES
- The original CLI schema remains canonical. Web-required columns and tables are added
  in place to the existing database. Legacy bookings are backfilled into the web date
  fields so they remain visible in the admin interface and reports.
- Existing Google Calendar OAuth is a desktop/local CLI flow. A secure multi-user web
  OAuth integration is not yet implemented.
- Inventory currently tracks quantities and minimum thresholds; automatic stock
  deduction by service recipe is not implemented.
- Employee/stylist scheduling, online payments, email/WhatsApp notifications, and
  password reset are not implemented.
- Capacity validation is a salon-wide and service-level model, not staff assignment.
- Before public deployment, use HTTPS, configure a strong CHANGE_A_LOT_SECRET, set
  CHANGE_A_LOT_COOKIE_SECURE=1, use secure admin credentials, persistent storage,
  backups, and a production WSGI server. Do not use Flask's development server in
  production. Do not commit database files, credentials, or secrets.
- SQLite is suitable for a small deployment with a single persistent application
  instance. For multiple instances or higher concurrency, migrate to PostgreSQL.

DEPLOYMENT
GitHub Pages cannot run this Python backend or persist its SQLite database. Deploy to
a Python-capable host or VPS with a persistent writable volume. Set the environment
variables in the host's secret settings and point the application to the persistent
storage only if the database path is deliberately customized in a future configuration.
