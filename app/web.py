"""Change A Lot salon booking web app.

Run locally: python -m app.web
Configure CHANGE_A_LOT_ADMIN_EMAIL and CHANGE_A_LOT_ADMIN_PASSWORD before first launch.
"""
from __future__ import annotations

import os
import sqlite3
import secrets
try:
    from app import database as core_db
except ImportError:
    import database as core_db
from datetime import datetime, timedelta, date
from functools import wraps
from pathlib import Path
from io import BytesIO
from flask import Flask, g, request, redirect, url_for, session, flash, render_template_string, abort, send_file
from werkzeug.security import generate_password_hash, check_password_hash

APP_DIR = Path(__file__).resolve().parent
ROOT_DIR = APP_DIR.parent
# The web app and original CLI deliberately share the same SQLite file.
DB_PATH = core_db.DB_PATH

app = Flask(__name__)
app.secret_key = os.getenv("CHANGE_A_LOT_SECRET") or secrets.token_hex(32)
app.config.update(
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=os.getenv("CHANGE_A_LOT_COOKIE_SECURE", "0") == "1",
)

# The canonical schema and all migrations live in app/database.py.
def db():
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH, timeout=15)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys = ON")
        g.db.execute("PRAGMA busy_timeout = 15000")
    return g.db

@app.teardown_appcontext
def close_db(_error=None):
    conn = g.pop("db", None)
    if conn is not None:
        conn.close()

def init_db():
    # Run the original application's schema and in-place migrations first.
    core_db.init_db()
    conn = sqlite3.connect(DB_PATH)
    conn.execute("PRAGMA foreign_keys=ON")
    admin_email = os.getenv("CHANGE_A_LOT_ADMIN_EMAIL")
    admin_password = os.getenv("CHANGE_A_LOT_ADMIN_PASSWORD")
    if admin_email and admin_password:
        exists = conn.execute("SELECT id FROM users WHERE email=?", (admin_email.lower(),)).fetchone()
        if not exists:
            conn.execute("INSERT INTO users(name,email,password_hash,role,created_at) VALUES(?,?,?,?,?)",
                         ("Administrator", admin_email.lower(), generate_password_hash(admin_password), "admin", now()))
    conn.commit()
    conn.close()

def now():
    return datetime.now().isoformat(timespec="seconds")

def setting(key, fallback=None):
    row = db().execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
    return row["value"] if row else fallback

def current_user():
    uid = session.get("user_id")
    return db().execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone() if uid else None

def login_required(fn):
    @wraps(fn)
    def wrapped(*args, **kwargs):
        if not current_user():
            flash("Silakan masuk terlebih dahulu.")
            return redirect(url_for("login", next=request.path))
        return fn(*args, **kwargs)
    return wrapped

def admin_required(fn):
    @wraps(fn)
    def wrapped(*args, **kwargs):
        user = current_user()
        if not user:
            return redirect(url_for("login"))
        if user["role"] != "admin":
            abort(403)
        return fn(*args, **kwargs)
    return wrapped

def page(title, body, **context):
    user = current_user()
    salon_name = setting("salon_name", "Change A Lot")
    body_html = render_template_string(body, salon=salon_name, **context)
    return render_template_string(BASE, title=title, body=body_html, user=user,
                                  salon=salon_name,
                                  csrf=session.setdefault("csrf", secrets.token_urlsafe(24)),
                                  **context)

@app.before_request
def csrf_check():
    if request.method == "POST":
        token = request.form.get("_csrf", "")
        if not token or not secrets.compare_digest(token, session.get("csrf", "")):
            abort(400, "Token formulir tidak valid. Muat ulang halaman.")

@app.context_processor
def inject_globals():
    return {"csrf_token": session.setdefault("csrf", secrets.token_urlsafe(24)),
            "rupiah": lambda n: "Rp{:,.0f}".format(n).replace(",", ".")}

BASE = """<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{{ title }} · {{ salon }}</title><style>
:root{--ink:#20251f;--muted:#73786f;--paper:#f7f7f2;--card:#fff;--line:#e6e8df;--accent:#a46b4e;--olive:#66735b;--soft:#eef0e8}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--paper);color:var(--ink);font:15px/1.65 Inter,ui-sans-serif,system-ui,sans-serif}
header{position:sticky;top:0;z-index:5;background:rgba(31,37,31,.97);backdrop-filter:blur(14px);color:#fff;padding:16px max(5vw,22px);display:flex;justify-content:space-between;align-items:center;gap:24px;box-shadow:0 8px 28px #18201618}
.brand{font-size:20px;font-weight:800;letter-spacing:.045em;color:#fff;text-decoration:none}nav{display:flex;gap:18px;align-items:center;flex-wrap:wrap}nav a{color:#f3f2eb;text-decoration:none;font-size:13px;opacity:.88}nav a:hover{opacity:1;color:#e5b99e}
main{max-width:1120px;margin:34px auto 70px;padding:0 24px}.hero{padding:54px 42px 48px;background:linear-gradient(125deg,#e9ece2 0%,#f8f4ec 60%,#eee3d9 100%);border:1px solid #e1e3d9;border-radius:24px;position:relative;overflow:hidden;margin-bottom:34px}.hero:after{content:"";position:absolute;width:310px;height:310px;border:1px solid #b7a18d55;border-radius:50%;right:-85px;top:-115px;box-shadow:0 0 0 35px #b7a18d12,0 0 0 70px #b7a18d0b;pointer-events:none}
.eyebrow{color:var(--accent);text-transform:uppercase;letter-spacing:.17em;font-size:11px;font-weight:800}
h1{font-size:clamp(32px,5vw,54px);line-height:1.08;margin:12px 0 16px;letter-spacing:-.045em;max-width:760px}h2{font-size:22px;line-height:1.25;margin:0 0 13px;letter-spacing:-.02em}p{color:var(--muted);margin:8px 0 14px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:16px}.card,.panel{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:22px;margin-bottom:16px;box-shadow:0 8px 24px #20251f08}
.price{font-weight:800;color:var(--ink);font-size:19px}.muted{color:var(--muted);font-size:13px}
label{display:block;font-size:13px;font-weight:700;margin:14px 0 6px}input,select,textarea{width:100%;padding:12px 13px;border:1px solid #d9ddd2;border-radius:10px;background:#fff;font:inherit;color:var(--ink)}input:focus,select:focus,textarea:focus{outline:2px solid #a46b4e33;border-color:var(--accent)}
textarea{min-height:90px}button,.btn{display:inline-flex;align-items:center;justify-content:center;border:0;border-radius:999px;background:var(--ink);color:white;padding:12px 19px;text-decoration:none;font:inherit;font-weight:700;cursor:pointer;transition:transform .18s,background .18s}
button:hover,.btn:hover{transform:translateY(-1px);background:#3d4a3a}.btn.secondary,button.secondary{background:var(--soft);color:var(--ink)}.actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:20px}
table{width:100%;border-collapse:collapse;background:white;border-radius:12px;overflow:hidden}th,td{text-align:left;padding:12px;border-bottom:1px solid var(--line);font-size:13px}th{color:var(--muted);background:#f7f8f3}
.notice{padding:13px 16px;background:#edf0e8;border:1px solid #dfe5d7;border-radius:12px;margin:12px 0;color:#384333}.danger{color:#9b342d}.inline{display:inline}.check{display:flex;gap:10px;align-items:center}.check input{width:auto;accent-color:var(--olive)}
footer{text-align:center;color:var(--muted);padding:32px;font-size:12px;border-top:1px solid var(--line)}
.dash-heading{display:flex;justify-content:space-between;align-items:end;gap:20px;margin:10px 0 25px}.dash-heading h1{margin:8px 0}.dash-heading p{margin:0}.dash-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin-bottom:18px}.stat-card{background:#fff;border:1px solid var(--line);border-radius:16px;padding:20px;box-shadow:0 8px 24px #20251f08}.stat-card span,.stat-card small{display:block;color:var(--muted);font-size:12px}.stat-card strong{display:block;font-size:34px;line-height:1.2;margin:12px 0 7px;letter-spacing:-.04em}.dash-shortcuts{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-bottom:20px}.shortcut{display:block;background:var(--soft);border:1px solid #e0e5d9;border-radius:14px;padding:17px 19px;text-decoration:none;color:var(--ink)}.shortcut b,.shortcut span{display:block}.shortcut span{font-size:12px;color:var(--muted);margin-top:5px}.dash-table-head{display:flex;justify-content:space-between;align-items:end;margin-bottom:14px}.dash-table-head h2{margin:5px 0 0}
@media(max-width:850px){.dash-stats{grid-template-columns:repeat(2,1fr)}.dash-shortcuts{grid-template-columns:1fr}}
@media(max-width:600px){.dash-heading{align-items:flex-start;flex-direction:column}.dash-table-head{align-items:flex-start;flex-direction:column;gap:5px}}

@media(max-width:680px){header{align-items:flex-start;flex-direction:column;gap:12px}nav{gap:12px}main{margin:18px auto 44px;padding:0 15px}.hero{padding:34px 23px;border-radius:18px}.hero:after{opacity:.4}table{display:block;overflow:auto}}

/* Cinematic brand reveal and role-based sign-in */
body:has(.auth-shell){background:#171a16}
body:has(.auth-shell) header,body:has(.auth-shell)>footer{display:none}
body:has(.auth-shell) main{max-width:none;margin:0;padding:0;min-height:100vh}
.auth-shell{min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:38px 20px;background:radial-gradient(ellipse at 50% 18%,#394333 0%,#20251f 42%,#141713 100%);position:relative;overflow:hidden}
.auth-shell:before{content:"";position:absolute;width:min(78vw,700px);height:min(78vw,700px);border:1px solid #ffffff0c;border-radius:50%;top:-36%;left:50%;transform:translateX(-50%);box-shadow:0 0 0 65px #ffffff05,0 0 0 130px #ffffff03;pointer-events:none}
.auth-brand-stage{position:relative;text-align:center;margin-bottom:30px;animation:brandReveal 1.35s cubic-bezier(.2,.7,.2,1) both}
.auth-brand-mark{font-size:clamp(30px,6vw,48px);font-weight:900;letter-spacing:.16em;color:#f6f4ed;text-shadow:0 0 32px #d4dfc344}
.auth-brand-mark span{color:#c59a7c}
.auth-brand-by{font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:#aeb4a7;margin-top:8px;animation:byReveal .8s ease .65s both}
.auth-brand-by strong{color:#e5c3aa;font-weight:700}
.auth-card{position:relative;width:min(100%,430px);padding:34px;background:#f8f8f3;border:1px solid #ffffff24;border-radius:22px;box-shadow:0 28px 90px #0006;animation:cardReveal .75s ease 1.1s both}
.auth-card h1{font-size:29px;letter-spacing:-.04em;margin:8px 0}.auth-copy{font-size:14px;margin:0 0 20px}
.auth-card label{color:#333a31}.auth-card input{border-color:#d9ddd2;background:#fff}
.auth-submit{width:100%;margin-top:22px;justify-content:space-between;border-radius:10px;padding:14px 17px;background:#283126}
.auth-register{text-align:center;font-size:13px;margin:18px 0 0}.auth-register a{color:#8b593e;font-weight:750;text-decoration:underline;text-underline-offset:3px}
.auth-security{margin-top:22px;padding-top:15px;border-top:1px solid #e6e8df;color:#777e72;font-size:11px;text-align:center}.auth-security span{color:#718365;margin-right:6px}
.auth-footer{position:absolute;bottom:18px;color:#828a7d;font-size:10px;letter-spacing:.2em}
@keyframes brandReveal{0%{opacity:0;transform:scale(.88);filter:blur(12px);letter-spacing:.35em}65%{opacity:1;filter:blur(0)}100%{opacity:1;transform:scale(1);filter:blur(0)}}
@keyframes byReveal{from{opacity:0;transform:translateY(7px)}to{opacity:1;transform:translateY(0)}}
@keyframes cardReveal{from{opacity:0;transform:translateY(22px)}to{opacity:1;transform:translateY(0)}}
@media(prefers-reduced-motion:reduce){.auth-brand-stage,.auth-brand-by,.auth-card{animation:none}}
@media(max-width:480px){.auth-card{padding:27px 22px}.auth-brand-stage{margin-bottom:25px}}

@media print{header,footer,.no-print{display:none!important}body{background:#fff}.card,.panel{border:0;box-shadow:none}}
</style></head><body><header><a class="brand" href="{{ url_for('home') }}">{{ salon }}</a><nav>
<a href="{{ url_for('home') }}">Layanan</a>{% if user %}<a href="{{ url_for('my_bookings') }}">Booking saya</a>{% if user.role=='admin' %}<a href="{{ url_for('admin') }}">Admin</a><a href="{{ url_for('services_admin') }}">Layanan</a><a href="{{ url_for('inventory_admin') }}">Inventaris</a><a href="{{ url_for('settings_admin') }}">Pengaturan</a>{% endif %}<form class="inline" method="post" action="{{ url_for('logout') }}"><input type="hidden" name="_csrf" value="{{csrf_token}}"><button class="secondary">Keluar</button></form>{% else %}<a href="{{ url_for('login') }}">Masuk</a><a href="{{ url_for('register') }}">Daftar</a>{% endif %}
</nav></header><main>{% with messages=get_flashed_messages() %}{% for m in messages %}<div class="notice">{{m}}</div>{% endfor %}{% endwith %}{{ body|safe }}</main><footer>© {{ salon }} · Salon booking & management</footer></body></html>"""

HOME = """<section class="hero"><div class="eyebrow">CHANGE A LOT · SALON EXPERIENCE</div><h1>Waktunya merawat diri,<br>dengan cara yang lebih mudah.</h1><p>Pilih perawatan yang kamu butuhkan, tentukan waktu kunjungan, dan simpan semua reservasi dalam satu tempat.</p><div class="actions"><a class="btn" href="{{ url_for('book') }}">Buat reservasi</a><a class="btn secondary" href="#layanan">Jelajahi layanan</a></div></section>
<section id="layanan"><div class="eyebrow">Pilihan perawatan</div><h2 style="margin-top:8px">Temukan layanan yang tepat</h2><p class="muted">Harga dan durasi ditampilkan sesuai katalog salon.</p><div class="grid">{% for s in services %}<article class="card"><div class="eyebrow">{{s.duration_minutes}} menit</div><h2>{{s.name}}</h2><p>{{s.description or 'Perawatan tersedia di Change A Lot.'}}</p><div class="price">{{rupiah(s.price)}}</div></article>{% else %}<p>Belum ada layanan aktif. Silakan hubungi salon.</p>{% endfor %}</div></section>
<section class="grid" style="margin-top:34px"><article class="card"><div class="eyebrow">01 · Pilih</div><h2>Tentukan perawatan</h2><p>Pilih satu atau beberapa layanan sesuai kebutuhanmu.</p></article><article class="card"><div class="eyebrow">02 · Jadwalkan</div><h2>Pilih waktu kunjungan</h2><p>Periksa jadwal dan kapasitas sebelum reservasi dikonfirmasi.</p></article><article class="card"><div class="eyebrow">03 · Kelola</div><h2>Simpan detail reservasi</h2><p>Lihat riwayat, cetak kuitansi, dan unduh jadwal kalender.</p></article></section>"""

@app.get("/")
def home():
    user = current_user()
    if not user:
        return redirect(url_for("login"))
    return redirect(url_for("dashboard"))

@app.get("/catalog")
def catalog():
    services = db().execute("SELECT * FROM services WHERE active=1 ORDER BY name").fetchall()
    return page("Katalog layanan", HOME, services=services)

@app.get("/dashboard")
@login_required
def dashboard():
    user = current_user()
    if user["role"] == "admin":
        return redirect(url_for("admin"))
    return redirect(url_for("my_bookings"))

@app.route("/register", methods=["GET", "POST"])
def register():
    if request.method == "POST":
        name, email, password = request.form.get("name","").strip(), request.form.get("email","").strip().lower(), request.form.get("password","")
        if not name or "@" not in email or len(password) < 8:
            flash("Isi nama, email valid, dan kata sandi minimal 8 karakter.")
        else:
            try:
                db().execute("INSERT INTO users(name,email,password_hash,role,created_at) VALUES(?,?,?,?,?)",
                             (name,email,generate_password_hash(password),"customer",now()))
                db().commit()
                session["user_id"] = db().execute("SELECT id FROM users WHERE email=?", (email,)).fetchone()["id"]
                return redirect(url_for("dashboard"))
            except sqlite3.IntegrityError:
                flash("Email sudah terdaftar.")
    body = """<div class="panel"><h1>Buat akun</h1><form method="post"><input type="hidden" name="_csrf" value="{{csrf_token}}"><label>Nama</label><input name="name" required><label>Email</label><input type="email" name="email" required><label>Kata sandi (min. 8 karakter)</label><input type="password" name="password" minlength="8" required><div class="actions"><button>Daftar</button></div></form></div>"""
    return page("Daftar", body)

@app.route("/login", methods=["GET", "POST"])
def login():
    if current_user():
        return redirect(url_for("dashboard"))
    if request.method == "POST":
        email, password = request.form.get("email","").strip().lower(), request.form.get("password","")
        user = db().execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
        if user and check_password_hash(user["password_hash"], password):
            session.clear()
            session["user_id"] = user["id"]
            session["csrf"] = secrets.token_urlsafe(24)
            return redirect(url_for("dashboard"))
        flash("Email atau kata sandi salah.")
    body = """<section class="auth-shell">
      <div class="auth-brand-stage" aria-label="Change A Lot, by RemuStudio">
        <div class="auth-brand-mark">CHANGE <span>A LOT</span></div>
        <div class="auth-brand-by">by <strong>RemuStudio</strong></div>
      </div>
      <div class="auth-card">
        <div class="eyebrow">WELCOME BACK</div>
        <h1>Masuk ke dashboard</h1>
        <p class="auth-copy">Kelola reservasi dan aktivitas salon dalam satu ruang.</p>
        <form method="post" autocomplete="on">
          <input type="hidden" name="_csrf" value="{{csrf_token}}">
          <label for="login-email">Email</label>
          <input id="login-email" type="email" name="email" placeholder="nama@email.com" autocomplete="username" required>
          <label for="login-password">Kata sandi</label>
          <input id="login-password" type="password" name="password" placeholder="Masukkan kata sandi" autocomplete="current-password" required>
          <button class="auth-submit" type="submit">Masuk ke dashboard <span aria-hidden="true">→</span></button>
        </form>
        <p class="auth-register">Belum punya akun? <a href="{{url_for('register')}}">Buat akun pelanggan</a></p>
        <div class="auth-security"><span aria-hidden="true">●</span> Kata sandi disimpan menggunakan hashing, bukan teks biasa.</div>
      </div>
      <div class="auth-footer">CHANGE A LOT · SALON MANAGEMENT</div>
    </section>"""
    return page("Masuk", body)

@app.post("/logout")
@login_required
def logout():
    session.clear()
    return redirect(url_for("home"))

def is_available(start, end, selected_ids):
    day = start.weekday()
    open_days = {int(x) for x in setting("open_days","0,1,2,3,4,5").split(",") if x.strip().isdigit()}
    if day not in open_days:
        return False, "Salon tutup pada hari tersebut."
    if start.strftime("%H:%M") < setting("opening_time","09:00") or end.strftime("%H:%M") > setting("closing_time","18:00") or start.date()!=end.date():
        return False, "Jadwal berada di luar jam operasional."
    conn = db()
    overlap = conn.execute("""SELECT COUNT(*) n FROM bookings WHERE status='confirmed'
      AND COALESCE(starts_at,start_at) < ? AND COALESCE(ends_at,end_at) > ?""",
      (end.isoformat(timespec="minutes"),start.isoformat(timespec="minutes"))).fetchone()["n"]
    if overlap >= int(setting("max_concurrent","3")):
        return False, "Kapasitas salon pada jam tersebut sudah penuh."
    for sid in selected_ids:
        service = conn.execute("SELECT capacity FROM services WHERE id=?", (sid,)).fetchone()
        if not service:
            return False, "Layanan tidak ditemukan."
        used = conn.execute("""SELECT COUNT(*) n FROM booking_services bs JOIN bookings b ON b.id=bs.booking_id
          WHERE bs.service_id=? AND b.status='confirmed' AND bs.start_at < ? AND bs.end_at > ?""",
          (sid,end.isoformat(timespec="minutes"),start.isoformat(timespec="minutes"))).fetchone()["n"]
        if used >= service["capacity"]:
            return False, "Kapasitas salah satu layanan sudah penuh."
    return True, ""

def find_alternatives(start, duration, selected_ids, limit=3):
    options=[]
    candidate=start
    for _ in range(14*24*4):
        candidate += timedelta(minutes=15)
        end=candidate+timedelta(minutes=duration)
        ok,_=is_available(candidate,end,selected_ids)
        if ok:
            options.append(candidate)
            if len(options)>=limit: break
    return options

@app.route("/book", methods=["GET","POST"])
@login_required
def book():
    services=db().execute("SELECT * FROM services WHERE active=1 ORDER BY name").fetchall()
    if request.method=="POST":
        ids=list(dict.fromkeys(int(x) for x in request.form.getlist("service_ids") if x.isdigit()))
        if not ids:
            flash("Pilih minimal satu layanan.")
            return redirect(url_for("book"))
        chosen=[]
        for sid in ids:
            row=db().execute("SELECT * FROM services WHERE id=? AND active=1",(sid,)).fetchone()
            if row: chosen.append(row)
        if len(chosen)!=len(ids):
            flash("Ada layanan yang tidak tersedia.")
            return redirect(url_for("book"))
        base_duration=sum(x["duration_minutes"] for x in chosen)
        try:
            duration=int(request.form.get("duration_minutes") or base_duration)
            start=datetime.fromisoformat(request.form.get("starts_at",""))
        except (ValueError,TypeError):
            flash("Tanggal, waktu, atau durasi tidak valid.")
            return redirect(url_for("book"))
        if duration < 15 or duration > 480:
            flash("Durasi booking harus 15–480 menit.")
            return redirect(url_for("book"))
        if start <= datetime.now():
            flash("Pilih waktu di masa mendatang.")
            return redirect(url_for("book"))
        end=start+timedelta(minutes=duration)
        ok,reason=is_available(start,end,ids)
        if not ok:
            alternatives=find_alternatives(start,duration,ids)
            suggestion=", ".join(x.strftime("%d-%m-%Y %H:%M") for x in alternatives) or "Tidak ada slot dalam 14 hari berikutnya."
            flash(reason+" Alternatif: "+suggestion)
            return redirect(url_for("book"))
        total=sum(x["price"] for x in chosen)
        # Serialize the availability check and insert so two customers cannot take the same last slot.
        db().execute("BEGIN IMMEDIATE")
        ok,reason=is_available(start,end,ids)
        if not ok:
            db().rollback()
            alternatives=find_alternatives(start,duration,ids)
            suggestion=", ".join(x.strftime("%d-%m-%Y %H:%M") for x in alternatives) or "Tidak ada slot dalam 14 hari berikutnya."
            flash(reason+" Alternatif: "+suggestion)
            return redirect(url_for("book"))
        cur=db().execute("""INSERT INTO bookings(customer_name,phone,user_id,start_at,end_at,starts_at,ends_at,
          duration_minutes,total_price,status,notes,created_at)
          VALUES(?,?,?, ?,?,?,?,?,?,'confirmed',?,?)""",
          (current_user()["name"],"",session["user_id"],start.isoformat(timespec="minutes"),
           end.isoformat(timespec="minutes"),start.isoformat(timespec="minutes"),
           end.isoformat(timespec="minutes"),duration,total,request.form.get("notes","").strip(),now()))
        bid=cur.lastrowid
        # Reserve each selected service for the complete customer-selected appointment window.
        # This keeps service-capacity checks consistent with the adjustable booking duration.
        for service in chosen:
            db().execute("""INSERT INTO booking_services(booking_id,service_id,start_at,end_at,price,
              duration_minutes,service_name) VALUES(?,?,?,?,?,?,?)""",
              (bid,service["id"],start.isoformat(timespec="minutes"),end.isoformat(timespec="minutes"),
               service["price"],service["duration_minutes"],service["name"]))
        db().execute("""INSERT INTO booking_history(booking_id,action,details,created_at,actor_id,event)
          VALUES(?,?,?,?,?,?)""",
          (bid,"created","Booking dibuat oleh pelanggan",now(),session["user_id"],"created"))
        db().commit()
        return redirect(url_for("booking_detail",booking_id=bid))
    body="""<div class="panel"><h1>Booking layanan</h1><p>Pilih satu atau beberapa layanan. Durasi dapat disesuaikan sebelum konfirmasi.</p><form method="post"><input type="hidden" name="_csrf" value="{{csrf_token}}">
    {% for s in services %}<label class="check"><input type="checkbox" name="service_ids" value="{{s.id}}" data-duration="{{s.duration_minutes}}" data-price="{{s.price}}"><span><b>{{s.name}}</b> · {{rupiah(s.price)}} · {{s.duration_minutes}} menit</span></label>{% endfor %}
    <label>Tanggal dan waktu mulai</label><input type="datetime-local" name="starts_at" required>
    <label>Durasi total (menit) — default mengikuti layanan yang dipilih</label><input id="duration" type="number" name="duration_minutes" min="15" max="480" required>
    <label>Catatan (opsional)</label><textarea name="notes" placeholder="Contoh: preferensi stylist atau catatan layanan"></textarea><div class="notice">Total harga mengikuti harga layanan. Penyesuaian durasi tidak mengubah harga.</div><div class="actions"><button>Konfirmasi booking</button></div></form></div>
    <script>const checks=[...document.querySelectorAll('[name=service_ids]')],d=document.getElementById('duration');function calc(){let n=checks.filter(x=>x.checked).reduce((a,x)=>a+Number(x.dataset.duration),0);d.value=n||''}checks.forEach(x=>x.addEventListener('change',calc));calc();</script>"""
    return page("Booking",body,services=services)

@app.get("/my-bookings")
@login_required
def my_bookings():
    rows=db().execute("SELECT * FROM bookings WHERE user_id=? ORDER BY created_at DESC",(session["user_id"],)).fetchall()
    upcoming=db().execute("SELECT * FROM bookings WHERE user_id=? AND status='confirmed' AND COALESCE(starts_at,start_at)>=? ORDER BY COALESCE(starts_at,start_at) LIMIT 1",(session["user_id"],now())).fetchone()
    stats={"total":len(rows),"confirmed":sum(1 for b in rows if b["status"]=="confirmed"),"cancelled":sum(1 for b in rows if b["status"]=="cancelled")}
    body="""<section class="dash-heading"><div><div class="eyebrow">YOUR PERSONAL SPACE</div><h1>Dashboard pelanggan</h1><p>Selamat datang kembali, {{customer_name}}. Semua reservasi kamu ada di sini.</p></div><a class="btn" href="{{url_for('book')}}">+ Booking layanan</a></section>
    <section class="dash-stats customer-stats"><article class="stat-card"><span>Total booking</span><strong>{{stats.total}}</strong><small>Seluruh reservasi</small></article><article class="stat-card"><span>Terkonfirmasi</span><strong>{{stats.confirmed}}</strong><small>Booking aktif</small></article><article class="stat-card"><span>Dibatalkan</span><strong>{{stats.cancelled}}</strong><small>Riwayat pembatalan</small></article></section>
    {% if upcoming %}<div class="panel"><div class="eyebrow">YOUR NEXT VISIT</div><h2>Jadwal berikutnya</h2><p><strong>{{upcoming.starts_at}}</strong> · {{upcoming.duration_minutes}} menit</p><div class="price">{{rupiah(upcoming.total_price)}}</div><a class="btn secondary" href="{{url_for('booking_detail',booking_id=upcoming.id)}}">Lihat detail reservasi</a></div>{% endif %}
    <div class="panel"><div class="dash-table-head"><div><div class="eyebrow">BOOKING HISTORY</div><h2>Riwayat reservasi</h2></div></div>{% for b in rows %}<article class="card"><b>#{{b.id}} · {{b.status|title}}</b><p>{{b.starts_at}} · {{b.duration_minutes}} menit</p><div class="price">{{rupiah(b.total_price)}}</div><a class="btn secondary" href="{{url_for('booking_detail',booking_id=b.id)}}">Detail / kuitansi</a></article>{% else %}<p>Belum ada booking. Mulai dengan memilih layanan yang kamu inginkan.</p>{% endfor %}</div>"""
    return page("Dashboard pelanggan",body,rows=rows,stats=stats,upcoming=upcoming,customer_name=current_user()["name"])

def get_booking_or_404(booking_id):
    b=db().execute("SELECT b.*,COALESCE(u.name,b.customer_name) customer_name,u.email FROM bookings b LEFT JOIN users u ON u.id=b.user_id WHERE b.id=?",(booking_id,)).fetchone()
    if not b: abort(404)
    user=current_user()
    if user["role"]!="admin" and b["user_id"]!=user["id"]: abort(403)
    return b

@app.route("/booking/<int:booking_id>",methods=["GET","POST"])
@login_required
def booking_detail(booking_id):
    b=get_booking_or_404(booking_id)
    if request.method=="POST":
        if b["status"]=="confirmed":
            db().execute("UPDATE bookings SET status='cancelled' WHERE id=?",(booking_id,))
            db().execute("INSERT INTO booking_history(booking_id,action,details,created_at,actor_id,event) VALUES(?,?,?,?,?,?)",
                         (booking_id,"cancelled","Booking dibatalkan",now(),session["user_id"],"cancelled"))
            db().commit()
            flash("Booking berhasil dibatalkan.")
        return redirect(url_for("booking_detail",booking_id=booking_id))
    items=db().execute("SELECT * FROM booking_services WHERE booking_id=?",(booking_id,)).fetchall()
    history=db().execute("SELECT h.*,u.name actor FROM booking_history h LEFT JOIN users u ON u.id=h.actor_id WHERE booking_id=? ORDER BY h.created_at DESC",(booking_id,)).fetchall()
    body="""<div class="panel"><div class="eyebrow">Booking #{{b.id}}</div><h1>{{b.status|title}}</h1><p>{{b.customer_name}} · {{b.starts_at}}</p><h2>Layanan</h2>{% for s in items %}<p>{{s.service_name}} — {{rupiah(s.price)}} ({{s.duration_minutes}} menit)</p>{% endfor %}<hr><p>Durasi booking: {{b.duration_minutes}} menit</p><div class="price">Total {{rupiah(b.total_price)}}</div><p>{{b.notes}}</p><div class="actions"><a class="btn secondary" href="{{url_for('receipt',booking_id=b.id)}}">Cetak kuitansi</a><a class="btn secondary" href="{{url_for('booking_ics',booking_id=b.id)}}">Unduh kalender (.ics)</a>{% if b.status=='confirmed' %}<form class="inline no-print" method="post" onsubmit="return confirm('Batalkan booking ini?')"><input type="hidden" name="_csrf" value="{{csrf_token}}"><button class="secondary">Batalkan booking</button></form>{% endif %}</div></div>
    <div class="panel"><h2>Riwayat</h2>{% for h in history %}<p>{{h.created_at}} · {{h.event}} · {{h.actor or 'System'}}</p>{% endfor %}</div>"""
    return page("Detail booking",body,b=b,items=items,history=history)

@app.get("/booking/<int:booking_id>/receipt")
@login_required
def receipt(booking_id):
    b=get_booking_or_404(booking_id)
    items=db().execute("SELECT * FROM booking_services WHERE booking_id=?",(booking_id,)).fetchall()
    body="""<div class="panel"><div class="eyebrow">{{salon}}</div><h1>Kuitansi booking</h1><p>No. #{{b.id}} · {{b.created_at}}</p><p>Pelanggan: {{b.customer_name}}</p><p>Jadwal: {{b.starts_at}}</p><hr>{% for s in items %}<p>{{s.service_name}} — {{rupiah(s.price)}}</p>{% endfor %}<h2>Total: {{rupiah(b.total_price)}}</h2><p>Status: {{b.status}}</p><button class="no-print" onclick="window.print()">Cetak / Simpan PDF</button></div>"""
    return page("Kuitansi",body,b=b,items=items)

@app.get("/booking/<int:booking_id>/calendar.ics")
@login_required
def booking_ics(booking_id):
    b=get_booking_or_404(booking_id)
    start=datetime.fromisoformat(b["starts_at"] or b["start_at"]).strftime("%Y%m%dT%H%M%S")
    end=datetime.fromisoformat(b["ends_at"] or b["end_at"]).strftime("%Y%m%dT%H%M%S")
    ics=f"BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Change A Lot//Salon Booking//ID\r\nBEGIN:VEVENT\r\nUID:change-a-lot-{booking_id}@changealot\r\nDTSTART:{start}\r\nDTEND:{end}\r\nSUMMARY:Booking salon - Change A Lot\r\nSTATUS:{'CANCELLED' if b['status']=='cancelled' else 'CONFIRMED'}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
    from flask import Response
    return Response(ics,mimetype="text/calendar",headers={"Content-Disposition":f"attachment; filename=change-a-lot-{booking_id}.ics"})

@app.get("/admin")
@admin_required
def admin():
    today = date.today().isoformat()
    stats = {
        "today": db().execute("SELECT COUNT(*) FROM bookings WHERE date(COALESCE(starts_at,start_at))=? AND status='confirmed'", (today,)).fetchone()[0],
        "customers": db().execute("SELECT COUNT(*) FROM users WHERE role='customer'").fetchone()[0],
        "services": db().execute("SELECT COUNT(*) FROM services WHERE active=1").fetchone()[0],
        "low_stock": db().execute("SELECT COUNT(*) FROM inventory WHERE quantity<=min_quantity").fetchone()[0],
    }
    rows=db().execute("SELECT b.*,COALESCE(u.name,b.customer_name) customer_name FROM bookings b LEFT JOIN users u ON u.id=b.user_id ORDER BY COALESCE(starts_at,start_at) DESC LIMIT 100").fetchall()
    body="""<section class="dash-heading"><div><div class="eyebrow">SALON CONTROL CENTER</div><h1>Dashboard admin</h1><p>Ringkasan operasional salon hari ini.</p></div><a class="btn" href="{{url_for('export_excel')}}">Unduh laporan Excel</a></section>
    <section class="dash-stats">
      <article class="stat-card"><span>Booking hari ini</span><strong>{{stats.today}}</strong><small>Reservasi terkonfirmasi</small></article>
      <article class="stat-card"><span>Total pelanggan</span><strong>{{stats.customers}}</strong><small>Akun pelanggan terdaftar</small></article>
      <article class="stat-card"><span>Layanan aktif</span><strong>{{stats.services}}</strong><small>Tersedia di katalog</small></article>
      <article class="stat-card"><span>Stok perlu dicek</span><strong>{{stats.low_stock}}</strong><small>Item mencapai batas minimum</small></article>
    </section>
    <section class="dash-shortcuts"><a class="shortcut" href="{{url_for('services_admin')}}"><b>Kelola layanan</b><span>Harga, durasi, kapasitas →</span></a><a class="shortcut" href="{{url_for('inventory_admin')}}"><b>Inventaris</b><span>Jumlah stok dan batas minimum →</span></a><a class="shortcut" href="{{url_for('settings_admin')}}"><b>Operasional</b><span>Jam buka dan kapasitas →</span></a></section>
    <div class="panel"><div class="dash-table-head"><div><div class="eyebrow">RECENT ACTIVITY</div><h2>Booking terbaru</h2></div><span class="muted">Maksimal 100 data</span></div><table><tr><th>No.</th><th>Pelanggan</th><th>Jadwal</th><th>Status</th><th>Total</th></tr>{% for b in rows %}<tr><td><a href="{{url_for('booking_detail',booking_id=b.id)}}">#{{b.id}}</a></td><td>{{b.customer_name}}</td><td>{{b.starts_at}}</td><td>{{b.status}}</td><td>{{rupiah(b.total_price)}}</td></tr>{% else %}<tr><td colspan="5">Belum ada booking.</td></tr>{% endfor %}</table></div>"""
    return page("Dashboard admin",body,rows=rows,stats=stats)

@app.route("/admin/services",methods=["GET","POST"])
@admin_required
def services_admin():
    if request.method=="POST":
        sid=request.form.get("id")
        name=request.form.get("name","").strip()
        try:
            price=int(request.form.get("price","0")); duration=int(request.form.get("duration","30")); capacity=int(request.form.get("capacity","1"))
            if not name or price<0 or duration<15 or capacity<1: raise ValueError()
            if sid:
                db().execute("UPDATE services SET name=?,description=?,price=?,duration_minutes=?,capacity=?,active=? WHERE id=?",
                             (name,request.form.get("description",""),price,duration,capacity,1 if request.form.get("active") else 0,sid))
            else:
                db().execute("INSERT INTO services(name,description,price,duration_minutes,capacity) VALUES(?,?,?,?,?)",
                             (name,request.form.get("description",""),price,duration,capacity))
            db().commit(); flash("Layanan tersimpan.")
        except ValueError:
            flash("Periksa nama, harga, durasi (minimal 15 menit), dan kapasitas.")
        return redirect(url_for("services_admin"))
    rows=db().execute("SELECT * FROM services ORDER BY name").fetchall()
    body="""<h1>Katalog layanan</h1><div class="panel"><h2>Tambah layanan</h2><form method="post"><input type="hidden" name="_csrf" value="{{csrf_token}}"><label>Nama</label><input name="name" required><label>Deskripsi</label><input name="description"><label>Harga (rupiah)</label><input type="number" name="price" min="0" required><label>Durasi (menit)</label><input type="number" name="duration" min="15" value="30" required><label>Kapasitas layanan bersamaan</label><input type="number" name="capacity" min="1" value="1" required><div class="actions"><button>Simpan layanan</button></div></form></div>
    {% for s in rows %}<div class="panel"><form method="post"><input type="hidden" name="_csrf" value="{{csrf_token}}"><input type="hidden" name="id" value="{{s.id}}"><label>Nama</label><input name="name" value="{{s.name}}" required><label>Deskripsi</label><input name="description" value="{{s.description}}"><label>Harga</label><input type="number" name="price" value="{{s.price}}" min="0"><label>Durasi</label><input type="number" name="duration" value="{{s.duration_minutes}}" min="15"><label>Kapasitas</label><input type="number" name="capacity" value="{{s.capacity}}" min="1"><label class="check"><input type="checkbox" name="active" {% if s.active %}checked{% endif %}>Aktif</label><button class="secondary">Perbarui #{{s.id}}</button></form></div>{% endfor %}"""
    return page("Layanan",body,rows=rows)

@app.route("/admin/inventory",methods=["GET","POST"])
@admin_required
def inventory_admin():
    if request.method=="POST":
        try:
            name=request.form.get("name","").strip(); sku=request.form.get("sku","").strip()
            qty=float(request.form.get("quantity","0")); unit=request.form.get("unit","pcs"); minimum=float(request.form.get("min_quantity","0"))
            if not name or qty<0 or minimum<0: raise ValueError()
            iid=request.form.get("id")
            if iid:
                db().execute("UPDATE inventory SET name=?,sku=?,quantity=?,unit=?,min_quantity=?,updated_at=? WHERE id=?",(name,sku,qty,unit,minimum,now(),iid))
            else:
                db().execute("INSERT INTO inventory(name,sku,quantity,unit,min_quantity,updated_at) VALUES(?,?,?,?,?,?)",(name,sku,qty,unit,minimum,now()))
            db().commit(); flash("Inventaris tersimpan.")
        except ValueError:
            flash("Data inventaris tidak valid.")
        return redirect(url_for("inventory_admin"))
    rows=db().execute("SELECT * FROM inventory ORDER BY name").fetchall()
    body="""<h1>Inventaris salon</h1><div class="panel"><h2>Tambah stok</h2><form method="post"><input type="hidden" name="_csrf" value="{{csrf_token}}"><label>Nama barang</label><input name="name" required><label>SKU</label><input name="sku"><label>Jumlah</label><input type="number" step="0.01" name="quantity" min="0" value="0"><label>Satuan</label><input name="unit" value="pcs"><label>Batas minimum stok</label><input type="number" step="0.01" name="min_quantity" min="0" value="0"><button>Simpan</button></form></div>
    <div class="panel"><table><tr><th>Barang</th><th>SKU</th><th>Stok</th><th>Minimum</th><th>Perbarui stok</th></tr>{% for x in rows %}<tr><td>{{x.name}}</td><td>{{x.sku}}</td><td>{{x.quantity}} {{x.unit}} {% if x.quantity<=x.min_quantity %}<b class="danger">Stok rendah</b>{% endif %}</td><td>{{x.min_quantity}}</td><td><form method="post"><input type="hidden" name="_csrf" value="{{csrf_token}}"><input type="hidden" name="id" value="{{x.id}}"><input type="hidden" name="name" value="{{x.name}}"><input type="hidden" name="sku" value="{{x.sku}}"><input type="hidden" name="unit" value="{{x.unit}}"><input type="hidden" name="min_quantity" value="{{x.min_quantity}}"><input type="number" step="0.01" min="0" name="quantity" value="{{x.quantity}}"><button class="secondary">Update</button></form></td></tr>{% endfor %}</table></div>"""
    return page("Inventaris",body,rows=rows)

@app.get("/admin/export.xlsx")
@admin_required
def export_excel():
    try:
        from openpyxl import Workbook
    except ImportError:
        abort(500, "Pasang dependensi openpyxl untuk ekspor Excel.")
    rows=db().execute("""SELECT b.id,COALESCE(u.name,b.customer_name) name,u.email,
      COALESCE(b.starts_at,b.start_at) starts_at,b.duration_minutes,b.total_price,b.status,
      GROUP_CONCAT(COALESCE(bs.service_name,s.name), ', ') services
      FROM bookings b LEFT JOIN users u ON u.id=b.user_id
      LEFT JOIN booking_services bs ON bs.booking_id=b.id
      LEFT JOIN services s ON s.id=bs.service_id GROUP BY b.id ORDER BY COALESCE(b.starts_at,b.start_at)""").fetchall()
    wb=Workbook(); ws=wb.active; ws.title="Bookings"
    ws.append(["Booking ID","Pelanggan","Email","Mulai","Durasi (menit)","Total (Rp)","Status","Layanan"])
    for r in rows: ws.append([r["id"],r["name"],r["email"],r["starts_at"],r["duration_minutes"],r["total_price"],r["status"],r["services"]])
    output=BytesIO(); wb.save(output); output.seek(0)
    return send_file(output,as_attachment=True,download_name="change-a-lot-bookings.xlsx",mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")

@app.route("/admin/settings",methods=["GET","POST"])
@admin_required
def settings_admin():
    if request.method=="POST":
        values={"opening_time":request.form.get("opening_time","09:00"),"closing_time":request.form.get("closing_time","21:00"),
                "open_days":",".join(request.form.getlist("open_days")),"max_concurrent":request.form.get("max_concurrent","3")}
        if (values["opening_time"]>=values["closing_time"] or not values["open_days"]
            or not values["max_concurrent"].isdigit() or int(values["max_concurrent"])<1):
            flash("Pengaturan jam atau kapasitas tidak valid.")
        else:
            for k,v in values.items(): db().execute("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",(k,v))
            # Keep legacy CLI settings synchronized with the web settings.
            db().execute("INSERT INTO settings(key,value) VALUES('opening_hour',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",(str(int(values["opening_time"][:2])),))
            db().execute("INSERT INTO settings(key,value) VALUES('closing_hour',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",(str(int(values["closing_time"][:2])),))
            db().execute("INSERT INTO settings(key,value) VALUES('salon_capacity',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",(values["max_concurrent"],))
            db().commit(); flash("Pengaturan operasional diperbarui.")
        return redirect(url_for("settings_admin"))
    days=[int(x) for x in setting("open_days","0,1,2,3,4,5").split(",") if x.isdigit()]
    body="""<div class="panel"><h1>Jam operasional & kapasitas</h1><form method="post"><input type="hidden" name="_csrf" value="{{csrf_token}}"><label>Buka</label><input type="time" name="opening_time" step="900" value="{{opening}}"><label>Tutup</label><input type="time" name="closing_time" step="900" value="{{closing}}"><label>Hari operasional</label>{% for d,n in [(0,'Senin'),(1,'Selasa'),(2,'Rabu'),(3,'Kamis'),(4,'Jumat'),(5,'Sabtu'),(6,'Minggu')] %}<label class="check"><input type="checkbox" name="open_days" value="{{d}}" {% if d in days %}checked{% endif %}>{{n}}</label>{% endfor %}<label>Kapasitas booking bersamaan</label><input type="number" min="1" name="max_concurrent" value="{{capacity}}"><button>Simpan</button></form></div>"""
    return page("Pengaturan",body,opening=setting("opening_time","09:00"),closing=setting("closing_time","18:00"),capacity=setting("max_concurrent","3"),days=days)

with app.app_context():
    init_db()

if __name__ == "__main__":
    app.run(host=os.getenv("HOST","127.0.0.1"),port=int(os.getenv("PORT","5000")),debug=os.getenv("FLASK_DEBUG")=="1")
