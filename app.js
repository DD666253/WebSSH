(function () {
  'use strict';

  // ---------- Terminal initialization ----------
  const term = new Terminal({
    cursorBlink: true,
    fontFamily: 'Consolas, Menlo, "Courier New", monospace',
    fontSize: 13,
    theme: {
      background: '#1e1e1e',
      foreground: '#d4d4d4',
      cursor: '#d4d4d4'
    },
    cols: 80,
    rows: 12
  });

  let fitAddon = null;
  if (window.FitAddon && window.FitAddon.FitAddon) {
    fitAddon = new window.FitAddon.FitAddon();
    term.loadAddon(fitAddon);
  }
  term.open(document.getElementById('terminal'));
  if (fitAddon) {
    try { fitAddon.fit(); } catch (e) { /* container not ready yet */ }
  }

  // ---------- WebSocket ----------
  let ws = null;
  const outQueue = [];

  function initWS() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(proto + '//' + location.host + '/ws');

    ws.onopen = function () {
      while (outQueue.length) ws.send(outQueue.shift());
    };

    ws.onmessage = function (ev) {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (msg.type === 'output') {
        term.write(b64decode(msg.data));
      } else if (msg.type === 'connected') {
        stage = 'shell';
        term.write('\r\n');
        if (fitAddon) {
          try { fitAddon.fit(); } catch (e) { /* ignore */ }
        }
        send({ type: 'resize', cols: term.cols, rows: term.rows });
      } else if (msg.type === 'error') {
        term.write('\r\n\x1b[31m[Error] ' + (msg.message || 'Unknown error') + '\x1b[0m\r\n');
        reset();
      } else if (msg.type === 'closed') {
        term.write('\r\n[Connection closed] ' + (msg.reason || '') + '\r\n');
        reset();
      }
    };

    ws.onclose = function () {
      if (stage === 'shell') {
        term.write('\r\n[WebSocket disconnected]\r\n');
        reset();
      }
    };

    ws.onerror = function () {
      term.write('\r\n\x1b[31m[WebSocket connection failed]\x1b[0m\r\n');
    };
  }

  function send(obj) {
    const payload = JSON.stringify(obj);
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    } else {
      outQueue.push(payload);
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        initWS();
      }
    }
  }

  // ---------- Encoding (UTF-8 safe base64) ----------
  function b64encode(str) {
    return btoa(unescape(encodeURIComponent(str)));
  }

  function b64decode(b64) {
    return decodeURIComponent(escape(atob(b64)));
  }

  // ---------- Command-line state machine ----------
  let stage = 'command'; // command | user | pass | shell
  let buffer = '';
  let pending = {};

  function writeln(s) {
    term.write(s + '\r\n');
  }

  function prompt() {
    stage = 'command';
    buffer = '';
    term.write('Terminal ~ # ');
  }

  function welcome() {
    term.clear();
    writeln('\x1b[36mWebSSH  —  Terminal ~ #\x1b[0m');
    writeln('Connect: #ip <server-ip> port <port> [user <username>] [pass <password>]');
    writeln('Default port: 8022. If user / pass are omitted, you will be prompted step by step.');
    writeln('Example: #ip 192.168.1.10 port 8022 user root pass 123456');
    writeln('');
    prompt();
  }

  // Parse #ip <ip> port <port> [user <u>] [pass <p>]
  function parseCmd(line) {
    const res = { ip: null, port: 8022, user: null, pass: null };
    let s = line.trim()
      .replace(/^#\s*/, '')
      .replace(/\b(ip|port|user|pass)\b/gi, ' $1 ')
      .replace(/\s+/g, ' ')
      .trim();
    const parts = s.split(' ');
    const keys = { ip: 'ip', port: 'port', user: 'user', pass: 'pass' };
    for (let i = 0; i < parts.length; i++) {
      const k = keys[parts[i].toLowerCase()];
      if (k && i + 1 < parts.length) {
        const v = parts[++i];
        if (k === 'port') {
          const n = parseInt(v, 10);
          res.port = isNaN(n) ? 8022 : n;
        } else {
          res[k] = v;
        }
      }
    }
    return res;
  }

  function doConnect(params) {
    writeln('Connecting to ' + params.ip + ':' + params.port + ' ...');
    send({
      type: 'connect',
      ip: params.ip,
      port: params.port,
      user: params.user || 'root',
      pass: params.pass || '',
      cols: term.cols,
      rows: term.rows
    });
  }

  function handleEnter() {
    const line = buffer.trim();
    buffer = '';
    term.write('\r\n');

    if (stage === 'command') {
      const p = parseCmd(line);
      if (!p.ip) {
        writeln('\x1b[31mNo IP recognized. Format: #ip <IP> port <port> [user <username>] [pass <password>]\x1b[0m');
        prompt();
        return;
      }
      pending = p;
      if (!p.user) {
        stage = 'user';
        term.write('Username: ');
      } else if (!p.pass) {
        stage = 'pass';
        term.write('Password: ');
      } else {
        doConnect(p);
      }
    } else if (stage === 'user') {
      pending.user = line || 'root';
      stage = 'pass';
      term.write('Password: ');
    } else if (stage === 'pass') {
      pending.pass = line;
      doConnect(pending);
    }
  }

  function reset() {
    send({ type: 'disconnect' });
    pending = {};
    prompt();
  }

  // ---------- Keyboard input ----------
  term.onData(function (data) {
    if (stage === 'shell') {
      send({ type: 'input', data: b64encode(data) });
      return;
    }

    if (data === '\r') {
      handleEnter();
      return;
    }
    if (data === '\u007f') { // Backspace
      if (buffer.length > 0) {
        buffer = buffer.slice(0, -1);
        term.write('\b \b');
      }
      return;
    }
    if (data === '\u0003') { // Ctrl+C
      writeln('^C');
      reset();
      return;
    }
    if (data.charCodeAt(0) < 32) return; // ignore other control characters

    buffer += data;
    term.write(stage === 'pass' ? '*' : data);
  });

  // ---------- Resize ----------
  if (fitAddon) {
    window.addEventListener('resize', function () {
      try { fitAddon.fit(); } catch (e) { /* ignore */ }
      if (stage === 'shell') send({ type: 'resize', cols: term.cols, rows: term.rows });
    });
  }

  // ---------- Reconnect button ----------
  document.getElementById('reconnect').addEventListener('click', function () {
    reset();
    welcome();
  });

  initWS();
  welcome();
})();
