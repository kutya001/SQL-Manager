import os
import sys
import asyncio
import json
import time
import sqlite3
from datetime import datetime
from fastapi import FastAPI, HTTPException, Response, BackgroundTasks, Request
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, Response as FastAPIResponse
from sqlalchemy import create_engine, inspect, text

from pydantic import BaseModel

from backend.app.config import (
    get_resource_path,
    get_executable_dir,
    get_app_data_dir,
    history_db_path,
    static_dir
)
from backend.app.database.history import (
    init_history_db,
    log_connection_to_db as _log_conn,
    log_sql_to_db as _log_sql,
    log_action_to_db,
    get_custom_scripts,
    get_custom_script_by_id,
    create_custom_script,
    update_custom_script,
    delete_custom_script
)
from backend.app.database.connection import (
    get_engine,
    get_best_mssql_driver,
    mask_connection_string,
    convert_jdbc_to_sqlalchemy,
    change_database_in_conn_str,
    change_mssql_database
)
from backend.app.models.requests import (
    LogRequest,
    ScanRequest,
    ParametersRequest,
    ExecuteObjectRequest,
    IdeExecuteRequest,
    QueryPlanRequest,
    CustomScriptCreateRequest,
    CustomScriptUpdateRequest,
    CustomScriptSaveRequest,
    CustomScriptParamsRequest,
    CustomScriptExecuteRequest
)

def log_connection_to_db(connection_string: str, db_type: str, status: str):
    _log_conn(connection_string, db_type, status, mask_fn=mask_connection_string)

def log_sql_to_db(connection_string: str, query_sql: str, status: str, error_message: str = None, rows_affected: int = 0):
    _log_sql(connection_string, query_sql, status, error_message, rows_affected, mask_fn=mask_connection_string)

# Автоматическая инициализация БД истории при загрузке модуля
try:
    init_history_db(history_db_path)
except Exception as e:
    print(f"[History DB Init Warning] {e}")

app = FastAPI(title="Database Schema Visualizer")

@app.on_event("startup")
def startup_event():
    try:
        init_history_db(history_db_path)
    except Exception as e:
        print(f"[Startup History DB Warning] {e}")

@app.post("/api/log")
def log_frontend_action(req: LogRequest):
    dt = datetime.now().strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]
    print(f"[{dt}] [FRONTEND ACTION] {req.level}: {req.message}")
    return {"success": True}

@app.middleware("http")
async def log_actions_middleware(request: Request, call_next):
    path = request.url.path
    method = request.method
    
    # Skip logging non-API paths or /api/log
    if not path.startswith("/api") or path == "/api/log":
        return await call_next(request)
        
    start_time = time.time()
    start_dt = datetime.now().strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]
    
    # Mask query parameters to ensure passwords / connection strings are never leaked in logs
    raw_query_params = dict(request.query_params)
    query_params = {}
    for k, v in raw_query_params.items():
        if k in ("connection_string", "pwd", "password"):
            query_params[k] = mask_connection_string(v)
        else:
            query_params[k] = mask_connection_string(str(v)) if ("password" in str(v).lower() or "pwd" in str(v).lower()) else v
    
    print(f"\n[{start_dt}] [ACTION INPUT] {method} {path}")
    if query_params:
        print(f"  Query Params: {json.dumps(query_params, ensure_ascii=False)}")

    try:
        response = await call_next(request)
    except Exception as e:
        end_dt = datetime.now().strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]
        clean_err = extract_clean_db_error(e)
        print(f"[{end_dt}] [ACTION ERROR] {method} {path} -> Exception: {clean_err}")
        raise e

    duration = (time.time() - start_time) * 1000
    end_dt = datetime.now().strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]

    print(f"[{end_dt}] [ACTION OUTPUT] {method} {path} -> Status {response.status_code} (Duration: {duration:.2f}ms)")
    return response

main_loop = None
scan_progress_queues = set()

def publish_scan_progress(msg: str):
    global main_loop
    if main_loop:
        for q in list(scan_progress_queues):
            try:
                main_loop.call_soon_threadsafe(q.put_nowait, msg)
            except Exception:
                pass

@app.on_event("startup")
def startup_event():
    global main_loop
    main_loop = asyncio.get_event_loop()

@app.get("/api/files/scan-progress")
async def scan_progress():
    q = asyncio.Queue()
    scan_progress_queues.add(q)
    
    async def event_generator():
        try:
            while True:
                try:
                    msg = await asyncio.wait_for(q.get(), timeout=5.0)
                    yield f"data: {msg}\n\n"
                    if msg == "Завершено!" or msg.startswith("Ошибка"):
                        break
                except asyncio.TimeoutError:
                    yield "data: ping\n\n"
        finally:
            scan_progress_queues.remove(q)
            
    from fastapi.responses import StreamingResponse
    return StreamingResponse(event_generator(), media_type="text/event-stream")

@app.post("/api/files/scan-now")
def scan_now_endpoint(req: ScanRequest, background_tasks: BackgroundTasks):
    try:
        conn_settings = sqlite3.connect(history_db_path)
        try:
            cursor_settings = conn_settings.cursor()
            cursor_settings.execute("SELECT key, value FROM file_search_settings")
            settings = {row[0]: row[1] for row in cursor_settings.fetchall()}
        finally:
            conn_settings.close()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
        
    def do_async_scan():
        try:
            publish_scan_progress("Инициализация подключения к базе данных...")
            db_objects = {}
            conn_str = req.connection_string.strip()
            conn_str = convert_jdbc_to_sqlalchemy(conn_str)
            if not conn_str.startswith("sqlite") and req.database_name:
                conn_str = change_database_in_conn_str(conn_str, req.database_name)
                
            engine = get_engine(conn_str)
            db_type = engine.dialect.name
            
            publish_scan_progress("Чтение таблиц и представлений...")
            insp = inspect(engine)
            schema = req.schema_name or ("dbo" if db_type == "mssql" else "main")
            
            tables_list = insp.get_table_names(schema=schema)
            views_list = insp.get_view_names(schema=schema)
            
            for t in tables_list:
                db_objects[t] = "table"
            for v in views_list:
                db_objects[v] = "view"
                
            if db_type == "mssql":
                publish_scan_progress("Чтение процедур, функций, триггеров и индексов...")
                with engine.connect() as conn:
                    # Procedures
                    res_p = conn.execute(text("SELECT name FROM sys.objects WHERE type = 'P' AND schema_id = SCHEMA_ID(:s)"), {"s": schema})
                    for r in res_p:
                        db_objects[r[0]] = "procedure"
                    # Functions
                    res_f = conn.execute(text("SELECT name FROM sys.objects WHERE type IN ('FN', 'IF', 'TF', 'FS', 'FT') AND schema_id = SCHEMA_ID(:s)"), {"s": schema})
                    for r in res_f:
                        db_objects[r[0]] = "function"
                    # Triggers
                    res_t = conn.execute(text("SELECT t.name FROM sys.triggers t JOIN sys.objects o ON t.parent_id = o.object_id WHERE o.schema_id = SCHEMA_ID(:s)"), {"s": schema})
                    for r in res_t:
                        db_objects[r[0]] = "trigger"
                    # Indexes
                    res_i = conn.execute(text("SELECT name FROM sys.indexes WHERE name IS NOT NULL"))
                    for r in res_i:
                        db_objects[r[0]] = "index"
                        
            run_file_scan(
                connection_string=req.connection_string,
                database_name=req.database_name or "default",
                db_objects=db_objects,
                settings=settings
            )
        except Exception as e:
            publish_scan_progress(f"Ошибка во время сканирования: {str(e)}")
            publish_scan_progress("Завершено!")
            
    background_tasks.add_task(do_async_scan)
    return {"success": True}

# Определение динамического пути к папке static
static_dir = get_resource_path("static")

# Создаем директории локально, только если приложение запущено не из `.exe`
if not hasattr(sys, '_MEIPASS'):
    os.makedirs("static", exist_ok=True)
    os.makedirs("static/css", exist_ok=True)
    os.makedirs("static/js", exist_ok=True)

try:
    import pyodbc
except ImportError:
    pyodbc = None

def get_best_mssql_driver() -> str:
    if pyodbc is None:
        return "SQL Server"
    try:
        drivers = pyodbc.drivers()
        for d in ["ODBC Driver 18 for SQL Server", "ODBC Driver 17 for SQL Server", "SQL Server Native Client 11.0", "SQL Server"]:
            if d in drivers:
                return d
    except Exception:
        pass
    return "SQL Server"

def extract_clean_db_error(err: Exception) -> str:
    err_str = str(err)
    if not err_str:
        return "Неизвестная ошибка выполнения запроса"
    
    # 1. Extract SQL Server specific error message from ODBC format: [SQL Server]Message text. (code)
    sql_server_matches = re.findall(r'\[SQL Server\](.*?)(?:\(\d+\)|$)', err_str, re.DOTALL)
    if sql_server_matches:
        cleaned_msgs = [m.strip().rstrip(' .') for m in sql_server_matches if m.strip()]
        if cleaned_msgs:
            return '. '.join(cleaned_msgs)
            
    # 2. Extract SQLite / Postgres / MySQL messages
    sa_match = re.search(r'\([a-zA-Z0-9_.]+\)\s+(.*?)(?:\[SQL:|$)', err_str, re.DOTALL)
    if sa_match and sa_match.group(1).strip():
        return sa_match.group(1).strip()
        
    # 3. Strip [SQL: ...] trailer from SQLAlchemy exceptions
    sql_trailer = err_str.find("[SQL:")
    if sql_trailer != -1:
        return err_str[:sql_trailer].strip()
        
    return err_str

def mask_connection_string(conn_str: str) -> str:
    if not conn_str:
        return ""
    masked = str(conn_str)
    # 1. URL pattern: protocol://user:password@host
    url_pattern = re.compile(r'([a-zA-Z0-9\+]+://)([^:/]+):([^@/]+)(@)')
    masked = url_pattern.sub(r'\1\2:******\4', masked)
    
    # 2. Plain & URL-encoded password/pwd parameters
    attr_pattern = re.compile(r'((?:password|pwd)(?:\s*=\s*|%3D))([^;&%]+)', re.IGNORECASE)
    masked = attr_pattern.sub(r'\1******', masked)
    
    return masked

def convert_jdbc_to_sqlalchemy(jdbc_str: str) -> str:
    import urllib.parse
    
    # 0. Нормализация обратных слэшей для SQLite строк подключения
    lower_str = jdbc_str.lower()
    if lower_str.startswith("sqlite://") or lower_str.startswith("sqlite+pysqlite://"):
        return jdbc_str.replace("\\", "/")
        
    # 1. Обработка JDBC SQLite URL
    if lower_str.startswith("jdbc:sqlite://"):
        path = jdbc_str[len("jdbc:sqlite://"):]
        return f"sqlite:///{os.path.abspath(path).replace('\\', '/')}"
    elif lower_str.startswith("jdbc:sqlite:"):
        path = jdbc_str[len("jdbc:sqlite:"):]
        return f"sqlite:///{os.path.abspath(path).replace('\\', '/')}"
        
    # 2. Обработка обычного файла/пути SQLite
    if os.path.exists(jdbc_str) or any(lower_str.endswith(ext) for ext in [".db", ".sqlite", ".sqlite3"]):
        # Но только если это не URI других СУБД
        if not any(lower_str.startswith(p) for p in ["postgresql", "mysql", "oracle", "mssql", "jdbc:"]):
            return f"sqlite:///{os.path.abspath(jdbc_str).replace('\\', '/')}"
            
    # 3. Автоматическое добавление драйверов SQLAlchemy для известных СУБД
    if lower_str.startswith("postgresql://"):
        return "postgresql+psycopg2" + jdbc_str[len("postgresql"):]
    elif lower_str.startswith("mysql://"):
        return "mysql+pymysql" + jdbc_str[len("mysql"):]
    elif lower_str.startswith("oracle://"):
        return "oracle+oracledb" + jdbc_str[len("oracle"):]
    
    # If the user inputs a hostname only (e.g. kgbismanast), auto-wrap it into JDBC format
    if not (lower_str.startswith("sqlite") or 
            lower_str.startswith("postgresql") or 
            lower_str.startswith("mysql") or 
            lower_str.startswith("oracle") or 
            lower_str.startswith("mssql") or
            lower_str.startswith("jdbc:") or
            os.path.exists(jdbc_str) or 
            jdbc_str.endswith(".db") or 
            jdbc_str.endswith(".sqlite") or 
            jdbc_str.endswith(".sqlite3")):
        jdbc_str = f"jdbc:sqlserver://;serverName={jdbc_str};"

    if not jdbc_str.startswith("jdbc:sqlserver://"):
        return jdbc_str
        
    if pyodbc is None:
        raise HTTPException(
            status_code=400,
            detail="Драйвер pyodbc не установлен на этом компьютере. Подключение к MS SQL Server недоступно. Используйте SQLite (Demo) или установите pyodbc (для этого на Python 3.14 требуются C++ Build Tools, либо используйте стабильную версию Python 3.10-3.12)."
        )
        
    conn_info = jdbc_str[len("jdbc:sqlserver://"):]
    parts = conn_info.split(";")
    
    properties = {}
    host_port = ""
    
    first_part = parts[0].strip()
    if first_part and "=" not in first_part:
        host_port = first_part
        
    for part in parts:
        part = part.strip()
        if not part or "=" not in part:
            continue
        split_part = part.split("=", 1)
        if len(split_part) == 2:
            key, val = split_part
            properties[key.lower().strip()] = val.strip()
            
    host = properties.get("servername") or properties.get("server") or host_port
    if not host:
        host = "localhost"
        
    port = properties.get("port") or properties.get("portnumber")
    if not port and ":" in host:
        host, port = host.split(":", 1)
        
    database = properties.get("databasename") or properties.get("database") or ""
    user = properties.get("user") or properties.get("username") or ""
    password = properties.get("password") or ""
    
    integrated_security = properties.get("integratedsecurity") == "true"
    
    # Dynamically detect the best driver if not specified
    driver = properties.get("driver") or get_best_mssql_driver()
    if not driver.startswith("{"):
        driver = f"{{{driver}}}"
        
    # Compile ODBC connection string components
    odbc_parts = []
    odbc_parts.append(f"Driver={driver}")
    
    server_val = f"{host},{port}" if port else host
    odbc_parts.append(f"Server={server_val}")
    
    if database:
        odbc_parts.append(f"Database={database}")
        
    if user:
        odbc_parts.append(f"Uid={user}")
        if password:
            odbc_parts.append(f"Pwd={password}")
    else:
        odbc_parts.append("Trusted_Connection=yes")
        
    odbc_parts.append("TrustServerCertificate=yes")
    
    odbc_conn_str = ";".join(odbc_parts) + ";"
    encoded_odbc = urllib.parse.quote_plus(odbc_conn_str)
    
    return f"mssql+pyodbc:///?odbc_connect={encoded_odbc}"

def change_database_in_conn_str(conn_str: str, db_name: str) -> str:
    if conn_str.startswith("sqlite://") or conn_str.startswith("sqlite+pysqlite://"):
        return conn_str
        
    if "odbc_connect=" in conn_str:
        import urllib.parse
        parsed = urllib.parse.urlparse(conn_str)
        query_params = urllib.parse.parse_qs(parsed.query)
        odbc_conn_str = urllib.parse.unquote_plus(query_params["odbc_connect"][0])
        
        parts = odbc_conn_str.split(";")
        new_parts = []
        database_found = False
        for part in parts:
            part_strip = part.strip()
            if not part_strip:
                continue
            if part_strip.lower().startswith("database="):
                new_parts.append(f"Database={db_name}")
                database_found = True
            else:
                new_parts.append(part)
        if not database_found:
            new_parts.append(f"Database={db_name}")
            
        new_odbc_str = ";".join(new_parts) + ";"
        encoded_odbc = urllib.parse.quote_plus(new_odbc_str)
        return f"mssql+pyodbc:///?odbc_connect={encoded_odbc}"
    else:
        from sqlalchemy.engine.url import make_url
        try:
            url = make_url(conn_str)
            url = url.set(database=db_name)
            return str(url)
        except Exception:
            return conn_str

change_mssql_database = change_database_in_conn_str

from pathlib import Path

ENCODINGS_TO_TRY = ("utf-8-sig", "utf-8", "cp1251", "cp1252", "latin-1")

def get_file_hash(filepath: str) -> str:
    try:
        import hashlib
        h = hashlib.sha256()
        with open(filepath, "rb") as f:
            for chunk in iter(lambda: f.read(65536), b""):
                h.update(chunk)
        return h.hexdigest()
    except Exception:
        return ""

def read_text(path: Path):
    for enc in ENCODINGS_TO_TRY:
        try:
            return path.read_text(encoding=enc)
        except (UnicodeDecodeError, UnicodeError):
            continue
        except Exception:
            return None
    return None

def file_extension(fn: str) -> str:
    if fn.lower().endswith(".designer.cs"):
        return ".designer.cs"
    return Path(fn).suffix.lower()

def run_file_scan(connection_string: str, database_name: str, db_objects: dict, settings: dict):
    import re
    import sqlite3
    from pathlib import Path
    from concurrent.futures import ThreadPoolExecutor
    import threading
    
    scan_dir = settings.get("scan_dir", "").strip()
    if not scan_dir or not os.path.exists(scan_dir):
        publish_scan_progress("Ошибка: Папка для сканирования не настроена или не существует.")
        publish_scan_progress("Завершено!")
        return [], []
        
    publish_scan_progress(f"Запуск сканирования папки: {scan_dir}")
    ext_list = set(e.strip().lower() for e in settings.get("file_extensions", "").split(",") if e.strip())
    exclude_dirs = set(d.strip().lower() for d in settings.get("exclude_dirs", "").split(",") if d.strip())
    
    # 1. Build bare name to full name mapping
    bare_to_full = {}
    for full_name, obj_type in db_objects.items():
        bare_name = full_name.split(".")[-1].strip("[]").lower()
        if bare_name:
            bare_to_full[bare_name] = (full_name, obj_type)
            
    if not bare_to_full:
        publish_scan_progress("Завершено! Объектов БД не обнаружено.")
        return [], []
        
    # Compile regex pattern using a non-capturing group to avoid group limit issues
    escaped_names = [re.escape(name) for name in bare_to_full.keys()]
    pattern_str = r'\b(?:' + '|'.join(escaped_names) + r')\b'
    combined_pattern = re.compile(pattern_str, re.IGNORECASE)
    
    # 2. Walk directory to find candidate files
    candidate_files = []
    scan_path = Path(scan_dir)
    for dirpath, dirnames, filenames in os.walk(scan_path):
        # Exclude directories
        dirnames[:] = [d for d in dirnames if d.lower() not in exclude_dirs]
        for fn in filenames:
            suffix = file_extension(fn)
            if suffix in ext_list:
                candidate_files.append(Path(dirpath) / fn)
                
    publish_scan_progress(f"Найдено файлов для проверки расширения: {len(candidate_files)}")
    
    # 3. Load DB hashes
    conn = sqlite3.connect(history_db_path)
    try:
        cursor = conn.cursor()
        cursor.execute("SELECT file_path, sha256 FROM file_hashes")
        db_hashes = {row[0]: row[1] for row in cursor.fetchall()}
        
        # Check if files were deleted
        files_on_disk_set = set(str(f.resolve()) for f in candidate_files)
        deleted_files = [f for f in db_hashes.keys() if f not in files_on_disk_set]
        if deleted_files:
            publish_scan_progress(f"Удаление записей об отсутствующих файлах ({len(deleted_files)})...")
            for df in deleted_files:
                cursor.execute("DELETE FROM file_hashes WHERE file_path = ?", (df,))
                cursor.execute("DELETE FROM file_object_matches WHERE file_path = ?", (df,))
            conn.commit()
            
        # 4. Hash files and identify modified/new files
        files_to_scan = []
        for fp in candidate_files:
            fp_str = str(fp.resolve())
            f_hash = get_file_hash(fp_str)
            if fp_str not in db_hashes or db_hashes[fp_str] != f_hash:
                files_to_scan.append((fp_str, fp, f_hash))
                
        total_to_scan = len(files_to_scan)
        publish_scan_progress(f"Файлов для детального анализа (новые/измененные): {total_to_scan}")
        
        scanned_counter = 0
        counter_lock = threading.Lock()
        
        # 5. Scan modified/new files
        def scan_single_file(fp_str, fp_path, f_hash):
            nonlocal scanned_counter
            text = read_text(fp_path)
            
            with counter_lock:
                scanned_counter += 1
                if scanned_counter % 20 == 0 or scanned_counter == total_to_scan:
                    publish_scan_progress(f"Сканирование: {scanned_counter} из {total_to_scan}...")
                    
            if text is None:
                return fp_str, f_hash, []
                
            file_matches = []
            try:
                rel_path = fp_path.relative_to(scan_path)
                parts = rel_path.parts
                if len(parts) > 1:
                    module_name = parts[0]
                else:
                    module_name = "Main"
            except Exception:
                module_name = "Unknown"
                
            lines = text.splitlines()
            for idx, line in enumerate(lines, 1):
                for match in combined_pattern.finditer(line):
                    matched_word = match.group(0).lower()
                    if matched_word in bare_to_full:
                        full_name, obj_type = bare_to_full[matched_word]
                        file_matches.append({
                            "object_name": full_name,
                            "object_type": obj_type,
                            "module_name": module_name,
                            "file_path": fp_str,
                            "line_number": idx,
                            "line_text": line.strip()[:500]
                        })
            return fp_str, f_hash, file_matches

        # Run scanning in parallel threads
        if files_to_scan:
            with ThreadPoolExecutor(max_workers=8) as executor:
                futures = [executor.submit(scan_single_file, fp_str, fp, fh) for fp_str, fp, fh in files_to_scan]
                for fut in futures:
                    try:
                        fp_str, f_hash, file_matches = fut.result()
                        cursor.execute("DELETE FROM file_object_matches WHERE file_path = ?", (fp_str,))
                        for m in file_matches:
                            cursor.execute("""
                                INSERT INTO file_object_matches 
                                (connection_string, database_name, object_name, object_type, module_name, file_path, line_number, line_text)
                                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                            """, (connection_string, database_name, m["object_name"], m["object_type"], m["module_name"], m["file_path"], m["line_number"], m["line_text"]))
                        cursor.execute("INSERT OR REPLACE INTO file_hashes (file_path, sha256, last_scanned) VALUES (?, ?, datetime('now', 'localtime'))", (fp_str, f_hash))
                    except Exception:
                        pass
            conn.commit()
        else:
            publish_scan_progress("Все файлы соответствуют кэшу хешей.")
            
        # 6. Read all matches for current database
        publish_scan_progress("Сбор результатов анализа...")
        cursor.execute("""
            SELECT object_name, object_type, module_name, file_path, line_number, line_text
            FROM file_object_matches
            WHERE connection_string = ? AND database_name = ?
        """, (connection_string, database_name))
        all_matches = [{"object": r[0], "object_type": r[1], "module": r[2], "file": r[3], "line": r[4], "text": r[5]} for r in cursor.fetchall()]
    finally:
        conn.close()
    
    files = sorted(list(set(m["file"] for m in all_matches)))
    publish_scan_progress(f"Анализ завершен успешно! Найдено файлов: {len(files)}")
    publish_scan_progress("Завершено!")
    return files, all_matches

@app.post("/api/connect")
def connect_server(req: ScanRequest):
    conn_str = req.connection_string.strip()
    conn_str = convert_jdbc_to_sqlalchemy(conn_str)
    
    # Проверка SQLite
    is_sqlite = False
    for prefix in ["sqlite://", "sqlite+pysqlite://"]:
        if conn_str.startswith(prefix):
            is_sqlite = True
            break
            
    if is_sqlite:
        db_path = conn_str
        for prefix in ("sqlite+pysqlite:///", "sqlite+pysqlite://", "sqlite:///", "sqlite://"):
            if db_path.startswith(prefix):
                db_path = db_path[len(prefix):]
                break
                
        # Создаем родительскую директорию, если она не существует
        parent_dir = os.path.dirname(db_path)
        if parent_dir:
            try:
                os.makedirs(parent_dir, exist_ok=True)
            except Exception:
                pass
                
        # Реальная проверка подключения к SQLite
        try:
            conn = sqlite3.connect(db_path)
            conn.close()
        except Exception as e:
            log_connection_to_db(conn_str, "sqlite", f"failed: {str(e)}")
            raise HTTPException(
                status_code=400,
                detail=f"Не удалось открыть файл базы данных SQLite: {str(e)}"
            )
            
        log_connection_to_db(conn_str, "sqlite", "success")
        log_action_to_db("connect", f"Успешное подключение к SQLite базе {os.path.basename(db_path)}")
        return {
            "success": True,
            "connection_string": conn_str,
            "databases": ["main"],
            "default_database": "main",
            "db_type": "sqlite"
        }
        
    try:
        if conn_str.startswith("mssql") and "driver=" not in conn_str.lower() and "odbc_connect=" not in conn_str.lower():
            best_driver = get_best_mssql_driver()
            separator = "&" if "?" in conn_str else "?"
            conn_str = f"{conn_str}{separator}driver={best_driver.replace(' ', '+')}"
            if "trustservercertificate=" not in conn_str.lower():
                conn_str = f"{conn_str}&TrustServerCertificate=yes"
                
        engine = create_engine(conn_str)
        with engine.connect() as conn:
            db_type = engine.dialect.name
            databases = []
            default_db = ""
            
            if db_type == "mssql":
                db_result = conn.exec_driver_sql(
                    "SELECT name FROM sys.databases WHERE name NOT IN ('tempdb', 'model', 'msdb') ORDER BY name"
                )
                databases = [row[0] for row in db_result]
                default_db = conn.exec_driver_sql("SELECT DB_NAME()").scalar()
            elif db_type == "postgresql":
                db_result = conn.exec_driver_sql(
                    "SELECT datname FROM pg_database WHERE datistemplate = false ORDER BY datname"
                )
                databases = [row[0] for row in db_result]
                default_db = conn.exec_driver_sql("SELECT current_database()").scalar()
            elif db_type == "mysql":
                db_result = conn.exec_driver_sql("SHOW DATABASES")
                databases = [row[0] for row in db_result]
                default_db = conn.exec_driver_sql("SELECT DATABASE()").scalar()
            elif db_type == "oracle":
                db_result = conn.exec_driver_sql(
                    "SELECT username FROM all_users WHERE username NOT IN ('SYS', 'SYSTEM', 'OUTLN', 'XS$NULL', 'APEX_040200', 'DBSNMP', 'FLOWS_FILES', 'MDSYS', 'ORDSYS', 'XDB', 'WMSYS', 'APPQOSSYS', 'CTXSYS') ORDER BY username"
                )
                databases = [row[0] for row in db_result]
                default_db = conn.exec_driver_sql("SELECT sys_context('userenv', 'current_schema') FROM dual").scalar()
            else:
                databases = ["default"]
                default_db = "default"
                
            log_connection_to_db(conn_str, db_type, "success")
            log_action_to_db("connect", f"Успешное подключение к {db_type} базе {default_db}")
            return {
                "success": True,
                "connection_string": conn_str,
                "databases": databases,
                "default_database": default_db,
                "db_type": db_type
            }
    except Exception as e:
        log_connection_to_db(conn_str, "unknown", f"failed: {str(e)}")
        raise HTTPException(
            status_code=500,
            detail=f"Connection failed: {str(e)}"
        )

class SchemasRequest(BaseModel):
    connection_string: str
    database_name: str

@app.post("/api/schemas")
def get_schemas(req: SchemasRequest):
    conn_str = req.connection_string.strip()
    conn_str = convert_jdbc_to_sqlalchemy(conn_str)
    
    if req.database_name:
        conn_str = change_database_in_conn_str(conn_str, req.database_name)
        
    if conn_str.startswith("sqlite://"):
        return {
            "success": True,
            "schemas": ["main"],
            "default_schema": "main"
        }
        
    try:
        engine = create_engine(conn_str)
        inspector = inspect(engine)
        schemas = inspector.get_schema_names()
        
        default_schema = ""
        db_type = engine.dialect.name
        if db_type == "mssql":
            if "dbo" in schemas:
                schemas.remove("dbo")
                schemas = ["dbo"] + sorted(schemas)
            else:
                schemas = sorted(schemas)
            default_schema = "dbo"
        elif db_type == "postgresql":
            default_schema = "public"
        elif db_type == "oracle":
            default_schema = req.database_name if req.database_name in schemas else (schemas[0] if schemas else "")
        elif db_type == "mysql":
            if req.database_name:
                schemas = [req.database_name]
            default_schema = req.database_name if req.database_name else (schemas[0] if schemas else "")
        else:
            default_schema = schemas[0] if schemas else ""
            
        return {
            "success": True,
            "connection_string": conn_str,
            "schemas": schemas,
            "default_schema": default_schema
        }
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Failed to fetch schemas: {str(e)}"
        )

def get_cached_file_matches(connection_string: str = "", database_name: str = ""):
    conn = sqlite3.connect(history_db_path)
    try:
        cursor = conn.cursor()
        rows = []
        
        # 1. Try matching by database_name (case-insensitive)
        if database_name:
            cursor.execute("""
                SELECT object_name, object_type, module_name, file_path, line_number, line_text
                FROM file_object_matches
                WHERE LOWER(database_name) = LOWER(?)
            """, (database_name.strip(),))
            rows = cursor.fetchall()
            
        # 2. If no rows by database_name, try by connection_string
        if not rows and connection_string:
            cursor.execute("""
                SELECT object_name, object_type, module_name, file_path, line_number, line_text
                FROM file_object_matches
                WHERE connection_string = ?
            """, (connection_string.strip(),))
            rows = cursor.fetchall()
            
        # 3. If still no rows, fetch all matches in the database
        if not rows:
            cursor.execute("""
                SELECT object_name, object_type, module_name, file_path, line_number, line_text
                FROM file_object_matches
            """)
            rows = cursor.fetchall()
            
        all_matches = [{"object": r[0], "object_type": r[1], "module": r[2], "file": r[3], "line": r[4], "text": r[5]} for r in rows]
        files = sorted(list(set(m["file"] for m in all_matches)))
        return files, all_matches
    except Exception as e:
        print(f"Error fetching cached file matches: {e}")
        return [], []
    finally:
        conn.close()

@app.post("/api/scan")
def scan_database(req: ScanRequest):
    conn_str = req.connection_string.strip()
    conn_str = convert_jdbc_to_sqlalchemy(conn_str)
    
    if req.database_name:
        conn_str = change_database_in_conn_str(conn_str, req.database_name)
    
    # If standard mssql URL is used and doesn't specify a driver, auto-inject the best available driver
    if conn_str.startswith("mssql") and "driver=" not in conn_str.lower() and "odbc_connect=" not in conn_str.lower():
        best_driver = get_best_mssql_driver()
        separator = "&" if "?" in conn_str else "?"
        conn_str = f"{conn_str}{separator}driver={best_driver.replace(' ', '+')}"
        if "trustservercertificate=" not in conn_str.lower():
            conn_str = f"{conn_str}&TrustServerCertificate=yes"
            
    # Simple sanitization/formatting for SQLite file path
    if not (any(conn_str.startswith(prefix) for prefix in ["sqlite://", "postgresql", "mysql", "oracle", "mssql", "sqlite+pysqlite://"])):
        if os.path.exists(conn_str) or conn_str.endswith(".db") or conn_str.endswith(".sqlite") or conn_str.endswith(".sqlite3"):
            abs_path = os.path.abspath(conn_str).replace("\\", "/")
            conn_str = f"sqlite:///{abs_path}"
        else:
            raise HTTPException(
                status_code=400, 
                detail="Invalid connection string. Provide a database file path or a SQLAlchemy URL."
            )
            
    # Автоматическое создание папки для SQLite, если путь валидный
    is_sqlite_scan = False
    for prefix in ["sqlite://", "sqlite+pysqlite://"]:
        if conn_str.startswith(prefix):
            is_sqlite_scan = True
            break
    if is_sqlite_scan:
        db_path = conn_str
        for prefix in ("sqlite+pysqlite:///", "sqlite+pysqlite://", "sqlite:///", "sqlite://"):
            if db_path.startswith(prefix):
                db_path = db_path[len(prefix):]
                break
        parent_dir = os.path.dirname(db_path)
        if parent_dir:
            try:
                os.makedirs(parent_dir, exist_ok=True)
            except Exception:
                pass
            
    try:
        engine = get_engine(conn_str)
        db_type = engine.dialect.name
        
        # Determine schema
        schema_name = req.schema_name.strip() if req.schema_name else None
        if not schema_name:
            if db_type == "mssql":
                schema_name = "dbo"
            elif db_type == "postgresql":
                schema_name = "public"
            elif db_type == "sqlite":
                schema_name = "main"
                
        tables_data = []
        relationships_data = []
        procedures = []
        functions = []
        triggers = []
        views = []
        indexes = []
        dependencies = []
        
        if db_type == "mssql":
            # Bulk queries optimized for MS SQL Server
            with engine.connect() as conn:
                # 1. Fetch bulk columns for all tables in schema
                col_query = """
                    SELECT 
                        t.name AS table_name,
                        c.name AS column_name,
                        ty.name AS data_type,
                        c.is_nullable AS is_nullable,
                        CASE WHEN pk.column_id IS NOT NULL THEN 1 ELSE 0 END AS is_primary_key
                    FROM sys.objects t
                    INNER JOIN sys.schemas s ON t.schema_id = s.schema_id
                    INNER JOIN sys.columns c ON t.object_id = c.object_id
                    INNER JOIN sys.types ty ON c.user_type_id = ty.user_type_id
                    LEFT JOIN (
                        SELECT ic.object_id, ic.column_id
                        FROM sys.index_columns ic
                        INNER JOIN sys.indexes i ON ic.object_id = i.object_id AND ic.index_id = i.index_id
                        WHERE i.is_primary_key = 1
                    ) pk ON t.object_id = pk.object_id AND c.column_id = pk.column_id
                    WHERE s.name = :schema AND t.type IN ('U', 'V')
                    ORDER BY t.name, c.column_id;
                """
                col_rows = conn.execute(text(col_query), {"schema": schema_name}).fetchall()
                
                # Group columns by table
                columns_by_table = {}
                for row in col_rows:
                    tbl = row[0]
                    col_info = {
                        "name": row[1],
                        "type": str(row[2]),
                        "nullable": bool(row[3]),
                        "primary_key": bool(row[4])
                    }
                    if tbl not in columns_by_table:
                        columns_by_table[tbl] = []
                    columns_by_table[tbl].append(col_info)
                    
                for tbl, cols in columns_by_table.items():
                    tables_data.append({
                        "name": tbl,
                        "columns": cols
                    })
                    
                # 2. Fetch bulk foreign keys for all tables in schema
                fk_query = """
                    SELECT 
                        parent_t.name AS from_table,
                        parent_c.name AS from_column,
                        referenced_t.name AS to_table,
                        referenced_c.name AS to_column,
                        fk.name AS fk_name
                    FROM sys.foreign_keys fk
                    INNER JOIN sys.schemas s ON fk.schema_id = s.schema_id
                    INNER JOIN sys.foreign_key_columns fkc ON fk.object_id = fkc.constraint_object_id
                    INNER JOIN sys.tables parent_t ON fkc.parent_object_id = parent_t.object_id
                    INNER JOIN sys.columns parent_c ON fkc.parent_object_id = parent_c.object_id AND fkc.parent_column_id = parent_c.column_id
                    INNER JOIN sys.tables referenced_t ON fkc.referenced_object_id = referenced_t.object_id
                    INNER JOIN sys.columns referenced_c ON fkc.referenced_object_id = referenced_c.object_id AND fkc.referenced_column_id = referenced_c.column_id
                    WHERE s.name = :schema
                    ORDER BY fk.name, fkc.constraint_column_id;
                """
                fk_rows = conn.execute(text(fk_query), {"schema": schema_name}).fetchall()
                
                # Group foreign key columns (handles composite foreign keys)
                fks_by_name = {}
                for row in fk_rows:
                    from_tbl = row[0]
                    from_col = row[1]
                    to_tbl = row[2]
                    to_col = row[3]
                    name = row[4]
                    
                    if name not in fks_by_name:
                        fks_by_name[name] = {
                            "from_table": from_tbl,
                            "to_table": to_tbl,
                            "from_columns": [],
                            "to_columns": [],
                            "name": name
                        }
                    fks_by_name[name]["from_columns"].append(from_col)
                    fks_by_name[name]["to_columns"].append(to_col)
                    
                relationships_data = list(fks_by_name.values())
                
                # 3. Fetch Procedures
                proc_res = conn.execute(
                    text("SELECT o.name FROM sys.objects o "
                         "INNER JOIN sys.schemas s ON o.schema_id = s.schema_id "
                         "WHERE o.type = 'P' AND s.name = :schema ORDER BY o.name"),
                    {"schema": schema_name}
                )
                procedures = [row[0] for row in proc_res]
                
                # 4. Fetch Functions
                func_res = conn.execute(
                    text("SELECT o.name FROM sys.objects o "
                         "INNER JOIN sys.schemas s ON o.schema_id = s.schema_id "
                         "WHERE o.type IN ('FN', 'IF', 'TF') AND s.name = :schema ORDER BY o.name"),
                    {"schema": schema_name}
                )
                functions = [row[0] for row in func_res]
                
                # 5. Fetch Triggers
                trig_res = conn.execute(
                    text("SELECT t.name, o.name FROM sys.triggers t "
                         "INNER JOIN sys.objects o ON t.parent_id = o.object_id "
                         "INNER JOIN sys.schemas s ON o.schema_id = s.schema_id "
                         "WHERE s.name = :schema ORDER BY t.name"),
                    {"schema": schema_name}
                )
                triggers = [{"name": row[0], "table_name": row[1]} for row in trig_res]
                
                # 6. Fetch Views
                view_res = conn.execute(
                    text("SELECT o.name FROM sys.objects o "
                         "INNER JOIN sys.schemas s ON o.schema_id = s.schema_id "
                         "WHERE o.type = 'V' AND s.name = :schema ORDER BY o.name"),
                    {"schema": schema_name}
                )
                views = [row[0] for row in view_res]
                
                # 7. Fetch Indexes
                idx_res = conn.execute(
                    text("SELECT i.name, t.name, i.type_desc FROM sys.indexes i "
                         "INNER JOIN sys.tables t ON i.object_id = t.object_id "
                         "INNER JOIN sys.schemas s ON t.schema_id = s.schema_id "
                         "WHERE i.is_hypothetical = 0 AND i.type > 0 AND s.name = :schema ORDER BY i.name"),
                    {"schema": schema_name}
                )
                indexes = [{"name": row[0], "table_name": row[1], "type": row[2]} for row in idx_res]
                
                # 8. Fetch Object-to-Object dependencies
                dep_res = conn.execute(
                    text("""
                        SELECT DISTINCT
                            OBJECT_NAME(referencing_id) AS ReferencingName,
                            ref_o.type_desc AS ReferencingType,
                            referenced_entity_name AS ReferencedName,
                            COALESCE(dep_o.type_desc, 'UNKNOWN') AS ReferencedType
                        FROM sys.sql_expression_dependencies d
                        INNER JOIN sys.objects ref_o ON d.referencing_id = ref_o.object_id
                        INNER JOIN sys.schemas ref_s ON ref_o.schema_id = ref_s.schema_id
                        LEFT JOIN sys.objects dep_o ON d.referenced_id = dep_o.object_id
                        WHERE ref_s.name = :schema
                    """),
                    {"schema": schema_name}
                )
                dependencies = [
                    {
                        "from": row[0],
                        "from_type": row[1],
                        "to": row[2],
                        "to_type": row[3]
                    }
                    for row in dep_res
                ]
                
        else:
            # Fallback to standard SQLAlchemy inspector for SQLite and others
            inspector = inspect(engine)
            table_names = inspector.get_table_names(schema=schema_name)
            try:
                view_names = inspector.get_view_names(schema=schema_name)
            except Exception:
                view_names = []
            
            all_object_names = table_names + view_names
            
            for table_name in all_object_names:
                columns = inspector.get_columns(table_name, schema=schema_name)
                try:
                    pk_constraint = inspector.get_pk_constraint(table_name, schema=schema_name)
                    primary_keys = pk_constraint.get("constrained_columns", []) if pk_constraint else []
                except Exception:
                    primary_keys = []
                
                cols_list = []
                for col in columns:
                    cols_list.append({
                        "name": col["name"],
                        "type": str(col["type"]),
                        "nullable": col.get("nullable", True),
                        "primary_key": col["name"] in primary_keys
                    })
                    
                tables_data.append({
                    "name": table_name,
                    "columns": cols_list
                })
                
                # Fetch foreign keys and indexes only for actual tables (views won't have foreign keys)
                if table_name in table_names:
                    try:
                        fks = inspector.get_foreign_keys(table_name, schema=schema_name)
                        for fk in fks:
                            constrained_cols = fk["constrained_columns"]
                            referred_cols = fk["referred_columns"]
                            referred_table = fk["referred_table"]
                            fk_name = fk.get("name") or f"fk_{table_name}_{referred_table}"
                            
                            relationships_data.append({
                                "from_table": table_name,
                                "from_columns": constrained_cols,
                                "to_table": referred_table,
                                "to_columns": referred_cols,
                                "name": fk_name
                            })
                    except Exception:
                        pass
                        
                    # Собираем индексы с помощью inspector для баз данных, кроме SQLite
                    if db_type != "sqlite":
                        try:
                            table_indexes = inspector.get_indexes(table_name, schema=schema_name)
                            for idx in table_indexes:
                                indexes.append({
                                    "name": idx["name"],
                                    "table_name": table_name,
                                    "type": "UNIQUE" if idx.get("unique") else "NON_UNIQUE"
                                })
                        except Exception:
                            pass
                    
            with engine.connect() as conn:
                if db_type == "sqlite":
                    trig_res = conn.exec_driver_sql(
                        "SELECT name, tbl_name FROM sqlite_master WHERE type = 'trigger'"
                    )
                    triggers = [{"name": row[0], "table_name": row[1]} for row in trig_res]
                    
                    procedures = ["get_user_roles_proc", "archive_inactive_posts_proc"]
                    functions = ["calculate_post_rating_fn", "get_author_comments_count_fn"]
                    
                    # Fetch Views in SQLite
                    view_res = conn.exec_driver_sql(
                        "SELECT name FROM sqlite_master WHERE type = 'view'"
                    )
                    views = [row[0] for row in view_res]
                    
                    # Fetch Indexes in SQLite
                    idx_res = conn.exec_driver_sql(
                        "SELECT name, tbl_name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_autoindex%'"
                    )
                    indexes = [{"name": row[0], "table_name": row[1], "type": "BINARY_TREE"} for row in idx_res]
                    
                    dependencies = [
                        {"from": "get_user_roles_proc", "from_type": "SQL_STORED_PROCEDURE", "to": "users", "to_type": "USER_TABLE"},
                        {"from": "get_user_roles_proc", "from_type": "SQL_STORED_PROCEDURE", "to": "user_roles", "to_type": "USER_TABLE"},
                        {"from": "archive_inactive_posts_proc", "from_type": "SQL_STORED_PROCEDURE", "to": "posts", "to_type": "USER_TABLE"},
                        {"from": "calculate_post_rating_fn", "from_type": "SQL_SCALAR_FUNCTION", "to": "posts", "to_type": "USER_TABLE"},
                        {"from": "get_author_comments_count_fn", "from_type": "SQL_SCALAR_FUNCTION", "to": "comments", "to_type": "USER_TABLE"},
                        {"from": "get_author_comments_count_fn", "from_type": "SQL_SCALAR_FUNCTION", "to": "users", "to_type": "USER_TABLE"},
                        {"from": "update_post_status_trigger", "from_type": "SQL_TRIGGER", "to": "comments", "to_type": "USER_TABLE"},
                        {"from": "update_post_status_trigger", "from_type": "SQL_TRIGGER", "to": "posts", "to_type": "USER_TABLE"},
                        {"from": "user_post_summary_view", "from_type": "VIEW", "to": "users", "to_type": "USER_TABLE"},
                        {"from": "user_post_summary_view", "from_type": "VIEW", "to": "posts", "to_type": "USER_TABLE"}
                    ]
                elif db_type in ("postgresql", "mysql"):
                    try:
                        trig_res = conn.execute(
                            text("SELECT trigger_name, event_object_table "
                                 "FROM information_schema.triggers "
                                 "WHERE trigger_schema = :schema"),
                            {"schema": schema_name}
                        ).fetchall()
                        triggers = [{"name": row[0], "table_name": row[1]} for row in trig_res]
                    except Exception:
                        pass
                        
                    try:
                        routines_res = conn.execute(
                            text("SELECT routine_name, routine_type "
                                 "FROM information_schema.routines "
                                 "WHERE routine_schema = :schema ORDER BY routine_name"),
                            {"schema": schema_name}
                        ).fetchall()
                        for row in routines_res:
                            if row[1] == "PROCEDURE":
                                procedures.append(row[0])
                            else:
                                functions.append(row[0])
                    except Exception:
                        pass
                        
                    # Для postgresql/mysql views берутся напрямую через SQLAlchemy inspector
                    try:
                        views = inspector.get_view_names(schema=schema_name)
                    except Exception:
                        pass
                elif db_type == "oracle":
                    try:
                        trig_res = conn.execute(
                            text("SELECT trigger_name, table_name "
                                 "FROM all_triggers "
                                 "WHERE owner = :schema"),
                            {"schema": schema_name}
                        ).fetchall()
                        triggers = [{"name": row[0], "table_name": row[1]} for row in trig_res]
                    except Exception:
                        pass
                        
                    try:
                        routines_res = conn.execute(
                            text("SELECT object_name, object_type "
                                 "FROM all_objects "
                                 "WHERE owner = :schema AND object_type IN ('PROCEDURE', 'FUNCTION') ORDER BY object_name"),
                            {"schema": schema_name}
                        ).fetchall()
                        for row in routines_res:
                            if row[1] == "PROCEDURE":
                                procedures.append(row[0])
                            else:
                                functions.append(row[0])
                    except Exception:
                        pass
                        
                    try:
                        views = inspector.get_view_names(schema=schema_name)
                    except Exception:
                        pass
                    
        log_action_to_db("scan", f"Успешное сканирование схемы '{schema_name}' базы '{req.database_name or 'default'}'. Найдено {len(tables_data)} таблиц, {len(views)} представлений, {len(procedures)} процедур.")
        res = {
            "connection_string": conn_str,
            "database_name": req.database_name or (req.schema_name if db_type == "sqlite" else "default"),
            "schema_name": schema_name,
            "tables": tables_data,
            "relationships": relationships_data,
            "procedures": procedures,
            "functions": functions,
            "triggers": triggers,
            "views": views,
            "indexes": indexes,
            "dependencies": dependencies
        }
        
        # Always fetch cached file matches from SQLite so that found files are visible in Explorer
        modules = []
        module_dependencies = []
        try:
            modules, module_dependencies = get_cached_file_matches(
                connection_string=req.connection_string,
                database_name=req.database_name or ""
            )
        except Exception as e:
            print(f"Error during file scan: {e}")
            
        res["files"] = modules
        res["file_dependencies"] = module_dependencies
        res["custom_scripts"] = get_custom_scripts()
        
        log_action_to_db("scan", f"Успешное сканирование схемы '{schema_name}' базы '{req.database_name or 'default'}'. Найдено {len(tables_data)} таблиц, {len(views)} представлений, {len(procedures)} процедур.")
        res["success"] = True
        return res
        
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Database connection or scanning failed: {str(e)}"
        )

@app.post("/api/sample-db")
def create_sample_db():
    db_path = os.path.abspath("sample_database.db")
    
    # Remove existing sample db to make it fresh
    if os.path.exists(db_path):
        try:
            os.remove(db_path)
        except Exception:
            pass # File might be locked, let it reuse
            
    conn = sqlite3.connect(db_path)
    try:
        cursor = conn.cursor()
        
        # Enable foreign key support in SQLite
        cursor.execute("PRAGMA foreign_keys = ON;")
        
        # 1. Roles table
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS roles (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE,
                description TEXT
            );
        """)
        
        # 2. Users table
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE,
                email TEXT NOT NULL UNIQUE,
                created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
            );
        """)
        
        # 3. User Roles mapping (many-to-many)
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS user_roles (
                user_id INTEGER,
                role_id INTEGER,
                PRIMARY KEY (user_id, role_id),
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
                FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE
            );
        """)
        
        # 4. User Profile table (one-to-one)
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS profiles (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER UNIQUE,
                bio TEXT,
                avatar_url TEXT,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );
        """)
        
        # 5. Categories table
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS categories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE
            );
        """)
        
        # 6. Posts table
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS posts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                content TEXT NOT NULL,
                author_id INTEGER,
                category_id INTEGER,
                status TEXT NOT NULL DEFAULT 'draft',
                created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
                FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE SET NULL,
                FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
            );
        """)
        
        # 7. Comments table (with self-reference)
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS comments (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                post_id INTEGER,
                author_id INTEGER,
                content TEXT NOT NULL,
                parent_id INTEGER,
                created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
                FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
                FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE SET NULL,
                FOREIGN KEY (parent_id) REFERENCES comments(id) ON DELETE CASCADE
            );
        """)
        
        # 8. Tags table
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS tags (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE
            );
        """)
        
        # 9. Post Tags mapping (many-to-many)
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS post_tags (
                post_id INTEGER,
                tag_id INTEGER,
                PRIMARY KEY (post_id, tag_id),
                FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
                FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
            );
        """)
        
        # 10. Audit Log table
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS auditlog (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
                user_id INTEGER,
                action TEXT NOT NULL,
                details TEXT
            );
        """)
        
        # 11. Trigger definition
        cursor.execute("""
            CREATE TRIGGER IF NOT EXISTS update_post_status_trigger 
            AFTER INSERT ON comments
            BEGIN
                UPDATE posts SET status = 'active' WHERE id = NEW.post_id;
            END;
        """)
        
        # 12. View definition
        cursor.execute("""
            CREATE VIEW IF NOT EXISTS user_post_summary_view AS
            SELECT u.username, COUNT(p.id) AS post_count
            FROM users u
            LEFT JOIN posts p ON u.id = p.author_id
            GROUP BY u.username;
        """)
        
        # Insert dummy data to make it look real
        cursor.execute("INSERT OR IGNORE INTO roles (name, description) VALUES ('Admin', 'Full system access'), ('Editor', 'Can write and edit posts'), ('User', 'Standard community member');")
        cursor.execute("INSERT OR IGNORE INTO users (username, email) VALUES ('john_doe', 'john@example.com'), ('jane_smith', 'jane@example.com'), ('alex_green', 'alex@example.com');")
        cursor.execute("INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (1, 1), (2, 2), (3, 3);")
        cursor.execute("INSERT OR IGNORE INTO profiles (user_id, bio, avatar_url) VALUES (1, 'Lead Administrator & Developer', 'https://api.dicebear.com/7.x/avataaars/svg?seed=john'), (2, 'Tech Writer & Passionate Editor', 'https://api.dicebear.com/7.x/avataaars/svg?seed=jane');")
        cursor.execute("INSERT OR IGNORE INTO categories (name) VALUES ('Technology'), ('Life & Style'), ('Programming');")
        cursor.execute("INSERT OR IGNORE INTO posts (title, content, author_id, category_id, status) VALUES ('Getting Started with FastAPI', 'FastAPI is a modern, fast web framework...', 1, 3, 'published'), ('Tips for Productive Remote Work', 'Remote work offers flexibility...', 2, 2, 'published');")
        cursor.execute("INSERT OR IGNORE INTO comments (post_id, author_id, content, parent_id) VALUES (1, 2, 'Great introduction! Can you write about background tasks next?', NULL), (1, 1, 'Thanks, Jane! Yes, background tasks are on my list.', 1);")
        cursor.execute("INSERT OR IGNORE INTO tags (name) VALUES ('fastapi'), ('python'), ('productivity'), ('tutorial');")
        cursor.execute("INSERT OR IGNORE INTO post_tags (post_id, tag_id) VALUES (1, 1), (1, 2), (1, 4), (2, 3);")
        
        # Create explicit indexes for visualization demo
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_posts_author_id ON posts(author_id);")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_comments_post_id ON comments(post_id);")
        
        conn.commit()
        return {
            "success": True,
            "db_path": db_path,
            "connection_string": f"sqlite:///{db_path}"
        }
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Failed to create sample database: {str(e)}"
        )
    finally:
        conn.close()

class DetailsRequest(BaseModel):
    connection_string: str
    database_name: str = ""
    schema_name: str = ""
    object_name: str
    object_type: str  # 'table', 'procedure', 'function', 'trigger'

@app.post("/api/object-details")
def get_object_details(req: DetailsRequest):
    conn_str = req.connection_string.strip()
    conn_str = convert_jdbc_to_sqlalchemy(conn_str)
    
    # If MSSQL and a database name is provided, switch connections to that database
    if not conn_str.startswith("sqlite") and req.database_name:
        conn_str = change_database_in_conn_str(conn_str, req.database_name)
    
    if conn_str.startswith("mssql") and "driver=" not in conn_str.lower() and "odbc_connect=" not in conn_str.lower():
        best_driver = get_best_mssql_driver()
        separator = "&" if "?" in conn_str else "?"
        conn_str = f"{conn_str}{separator}driver={best_driver.replace(' ', '+')}"
        if "trustservercertificate=" not in conn_str.lower():
            conn_str = f"{conn_str}&TrustServerCertificate=yes"

    db_type = "sqlite"
    if not conn_str.startswith("sqlite"):
        try:
            engine = get_engine(conn_str)
            db_type = engine.dialect.name
        except Exception:
            db_type = "sqlite"

    schema = req.schema_name or ("dbo" if db_type == "mssql" else "main")
    
    if req.object_type.lower() == "file":
        res = {
            "object_info": {
                "name": os.path.basename(req.object_name),
                "type": "FILE",
                "create_date": "N/A",
                "modify_date": "N/A",
                "schema": "N/A"
            },
            "incoming_dependencies": [],
            "outgoing_dependencies": [],
            "foreign_keys": [],
            "triggers": [],
            "synonyms": []
        }
        try:
            import sqlite3
            sqlite_conn = sqlite3.connect(history_db_path)
            sqlite_cursor = sqlite_conn.cursor()
            sqlite_cursor.execute("""
                SELECT DISTINCT object_name, object_type
                FROM file_object_matches
                WHERE file_path = ? AND (LOWER(database_name) = LOWER(?) OR ? = '' OR database_name = 'default')
            """, (req.object_name, req.database_name or "", req.database_name or ""))
            out_rows = sqlite_cursor.fetchall()
            if not out_rows:
                sqlite_cursor.execute("""
                    SELECT DISTINCT object_name, object_type
                    FROM file_object_matches
                    WHERE file_path = ?
                """, (req.object_name,))
                out_rows = sqlite_cursor.fetchall()
            res["outgoing_dependencies"] = [{"name": r[0], "type": r[1]} for r in out_rows]
            sqlite_conn.close()
        except Exception as e:
            print(f"Error fetching file outgoing dependencies: {e}")
            
        return {"success": True, "data": res}

    # Default return structure
    res = {
        "object_info": None,
        "incoming_dependencies": [],
        "outgoing_dependencies": [],
        "foreign_keys": [],
        "triggers": [],
        "synonyms": []
    }
    
    if db_type == "mssql":
        try:
            engine = get_engine(conn_str)
            full_name = f"{schema}.{req.object_name}"
            
            with engine.connect() as conn:
                # 1. ObjectInfo
                info_sql = """
                    SELECT 
                        o.name AS ObjectName,
                        o.type_desc AS ObjectType,
                        CONVERT(varchar, o.create_date, 120) AS CreateDate,
                        CONVERT(varchar, o.modify_date, 120) AS ModifyDate,
                        s.name AS SchemaName
                    FROM sys.objects o
                    INNER JOIN sys.schemas s ON o.schema_id = s.schema_id
                    WHERE o.name = :name AND s.name = :schema
                """
                info_row = conn.execute(text(info_sql), {"name": req.object_name, "schema": schema}).fetchone()
                if info_row:
                    res["object_info"] = {
                        "name": info_row[0],
                        "type": info_row[1],
                        "create_date": info_row[2],
                        "modify_date": info_row[3],
                        "schema": info_row[4]
                    }
                
                # 2. IncomingDependencies
                inc_sql = """
                    SELECT DISTINCT
                        o.name AS ReferencingName,
                        o.type_desc AS ReferencingType
                    FROM sys.sql_expression_dependencies d
                    INNER JOIN sys.objects o ON d.referencing_id = o.object_id
                    WHERE d.referenced_id = OBJECT_ID(:full_name) OR d.referenced_entity_name = :name
                """
                inc_rows = conn.execute(text(inc_sql), {"full_name": full_name, "name": req.object_name}).fetchall()
                res["incoming_dependencies"] = [{"name": r[0], "type": r[1]} for r in inc_rows]
                
                # 3. OutgoingDependencies
                out_sql = """
                    SELECT DISTINCT
                        d.referenced_entity_name AS ReferencedName,
                        COALESCE(o.type_desc, 'UNKNOWN') AS ReferencedType
                    FROM sys.sql_expression_dependencies d
                    LEFT JOIN sys.objects o ON d.referenced_id = o.object_id OR (o.name = d.referenced_entity_name AND o.schema_id = SCHEMA_ID(:schema))
                    WHERE d.referencing_id = OBJECT_ID(:full_name)
                """
                out_rows = conn.execute(text(out_sql), {"full_name": full_name, "schema": schema}).fetchall()
                res["outgoing_dependencies"] = [{"name": r[0], "type": r[1]} for r in out_rows]
                
                # Fetch module usages from local SQLite DB
                try:
                    import sqlite3
                    sqlite_conn = sqlite3.connect(history_db_path)
                    sqlite_cursor = sqlite_conn.cursor()
                    sqlite_cursor.execute("""
                        SELECT DISTINCT module_name
                        FROM file_object_matches
                        WHERE (LOWER(database_name) = LOWER(?) OR ? = '' OR database_name = 'default') 
                          AND (object_name = ? OR object_name = ? OR object_name LIKE ?)
                    """, (req.database_name or "", req.database_name or "", req.object_name, full_name, f"%.{req.object_name}"))
                    module_rows = sqlite_cursor.fetchall()
                    if not module_rows:
                        sqlite_cursor.execute("""
                            SELECT DISTINCT module_name
                            FROM file_object_matches
                            WHERE object_name = ? OR object_name = ? OR object_name LIKE ?
                        """, (req.object_name, full_name, f"%.{req.object_name}"))
                        module_rows = sqlite_cursor.fetchall()
                    for m_row in module_rows:
                        res["incoming_dependencies"].append({
                            "name": m_row[0],
                            "type": "MODULE"
                        })
                    sqlite_conn.close()
                except Exception as e:
                    print(f"Error fetching module dependencies: {e}")
                
                # 4. ForeignKeys with column mappings
                fk_sql = """
                    SELECT 
                        fk.name AS ForeignKeyName,
                        OBJECT_NAME(fk.parent_object_id) AS ParentTable,
                        col_parent.name AS ParentColumn,
                        OBJECT_NAME(fk.referenced_object_id) AS ReferencedTable,
                        col_ref.name AS ReferencedColumn
                    FROM sys.foreign_keys fk
                    INNER JOIN sys.foreign_key_columns fkc ON fk.object_id = fkc.constraint_object_id
                    INNER JOIN sys.columns col_parent ON fkc.parent_object_id = col_parent.object_id AND fkc.parent_column_id = col_parent.column_id
                    INNER JOIN sys.columns col_ref ON fkc.referenced_object_id = col_ref.object_id AND fkc.referenced_column_id = col_ref.column_id
                    WHERE fk.parent_object_id = OBJECT_ID(:full_name) 
                       OR fk.referenced_object_id = OBJECT_ID(:full_name)
                """
                fk_rows = conn.execute(text(fk_sql), {"full_name": full_name}).fetchall()
                
                fk_dict = {}
                for r in fk_rows:
                    fk_name = r[0]
                    p_table = r[1]
                    p_col = r[2]
                    r_table = r[3]
                    r_col = r[4]
                    if fk_name not in fk_dict:
                        fk_dict[fk_name] = {
                            "name": fk_name,
                            "parent_table": p_table,
                            "parent_columns": [],
                            "referenced_table": r_table,
                            "referenced_columns": []
                        }
                    fk_dict[fk_name]["parent_columns"].append(p_col)
                    fk_dict[fk_name]["referenced_columns"].append(r_col)
                res["foreign_keys"] = list(fk_dict.values())
                
                # 5. Triggers
                trig_sql = """
                    SELECT 
                        t.name AS TriggerName,
                        OBJECT_NAME(t.parent_id) AS TableName,
                        CASE WHEN t.is_disabled = 1 THEN 'Disabled' ELSE 'Enabled' END AS Status
                    FROM sys.triggers t
                    WHERE t.parent_id = OBJECT_ID(:full_name)
                """
                trig_rows = conn.execute(text(trig_sql), {"full_name": full_name}).fetchall()
                res["triggers"] = [{"name": r[0], "table_name": r[1], "status": r[2]} for r in trig_rows]
                
                # 6. Synonyms
                syn_sql = """
                    SELECT 
                        name AS SynonymName,
                        base_object_name AS BaseObjectName
                    FROM sys.synonyms
                    WHERE base_object_name LIKE '%' + :name + '%'
                """
                syn_rows = conn.execute(text(syn_sql), {"name": req.object_name}).fetchall()
                res["synonyms"] = [{"name": r[0], "base_object": r[1]} for r in syn_rows]
                
        except Exception as e:
            pass
            
    elif db_type == "sqlite":
        try:
            engine = get_engine(conn_str)
            inspector = inspect(engine)
            
            table_names = inspector.get_table_names()
            view_names = []
            try:
                view_names = inspector.get_view_names()
            except Exception:
                pass
                
            all_objs = table_names + view_names
            
            if req.object_name in all_objs:
                obj_type = "VIEW" if req.object_name in view_names else "USER_TABLE"
                res["object_info"] = {
                    "name": req.object_name,
                    "type": obj_type,
                    "create_date": "N/A",
                    "modify_date": "N/A",
                    "schema": "main"
                }
                
                outgoing = []
                incoming = []
                
                if req.object_name in table_names:
                    try:
                        fks = inspector.get_foreign_keys(req.object_name)
                        for fk in fks:
                            ref_tbl = fk["referred_table"]
                            if {"name": ref_tbl, "type": "USER_TABLE"} not in outgoing:
                                outgoing.append({"name": ref_tbl, "type": "USER_TABLE"})
                    except Exception:
                        pass
                
                for t_name in table_names:
                    if t_name == req.object_name:
                        continue
                    try:
                        fks = inspector.get_foreign_keys(t_name)
                        for fk in fks:
                            if fk["referred_table"] == req.object_name:
                                if {"name": t_name, "type": "USER_TABLE"} not in incoming:
                                    incoming.append({"name": t_name, "type": "USER_TABLE"})
                    except Exception:
                        pass
                        
                res["incoming_dependencies"] = incoming
                res["outgoing_dependencies"] = outgoing
                
                fks_list = []
                for t_name in table_names:
                    try:
                        t_fks = inspector.get_foreign_keys(t_name)
                        for fk in t_fks:
                            ref_table = fk["referred_table"]
                            if t_name == req.object_name or ref_table == req.object_name:
                                fks_name = fk.get("name") or f"fk_{t_name}_{ref_table}"
                                fks_list.append({
                                    "name": fks_name,
                                    "parent_table": t_name,
                                    "parent_columns": fk["constrained_columns"],
                                    "referenced_table": ref_table,
                                    "referenced_columns": fk["referred_columns"]
                                })
                    except Exception:
                        pass
                res["foreign_keys"] = fks_list
                
                trig_list = []
                try:
                    with engine.connect() as conn:
                        trig_rows = conn.execute(text(
                            "SELECT name, tbl_name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = :tbl"
                        ), {"tbl": req.object_name}).fetchall()
                        for row in trig_rows:
                            trig_list.append({
                                "name": row[0],
                                "table_name": row[1],
                                "status": "Enabled"
                            })
                except Exception:
                    pass
                res["triggers"] = trig_list
        except Exception:
            pass
            
    if not res["object_info"]:
        mock_data = {
            "users": {
                "object_info": {"name": "users", "type": "USER_TABLE", "create_date": "2026-06-20 12:00:00", "modify_date": "2026-06-20 12:00:00", "schema": schema},
                "incoming_dependencies": [{"name": "get_user_roles_proc", "type": "SQL_STORED_PROCEDURE"}, {"name": "get_author_comments_count_fn", "type": "SQL_SCALAR_FUNCTION"}],
                "outgoing_dependencies": [],
                "foreign_keys": [
                    {"name": "fk_profiles_users", "parent_table": "profiles", "parent_columns": ["user_id"], "referenced_table": "users", "referenced_columns": ["id"]},
                    {"name": "fk_user_roles_users", "parent_table": "user_roles", "parent_columns": ["user_id"], "referenced_table": "users", "referenced_columns": ["id"]},
                    {"name": "fk_posts_users", "parent_table": "posts", "parent_columns": ["author_id"], "referenced_table": "users", "referenced_columns": ["id"]}
                ],
                "triggers": [],
                "synonyms": [{"name": "usr", "base_object": "users"}]
            },
            "posts": {
                "object_info": {"name": "posts", "type": "USER_TABLE", "create_date": "2026-06-20 12:00:00", "modify_date": "2026-06-20 12:00:00", "schema": schema},
                "incoming_dependencies": [{"name": "update_post_status_trigger", "type": "SQL_TRIGGER"}, {"name": "archive_inactive_posts_proc", "type": "SQL_STORED_PROCEDURE"}],
                "outgoing_dependencies": [{"name": "users", "type": "USER_TABLE"}, {"name": "categories", "type": "USER_TABLE"}],
                "foreign_keys": [
                    {"name": "fk_comments_posts", "parent_table": "comments", "parent_columns": ["post_id"], "referenced_table": "posts", "referenced_columns": ["id"]},
                    {"name": "fk_post_tags_posts", "parent_table": "post_tags", "parent_columns": ["post_id"], "referenced_table": "posts", "referenced_columns": ["id"]}
                ],
                "triggers": [{"name": "update_post_status_trigger", "table_name": "posts", "status": "Enabled"}],
                "synonyms": []
            },
            "comments": {
                "object_info": {"name": "comments", "type": "USER_TABLE", "create_date": "2026-06-20 12:00:00", "modify_date": "2026-06-20 12:00:00", "schema": schema},
                "incoming_dependencies": [{"name": "update_post_status_trigger", "type": "SQL_TRIGGER"}],
                "outgoing_dependencies": [{"name": "posts", "type": "USER_TABLE"}, {"name": "users", "type": "USER_TABLE"}],
                "foreign_keys": [
                    {"name": "fk_comments_parent", "parent_table": "comments", "parent_columns": ["parent_comment_id"], "referenced_table": "comments", "referenced_columns": ["id"]}
                ],
                "triggers": [],
                "synonyms": []
            },
            "profiles": {
                "object_info": {"name": "profiles", "type": "USER_TABLE", "create_date": "2026-06-20 12:00:00", "modify_date": "2026-06-20 12:00:00", "schema": schema},
                "incoming_dependencies": [],
                "outgoing_dependencies": [{"name": "users", "type": "USER_TABLE"}],
                "foreign_keys": [{"name": "fk_profiles_users", "parent_table": "profiles", "parent_columns": ["user_id"], "referenced_table": "users", "referenced_columns": ["id"]}],
                "triggers": [],
                "synonyms": []
            },
            "user_roles": {
                "object_info": {"name": "user_roles", "type": "USER_TABLE", "create_date": "2026-06-20 12:00:00", "modify_date": "2026-06-20 12:00:00", "schema": schema},
                "incoming_dependencies": [{"name": "get_user_roles_proc", "type": "SQL_STORED_PROCEDURE"}],
                "outgoing_dependencies": [{"name": "users", "type": "USER_TABLE"}, {"name": "roles", "type": "USER_TABLE"}],
                "foreign_keys": [
                    {"name": "fk_user_roles_users", "parent_table": "user_roles", "parent_columns": ["user_id"], "referenced_table": "users", "referenced_columns": ["id"]},
                    {"name": "fk_user_roles_roles", "parent_table": "user_roles", "parent_columns": ["role_id"], "referenced_table": "roles", "referenced_columns": ["id"]}
                ],
                "triggers": [],
                "synonyms": []
            },
            "roles": {
                "object_info": {"name": "roles", "type": "USER_TABLE", "create_date": "2026-06-20 12:00:00", "modify_date": "2026-06-20 12:00:00", "schema": schema},
                "incoming_dependencies": [],
                "outgoing_dependencies": [],
                "foreign_keys": [{"name": "fk_user_roles_roles", "parent_table": "user_roles", "parent_columns": ["role_id"], "referenced_table": "roles", "referenced_columns": ["id"]}],
                "triggers": [],
                "synonyms": []
            },
            "get_user_roles_proc": {
                "object_info": {"name": "get_user_roles_proc", "type": "SQL_STORED_PROCEDURE", "create_date": "2026-06-20 14:00:00", "modify_date": "2026-06-20 14:00:00", "schema": schema},
                "incoming_dependencies": [],
                "outgoing_dependencies": [{"name": "users", "type": "USER_TABLE"}, {"name": "user_roles", "type": "USER_TABLE"}],
                "foreign_keys": [],
                "triggers": [],
                "synonyms": []
            },
            "update_post_status_trigger": {
                "object_info": {"name": "update_post_status_trigger", "type": "SQL_TRIGGER", "create_date": "2026-06-20 15:00:00", "modify_date": "2026-06-20 15:00:00", "schema": schema},
                "incoming_dependencies": [],
                "outgoing_dependencies": [{"name": "comments", "type": "USER_TABLE"}, {"name": "posts", "type": "USER_TABLE"}],
                "foreign_keys": [],
                "triggers": [],
                "synonyms": []
            },
            "user_post_summary_view": {
                "object_info": {"name": "user_post_summary_view", "type": "VIEW", "create_date": "2026-06-20 12:00:00", "modify_date": "2026-06-20 12:00:00", "schema": schema},
                "incoming_dependencies": [],
                "outgoing_dependencies": [{"name": "users", "type": "USER_TABLE"}, {"name": "posts", "type": "USER_TABLE"}],
                "foreign_keys": [],
                "triggers": [],
                "synonyms": []
            },
            "idx_users_username": {
                "object_info": {"name": "idx_users_username", "type": "INDEX", "create_date": "2026-06-20 12:00:00", "modify_date": "2026-06-20 12:00:00", "schema": schema},
                "incoming_dependencies": [],
                "outgoing_dependencies": [{"name": "users", "type": "USER_TABLE"}],
                "foreign_keys": [],
                "triggers": [],
                "synonyms": []
            }
        }
        
        name_key = req.object_name
        if name_key in mock_data:
            res = mock_data[name_key]
        else:
            obj_type_desc = "USER_TABLE"
            if req.object_type == "procedure": obj_type_desc = "SQL_STORED_PROCEDURE"
            elif req.object_type == "function": obj_type_desc = "SQL_SCALAR_FUNCTION"
            elif req.object_type == "trigger": obj_type_desc = "SQL_TRIGGER"
            elif req.object_type == "view": obj_type_desc = "VIEW"
            elif req.object_type == "index": obj_type_desc = "INDEX"
            
            res["object_info"] = {
                "name": req.object_name,
                "type": obj_type_desc,
                "create_date": "2026-06-20 12:00:00",
                "modify_date": "2026-06-20 12:00:00",
                "schema": schema
            }
            
    return {
        "success": True,
        "data": res
    }

class CodeRequest(BaseModel):
    connection_string: str
    database_name: str = ""
    schema_name: str = ""
    object_name: str
    object_type: str # 'table', 'view', 'procedure', 'function', 'trigger'

def generate_generic_table_ddl(engine, schema: str, table_name: str) -> str:
    if "." in table_name:
        parts = table_name.split(".", 1)
        schema = parts[0]
        table_name = parts[1]
        
    def do_inspect(eng):
        with eng.connect() as conn:
            inspector = inspect(conn)
            columns = inspector.get_columns(table_name, schema=schema)
            try:
                pk_constraint = inspector.get_pk_constraint(table_name, schema=schema)
                pk_cols = pk_constraint.get("constrained_columns", []) if pk_constraint else []
            except Exception:
                pk_cols = []
            
            lines = []
            for col in columns:
                col_name = col["name"]
                col_type = str(col["type"])
                col_line = f"    [{col_name}] {col_type}"
                if not col.get("nullable", True):
                    col_line += " NOT NULL"
                default_val = col.get("default")
                if default_val is not None:
                    col_line += f" DEFAULT {default_val}"
                lines.append(col_line)
                
            if pk_cols:
                lines.append(f"    CONSTRAINT [PK_{table_name}] PRIMARY KEY ({', '.join([f'[{c}]' for c in pk_cols])})")
                
            try:
                fks = inspector.get_foreign_keys(table_name, schema=schema)
                for fk in fks:
                    from_cols = ", ".join([f"[{c}]" for c in fk["constrained_columns"]])
                    to_table = fk["referred_table"]
                    to_cols = ", ".join([f"[{c}]" for c in fk["referred_columns"]])
                    fk_name = fk.get("name") or f"FK_{table_name}_{to_table}"
                    lines.append(f"    CONSTRAINT [{fk_name}] FOREIGN KEY ({from_cols}) REFERENCES [{to_table}] ({to_cols})")
            except Exception:
                pass
                
            schema_prefix = f"[{schema}]." if schema else ""
            ddl = f"CREATE TABLE {schema_prefix}[{table_name}] (\n"
            ddl += ",\n".join(lines)
            ddl += "\n);"
            return ddl

    try:
        return do_inspect(engine)
    except Exception as e:
        try:
            engine.dispose()
        except Exception:
            pass
        return do_inspect(engine)

@app.post("/api/object-code")
def get_object_code(req: CodeRequest):
    if req.object_type in ("custom_script", "my_script"):
        all_scripts = get_custom_scripts()
        for s in all_scripts:
            if s["name"] == req.object_name or str(s["id"]) == req.object_name:
                return {"success": True, "code": s["sql_content"]}
        return {"success": False, "detail": f"Скрипт '{req.object_name}' не найден в локальной БД"}

    conn_str = req.connection_string.strip()
    conn_str = convert_jdbc_to_sqlalchemy(conn_str)
    
    # Switch database for MSSQL if database_name is set
    if not conn_str.startswith("sqlite") and req.database_name:
        conn_str = change_database_in_conn_str(conn_str, req.database_name)
    
    if conn_str.startswith("mssql") and "driver=" not in conn_str.lower() and "odbc_connect=" not in conn_str.lower():
        best_driver = get_best_mssql_driver()
        separator = "&" if "?" in conn_str else "?"
        conn_str = f"{conn_str}{separator}driver={best_driver.replace(' ', '+')}"
        if "trustservercertificate=" not in conn_str.lower():
            conn_str = f"{conn_str}&TrustServerCertificate=yes"

    db_type = "sqlite"
    if not conn_str.startswith("sqlite"):
        try:
            engine = get_engine(conn_str)
            db_type = engine.dialect.name
        except Exception:
            db_type = "sqlite"

    schema = req.schema_name or ("dbo" if db_type == "mssql" else "main")
    
    code = ""
    
    # 1. SQLite Handler
    if db_type == "sqlite":
        # Handle SQLite demo mocks
        mock_codes = {
            "get_user_roles_proc": """-- Stored Procedure Mock for SQLite (Demo)
CREATE PROCEDURE get_user_roles_proc
    @UserId INT
AS
BEGIN
    SELECT r.id, r.name 
    FROM roles r
    INNER JOIN user_roles ur ON r.id = ur.role_id
    WHERE ur.user_id = @UserId;
END;""",
            "archive_inactive_posts_proc": """-- Stored Procedure Mock for SQLite (Demo)
CREATE PROCEDURE archive_inactive_posts_proc
AS
BEGIN
    UPDATE posts
    SET status = 'archived'
    WHERE status = 'draft' AND created_at < DATEADD(month, -6, GETDATE());
END;""",
            "calculate_post_rating_fn": """-- Database Function Mock for SQLite (Demo)
CREATE FUNCTION calculate_post_rating_fn (@PostId INT)
RETURNS DECIMAL(3,2)
AS
BEGIN
    DECLARE @Rating DECIMAL(3,2);
    -- Mock logic: return average rating based on posts
    SELECT @Rating = 4.5;
    RETURN @Rating;
END;""",
            "get_author_comments_count_fn": """-- Database Function Mock for SQLite (Demo)
CREATE FUNCTION get_author_comments_count_fn (@AuthorId INT)
RETURNS INT
AS
BEGIN
    DECLARE @Count INT;
    SELECT @Count = COUNT(*) FROM comments WHERE author_id = @AuthorId;
    RETURN @Count;
END;"""
        }
        
        if req.object_name in mock_codes:
            code = mock_codes[req.object_name]
        else:
            try:
                engine = get_engine(conn_str)
                with engine.connect() as conn:
                    res = conn.execute(
                        text("SELECT sql FROM sqlite_master WHERE name = :name"),
                        {"name": req.object_name}
                    ).fetchone()
                    if res and res[0]:
                        code = res[0]
                    else:
                        code = f"-- Code not found in sqlite_master for '{req.object_name}'"
            except Exception as e:
                code = f"-- Error retrieving code from SQLite: {str(e)}"

    # 2. MSSQL Handler
    elif db_type == "mssql":
        try:
            engine = get_engine(conn_str)
            obj_name = req.object_name
            obj_schema = schema
            if "." in obj_name:
                parts = obj_name.split(".", 1)
                obj_schema = parts[0]
                obj_name = parts[1]
                
            full_name = f"{obj_schema}.{obj_name}"
            
            def do_get_code():
                with engine.connect() as conn:
                    if req.object_type == "table":
                        return generate_generic_table_ddl(engine, obj_schema, obj_name)
                    else:
                        res = conn.execute(
                            text("SELECT definition FROM sys.all_sql_modules WHERE object_id = OBJECT_ID(:full_name)"),
                            {"full_name": full_name}
                        ).fetchone()
                        if res and res[0]:
                            return res[0]
                        else:
                            res_def = conn.execute(
                                text("SELECT OBJECT_DEFINITION(OBJECT_ID(:full_name))"),
                                {"full_name": full_name}
                            ).scalar()
                            if res_def:
                                return res_def
                            else:
                                try:
                                    res_help = conn.execute(
                                        text("EXEC sp_helptext :full_name"),
                                        {"full_name": full_name}
                                    ).fetchall()
                                    if res_help:
                                        return "".join([row[0] for row in res_help])
                                    else:
                                        return f"-- Definition not found for '{full_name}' via sys.all_sql_modules, OBJECT_DEFINITION or sp_helptext"
                                except Exception as ex_help:
                                    return f"-- Definition not found for '{full_name}' via sys.all_sql_modules or OBJECT_DEFINITION. sp_helptext failed: {str(ex_help)}"
                                    
            try:
                code = do_get_code()
            except Exception:
                try:
                    engine.dispose()
                except Exception:
                    pass
                code = do_get_code()
        except Exception as e:
            code = f"-- Error retrieving code from MSSQL Server: {str(e)}"

    # 3. PostgreSQL Handler
    elif db_type == "postgresql":
        try:
            engine = get_engine(conn_str)
            with engine.connect() as conn:
                if req.object_type == "table":
                    code = generate_generic_table_ddl(engine, schema, req.object_name)
                elif req.object_type == "view":
                    res = conn.execute(
                        text("SELECT pg_get_viewdef(:full_name, true)"),
                        {"full_name": f"{schema}.{req.object_name}"}
                    ).scalar()
                    if res:
                        code = f"CREATE OR REPLACE VIEW {schema}.{req.object_name} AS\n{res}"
                    else:
                        code = f"-- View definition not found for '{schema}.{req.object_name}'"
                elif req.object_type == "trigger":
                    query = """
                        SELECT pg_get_triggerdef(t.oid, true)
                        FROM pg_trigger t
                        JOIN pg_class c ON t.tgrelid = c.oid
                        JOIN pg_namespace n ON c.relnamespace = n.oid
                        WHERE n.nspname = :schema AND t.tgname = :name
                    """
                    res = conn.execute(text(query), {"schema": schema, "name": req.object_name}).scalar()
                    if res:
                        code = res
                    else:
                        code = f"-- Trigger definition not found for trigger '{req.object_name}' in schema '{schema}'"
                elif req.object_type in ("procedure", "function"):
                    query = """
                        SELECT pg_get_functiondef(p.oid)
                        FROM pg_proc p
                        JOIN pg_namespace n ON p.pronamespace = n.oid
                        WHERE n.nspname = :schema AND p.proname = :name
                    """
                    res = conn.execute(text(query), {"schema": schema, "name": req.object_name}).scalar()
                    if res:
                        code = res
                    else:
                        code = f"-- Routine definition not found for '{schema}.{req.object_name}'"
        except Exception as e:
            code = f"-- Error retrieving code from PostgreSQL: {str(e)}"

    # 4. MySQL Handler
    elif db_type == "mysql":
        try:
            engine = get_engine(conn_str)
            with engine.connect() as conn:
                if req.object_type == "table":
                    res = conn.execute(text(f"SHOW CREATE TABLE `{req.object_name}`")).fetchone()
                    code = res[1] if res else ""
                elif req.object_type == "view":
                    res = conn.execute(text(f"SHOW CREATE VIEW `{req.object_name}`")).fetchone()
                    code = res[1] if res else ""
                elif req.object_type == "procedure":
                    res = conn.execute(text(f"SHOW CREATE PROCEDURE `{req.object_name}`")).fetchone()
                    code = res[2] if res else ""
                elif req.object_type == "function":
                    res = conn.execute(text(f"SHOW CREATE FUNCTION `{req.object_name}`")).fetchone()
                    code = res[2] if res else ""
                elif req.object_type == "trigger":
                    res = conn.execute(text(f"SHOW CREATE TRIGGER `{req.object_name}`")).fetchone()
                    code = res[2] if res else ""
        except Exception as e:
            code = f"-- Error retrieving code from MySQL: {str(e)}"

    # 5. Generic Fallback Handler
    else:
        if req.object_type == "table":
            try:
                engine = get_engine(conn_str)
                code = generate_generic_table_ddl(engine, schema, req.object_name)
            except Exception as e:
                code = f"-- Generic table DDL generator failed: {str(e)}"
        else:
            code = f"-- SQL definition not supported/available for '{req.object_name}' (Type: {req.object_type}) on СУБД {db_type}"

    return {
        "success": True,
        "object_name": req.object_name,
        "object_type": req.object_type,
        "code": code
    }

class InfoSummaryRequest(BaseModel):
    connection_string: str
    database_name: str = ""
    schema_name: str = ""
    object_name: str
    object_type: str  # 'table', 'view', 'procedure', 'function', 'trigger', 'index'
    filters: dict = None

@app.post("/api/object-info-summary")
def get_object_info_summary(req: InfoSummaryRequest):
    conn_str = req.connection_string.strip()
    conn_str = convert_jdbc_to_sqlalchemy(conn_str)
    
    # Switch database for MSSQL if database_name is set
    if not conn_str.startswith("sqlite") and req.database_name:
        conn_str = change_database_in_conn_str(conn_str, req.database_name)
    
    if conn_str.startswith("mssql") and "driver=" not in conn_str.lower() and "odbc_connect=" not in conn_str.lower():
        best_driver = get_best_mssql_driver()
        separator = "&" if "?" in conn_str else "?"
        conn_str = f"{conn_str}{separator}driver={best_driver.replace(' ', '+')}"
        if "trustservercertificate=" not in conn_str.lower():
            conn_str = f"{conn_str}&TrustServerCertificate=yes"

    db_type = "sqlite"
    if not conn_str.startswith("sqlite"):
        try:
            engine = get_engine(conn_str)
            db_type = engine.dialect.name
        except Exception:
            db_type = "sqlite"

    schema = req.schema_name or ("dbo" if db_type == "mssql" else "main")
    
    # 1. Fetch details using the existing details logic
    try:
        details_req = DetailsRequest(
            connection_string=req.connection_string,
            database_name=req.database_name,
            schema_name=req.schema_name,
            object_name=req.object_name,
            object_type=req.object_type
        )
        details_res = get_object_details(details_req)
        details = details_res.get("data", {}) if details_res.get("success") else {}
    except Exception:
        details = {}

    # Helper maps for Russian translations
    TYPE_NAMES_RU = {
        "table": "Таблица",
        "view": "Представление (View)",
        "procedure": "Хранимая процедура",
        "function": "Функция",
        "trigger": "Триггер",
        "index": "Индекс",
        "USER_TABLE": "Таблица",
        "VIEW": "Представление (View)",
        "SQL_STORED_PROCEDURE": "Хранимая процедура",
        "SQL_SCALAR_FUNCTION": "Скалярная функция",
        "SQL_TABLE_VALUED_FUNCTION": "Табличная функция",
        "SQL_TRIGGER": "Триггер",
        "INDEX": "Индекс",
    }

    def normalize_object_type(t: str) -> str:
        if not t:
            return "table"
        t_upper = t.upper()
        if "VIEW" in t_upper or t_upper == "V":
            return "view"
        if "INDEX" in t_upper:
            return "index"
        if "PROCEDURE" in t_upper or t_upper == "P":
            return "procedure"
        if "FUNCTION" in t_upper or t_upper in ("FN", "IF", "TF"):
            return "function"
        if "TRIGGER" in t_upper or t_upper == "TR":
            return "trigger"
        return "table"

    related_objects = []
    seen_relations = set()

    def add_relation(name: str, raw_type: str, desc: str):
        if not name or name.lower() == req.object_name.lower():
            return
        norm_type = normalize_object_type(raw_type)
        key = (name.lower(), norm_type)
        if key not in seen_relations:
            seen_relations.add(key)
            related_objects.append({
                "name": name,
                "type": norm_type,
                "relation_description": desc
            })

    # Add relations from basic details query
    if details:
        for dep in details.get("incoming_dependencies", []):
            add_relation(dep["name"], dep["type"], "Входящая зависимость (другие объекты ссылаются на этот объект)")
        for dep in details.get("outgoing_dependencies", []):
            add_relation(dep["name"], dep["type"], "Исходящая зависимость (этот объект ссылается на другие объекты)")
        for fk in details.get("foreign_keys", []):
            parent = fk.get("parent_table")
            ref = fk.get("referenced_table")
            fk_name = fk.get("name", "FK")
            if parent.lower() == req.object_name.lower():
                add_relation(ref, "table", f"Внешний ключ [{fk_name}] (родительская таблица, на которую ссылается текущая таблица)")
            elif ref.lower() == req.object_name.lower():
                add_relation(parent, "table", f"Внешний ключ [{fk_name}] (дочерняя таблица, которая ссылается на текущую таблицу)")
        for trig in details.get("triggers", []):
            add_relation(trig["name"], "trigger", f"Связанный триггер ({trig.get('status', 'Включен')})")
        for syn in details.get("synonyms", []):
            add_relation(syn["name"], "synonym", "Синоним (альтернативное имя для этого объекта)")

    # 2. Fetch extra relationships (indexes, parent tables) from DB
    extra_relations = []
    try:
        engine = get_engine(conn_str)
        with engine.connect() as conn:
            # A. If table: get indexes
            if req.object_type == "table":
                if db_type == "sqlite":
                    idx_rows = conn.execute(
                        text("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = :tbl AND name NOT LIKE 'sqlite_autoindex%'"),
                        {"tbl": req.object_name}
                    ).fetchall()
                    for r in idx_rows:
                        extra_relations.append((r[0], "index", "Связанный индекс (индекс, построенный для данной таблицы)"))
                elif db_type == "mssql":
                    query = """
                        SELECT i.name 
                        FROM sys.indexes i
                        INNER JOIN sys.objects o ON i.object_id = o.object_id
                        INNER JOIN sys.schemas s ON o.schema_id = s.schema_id
                        WHERE o.name = :tbl AND s.name = :schema AND i.type > 0 AND i.is_hypothetical = 0
                    """
                    idx_rows = conn.execute(text(query), {"tbl": req.object_name, "schema": schema}).fetchall()
                    for r in idx_rows:
                        extra_relations.append((r[0], "index", "Связанный индекс (индекс, построенный для данной таблицы)"))
            
            # B. If index: get parent table
            elif req.object_type == "index":
                if db_type == "sqlite":
                    tbl_row = conn.execute(
                        text("SELECT tbl_name FROM sqlite_master WHERE type = 'index' AND name = :name"),
                        {"name": req.object_name}
                    ).fetchone()
                    if tbl_row:
                        extra_relations.append((tbl_row[0], "table", "Родительская таблица (таблица, для которой построен данный индекс)"))
                elif db_type == "mssql":
                    query = """
                        SELECT o.name 
                        FROM sys.indexes i
                        INNER JOIN sys.objects o ON i.object_id = o.object_id
                        INNER JOIN sys.schemas s ON o.schema_id = s.schema_id
                        WHERE i.name = :name AND s.name = :schema
                    """
                    tbl_row = conn.execute(text(query), {"name": req.object_name, "schema": schema}).fetchone()
                    if tbl_row:
                        extra_relations.append((tbl_row[0], "table", "Родительская таблица (таблица, для которой построен данный индекс)"))
            
            # C. If trigger: get parent table
            elif req.object_type == "trigger":
                if db_type == "sqlite":
                    tbl_row = conn.execute(
                        text("SELECT tbl_name FROM sqlite_master WHERE type = 'trigger' AND name = :name"),
                        {"name": req.object_name}
                    ).fetchone()
                    if tbl_row:
                        extra_relations.append((tbl_row[0], "table", "Родительская таблица (таблица, на которую установлен данный триггер)"))
                elif db_type == "mssql":
                    query = """
                        SELECT OBJECT_NAME(parent_id) 
                        FROM sys.triggers 
                        WHERE name = :name
                    """
                    tbl_row = conn.execute(text(query), {"name": req.object_name}).fetchone()
                    if tbl_row:
                        extra_relations.append((tbl_row[0], "table", "Родительская таблица (таблица, на которую установлен данный триггер)"))
    except Exception:
        pass

    for name, r_type, desc in extra_relations:
        add_relation(name, r_type, desc)

    # Filter related objects based on filters parameter if present
    if req.filters:
        filtered_related = []
        for rel in related_objects:
            rel_type = rel["type"]
            key = rel_type
            if rel_type == "table":
                key = "tables"
            elif rel_type == "view":
                key = "views"
            elif rel_type == "procedure":
                key = "procedures"
            elif rel_type == "function":
                key = "functions"
            elif rel_type == "trigger":
                key = "triggers"
            elif rel_type == "index":
                key = "indexes"
                
            if req.filters.get(key, True):
                filtered_related.append(rel)
        related_objects = filtered_related

    # 3. Fetch SQL code of the main object
    try:
        main_code_res = get_object_code(CodeRequest(
            connection_string=req.connection_string,
            database_name=req.database_name,
            schema_name=req.schema_name,
            object_name=req.object_name,
            object_type=req.object_type
        ))
        object_code = main_code_res.get("code")
    except Exception as e:
        object_code = f"-- Ошибка при получении кода объекта: {str(e)}"

    # 4. Fetch SQL code for each related object
    relations_data = []
    for rel in related_objects:
        rel_name = rel["name"]
        rel_type = rel["type"]
        rel_desc = rel["relation_description"]
        
        rel_code = None
        if rel_type in ("table", "view", "procedure", "function", "trigger"):
            try:
                code_res = get_object_code(CodeRequest(
                    connection_string=req.connection_string,
                    database_name=req.database_name,
                    schema_name=req.schema_name,
                    object_name=rel_name,
                    object_type=rel_type
                ))
                rel_code = code_res.get("code")
            except Exception:
                rel_code = None
                
        relations_data.append({
            "name": rel_name,
            "type": rel_type,
            "relation_type": rel_type,
            "relation_description": rel_desc,
            "code": rel_code
        })

    # 5. Build beautiful Russian text summary
    object_type_ru = TYPE_NAMES_RU.get(req.object_type, req.object_type)
    schema_label = req.schema_name or ("dbo" if db_type == "mssql" else "main")
    db_label = req.database_name or "default"
    
    lines = []
    lines.append("=" * 80)
    lines.append(f"СВОДНАЯ ИНФОРМАЦИЯ ОБ ОБЪЕКТЕ: {req.object_name}")
    lines.append(f"Тип объекта: {object_type_ru}")
    lines.append(f"База данных: {db_label} | Схема: {schema_label}")
    lines.append("=" * 80)
    lines.append("")
    
    lines.append("-" * 80)
    lines.append("1. ИСХОДНЫЙ КОД ОБЪЕКТА")
    lines.append("-" * 80)
    if object_code:
        lines.append(object_code)
    else:
        lines.append("(Код для данного объекта недоступен или отсутствует)")
    lines.append("")
    
    lines.append("-" * 80)
    lines.append(f"2. СВЯЗИ И СВЯЗАННЫЕ ОБЪЕКТЫ ({len(relations_data)})")
    lines.append("-" * 80)
    
    if not relations_data:
        lines.append("Связи с другими объектами не обнаружены.")
    else:
        for i, rel in enumerate(relations_data, 1):
            rel_type_ru = TYPE_NAMES_RU.get(rel["type"], rel["type"])
            lines.append(f"● Связь #{i}: {rel['name']} ({rel_type_ru})")
            lines.append(f"  Характер связи: {rel['relation_description']}")
            if rel["code"]:
                lines.append("  Исходный код:")
                indented_code = "\n".join("    " + line for line in rel["code"].splitlines())
                lines.append(indented_code)
            else:
                lines.append("  (Исходный код связанного объекта недоступен или отсутствует)")
            lines.append("-" * 50)
            
    text_summary = "\n".join(lines)

    return {
        "success": True,
        "json": {
            "object": {
                "name": req.object_name,
                "type": req.object_type,
                "code": object_code
            },
            "relations": relations_data
        },
        "text": text_summary
    }

class QueryRequest(BaseModel):
    connection_string: str
    database_name: str = ""
    schema_name: str = ""
    query_sql: str

@app.post("/api/query-data")
def query_data(req: QueryRequest):
    conn_str = req.connection_string.strip()
    conn_str = convert_jdbc_to_sqlalchemy(conn_str)
    
    # If MSSQL and database name is specified, switch database connection
    if not conn_str.startswith("sqlite") and req.database_name:
        conn_str = change_database_in_conn_str(conn_str, req.database_name)
        
    if conn_str.startswith("mssql") and "driver=" not in conn_str.lower() and "odbc_connect=" not in conn_str.lower():
        best_driver = get_best_mssql_driver()
        separator = "&" if "?" in conn_str else "?"
        conn_str = f"{conn_str}{separator}driver={best_driver.replace(' ', '+')}"
        if "trustservercertificate=" not in conn_str.lower():
            conn_str = f"{conn_str}&TrustServerCertificate=yes"

    sql = req.query_sql.strip()
    
    # Validation: must be SELECT
    if not sql.lower().startswith("select"):
        raise HTTPException(status_code=400, detail="Разрешены только SELECT-запросы.")
        
    # Prevent stacked queries (simple check)
    check_sql = sql.rstrip(";")
    if ";" in check_sql:
        raise HTTPException(status_code=400, detail="Выполнение нескольких SQL-команд одновременно запрещено.")

    try:
        engine = get_engine(conn_str)
        with engine.connect() as conn:
            result = conn.execute(text(sql))
            columns = list(result.keys())
            rows = []
            for row in result:
                row_dict = {}
                for idx, col_name in enumerate(columns):
                    val = row[idx]
                    if val is None:
                        row_dict[col_name] = None
                    elif hasattr(val, "isoformat"):
                        row_dict[col_name] = val.isoformat()
                    elif isinstance(val, (bytes, bytearray)):
                        row_dict[col_name] = "<binary data>"
                    else:
                        row_dict[col_name] = str(val) if not isinstance(val, (int, float, bool)) else val
                rows.append(row_dict)
            return {
                "success": True,
                "columns": columns,
                "rows": rows
            }
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

def extract_sql_parameters(sql_content: str):
    if not sql_content:
        return []
    clean = re.sub(r'--.*', '', sql_content)
    clean = re.sub(r'/\*.*?\*/', '', clean, flags=re.DOTALL)
    
    params = []
    seen = set()
    
    # 1. Try matching CREATE PROCEDURE or CREATE FUNCTION headers
    proc_match = re.search(
        r'(?:CREATE|ALTER)\s+(?:PROCEDURE|PROC|FUNCTION)\s+(?:\[?\w+\]?\.)?\[?(\w+)\]?\s*(?:\((.*?)\)|(.*?))\s+(?:RETURNS|AS|BEGIN)',
        clean,
        re.IGNORECASE | re.DOTALL
    )
    if proc_match:
        params_block = proc_match.group(2) or proc_match.group(3) or ""
        proc_param_pattern = re.compile(
            r'(@\w+)\s+([a-zA-Z0-9_]+(?:\s*\([^)]*\))?)(?:\s*=\s*([^,\r\n]+?))?(?:\s+(OUTPUT|OUT))?(?:\s*(?:,|$))',
            re.IGNORECASE
        )
        for m in proc_param_pattern.finditer(params_block):
            p_name = m.group(1)
            p_type = re.sub(r'\s+', '', m.group(2).strip().upper())
            default_val = m.group(3).strip() if m.group(3) else None
            is_out = bool(m.group(4))
            if p_name not in seen:
                seen.add(p_name)
                clean_def = default_val
                if clean_def:
                    if (clean_def.startswith("'") and clean_def.endswith("'")) or (clean_def.startswith("N'") and clean_def.endswith("'")):
                        clean_def = re.sub(r"^N?'(.*)'$", r"\1", clean_def)
                params.append({
                    'name': p_name,
                    'type': p_type,
                    'is_optional': default_val is not None,
                    'default_value': clean_def,
                    'is_output': is_out
                })
        if params:
            return params

    # 2. Check for DECLARE statements in plain scripts
    declare_pattern = re.compile(
        r'DECLARE\s+(@\w+)\s+([a-zA-Z0-9_]+(?:\s*\([^)]*\))?)(?:\s*=\s*([^;\r\n]+?))?\s*(?:;|\r|\n|$)',
        re.IGNORECASE
    )
    assigned_vars = set(re.findall(r'(?:SET|SELECT)\s+(@\w+)\s*=', clean, re.IGNORECASE))
    
    declare_params = []
    for m in declare_pattern.finditer(clean):
        v_name = m.group(1)
        v_type = re.sub(r'\s+', '', m.group(2).strip().upper())
        raw_default = m.group(3).strip() if m.group(3) else None
        
        # If variable has no default value and is assigned later (like internal @SQL), skip it
        if raw_default is None and v_name in assigned_vars:
            continue
            
        clean_default = raw_default
        if clean_default:
            if (clean_default.startswith("'") and clean_default.endswith("'")) or (clean_default.startswith("N'") and clean_default.endswith("'")):
                clean_default = re.sub(r"^N?'(.*)'$", r"\1", clean_default)
                
        if v_name not in seen:
            seen.add(v_name)
            declare_params.append({
                'name': v_name,
                'type': v_type,
                'is_optional': raw_default is not None,
                'default_value': clean_default,
                'is_output': False
            })
    if declare_params:
        return declare_params

    # 3. Check for EXEC / EXECUTE statements with named parameters: @param = 'value'
    exec_param_pattern = re.compile(
        r'(@\w+)\s*=\s*([^,\r\n;]+)',
        re.IGNORECASE
    )
    exec_params = []
    for m in exec_param_pattern.finditer(clean):
        p_name = m.group(1)
        raw_val = m.group(2).strip()
        clean_val = raw_val
        if (clean_val.startswith("'") and clean_val.endswith("'")) or (clean_val.startswith("N'") and clean_val.endswith("'")):
            clean_val = re.sub(r"^N?'(.*)'$", r"\1", clean_val)
            
        # Detect type heuristically
        clean_name = p_name.lower()
        if clean_val.isdigit():
            p_type = 'INT' if int(clean_val) < 2147483647 else 'BIGINT'
        elif any(clean_val.lower().endswith(x) for x in ('.0', '.1', '.2', '.3', '.4', '.5', '.6', '.7', '.8', '.9')):
            p_type = 'DECIMAL(18,2)'
        elif clean_name.endswith(('date', 'dt', 'time', 'datetime', 'timestamp', '_at', '_on')) or clean_name.startswith(('date_', 'dt_', 'from_', 'to_')) or clean_name in ('from', 'to', 'start', 'end', 'period', 'since', 'until', 'backup'):
            p_type = 'DATETIME' if ('time' in clean_name or ':' in clean_val) else 'DATE'
        else:
            p_type = 'VARCHAR(255)'

        if p_name not in seen:
            seen.add(p_name)
            exec_params.append({
                'name': p_name,
                'type': p_type,
                'is_optional': True,
                'default_value': clean_val,
                'is_output': False
            })
    if exec_params:
        return exec_params

    # 4. General SQL query parameter extractor (@param or :param)
    clean_sql_no_strings = re.sub(r'\'[^\']*\'', '', clean)
    matches = re.findall(r'(?:@|:)([a-zA-Z_]\w*)', clean_sql_no_strings)
    for m in matches:
        full_name = '@' + m
        if full_name in seen or m.lower() in ('top', 'rowcount', 'version', 'identity'):
            continue
        seen.add(full_name)
        
        clean_name = m.lower()
        if clean_name.startswith(('is_', 'has_', 'can_', 'should_')) or clean_name in ('active', 'enabled', 'deleted', 'flag'):
            p_type = 'BIT'
        elif clean_name.endswith(('id', 'ids', 'num', 'number', 'count', 'qty', 'quantity', 'age', 'year', 'month', 'day', 'limit', 'offset', 'size', 'page')) or clean_name in ('id', 'count', 'limit', 'offset', 'page', 'size'):
            p_type = 'INT'
        elif any(k in clean_name for k in ('price', 'amount', 'sum', 'total', 'salary', 'cost', 'rate', 'percent', 'balance', 'fee', 'discount')):
            p_type = 'DECIMAL(18,2)'
        elif clean_name.endswith(('date', 'dt', 'time', 'datetime', 'timestamp', '_at', '_on')) or clean_name.startswith(('date_', 'dt_', 'from_', 'to_')) or clean_name in ('from', 'to', 'start', 'end', 'period', 'since', 'until', 'backup'):
            p_type = 'DATETIME' if any(k in clean_name for k in ('time', 'timestamp', 'datetime', '_at')) else 'DATE'
        else:
            p_type = 'VARCHAR(255)'
            
        params.append({
            'name': full_name,
            'type': p_type,
            'is_optional': False,
            'default_value': None,
            'is_output': False
        })
        
    return params

def substitute_script_parameters(sql: str, parameters: dict) -> str:
    if not parameters:
        return sql
    modified_sql = sql
    for k, v in parameters.items():
        clean_k = k if k.startswith('@') else f"@{k}"
        clean_var_name = clean_k[1:]
        
        if v is None or str(v).strip().upper() == 'NULL':
            formatted_val = "NULL"
        elif isinstance(v, (int, float)):
            formatted_val = str(v)
        elif isinstance(v, bool):
            formatted_val = "1" if v else "0"
        else:
            str_v = str(v).replace("'", "''")
            if str_v.isdigit():
                formatted_val = str_v
            else:
                formatted_val = f"'{str_v}'"
            
        # Pattern 1: DECLARE @Var Type = old_val;
        pattern_declare_val = re.compile(
            rf'(DECLARE\s+@{clean_var_name}\s+[a-zA-Z0-9_]+(?:\s*\([^)]*\))?\s*=\s*)([^;\r\n]+?)(\s*[;\r\n])',
            re.IGNORECASE
        )
        if pattern_declare_val.search(modified_sql):
            modified_sql = pattern_declare_val.sub(rf'\g<1>{formatted_val}\g<3>', modified_sql)
            continue

        # Pattern 2: DECLARE @Var Type;
        pattern_declare_noval = re.compile(
            rf'(DECLARE\s+@{clean_var_name}\s+[a-zA-Z0-9_]+(?:\s*\([^)]*\))?)(\s*[;\r\n])',
            re.IGNORECASE
        )
        if pattern_declare_noval.search(modified_sql):
            modified_sql = pattern_declare_noval.sub(rf'\g<1> = {formatted_val}\g<2>', modified_sql)
            continue

        # Pattern 3: @Param = old_val (e.g. in EXEC Proc @Param = ...)
        pattern_exec_param = re.compile(
            rf'(@{clean_var_name}\s*=\s*)([^,;\r\n]+?)(\s*(?:[,;\r\n]|$))',
            re.IGNORECASE
        )
        if pattern_exec_param.search(modified_sql):
            modified_sql = pattern_exec_param.sub(rf'\g<1>{formatted_val}\g<3>', modified_sql)
            continue

        # Pattern 4: Bare @Param (e.g. WHERE id = @UserId)
        pattern_bare = re.compile(
            rf'@{clean_var_name}(?![a-zA-Z0-9_])',
            re.IGNORECASE
        )
        modified_sql = pattern_bare.sub(formatted_val, modified_sql)

    return modified_sql

def execute_custom_sql(conn_str: str, database_name: str, schema_name: str, sql_content: str, parameters: dict):
    conn_str = conn_str.strip()
    conn_str = convert_jdbc_to_sqlalchemy(conn_str)
    if not conn_str.startswith("sqlite") and database_name:
        conn_str = change_database_in_conn_str(conn_str, database_name)
    if conn_str.startswith("mssql") and "driver=" not in conn_str.lower() and "odbc_connect=" not in conn_str.lower():
        best_driver = get_best_mssql_driver()
        separator = "&" if "?" in conn_str else "?"
        conn_str = f"{conn_str}{separator}driver={best_driver.replace(' ', '+')}"
        if "trustservercertificate=" not in conn_str.lower():
            conn_str = f"{conn_str}&TrustServerCertificate=yes"

    db_type = "sqlite"
    if not conn_str.startswith("sqlite"):
        try:
            engine = get_engine(conn_str)
            db_type = engine.dialect.name
        except Exception:
            db_type = "sqlite"

    # 1. Substitute all parameters directly in script text
    sql_to_run = substitute_script_parameters(sql_content, parameters)
    
    if db_type == "sqlite":
        db_path = conn_str
        for prefix in ("sqlite+pysqlite:///", "sqlite+pysqlite://", "sqlite:///", "sqlite://"):
            if db_path.startswith(prefix):
                db_path = db_path[len(prefix):]
                break
        conn = sqlite3.connect(db_path)
        try:
            cursor = conn.cursor()
            try:
                cursor.execute(sql_to_run)
                if cursor.description:
                    columns = [d[0] for d in cursor.description]
                    rows = []
                    for r in cursor.fetchall():
                        row_dict = {col: str(r[i]) if r[i] is not None and not isinstance(r[i], (int, float, bool)) else r[i] for i, col in enumerate(columns)}
                        rows.append(row_dict)
                    return {"success": True, "columns": columns, "rows": rows}
                else:
                    conn.commit()
                    return {"success": True, "columns": ["status"], "rows": [{"status": "Скрипт выполнен успешно"}]}
            except (sqlite3.Warning, sqlite3.ProgrammingError, sqlite3.OperationalError):
                cursor.executescript(sql_to_run)
                conn.commit()
                return {"success": True, "columns": ["status"], "rows": [{"status": "Скрипт выполнен успешно"}]}
        finally:
            conn.close()
    else:
        engine = get_engine(conn_str)
        
        # Split MSSQL scripts by GO separator if present
        if db_type == "mssql":
            batches = []
            current_batch = []
            for line in sql_to_run.splitlines():
                if line.strip().upper() == "GO":
                    if current_batch:
                        batches.append("\n".join(current_batch))
                        current_batch = []
                else:
                    current_batch.append(line)
            if current_batch:
                batches.append("\n".join(current_batch))
        else:
            batches = [sql_to_run]

        last_columns = []
        last_rows = []
        has_rows = False
        captured_messages = []
        total_affected = 0

        # Execute using raw DBAPI connection with autocommit so USE master, RESTORE, EXEC work flawlessly
        raw_conn = engine.raw_connection()
        try:
            if hasattr(raw_conn, 'autocommit'):
                raw_conn.autocommit = True
            cursor = raw_conn.cursor()
            try:
                for batch in batches:
                    batch_strip = batch.strip()
                    if not batch_strip:
                        continue
                    cursor.execute(batch_strip)
                    
                    # Capture cursor.messages if any (PRINT statements from SQL Server)
                    if hasattr(cursor, 'messages') and cursor.messages:
                        for msg in cursor.messages:
                            msg_text = str(msg[1]) if isinstance(msg, (list, tuple)) and len(msg) > 1 else str(msg)
                            clean_msg = re.sub(r'^\[Microsoft\]\[ODBC Driver \d+ for SQL Server\]\[SQL Server\]', '', msg_text).strip()
                            if clean_msg and clean_msg not in captured_messages:
                                captured_messages.append(clean_msg)
                                
                    # Fetch all result sets
                    while True:
                        if cursor.description:
                            columns = [d[0] for d in cursor.description]
                            rows = []
                            for row in cursor.fetchall():
                                row_dict = {}
                                for idx, col_name in enumerate(columns):
                                    val = row[idx]
                                    if val is None:
                                        row_dict[col_name] = None
                                    elif hasattr(val, "isoformat"):
                                        row_dict[col_name] = val.isoformat()
                                    elif isinstance(val, (bytes, bytearray)):
                                        row_dict[col_name] = "<binary data>"
                                    else:
                                        row_dict[col_name] = str(val) if not isinstance(val, (int, float, bool)) else val
                                rows.append(row_dict)
                            last_columns = columns
                            last_rows = rows
                            has_rows = True
                        else:
                            if cursor.rowcount and cursor.rowcount != -1:
                                total_affected += cursor.rowcount
                        if not cursor.nextset():
                            break
            finally:
                cursor.close()
        finally:
            raw_conn.close()

        if has_rows:
            return {"success": True, "columns": last_columns, "rows": last_rows}
        elif captured_messages:
            return {
                "success": True,
                "columns": ["message"],
                "rows": [{"message": m} for m in captured_messages]
            }
        else:
            return {
                "success": True,
                "columns": ["status", "rows_affected"],
                "rows": [{"status": "Скрипт выполнен успешно", "rows_affected": total_affected}]
            }

@app.post("/api/object-parameters")
def get_object_parameters(req: ParametersRequest):
    if req.object_type in ("custom_script", "my_script"):
        all_scripts = get_custom_scripts()
        for s in all_scripts:
            if s["name"] == req.object_name or str(s["id"]) == req.object_name:
                params = extract_sql_parameters(s["sql_content"])
                return {"success": True, "parameters": params}
        return {"success": False, "detail": f"Скрипт '{req.object_name}' не найден"}

    conn_str = req.connection_string.strip()
    conn_str = convert_jdbc_to_sqlalchemy(conn_str)
    
    if not conn_str.startswith("sqlite") and req.database_name:
        conn_str = change_database_in_conn_str(conn_str, req.database_name)
    if conn_str.startswith("mssql") and "driver=" not in conn_str.lower() and "odbc_connect=" not in conn_str.lower():
        best_driver = get_best_mssql_driver()
        separator = "&" if "?" in conn_str else "?"
        conn_str = f"{conn_str}{separator}driver={best_driver.replace(' ', '+')}"
        if "trustservercertificate=" not in conn_str.lower():
            conn_str = f"{conn_str}&TrustServerCertificate=yes"

    db_type = "sqlite"
    if not conn_str.startswith("sqlite"):
        try:
            engine = get_engine(conn_str)
            db_type = engine.dialect.name
        except Exception:
            db_type = "sqlite"

    params = []
    schema = req.schema_name or ("dbo" if db_type == "mssql" else "main")

    if db_type == "sqlite":
        # Handle SQLite demo mocks
        mock_params = {
            "get_user_roles_proc": [
                {"name": "@UserId", "type": "INT", "is_optional": False, "is_output": False}
            ],
            "archive_inactive_posts_proc": [],
            "calculate_post_rating_fn": [
                {"name": "@PostId", "type": "INT", "is_optional": False, "is_output": False}
            ],
            "get_author_comments_count_fn": [
                {"name": "@AuthorId", "type": "INT", "is_optional": False, "is_output": False}
            ]
        }
        if req.object_name in mock_params:
            params = mock_params[req.object_name]
            
    elif db_type == "mssql":
        try:
            engine = get_engine(conn_str)
            full_name = f"{schema}.{req.object_name}"
            def do_get_params():
                result_params = []
                # Fetch routine definition first to check defaults
                definition = ""
                with engine.connect() as conn:
                    res_def = conn.execute(
                        text("SELECT definition FROM sys.all_sql_modules WHERE object_id = OBJECT_ID(:full_name)"),
                        {"full_name": full_name}
                    ).fetchone()
                    if res_def and res_def[0]:
                        definition = res_def[0]
                    else:
                        res_def = conn.execute(
                            text("SELECT OBJECT_DEFINITION(OBJECT_ID(:full_name))"),
                            {"full_name": full_name}
                        ).scalar()
                        if res_def:
                            definition = res_def
                        else:
                            try:
                                res_help = conn.execute(
                                    text("EXEC sp_helptext :full_name"),
                                    {"full_name": full_name}
                                ).fetchall()
                                if res_help:
                                    definition = "".join([row[0] for row in res_help])
                            except Exception:
                                pass
                
                import re
                def extract_proc_defaults(def_text):
                    if not def_text:
                        return {}
                    clean = re.sub(r'--.*', '', def_text)
                    clean = re.sub(r'/\*.*?\*/', '', clean, flags=re.DOTALL)
                    
                    # Isolate header between CREATE/ALTER PROCEDURE/FUNCTION and AS/BEGIN
                    header_match = re.search(
                        r'(?:CREATE|ALTER)\s+(?:PROCEDURE|PROC|FUNCTION)\s+(?:\[?\w+\]?\.)?\[?\w+\]?\s*(?:\((.*?)\)|(.*?))\s+(?:RETURNS|AS|BEGIN)',
                        clean,
                        re.IGNORECASE | re.DOTALL
                    )
                    if not header_match:
                        as_match = re.search(r'\b(?:AS|BEGIN)\b', clean, re.IGNORECASE)
                        header_text = clean[:as_match.start()] if as_match else clean
                    else:
                        header_text = header_match.group(1) or header_match.group(2) or ""

                    defaults_map = {}
                    # Match: @ParamName DataType [= DefaultValue]
                    pattern = re.compile(r'(@\w+)\s+[^=,()\r\n]+(?:\([^)]*\))?\s*=\s*([^,\r\n\)]+)', re.IGNORECASE)
                    for m in pattern.finditer(header_text):
                        p_name = m.group(1)
                        raw_val = m.group(2).strip()
                        clean_val = raw_val
                        if (clean_val.startswith("'") and clean_val.endswith("'")) or (clean_val.startswith("N'") and clean_val.endswith("'")):
                            clean_val = re.sub(r"^N?'(.*)'$", r"\1", clean_val)
                        defaults_map[p_name.lower()] = clean_val
                    return defaults_map

                proc_defaults = extract_proc_defaults(definition)

                with engine.connect() as conn:
                    res_params = conn.execute(
                        text("""
                            SELECT 
                                p.name AS parameter_name,
                                t.name AS type_name,
                                p.is_output
                            FROM sys.parameters p
                            INNER JOIN sys.types t ON p.user_type_id = t.user_type_id
                            WHERE p.object_id = OBJECT_ID(:full_name)
                            ORDER BY p.parameter_id
                        """),
                        {"full_name": full_name}
                    )
                    for row in res_params:
                        # skip return value parameter if it's there
                        if row[0] == '' or row[0] is None:
                            continue
                        p_name = row[0]
                        p_def = proc_defaults.get(p_name.lower())
                        result_params.append({
                            "name": p_name,
                            "type": row[1].upper(),
                            "is_optional": p_def is not None,
                            "default_value": p_def,
                            "is_output": bool(row[2])
                        })
                return result_params

            try:
                params.extend(do_get_params())
            except Exception:
                try:
                    engine.dispose()
                except Exception:
                    pass
                params.extend(do_get_params())
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Ошибка извлечения параметров: {str(e)}")

    elif db_type == "postgresql":
        try:
            engine = get_engine(conn_str)
            with engine.connect() as conn:
                res_params = conn.execute(
                    text("""
                        SELECT 
                            p.parameter_name,
                            p.data_type,
                            p.parameter_default,
                            p.parameter_mode
                        FROM information_schema.parameters p
                        INNER JOIN information_schema.routines r 
                            ON p.specific_name = r.specific_name
                        WHERE r.routine_name = :object_name 
                          AND r.routine_schema = :schema
                        ORDER BY p.ordinal_position
                    """),
                    {"object_name": req.object_name, "schema": schema}
                )
                for row in res_params:
                    params.append({
                        "name": row[0] or f"param_{len(params)+1}",
                        "type": row[1].upper(),
                        "is_optional": row[2] is not None,
                        "is_output": row[3] == 'OUT' or row[3] == 'INOUT'
                    })
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Ошибка извлечения параметров: {str(e)}")

    return {"success": True, "parameters": params}

@app.post("/api/execute-object")
def execute_object(req: ExecuteObjectRequest):
    if req.object_type in ("custom_script", "my_script"):
        all_scripts = get_custom_scripts()
        target_script = None
        for s in all_scripts:
            if s["name"] == req.object_name or str(s["id"]) == req.object_name:
                target_script = s
                break
        if not target_script:
            raise HTTPException(status_code=404, detail=f"Скрипт '{req.object_name}' не найден в локальной БД")
        return execute_custom_sql(
            conn_str=req.connection_string,
            database_name=req.database_name,
            schema_name=req.schema_name,
            sql_content=target_script["sql_content"],
            parameters=req.parameters
        )

    conn_str = req.connection_string.strip()
    conn_str = convert_jdbc_to_sqlalchemy(conn_str)
    
    if not conn_str.startswith("sqlite") and req.database_name:
        conn_str = change_database_in_conn_str(conn_str, req.database_name)
    if conn_str.startswith("mssql") and "driver=" not in conn_str.lower() and "odbc_connect=" not in conn_str.lower():
        best_driver = get_best_mssql_driver()
        separator = "&" if "?" in conn_str else "?"
        conn_str = f"{conn_str}{separator}driver={best_driver.replace(' ', '+')}"
        if "trustservercertificate=" not in conn_str.lower():
            conn_str = f"{conn_str}&TrustServerCertificate=yes"

    db_type = "sqlite"
    if not conn_str.startswith("sqlite"):
        try:
            engine = get_engine(conn_str)
            db_type = engine.dialect.name
        except Exception:
            db_type = "sqlite"

    schema = req.schema_name or ("dbo" if db_type == "mssql" else "main")

    if db_type == "sqlite":
        # Handle SQLite demo mocks
        if req.object_name == "get_user_roles_proc":
            user_id = req.parameters.get("@UserId")
            # Return roles based on user_id
            rows = [
                {"role_id": 1, "role_name": "Администратор", "user_id": user_id},
                {"role_id": 2, "role_name": "Редактор", "user_id": user_id}
            ]
            return {"success": True, "columns": ["role_id", "role_name", "user_id"], "rows": rows}
        elif req.object_name == "archive_inactive_posts_proc":
            return {"success": True, "columns": ["status", "rows_affected"], "rows": [{"status": "Выполнено", "rows_affected": 5}]}
        elif req.object_name == "calculate_post_rating_fn":
            post_id = req.parameters.get("@PostId")
            return {"success": True, "columns": ["post_id", "rating"], "rows": [{"post_id": post_id, "rating": 4.75}]}
        elif req.object_name == "get_author_comments_count_fn":
            author_id = req.parameters.get("@AuthorId")
            return {"success": True, "columns": ["author_id", "comments_count"], "rows": [{"author_id": author_id, "comments_count": 14}]}
        else:
            return {"success": False, "detail": "Объект не поддерживается в демо-режиме"}

    # SQL Generation for MSSQL and PostgreSQL
    sql = ""
    params_dict = {}
    
    if db_type == "mssql":
        full_name = f"[{schema}].[{req.object_name}]"
        if req.object_type == "procedure":
            # Construct EXEC
            param_list = []
            for k, v in req.parameters.items():
                clean_k = k.replace("@", "")
                param_list.append(f"{k} = :{clean_k}")
                params_dict[clean_k] = v
            
            if param_list:
                sql = f"EXEC {full_name} {', '.join(param_list)}"
            else:
                sql = f"EXEC {full_name}"
        else:
            # Function. Check function type (scalar vs table-valued)
            is_table_valued = False
            try:
                engine = get_engine(conn_str)
                with engine.connect() as conn:
                    res_type = conn.execute(
                        text("SELECT type FROM sys.objects WHERE object_id = OBJECT_ID(:full_name)"),
                        {"full_name": f"{schema}.{req.object_name}"}
                    ).fetchone()
                    if res_type and res_type[0] in ('IF', 'TF'):
                        is_table_valued = True
            except Exception:
                pass
            
            param_list = []
            for k, v in req.parameters.items():
                clean_k = k.replace("@", "")
                param_list.append(f":{clean_k}")
                params_dict[clean_k] = v
                
            if is_table_valued:
                sql = f"SELECT * FROM {full_name}({', '.join(param_list)})"
            else:
                sql = f"SELECT {full_name}({', '.join(param_list)}) AS result"

    elif db_type == "postgresql":
        full_name = f'"{schema}"."{req.object_name}"'
        param_list = []
        for idx, (k, v) in enumerate(req.parameters.items()):
            param_list.append(f":p_{idx}")
            params_dict[f"p_{idx}"] = v
            
        if req.object_type == "procedure":
            sql = f"CALL {full_name}({', '.join(param_list)})"
        else:
            sql = f"SELECT * FROM {full_name}({', '.join(param_list)})"

    if not sql:
        raise HTTPException(status_code=400, detail="Не удалось сгенерировать SQL для запуска.")

    try:
        engine = get_engine(conn_str)
        with engine.connect() as conn:
            result = conn.execute(text(sql), params_dict)
            
            # Check if returns rows
            if result.returns_rows:
                columns = list(result.keys())
                rows = []
                for row in result:
                    row_dict = {}
                    for idx, col_name in enumerate(columns):
                        val = row[idx]
                        if val is None:
                            row_dict[col_name] = None
                        elif hasattr(val, "isoformat"):
                            row_dict[col_name] = val.isoformat()
                        elif isinstance(val, (bytes, bytearray)):
                            row_dict[col_name] = "<binary data>"
                        else:
                            row_dict[col_name] = str(val) if not isinstance(val, (int, float, bool)) else val
                    rows.append(row_dict)
                return {
                    "success": True,
                    "columns": columns,
                    "rows": rows
                }
            else:
                affected = result.rowcount
                return {
                    "success": True,
                    "columns": ["status", "rows_affected"],
                    "rows": [{"status": "Команда выполнена успешно", "rows_affected": affected if affected != -1 else 0}]
                }
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.get("/api/custom-scripts")
def api_list_custom_scripts():
    return {"success": True, "scripts": get_custom_scripts()}

@app.post("/api/custom-scripts")
def api_create_custom_script(req: CustomScriptCreateRequest):
    if not req.name.strip():
        raise HTTPException(status_code=400, detail="Имя скрипта не может быть пустым")
    script = create_custom_script(
        name=req.name.strip(),
        sql_content=req.sql_content,
        description=req.description,
        database_name=req.database_name,
        schema_name=req.schema_name
    )
    log_action_to_db("custom_script_create", f"Создан пользовательский скрипт '{req.name.strip()}' (ID: {script['id']})")
    return {"success": True, "script": script}

@app.post("/api/custom-scripts/save")
def api_save_custom_script(req: CustomScriptSaveRequest):
    if req.id:
        script = update_custom_script(
            script_id=req.id,
            name=req.name.strip() if req.name else None,
            sql_content=req.sql_content,
            description=req.description
        )
        if not script:
            raise HTTPException(status_code=404, detail=f"Скрипт с ID {req.id} не найден")
        log_action_to_db("custom_script_save", f"Обновлен пользовательский скрипт '{script['name']}' (ID: {script['id']})")
        return {"success": True, "script": script}
    else:
        # Check if exists with the same name, or create
        all_s = get_custom_scripts()
        for s in all_s:
            if s["name"] == req.name.strip():
                script = update_custom_script(
                    script_id=s["id"],
                    name=req.name.strip(),
                    sql_content=req.sql_content,
                    description=req.description
                )
                log_action_to_db("custom_script_save", f"Обновлен пользовательский скрипт '{script['name']}' (ID: {script['id']})")
                return {"success": True, "script": script}
        # Otherwise create new
        script = create_custom_script(
            name=req.name.strip(),
            sql_content=req.sql_content,
            description=req.description or ""
        )
        log_action_to_db("custom_script_create", f"Создан пользовательский скрипт '{script['name']}' (ID: {script['id']})")
        return {"success": True, "script": script}

@app.post("/api/custom-scripts/parameters")
def api_custom_script_parameters(req: CustomScriptParamsRequest):
    sql = req.sql_content or ""
    if not sql and req.script_id:
        script = get_custom_script_by_id(req.script_id)
        if script:
            sql = script["sql_content"]
    params = extract_sql_parameters(sql)
    return {"success": True, "parameters": params}

@app.post("/api/custom-scripts/execute")
def api_custom_script_execute(req: CustomScriptExecuteRequest):
    sql = req.sql_content or ""
    if not sql and req.script_id:
        script = get_custom_script_by_id(req.script_id)
        if script:
            sql = script["sql_content"]
    if not sql:
        raise HTTPException(status_code=400, detail="SQL скрипта пуст")
        
    try:
        res = execute_custom_sql(
            conn_str=req.connection_string,
            database_name=req.database_name,
            schema_name=req.schema_name,
            sql_content=sql,
            parameters=req.parameters
        )
        log_sql_to_db(
            connection_string=req.connection_string,
            query_sql=sql[:500],
            status="SUCCESS",
            rows_affected=len(res.get("rows", [])) if "rows" in res else 0
        )
        return res
    except Exception as e:
        log_sql_to_db(
            connection_string=req.connection_string,
            query_sql=sql[:500],
            status="ERROR",
            error_message=str(e)
        )
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/api/custom-scripts/{script_id}")
def api_update_custom_script(script_id: int, req: CustomScriptUpdateRequest):
    script = update_custom_script(
        script_id=script_id,
        name=req.name.strip() if req.name else None,
        sql_content=req.sql_content,
        description=req.description
    )
    if not script:
        raise HTTPException(status_code=404, detail="Скрипт не найден")
    log_action_to_db("custom_script_update", f"Обновлен пользовательский скрипт '{script['name']}' (ID: {script['id']})")
    return {"success": True, "script": script}

@app.delete("/api/custom-scripts/{script_id}")
def api_delete_custom_script(script_id: int):
    script = get_custom_script_by_id(script_id)
    name = script["name"] if script else str(script_id)
    delete_custom_script(script_id)
    log_action_to_db("custom_script_delete", f"Удален пользовательский скрипт '{name}' (ID: {script_id})")
    return {"success": True}

@app.post("/api/ide-execute")
def ide_execute(req: IdeExecuteRequest):
    conn_str = req.connection_string.strip()
    conn_str = convert_jdbc_to_sqlalchemy(conn_str)
    
    if req.database_name:
        conn_str = change_database_in_conn_str(conn_str, req.database_name)
    if conn_str.startswith("mssql") and "driver=" not in conn_str.lower() and "odbc_connect=" not in conn_str.lower():
        best_driver = get_best_mssql_driver()
        separator = "&" if "?" in conn_str else "?"
        conn_str = f"{conn_str}{separator}driver={best_driver.replace(' ', '+')}"
        if "trustservercertificate=" not in conn_str.lower():
            conn_str = f"{conn_str}&TrustServerCertificate=yes"

    sql = req.query_sql.strip()
    
    db_type = "sqlite"
    if not conn_str.startswith("sqlite"):
        try:
            engine = get_engine(conn_str)
            db_type = engine.dialect.name
        except Exception:
            db_type = "sqlite"

    try:
        if db_type == "sqlite":
            db_path = conn_str
            for prefix in ("sqlite+pysqlite:///", "sqlite+pysqlite://", "sqlite:///", "sqlite://"):
                if db_path.startswith(prefix):
                    db_path = db_path[len(prefix):]
                    break
            
            parent_dir = os.path.dirname(db_path)
            if parent_dir:
                try:
                    os.makedirs(parent_dir, exist_ok=True)
                except Exception:
                    pass
                    
            conn = sqlite3.connect(db_path)
            try:
                cursor = conn.cursor()
                try:
                    cursor.execute(sql)
                    if cursor.description:
                        columns = [d[0] for d in cursor.description] if cursor.description else []
                        rows = []
                        limit_val = req.limit_rows if req.limit_rows else None
                        for row in (cursor.fetchmany(limit_val) if limit_val else cursor.fetchall()):
                            row_dict = {}
                            for idx, col_name in enumerate(columns):
                                val = row[idx]
                                row_dict[col_name] = str(val) if val is not None and not isinstance(val, (int, float, bool)) else val
                            rows.append(row_dict)
                        log_sql_to_db(conn_str, sql, "success", rows_affected=len(rows))
                        return {
                            "success": True,
                            "columns": columns,
                            "rows": rows
                        }
                    else:
                        conn.commit()
                        log_sql_to_db(conn_str, sql, "success", rows_affected=0)
                        return {
                            "success": True,
                            "columns": ["status"],
                            "rows": [{"status": "Запрос выполнен успешно"}]
                        }
                except (sqlite3.Warning, sqlite3.ProgrammingError, sqlite3.OperationalError) as e:
                    if "one statement" in str(e).lower() or ";" in sql:
                        cursor.executescript(sql)
                        conn.commit()
                        log_sql_to_db(conn_str, sql, "success", rows_affected=0)
                        return {
                            "success": True,
                            "columns": ["status"],
                            "rows": [{"status": "Скрипт выполнен успешно"}]
                        }
                    else:
                        raise e
            finally:
                conn.close()
        else:
            engine = get_engine(conn_str)
            
            # Split MSSQL scripts by GO separator
            if db_type == "mssql":
                batches = []
                current_batch = []
                for line in sql.splitlines():
                    if line.strip().upper() == "GO":
                        if current_batch:
                            batches.append("\n".join(current_batch))
                            current_batch = []
                    else:
                        current_batch.append(line)
                if current_batch:
                    batches.append("\n".join(current_batch))
            else:
                batches = [sql]
            
            last_columns = []
            last_rows = []
            has_rows = False
            total_affected = 0
            
            with engine.connect().execution_options(autocommit=True) as conn:
                for batch in batches:
                    batch_strip = batch.strip()
                    if not batch_strip:
                        continue
                    
                    result = conn.execute(text(batch_strip))
                    if result.returns_rows:
                        columns = list(result.keys())
                        rows = []
                        fetch_limit = req.limit_rows if req.limit_rows else None
                        raw_rows = result.fetchmany(fetch_limit) if fetch_limit else result.fetchall()
                        for r in raw_rows:
                            row_dict = {}
                            for idx, col_name in enumerate(columns):
                                val = r[idx]
                                if val is None:
                                    row_dict[col_name] = None
                                elif hasattr(val, "isoformat"):
                                    row_dict[col_name] = val.isoformat()
                                elif isinstance(val, (bytes, bytearray)):
                                    row_dict[col_name] = "<binary data>"
                                else:
                                    row_dict[col_name] = str(val) if not isinstance(val, (int, float, bool)) else val
                            rows.append(row_dict)
                        last_columns = columns
                        last_rows = rows
                        has_rows = True
                    else:
                        if result.rowcount and result.rowcount != -1:
                            total_affected += result.rowcount
                try:
                    conn.commit()
                except Exception:
                    pass

            if has_rows:
                log_sql_to_db(conn_str, sql, "success", rows_affected=len(last_rows))
                return {
                    "success": True,
                    "columns": last_columns,
                    "rows": last_rows
                }
            else:
                log_sql_to_db(conn_str, sql, "success", rows_affected=total_affected)
                return {
                    "success": True,
                    "columns": ["status", "rows_affected"],
                    "rows": [{"status": "Скрипт выполнен успешно", "rows_affected": total_affected}]
                }
    except Exception as e:
        log_sql_to_db(conn_str, sql, "failed", error_message=str(e))
        raise HTTPException(status_code=400, detail=str(e))

# --- HIGHLY DETAILED TREE PLAN FORMATTERS ---
import xml.etree.ElementTree as ET
import re
from collections import defaultdict

def parse_mssql_xml_to_text(xml_str):
    if not xml_str:
        return "План выполнения пуст"
    
    try:
        # Strip all namespaces to simplify XML tag searches
        xml_clean = re.sub(r'\sxmlns(:\w+)?="[^"]+"', '', xml_str)
        root = ET.fromstring(xml_clean)
    except Exception as e:
        return f"Ошибка парсинга XML плана: {str(e)}\n\nСырой XML:\n{xml_str[:1500]}..."

    output = []
    
    statements = root.findall(".//StmtSimple")
    for stmt in statements:
        stmt_id = stmt.get("StatementId", "N/A")
        stmt_text = stmt.get("StatementText", "").strip()
        stmt_cost = stmt.get("StatementSubTreeCost", "0")
        stmt_type = stmt.get("StatementType", "")
        
        output.append("=" * 80)
        output.append(f"Statement ID: {stmt_id} | Тип: {stmt_type} | Общая стоимость поддерева: {stmt_cost}")
        if stmt_text:
            output.append(f"SQL текст:\n{stmt_text}")
        output.append("=" * 80)
        
        rel_ops = stmt.findall(".//RelOp")
        if rel_ops:
            visited = set()
            def print_relop(node, indent=""):
                if node in visited:
                    return
                visited.add(node)
                
                node_id = node.get("NodeId", "N/A")
                phys_op = node.get("PhysicalOp", "Operator")
                log_op = node.get("LogicalOp", "Operator")
                est_rows = node.get("EstimateRows", "0")
                est_cpu = node.get("EstimateCPU", "0")
                est_io = node.get("EstimateIO", "0")
                est_cost = node.get("EstimatedTotalSubtreeCost", "0")
                row_size = node.get("AvgRowSize", "0")
                
                obj_str = ""
                obj = node.find(".//Object")
                if obj is not None:
                    db = obj.get("Database", "")
                    sch = obj.get("Schema", "")
                    tbl = obj.get("Table", "")
                    idx = obj.get("Index", "")
                    idx_kind = obj.get("IndexKind", "")
                    obj_str = f"{db}.{sch}.{tbl}"
                    if idx:
                        obj_str += f" ({idx} - индекс: {idx_kind})"

                seek_preds = []
                seek_new = node.find(".//SeekPredicates")
                if seek_new is not None:
                    for scalar in seek_new.findall(".//ScalarOperator"):
                        scalar_str = scalar.get("ScalarString")
                        if scalar_str:
                            seek_preds.append(scalar_str)

                pred_str = ""
                pred = node.find(".//Predicate")
                if pred is not None:
                    scalar = pred.find(".//ScalarOperator")
                    if scalar is not None:
                        pred_str = scalar.get("ScalarString")

                out_cols = []
                out_list = node.find(".//OutputList")
                if out_list is not None:
                    for col_ref in out_list.findall(".//ColumnReference"):
                        col_name = col_ref.get("Column")
                        col_tbl = col_ref.get("Table")
                        if col_name:
                            out_cols.append(f"{col_tbl}.{col_name}" if col_tbl else col_name)

                warnings = []
                warn_node = node.find(".//Warnings")
                if warn_node is not None:
                    for child in list(warn_node):
                        warnings.append(child.tag)

                node_summary = f"{indent}+-- {phys_op} (ID узла: {node_id})"
                output.append(node_summary)
                
                det_ind = indent + "    | "
                output.append(f"{det_ind}Логическая операция: {log_op}")
                if obj_str:
                    output.append(f"{det_ind}Объект базы данных: {obj_str}")
                output.append(f"{det_ind}Метрики: Оценка строк = {est_rows} | Размер строки = {row_size}B")
                output.append(f"{det_ind}Затраты операции: CPU = {est_cpu} | IO = {est_io} | Субдерево = {est_cost}")
                
                if seek_preds:
                    output.append(f"{det_ind}Условия Seek (Seek Predicates):")
                    for sp in seek_preds:
                        output.append(f"{det_ind}  - {sp}")
                
                if pred_str:
                    output.append(f"{det_ind}Условие фильтра (Predicate Filter): {pred_str}")
                
                if out_cols:
                    cols_summary = ", ".join(out_cols[:8])
                    if len(out_cols) > 8:
                        cols_summary += f" ... и еще {len(out_cols) - 8} столбцов"
                    output.append(det_ind + f"Выходные столбцы (Output List): {cols_summary}")
                    
                if warnings:
                    output.append(f"{det_ind}[ВНИМАНИЕ/WARNING] Обнаружено: {', '.join(warnings)}")
                
                output.append(f"{indent}    |")

                def find_direct_child_relops(parent_elm):
                    children = []
                    for child in list(parent_elm):
                        if child.tag == "RelOp":
                            children.append(child)
                        else:
                            children.extend(find_direct_child_relops(child))
                    return children

                direct_children = []
                for child in list(node):
                    if child.tag in ("OutputList", "Warnings"):
                        continue
                    direct_children.extend(find_direct_child_relops(child))

                for child_node in direct_children:
                    print_relop(child_node, indent + "    ")

            top_relops = [r for r in rel_ops if r.get("NodeId") == "0"]
            if not top_relops and rel_ops:
                top_relops = [rel_ops[0]]
            for top_node in top_relops:
                print_relop(top_node)
                
    return "\n".join(output)

def parse_pg_json_to_text(plan_node, indent=""):
    node_type = plan_node.get("Node Type", "Operation")
    rel_name = plan_node.get("Relation Name", "")
    alias = plan_node.get("Alias", "")
    startup_cost = plan_node.get("Startup Cost", 0)
    total_cost = plan_node.get("Total Cost", 0)
    plan_rows = plan_node.get("Plan Rows", 0)
    plan_width = plan_node.get("Plan Width", 0)
    
    output = []
    node_summary = f"{indent}+-- {node_type}"
    if rel_name:
        node_summary += f" на {rel_name}"
        if alias and alias != rel_name:
            node_summary += f" (как {alias})"
    output.append(node_summary)
    
    det_ind = indent + "    | "
    output.append(f"{det_ind}Стоимость выполнения: {startup_cost} .. {total_cost}")
    output.append(f"{det_ind}Оценка записей: {plan_rows} строк | Ширина записи: {plan_width}B")
    
    filter_cond = plan_node.get("Filter", "")
    join_filter = plan_node.get("Join Filter", "")
    index_cond = plan_node.get("Index Cond", "")
    recheck_cond = plan_node.get("Recheck Cond", "")
    
    if filter_cond:
        output.append(f"{det_ind}Условие Filter: {filter_cond}")
    if index_cond:
        output.append(f"{det_ind}Условие Index Cond: {index_cond}")
    if join_filter:
        output.append(f"{det_ind}Условие Join Filter: {join_filter}")
    if recheck_cond:
        output.append(f"{det_ind}Условие Recheck Cond: {recheck_cond}")
        
    actual_rows = plan_node.get("Actual Rows", None)
    actual_loops = plan_node.get("Actual Loops", None)
    if actual_rows is not None:
        output.append(f"{det_ind}Фактически строк: {actual_rows} (loops: {actual_loops})")
        
    output.append(f"{indent}    |")
    
    children = plan_node.get("Plans", [])
    for child in children:
        output.append(parse_pg_json_to_text(child, indent + "    "))
        
    return "\n".join(output)

def parse_sqlite_rows_to_text(rows):
    tree = defaultdict(list)
    nodes = {}
    for r in rows:
        tree[r["parent"]].append(r["id"])
        nodes[r["id"]] = r
        
    output = []
    
    def print_node(node_id, indent=""):
        node = nodes[node_id]
        detail = node["detail"]
        output.append(f"{indent}+-- Шаг {node_id}: {detail}")
        
        children = tree[node_id]
        for child_id in children:
            print_node(child_id, indent + "    ")
            
    roots = []
    for r in rows:
        if r["parent"] not in nodes:
            roots.append(r["id"])
            
    for root_id in roots:
        print_node(root_id)
        
    return "\n".join(output)

@app.post("/api/query-plan")
def query_plan(req: QueryPlanRequest):
    conn_str = req.connection_string.strip()
    conn_str = convert_jdbc_to_sqlalchemy(conn_str)
    
    if not conn_str.startswith("sqlite") and req.database_name:
        conn_str = change_database_in_conn_str(conn_str, req.database_name)
    if conn_str.startswith("mssql") and "driver=" not in conn_str.lower() and "odbc_connect=" not in conn_str.lower():
        best_driver = get_best_mssql_driver()
        separator = "&" if "?" in conn_str else "?"
        conn_str = f"{conn_str}{separator}driver={best_driver.replace(' ', '+')}"
        if "trustservercertificate=" not in conn_str.lower():
            conn_str = f"{conn_str}&TrustServerCertificate=yes"

    sql = req.query_sql.strip()

    db_type = "sqlite"
    if not conn_str.startswith("sqlite"):
        try:
            engine = get_engine(conn_str)
            db_type = engine.dialect.name
        except Exception:
            db_type = "sqlite"

    try:
        if db_type == "sqlite":
            db_path = conn_str.replace("sqlite:///", "")
            conn = sqlite3.connect(db_path)
            cursor = conn.cursor()
            try:
                cursor.execute(f"EXPLAIN QUERY PLAN {sql}")
                rows = cursor.fetchall()
                plan_rows = []
                for r in rows:
                    plan_rows.append({
                        "id": r[0],
                        "parent": r[1],
                        "detail": r[3]
                    })
                
                detailed_text_plan = parse_sqlite_rows_to_text(plan_rows)
                return {
                    "success": True,
                    "db_type": "sqlite",
                    "json_plan": plan_rows,
                    "text_plan": detailed_text_plan
                }
            finally:
                conn.close()
        
        elif db_type == "mssql":
            engine = get_engine(conn_str)
            connection = engine.raw_connection()
            try:
                cursor = connection.cursor()
                if req.database_name:
                    try:
                        cursor.execute(f"USE [{req.database_name}]")
                    except Exception:
                        pass
                xml_plan = ""
                
                # Attempt 1: Try setting SHOWPLAN_XML ON (estimated plan, without execution)
                try:
                    cursor.execute("SET SHOWPLAN_XML ON")
                    cursor.execute(sql)
                    row = cursor.fetchone()
                    if row:
                        xml_plan = row[0]
                    cursor.execute("SET SHOWPLAN_XML OFF")
                except Exception as e1:
                    # Attempt 2: If it fails (e.g. because of #Temp tables),
                    # use STATISTICS XML inside a transaction and ROLLBACK.
                    try:
                        cursor.execute("SET SHOWPLAN_XML OFF")
                    except Exception:
                        pass
                    
                    cursor.execute("BEGIN TRANSACTION")
                    try:
                        cursor.execute("SET STATISTICS XML ON")
                        cursor.execute(sql)
                        
                        # Loop through all result sets to find the XML plan
                        while True:
                            try:
                                if cursor.description:
                                    col_name = cursor.description[0][0]
                                    if "Microsoft SQL Server 2005 XML Showplan" in col_name or "xml" in col_name.lower():
                                        row = cursor.fetchone()
                                        if row:
                                            xml_plan = row[0]
                                            break
                                    
                                    # Fallback: check if the first cell content starts with showplan XML
                                    row = cursor.fetchone()
                                    if row and isinstance(row[0], str) and row[0].strip().startswith("<ShowPlanXML"):
                                        xml_plan = row[0]
                                        break
                            except Exception:
                                pass
                            
                            try:
                                if not cursor.nextset():
                                    break
                            except Exception:
                                break
                    finally:
                        try:
                            cursor.execute("SET STATISTICS XML OFF")
                        except Exception:
                            pass
                        try:
                            cursor.execute("ROLLBACK TRANSACTION")
                        except Exception:
                            pass
                    
                    if not xml_plan:
                        raise e1
                
                detailed_text = parse_mssql_xml_to_text(xml_plan)
                return {
                    "success": True,
                    "db_type": "mssql",
                    "xml_plan": xml_plan,
                    "text_plan": detailed_text
                }
            finally:
                connection.close()

        elif db_type == "postgresql":
            engine = get_engine(conn_str)
            with engine.connect() as conn:
                res_json = conn.execute(text(f"EXPLAIN (FORMAT JSON) {sql}")).scalar()
                
                import json
                try:
                    parsed_json = json.loads(res_json) if isinstance(res_json, str) else res_json
                    if isinstance(parsed_json, list) and len(parsed_json) > 0 and "Plan" in parsed_json[0]:
                        detailed_text = parse_pg_json_to_text(parsed_json[0]["Plan"])
                    else:
                        detailed_text = str(res_json)
                except Exception as e:
                    detailed_text = f"Ошибка построения детального текстового плана: {str(e)}\n\n{str(res_json)}"
                
                return {
                    "success": True,
                    "db_type": "postgresql",
                    "json_plan": res_json,
                    "text_plan": detailed_text
                }
        else:
            return {
                "success": False,
                "detail": f"План запросов не поддерживается для СУБД {db_type}"
            }
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

# ── Local Filesystem API Endpoints ────────────────────────────────────────────
import re
import json

class FileSelectRequest(BaseModel):
    path: str = ""

class FileWriteRequest(BaseModel):
    path: str
    content: str

class FileCreateRequest(BaseModel):
    parent_path: str
    name: str
    is_dir: bool = False

class FileDeleteRequest(BaseModel):
    path: str

def read_file_content_safely(file_path: str) -> str:
    # 1. Try reading with utf-8-sig (handles UTF-8 with BOM)
    try:
        with open(file_path, "r", encoding="utf-8-sig") as f:
            return f.read()
    except UnicodeDecodeError:
        pass
        
    # 2. Try reading with utf-16 (handles UTF-16 LE/BE with BOM)
    try:
        with open(file_path, "r", encoding="utf-16") as f:
            return f.read()
    except (UnicodeDecodeError, Exception):
        pass
        
    # 3. Try reading with windows-1251 (common Russian legacy encoding)
    try:
        with open(file_path, "r", encoding="windows-1251") as f:
            return f.read()
    except UnicodeDecodeError:
        pass
        
    # 4. Final fallback: read with utf-8 replacing invalid characters
    with open(file_path, "r", encoding="utf-8", errors="replace") as f:
        return f.read()

def get_sql_without_comments_py(sql: str) -> str:
    # Strip block comments
    clean = re.sub(r'/\*([\s\S]*?)\*/', lambda m: re.sub(r'[^\r\n]', ' ', m.group(0)), sql)
    # Strip line comments
    clean = re.sub(r'--[^\r\n]*', lambda m: re.sub(r'.', ' ', m.group(0)), clean)
    return clean

def classify_sql_file(file_path: str) -> str:
    try:
        sql = read_file_content_safely(file_path)
    except Exception:
        return "script"
        
    clean = get_sql_without_comments_py(sql)
    
    # Scan for CREATE statements followed by type keywords
    create_matches = re.findall(r'\bCREATE\s+(TABLE|VIEW|PROCEDURE|PROC|FUNCTION|TRIGGER|INDEX)\b', clean, re.IGNORECASE)
    if not create_matches:
        return "script"
        
    matches = []
    for m in create_matches:
        m_upper = m.upper()
        if m_upper == "PROC":
            m_upper = "PROCEDURE"
        matches.append(m_upper.lower())
        
    if len(matches) == 1:
        return matches[0]
    
    if len(set(matches)) == 1:
        return matches[0]
        
    return "mixed"

def log_change(parent_dir: str, action: str, file_path: str, old_content: str = "", new_content: str = ""):
    history_path = os.path.join(parent_dir, "history.json")
    
    diff_summary = ""
    if old_content or new_content:
        old_lines = old_content.splitlines() if old_content else []
        new_lines = new_content.splitlines() if new_content else []
        added = sum(1 for line in new_lines if line not in old_lines)
        removed = sum(1 for line in old_lines if line not in new_lines)
        if added or removed:
            diff_summary = f"+{added} / -{removed} строк"
        else:
            diff_summary = "Без изменений строк"
            
    from datetime import datetime
    entry = {
        "timestamp": datetime.now().isoformat(),
        "action": action,
        "file_name": os.path.basename(file_path),
        "file_path": os.path.abspath(file_path),
        "diff_summary": diff_summary,
        "old_content": old_content,
        "new_content": new_content
    }
    
    history = []
    if os.path.exists(history_path):
        try:
            with open(history_path, "r", encoding="utf-8") as f:
                history = json.load(f)
        except Exception:
            pass
            
    history.insert(0, entry)
    history = history[:500]  # Store up to 500 history entries
    
    try:
        with open(history_path, "w", encoding="utf-8") as f:
            json.dump(history, f, indent=2, ensure_ascii=False)
    except Exception:
        pass

@app.post("/api/files/select-dir")
def select_directory(payload: FileSelectRequest):
    init_dir = payload.path.strip()
    import queue
    q = queue.Queue()
    def tk_picker():
        try:
            import tkinter as tk
            from tkinter import filedialog
            root = tk.Tk()
            root.withdraw()
            root.attributes("-topmost", True)
            res = filedialog.askdirectory(
                title="Выберите папку",
                initialdir=init_dir if os.path.exists(init_dir) else None
            )
            root.destroy()
            q.put(res)
        except Exception:
            q.put(None)
    
    import threading
    t = threading.Thread(target=tk_picker)
    t.start()
    t.join(timeout=30.0)
    
    path = ""
    if not q.empty():
        path = q.get() or ""
        
    if not path:
        path = init_dir if init_dir and os.path.exists(init_dir) else os.getcwd()
        
    if path and os.path.exists(path):
        return {"success": True, "path": os.path.abspath(path)}
    return {"success": False, "detail": "Указанный путь не существует"}

@app.get("/api/files/list")
def list_files(path: str):
    if not path or not os.path.exists(path):
        raise HTTPException(status_code=400, detail="Неверный путь")
    
    def build_tree(dir_path):
        tree = []
        try:
            for entry in os.scandir(dir_path):
                if entry.name.startswith(".") or entry.name in ("__pycache__", "venv", "node_modules", "static", "backend"):
                    continue
                if entry.is_dir():
                    tree.append({
                        "name": entry.name,
                        "path": os.path.abspath(entry.path),
                        "is_dir": True,
                        "children": build_tree(entry.path)
                    })
                else:
                    if entry.name.lower().endswith(".sql"):
                        file_type = classify_sql_file(entry.path)
                        tree.append({
                            "name": entry.name,
                            "path": os.path.abspath(entry.path),
                            "is_dir": False,
                            "file_type": file_type
                        })
        except Exception:
            pass
        tree.sort(key=lambda x: (not x["is_dir"], x["name"].lower()))
        return tree
        
    return {"success": True, "tree": build_tree(path)}

@app.get("/api/files/exists")
def check_file_exists(path: str):
    return {"exists": os.path.exists(path)}

@app.get("/api/files/read")
def read_file(path: str):
    if not os.path.exists(path):
        raise HTTPException(status_code=400, detail="Файл не существует")
    try:
        content = read_file_content_safely(path)
        return {"success": True, "content": content}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/api/files/write")
def write_file(payload: FileWriteRequest):
    try:
        os.makedirs(os.path.dirname(payload.path), exist_ok=True)
        old_content = ""
        existed = os.path.exists(payload.path)
        if existed:
            try:
                old_content = read_file_content_safely(payload.path)
            except Exception:
                pass
                
        with open(payload.path, "w", encoding="utf-8") as f:
            f.write(payload.content)
            
        parent_dir = os.path.dirname(payload.path)
        log_change(parent_dir, "modify" if existed else "create", payload.path, old_content, payload.content)
        return {"success": True}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/api/files/create")
def create_item(payload: FileCreateRequest):
    try:
        target_path = os.path.join(payload.parent_path, payload.name)
        if payload.is_dir:
            os.makedirs(target_path, exist_ok=True)
            log_change(payload.parent_path, "create_dir", target_path)
        else:
            if not target_path.lower().endswith(".sql") and "." not in payload.name:
                target_path += ".sql"
            with open(target_path, "w", encoding="utf-8") as f:
                f.write("")
            log_change(payload.parent_path, "create_file", target_path)
        return {"success": True, "path": os.path.abspath(target_path)}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/api/files/delete")
def delete_item(payload: FileDeleteRequest):
    try:
        if not os.path.exists(payload.path):
            raise HTTPException(status_code=400, detail="Путь не существует")
        
        parent_dir = os.path.dirname(payload.path)
        old_content = ""
        if os.path.isfile(payload.path):
            try:
                old_content = read_file_content_safely(payload.path)
            except Exception:
                pass
                
        if os.path.isdir(payload.path):
            import shutil
            shutil.rmtree(payload.path)
            log_change(parent_dir, "delete_dir", payload.path)
        else:
            os.remove(payload.path)
            log_change(parent_dir, "delete_file", payload.path, old_content)
        return {"success": True}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.get("/api/files/history")
def get_history(folder_path: str, file_path: str = None):
    history_path = os.path.join(folder_path, "history.json")
    if not os.path.exists(history_path):
        return {"success": True, "history": []}
    try:
        with open(history_path, "r", encoding="utf-8") as f:
            history = json.load(f)
        if file_path:
            abs_file_path = os.path.abspath(file_path)
            history = [h for h in history if os.path.abspath(h.get("file_path", "")) == abs_file_path]
        return {"success": True, "history": history}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

# --- ИСТОРИЯ ДЕЙСТВИЙ И НАСТРОЙКИ БД ИСТОРИИ ---

class HistorySettingsRequest(BaseModel):
    new_path: str

@app.post("/api/files/select-file")
def select_file(payload: FileSelectRequest):
    path = payload.path.strip()
    if not path:
        import queue
        q = queue.Queue()
        def tk_picker():
            try:
                import tkinter as tk
                from tkinter import filedialog
                root = tk.Tk()
                root.withdraw()
                root.attributes("-topmost", True)
                res = filedialog.askopenfilename(
                    title="Выберите файл базы данных SQLite",
                    filetypes=[("SQLite Database", "*.db;*.sqlite;*.sqlite3"), ("All Files", "*.*")]
                )
                root.destroy()
                q.put(res)
            except Exception:
                q.put(None)
        
        import threading
        t = threading.Thread(target=tk_picker)
        t.start()
        t.join(timeout=30.0)
        
        if not q.empty():
            path = q.get() or ""
            
    if path:
        return {"success": True, "path": os.path.abspath(path)}
    return {"success": False, "detail": "Файл не выбран"}

class DirSelectRequest(BaseModel):
    path: str = ""

class FileSearchSettingsSave(BaseModel):
    is_enabled: str
    scan_dir: str
    file_extensions: str
    exclude_dirs: str

class GraphViewRecordRequest(BaseModel):
    connection_string: str
    database_name: str
    schema_name: str
    object_name: str
    object_type: str


@app.get("/api/settings/file-search")
def get_file_search_settings():
    try:
        conn = sqlite3.connect(history_db_path)
        try:
            cursor = conn.cursor()
            cursor.execute("SELECT key, value FROM file_search_settings")
            settings = {row[0]: row[1] for row in cursor.fetchall()}
            return {"success": True, "settings": settings}
        finally:
            conn.close()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/settings/file-search")
def save_file_search_settings(req: FileSearchSettingsSave):
    try:
        conn = sqlite3.connect(history_db_path)
        try:
            cursor = conn.cursor()
            cursor.execute("INSERT OR REPLACE INTO file_search_settings (key, value) VALUES ('is_enabled', ?)", (req.is_enabled,))
            cursor.execute("INSERT OR REPLACE INTO file_search_settings (key, value) VALUES ('scan_dir', ?)", (req.scan_dir,))
            cursor.execute("INSERT OR REPLACE INTO file_search_settings (key, value) VALUES ('file_extensions', ?)", (req.file_extensions,))
            cursor.execute("INSERT OR REPLACE INTO file_search_settings (key, value) VALUES ('exclude_dirs', ?)", (req.exclude_dirs,))
            conn.commit()
            return {"success": True}
        finally:
            conn.close()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/history/graph-view/record")
def record_graph_view(req: GraphViewRecordRequest):
    try:
        conn = sqlite3.connect(history_db_path)
        try:
            cursor = conn.cursor()
            cursor.execute("""
                DELETE FROM graph_view_history 
                WHERE connection_string = ? AND database_name = ? AND object_name = ? AND object_type = ?
            """, (req.connection_string, req.database_name, req.object_name, req.object_type))
            cursor.execute("""
                INSERT INTO graph_view_history (connection_string, database_name, schema_name, object_name, object_type)
                VALUES (?, ?, ?, ?, ?)
            """, (req.connection_string, req.database_name, req.schema_name, req.object_name, req.object_type))
            conn.commit()
            return {"success": True}
        finally:
            conn.close()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

def _fetch_graph_view_history(connection_string: str, database_name: str):
    try:
        conn = sqlite3.connect(history_db_path)
        try:
            cursor = conn.cursor()
            cursor.execute("""
                SELECT id, object_name, object_type, schema_name
                FROM graph_view_history
                WHERE connection_string = ? AND database_name = ?
                ORDER BY id ASC
                LIMIT 200
            """, (connection_string, database_name))
            rows = cursor.fetchall()
            history_list = [{"id": r[0], "name": r[1], "type": r[2], "schema": r[3]} for r in rows]
            return {"success": True, "history": history_list}
        finally:
            conn.close()
    except Exception as e:
        clean_err = extract_clean_db_error(e)
        raise HTTPException(status_code=500, detail=clean_err)

@app.post("/api/history/graph-view/list")
def list_graph_view_history_post(req: ScanRequest):
    return _fetch_graph_view_history(req.connection_string, req.database_name or "")

@app.get("/api/history/graph-view/list")
def list_graph_view_history_get(connection_string: str = "", database_name: str = ""):
    return _fetch_graph_view_history(connection_string, database_name)

@app.post("/api/history/settings")
def update_history_settings(req: HistorySettingsRequest):
    return {
        "success": False,
        "active_path": history_db_path,
        "is_locked": True,
        "detail": "Изменение пути к БД отключено: база данных жестко привязана к файлу sqlmanager_history.db в папке программы."
    }

@app.get("/api/history/settings")
def get_history_settings():
    return {
        "active_path": history_db_path,
        "filename": "sqlmanager_history.db",
        "is_locked": True,
        "detail": "База данных жестко привязана к файлу sqlmanager_history.db в папке программы."
    }

@app.get("/api/history/logs")
def get_history_logs():
    try:
        conn = sqlite3.connect(history_db_path)
        try:
            cursor = conn.cursor()
            
            # Получаем подключения (последние 100)
            cursor.execute("SELECT id, timestamp, connection_string, db_type, status FROM connections ORDER BY id DESC LIMIT 100")
            connections = [{"id": r[0], "timestamp": r[1], "connection_string": r[2], "db_type": r[3], "status": r[4]} for r in cursor.fetchall()]
            
            # Получаем SQL скрипты (последние 100)
            cursor.execute("SELECT id, timestamp, connection_string, query_sql, status, error_message, rows_affected FROM sql_history ORDER BY id DESC LIMIT 100")
            sql_history = [{"id": r[0], "timestamp": r[1], "connection_string": r[2], "query_sql": r[3], "status": r[4], "error_message": r[5], "rows_affected": r[6]} for r in cursor.fetchall()]
            
            # Получаем действия (последние 100)
            cursor.execute("SELECT id, timestamp, action_type, details FROM actions ORDER BY id DESC LIMIT 100")
            actions = [{"id": r[0], "timestamp": r[1], "action_type": r[2], "details": r[3]} for r in cursor.fetchall()]
            
            return {
                "success": True,
                "connections": connections,
                "sql_history": sql_history,
                "actions": actions
            }
        finally:
            conn.close()
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Ошибка чтения логов: {str(e)}")

class OpenExplorerRequest(BaseModel):
    file_path: str

@app.post("/api/files/open-explorer")
def open_explorer(req: OpenExplorerRequest):
    p = req.file_path.strip()
    if not p or not os.path.exists(p):
        raise HTTPException(status_code=400, detail="Файл не существует или путь пустой")
    try:
        import subprocess
        norm_path = os.path.normpath(p)
        subprocess.Popen(['explorer', '/select,', norm_path])
        return {"success": True}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

# Монтирование статики с использованием динамического пути
app.mount("/static", StaticFiles(directory=static_dir), name="static")

@app.get("/favicon.ico", include_in_schema=False)
def favicon():
    return Response(status_code=204)

# Отдача главной страницы с использованием динамического пути
@app.get("/")
def get_index():
    index_path = os.path.join(static_dir, "index.html")
    return FileResponse(index_path)

