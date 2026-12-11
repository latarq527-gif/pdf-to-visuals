# من PDF إلى أربع مخرجات · PDF to Visuals

أداة عربية تعمل كلها جوه المتصفح: ترفع ملف PDF، فتطلع منه أربع مخرجات جاهزة للنشر — ملخص منظم، خريطة ذهنية، إنفوجرافيك، وورقة واحدة ملونة.

A single-file, browser-only tool that turns an Arabic (or mixed) PDF into four ready-to-publish visuals: a structured summary, a mind map, an infographic and a one-page sheet.

**الملف الوحيد:** `index.html`. مفيش سيرفر، مفيش بناء، مفيش تثبيت.
**One file:** `index.html`. No server, no build step, no install.

---

## عربي

### بتعمل إيه
- تقرأ نص الـPDF جوه الصفحة نفسها باستخدام pdf.js. **الملف مبيترفعش على أي سيرفر.**
- تطلّع أربع مخرجات بتصميم عربي RTL، بخطوط Noto Kufi / Sans / Naskh:
  1. **ملخص منظم** — الأقسام والقواعد الملزمة والأرقام المهمة.
  2. **خريطة ذهنية** — محاور الأقسام بلون لكل محور.
  3. **إنفوجرافيك** — أرقام وحدود ومسار عمل.
  4. **ورقة واحدة** — ملخص ملون للطباعة أو للحفظ.
- كل مخرج ليه زرار تنزيل: PNG للصور الثلاثة، و PDF للأربعة، وزرار طباعة للورقة الواحدة.

### إزاي تستخدمها
1. افتح `index.html` في أي متصفح حديث، على الموبايل أو اللابتوب.
2. اختار المزوّد:
   - **بدون مفتاح (استخراج محلي):** بيستخرج العناوين والقواعد والأرقام من شكل النص. مبيحتاجش إنترنت ولا مفتاح، ودقته أقل.
   - **Groq** أو **Google Gemini:** استخراج أذكى بالعربي.
3. الصق مفتاح الـAPI (لو اخترت مزوّد).
4. ارفع الـPDF واضغط «حلّل وطلّع الأربع مخرجات».

### المفتاح والخصوصية
- المفتاح بيتخزن في `localStorage` بتاع متصفحك **وبس**.
- المفتاح بيتبعت للمزوّد اللي تختاره، ومش بيتبعت لأي مكان تاني.
- نص الملف بيتبعت للمزوّد بس في وضع Groq أو Gemini. في الوضع المحلي مفيش أي اتصال شبكة بالملف.
- مفيش تحليلات، مفيش كوكيز تتبّع، مفيش سيرفر بيعدّي عليه المحتوى.

### المزوّدون
| المزوّد | الموديل | ملاحظة |
| --- | --- | --- |
| Groq | `llama-3.3-70b-versatile` | طبقة مجانية. لو المتصفح منع الطلب (CORS) هتلاقي رسالة واضحة والأداة بترجع للوضع المحلي. |
| Google Gemini | `gemini-2.0-flash` | طبقة مجانية، بتقبل الطلبات من المتصفح. |
| بدون مفتاح | — | استخراج محلي، بدون إنترنت. |

### حدود معروفة
- الملف لازم يكون PDF نصي. الصفحات الممسوحة بالاسكانر محتاجة OCR قبل كده.
- النص المستخرج بيتقص عند حوالي ٢٦ ألف حرف في وضع المزوّد.
- الاستخراج آلي: راجع الأرقام والقواعد قبل النشر.
- الخطوط ومكتبات pdf.js و html2canvas و jsPDF بتتحمّل من CDN، فمحتاج إنترنت أول مرة.

---

## English

### What it does
- Extracts PDF text in the page with pdf.js. **The file is never uploaded to any server.**
- Renders four Arabic RTL outputs with the Noto Kufi / Sans / Naskh families: a structured summary, a mind map, an infographic and a one-page sheet.
- Every output downloads: PNG for the three visuals, PDF for all four, plus print for the one-pager.

### Use it
1. Open `index.html` in any modern browser, on a phone or a laptop.
2. Pick a provider: no-key local extraction (offline, shape-based, less precise), Groq, or Google Gemini.
3. Paste an API key if you picked a provider.
4. Drop a PDF and press the generate button.

### Key and privacy
- The key is stored in your browser's `localStorage` only, and sent to the provider you picked and nowhere else.
- The document text reaches a provider only in Groq or Gemini mode. Local mode makes no network call with your file.
- No analytics, no tracking cookies, no server in the middle.

### Known limits
- Needs a text-based PDF. Scanned pages require OCR first.
- Text is truncated at about 26,000 characters in provider mode.
- Extraction is automatic: check numbers and rules before you publish anything.
- Fonts and the three libraries load from a CDN, so the first run needs internet.

## Licence
MIT. See `LICENSE`.
