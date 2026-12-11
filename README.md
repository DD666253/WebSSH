# WebSSH

A lightweight web-based SSH terminal. It bridges a browser terminal (xterm.js) to an SSH server through a WebSocket, so you can connect to any SSH host directly from your browser.

## Features

- Browser-based terminal powered by [xterm.js](https://xtermjs.org/) (loaded from CDN)
- WebSocket bridge between the front-end and the SSH client
- Password-based authentication
- Interactive prompts for username and password when they are omitted
- Terminal resize handling (PTY resize)
- Single Python back-end, no heavy framework required

## Requirements

- Python 3.8+
- Dependencies listed in `requirements.txt`:
  - `aiohttp >= 3.9`
  - `paramiko >= 3.3`

## Installation

```bash
pip install -r requirements.txt
```

## Running

```bash
# Option 1: start script
./start.sh

# Option 2: run the server directly
python3 server.py
```

Then open the printed address in your browser (default `http://0.0.0.0:8000`).

### Environment variables

| Variable      | Default   | Description                          |
|---------------|-----------|--------------------------------------|
| `WEBSSH_HOST` | `0.0.0.0` | Bind address for the web server      |
| `WEBSSH_PORT`| `8000`    | Port for the web server              |

## Usage

Once the page loads, a prompt appears:

```
Terminal ~ #
```

Use the connect command to reach an SSH server:

```
#ip <server-ip> port <port> [user <username>] [pass <password>]
```

- If `user` or `pass` is omitted, you will be asked for it step by step.
- The default SSH port used by the command is `8022`; pass `port 22` for the standard SSH port.

Examples:

```
#ip 192.168.1.10 port 22 user root
#ip 192.168.1.10 port 8022 user root pass 123456
```

The `Reconnect` button resets the session and returns to the connect prompt.

## Project structure

```
.
├── index.html                 # Web page shell (loads xterm.js from CDN)
├── app.js                     # Front-end terminal, command parser and WebSocket client
├── server.py                  # aiohttp back-end: HTTP + WebSocket + SSH bridge
├── style.css                  # Page styles
├── readme.css                 # Additional styles for the README
├── requirements.txt           # Python dependencies
└── start.sh                   # Convenience start script
```

The front-end terminal libraries are loaded from jsDelivr CDN:

- `xterm@5.3.0/lib/xterm.min.js`
- `xterm-addon-fit@0.8.0/lib/xterm-addon-fit.min.js`

## Security notes

- Passwords are sent over the WebSocket and used only to open the SSH connection.
- Do not expose this service to an untrusted network without TLS (HTTPS/WSS) and proper access control.
- Passwords written into the connect command appear in the browser session history; prefer interactive entry when possible.

## License

Released under the **GNU General Public License v3.0 (GPL-3.0)**. See [LICENSE](LICENSE) for the full license text.
