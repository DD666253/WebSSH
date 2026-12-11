#!/usr/bin/env python3
"""WebSSH: a lightweight bridge between a browser terminal, WebSocket and SSH."""

import asyncio
import base64
import json
import os
import socket

import paramiko
from aiohttp import WSMsgType, web

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DEFAULT_PORT = 8022


async def ws_handler(request):
    ws = web.WebSocketResponse(heartbeat=20)
    await ws.prepare(request)

    loop = asyncio.get_running_loop()
    send_lock = asyncio.Lock()
    client = None
    channel = None
    reader_task = None

    async def send(obj):
        async with send_lock:
            if not ws.closed:
                await ws.send_str(json.dumps(obj))

    def cleanup():
        nonlocal client, channel, reader_task
        if reader_task is not None:
            reader_task.cancel()
            reader_task = None
        if channel is not None:
            try:
                channel.close()
            except Exception:
                pass
            channel = None
        if client is not None:
            try:
                client.close()
            except Exception:
                pass
            client = None

    async def reader():
        """Push SSH output to the browser continuously."""
        while channel is not None and not ws.closed:
            try:
                data = await loop.run_in_executor(None, channel.recv, 4096)
            except socket.timeout:
                await asyncio.sleep(0.05)
                continue
            except Exception:
                break
            if not data:
                break
            try:
                await send({
                    'type': 'output',
                    'data': base64.b64encode(data).decode('ascii')
                })
            except Exception:
                break
        if not ws.closed:
            try:
                await send({'type': 'closed', 'reason': 'SSH session ended'})
            except Exception:
                pass

    def connect_sync(ip, port, user, password):
        ssh = paramiko.SSHClient()
        ssh.set_missing_host_key_policy(paramiko.AutoAddPolicy())
        ssh.connect(
            ip,
            port=port,
            username=user,
            password=password,
            look_for_keys=False,
            allow_agent=False,
            timeout=20,
            banner_timeout=20,
            auth_timeout=20,
        )
        shell = ssh.invoke_shell()
        shell.settimeout(0.2)
        return ssh, shell

    try:
        async for msg in ws:
            if msg.type != WSMsgType.TEXT:
                if msg.type in (WSMsgType.ERROR, WSMsgType.CLOSE, WSMsgType.CLOSING):
                    break
                continue

            try:
                data = json.loads(msg.data)
            except Exception:
                continue

            mtype = data.get('type')

            if mtype == 'connect':
                cleanup()
                ip = str(data.get('ip') or '').strip()
                try:
                    port = int(data.get('port') or DEFAULT_PORT)
                except (TypeError, ValueError):
                    port = DEFAULT_PORT
                user = str(data.get('user') or 'root')
                password = str(data.get('pass') or '')

                if not ip:
                    await send({'type': 'error', 'message': 'Server IP is missing'})
                    continue

                try:
                    client, channel = await loop.run_in_executor(
                        None, connect_sync, ip, port, user, password
                    )
                except Exception as exc:
                    cleanup()
                    await send({
                        'type': 'error',
                        'message': '{}: {}'.format(type(exc).__name__, exc)
                    })
                    continue

                try:
                    channel.resize_pty(
                        width=int(data.get('cols') or 80),
                        height=int(data.get('rows') or 24),
                    )
                except Exception:
                    pass

                reader_task = asyncio.create_task(reader())
                await send({'type': 'connected'})

            elif mtype == 'input':
                if channel is not None:
                    try:
                        raw = base64.b64decode(data.get('data') or '')
                        if raw:
                            await loop.run_in_executor(None, channel.sendall, raw)
                    except Exception as exc:
                        await send({'type': 'closed', 'reason': str(exc)})

            elif mtype == 'resize':
                if channel is not None:
                    try:
                        channel.resize_pty(
                            width=int(data.get('cols') or 80),
                            height=int(data.get('rows') or 24),
                        )
                    except Exception:
                        pass

            elif mtype == 'disconnect':
                cleanup()

    finally:
        cleanup()

    return ws


async def index_handler(request):
    return web.FileResponse(os.path.join(BASE_DIR, 'index.html'))


app = web.Application()
app.router.add_get('/ws', ws_handler)
app.router.add_get('/', index_handler)
app.router.add_static('/', path=BASE_DIR, show_index=False)


if __name__ == '__main__':
    host = os.environ.get('WEBSSH_HOST', '0.0.0.0')
    port = int(os.environ.get('WEBSSH_PORT', '8000'))
    print('WebSSH started: http://{}:{}'.format(host, port), flush=True)
    web.run_app(app, host=host, port=port, print=None)
