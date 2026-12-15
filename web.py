from flask import Flask, request, jsonify, send_from_directory, session
import core
import os
import secrets
from functools import wraps

# Only these chassis power actions are forwarded to ipmitool.
ALLOWED_ACTIONS = {"on", "off", "reset", "cycle", "soft", "status", "diag"}


def device_password(entry):
    """Web password of one device.

    An explicit "web_password" in servers.json wins; otherwise the password is
    derived from the last octet of the BMC address, e.g. 192.168.0.68 -> admin68.
    """
    pw = str(entry.get("web_password") or "").strip()
    if pw:
        return pw
    host = str(entry.get("host") or "").strip()
    if not host:
        return ""
    return "admin" + host.split(".")[-1]


def create_app():
    app = Flask(__name__, static_folder="static", static_url_path="")
    # secret key for session cookies
    app.secret_key = os.environ.get('SECRET_KEY', 'devsecret')
    # super admin password, controls every device and can manage the server list
    app.config['ADMIN_PASSWORD'] = os.environ.get('ADMIN_PASSWORD', 'adminX')

    if app.secret_key == 'devsecret':
        app.logger.warning("SECRET_KEY uses the default value, set the SECRET_KEY env var in production.")
    if app.config['ADMIN_PASSWORD'] == 'adminX':
        app.logger.warning("ADMIN_PASSWORD uses the default value, set the ADMIN_PASSWORD env var in production.")

    def role():
        return session.get('role')

    def can_control(name):
        r = role()
        if r == 'super':
            return True
        if r == 'device':
            return session.get('device') == name
        return False

    def login_required(f):
        @wraps(f)
        def decorated(*args, **kwargs):
            if not session.get('logged_in'):
                return jsonify({"error": "unauthorized"}), 401
            return f(*args, **kwargs)
        return decorated

    def super_required(f):
        @wraps(f)
        def decorated(*args, **kwargs):
            if not session.get('logged_in'):
                return jsonify({"error": "unauthorized"}), 401
            if role() != 'super':
                return jsonify({"error": "super admin only"}), 403
            return f(*args, **kwargs)
        return decorated

    # serve single-page application
    @app.route('/')
    def index():
        return send_from_directory(app.static_folder, 'index.html')

    # login: the super password unlocks everything, a device password unlocks one device
    @app.route('/api/login', methods=['POST'])
    def api_login():
        data = request.get_json(force=True, silent=True) or {}
        pw = str(data.get('password') or '')
        if not pw:
            return jsonify({"error": "password required"}), 400
        if secrets.compare_digest(pw, app.config['ADMIN_PASSWORD']):
            session.clear()
            session['logged_in'] = True
            session['role'] = 'super'
            return jsonify({"ok": True, "role": "super"})
        for name, info in core.load_servers().items():
            candidate = device_password(info)
            if candidate and secrets.compare_digest(pw, candidate):
                session.clear()
                session['logged_in'] = True
                session['role'] = 'device'
                session['device'] = name
                return jsonify({"ok": True, "role": "device", "device": name})
        return jsonify({"error": "bad password"}), 401

    # auth status check
    @app.route('/api/auth', methods=['GET'])
    def api_auth():
        return jsonify({
            "logged_in": bool(session.get('logged_in')),
            "role": role() or "",
            "device": session.get('device', ""),
        })

    # list servers (without blocking for status)
    # The password field is never sent to the browser. Each row carries a
    # "controllable" flag telling the page whether to render power buttons.
    @app.route('/api/servers', methods=['GET'])
    def api_list():
        servers = core.load_servers()
        out = {}
        for name, info in servers.items():
            row = {"host": info.get("host", ""), "controllable": can_control(name)}
            if role() == 'super':
                row["user"] = info.get("user", "")
            out[name] = row
        return jsonify({
            "servers": out,
            "authenticated": bool(session.get('logged_in')),
            "role": role() or "",
            "device": session.get('device', ""),
        })

    # clear the session (sign out)
    @app.route('/api/logout', methods=['POST'])
    def api_logout():
        session.clear()
        return jsonify({"ok": True})

    # get status for a specific server
    # Read-only power state is public: the page shows every device before any
    # password is entered. Changing power still requires a password.
    @app.route('/api/status/<name>', methods=['GET'])
    def api_status(name):
        servers = core.load_servers()
        if name not in servers:
            return jsonify({"error": "not found"}), 404
        stat = core.status(name) or "unknown"
        return jsonify({"name": name, "status": stat})

    # add server (super admin only)
    @app.route('/api/servers', methods=['POST'])
    @super_required
    def api_add():
        data = request.get_json(force=True, silent=True) or {}
        fields = ("name", "host", "user", "password")
        if not all(str(data.get(k) or "").strip() for k in fields):
            return jsonify({"error": "name/host/user/password are required"}), 400
        core.add_server(data['name'], data['host'], data['user'], data['password'])
        return jsonify({"ok": True}), 201

    # remove server (super admin only)
    @app.route('/api/servers/<name>', methods=['DELETE'])
    @super_required
    def api_remove(name):
        core.remove_server(name)
        return jsonify({"ok": True})

    # power action endpoint
    @app.route('/api/power/<name>/<action>', methods=['POST'])
    @login_required
    def api_power(name, action):
        if action not in ALLOWED_ACTIONS:
            return jsonify({"error": "unsupported action"}), 400
        servers = core.load_servers()
        if name not in servers:
            return jsonify({"error": "not found"}), 404
        if not can_control(name):
            return jsonify({"error": "forbidden"}), 403
        s = servers[name]
        result = core.run_ipmi(s['host'], s['user'], s['password'], ['chassis', 'power', action])
        return jsonify({"result": result})

    return app