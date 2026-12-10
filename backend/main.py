import json
import os
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from uuid import UUID

import httpx
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from psycopg.errors import ForeignKeyViolation, UniqueViolation
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from psycopg_pool import ConnectionPool
from pydantic import BaseModel, Field, JsonValue, SecretStr

from .master_fields import ALIASES, MASTERS, parse_master, scalar

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env")
MODULES = {item["id"]: item for item in json.loads((ROOT / "modules.json").read_text())}
ADMIN_ONLY = {"users", "roles", "user-roles", "menus"}
GEOGRAPHY_MODULES = {"cities", "states", "countries"}
PROJECT = os.environ.get("SUPABASE_URL", "https://hdjeelwfdmjrjdsqhena.supabase.co")
KEY = os.environ.get("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_4CIYSoUx34a8x5xmOtOjjQ_rFeFt7Ns")
ADMINS = {value.strip().lower() for value in os.environ.get("VYNEX_ADMIN_IDS", "").split(",") if value.strip()}
bearer = HTTPBearer(auto_error=False)


@asynccontextmanager
async def lifespan(app):
    app.state.db = ConnectionPool(
        os.environ["DATABASE_URL"], min_size=1, max_size=8, open=False,
        kwargs={"row_factory": dict_row, "connect_timeout": 5, "options": "-c statement_timeout=10000"},
    )
    app.state.db.open(wait=True, timeout=12)
    try:
        with httpx.Client(timeout=6) as client:
            app.state.auth = client
            yield
    finally:
        app.state.db.close()


app = FastAPI(title="VYNEX SFA", lifespan=lifespan)
origins = [origin.strip() for origin in os.environ.get("VYNEX_WEB_ORIGINS", "").split(",") if origin.strip()]
app.add_middleware(CORSMiddleware, allow_origins=origins,
                   allow_methods=["GET", "POST", "PUT", "DELETE"], allow_headers=["Authorization", "Content-Type"])


def permitted(request: Request, credentials: HTTPAuthorizationCredentials | None = Depends(bearer)):
    if not credentials:
        raise HTTPException(401, "Sign in to continue.")
    try:
        response = app.state.auth.get(
            PROJECT + "/auth/v1/user",
            headers={"apikey": KEY, "Authorization": "Bearer " + credentials.credentials},
        )
    except httpx.RequestError:
        raise HTTPException(503, "The authentication service is unavailable.")
    if response.status_code >= 500:
        raise HTTPException(503, "The authentication service is unavailable.")
    if response.status_code != 200:
        raise HTTPException(401, "Your session has expired. Sign in again.")
    identity = response.json()
    user_id = identity["id"]
    request.state.actor = identity.get("email") or user_id
    if user_id in ADMINS:
        return set(MODULES)
    with app.state.db.connection() as conn:
        roles = conn.execute("""
            with user_record as (
                select id from vynex.records where module='users' and details->>'auth_id'=%s
                  and status='active' and coalesce(nullif(details->>'dateOfLeaving',''), '9999-12-31')
                    >= ((now() at time zone 'Asia/Kolkata')::date)::text
            ), assigned as (
                select rl.target_id from user_record u
                join vynex.links ul on ul.target_id=u.id and ul.field='user'
                join vynex.records a on a.id=ul.source_id and a.module='user-roles' and a.status='active'
                join vynex.links rl on rl.source_id=a.id and rl.field='role'
                where coalesce(a.details->>'startsOn','') <= ((now() at time zone 'Asia/Kolkata')::date)::text
                  and coalesce(nullif(a.details->>'endsOn',''),'9999-12-31') >= ((now() at time zone 'Asia/Kolkata')::date)::text
                union
                select link.target_id from user_record u join vynex.links link
                    on link.source_id=u.id and link.field like 'roleIds:%%'
            )
            select role.details->>'modules' as modules from assigned
            join vynex.records role on role.id=assigned.target_id and role.module='roles' and role.status='active'
        """, (user_id,)).fetchall()
    return {module for role in roles for module in (role["modules"] or "").split(",")} & (MODULES.keys() - ADMIN_ONLY)


def check(module, allowed):
    if module not in MODULES:
        raise HTTPException(404, "Module not found.")
    if module not in allowed:
        raise HTTPException(403, "You do not have access to this module.")


class Record(BaseModel):
    code: str = Field(min_length=1, max_length=80)
    name: str = Field(min_length=1, max_length=160)
    status: str = Field(pattern="^(active|inactive)$")
    details: dict[str, JsonValue] = Field(default_factory=dict)


class LoginPassword(BaseModel):
    password: SecretStr


@app.put("/api/users/{record_id}/login-password", status_code=204)
def set_login_password(record_id: int, body: LoginPassword, allowed=Depends(permitted)):
    check("users", allowed)
    password = body.password.get_secret_value()
    if not 8 <= len(password) <= 128:
        raise HTTPException(422, "Use a password between 8 and 128 characters.")
    key = os.environ.get("SUPABASE_SECRET_KEY")
    if not key:
        raise HTTPException(503, "Login password management is not configured.")

    with app.state.db.connection() as conn:
        row = conn.execute(
            "select details from vynex.records where module='users' and id=%s", (record_id,)
        ).fetchone()
    if not row:
        raise HTTPException(404, "User record not found.")
    details = row["details"]
    try:
        auth_id = UUID(details.get("auth_id") or "")
    except ValueError:
        raise HTTPException(409, "Link this user to a Supabase Auth account first.")

    url = PROJECT.rstrip("/") + f"/auth/v1/admin/users/{auth_id}"
    headers = {"apikey": key}
    if not key.startswith("sb_secret_"):
        headers["Authorization"] = "Bearer " + key
    try:
        account = app.state.auth.get(url, headers=headers)
        if account.status_code == 404:
            raise HTTPException(409, "The linked Supabase Auth account was not found.")
        if not account.is_success:
            raise HTTPException(503, "The authentication service could not verify the linked account.")
        email = account.json().get("email")
        if not email or email.casefold() != (details.get("email") or "").casefold():
            raise HTTPException(409, "The user record email must match the linked Auth account.")
        result = app.state.auth.put(url, headers=headers, json={"password": password})
    except (httpx.RequestError, ValueError):
        raise HTTPException(503, "The authentication service is unavailable.")
    if result.status_code in {400, 422}:
        raise HTTPException(422, "Supabase rejected the password. Check the project's password requirements.")
    if not result.is_success:
        raise HTTPException(503, "The authentication service could not update the password.")


@app.get("/api/code-types")
def code_types(q: str = Query("", max_length=160), allowed=Depends(permitted)):
    check("codes", allowed)
    with app.state.db.connection() as conn:
        rows = conn.execute("""
            select min(label) as label
            from (
                select trim(coalesce(details->>'codeType', details->>'category')) as label
                from vynex.records where module='codes'
            ) types
            where label <> '' and strpos(lower(label), lower(%s)) > 0
            group by lower(label) order by lower(label) limit 50
        """, (q.strip(),)).fetchall()
    return [row["label"] for row in rows]


@app.get("/api/code-availability")
def code_availability(code_type: str = Query(max_length=160), code: str = Query(max_length=80),
                      exclude: int | None = Query(None, gt=0), allowed=Depends(permitted)):
    check("codes", allowed)
    with app.state.db.connection() as conn:
        row = conn.execute("""
            select exists (
                select 1 from vynex.records
                where module='codes'
                  and lower(coalesce(details->>'codeType', details->>'category')) = lower(%s)
                  and lower(code) = lower(%s)
                  and id is distinct from %s::bigint
            ) as duplicate
        """, (code_type.strip(), code.strip(), exclude)).fetchone()
    return {"duplicate": row["duplicate"]}


@app.get("/api/company-currencies")
def company_currencies(q: str = Query("", max_length=160), before: int | None = Query(None, gt=0),
                       allowed=Depends(permitted)):
    check("companies", allowed)
    with app.state.db.connection() as conn:
        rows = conn.execute("""
            select id, code, name from vynex.records
            where module='codes' and status='active'
              and lower(coalesce(details->>'codeType', details->>'category'))='currency'
              and code ~ '^[A-Za-z]{3}$'
              and id < coalesce(%s, 9223372036854775807)
              and strpos(lower(name || ' ' || code), lower(%s)) > 0
            order by id desc limit 21
        """, (before, q.strip())).fetchall()
    return {"items": rows[:20], "next": rows[19]["id"] if len(rows) > 20 else None}


@app.get("/api/records/{module}")
def list_records(module: str, q: str = Query("", max_length=160),
                 status: str = Query("", pattern="^(active|inactive)?$"),
                 before: int | None = Query(None, gt=0), match: str = Query("", max_length=40),
                 value: str = Query("", max_length=100), allowed=Depends(permitted)):
    check(module, allowed)
    where = ["module = %s"]
    args = [module]
    if status:
        where.append("status = %s")
        args.append(status)
    if before:
        where.append("id < %s")
        args.append(before)
    if match:
        where.append("lower(coalesce(details->>%s, details->>%s)) = lower(%s)")
        args.extend((match, ALIASES.get(module, {}).get(match, match), value))
    if q.strip():
        where.append("lower(name || ' ' || code) like lower(%s)")
        escaped = q.strip().replace("\\","\\\\").replace("%","\\%").replace("_","\\_")
        args.append(f"%{escaped}%")
    with app.state.db.connection() as conn:
        rows = conn.execute("select id,module,code,name,status,updated_at,"
                            "details - array['logo','photo','bankAccounts'] as details "
                            "from vynex.records where " + " and ".join(where) +
                            " order by id desc limit 21", args).fetchall()
        visible_ids = [row["id"] for row in rows[:20]]
        related = conn.execute("""
            select link.source_id,link.target_id,target.name
            from vynex.links link join vynex.records target on target.id=link.target_id
            where link.source_id=any(%s) and target.module=any(%s)
        """, (visible_ids, sorted(allowed))).fetchall()
        labels = {}
        for item in related:
            labels.setdefault(item["source_id"], {})[item["target_id"]] = item["name"]
        for row in rows[:20]:
            row["labels"] = labels.get(row["id"], {})
    return {"items": rows[:20], "next": rows[19]["id"] if len(rows) > 20 else None}


@app.get("/api/records/{module}/{record_id}")
def read_record(module: str, record_id: int, allowed=Depends(permitted)):
    check(module, allowed)
    with app.state.db.connection() as conn:
        row = conn.execute("select * from vynex.records where module=%s and id=%s", (module, record_id)).fetchone()
    if not row:
        raise HTTPException(404, "Record not found.")
    return row


def write(module, body, record_id=None, actor=""):
    fields = MODULES[module]["fields"]
    advanced = module in MASTERS
    if (not advanced and set(body.details) != set(fields)) or not body.name.strip() or not body.code.strip():
        raise HTTPException(422, "Complete all record fields.")
    details = {}
    references = {}
    try:
        with app.state.db.connection() as conn:
            previous = None
            if advanced and record_id is not None:
                previous = conn.execute("select * from vynex.records where id=%s and module=%s for update",
                                        (record_id,module)).fetchone()
                if not previous:
                    raise HTTPException(404, "Record not found.")
            if advanced:
                schema = {field["key"]: field for field in MASTERS[module]["fields"]}
                body.code = scalar(body.code, schema["code"]) if "code" in schema else body.code.strip()
                details, references = parse_master(conn, module, body, previous)
                references = {ALIASES.get(module, {}).get(key,key): target for key,target in references.items()}
                if module == "roles":
                    existing = previous["details"] if previous else {}
                    details["createdBy"] = existing.get("createdBy", actor)
                    details["createdAt"] = existing.get("createdAt", datetime.now(timezone.utc).isoformat())
                fields = {}
            for field, kind in fields.items():
                value = body.details[field]
                if kind in MODULES:
                    if type(value) is not int or not 0 < value < 2**63:
                        raise ValueError(field)
                    target = conn.execute("select id from vynex.records where id=%s and module=%s for key share",
                                          (value, kind)).fetchone()
                    if not target:
                        raise ValueError(field)
                    references[field] = value
                elif kind == "number":
                    if type(value) is not int or not 0 < value <= 2**53 - 1:
                        raise ValueError(field)
                else:
                    if not isinstance(value, str) or not value.strip() or len(value) > 500:
                        raise ValueError(field)
                    value = value.strip()
                    if kind == "uuid":
                        value = str(UUID(value))
                    elif kind == "email" and ("@" not in value or any(c.isspace() for c in value)):
                        raise ValueError(field)
                    elif kind == "module" and value not in MODULES and value != "geography":
                        raise ValueError(field)
                    elif kind == "modules":
                        selected = {item.strip() for item in value.split(",")}
                        if not selected <= (MODULES.keys() - ADMIN_ONLY):
                            raise ValueError(field)
                        value = ",".join(sorted(selected))
                details[field] = value
            values = (body.code.strip(), body.name.strip(), body.status, Jsonb(details))
            if record_id is None:
                row = conn.execute("""
                    insert into vynex.records (code,name,status,details,module) values (%s,%s,%s,%s,%s)
                    returning *
                """, (*values, module)).fetchone()
            else:
                row = conn.execute("""
                    update vynex.records set code=%s,name=%s,status=%s,details=%s,updated_at=now()
                    where module=%s and id=%s returning *
                """, (*values, module, record_id)).fetchone()
                if not row:
                    raise HTTPException(404, "Record not found.")
                conn.execute("delete from vynex.links where source_id=%s", (record_id,))
            for field, target_id in references.items():
                conn.execute("insert into vynex.links values (%s,%s,%s)", (row["id"], field, target_id))
            return row
    except ValueError:
        raise HTTPException(422, "Enter valid record fields.")
    except UniqueViolation as error:
        if module == "codes" and error.diag.constraint_name == "records_codes_type":
            raise HTTPException(409, "This code already exists for the selected Code Type.")
        raise HTTPException(409, "A record with this code or association already exists.")


@app.post("/api/records/{module}", status_code=201)
def create_record(module: str, body: Record, request: Request, allowed=Depends(permitted)):
    check(module, allowed)
    return write(module, body, actor=getattr(request.state,"actor",""))


@app.put("/api/records/{module}/{record_id}")
def update_record(module: str, record_id: int, body: Record, request: Request, allowed=Depends(permitted)):
    check(module, allowed)
    return write(module, body, record_id, getattr(request.state,"actor",""))


@app.delete("/api/records/{module}/{record_id}", status_code=204)
def delete_record(module: str, record_id: int, allowed=Depends(permitted)):
    check(module, allowed)
    try:
        with app.state.db.connection() as conn:
            if module == "roles":
                role = conn.execute("select details->>'roleType' as type from vynex.records "
                                    "where module='roles' and id=%s for update", (record_id,)).fetchone()
                if role and role["type"] == "System":
                    raise HTTPException(409, "System roles cannot be deleted.")
            result = conn.execute("delete from vynex.records where module=%s and id=%s", (module, record_id))
            if result.rowcount == 0:
                raise HTTPException(404, "Record not found.")
    except ForeignKeyViolation:
        raise HTTPException(409, "This record is referenced by another module.")


@app.get("/api/summary")
def summary(days: int = Query(7, ge=7, le=90), allowed=Depends(permitted)):
    modules = sorted(allowed)
    menu_targets = [*modules, "geography"] if allowed & GEOGRAPHY_MODULES else modules
    span = (days + 6) // 7
    with app.state.db.connection() as conn:
        navigation = conn.execute("""
            select distinct on (details->>'module') details->>'module' as target, name as label,
                   details->>'sortOrder' as position
            from vynex.records
            where module='menus' and status='active' and details->>'module' = any(%s)
            order by details->>'module', id desc
        """, (menu_targets,)).fetchall()
        counts = conn.execute("""
            select module, sum(total) as total, coalesce(sum(total) filter (where status='active'),0) as active
            from vynex.daily_totals where module=any(%s) group by module
        """, (modules,)).fetchall()
        recent = conn.execute("""
            select r.id,r.module,r.code,r.name,r.status,r.updated_at from unnest(%s::text[]) as m(module)
            cross join lateral (select * from vynex.records where module=m.module
                                order by updated_at desc,id desc limit 5) as r
            order by r.updated_at desc,r.id desc limit 5
        """, (modules,)).fetchall()
        activity = conn.execute("""
            with first_day as (select (now() at time zone 'Asia/Kolkata')::date - (%s::int - 1) as day)
            select f.day + offset_day as date, coalesce(sum(t.total),0)::bigint as count
            from first_day f cross join generate_series(0,%s::int - 1,%s::int) as g(offset_day)
            left join vynex.daily_totals t on t.day >= f.day + offset_day
                and t.day < f.day + offset_day + %s::int and t.module=any(%s)
            group by f.day, offset_day order by date
        """, (days, days, span, span, modules)).fetchall()
    return {"allowed": modules, "counts": {row["module"]: {
        "total": int(row["total"]), "active": int(row["active"])} for row in counts},
        "recent": recent, "activity": activity,
        "navigation": sorted(navigation, key=lambda item: item["label"].casefold())}

