import os
import sys

def get_resource_path(relative_path: str) -> str:
    if hasattr(sys, '_MEIPASS'):
        return os.path.join(sys._MEIPASS, relative_path)
    return os.path.abspath(relative_path)

def get_executable_dir() -> str:
    if getattr(sys, 'frozen', False):
        # Running as PyInstaller executable (e.g., dist/run.exe or from local server / network share)
        return os.path.dirname(os.path.abspath(sys.executable))
    
    # Running in development mode with python (project root where run.py and backend/ reside)
    return os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))

def get_app_data_dir() -> str:
    return get_executable_dir()

HISTORY_DB_NAME = "sqlmanager_history.db"
history_db_path = os.path.join(get_executable_dir(), HISTORY_DB_NAME)
static_dir = get_resource_path("static")
