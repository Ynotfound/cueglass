"""Cueglass structured skill operations. Only fixed, declared input/output paths are used."""
import csv
import hashlib
import html
import io
import json
import re
import unicodedata
from collections import Counter
from decimal import Decimal, localcontext
from pathlib import Path


TIME = r"(\d{2,3}):([0-5]\d):([0-5]\d)[,.](\d{3})"
SPAN = re.compile(r"^" + TIME + r"\s*-->\s*" + TIME + r"$", re.ASCII)
STYLING = re.compile(r"</?(?:b|i|u|s|font)(?:\s+[^>]*)?>", re.I)
MAX_CUES = 8000
MAX_BYTES = 3_000_000


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def encode(data):
    return json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


def ms(parts):
    h, m, s, sub = map(int, parts)
    return ((h * 60 + m) * 60 + s) * 1000 + sub


def stamp(t):
    h, t = divmod(t, 3_600_000)
    m, t = divmod(t, 60_000)
    s, t = divmod(t, 1000)
    return f"{h:02d}:{m:02d}:{s:02d}.{t:03d}"


def parse_srt(raw, track):
    require(len(raw) <= MAX_BYTES, f"{track} exceeds the 3 MB review limit")
    raw_text = raw.decode("utf-8-sig").replace("\r\n", "\n").replace("\r", "\n").strip()
    require(raw_text and "\0" not in raw_text, f"Expected nonempty UTF-8 SRT in {track}")
    blocks = re.split(r"\n(?:[ \t]*\n)+", raw_text)
    require(len(blocks) <= MAX_CUES, f"At most {MAX_CUES} cues per track")
    cues = []
    for position, block in enumerate(blocks, 1):
        lines = block.strip().splitlines()
        label = f"{track} block {position}"
        require(len(lines) >= 3 and re.fullmatch(r"[0-9]{1,12}", lines[0].strip()),
                f"Expected a numbered cue with text in {label}")
        match = SPAN.fullmatch(lines[1].strip())
        require(match, f"Invalid time range in {label}")
        start, end = ms(match.groups()[:4]), ms(match.groups()[4:])
        require(end > start, f"Non-positive duration in {label}")
        require(not any(SPAN.fullmatch(line.strip()) for line in lines[2:]),
                f"Missing blank line before next cue in {label}")
        original = "\n".join(lines[2:])
        clean = " ".join(html.unescape(STYLING.sub("", original)).split())
        require(0 < len(clean) <= 5000, f"Empty or very long text in {label}")
        cues.append(dict(pos=position, number=lines[0].strip(), start=start, end=end,
                         raw=original, text=clean))
    return cues


def components(left, right):
    """Join the two interval graphs by meaningful overlap. Never discard an orphan."""
    parents = list(range(len(left) + len(right)))

    def find(i):
        while parents[i] != i:
            parents[i] = parents[parents[i]]
            i = parents[i]
        return i

    events = sorted((cue["start"], side, j + (len(left) if side else 0), cue)
                    for side, cues in enumerate((left, right)) for j, cue in enumerate(cues))
    active = [{}, {}]
    weak = set()
    for t, side, j, cue in events:
        for k in (0, 1):
            active[k] = {i: x for i, x in active[k].items() if x["end"] > t}
            require(len(active[k]) <= 80, "Too many simultaneous cues. Split the tracks first.")
        for i, other in active[1-side].items():
            overlap = min(cue["end"], other["end"]) - t
            shorter = min(cue["end"] - t, other["end"] - other["start"])
            if 5 * overlap < shorter:
                continue  # A sliver at a cut should not join adjacent sentences.
            parents[find(j)] = find(i)
            if overlap * 2 < shorter:
                weak.update((i, j))
        active[side][j] = cue

    groups = {}
    for t, side, j, cue in events:
        record = groups.setdefault(find(j), {"a": [], "b": [], "weak": False})
        record["ab"[side]].append(cue)
        record["weak"] |= j in weak
    return list(groups.values())


def build_index(source, target):
    source_bytes, target_bytes = source.read_bytes(), target.read_bytes()
    left = parse_srt(source_bytes, "English")
    right = parse_srt(target_bytes, "Chinese")
    rows = []
    for i, item in enumerate(components(left, right), 1):
        a, b = item["a"], item["b"]
        both = a + b
        begin, end = min(c["start"] for c in both), max(c["end"] for c in both)
        complex_pair = item["weak"] or (len(a) > 1 and len(b) > 1) or max(len(a), len(b)) > 3
        if a and b:
            span = lambda xs: max(x["end"] for x in xs) - min(x["start"] for x in xs)
            complex_pair |= max(span(a), span(b)) > 2.5 * min(span(a), span(b))
        rows.append(dict(id=i, begin=begin, end=end, startTime=stamp(begin), endTime=stamp(end),
                         en=" ".join(c["text"] for c in a), zh="".join(c["text"] for c in b),
                         source=a, target=b, checkTiming=bool(complex_pair)))
    for row in rows:
        row["actionEn"] = mask_values(row["en"])
        row["actionZh"] = mask_values(row["zh"])
    counts = dict(intervals=len(rows), paired=sum(bool(x["source"] and x["target"]) for x in rows),
                  sourceCues=len(left), targetCues=len(right))
    return dict(version=1, sha256=dict(source=digest(source_bytes), target=digest(target_bytes)),
                counts=counts, rows=rows)


def write_new(file, content):
    with Path(file).open("xb") as f:
        f.write(content)


def align(source, target, index):
    result = build_index(source, target)
    write_new(index, (encode(result) + "\n").encode("utf-8"))
    return result["counts"]


# The factor maps each recognized unit to an exact base unit. Keep SI and IEC distinct.
MEASURES = [
    ("ms", 1, ("milliseconds", "millisecond", "msec", "ms", "毫秒")),
    ("ms", 1000, ("seconds", "second", "secs", "sec", "s", "秒钟", "秒")),
    ("ms", 60_000, ("minutes", "minute", "mins", "min", "分钟", "分鍾", "分鐘")),
    ("ms", 3_600_000, ("hours", "hour", "hrs", "hr", "h", "小时", "小時")),
    ("fps", 1, ("frames per second", "fps", "帧/秒", "幀/秒", "帧每秒")),
    ("frames", 1, ("frames", "frame", "帧", "幀")),
    ("%", 1, ("%", "percent")),
    ("pp", 1, ("percentage points", "percentage point", "pp", "个百分点", "個百分點")),
    ("dB", 1, ("db", "分贝", "分貝")),
    ("Hz", 1, ("hz", "赫兹", "赫茲")),
    ("Hz", 1000, ("khz", "千赫兹", "千赫茲")),
    ("px", 1, ("px", "pixels", "pixel", "像素")),
    ("p", 1, ("p",)),
    ("B", 1, ("bytes", "byte", "字节", "位元組", "B")),
    ("B", 1000, ("KB", "kB", "千字节")),
    ("B", 1000**2, ("MB", "兆字节")),
    ("B", 1000**3, ("GB", "吉字节")),
    ("B", 1024, ("KiB",)), ("B", 1024**2, ("MiB",)), ("B", 1024**3, ("GiB",)),
    ("bit/s", 1, ("bps", "bit/s")), ("bit/s", 1000, ("kbps", "kbit/s")),
    ("bit/s", 1000**2, ("Mbps", "Mbit/s")),
    ("bit", 1, ("bits", "bit", "比特", "b")), ("bit", 1000, ("Kb", "kb")),
    ("bit", 1000**2, ("Mb",)), ("bit", 1000**3, ("Gb",)),
]
UNITS = {alias: (base, factor) for base, factor, aliases in MEASURES for alias in aliases}
OPTIONS = sorted(UNITS, key=len, reverse=True)
PATTERN = "|".join(re.escape(a) if any(x.isupper() for x in a) or a in {"b", "kb"}
                   else "(?i:" + re.escape(a) + ")" for a in OPTIONS)
NUMBER = re.compile(r"(?<![0-9A-Za-z_.])(?P<value>[+\-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+))"
                    r"(?:\s*(?P<unit>" + PATTERN + r")(?![A-Za-z]))?", re.ASCII)


def mask_values(text):
    # The model judges verbs and negation. Keep the original exact values for arithmetic.
    clean = unicodedata.normalize("NFKC", text).replace("−", "-")
    return NUMBER.sub("X", clean)


def quantities(text):
    text = unicodedata.normalize("NFKC", text).replace("−", "-")
    # A hyphen between numbers is usually a range separator, e.g. 3-5 frames.
    text = re.sub(r"(?<=\d)[-–—](?=\d)", " ", text)
    result = []
    for match in NUMBER.finditer(text):
        number = match["value"].replace(",", "")
        require(len(number) <= 48, "A number is too long to check safely")
        unit = match["unit"] or ""
        base, factor = UNITS.get(unit, UNITS.get(unit.lower(), ("number", 1)))
        with localcontext() as ctx:
            ctx.prec = 72
            converted = Decimal(number) * factor
            value = format(converted.normalize(), "f") if converted else "0"
        result.append(dict(token=match[0], value=value, unit=base))
    return result


def inventory(items):
    return Counter((item["value"], item["unit"]) for item in items)


def state_tension(en, zh):
    """Surface possible preserve/remove disagreements, never promote them to model votes."""
    keep = re.search(r"\b(keep|leave|maintain|retain|stay|remain|continue|preserve)\b", en, re.I)
    undo = re.search(r"\b(revoke|undo|remove|cancel|discard|uncheck|unlock|unmute)\b", en, re.I)
    erase = re.search("取消|解除|撤销|移除|去掉|清除|刪除|删除", zh)
    retain = re.search("维持|保持|保留|维系|維持|維繫", zh)
    avoid = re.search(r"\b(never|not|no|avoid)\b|n['’]t\b", en, re.I) or re.search("不要|请勿|不得|别|不必", zh)
    if avoid:
        return None
    if keep and erase:
        return [keep[0], erase[0]]
    if undo and retain:
        return [undo[0], retain[0]]
    return None


def negation_marker(en, zh):
    """Deliberately simple lexical comparator used only for reporting a baseline."""
    eng = re.search(r"\b(no|never|not|without|avoid)\b|n['’]t\b", en, re.I)
    chi = re.search(r"不要|不|没|无|無|别|別|勿|禁止|避免|无需|毋须", zh)
    return bool(eng) != bool(chi)


def assemble(index, decisions):
    require(index["version"] == decisions["version"] == 1, "Unrecognized inputs")
    require(index["sha256"] == decisions["source"], "Different subtitle files")
    require(len(index["rows"]) == len(decisions["rows"]), "Missing Spark decisions")
    rows = []
    for row, answer in zip(index["rows"], decisions["rows"], strict=True):
        require(row["id"] == answer["id"], "Decision order mismatch")
        pair = encode({"English": row["en"], "Chinese": row["zh"]})
        require(answer["pairHash"] == digest(pair.encode()), "Decision is bound to different text")
        prompt = encode({"English": row["actionEn"], "Chinese": row["actionZh"]})
        require(answer["actionHash"] == digest(prompt.encode()), "Model input mismatch")
        a, b = quantities(row["en"]), quantities(row["zh"])
        relation = answer["relation"]
        baseline, flags, tension = None, [], None
        if not row["en"] or not row["zh"]:
            require(relation == "unpaired", "A missing side cannot have a model decision")
            flags.append("unpaired")
        else:
            require(relation in {"opposite", "same", "unclear", "invalid", "too_long", "timing"},
                    "Unrecognized decision")
            if relation in {"same", "opposite", "unclear"}:
                require(answer.get("response", {}).get("relation") == relation,
                        "Spark response and label differ")
            baseline = negation_marker(row["en"], row["zh"])
            if relation != "same":
                flags.append(relation)
            if relation == "same":
                tension = state_tension(row["en"], row["zh"])
                if tension:
                    flags.append("state")
            if inventory(a) != inventory(b):
                flags.append("quantity")
            if row["checkTiming"] and "timing" not in flags:
                flags.append("timing")
        rows.append({**row, "relation": relation, "flags": flags, "enValues": a,
                     "zhValues": b, "baseline": baseline, "stateWords": tension, "ms": answer.get("ms")})
    counts = {**index["counts"], "queued": sum(bool(r["flags"]) for r in rows)}
    for issue in ("opposite", "state", "quantity", "unpaired", "unclear", "invalid", "timing", "too_long"):
        counts[issue] = sum(issue in r["flags"] for r in rows)
    return dict(version=1, source=index["sha256"], counts=counts, rows=rows,
                model=decisions["model"], runtime=decisions["runtime"],
                policyDigest=decisions["policyDigest"], harness=decisions["harness"])


FIELDS = ("interval", "start", "end", "queue", "flags", "english", "chinese", "spark_relation",
          "en_quantities", "zh_quantities", "source_positions", "target_positions", "spark_ms")


def cell(value):
    """Prevent formula execution in spreadsheet apps, including after leading whitespace."""
    text = str(value).replace("\r", " ").replace("\n", " ")
    if re.match(r"^[\s\ufeff\u200b\x00-\x1f]*[=+@\-\uff1d\uff0b\uff0d\uff20]", text):
        return "'" + text
    return text


def flat_rows(report):
    def values(xs):
        return " | ".join(f"{x['token']} → {x['value']} {x['unit']}" for x in xs)

    def positions(xs):
        return "+".join(str(x["pos"]) for x in xs)

    for r in report["rows"]:
        yield [cell(x) for x in (r["id"], r["startTime"], r["endTime"],
               "review" if r["flags"] else "unflagged", " ".join(r["flags"]), r["en"], r["zh"],
               r["relation"], values(r["enValues"]), values(r["zhValues"]), positions(r["source"]),
               positions(r["target"]), r["ms"] if r["ms"] is not None else "")]


def as_csv(report):
    stream = io.StringIO(newline="")
    writer = csv.writer(stream, quoting=csv.QUOTE_ALL, lineterminator="\r\n")
    writer.writerow(FIELDS)
    writer.writerows(flat_rows(report))
    return stream.getvalue().encode("utf-8-sig")


def as_page(report, template):
    text = template.read_text(encoding="utf-8")
    require(text.count("__CUEGLASS_DATA__") == 1, "Expected exactly one data slot")
    payload = encode(report).replace("<", r"\u003c").replace(">", r"\u003e").replace("&", r"\u0026")
    return text.replace("__CUEGLASS_DATA__", payload).encode("utf-8")


def read(file):
    return json.loads(file.read_bytes().decode("utf-8"))


def review(index, decisions, template, csv_file, data_file, page):
    report = assemble(read(index), read(decisions))
    data = as_csv(report), (encode(report) + "\n").encode("utf-8"), as_page(report, template)
    for name, body in zip((csv_file, data_file, page), data, strict=True):
        write_new(name, body)
    c = report["counts"]
    return dict(intervals=c["intervals"], queued=c["queued"], opposites=c["opposite"],
                quantities=c["quantity"], unpaired=c["unpaired"])


def verify(source, target, index, decisions, template, csv_file, data_file, page):
    expected = build_index(source, target)
    require(read(index) == expected, "Aligned data does not reproduce from both subtitle files")
    report = assemble(expected, read(decisions))
    require(report == read(data_file), "The saved JSON differs from the reconstructed rows")
    require(len(report["rows"]) > 0, "No intervals were delivered")
    for field, count in (("source", "sourceCues"), ("target", "targetCues")):
        indices = sorted(c["pos"] for r in report["rows"] for c in r[field])
        require(indices == list(range(1, report["counts"][count]+1)), "Lost or repeated input cue")
    with csv_file.open("r", encoding="utf-8-sig", newline="") as f:
        parsed = list(csv.reader(f, strict=True))
    require(parsed and parsed[0] == list(FIELDS), "Missing CSV columns")
    require(parsed[1:] == list(flat_rows(report)), "CSV row count or values do not match")
    require(csv_file.read_bytes() == as_csv(report), "CSV serialization changed")
    raw = page.read_bytes()
    match = re.search(rb'<script id="payload" type="application/json">(.+?)</script>', raw, re.S)
    require(match and json.loads(match[1]) == report, "Embedded data is incomplete")
    require(raw == as_page(report, template), "Report page changed")
    return {"valid": True, "csvRows": len(parsed)-1, "embeddedRows": len(report["rows"]),
            "cueCount": sum(report["counts"][key] for key in ("sourceCues", "targetCues")),
            "sha256": {"review.csv": digest(csv_file.read_bytes()), "review.html": digest(raw),
                       "review.json": digest(data_file.read_bytes())}}
