from typing import Optional, Dict, Any
from pydantic import BaseModel

class LogRequest(BaseModel):
    message: str
    level: str = "INFO"

class ScanRequest(BaseModel):
    connection_string: str
    database_name: Optional[str] = ""
    schema_name: Optional[str] = ""

class ParametersRequest(BaseModel):
    connection_string: str
    database_name: Optional[str] = ""
    schema_name: Optional[str] = ""
    object_name: str
    object_type: str

class ExecuteObjectRequest(BaseModel):
    connection_string: str
    database_name: Optional[str] = ""
    schema_name: Optional[str] = ""
    object_name: str
    object_type: str
    parameters: Optional[Dict[str, Any]] = {}

class IdeExecuteRequest(BaseModel):
    connection_string: str
    database_name: Optional[str] = ""
    schema_name: Optional[str] = ""
    query_sql: str
    limit_rows: Optional[int] = None

class QueryPlanRequest(BaseModel):
    connection_string: str
    database_name: Optional[str] = ""
    schema_name: Optional[str] = ""
    query_sql: str

class CustomScriptCreateRequest(BaseModel):
    name: str
    sql_content: str
    description: Optional[str] = ""
    database_name: Optional[str] = ""
    schema_name: Optional[str] = ""

class CustomScriptUpdateRequest(BaseModel):
    name: Optional[str] = None
    sql_content: Optional[str] = None
    description: Optional[str] = None

class CustomScriptSaveRequest(BaseModel):
    id: Optional[int] = None
    name: str
    sql_content: str
    description: Optional[str] = ""

class CustomScriptParamsRequest(BaseModel):
    script_id: Optional[int] = None
    sql_content: Optional[str] = None

class CustomScriptExecuteRequest(BaseModel):
    connection_string: str
    database_name: Optional[str] = ""
    schema_name: Optional[str] = ""
    script_id: Optional[int] = None
    sql_content: Optional[str] = None
    parameters: Optional[Dict[str, Any]] = {}

