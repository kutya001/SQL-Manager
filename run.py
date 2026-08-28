import sys
import os
import webbrowser
import threading
import time
import uvicorn
# Импортируем app для явного указания зависимости PyInstaller
from backend.main import app

def open_browser():
    time.sleep(1.5)
    url = "http://127.0.0.1:8000"
    print(f"\n[Launcher] Opening browser at {url}...")
    webbrowser.open(url)

def kill_port_owner(port: int = 8000):
    if sys.platform == "win32":
        try:
            import subprocess
            res = subprocess.run(["netstat", "-ano"], capture_output=True, text=True, errors="replace")
            output = res.stdout or ""
            target = f":{port}"
            pids = set()
            for line in output.splitlines():
                if target in line and ("LISTENING" in line or "ESTABLISHED" in line):
                    parts = line.strip().split()
                    if len(parts) >= 5:
                        pid = parts[-1]
                        if pid.isdigit() and int(pid) > 0:
                            pids.add(int(pid))
            for pid in pids:
                print(f"[Launcher] Port {port} is occupied by PID {pid}. Terminating it defensively...")
                subprocess.run(["taskkill", "/F", "/PID", str(pid)], capture_output=True)
        except Exception as e:
            print(f"[Launcher Warning] Could not check or kill port owner: {e}")

def main():
    kill_port_owner(8000)
    
    print(f"Starting Database Schema Visualizer on http://127.0.0.1:8000")
    
    # Запуск потока для открытия браузера
    threading.Thread(target=open_browser, daemon=True).start()
    
    try:
        # Прямой запуск uvicorn без использования subprocess
        uvicorn.run("backend.main:app", host="127.0.0.1", port=8000, reload=False)
    except KeyboardInterrupt:
        print("\nStopping database schema visualizer...")
    except Exception as e:
        print(f"Error starting server: {e}")

if __name__ == "__main__":
    main()
