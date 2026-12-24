"""Serve only the production build. Accept paired, same-origin TLS WebSockets."""
import argparse
import asyncio
import os
from pathlib import Path
import secrets
import ssl

from aiohttp import web, WSMsgType

os.environ['OPENCV_IO_MAX_IMAGE_PIXELS'] = str(1280*1280)
from engine import Engine

DIST = Path(__file__).resolve().parents[1]/'dist'


def application(token):
    app = web.Application()
    capacity = asyncio.Semaphore(2)

    async def index(request):
        return web.FileResponse(DIST/'index.html')

    async def infer(request):
        if not request.secure or request.headers.get('Origin') != 'https://' + request.host:
            raise web.HTTPForbidden()
        ws = web.WebSocketResponse(max_msg_size=2_000_000, heartbeat=20, compress=False)
        await ws.prepare(request)
        engine = None
        try:
            config = await ws.receive_json(timeout=10)
            if not secrets.compare_digest(str(config.get('token','')), token) or capacity.locked():
                await ws.close(code=1008)
                return ws
            async with capacity:
                lite = bool(config.get('lite'))
                engine = await asyncio.to_thread(Engine, lite, bool(config.get('scene')), bool(config.get('multi')))
                await ws.send_json(dict(engine='Laptop CPU + '+('geometry' if lite else 'ONNX'), warning=''))
                while True:
                    msg = await ws.receive(timeout=300)
                    if msg.type != WSMsgType.BINARY:
                        break
                    await ws.send_json(await asyncio.to_thread(engine.run, msg.data))
        except (TimeoutError, ConnectionError):
            pass
        except Exception:
            if not ws.closed:
                await ws.send_json(dict(error='Laptop could not process the request'))
        finally:
            if engine:
                await asyncio.to_thread(engine.close)
            await ws.close()
        return ws

    app.router.add_get('/infer', infer)
    app.router.add_get('/', index)
    app.router.add_static('/', DIST, show_index=False)
    return app


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--host', default='127.0.0.1')
    parser.add_argument('--port', type=int, default=8443)
    parser.add_argument('--cert', required=True)
    parser.add_argument('--key', required=True)
    args = parser.parse_args()
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    ctx.load_cert_chain(args.cert, args.key)
    code = secrets.token_urlsafe(12)
    print('Pairing code', code, flush=True)
    web.run_app(application(code), host=args.host, port=args.port, ssl_context=ctx, access_log=None)
