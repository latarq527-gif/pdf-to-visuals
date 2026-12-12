#!/usr/bin/env python3
"""Build fixtures/heldout.docx — a synthetic document used only for a held-out
check. Its vocabulary is deliberately different from the workshop fixture
(books, copies, riyals, hours) so a pass here is not a pass on a tuned document."""
import os
import zipfile

PARAS = [
    "دليل تشغيل مكتبة الحي",
    "هذا الدليل يشرح إجراءات فتح المكتبة وإعارة الكتب وصيانة الأرفف وتسجيل الحضور.",
    "القسم الأول: التسجيل",
    "١. سجّل اسم كل زائر في دفتر الحضور قبل الدخول.",
    "٢. العضوية السنوية ٢ ريال فقط لكل فرد.",
    "٣. لا تسجّل عضوية لأي شخص بدون إثبات عنوان.",
    "٤. موعد تجديد العضوية ٤ أبريل ٢٠٢٦.",
    "القسم الثاني: الإعارة",
    "١. يستعير كل عضو ٣ كتب كحد أقصى في المرة.",
    "٢. مدة الإعارة ١٤ يومًا من تاريخ الاستلام.",
    "٣. لا تُعِر أي كتاب مرجعي خارج المكتبة.",
    "٤. تأكد من فحص الكتاب قبل تسليمه للعضو.",
    "القسم الثالث: الصيانة",
    "١. راجع الأرفف كل ٥ أيام.",
    "٢. غيّر أي رف مكسور قبل استخدامه.",
    "٣. استخدم قطعة قماش جافة لتنظيف الأغلفة.",
    "٤. صيانة الأرفف الكبيرة يوم ١١ أبريل ٢٠٢٦.",
    "القسم الرابع: السلامة",
    "١. لا تضع أكثر من ٥ نسخ على الرف الواحد.",
    "٢. أطفئ الأنوار عند الخروج.",
    "٣. تأكد من وجود طفاية حريق قريبة من الباب.",
    "٤. ممنوع الأكل داخل قاعة القراءة.",
    "القسم الخامس: التقارير",
    "١. اكتب ٢٠٠ كلمة في تقرير آخر الشهر.",
    "٢. أرسل التقرير قبل الساعة ٥ مساءً.",
    "٣. راجع الأرقام مع سجل الحضور قبل الإرسال.",
    "٤. التسليم النهائي ٣٠ أبريل ٢٠٢٦.",
]

CT = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>"""

RELS = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>"""


def doc_xml(paras):
    body = "".join(
        f'<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t xml:space="preserve">{p}</w:t></w:r></w:p>'
        if p.startswith(("القسم", "دليل")) else
        f'<w:p><w:r><w:t xml:space="preserve">{p}</w:t></w:r></w:p>'
        for p in paras)
    return ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            f'<w:body>{body}</w:body></w:document>')


def main():
    out = os.path.join(os.path.dirname(__file__), "..", "fixtures", "heldout.docx")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", CT)
        z.writestr("_rels/.rels", RELS)
        z.writestr("word/document.xml", doc_xml(PARAS))
    print("wrote " + out)


if __name__ == "__main__":
    main()
