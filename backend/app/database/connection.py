import os
import re
import urllib.parse
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.engine.url import make_url

try:
    import pyodbc
except ImportError:
    pyodbc = None

engines_cache = {}

def get_engine(conn_str: str):
    if conn_str not in engines_cache:
        if conn_str.startswith("sqlite://"):
            engines_cache[conn_str] = create_engine(conn_str, connect_args={"timeout": 5})
        else:
            engines_cache[conn_str] = create_engine(conn_str, pool_pre_ping=True, pool_size=5, max_overflow=10)
    return engines_cache[conn_str]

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

def mask_connection_string(conn_str: str) -> str:
    if not conn_str:
        return ""
    masked = str(conn_str)
    url_pattern = re.compile(r'([a-zA-Z0-9\+]+://)([^:/]+):([^@/]+)(@)')
    masked = url_pattern.sub(r'\1\2:******\4', masked)
    
    attr_pattern = re.compile(r'((?:password|pwd)(?:\s*=\s*|%3D))([^;&%]+)', re.IGNORECASE)
    masked = attr_pattern.sub(r'\1******', masked)
    
    return masked

def convert_jdbc_to_sqlalchemy(jdbc_str: str) -> str:
    lower_str = jdbc_str.lower()
    if lower_str.startswith("sqlite://") or lower_str.startswith("sqlite+pysqlite://"):
        return jdbc_str.replace("\\", "/")
        
    if lower_str.startswith("jdbc:sqlite://"):
        path = jdbc_str[len("jdbc:sqlite://"):]
        return f"sqlite:///{os.path.abspath(path).replace('\\', '/')}"
    elif lower_str.startswith("jdbc:sqlite:"):
        path = jdbc_str[len("jdbc:sqlite:"):]
        return f"sqlite:///{os.path.abspath(path).replace('\\', '/')}"
        
    if os.path.exists(jdbc_str) or any(lower_str.endswith(ext) for ext in [".db", ".sqlite", ".sqlite3"]):
        if not any(lower_str.startswith(p) for p in ["postgresql", "mysql", "oracle", "mssql", "jdbc:"]):
            return f"sqlite:///{os.path.abspath(jdbc_str).replace('\\', '/')}"
            
    if lower_str.startswith("postgresql://"):
        return "postgresql+psycopg2" + jdbc_str[len("postgresql"):]
    elif lower_str.startswith("mysql://"):
        return "mysql+pymysql" + jdbc_str[len("mysql"):]
    elif lower_str.startswith("oracle://"):
        return "oracle+oracledb" + jdbc_str[len("oracle"):]
    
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
    
    driver = properties.get("driver") or get_best_mssql_driver()
    if not driver.startswith("{"):
        driver = f"{{{driver}}}"
        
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
        try:
            url = make_url(conn_str)
            url = url.set(database=db_name)
            return str(url)
        except Exception:
            return conn_str

change_mssql_database = change_database_in_conn_str
