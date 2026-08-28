import os
import sqlite3
from backend.app.config import history_db_path

def init_history_db(db_path: str = history_db_path):
    p_dir = os.path.dirname(db_path)
    if p_dir:
        os.makedirs(p_dir, exist_ok=True)
    
    conn = sqlite3.connect(db_path)
    try:
        cursor = conn.cursor()
        cursor.execute("""
        CREATE TABLE IF NOT EXISTS connections (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            connection_string TEXT NOT NULL,
            db_type TEXT NOT NULL,
            status TEXT NOT NULL
        );
        """)
        cursor.execute("""
        CREATE TABLE IF NOT EXISTS sql_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            connection_string TEXT NOT NULL,
            query_sql TEXT NOT NULL,
            status TEXT NOT NULL,
            error_message TEXT,
            rows_affected INTEGER DEFAULT 0
        );
        """)
        cursor.execute("""
        CREATE TABLE IF NOT EXISTS actions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            action_type TEXT NOT NULL,
            details TEXT NOT NULL
        );
        """)
        cursor.execute("""
        CREATE TABLE IF NOT EXISTS file_search_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        """)
        cursor.execute("""
        CREATE TABLE IF NOT EXISTS file_hashes (
            file_path TEXT PRIMARY KEY,
            sha256 TEXT NOT NULL,
            last_scanned TEXT NOT NULL
        );
        """)
        cursor.execute("""
        CREATE TABLE IF NOT EXISTS file_object_matches (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            connection_string TEXT NOT NULL,
            database_name TEXT NOT NULL,
            object_name TEXT NOT NULL,
            object_type TEXT NOT NULL,
            module_name TEXT NOT NULL,
            file_path TEXT NOT NULL,
            line_number INTEGER NOT NULL,
            line_text TEXT NOT NULL
        );
        """)
        cursor.execute("""
        CREATE TABLE IF NOT EXISTS graph_view_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            connection_string TEXT NOT NULL,
            database_name TEXT NOT NULL,
            schema_name TEXT NOT NULL,
            object_name TEXT NOT NULL,
            object_type TEXT NOT NULL
        );
        """)
        cursor.execute("""
        CREATE TABLE IF NOT EXISTS custom_scripts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            description TEXT DEFAULT '',
            sql_content TEXT NOT NULL,
            database_name TEXT DEFAULT '',
            schema_name TEXT DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );
        """)
        
        defaults = [
            ("is_enabled", "false"),
            ("scan_dir", ""),
            ("file_extensions", ".pas,.dfm,.dpr,.dpk,.inc,.cs,.xaml,.resx,.sql"),
            ("exclude_dirs", ".git,bin,obj,__history,__recovery,backup,backups")
        ]
        for key, val in defaults:
            cursor.execute("INSERT OR IGNORE INTO file_search_settings (key, value) VALUES (?, ?)", (key, val))
            
        # Add starter scripts if custom_scripts table is empty
        cursor.execute("SELECT COUNT(*) FROM custom_scripts")
        if cursor.fetchone()[0] == 0:
            starter_scripts = [
                (
                    "Быстрый подсчет строк в таблицах",
                    "Подсчет количества строк во всех таблицах БД",
                    "-- Быстрый подсчет строк во всех таблицах БД\nSELECT \n    t.name AS [Таблица],\n    SUM(p.rows) AS [Количество строк]\nFROM sys.tables t\nINNER JOIN sys.partitions p ON t.object_id = p.object_id\nWHERE p.index_id IN (0, 1)\nGROUP BY t.name\nORDER BY [Количество строк] DESC;"
                ),
                (
                    "Поиск объектов по ключевому слову",
                    "Поиск таблиц, вью и процедур по части имени с параметром",
                    "-- Поиск объектов базы данных по ключевому слову\nSELECT \n    name AS [Имя объекта],\n    type_desc AS [Тип объекта],\n    create_date AS [Дата создания],\n    modify_date AS [Дата изменения]\nFROM sys.objects \nWHERE name LIKE '%' + @searchKeyword + '%'\n  AND type IN ('U', 'V', 'P', 'FN', 'IF', 'TF')\nORDER BY type, name;"
                ),
                (
                    "Выборка по дате и статусу",
                    "Пример параметризованного запроса с несколькими типами параметров",
                    "-- Пример выборки данных с фильтрацией по дате и статусу\nSELECT *\nFROM orders\nWHERE status = @status\n  AND order_date >= @fromDate\nORDER BY order_date DESC;"
                )
            ]
            for s_name, s_desc, s_sql in starter_scripts:
                cursor.execute(
                    "INSERT INTO custom_scripts (name, description, sql_content) VALUES (?, ?, ?)",
                    (s_name, s_desc, s_sql)
                )

        conn.commit()
    finally:
        conn.close()

def get_custom_scripts():
    try:
        conn = sqlite3.connect(history_db_path)
        try:
            cursor = conn.cursor()
            cursor.execute("SELECT id, name, description, sql_content, database_name, schema_name, created_at, updated_at FROM custom_scripts ORDER BY id DESC")
            rows = cursor.fetchall()
            return [
                {
                    "id": r[0],
                    "name": r[1],
                    "description": r[2] or "",
                    "sql_content": r[3] or "",
                    "database_name": r[4] or "",
                    "schema_name": r[5] or "",
                    "created_at": r[6] or "",
                    "updated_at": r[7] or ""
                }
                for r in rows
            ]
        finally:
            conn.close()
    except Exception as e:
        print(f"[Custom Scripts DB Error] Failed to get custom scripts: {e}")
        return []

def get_custom_script_by_id(script_id: int):
    try:
        conn = sqlite3.connect(history_db_path)
        try:
            cursor = conn.cursor()
            cursor.execute("SELECT id, name, description, sql_content, database_name, schema_name, created_at, updated_at FROM custom_scripts WHERE id = ?", (script_id,))
            r = cursor.fetchone()
            if r:
                return {
                    "id": r[0],
                    "name": r[1],
                    "description": r[2] or "",
                    "sql_content": r[3] or "",
                    "database_name": r[4] or "",
                    "schema_name": r[5] or "",
                    "created_at": r[6] or "",
                    "updated_at": r[7] or ""
                }
            return None
        finally:
            conn.close()
    except Exception as e:
        print(f"[Custom Scripts DB Error] Failed to get script {script_id}: {e}")
        return None

def create_custom_script(name: str, sql_content: str, description: str = "", database_name: str = "", schema_name: str = ""):
    conn = sqlite3.connect(history_db_path)
    try:
        cursor = conn.cursor()
        cursor.execute(
            "INSERT INTO custom_scripts (name, description, sql_content, database_name, schema_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, datetime('now', 'localtime'), datetime('now', 'localtime'))",
            (name, description, sql_content, database_name, schema_name)
        )
        new_id = cursor.lastrowid
        conn.commit()
        return get_custom_script_by_id(new_id)
    finally:
        conn.close()

def update_custom_script(script_id: int, name: str = None, sql_content: str = None, description: str = None):
    conn = sqlite3.connect(history_db_path)
    try:
        cursor = conn.cursor()
        fields = []
        params = []
        if name is not None:
            fields.append("name = ?")
            params.append(name)
        if sql_content is not None:
            fields.append("sql_content = ?")
            params.append(sql_content)
        if description is not None:
            fields.append("description = ?")
            params.append(description)
        fields.append("updated_at = datetime('now', 'localtime')")
        params.append(script_id)
        
        query = f"UPDATE custom_scripts SET {', '.join(fields)} WHERE id = ?"
        cursor.execute(query, tuple(params))
        conn.commit()
        return get_custom_script_by_id(script_id)
    finally:
        conn.close()

def delete_custom_script(script_id: int):
    conn = sqlite3.connect(history_db_path)
    try:
        cursor = conn.cursor()
        cursor.execute("DELETE FROM custom_scripts WHERE id = ?", (script_id,))
        conn.commit()
        return True
    finally:
        conn.close()

def log_connection_to_db(connection_string: str, db_type: str, status: str, mask_fn=None):
    masked_conn = mask_fn(connection_string) if mask_fn else connection_string
    try:
        conn = sqlite3.connect(history_db_path)
        try:
            cursor = conn.cursor()
            cursor.execute(
                "INSERT INTO connections (connection_string, db_type, status) VALUES (?, ?, ?)",
                (masked_conn, db_type, status)
            )
            conn.commit()
        finally:
            conn.close()
    except sqlite3.OperationalError as e:
        if "no such table" in str(e):
            try:
                init_history_db(history_db_path)
                conn = sqlite3.connect(history_db_path)
                try:
                    cursor = conn.cursor()
                    cursor.execute(
                        "INSERT INTO connections (connection_string, db_type, status) VALUES (?, ?, ?)",
                        (masked_conn, db_type, status)
                    )
                    conn.commit()
                finally:
                    conn.close()
            except Exception as ex:
                print(f"[DB Log Warning] Failed to log connection after init: {ex}")
        else:
            print(f"[DB Log Warning] Failed to log connection: {e}")
    except Exception as e:
        print(f"[DB Log Warning] Failed to log connection: {e}")

def log_sql_to_db(connection_string: str, query_sql: str, status: str, error_message: str = None, rows_affected: int = 0, mask_fn=None):
    masked_conn = mask_fn(connection_string) if mask_fn else connection_string
    try:
        conn = sqlite3.connect(history_db_path)
        try:
            cursor = conn.cursor()
            cursor.execute(
                "INSERT INTO sql_history (connection_string, query_sql, status, error_message, rows_affected) VALUES (?, ?, ?, ?, ?)",
                (masked_conn, query_sql, status, error_message, rows_affected)
            )
            conn.commit()
        finally:
            conn.close()
    except sqlite3.OperationalError as e:
        if "no such table" in str(e):
            try:
                init_history_db(history_db_path)
                conn = sqlite3.connect(history_db_path)
                try:
                    cursor = conn.cursor()
                    cursor.execute(
                        "INSERT INTO sql_history (connection_string, query_sql, status, error_message, rows_affected) VALUES (?, ?, ?, ?, ?)",
                        (masked_conn, query_sql, status, error_message, rows_affected)
                    )
                    conn.commit()
                finally:
                    conn.close()
            except Exception as ex:
                print(f"[DB Log Warning] Failed to log SQL after init: {ex}")
        else:
            print(f"[DB Log Warning] Failed to log SQL: {e}")
    except Exception as e:
        print(f"[DB Log Warning] Failed to log SQL: {e}")

def log_action_to_db(action_type: str, details: str):
    try:
        conn = sqlite3.connect(history_db_path)
        try:
            cursor = conn.cursor()
            cursor.execute(
                "INSERT INTO actions (action_type, details) VALUES (?, ?)",
                (action_type, details)
            )
            conn.commit()
        finally:
            conn.close()
    except sqlite3.OperationalError as e:
        if "no such table" in str(e):
            try:
                init_history_db(history_db_path)
                conn = sqlite3.connect(history_db_path)
                try:
                    cursor = conn.cursor()
                    cursor.execute(
                        "INSERT INTO actions (action_type, details) VALUES (?, ?)",
                        (action_type, details)
                    )
                    conn.commit()
                finally:
                    conn.close()
            except Exception as ex:
                print(f"[DB Log Warning] Failed to log action after init: {ex}")
        else:
            print(f"[DB Log Warning] Failed to log action: {e}")
    except Exception as e:
        print(f"[DB Log Warning] Failed to log action: {e}")
