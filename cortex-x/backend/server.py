import asyncio
import contextlib
import logging
import os
from pathlib import Path

from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from backend.lab import Lab
from ml.assistant import answer

PORT = 8746
HOST = f"127.0.0.1:{PORT}"
URL = "http://" + HOST
ROOT = Path(__file__).resolve().parents[1]
DATA = Path(
    os.environ.get("CX_DATA", Path(os.environ.get("LOCALAPPDATA", ".")) / "CORTEX-X" / "data")
)


@contextlib.asynccontextmanager
async def lifespan(app):
    global lab
    DATA.mkdir(parents=True, exist_ok=True)
    lab = Lab(DATA / "lab.sqlite")
    task = asyncio.create_task(lab.run())
    yield
    if lab.guide.active:
        lab.guide.pause()
        with contextlib.suppress(Exception):
            await asyncio.wait_for(lab.guide.task, timeout=6)
    task.cancel()
    with contextlib.suppress(asyncio.CancelledError):
        await task
    await lab.muse.close()
    lab.store.stop()
    lab.store.db.close()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.middleware("http")
async def scope(req: Request, call_next):
    if (
        req.headers.get("host") != HOST
        or req.headers.get("origin", URL) != URL
        or (req.method == "POST" and req.headers.get("x-cortex") != "local")
    ):
        return JSONResponse({"error": "Local requests only."}, status_code=403)
    res = await call_next(req)
    res.headers["Content-Security-Policy"] = (
        "default-src 'self'; style-src 'self' 'unsafe-inline'; "
        f"connect-src 'self' ws://{HOST}; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'"
    )
    res.headers["Cache-Control"] = "no-store"
    res.headers["X-Content-Type-Options"] = "nosniff"
    return res


@app.get("/api/health")
async def health():
    return {"app": "CORTEX X", "source": lab.source, "samples": lab.total}


@app.get("/api/sessions")
async def sessions():
    return lab.store.sessions()


@app.get("/api/export/{sid}")
async def export(sid: int):
    if not any(s["id"] == sid and sid != lab.store.active for s in lab.store.sessions()):
        return JSONResponse({"error": "Select a finished session."}, status_code=404)
    return StreamingResponse(
        lab.store.export(sid),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="CORTEX-X-{sid}.csv"'},
    )


class Command(BaseModel):
    value: str = Field(default="", max_length=500)


@app.post("/api/{action}")
async def control(action: str, command: Command):
    v = command.value
    try:
        if action == "ask":
            msg, link = answer(v, lab.state())
            return dict(msg=msg, link=link)
        if lab.busy:
            raise ValueError("Please wait for Bluetooth.")
        if action in ("guide", "movement"):
            lab.guide.start(v, movement=action == "movement")
            return lab.state()
        if action == "pause-guide":
            lab.guide.pause()
            return lab.state()
        if lab.guide.active or lab.guide.audio:
            raise ValueError("Pause the guided session first.")
        if action == "voice":
            await lab.guide.cue("check")
        elif action == "use-movement":
            lab.switchable()
            lab.guide.movement.install(v)
        elif action in ("use-guide", "restore"):
            lab.guide.install(action == "restore", v)
        elif action in ("scan", "connect", "simulate"):
            lab.switchable()
            if lab.source == "Muse 2" and action != "simulate":
                raise ValueError("Disconnect the active Muse before scanning.")
            lab.busy = {"scan": "Scanning", "connect": "Connecting", "simulate": "Disconnecting"}[
                action
            ]
            lab.warning = ""
            try:
                if action == "scan":
                    return {"devices": await lab.muse.scan()}
                if action == "simulate":
                    await lab.muse.close()
                    lab.reset("Simulation")
                else:
                    name = await asyncio.wait_for(lab.muse.connect(v, lab.receive), 26)
                    lab.reset("Muse 2", name)
            except Exception:
                logging.warning("BLE operation unsuccessful", exc_info=True)
                await lab.muse.close()
                raise ValueError(
                    "Bluetooth scan failed. Check Windows Bluetooth and permissions."
                    if action == "scan"
                    else "No verified four-channel stream. Close other Muse apps, restart the band and scan again."
                )
            finally:
                lab.busy = ""
        elif action == "mode" and v in ("cycle", "open", "closed") and lab.source == "Simulation":
            lab.mode = v
        elif action == "record" and lab.source != "Disconnected":
            lab.store.start(lab.source)
        elif action == "stop":
            lab.store.stop()
        elif action == "mark" and v in ("Event", "Eyes open", "Eyes closed", "Blink"):
            lab.store.mark(v)
        elif action == "trial":
            lab.begin()
        elif action == "cancel":
            lab.trial = None
        elif action == "reset" and lab.trial is None and lab.source != "Disconnected":
            lab.guide.back_up()
            lab.profile = dict(blocks=[], report=None)
            lab.store.save(lab.source, lab.profile)
            lab.clear_prediction()
            lab.model = None
            lab.warning = ""
        elif action == "train":
            lab.train(v)
        elif action == "dismiss":
            lab.warning = ""
        else:
            raise ValueError("Action unavailable for the current stream.")
        return lab.state()
    except ValueError as e:
        return JSONResponse({"error": str(e)}, status_code=400)


@app.websocket("/stream")
async def stream(ws: WebSocket):
    if ws.headers.get("origin") != URL or ws.headers.get("host") != HOST:
        await ws.close(code=1008)
        return
    await ws.accept()
    serial = last = gaps = -1
    try:
        while True:
            state = lab.state()
            reset = serial != lab.serial or gaps != lab.gaps or lab.total - last > len(lab.raw)
            count = len(lab.raw) if reset else lab.total - last
            serial, last, gaps = lab.serial, lab.total, lab.gaps
            await ws.send_json(
                dict(
                    state=state,
                    reset=reset,
                    trace=lab.filtered[-count:].round(2).tolist() if count else [],
                )
            )
            await asyncio.sleep(0.1)
    except (WebSocketDisconnect, RuntimeError, OSError):
        pass


app.mount("/", StaticFiles(directory=ROOT / "dist", html=True, check_dir=False), name="ui")
