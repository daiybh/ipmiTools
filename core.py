import json
import os
import subprocess

CONFIG_FILE = "servers.json"
DEFAULT_TIMEOUT = 30


def load_servers():
    try:
        with open(CONFIG_FILE, "r") as f:
            return json.load(f)
    except FileNotFoundError:
        return {}


def save_servers(servers):
    with open(CONFIG_FILE, "w") as f:
        json.dump(servers, f, indent=2)


def run_ipmi(host, user, password, command, timeout=DEFAULT_TIMEOUT):
    """Run ipmitool and return stdout (or an "error: ..." string).

    The BMC password is handed over through the IPMI_PASSWORD environment
    variable (-E) instead of -P, so it does not appear in the process
    argument list that other local users can read.
    """
    env = dict(os.environ)
    env["IPMI_PASSWORD"] = password
    args = ["ipmitool", "-I", "lanplus", "-H", host, "-U", user, "-E"] + list(command)
    try:
        result = subprocess.run(
            args,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=True,
            text=True,
            timeout=timeout,
            env=env,
        )
        return result.stdout.strip()
    except subprocess.TimeoutExpired:
        return "error: ipmitool timed out after %ss" % timeout
    except subprocess.CalledProcessError as e:
        return "error: %s" % ((e.stderr or "").strip())
    except FileNotFoundError:
        return "error: ipmitool not found in PATH"


def add_server(name, host, user, password):
    servers = load_servers()
    servers[name] = {"host": host, "user": user, "password": password}
    save_servers(servers)


def remove_server(name):
    servers = load_servers()
    if name in servers:
        del servers[name]
        save_servers(servers)


def power(name, action):
    servers = load_servers()
    if name not in servers:
        return None
    s = servers[name]
    return run_ipmi(s['host'], s['user'], s['password'], ["chassis", "power", action])


def status(name):
    servers = load_servers()
    if name not in servers:
        return None
    s = servers[name]
    return run_ipmi(s['host'], s['user'], s['password'], ["chassis", "power", "status"])