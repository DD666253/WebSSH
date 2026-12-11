#!/bin/sh
# Start the WebSSH service
set -e
cd "$(dirname "$0")"
python3 -m pip install -q -r requirements.txt || true
exec python3 server.py
