"""Windows shortcuts run this module with the project-local pythonw interpreter."""

import ctypes
import json
import logging
import os
import sys
import threading
import time
import urllib.request
from pathlib import Path

sys.dont_write_bytecode = True
os.environ["OPENBLAS_NUM_THREADS"] = "1"
os.environ["OMP_NUM_THREADS"] = "1"
DATA = Path(os.environ.get("CX_DATA", Path(os.environ["LOCALAPPDATA"]) / "CORTEX-X" / "data"))
DATA.mkdir(parents=True, exist_ok=True)
stop_file = DATA / "stop.request"
url = "http://127.0.0.1:8746"
http = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def ready():
    try:
        with http.open(url + "/api/health", timeout=0.6) as res:
            return json.load(res).get("app") == "CORTEX X"
    except Exception:
        return False


def show(message):
    if "--quiet" not in sys.argv:
        ctypes.windll.user32.MessageBoxW(0, message, "CORTEX X", 64)


def main():
    if "--stop" in sys.argv:
        if ready():
            stop_file.touch()
            for _ in range(80):
                time.sleep(0.15)
                if not ready():
                    return
            show("The lab is still shutting down. Please retry in a moment.")
        return
    if ready():
        if "--quiet" not in sys.argv:
            os.startfile(url)
        return
    stop_file.unlink(missing_ok=True)
    import uvicorn

    from backend.server import PORT, app

    server = uvicorn.Server(
        uvicorn.Config(
            app,
            host="127.0.0.1",
            port=PORT,
            log_config=None,
            access_log=False,
            ws="websockets-sansio",
            timeout_graceful_shutdown=8,
        )
    )

    def monitor():
        while not server.started:
            time.sleep(0.1)
        if "--quiet" not in sys.argv:
            try:
                os.startfile(url)
            except OSError:
                show("Open " + url + " in your browser.")
        while not stop_file.exists():
            time.sleep(0.25)
        stop_file.unlink(missing_ok=True)
        server.should_exit = True

    threading.Thread(target=monitor, daemon=True).start()
    server.run()


if __name__ == "__main__":
    logging.basicConfig(
        filename=DATA / "server.log",
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(message)s",
    )
    try:
        main()
    except (Exception, SystemExit):
        logging.exception("Launcher failed")
        if ready() and "--quiet" not in sys.argv:
            os.startfile(url)
        else:
            show(f"Could not open the lab. Check port 8746 and {DATA / 'server.log'}.")
