// Arabic for the phone app's interface. Keys are the English text used in the code (see i18n.tsx);
// {name} placeholders must be kept. Analysis texts from the rules are in packages/core/src/localize.ts.

export const AR: Record<string, string> = {
  // header, tabs
  "Amaan": "أمان",
  "Check": "افحص",
  "WhatsApp": "واتساب",
  "Connect": "اتصال",
  "Connected": "متصل",
  "Connect to computer": "اتصل بالكمبيوتر",

  // check screen
  "Is this a scam?": "هل هذا احتيال؟",
  "Paste a message or link, scan a QR code, or pick a screenshot. Amaan tells you if it's dangerous, and why.":
    "الصق رسالة أو رابطاً، أو امسح رمز QR، أو اختر لقطة شاشة. يخبرك أمان إن كان خطيراً، ولماذا.",
  "Paste a message or a link…": "الصق رسالة أو رابطاً…",
  "Message or link to check": "رسالة أو رابط للفحص",
  "Paste": "لصق",
  "Checking…": "جارٍ الفحص…",
  "or": "أو",
  "Scan QR": "امسح QR",
  "Screenshot": "لقطة شاشة",
  "Checking… links are opened only in the computer's sandbox (up to a minute).": "جارٍ الفحص… تُفتح الروابط فقط في صندوق العزل على الكمبيوتر (حتى دقيقة).",
  "Messages and pictures stay on this phone. Only links are sent to your computer for checking. Nothing is saved.":
    "الرسائل والصور تبقى على هذا الهاتف. تُرسَل الروابط فقط إلى كمبيوترك لفحصها. لا يُحفظ شيء.",
  "That's an Amaan pairing code. To connect this phone, use “Connect to computer” at the top.":
    "هذا رمز ربط لأمان. لربط هذا الهاتف، استخدم «اتصل بالكمبيوتر» في الأعلى.",
  "No QR code found in this picture. Try a sharper screenshot.": "لم يُعثر على رمز QR في هذه الصورة. جرّب لقطة شاشة أوضح.",
  "Couldn't read this picture. Try another screenshot.": "تعذّرت قراءة هذه الصورة. جرّب لقطة شاشة أخرى.",

  // result
  "Dangerous": "خطير",
  "Be careful": "كن حذراً",
  "No warning signs found": "لا علامات تحذير",
  "Don't open it, don't scan it, and never share codes, passwords or card details.": "لا تفتحه ولا تمسحه، ولا تشارك أبداً الرموز أو كلمات السر أو بيانات البطاقة.",
  "Check with the sender another way (call them) before you open anything or pay.": "تحقّق من المرسل بطريقة أخرى (اتصل به) قبل أن تفتح أي شيء أو تدفع.",
  "Looks OK, but stay alert: never share verification codes with anyone.": "يبدو سليماً، لكن ابقَ منتبهاً: لا تشارك رموز التحقق مع أي أحد.",
  "Low risk": "خطر منخفض",
  "Medium risk": "خطر متوسط",
  "High risk": "خطر مرتفع",
  "Raised from “{from}” by the AI below. The AI can raise a verdict, never lower it.":
    "رُفعت النتيجة من «{from}» بسبب الذكاء الاصطناعي أدناه. يمكن للذكاء الاصطناعي رفع النتيجة لا خفضها.",
  "Why?": "لماذا؟",
  "No warning signs in this message.": "لا علامات تحذير في هذه الرسالة.",
  "Automated check": "فحص آلي",
  "Reported by others": "أبلغ عنه آخرون",
  "Verified": "متحقَّق منه",
  "What we found": "ما وجدناه",
  "Link": "رابط",
  "Phone call": "مكالمة هاتفية",
  "E-mail": "بريد إلكتروني",
  "Location": "موقع",
  "Text": "نص",
  "Checked online (sandbox + safety lists)": "فُحص عبر الإنترنت (صندوق العزل + قوائم الأمان)",
  "Not checked online": "لم يُفحص عبر الإنترنت",
  "Check it yourself on other sites": "افحصه بنفسك على مواقع أخرى",
  "Opens that site's rating in your browser. The site sees the link, not your message.": "يفتح تقييم ذلك الموقع في متصفحك. يرى الموقع الرابط وليس رسالتك.",
  "70+ antivirus and URL scanners": "أكثر من 70 مضاد فيروسات وفاحص روابط",
  "Google's list of unsafe sites": "قائمة Google للمواقع غير الآمنة",
  "30+ blocklists and domain age": "أكثر من 30 قائمة حظر وعمر النطاق",
  "McAfee's site rating": "تقييم McAfee للموقع",
  "Norton's site rating and user reviews": "تقييم Norton للموقع ومراجعات المستخدمين",
  "web reputation and category": "سمعة الموقع وتصنيفه",
  "Kaspersky's threat verdict": "حكم Kaspersky على التهديد",
  "Fortinet's web filter category": "تصنيف Fortinet لفلترة الويب",
  "malware and blocklist scan of the site": "فحص الموقع للبرمجيات الخبيثة وقوائم الحظر",
  "earlier scans and screenshots of this site": "فحوص ولقطات سابقة لهذا الموقع",
  "reported malware links": "روابط برمجيات خبيثة مُبلَّغ عنها",
  "registration date and owner: brand-new sites are a red flag": "تاريخ التسجيل والمالك: المواقع الجديدة جداً علامة خطر",

  // AI
  "AI summary": "ملخص الذكاء الاصطناعي",
  "Explain with AI": "اشرح بالذكاء الاصطناعي",
  "Asking the AI on your computer…": "جارٍ سؤال الذكاء الاصطناعي على كمبيوترك…",
  "Sends Amaan's findings to your computer's AI, not your message. An AI can be wrong. If it finds a risk, the verdict above is raised to match; it never lowers a warning.":
    "يرسل نتائج أمان إلى الذكاء الاصطناعي على كمبيوترك، وليس رسالتك. قد يخطئ الذكاء الاصطناعي. إذا وجد خطراً تُرفع النتيجة أعلاه لتطابقه؛ ولا يخفض أي تحذير أبداً.",

  // connect
  "Connected to {host}": "متصل بـ {host}",
  "Links you check are sent to this computer, opened in its sandbox, and checked against safety lists.":
    "الروابط التي تفحصها تُرسَل إلى هذا الكمبيوتر، وتُفتح في صندوق العزل فيه، وتُقارن بقوائم الأمان.",
  "Testing…": "جارٍ الاختبار…",
  "Test connection": "اختبار الاتصال",
  "Disconnect": "قطع الاتصال",
  "Connect to your computer": "اتصل بكمبيوترك",
  "On the computer, run start-everything.bat, open Amaan and go to the “Phone app” tab. Scan the code shown there.":
    "على الكمبيوتر، شغّل start-everything.bat، وافتح أمان، واذهب إلى تبويب «تطبيق الهاتف». امسح الرمز الظاهر هناك.",
  "Scan pairing code": "امسح رمز الربط",
  "…or paste the pairing link (amaan://pair?…)": "…أو الصق رابط الربط (amaan://pair?…)",
  "That isn't an Amaan pairing code.": "هذا ليس رمز ربط لأمان.",
  "Connect to {host}?": "الاتصال بـ {host}؟",
  "This is not on your home network. Only connect if it is your team's Amaan server: the links you check will be sent there.":
    "هذا ليس على شبكتك المنزلية. اتصل فقط إن كان خادم أمان الخاص بفريقك: الروابط التي تفحصها ستُرسَل إليه.",
  "Connecting…": "جارٍ الاتصال…",
  "Connected, but the computer's link sandbox (URL.vet) is off. Links will be checked by lists only.":
    "تم الاتصال، لكن صندوق عزل الروابط (URL.vet) على الكمبيوتر متوقف. ستُفحص الروابط بالقوائم فقط.",

  // camera
  "Camera needed": "الكاميرا مطلوبة",
  "Amaan uses the camera only to read QR codes. Nothing is recorded or uploaded.": "يستخدم أمان الكاميرا لقراءة رموز QR فقط. لا يُسجَّل أو يُرفع أي شيء.",
  "Allow camera": "السماح بالكاميرا",
  "Cancel": "إلغاء",
  "Point at the code in Amaan's “Phone app” tab": "وجّه الكاميرا نحو الرمز في تبويب «تطبيق الهاتف» في أمان",
  "Point at the QR code. It won't be opened.": "وجّه الكاميرا نحو رمز QR. لن يُفتح.",

  // WhatsApp
  "Check a WhatsApp chat": "افحص محادثة واتساب",
  "In WhatsApp open the chat → tap the name → Export chat → save it to Files. Choose “Attach media” to also scan photos for QR codes. Then pick the file here.":
    "في واتساب افتح المحادثة ← اضغط على الاسم ← تصدير الدردشة ← احفظها في «الملفات». اختر «إرفاق الوسائط» لمسح الصور بحثاً عن رموز QR أيضاً. ثم اختر الملف هنا.",
  "Pick exported chat": "اختر المحادثة المصدَّرة",
  "Reading the chat…": "جارٍ قراءة المحادثة…",
  "{n} suspicious message(s)": "{n} رسالة مشبوهة",
  "{title}: {m} messages, {l} links ({c} checked online), {p} photos scanned.": "{title}: ‏{m} رسالة، {l} رابط ({c} فُحص عبر الإنترنت)، {p} صورة ممسوحة.",
  "Photo": "صورة",
  "Unknown": "مجهول",
  "Live alerts from your computer": "تنبيهات مباشرة من كمبيوترك",
  "Connect to your computer (top of the screen) to see messages, voice notes and calls its WhatsApp watcher flagged.":
    "اتصل بكمبيوترك (أعلى الشاشة) لترى الرسائل والرسائل الصوتية والمكالمات التي نبّه إليها مراقب واتساب.",
  "Nothing suspicious so far.": "لا شيء مشبوه حتى الآن.",
  "WhatsApp watching is off. On the computer, start Amaan with start-whatsapp.bat (or start-everything.bat).":
    "مراقبة واتساب متوقفة. على الكمبيوتر، شغّل أمان بـ start-whatsapp.bat (أو start-everything.bat).",
  "WhatsApp isn't linked yet. On the computer: Amaan → WhatsApp tab → Link WhatsApp.": "واتساب غير مرتبط بعد. على الكمبيوتر: أمان ← تبويب واتساب ← اربط واتساب.",
  "unknown numbers and callers": "الأرقام والمتصلين المجهولين",
  "{n} chosen chats": "{n} محادثة مختارة",
  "Watching {who} · {n} messages checked. Updates every 15 s while this screen is open.": "يراقب {who} · فُحصت {n} رسالة. يتحدّث كل 15 ثانية ما دامت هذه الشاشة مفتوحة.",
  "📞 Call": "📞 مكالمة",
  "📹 Video call": "📹 مكالمة فيديو",
  "📞 Called and hung up: don't call back": "📞 اتصل وأغلق: لا تعاود الاتصال",
  "Voice note (not transcribed)": "رسالة صوتية (لم تُحوَّل إلى نص)",
};
