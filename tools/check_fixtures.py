#!/usr/bin/env python3
"""Build and measure the test documents used by tools/e2e.mjs.

All the content is invented for testing: a fictional community-garden workshop.
Nothing here comes from a real document, a real channel or a real person.

Two subcommands:

    python3 tools/check_fixtures.py build   # write fixtures/*.docx, *.pptx (+ PDFs via LibreOffice)
    python3 tools/check_fixtures.py check   # measure them independently -> fixtures/expected.json

Word and PowerPoint are written directly as OOXML with the standard library, so
`build` needs no pip installs. PDFs are produced from the .docx files with
LibreOffice (soffice) when it is installed; without it the PDF fixtures are
simply skipped and e2e.mjs reports them as missing.
"""
import json
import os
import re
import shutil
import subprocess
import sys
import zipfile
from xml.etree import ElementTree as ET
from xml.sax.saxutils import escape

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, "fixtures")

W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
A_NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
P_NS = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
R_NS = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"

# --------------------------------------------------------------- fictional source (Arabic)
AR_TITLE = "دليل ورشة الحديقة المجتمعية - الإصدار ٢٠٢٦"
AR_INTRO = ("هذا دليل عملي يشرح خطوات تجهيز ورشة زراعة في حديقة الحي، مع القواعد الملزمة "
            "والمقاسات المعتمدة ومواعيد العمل.")
AR_SECTIONS = [
    ("القسم الأول: تجهيز الأرض", [
        "١. ارسم مخطط الحوض على ورقة قبل أي شيء آخر.",
        "٢. يجب أن تكون المسافة بين الشتلات ٤٠ سم.",
        "٣. لا تزرع في أرض منخفضة يتجمع فيها الماء.",
        "٤. استخدم ثلاث أكياس سماد عضوي لكل حوض.",
        "٥. موعد الحرث ١٢ مارس ٢٠٢٦.",
    ]),
    ("القسم الثاني: الري", [
        "١. اسقِ ٥ لتر لكل شتلة في الجلسة الواحدة.",
        "٢. لا تسقِ بعد الساعة ٦ مساءً.",
        "٣. يجب أن يكون الري ٣ مرات في الأسبوع.",
        "٤. تأكد من أن الماء يصل للجذور وليس للأوراق.",
        "٥. ممنوع استخدام خرطوم عالي الضغط.",
    ]),
    ("القسم الثالث: الأدوات", [
        "١. استخدم ٦ أدوات كحد أقصى في الورشة.",
        "٢. لا تستخدم مقص حديدي على السيقان الطرية.",
        "٣. تأكد من تنظيف الأدوات بعد كل جلسة.",
        "٤. احرص على وجود قفازات لكل مشارك.",
        "٥. مراجعة الأدوات يوم ١٥ مارس ٢٠٢٦.",
    ]),
    ("القسم الرابع: التوثيق", [
        "١. صوّر ٤ صور لكل جلسة.",
        "٢. اكتب ٦٠ كلمة في سجل الورشة.",
        "٣. لا تنشر صورة لأي مشارك بدون إذنه.",
        "٤. راجع الصور قبل النشر.",
        "٥. التسليم النهائي ٢٠ مارس ٢٠٢٦.",
    ]),
    ("القسم الخامس: المتابعة", [
        "١. راجع الحوض كل ١٤ يومًا.",
        "٢. يجب أن تكون نسبة الإنبات أعلى من ٧٠ بالمئة.",
        "٣. لا تغيّر خطة الري قبل أسبوعين كاملين.",
        "٤. تأكد من تسجيل أي مشكلة في السجل.",
        "٥. استخدم ٣ صور مصغرة مختلفة للاختبار.",
    ]),
]
# one value per item on purpose: these are four different metrics, so the tool must
# show them as number cards and never draw a comparison chart out of them
AR_TABLE = (["البند", "القيمة"],
            [["المسافة بين الشتلات (سم)", "٤٠"],
             ["الري (لتر)", "٥"],
             ["صور الجلسة", "٤"],
             ["أدوات الورشة", "٦"]])

# A document that really does contain a like-for-like series: the same sentence
# repeated with three different values, plus a table row with before/after numbers.
SERIES_TITLE = "سجل جلسات الحديقة - ٢٠٢٦"
SERIES_BLOCKS = [
    ("title", SERIES_TITLE),
    ("p", "هذا سجل قصير لجلسات الورشة، وفيه قياسات متكررة لنفس البند ومقارنات قبل وبعد."),
    ("h1", "أولًا: قياسات التربة"),
    ("p", "يجب أن تكون المسافة بين الشتلات ٣٠ سم في التربة الرملية."),
    ("p", "يجب أن تكون المسافة بين الشتلات ٤٠ سم في التربة الطينية."),
    ("p", "يجب أن تكون المسافة بين الشتلات ٢٠ سم في الأصص الصغيرة."),
    ("h1", "ثانيًا: الحضور والتوثيق"),
    ("p", "سجّلنا ١٢ حاضرًا في الجلسة الأولى."),
    ("p", "صوّرنا ٤ صور لكل جلسة، والمراجعة كل ١٤ يومًا."),
    ("h1", "ثالثًا: مقارنة قبل وبعد"),
    ("table", (["البند", "قبل", "بعد"],
               [["عدد الصور لكل جلسة", "٤", "٦"],
                ["عدد الأدوات المستخدمة", "٣", "٥"]])),
    ("p", "ملاحظة: أي رقم في الجدول معتمد ومقاس في الجلسة نفسها."),
]

LONG_LAST_TITLE = "القسم الأربعون: آخر قسم في الملف"
LONG_LAST_LINE = "هذه آخر فقرة في الملف ويجب أن تظهر في الملخص، وإلا يبقى الملخص ناقصًا."

# --------------------------------------------------------------- fictional source (English)
EN_TITLE = "Community garden workshop guide"
EN_INTRO = ("This guide covers preparing a neighbourhood garden workshop: soil, watering, "
            "tools and records.")
EN_SECTIONS = [
    ("1. Preparation", [
        "Draw the bed plan on paper before anything else.",
        "Keep 40 cm between seedlings.",
        "Never plant in a low spot where water collects.",
        "Use three bags of compost for every bed.",
        "The tilling date is 12 March 2026.",
    ]),
    ("2. Watering", [
        "Give 5 litres to each seedling per session.",
        "Do not water after 6 pm.",
        "Watering must happen 3 times per week.",
        "Make sure the water reaches the roots, not the leaves.",
    ]),
    ("3. Tools", [
        "Use no more than 6 tools in one workshop.",
        "Never use steel shears on soft stems.",
        "Clean the tools after every session.",
        "The tool review is on 15 March 2026.",
    ]),
    ("4. Records", [
        "Take 4 photos per session.",
        "Write 60 words in the workshop log.",
        "Do not publish a photo of a participant without permission.",
        "The final handover is 20 March 2026.",
    ]),
]
EN_TABLE = (["Item", "Minimum", "Maximum"],
            [["Spacing between seedlings (cm)", "30", "40"],
             ["Watering (litres)", "3", "5"],
             ["Photos per session", "2", "4"]])

UNTRUSTED = [
    "عنوان فيه <script>window.__xss=1</script> كود",
    '<img src=x onerror="window.__xss=2"> صورة مكسورة',
    "javascript:alert(1) رابط",
    "</script><script>window.__xss=3</script>",
    "عادي: يجب أن تكون المسافة بين الشتلات ٤٠ سم.",
]


def w_par(text, style=None):
    pr = f'<w:pPr><w:pStyle w:val="{style}"/></w:pPr>' if style else ""
    rpr = '<w:rPr><w:lang w:bidi="ar-EG" w:val="en-GB"/></w:rPr>'
    return f'<w:p>{pr}<w:r>{rpr}<w:t xml:space="preserve">{escape(text)}</w:t></w:r></w:p>'


def w_table(header, rows):
    def cell(text, bold=False):
        b = "<w:b/>" if bold else ""
        return (f'<w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:bidi/></w:pPr>'
                f'<w:r><w:rPr>{b}</w:rPr><w:t xml:space="preserve">{escape(text)}</w:t></w:r></w:p></w:tc>')
    out = ['<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:bidiVisual/></w:tblPr>']
    out.append("<w:tr>" + "".join(cell(h, True) for h in header) + "</w:tr>")
    for row in rows:
        out.append("<w:tr>" + "".join(cell(c) for c in row) + "</w:tr>")
    out.append("</w:tbl>")
    return "".join(out)


def write_docx(path, blocks):
    """blocks: list of ("title"|"h1"|"p"|"table", payload)"""
    body = []
    for kind, payload in blocks:
        if kind == "title":
            body.append(w_par(payload, style="Title"))
        elif kind == "h1":
            body.append(w_par(payload, style="Heading1"))
        elif kind == "table":
            body.append(w_table(payload[0], payload[1]))
        else:
            body.append(w_par(payload))
    document = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                f'<w:document {W_NS}><w:body>' + "".join(body) +
                '<w:sectPr><w:bidi/></w:sectPr></w:body></w:document>')
    content_types = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
        '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
        '</Types>')
    rels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
        '</Relationships>')
    doc_rels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
        '</Relationships>')
    styles = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f'<w:styles {W_NS}>'
        '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:pPr><w:bidi/></w:pPr>'
        '<w:rPr><w:b/><w:sz w:val="40"/></w:rPr></w:style>'
        '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:bidi/><w:outlineLvl w:val="0"/></w:pPr>'
        '<w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>'
        '<w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:bidi/></w:pPr></w:style>'
        '</w:styles>')
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", content_types)
        z.writestr("_rels/.rels", rels)
        z.writestr("word/document.xml", document)
        z.writestr("word/_rels/document.xml.rels", doc_rels)
        z.writestr("word/styles.xml", styles)


def slide_xml(title, lines):
    title_paras = f'<a:p><a:r><a:t>{escape(title)}</a:t></a:r></a:p>'
    body_paras = "".join(f'<a:p><a:r><a:t>{escape(line)}</a:t></a:r></a:p>' for line in lines)
    return ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            f'<p:sld {A_NS} {P_NS} {R_NS}><p:cSld><p:spTree>'
            '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>'
            '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>'
            '<p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>' + title_paras +
            '</p:txBody></p:sp>'
            '<p:sp><p:nvSpPr><p:cNvPr id="3" name="Body"/><p:cNvSpPr/><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr>'
            '<p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>' + body_paras +
            '</p:txBody></p:sp></p:spTree></p:cSld></p:sld>')


def write_pptx(path, slides):
    n = len(slides)
    content_types = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
        '<Default Extension="xml" ContentType="application/xml"/>',
        '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>']
    for i in range(1, n + 1):
        content_types.append(f'<Override PartName="/ppt/slides/slide{i}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>')
    content_types.append("</Types>")
    rels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>'
        '</Relationships>')
    sld_ids = "".join(f'<p:sldId id="{255 + i}" r:id="rId{i + 1}"/>' for i in range(1, n + 1))
    presentation = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f'<p:presentation {A_NS} {P_NS} {R_NS}>'
        '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>'
        f'<p:sldIdLst>{sld_ids}</p:sldIdLst>'
        '<p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/>'
        '</p:presentation>')
    pres_rels = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>']
    for i in range(1, n + 1):
        pres_rels.append(f'<Relationship Id="rId{i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide{i}.xml"/>')
    pres_rels.append("</Relationships>")
    master = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f'<p:sldMaster {A_NS} {P_NS} {R_NS}><p:cSld><p:spTree>'
        '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>'
        '</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/></p:sldMaster>')
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", "".join(content_types))
        z.writestr("_rels/.rels", rels)
        z.writestr("ppt/presentation.xml", presentation)
        z.writestr("ppt/_rels/presentation.xml.rels", "".join(pres_rels))
        z.writestr("ppt/slideMasters/slideMaster1.xml", master)
        for i, (title, lines) in enumerate(slides, start=1):
            z.writestr(f"ppt/slides/slide{i}.xml", slide_xml(title, lines))


def to_pdf(docx_path):
    soffice = shutil.which("soffice") or shutil.which("libreoffice")
    if not soffice:
        print("soffice not found: skipping PDF for", os.path.basename(docx_path))
        return
    subprocess.run([soffice, "--headless", "--convert-to", "pdf", "--outdir", OUT, docx_path],
                   check=False, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def build():
    os.makedirs(OUT, exist_ok=True)

    blocks = [("title", AR_TITLE), ("p", AR_INTRO)]
    for head, items in AR_SECTIONS:
        blocks.append(("h1", head))
        blocks.extend(("p", it) for it in items)
    blocks.append(("h1", "جدول المقاسات المعتمدة"))
    blocks.append(("table", AR_TABLE))
    blocks.append(("p", "ملاحظة: أي مشكلة في الري تحتاج مراجعة كاملة للسجل."))
    blocks.append(("p", "تحذير: استخدام أدوات غير نظيفة قد يسبب مشكلة في الشتلات."))
    write_docx(os.path.join(OUT, "workshop.docx"), blocks)

    slides = [(AR_TITLE, [AR_INTRO])] + [(h, items) for h, items in AR_SECTIONS]
    slides.append(("المقاسات المعتمدة", [f"{r[0]}: {r[1]}" for r in AR_TABLE[1]]))
    slides.append(("ملاحظات وتحذيرات",
                   ["ملاحظة: أي مشكلة في الري تحتاج مراجعة كاملة للسجل.",
                    "تحذير: استخدام أدوات غير نظيفة قد يسبب مشكلة في الشتلات."]))
    write_pptx(os.path.join(OUT, "workshop.pptx"), slides)
    to_pdf(os.path.join(OUT, "workshop.docx"))

    long_blocks = [("title", AR_TITLE + " - نسخة كاملة"), ("p", AR_INTRO)]
    for i in range(1, 41):
        head, items = AR_SECTIONS[(i - 1) % len(AR_SECTIONS)]
        long_blocks.append(("h1", f"القسم {i}: {head.split(': ', 1)[1]} - دفعة {i}"))
        long_blocks.extend(("p", it) for it in items)
        long_blocks.append(("p", f"ملاحظة القسم {i}: يجب مراجعة المقاسات قبل التنفيذ، ولا تغيّر الخطة قبل مراجعة بشرية."))
        long_blocks.append(("p",
            f"شرح القسم {i}: هذا القسم بيتكلم عن خطوة واحدة من خطوات الورشة، والهدف إن كل واحد "
            f"في الفريق يعرف المطلوب منه بالظبط قبل ما يبدأ، والمراجعة بتحصل بعد كل خطوة مش في الآخر، "
            f"وأي رقم في القسم ده معتمد ومش تقديري."))
    long_blocks.append(("h1", LONG_LAST_TITLE))
    long_blocks.append(("p", LONG_LAST_LINE))
    write_docx(os.path.join(OUT, "long.docx"), long_blocks)
    to_pdf(os.path.join(OUT, "long.docx"))

    en_blocks = [("title", EN_TITLE), ("p", EN_INTRO)]
    for head, items in EN_SECTIONS:
        en_blocks.append(("h1", head))
        en_blocks.extend(("p", it) for it in items)
    en_blocks.append(("table", EN_TABLE))
    write_docx(os.path.join(OUT, "english.docx"), en_blocks)

    write_docx(os.path.join(OUT, "series.docx"), SERIES_BLOCKS)

    write_docx(os.path.join(OUT, "untrusted.docx"), [("p", p) for p in UNTRUSTED])
    with open(os.path.join(OUT, "legacy.doc"), "wb") as f:
        f.write(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\x00" * 600)

    for name in sorted(os.listdir(OUT)):
        print("fixtures/" + name, os.path.getsize(os.path.join(OUT, name)), "bytes")


# --------------------------------------------------------------- independent measurement
def squash(text):
    return re.sub(r"\s+", "", text or "")


def pdf_stats(path):
    text = subprocess.run(["pdftotext", path, "-"], capture_output=True, text=True, check=False).stdout
    info = subprocess.run(["pdfinfo", path], capture_output=True, text=True, check=False).stdout
    pages = 0
    for line in info.splitlines():
        if line.startswith("Pages:"):
            pages = int(line.split()[1])
    return {"units": pages, "chars": len(squash(text))}


def docx_stats(path):
    with zipfile.ZipFile(path) as z:
        root = ET.fromstring(z.read("word/document.xml"))
    parts, headings = [], 0
    for p in root.iter(W + "p"):
        style = p.find(f"{W}pPr/{W}pStyle")
        if style is not None and style.get(W + "val") in ("Heading1", "Heading2", "Heading3"):
            headings += 1
        parts.append("".join(t.text or "" for t in p.iter(W + "t")))
    return {"units": headings + 1 if headings else 1, "chars": len(squash("".join(parts))), "headings": headings}


def pptx_stats(path):
    with zipfile.ZipFile(path) as z:
        slides = sorted(n for n in z.namelist() if re.match(r"ppt/slides/slide\d+\.xml$", n))
        chars = 0
        for name in slides:
            root = ET.fromstring(z.read(name))
            chars += len(squash("".join(t.text or "" for t in root.iter(A + "t"))))
    return {"units": len(slides), "chars": chars}


def check():
    expected = {}
    for name in sorted(os.listdir(OUT)):
        path = os.path.join(OUT, name)
        try:
            if name.endswith(".pdf"):
                expected[name] = pdf_stats(path)
            elif name.endswith(".docx"):
                expected[name] = docx_stats(path)
            elif name.endswith(".pptx"):
                expected[name] = pptx_stats(path)
        except Exception as exc:
            expected[name] = {"error": str(exc)}
    out = os.path.join(OUT, "expected.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(expected, f, ensure_ascii=False, indent=2)
    for name, stats in expected.items():
        print(f"{name:18} {stats}")
    print("wrote", out)


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "build"
    if cmd == "build":
        build()
    elif cmd == "check":
        check()
    else:
        print(__doc__)
        sys.exit(2)
