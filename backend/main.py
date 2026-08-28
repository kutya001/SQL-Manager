"""
backend/main.py
Compatibility wrapper for PyInstaller and launcher scripts (run.py).
Re-exports the FastAPI app from backend.app.main.
"""
from backend.app.main import app

__all__ = ["app"]
