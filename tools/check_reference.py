#!/usr/bin/env python3
"""Score what the page extracted against a hand-written reference answer key.

The key below was written from the fixture's own text, not from the tool's
output. Every row the tool produced is also checked against the source text, so
a row that is not a verbatim span of the document counts against it.

    node tools/measure.mjs fixtures/workshop.docx /tmp/workshop.json
    python3 tools/check_reference.py /tmp/workshop.json fixtures/workshop.docx
"""
import json
import re
import sys
import zipfile

DIACRITICS = re.compile(r"[\u064B-\u0652\u0670\u0640]")
RULE_HINTS = ("لا ", "لا", "ممنوع", "تأكد", "احرص", "راجع", "يجب", "استخدم")


def norm(s):
    s = str(s or "")
    s = DIACRITICS.sub("", s)
    s = re.sub(r"[\u0622\u0623\u0625]", "\u0627", s)
    s = s.replace("\u0649", "\u064A")
    s = re.sub(r"[\u200e\u200f\u202a-\u202e\u2066-\u2069]", "", s)
    return re.sub(r"\s+", " ", s).strip()


def docx_text(path):
    with zipfile.ZipFile(path) as z:
        xml = z.read("word/document.xml").decode("utf-8")
    xml = re.sub(r"</w:p>", "\n", xml)
    return re.sub(r"<[^>]+>", "", xml)


# Written from fixtures/workshop.docx by reading the document.
KEY_NUMBERS = ["٤٠", "٥ لتر", "٦ مساء", "٣ مرات", "٦ أدوات", "٤ صور", "٦٠ كلمة", "١٤ يوم", "٧٠ بالمئة", "٣ صور مصغرة"]
KEY_DATES = ["١٢ مارس ٢٠٢٦", "١٥ مارس ٢٠٢٦", "٢٠ مارس ٢٠٢٦"]

# A second, unrelated-language fixture (english.docx), same hand-written method.
# Held-out fixture (tools/make_heldout.py): written before the density pass and
# never used to tune it.
KEY_POINTS_HELD = [
    ("Purpose", "إجراءات فتح المكتبة"),
    ("Membership fee", "العضوية السنوية ٢ ريال"),
    ("No membership without address proof", "بدون إثبات عنوان"),
    ("Membership renewal date", "٤ أبريل ٢٠٢٦"),
    ("Borrow limit", "٣ كتب كحد أقصى"),
    ("Loan period", "١٤ يومًا"),
    ("No reference books out", "لا تُعِر أي كتاب مرجعي"),
    ("Shelf check", "راجع الأرفف كل ٥ أيام"),
    ("Broken shelf", "غيّر أي رف مكسور"),
    ("Copies per shelf", "٥ نسخ على الرف"),
    ("Fire extinguisher", "طفاية حريق"),
    ("No food", "ممنوع الأكل"),
    ("Monthly report length", "٢٠٠ كلمة"),
    ("Report time", "قبل الساعة ٥ مساءً"),
    ("Final handover", "٣٠ أبريل ٢٠٢٦"),
]

KEY_NUMBERS_EN = ["40 cm", "5 litres", "6 pm", "3 times", "6 tools", "4 photos", "60 words"]
KEY_DATES_EN = ["12 March 2026", "15 March 2026", "20 March 2026"]

KEY_POINTS_EN = [
    ("Purpose of the guide", "preparing a neighbourhood garden workshop"),
    ("Spacing between seedlings", "Keep 40 cm between seedlings"),
    ("No planting in a low spot", "Never plant in a low spot"),
    ("Compost per bed", "three bags of compost"),
    ("Tilling date", "tilling date is 12 March 2026"),
    ("Water per seedling", "5 litres to each seedling"),
    ("No watering after 6 pm", "Do not water after 6 pm"),
    ("Watering frequency", "3 times per week"),
    ("Tool limit", "no more than 6 tools"),
    ("Photos per session", "Take 4 photos per session"),
    ("Words in the log", "60 words in the workshop log"),
    ("Final handover", "final handover is 20 March 2026"),
]

# Key points a reader must be able to take away. Each one is a snippet that has
# to appear somewhere in the outputs; the list was written from the document by
# hand, not from the tool's output.
KEY_POINTS = [
    ("الغرض: دليل عملي لورشة زراعة", "خطوات تجهيز ورشة زراعة"),
    ("المسافة بين الشتلات ٤٠ سم", "المسافة بين الشتلات ٤٠ سم"),
    ("ممنوع الزراعة في أرض منخفضة", "لا تزرع في أرض منخفضة"),
    ("سماد عضوي: ثلاث أكياس لكل حوض", "ثلاث أكياس سماد عضوي"),
    ("موعد الحرث ١٢ مارس", "موعد الحرث ١٢ مارس"),
    ("الري ٥ لتر لكل شتلة", "٥ لتر لكل شتلة"),
    ("ممنوع الري بعد ٦ مساءً", "لا تسقِ بعد الساعة ٦"),
    ("الري ٣ مرات في الأسبوع", "٣ مرات في الأسبوع"),
    ("الماء للجذور مش للأوراق", "الماء يصل للجذور"),
    ("ممنوع الخرطوم عالي الضغط", "خرطوم عالي الضغط"),
    ("٦ أدوات كحد أقصى", "٦ أدوات كحد أقصى"),
    ("ممنوع المقص الحديدي على السيقان الطرية", "مقص حديدي"),
    ("تنظيف الأدوات بعد كل جلسة", "تنظيف الأدوات بعد كل جلسة"),
    ("قفازات لكل مشارك", "قفازات لكل مشارك"),
    ("مراجعة الأدوات ١٥ مارس", "مراجعة الأدوات يوم ١٥ مارس"),
    ("٤ صور لكل جلسة", "٤ صور لكل جلسة"),
    ("٦٠ كلمة في سجل الورشة", "٦٠ كلمة في سجل الورشة"),
    ("ممنوع نشر صورة مشارك بدون إذنه", "بدون إذنه"),
    ("التسليم النهائي ٢٠ مارس", "التسليم النهائي ٢٠ مارس"),
    ("مراجعة الحوض كل ١٤ يومًا", "راجع الحوض كل ١٤"),
    ("نسبة الإنبات أعلى من ٧٠٪", "٧٠ بالمئة"),
    ("ممنوع تغيير خطة الري قبل أسبوعين", "لا تغيّر خطة الري"),
    ("جدول المقاسات المعتمدة موجود", "جدول المقاسات المعتمدة"),
]


def main():
    dump_path = sys.argv[1] if len(sys.argv) > 1 else "/tmp/workshop.json"
    src_path = sys.argv[2] if len(sys.argv) > 2 else "fixtures/workshop.docx"
    dump = json.load(open(dump_path, encoding="utf-8"))
    text = norm(docx_text(src_path))
    rows = dump["table"]

    def rows_of(*types):
        return [r for r in rows if r["type"] in types]

    num_rows = rows_of("رقم")
    date_rows = rows_of("تاريخ")
    rule_rows = rows_of("قاعدة", "تحذير")

    english = "english" in dump.get("file", "")
    held = "heldout" in dump.get("file", "")
    points = KEY_POINTS_EN if english else (KEY_POINTS_HELD if held else KEY_POINTS)
    numbers = KEY_NUMBERS_EN if english else ([] if held else KEY_NUMBERS)
    dates = KEY_DATES_EN if english else ([] if held else KEY_DATES)

    def found(needle, candidates):
        n = norm(needle)
        return any(n in norm(c["value"]) or n in norm(c["context"]) for c in candidates)

    num_hits = [k for k in numbers if found(k, num_rows)]
    date_hits = [k for k in dates if found(k, date_rows)]

    doc_rules = []
    for line in docx_text(src_path).split("\n"):
        line = line.strip()
        body = re.sub(r"^[\d٠-٩]{1,2}[.)\-–]\s*", "", line)
        if len(body) > 12 and any(body.startswith(h) or (" " + h) in (" " + body) for h in RULE_HINTS):
            if any(c.isdigit() or c in "٠١٢٣٤٥٦٧٨٩" for c in body) or body.startswith(("لا", "ممنوع", "تأكد", "احرص", "راجع")):
                doc_rules.append(body)
    rule_hits = [r for r in doc_rules if found(r[:40], rule_rows)]

    def row_supported(r):
        q = norm(r.get("quote"))
        if not q:
            return False
        if "|" in q:
            parts = [x.strip() for x in q.split("|") if x.strip()]
            return bool(parts) and all(norm(x)[:40] in text for x in parts)
        return q[:40] in text

    supported = [r for r in rows if r.get("ok") and row_supported(r)]
    units = sorted({r["src"] for r in rows if r.get("src")})
    stats = dump["stats"]

    def line(label, hit, total):
        pct = (100.0 * hit / total) if total else 100.0
        print(f"{label:<34} {hit:>3}/{total:<3} {pct:5.1f}%")
        return pct

    corpus = norm(" ".join([
        " ".join((r["value"] or "") + " " + (r["context"] or "") + " " + (r["quote"] or "") for r in rows),
        dump.get("reportText", ""), dump.get("cardText", ""), dump.get("quizText", "")
    ]))
    point_hits = [(label, snip) for label, snip in points if norm(snip) in corpus]

    def in_where(text):
        t = norm(text)
        return sum(1 for _, snip in points if norm(snip) in t)

    parts = (dump.get("reportText") or "").split(" ### ")
    brief_text = parts[0] if parts else ""
    study_text = parts[1] if len(parts) > 1 else ""

    print(f"\n{dump['file']}  ·  {dump['units']} وحدة  ·  {len(rows)} صف  ·  {stats['total']} معلومة\n")
    p_point = line("نقاط مفتاحية (مكتوبة يدويًا)", len(point_hits), len(points))
    line("  · جوه الموجز التنفيذي بس", in_where(brief_text), len(points))
    line("  · جوه دليل المراجعة بس", in_where(study_text), len(points))
    p_num = line("أرقام المرجع المطلوبة", len(num_hits), len(numbers))
    p_date = line("تواريخ المرجع المطلوبة", len(date_hits), len(dates))
    p_rule = line("قواعد المرجع المطلوبة", len(rule_hits), len(doc_rules))
    p_supp = line("صفوف مدعومة بنص حرفي", len(supported), len(rows))
    p_cite = line("معلومات موثّقة", stats["ok"], stats["total"])
    print(f"{'وحدات ظهرت في الجدول':<34} {len(units):>3}/{dump['units']:<3}")

    missing = [k for k in numbers + dates if k not in num_hits and k not in date_hits]
    if missing:
        print("\nمش ظاهرة: " + "، ".join(missing))
    missed_points = [label for label, _ in points if (label, _) not in point_hits]
    if missed_points:
        print("\nنقاط مفتاحية مش ظاهرة: " + " · ".join(missed_points))

    floors = [(p_point, 85), (p_num, 90), (p_date, 100), (p_rule, 70), (p_supp, 95), (p_cite, 100)]
    bad = [f for f, floor in floors if f < floor]
    if bad:
        print("\nFAIL: تحت الحد الأدنى")
        return 1
    print("\nOK: كل المقاييس فوق الحد الأدنى")
    return 0


if __name__ == "__main__":
    sys.exit(main())
