import json
import math
import re
from base64 import b64decode
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import HTTPException

MASTERS = json.loads((Path(__file__).resolve().parents[1] / "master-fields.json").read_text())
ALIASES = {
    "countries": {}, "states": {"countryId": "country"}, "cities": {"stateId": "state"},
    "companies": {"internationalTaxId": "tax_id"},
    "sites": {"companyId": "company", "cityId": "city", "addressLine1": "address"},
    "codes": {"codeType": "category"}, "user-roles": {"userId": "user", "roleId": "role"},
}
ROUTES = {
    **{"/admin/" + target: target for target in MASTERS},
    "/admin/geography": "geography", "/admin/branches": "sites", "/admin/rights": "user-roles",
    "/admin/document-series": "document-series", "/admin/configuration": "configuration",
}
OPERATIONS = {"codes", "countries", "states", "cities", "companies", "sites",
              "warehouses", "document-series", "configuration"}


def invalid(message):
    raise HTTPException(422, message)


def validate_photo(value, field):
    header, _, content = value.partition(",")
    allowed = field.get("imageTypes", ["jpeg", "png", "webp"])
    kind = header.removeprefix("data:image/").removesuffix(";base64")
    if len(content) > 2_796_204:
        invalid(f"{field['label']} must be at most 2 MB.")
    signatures = {"jpeg": b"\xff\xd8\xff", "png": b"\x89PNG\r\n\x1a\n", "webp": b"RIFF"}
    try:
        if kind not in allowed or header != f"data:image/{kind};base64":
            raise ValueError
        image = b64decode(content, validate=True)
        if not image.startswith(signatures[kind]) or (kind == "webp" and image[8:12] != b"WEBP"):
            raise ValueError
    except ValueError:
        invalid(f"{field['label']} must use {', '.join(allowed)}.")
    if len(image) > 2_097_152:
        invalid(f"{field['label']} must be at most 2 MB.")


def bank_accounts(values, columns):
    if not isinstance(values, list):
        invalid("Bank accounts must be a list.")
    accounts = []
    for value in values:
        if not isinstance(value, dict) or set(value) - {column["key"] for column in columns}:
            invalid("Bank account has invalid fields.")
        account = {}
        for column in columns:
            key = column["key"]
            item = value.get(key, False if column.get("type") == "checkbox" else "")
            if column.get("type") == "checkbox":
                if not isinstance(item, bool):
                    invalid(f"{column['label']} must be checked or unchecked.")
            else:
                if not isinstance(item, str) or (not item.strip() and not column.get("optional")):
                    invalid(f"{column['label']} is required.")
                item = item.strip()
            account[key] = item
        accounts.append(account)
    if sum(row["isDefault"] for row in accounts) > 1:
        invalid("Select only one default bank account.")
    return accounts


def scalar(value, field):
    label = field["label"]
    if field.get("source") and field["source"] != "modules" and not field.get("valueField") and value != "":
        if type(value) is not int or not 0 < value < 2**63:
            invalid(f"Choose a valid option for {label.lower()}.")
        return value
    if not isinstance(value, str):
        invalid(f"{label} must be text.")
    value = value.strip()
    if field.get("uppercase"):
        value = value.upper()
    if not value:
        return value
    if field["key"] == "codeType" and len(value) > 160:
        invalid("Code Type must be at most 160 characters.")
    kind = field.get("type")
    try:
        if "choices" in field and value not in field["choices"]:
            raise ValueError
        if "pattern" in field and not re.fullmatch(field["pattern"], value):
            raise ValueError
        if kind == "email" and not re.fullmatch(r"[^@\s]+@[^@\s]+", value):
            raise ValueError
        if kind == "url":
            url = urlsplit(value)
            if url.scheme not in {"http", "https"} or not url.hostname or any(c.isspace() for c in value):
                raise ValueError
        if kind == "date":
            value = date.fromisoformat(value).isoformat()
        if kind in {"decimal", "number"}:
            if kind == "number" and not re.fullmatch(r"[0-9]{1,10}", value):
                raise ValueError
            number = float(value)
            if not math.isfinite(number) or not field.get("min", 0) <= number <= field.get("max", math.inf):
                raise ValueError
        if kind == "photo":
            validate_photo(value, field)
    except ValueError:
        invalid(f"{label} has an invalid format or value.")
    return value


def read_master(conn, target, record_id):
    row = conn.execute("select * from vynex.records where module=%s and id=%s for share",
                       (target, record_id)).fetchone()
    if row:
        return expand_details(target, row["details"])
    return None


def expand_details(module, stored):
    return {**stored, **{key: stored.get(key, stored.get(alias, ""))
                        for key, alias in ALIASES.get(module, {}).items()}}


def parse_master(conn, module, body, previous):
    schema = MASTERS[module]
    fields = [field for field in schema["fields"] if (not field.get("readOnly") or field.get("submitDerived"))
              and field["key"] not in {"code", "name", "status"}]
    payload = body.details
    if set(payload) - {field["key"] for field in fields}:
        invalid("The request contains unknown fields.")
    details = {}
    links = {}
    for field in fields:
        key = field["key"]
        value = payload.get(key, "")
        required = not field.get("optional") or ("requiredWhen" in field and all(
            payload.get(key) == expected for key, expected in field["requiredWhen"].items()))
        if field.get("type") == "bankGrid":
            value = bank_accounts(payload.get(key, []), field["fields"])
        elif field.get("multiple"):
            value = payload.get(key, [])
            if not isinstance(value, list):
                invalid(f"{field['label']} must be a list.")
            value = list(dict.fromkeys(scalar(item, field) for item in value))
        else:
            value = scalar(value, field)
        if not value and required and not field.get("derivedFrom"):
            invalid(f"{field['label']} is required.")
        details[key] = value

    if module == "cities" and not details["countryId"]:
        state = read_master(conn, "states", details["stateId"])
        if not state or not state.get("countryId"):
            invalid("Choose a state with a country.")
        details["countryId"] = state["countryId"]
    if module in {"companies", "sites", "users"}:
        city = read_master(conn, "cities", details["cityId"])
        if not city:
            invalid("Choose a valid city.")
        country_id = city.get("countryId")
        if not country_id:
            state = read_master(conn, "states", city["stateId"])
            country_id = state and state.get("countryId")
        for key, expected in (("stateId", city["stateId"]), ("countryId", country_id)):
            if not expected or (details[key] and details[key] != expected):
                invalid("The selected state and country must match the city.")
            details[key] = expected
    previous_details = expand_details(module, previous["details"]) if previous else {}
    for field in fields:
        key = field["key"]
        source = field.get("source")
        value = details[key]
        if not source or not value:
            continue
        if source == "modules":
            if value != "admin":
                invalid("Choose a valid module.")
            continue
        if key == "currency":
            currency = conn.execute("""
                select id from vynex.records where module='codes' and status='active'
                and lower(coalesce(details->>'codeType', details->>'category'))='currency'
                and lower(code)=lower(%s) for share
            """, (value,)).fetchone()
            if not currency:
                invalid("Choose an active currency from Codes Master.")
            links[key] = currency["id"]
            continue
        for index, target_id in enumerate(value if field.get("multiple") else [value]):
            target = read_master(conn, source, target_id)
            match = field.get("match")
            if target is None or (match and target.get(match) != details.get(match)) or any(
                str(target.get(key, "")).casefold() != expected.casefold()
                for key, expected in field.get("sourceFilter", {}).items()
            ):
                invalid(f"Choose a valid option for {field['label'].lower()}.")
            if (key == "reportsToRoleId" and previous and target_id == previous["id"]):
                invalid("Role cannot report to itself.")
            if key in {"branchId", "roleId", "roleIds"}:
                already_assigned = target_id in (previous_details.get(key, []) if field.get("multiple")
                                                else [previous_details.get(key)])
                if not already_assigned:
                    status = conn.execute("select status from vynex.records where id=%s", (target_id,)).fetchone()["status"]
                    if status != "active":
                        invalid("An inactive branch or role cannot be assigned.")
            links[f"{key}:{index}" if field.get("multiple") else key] = target_id

    for start, end in (("financialYearStart","financialYearEnd"), ("dateOfBirth","dateOfJoining"),
                       ("dateOfJoining","dateOfLeaving"), ("startsOn","endsOn")):
        if details.get(start) and details.get(end) and details[start] > details[end]:
            invalid(f"{next(field['label'] for field in fields if field['key'] == end)} must be on or after "
                    f"{next(field['label'] for field in fields if field['key'] == start).lower()}.")
    if module == "sites":
        country = read_master(conn, "countries", details["countryId"])
        country_record = conn.execute("select code from vynex.records where id=%s", (details["countryId"],)).fetchone()
        if country.get("isoCode", country_record["code"]).upper() == "IN":
            if not re.fullmatch(r"[0-9]{6}", details["postalCode"]):
                invalid("PIN code must be 6 digits for India.")
            if details["mobile"] and not re.fullmatch(r"[0-9]{10}", details["mobile"]):
                invalid("Branch mobile must be 10 digits for India.")
        details["gstStateCode"] = details["gstNumber"][:2]
    if module == "roles":
        level = int(details["level"])
        if level == 1 and body.code != "ADM":
            invalid("Level 1 is reserved for Company Admin.")
        parent_id = details["reportsToRoleId"]
        if parent_id and int(read_master(conn, "roles", parent_id).get("level", "3")) >= level:
            invalid("The parent role must have a higher rank (a lower level number).")
        if previous_details.get("roleType") == "System" and details["roleType"] != "System":
            raise HTTPException(409, "System roles cannot be converted to custom roles.")
        if previous and conn.execute("""
            select 1 from vynex.links l join vynex.records child on child.id=l.source_id
            where l.target_id=%s and l.field='reportsToRoleId' and (child.details->>'level')::int <= %s limit 1
        """, (previous["id"], level)).fetchone():
            invalid("This level must rank above every role that reports to it.")
        if previous and previous["status"] == "active" and body.status == "inactive" and conn.execute("""
            select 1 from vynex.links l join vynex.records assignment on assignment.id=l.source_id
            left join vynex.links user_link on user_link.source_id=assignment.id and user_link.field='user'
            join vynex.records u on u.id=coalesce(user_link.target_id,assignment.id) and u.module='users' and u.status='active'
            where l.target_id=%s and (l.field='role' or l.field like 'roleIds:%%')
              and assignment.status='active'
              and coalesce(nullif(assignment.details->>'endsOn',''), '9999-12-31') >= current_date::text
              and coalesce(nullif(u.details->>'dateOfLeaving',''), '9999-12-31') >= current_date::text
            limit 1
        """, (previous["id"],)).fetchone():
            raise HTTPException(409, "Move active users to another role first.")
        selected = {item.strip() for item in details["modules"].split(",") if item.strip()}
        if not selected <= OPERATIONS:
            invalid("Choose valid modules.")
        details["modules"] = ",".join(sorted(selected))
    if module == "menus":
        details["module"] = ROUTES.get(details["route"], "")
    if module == "users":
        details["auth_id"] = details["auth_id"].lower()
        details["username"] = details["email"]
    if previous and module == "codes":
        for key, code_type in (("industryId", "Industry"), ("zoneCodeId", "Zone")):
            if details["codeType"].casefold() != code_type.casefold() and conn.execute(
                "select 1 from vynex.links where target_id=%s and field=%s limit 1", (previous["id"], key)
            ).fetchone():
                raise HTTPException(409, f"This {code_type.lower()} code is in use.")
        if (details["codeType"].casefold() != "currency" or body.code.casefold() != previous["code"].casefold()
            or body.status != "active") and conn.execute(
            "select 1 from vynex.links where target_id=%s and field='currency' limit 1", (previous["id"],)
        ).fetchone():
            raise HTTPException(409, "This currency is in use in Company Master.")
    if previous and module in {"states", "cities"}:
        parent_key = "countryId" if module == "states" else "stateId"
        if details[parent_key] != previous_details[parent_key] and conn.execute("""
            select 1 from vynex.links l join vynex.records r on r.id=l.source_id
            where l.target_id=%s and r.module=any(%s) limit 1
        """, (previous["id"],["users","companies","sites","cities"])).fetchone():
            raise HTTPException(409, "Update linked records before changing this location's parent.")
    for key, alias in ALIASES.get(module, {}).items():
        details[alias] = details[key]
    return details, links
