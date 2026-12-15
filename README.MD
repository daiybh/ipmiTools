# IPMI Tools Application

download ipmitools https://www.dannynieuwenhuis.nl/download-windows-ipmitool-exe-version-1-8-18/

This repository contains a simple command-line IPMI management tool implemented in Python.  
It provides the following functionality:

- Power **on**, **off**, or **reset** a single server via `ipmitool` commands
- **List** all configured servers
- Retrieve a server's **power status**

The application is intended to be packaged and deployed inside a Docker container for ease of distribution.

## Usage

1. Build the docker image:
   ```sh
   docker build -t ipmi-tools .
   ```

   If Docker Hub is timing out in your network, override the base image with a mirror:
   ```sh
   docker build --build-arg BASE_IMAGE=docker.m.daocloud.io/library/python:3.11-slim -t ipmi-tools .
   ```

   Or on Windows, use the batch file to build and export a tar package in one step:
   ```bat
   build-tar.bat
   ```

   You can also pass a custom base image and output tar path:
   ```bat
   build-tar.bat swr.cn-north-4.myhuaweicloud.com/ddn-k8s/docker.io/python:3.11-slim ipmi-tools-local.tar
   ```

2. (Optional) set an admin password and session secret before running:
   ```sh
   export ADMIN_PASSWORD=yourpass
   export SECRET_KEY=a_random_string
   ```
   Defaults are `adminX` and `devsecret`. They are only meant for local testing — always override both in production.

3. Run the container, mounting your `servers.json` and mapping the port:
   ```sh
   docker run -d \
     --name ipmi-app \
     -v $(pwd)/servers.json:/app/servers.json \
     -e ADMIN_PASSWORD=$ADMIN_PASSWORD \
     -p 5000:5000 \
     ipmi-tools
   ```
   When you visit `http://localhost:5000` you'll be prompted for the password.  Without logging in you can only view the server list; controls are enabled after authentication.
## Security notes

- `GET /api/servers` never returns the BMC password. Anonymous visitors only see the server name and host;
  the BMC user name is added after login. Power status, power actions, add and remove all require login.
- Only a fixed whitelist of chassis power actions (`on`, `off`, `reset`, `cycle`, `soft`, `status`, `diag`)
  is forwarded to `ipmitool`; anything else returns HTTP 400.
- The BMC password is passed through the `IPMI_PASSWORD` environment variable (`-E`) instead of `-P`, so it
  does not show up in the process argument list.
- `ipmitool` calls time out after 30 seconds instead of hanging a request forever.
- The password is still stored in plain text inside `servers.json`. That file is git-ignored; keep it readable
  only by the service account and never bake it into an image.
## Login model

- **Super password** — `ADMIN_PASSWORD` (default `adminX`). Unlocks every device and is the only role that can
  add or remove servers.
- **Per-device password** — taken from the optional `web_password` field of a server entry; when that field is
  missing it is derived from the last octet of the BMC address, e.g. `192.168.0.68` -> `admin68`.
  Logging in with it unlocks exactly one device.
- A device session sees the whole list but only gets power buttons for its own row; calling another device's
  `/api/status` or `/api/power` returns HTTP 403, and add/remove return 403 as well.

Note this is the *web page* password; the BMC credential stored in `servers.json` is a separate thing and is
never sent to the browser.