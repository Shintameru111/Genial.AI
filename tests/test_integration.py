import importlib
import os
import re
import sqlite3
import sys
import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app import database as core_db


class ChangeALotIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp_dir = tempfile.TemporaryDirectory()
        cls.database_path = Path(cls.temp_dir.name) / "genial.db"
        core_db.DB_PATH = cls.database_path

        # Build a database using the original CLI schema and seed a legacy record.
        conn = sqlite3.connect(cls.database_path)
        conn.executescript("""
        CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE services(
          id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, price INTEGER NOT NULL,
          duration_minutes INTEGER NOT NULL, capacity INTEGER NOT NULL DEFAULT 1,
          active INTEGER NOT NULL DEFAULT 1);
        CREATE TABLE bookings(
          id INTEGER PRIMARY KEY, customer_name TEXT NOT NULL, phone TEXT,
          start_at TEXT NOT NULL, end_at TEXT NOT NULL, total_price INTEGER NOT NULL,
          status TEXT NOT NULL DEFAULT 'confirmed', notes TEXT, google_event_id TEXT,
          created_at TEXT NOT NULL);
        CREATE TABLE booking_services(
          id INTEGER PRIMARY KEY, booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
          service_id INTEGER NOT NULL REFERENCES services(id), start_at TEXT NOT NULL,
          end_at TEXT NOT NULL, price INTEGER NOT NULL, duration_minutes INTEGER NOT NULL);
        CREATE TABLE payments(
          id INTEGER PRIMARY KEY, booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
          amount INTEGER NOT NULL, method TEXT, status TEXT NOT NULL DEFAULT 'unpaid', paid_at TEXT);
        CREATE TABLE booking_history(
          id INTEGER PRIMARY KEY, booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
          action TEXT NOT NULL, details TEXT, created_at TEXT NOT NULL);
        INSERT INTO services(name,price,duration_minutes,capacity)
          VALUES('Legacy Haircut',50000,30,2);
        INSERT INTO bookings(customer_name,phone,start_at,end_at,total_price,status,created_at)
          VALUES('Legacy Customer','08123456789','2020-01-01T10:00','2020-01-01T10:30',50000,'confirmed','2019-12-01T08:00');
        INSERT INTO booking_services(booking_id,service_id,start_at,end_at,price,duration_minutes)
          VALUES(1,1,'2020-01-01T10:00','2020-01-01T10:30',50000,30);
        INSERT INTO booking_history(booking_id,action,details,created_at)
          VALUES(1,'created','Legacy booking','2019-12-01T08:00');
        """)
        conn.commit()
        conn.close()

        os.environ["CHANGE_A_LOT_ADMIN_EMAIL"] = "admin@example.test"
        os.environ["CHANGE_A_LOT_ADMIN_PASSWORD"] = "test-admin-password-123"
        os.environ["CHANGE_A_LOT_SECRET"] = "test-secret-key-for-session"
        cls.web = importlib.import_module("app.web")
        cls.web.app.config.update(TESTING=True)
        with cls.web.app.app_context():
            cls.web.init_db()

    @classmethod
    def tearDownClass(cls):
        cls.temp_dir.cleanup()
        for key in ("CHANGE_A_LOT_ADMIN_EMAIL", "CHANGE_A_LOT_ADMIN_PASSWORD", "CHANGE_A_LOT_SECRET"):
            os.environ.pop(key, None)

    def csrf(self, response):
        match = re.search(rb'name="_csrf" value="([^"]+)"', response.data)
        self.assertIsNotNone(match, "CSRF token should be present on forms")
        return match.group(1).decode()

    def test_original_database_is_migrated_without_losing_records(self):
        with core_db.connect() as conn:
            booking = conn.execute("SELECT * FROM bookings WHERE id=1").fetchone()
            services = conn.execute("SELECT COUNT(*) FROM services").fetchone()[0]
            history = conn.execute("SELECT * FROM booking_history WHERE booking_id=1").fetchone()
        self.assertEqual(booking["customer_name"], "Legacy Customer")
        self.assertEqual(booking["starts_at"], "2020-01-01T10:00")
        self.assertEqual(booking["ends_at"], "2020-01-01T10:30")
        self.assertEqual(booking["duration_minutes"], 30)
        self.assertEqual(services, 1, "Existing service catalog must not be reseeded or replaced")
        self.assertEqual(history["event"], "created")
        self.assertEqual(self.web.DB_PATH, self.database_path)

    def test_app_opens_on_login_and_catalog_remains_public(self):
        client = self.web.app.test_client()
        response = client.get("/")
        self.assertEqual(response.status_code, 302)
        self.assertIn("/login", response.headers["Location"])
        response = client.get("/login")
        self.assertEqual(response.status_code, 200)
        self.assertIn(b"Masuk ke dashboard", response.data)
        self.assertIn(b"RemuStudio", response.data)
        response = client.get("/catalog")
        self.assertEqual(response.status_code, 200)
        self.assertIn(b"Haircut", response.data)

    def test_password_is_stored_as_a_hash(self):
        with core_db.connect() as conn:
            user = conn.execute("SELECT password_hash FROM users WHERE email=?", ("admin@example.test",)).fetchone()
        self.assertIsNotNone(user)
        self.assertNotEqual(user["password_hash"], "test-admin-password-123")
        self.assertTrue(self.web.check_password_hash(user["password_hash"], "test-admin-password-123"))

    def test_admin_can_sign_in_and_open_dashboard(self):
        client = self.web.app.test_client()
        response = client.get("/login")
        response = client.post("/login", data={
            "_csrf": self.csrf(response),
            "email": "admin@example.test",
            "password": "test-admin-password-123",
        }, follow_redirects=True)
        self.assertEqual(response.status_code, 200)
        self.assertIn(b"Dashboard admin", response.data)

    def test_customer_can_register_and_create_booking_in_shared_database(self):
        client = self.web.app.test_client()
        response = client.get("/register")
        response = client.post("/register", data={
            "_csrf": self.csrf(response),
            "name": "Test Customer",
            "email": "customer@example.test",
            "password": "test-customer-password-123",
        })
        self.assertEqual(response.status_code, 302)

        response = client.get("/book")
        service = core_db.services()[0]
        start = (datetime.now() + timedelta(days=1)).replace(hour=10, minute=0, second=0, microsecond=0)
        response = client.post("/book", data={
            "_csrf": self.csrf(response),
            "service_ids": [str(service["id"])],
            "starts_at": start.isoformat(timespec="minutes"),
            "duration_minutes": str(service["duration_minutes"]),
            "notes": "Integration test",
        })
        self.assertEqual(response.status_code, 302)

        with core_db.connect() as conn:
            booking = conn.execute(
                "SELECT * FROM bookings WHERE user_id=(SELECT id FROM users WHERE email=?)",
                ("customer@example.test",),
            ).fetchone()
            item = conn.execute(
                "SELECT * FROM booking_services WHERE booking_id=?",
                (booking["id"],),
            ).fetchone()
            history = conn.execute(
                "SELECT * FROM booking_history WHERE booking_id=?",
                (booking["id"],),
            ).fetchone()
        self.assertEqual(booking["customer_name"], "Test Customer")
        self.assertEqual(booking["start_at"], booking["starts_at"])
        self.assertEqual(booking["end_at"], booking["ends_at"])
        self.assertEqual(item["service_name"], service["name"])
        self.assertEqual(history["event"], "created")


if __name__ == "__main__":
    unittest.main()
