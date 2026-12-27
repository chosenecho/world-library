"""Deterministic extraction of statistical candidates from a reviewed CSV table."""

import csv
from decimal import Decimal, InvalidOperation, localcontext
import io
import json
import re

from catalogue import selection
from .editorial import fields, required


def definitions(store):
    with selection(store) as db:
        if db is None:
            return {}, {}
        return (
            {
                code: json.loads(raw)
                for code, raw in db.execute("select id,metadata from definition")
            },
            {
                name: code
                for code, name in db.execute("select id,zh from entity")
                if name
            },
        )


def normalize(table, mapping, known, aliases):
    """Keep the original strings, cell locations and multiplier. Never fill missing cells."""
    if not isinstance(mapping, dict):
        raise ValueError("字段映射无效")
    text = fields({"table": table})["table"]
    if not text:
        raise ValueError("请先导入带表头的数据")
    rows = csv.reader(io.StringIO(text), strict=True)
    heads = next(rows)
    metric = required(mapping.get("metric"))
    if not re.fullmatch(r"[\w.-]{1,100}", metric):
        raise ValueError("指标代码仅可用文字、数字、下划线、点和连字符")
    unit = required(mapping.get("unit"))
    source_unit = required(mapping.get("originalUnit") or unit)
    definition = known.get(metric)
    label = definition["label"] if definition else required(mapping.get("label"))
    if definition and definition["unit"] != unit:
        raise ValueError(f"目标单位须为 {definition['unit']}")
    area = mapping.get("region")
    year = mapping.get("year")
    value = mapping.get("value")
    wide = mapping.get("wide") is True
    if area not in heads or (
        not wide
        and (year not in heads or value not in heads or len({area, year, value}) != 3)
    ):
        raise ValueError("请选择地区、年份、数值对应的不同列")
    cols = (
        [h for h in heads if re.fullmatch("[0-9]{4}", h.strip()) and h != area]
        if wide
        else [value]
    )
    if not cols:
        raise ValueError("宽表需以四位年份为列名")
    try:
        scale = Decimal(str(mapping.get("scale", 1)))
        if (
            not scale.is_finite()
            or len(scale.as_tuple().digits) > 24
            or not Decimal("1e-18") <= scale <= Decimal("1e18")
        ):
            raise InvalidOperation
    except InvalidOperation as e:
        raise ValueError("请检查单位换算倍数") from e
    if scale != 1 and source_unit == unit:
        raise ValueError("涉及换算时请注明原始单位")
    if source_unit != unit and not str(mapping.get("conversion", "")).strip():
        raise ValueError("请填写单位换算依据")
    extra = mapping.get("aliases", "")
    lookups = {**aliases}
    for line in extra.splitlines():
        if not line.strip():
            continue
        before, sep, after = line.partition("=")
        if not sep:
            raise ValueError("地区对照请按 原名=标准代码 逐行填写")
        lookups[required(before)] = required(after)
    cells = []
    errors = []
    missing = 0
    seen = set()
    for i, line in enumerate(rows, 2):
        row = dict(zip(heads, line))
        original = row[area].strip()
        region = lookups.get(original, original).strip()
        if re.fullmatch("[a-z]{3}", region):
            region = region.upper()
        for col in cols:
            raw = row[col].strip()
            when = (col if wide else row[year]).strip()
            position = f"第 {i} 行 · {col} 列"
            if raw.casefold() in (
                "",
                "..",
                "—",
                "-",
                "n/a",
                "na",
                "null",
                "...",
                "缺失",
            ):
                missing += 1
                continue
            if (
                not region
                or len(region) > 80
                or not region.isprintable()
                or not re.fullmatch("[0-9]{4}", when)
                or when == "0000"
            ):
                errors.append(position + "，地区或年份无效")
                continue
            if (region, when) in seen:
                errors.append(position + f"，{region} {when} 重复")
                continue
            try:
                literal = raw
                if mapping.get("thousands") is True and re.fullmatch(
                    r"[+-]?[0-9]{1,3}(,[0-9]{3})+(\.[0-9]+)?", raw
                ):
                    literal = raw.replace(",", "")
                if "_" in literal:
                    raise InvalidOperation
                number = Decimal(literal)
                if (
                    not number.is_finite()
                    or not -100 <= number.adjusted() <= 100
                    or len(number.as_tuple().digits) > 24
                ):
                    raise InvalidOperation
            except InvalidOperation:
                errors.append(position + "，请核对数值 " + raw[:36])
                continue
            seen.add((region, when))
            with localcontext() as ctx:
                ctx.prec = 48
                converted = format(number * scale, "f")
            cells.append(
                dict(
                    region=region,
                    metric=metric,
                    label=label,
                    unit=unit,
                    year=int(when),
                    value=converted,
                    original=raw,
                    originalRegion=original,
                    originalUnit=source_unit,
                    scale=str(scale),
                    conversion=str(mapping.get("conversion", ""))[:500],
                    position=position,
                )
            )
            if len(cells) > 5000:
                raise ValueError("单张表最多标准化 5,000 个数值，请拆分处理")
    if not cells and not errors:
        errors.append("没有可用数值")
    return dict(
        rows=cells,
        missing=missing,
        errorCount=len(errors),
        errors=errors[:30],
        columns=heads,
    )


def preview(ws, table, mapping):
    return normalize(table, mapping, *definitions(ws.root.parent))


def parse_table(table):
    data = fields({"table": table})["table"]
    return list(csv.reader(io.StringIO(data), strict=True))
