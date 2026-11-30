// Arabic versions of Amaan's analysis texts (signal titles and details, warnings, summaries).
// Used by the web app and the phone app, for results made by the server and by the phone.
//
// The rules (backend/amaan, packages/core) keep writing English; this file translates their
// output by signal id and sentence pattern, keeping the dynamic parts (sites, brands, numbers).
// Anything it does not know stays in English, so a new rule never shows a blank.
// No imports: the web app bundles this file on its own (frontend/vite.config.ts).

export type Lang = "en" | "ar";

type Pattern = [RegExp, string];
type Text = string | Pattern | Pattern[];
interface Rule { t?: Text; d?: Text }

// $1, $2 … are the parts captured by the English pattern (site names, brands, numbers).
const SIGNALS: Record<string, Rule> = {
  // --- links (local rules) ---
  hidden_redirect: {
    t: [/^Link forwards to another site \((.+)\)$/, "الرابط يحوّلك إلى موقع آخر ($1)"],
    d: [/^It starts on (\S+) but carries (\S+) inside it\..*$/, "يبدأ الرابط على $1 لكنه يحمل داخله $2. يمكن استخدام مواقع موثوقة لتمريرك إلى صفحة احتيال، لذلك يفحص أمان الرابط الداخلي أيضاً."],
  },
  official_domain: {
    t: [/^Official (.+) domain$/, "نطاق رسمي لـ $1"],
    d: [/^(\S+) is on Amaan's curated list of official domains\..*$/, "‏$1 موجود في قائمة أمان للنطاقات الرسمية المتحقق منها. ومع ذلك لا تشارك الرموز أو كلمات السر عبر المحادثات."],
  },
  userinfo_trick: {
    t: "الرابط يخفي وجهته الحقيقية بعلامة '@'",
    d: "المتصفح يتجاهل كل ما يأتي قبل '@' في الرابط، فرابط مثل 'bank.com@evil.site' يفتح في الحقيقة evil.site.",
  },
  ip_host: {
    t: "الرابط يستخدم عنوان IP بدلاً من اسم موقع",
    d: [/^.*; (\S+) is a bare server address\.$/, "المواقع الحقيقية تستخدم دائماً تقريباً اسم نطاق؛ ‏$1 مجرد عنوان خادم."],
  },
  mixed_script: {
    t: "النطاق يخلط بين أبجديات مختلفة (حروف متشابهة)",
    d: [/^'(.+)' mixes letters .* Its real address is (\S+)\.$/, "‏'$1' يخلط حروفاً من أبجديات مختلفة، وهي حيلة معروفة لتقليد موقع حقيقي. عنوانه الحقيقي ‏$2."],
  },
  punycode_host: {
    t: "نطاق دولي (بحروف غير لاتينية)",
    d: [/^Shown as '(.+)', registered as (\S+)\..*$/, "يظهر بالشكل '$1' ومسجّل باسم ‏$2. تأكد أنه الموقع الذي تتوقعه."],
  },
  brand_prefix: {
    t: [/^Starts with (.+)'s address but is another site$/, "يبدأ بعنوان $1 لكنه موقع آخر"],
    d: [/^'(.+)' begins with (\S+), but the site it opens is (\S+)\.$/, "‏'$1' يبدأ بـ ‏$2، لكن الموقع الذي يفتحه هو ‏$3."],
  },
  lookalike_domain: {
    t: [/^Imitates (.+)'s official domain$/, "يقلّد النطاق الرسمي لـ $1"],
    d: [/^'(.+)' looks like (\S+) but is a different domain\.$/, "‏'$1' يشبه ‏$2 لكنه نطاق مختلف."],
  },
  typo_domain: {
    t: [/^Misspells (.+)'s official domain$/, "خطأ إملائي متعمّد في النطاق الرسمي لـ $1"],
    d: [
      [/^'(.+)' is (\S+) with (.+), a typing error scammers register on purpose\.$/, "‏'$1' هو ‏$2 مع $3، وهو خطأ كتابي يسجّله المحتالون عمداً."],
      [/^'(.+)' is a known misspelling of (.+)'s name; the official site is (\S+)\.$/, "‏'$1' تهجئة خاطئة معروفة لاسم $2؛ الموقع الرسمي هو ‏$3."],
    ],
  },
  brand_other_ending: {
    t: [/^Same name as (.+)'s site, different ending$/, "نفس اسم موقع $1 لكن بنهاية مختلفة"],
    d: [/^(.+)'s official domain is (\S+); (\S+) is a different site that anyone could register\.$/, "النطاق الرسمي لـ $1 هو ‏$2؛ أما ‏$3 فموقع مختلف يمكن لأي شخص تسجيله."],
  },
  brand_in_domain: {
    t: [/^Uses the name '(.+)' but is not a known official domain$/, "يستخدم اسم '$1' لكنه ليس نطاقاً رسمياً معروفاً"],
    d: [/^(\S+) contains '(.+)', but (.+)'s official domain is (.+)\.$/, "‏$1 يحتوي على '$2'، لكن النطاق الرسمي لـ $3 هو ‏$4."],
  },
  bait_domain: {
    t: "اسم النطاق يستخدم كلمات طُعم",
    d: [/^'(.+)' contains (.+)\. Scam sites.*$/, "‏'$1' يحتوي على $2. مواقع الاحتيال تستخدم أسماء كهذه لتبدو مربحة أو رسمية."],
  },
  shortener: {
    t: "رابط مختصر يخفي الوجهة الحقيقية",
    d: "أمان لا يفتحه أبداً. يتتبعه صندوق العزل (sandbox) ليعرف إلى أين يؤدي.",
  },
  file_like_tld: {
    t: [/^Domain ending '\.(\w+)' looks like a file name$/, "نهاية النطاق '.$1' تشبه اسم ملف"],
    d: [/^'(.+)' is a website, not a \.(\w+) file.*$/, "‏'$1' موقع إلكتروني وليس ملف .$2، وهي حيلة لجعل الروابط تبدو كمرفقات."],
  },
  no_https: { t: "غير مشفّر (http://)", d: "أي شيء تكتبه في هذه الصفحة يمكن أن يقرأه الآخرون على الشبكة." },
  unusual_port: { t: [/^Unusual port :(\d+)$/, "منفذ غير معتاد ‎:$1"], d: "المواقع العادية لا تحتاج رقم منفذ في الرابط." },
  whatsapp_chat_link: { t: "يفتح محادثة واتساب", d: "هذا الرابط يبدأ محادثة واتساب مع رقم. تأكد من صاحبه قبل أن تكتب." },
  link_text_mismatch: {
    t: "نص الرابط يُظهر موقعاً غير الموقع الذي يفتحه",
    d: [/^It displays '(.+)' but actually opens (\S+)\.$/, "يُظهر '$1' لكنه يفتح فعلياً ‏$2."],
  },
  // --- QR payloads ---
  open_wifi: {
    t: "ينضم إلى شبكة Wi-Fi مفتوحة",
    d: [/^Network '(.*)' has no password\..*$/, "الشبكة '$1' بلا كلمة سر. قد يرى الآخرون عليها ما ترسله، والنقاط المزيفة تستخدم هذا لسرقة بيانات الدخول."],
  },
  weak_wifi: { t: "ينضم إلى شبكة Wi-Fi بحماية ضعيفة (WEP)" },
  wifi: {
    t: "ينضم إلى شبكة Wi-Fi",
    d: [/^Scanning connects your phone to '(.*)'\..*$/, "المسح يوصل هاتفك بالشبكة '$1'. انضم فقط إلى الشبكات التي تثق بها."],
  },
  tel: {
    t: [/^Calls (.*)$/, "يتصل بالرقم ‎$1"],
    d: [
      [/^Scanning starts a phone call\. This is an international number.*$/, "المسح يبدأ مكالمة هاتفية. هذا رقم دولي وقد تكون المكالمات مكلفة."],
      [/^Scanning starts a phone call\. Check.*$/, "المسح يبدأ مكالمة هاتفية. تأكد أنك تعرف صاحب هذا الرقم."],
    ],
  },
  sms: {
    t: [/^Prepares an SMS to (.*)$/, "يجهّز رسالة SMS إلى ‎$1"],
    d: [
      [/^A ready-made text message.*$/, "رسالة جاهزة قد تشترك بك في خدمات مدفوعة أو تؤكد عملية احتيال. تحقق من الرقم والرسالة قبل الإرسال."],
      [/^Scanning opens a new SMS to this number\.$/, "المسح يفتح رسالة SMS جديدة إلى هذا الرقم."],
    ],
  },
  mailto: { t: [/^Writes an e-mail to (.*)$/, "يكتب بريداً إلكترونياً إلى ‎$1"] },
  geo: { t: "يفتح موقعاً على الخريطة" },
  crypto_payment: {
    t: [/^Crypto payment request \((.+)\)$/, "طلب دفع بالعملات الرقمية ($1)"],
    d: "مدفوعات العملات الرقمية لا يمكن استرجاعها. يستخدم المحتالون رموز QR كثيراً لجمعها.",
  },
  // --- hidden characters ---
  bidi_override: { t: "رموز خفية تعكس اتجاه النص", d: "النص يحتوي على رموز غير مرئية تعكس طريقة عرض الحروف، وتُستخدم لتمويه الروابط وأسماء الملفات." },
  zero_width: { t: "رموز غير مرئية داخل رابط", d: "أُخفيت رموز بعرض صفر داخل رابط، غالباً لتجاوز أنظمة الفلترة." },
  fullwidth: { t: "حروف عريضة غير معتادة", d: "النص يستخدم حروفاً أو نقاطاً عريضة، تُستخدم أحياناً لتمويه الروابط." },
  defanged: { t: "يحتوي على روابط معطّلة (مثل hxxp أو [.])", d: "فرق الأمن تكتب الروابط هكذا لتصبح غير قابلة للنقر. أعدناها لشكلها الأصلي لتحليلها." },
  // --- URL.vet, sources, sandbox ---
  link_not_checked: {
    t: [[/^Link couldn't be checked in the sandbox$/, "تعذّر فحص الرابط في صندوق العزل"], [/^Link couldn't be checked online$/, "تعذّر فحص الرابط عبر الإنترنت"]],
    d: [/^(.*?)\s*Until it is checked, treat it as unknown: don't log in or pay there\.$/, "$1 إلى أن يُفحص، اعتبره مجهولاً: لا تسجّل الدخول ولا تدفع فيه."],
  },
  threat_list: { t: "مُبلَّغ عنه كموقع تصيّد أو برمجيات خبيثة", d: [/^Listed by: (.+)\.$/, "مدرج في: $1."] },
  urlvet_verdict: { t: [/^(MOCK \(fake\) )?URL\.vet verdict: (.+) \((\d+)\/100\)$/, "$1تقييم URL.vet: ‏$2 ($3/100)"] },
  sources_clean: {
    t: [/^No warnings from (\d+) security sources?$/, "لا تحذيرات من $1 مصدر أمني"],
    d: [/^Checked: (.+)\. A new scam site may not be listed yet\.$/, "تم الفحص: $1. قد لا يكون موقع احتيال جديد مدرجاً بعد."],
  },
  redirects_elsewhere: {
    t: [/^Leads to (\S+) after (\d+) redirects?$/, "يؤدي إلى ‏$1 بعد $2 تحويل"],
    d: "تتبّع صندوق العزل في أمان الرابط دون فتحه على جهازك.",
  },
  redirects_private: { t: "الرابط يحاول الوصول إلى عنوان شبكة خاصة", d: "يشير إلى عنوان داخل شبكة منزلية أو شبكة شركة (مثل الراوتر). رفض صندوق العزل الذهاب إليه." },
  page_asks_code: { t: "الصفحة تطلب رمز تحقق", d: "الشركات الحقيقية لا تطلب أبداً الرمز الذي ترسله لك عبر SMS أو واتساب. إعطاؤه يسمح للمحتالين بالاستيلاء على حسابك." },
  page_asks_password: { t: "الصفحة تطلب كلمة سر", d: "اكتب كلمة السر فقط في موقع فتحته بنفسك، وليس من رابط." },
  page_asks_card: { t: "الصفحة تطلب بيانات البطاقة", d: "صفحات الاحتيال تنسخ نماذج الدفع لسرقة أرقام البطاقات." },
  page_brand_mismatch: {
    t: [/^The page presents itself as (.+) but is not on (\S+)$/, "الصفحة تقدّم نفسها على أنها $1 لكنها ليست على ‏$2"],
    d: [/^Its title names (.+) and it asks for your (.+), but .+'s real site is (\S+)\.$/, "عنوانها يذكر $1 وتطلب $2، لكن الموقع الحقيقي هو ‏$3."],
  },
  page_human_check: { t: "الصفحة تختبئ خلف اختبار 'تحقق أنك إنسان'", d: "صفحات الاحتيال تستخدم هذه الاختبارات للاختباء من أدوات الفحص، فلم يتمكن أمان من رؤية ما بعدها. اعتبرها مجهولة." },
  downloads_app: { t: "الرابط ينزّل تطبيق أندرويد (APK)", d: [/^.*\(SHA-256\): (\S+)$/, "التطبيقات من الروابط قد تسرق رموز SMS وبيانات البنك. ثبّت التطبيقات من Google Play فقط. بصمة الملف: $1"] },
  downloads_program: { t: "الرابط ينزّل برنامجاً", d: [/^.*Fingerprint: (\S+)$/, "تشغيل ملفات من روابط قد يثبّت برمجيات خبيثة. البصمة: $1"] },
  downloads_file: { t: [/^Link downloads a file \((.+)\)$/, "الرابط ينزّل ملفاً ($1)"], d: "لم يفتحه أمان. افتح الملفات فقط من مرسلين تعرفهم." },
  page_hidden_from_scanners: {
    t: "الصفحة تُظهر نموذجها للزائر الحقيقي فقط",
    d: [/^.*the page asked for your (.+)\. Hiding.*$/, "الفحص العادي لم يرَ شيئاً لملئه؛ أما في متصفح حقيقي فطلبت الصفحة $1. إخفاء المحتوى عن أدوات الفحص أسلوب احتيال شائع."],
  },
  page_paste_command: { t: "الصفحة تحاول جعلك تلصق أمراً وتشغّله", d: "نسخت أمراً إلى الحافظة وتطلب من الزائر لصقه في نافذة التشغيل أو الطرفية. هذا يثبّت برمجيات خبيثة. لا يوجد 'تحقق' حقيقي بهذه الطريقة." },
  page_fake_window: {
    t: "الصفحة ترسم نافذة متصفح مزيفة",
    d: [/^It shows a drawn window with the address '(.+)' around a login form\..*$/, "تعرض نافذة مرسومة بالعنوان '$1' حول نموذج تسجيل دخول. العنوان صورة وليس العنوان الحقيقي."],
  },
  page_login_frame: {
    t: [/^The page embeds a login form from (\S+)$/, "الصفحة تضمّن نموذج تسجيل دخول من ‏$1"],
    d: "مربع تسجيل دخول محمّل من موقع آخر داخل الصفحة يمكنه نقل ما تكتبه.",
  },
  // --- message cues (cues.json) ---
  cue_asks_for_code: { t: "يطلب منك مشاركة رمز", d: "البنوك وOMT وWhish وواتساب لا تطلب أبداً إرسال رمز التحقق. مشاركته تعني تسليم حسابك." },
  cue_prize: { t: "جائزة أو هدية أو يانصيب", d: "الجوائز المفاجئة التي تحتاج رسوماً أو رمزاً أو بياناتك احتيال كلاسيكي." },
  cue_money_request: { t: "يطلب مالاً أو تحويلاً", d: "طلبات تحويل المال أو دفع 'رسوم' أو شحن رصيد رقم هي الهدف النهائي لمعظم عمليات الاحتيال." },
  cue_urgency_threat: { t: "ضغط أو تهديد", d: "المحتالون يخلقون استعجالاً (الحساب سيُقفل، الفرصة الأخيرة) لتتصرف قبل أن تفكر." },
  cue_big_amount: { t: "يَعِد بمبلغ كبير أو يذكره", d: "المبالغ الكبيرة التي تأتي من العدم طُعم." },
  cue_click_link: { t: "يدفعك للضغط على رابط", d: "الرسائل التي تستعجلك نحو رابط تقود عادة إلى صفحة دخول أو دفع مزيفة." },
  cue_delivery_lure: { t: "حجة طرد أو توصيل", d: "رسائل 'طردك بانتظارك' المزيفة تقود إلى صفحات دفع أو تسجيل دخول." },
  cue_impersonation: { t: "يدّعي أنه بنك أو شركة اتصالات أو جهة رسمية", d: "المحتالون يتظاهرون بأنهم بنوك أو OMT/Whish أو touch/alfa أو الدولة. تواصل معهم على رقمهم الرسمي." },
  cue_scam_script: {
    t: "يطابق نصاً شائعاً للاحتيال",
    d: [/^Together these are the typical shape of a scam message: (.+)\.$/, "هذه معاً هي الشكل المعتاد لرسالة احتيال: $1."],
  },
  // --- WhatsApp, voice, AI ---
  one_ring_call: {
    t: [[/^One ring and hang up from a foreign number$/, "رنّة واحدة ثم إغلاق من رقم أجنبي"], [/^One ring and hang up from an unknown number$/, "رنّة واحدة ثم إغلاق من رقم مجهول"]],
    d: [/^(\S+(?: \S+)?) let it ring only (\d+) s\..*$/, "‏$1 ترك الهاتف يرنّ $2 ثوانٍ فقط. هكذا تبدأ عمليات احتيال 'Wangiri': يريدون أن تعاود الاتصال برقم يحاسبك، أو أن تبدأ محادثة. لا تعاود الاتصال."],
  },
  unknown_caller: {
    t: [
      [/^Unknown (foreign )?number video called you on WhatsApp$/, "رقم مجهول اتصل بك فيديو على واتساب"],
      [/^Unknown (foreign )?number called you and hung up on WhatsApp$/, "رقم مجهول اتصل بك ثم أغلق على واتساب"],
      [/^Unknown (foreign )?number called you on WhatsApp$/, "رقم مجهول اتصل بك على واتساب"],
    ],
    d: [/^(\S+(?: \S+)?) is not in your contacts\..*$/, "‏$1 ليس من جهات اتصالك. لا تشارك الرموز ولا ترسل المال لشخص لا تعرفه؛ أغلق الخط واتصل بالرقم الرسمي."],
  },
  voice_note_unchecked: {
    t: "رسالة صوتية من رقم مجهول (لم تُفحص)",
    d: "تعذّر تحويل هذه الرسالة الصوتية إلى نص. الصوت المستنسخ قد يشبه صوت شخص تعرفه؛ إذا طلب مالاً أو رمزاً، اتصل بذلك الشخص على رقمه المعتاد أولاً.",
  },
  voice_transcribed: { t: "تم فحص ما تقوله الرسالة الصوتية", d: "حُوّلت إلى نص على هذا الكمبيوتر بنموذج الكلام اللبناني؛ قد يحتوي النص على أخطاء." },
  voice_clone: {
    t: "قد يكون الصوت مولّداً بالذكاء الاصطناعي (مستنسخاً)",
    d: "وجد فحص الصوت في أمان علامات صوت اصطناعي. الصوت المستنسخ قد يشبه صوت شخص تعرفه: اتصل به على رقمه المعتاد قبل أن تفعل ما يطلبه.",
  },
  ai_scam_intent: {
    t: [
      [/^AI: this sounds like a scam \((\d+)%\)$/, "الذكاء الاصطناعي: يبدو هذا احتيالاً ($1%)"],
      [/^AI: suspicious, check before you act \((\d+)%\)$/, "الذكاء الاصطناعي: مشبوه، تحقّق قبل أن تتصرف ($1%)"],
    ],
  },
  ai_summary: {
    t: [
      [/^AI summary: this looks dangerous$/, "ملخص الذكاء الاصطناعي: يبدو هذا خطيراً"],
      [/^AI summary: be careful$/, "ملخص الذكاء الاصطناعي: كن حذراً"],
    ],
  },
};

// Signals reported by a reputation source: "source_virustotal", ...
const SOURCE_TITLES: Pattern[] = [
  [/^Reported as dangerous by (.+)$/, "أبلغ عنه $1 كموقع خطير"],
  [/^(.+) flags it as dangerous$/, "يصنّفه $1 كموقع خطير"],
  [/^(.+) finds it suspicious$/, "يجده $1 مشبوهاً"],
];

// Cue titles as they appear, lower-cased, inside the "scam script" detail and the explanation.
const CUE_PARTS: Record<string, string> = {
  "asks you to share a code": "يطلب منك مشاركة رمز",
  "prize, gift or lottery": "جائزة أو هدية أو يانصيب",
  "asks for money or a transfer": "يطلب مالاً أو تحويلاً",
  "pressure or threat": "ضغط أو تهديد",
  "promises or mentions a large amount of money": "يَعِد بمبلغ كبير أو يذكره",
  "pushes you to click a link": "يدفعك للضغط على رابط",
  "parcel or delivery pretext": "حجة طرد أو توصيل",
  "claims to be a bank, telecom or official body": "يدّعي أنه بنك أو شركة اتصالات أو جهة رسمية",
  "contains a link": "يحتوي على رابط",
};

// Titles can contain commas ("prize, gift or lottery"), so replace whole titles first, then the separators.
const CUE_KEYS = Object.keys(CUE_PARTS).sort((a, b) => b.length - a.length);
function cueList(list: string): string {
  let s = list;
  for (const en of CUE_KEYS) s = s.split(en).join(CUE_PARTS[en]);
  return s.replace(/; |, /g, "؛ ");
}

// Warnings, summaries and other sentences outside the signals.
const MESSAGES: Pattern[] = [
  [/^MOCK URL\.vet is running: link verdicts are FAKE \(development only\)\.$/, "يعمل URL.vet تجريبي: نتائج الروابط وهمية (للتطوير فقط)."],
  // phone app: connection, chat check progress and notes
  [/^Links weren't checked online: this phone isn't connected to a computer\.$/, "لم تُفحص الروابط عبر الإنترنت: هذا الهاتف غير متصل بكمبيوتر."],
  [/^Link couldn't be checked online$/, "تعذّر فحص الرابط عبر الإنترنت"],
  [/^The computer refused the phone\. Scan the pairing code again\.$/, "رفض الكمبيوتر الهاتف. امسح رمز الربط مجدداً."],
  [/^The computer answered with an error \((\d+)\)\.$/, "ردّ الكمبيوتر بخطأ ($1)."],
  [/^The computer took too long to answer\.$/, "استغرق الكمبيوتر وقتاً طويلاً للرد."],
  [/^Can't reach the computer\. Same Wi-Fi\? Is Amaan running there\?$/, "تعذّر الوصول إلى الكمبيوتر. هل أنتما على شبكة Wi-Fi نفسها؟ هل أمان يعمل عليه؟"],
  [/^This file is too large \(max 60 MB\)\. Export the chat without media\.$/, "هذا الملف كبير جداً (الحد 60 ميغابايت). صدّر المحادثة دون وسائط."],
  [/^Reading (\d+) messages…$/, "جارٍ قراءة $1 رسالة…"],
  [/^Looking for QR codes in photos \((\d+)\/(\d+)\)…$/, "جارٍ البحث عن رموز QR في الصور ($1/$2)…"],
  [/^Checking (\d+) links on your computer \(up to a minute\)…$/, "جارٍ فحص $1 رابط على الكمبيوتر (حتى دقيقة)…"],
  [/^(\d+) links found; the (\d+) most suspicious were checked online, the rest with Amaan's own rules\.$/,
    "وُجد $1 رابط؛ فُحص أكثر $2 روابط إثارة للشك عبر الإنترنت، والباقي بقواعد أمان."],
  [/^No connection to the Amaan server\. Until it is checked, treat it as unknown: don't log in or pay there\.$/,
    "لا يوجد اتصال بخادم أمان. إلى أن يُفحص، اعتبره مجهولاً: لا تسجّل الدخول ولا تدفع فيه."],
  [/^(\d+) link\(s\) were not sent to URL\.vet \(limit (\d+) per check\)\.$/, "لم يُرسل $1 رابط إلى URL.vet (الحد $2 لكل فحص)."],
  [/^URL\.vet is not running, so links were only checked with Amaan's local rules\.$/, "URL.vet لا يعمل، لذلك فُحصت الروابط بقواعد أمان المحلية فقط."],
  [/^URL\.vet took too long for some links\.$/, "استغرق URL.vet وقتاً طويلاً لبعض الروابط."],
  [/^URL\.vet's rate limit was reached; try again in a minute\.$/, "تم بلوغ حد الطلبات في URL.vet؛ حاول بعد دقيقة."],
  [/^Text was longer than (\d+) characters; only the start was analyzed\.$/, "النص أطول من $1 حرف؛ حُلّلت بدايته فقط."],
  [/^No QR code was found in this image\. Reading text from screenshots is not supported yet\.$/, "لم يُعثر على رمز QR في هذه الصورة. قراءة النص من لقطات الشاشة غير مدعومة بعد."],
  [/^Only the first (\d+) QR codes were analyzed\.$/, "حُلّلت أول $1 رموز QR فقط."],
  [/^(\d+) different links found; the (\d+) most suspicious were checked in the sandbox, the rest only with Amaan's own rules\.$/,
    "وُجد $1 رابط مختلف؛ فُحص أكثر $2 روابط إثارة للشك في صندوق العزل، والباقي بقواعد أمان فقط."],
  [/^(\d+) more photos were not scanned \(limit (\d+)\)\.$/, "لم تُمسح $1 صور إضافية (الحد $2)."],
  [/^(\d+) voice notes were not checked: the speech model is not set up.*$/, "لم تُفحص $1 رسائل صوتية: نموذج الكلام غير مُعدّ (AMAAN_STT_MODEL_DIR في ملف ‎.env)."],
  [/^(\d+) voice notes could not be transcribed\.$/, "تعذّر تحويل $1 رسائل صوتية إلى نص."],
  [/^Only the (\d+) newest voice notes were checked \((\d+) older ones were skipped\)\.$/, "فُحصت أحدث $1 رسائل صوتية فقط (تم تخطي $2 أقدم)."],
  [/^URL\.vet rated it (.+) \((\d+)\/100\)\.$/, "قيّمه URL.vet: ‏$1 ($2/100)."],
  [/^Not checked: (.+)$/, "لم يُفحص: $1"],
  [/^No warning signs found\.$/, "لم تُعثر على علامات تحذير."],
  [/^Not sent to URL\.vet: the link points to a private or local address\.$/, "لم يُرسل إلى URL.vet: الرابط يشير إلى عنوان خاص أو محلي."],
  [/^Not checked: limit of (\d+) links per check reached\.$/, "لم يُفحص: تم بلوغ حد $1 روابط لكل فحص."],
  [/^No connection to the Amaan server\.$/, "لا يوجد اتصال بخادم أمان."],
];

// The explanation paragraph, sentence by sentence.
const SENTENCES: Pattern[] = [
  [/^No links or QR codes were found in this (text|image|camera|voice note)\.$/, "لم يُعثر على روابط أو رموز QR."],
  [/^(Low|Medium|High) risk: (\d+) of (\d+) items? needs? attention\.$/, "خطر $1: $2 من $3 تحتاج انتباهاً."],
  [/^Low risk: checked (\d+) items? \((\d+) links?\) and found no warning signs\.$/, "خطر منخفض: فُحص $1 عنصر ($2 رابط) ولم تُعثر على علامات تحذير."],
  [/^The message itself shows scam patterns: (.+)\.$/, "الرسالة نفسها تُظهر أنماط احتيال: $1."],
  [/^Some checks could not run, so this result is incomplete\.$/, "تعذّر تشغيل بعض الفحوص، لذلك النتيجة غير مكتملة."],
  [/^At least one link has been reported by others as malicious\.$/, "أبلغ آخرون أن رابطاً واحداً على الأقل خبيث."],
  [/^These are automated indicators, not a confirmed report\.$/, "هذه مؤشرات آلية وليست بلاغاً مؤكداً."],
  [/^Do not open it, do not scan it with your phone, and never share codes, passwords or card details\.$/, "لا تفتحه ولا تمسحه بهاتفك، ولا تشارك أبداً الرموز أو كلمات السر أو بيانات البطاقة."],
  [/^Be careful: confirm with the sender through another channel before opening anything or paying\.$/, "كن حذراً: تأكد من المرسل بطريقة أخرى قبل أن تفتح أي شيء أو تدفع."],
  [/^No strong warning signs, but stay alert: never share verification codes\.$/, "لا علامات تحذير قوية، لكن ابقَ منتبهاً: لا تشارك رموز التحقق أبداً."],
];

function apply(text: string, rule: Text | undefined): string | null {
  if (rule === undefined) return null;
  if (typeof rule === "string") return rule;
  const list: Pattern[] = Array.isArray(rule[0]) ? (rule as Pattern[]) : [rule as Pattern];
  for (const [re, out] of list) {
    if (re.test(text)) return text.replace(re, out);
  }
  return null;
}

function fromPatterns(text: string, patterns: Pattern[]): string | null {
  for (const [re, out] of patterns) if (re.test(text)) return text.replace(re, out);
  return null;
}

function cueDetail(detail: string, id: string): string | null {
  // "Matched “ab3atli … code”. Why…" -> keep the matched words, translate the reason.
  const m = /^Matched “(.*)”\. /.exec(detail);
  const why = SIGNALS[id]?.d;
  return m && typeof why === "string" ? `تطابق «${m[1]}». ${why}` : null;
}

/** A signal's title and detail in the app's language (unknown texts stay English). */
export function localizeSignal<S extends { id: string; title: string; detail: string }>(s: S, lang: Lang): S {
  if (lang !== "ar") return s;
  let id = s.id;
  let prefix = "";
  let title = s.title;
  if (id.startsWith("redirect_") && title.startsWith("After a redirect: ")) {
    id = id.slice("redirect_".length);
    title = title.slice("After a redirect: ".length);
    prefix = "بعد تحويل: ";
  }
  const rule = SIGNALS[id];
  let t = rule ? apply(title, rule.t) : null;
  let d = rule ? apply(s.detail, rule.d) : null;
  if (id.startsWith("cue_") && id !== "cue_scam_script") d = cueDetail(s.detail, id) ?? d;
  if (id === "cue_scam_script") {
    const m = /^Together these are the typical shape of a scam message: (.+)\.$/.exec(s.detail);
    if (m) d = `هذه معاً هي الشكل المعتاد لرسالة احتيال: ${cueList(m[1])}.`;
  }
  if (id.startsWith("source_")) t = fromPatterns(title, SOURCE_TITLES);
  return { ...s, title: prefix + (t ?? title), detail: s.detail ? d ?? s.detail : s.detail };
}

/** A warning, an item summary or the explanation paragraph in the app's language. */
export function localizeMessage(text: string, lang: Lang): string {
  if (lang !== "ar" || !text) return text;
  const whole = fromPatterns(text, MESSAGES) ?? signalTitle(text);
  if (whole) return whole;
  const sentences = text.match(/[^.!?]+(?:\.(?=\s|$)|[!?]|$)\s*/g) ?? [text];
  const out = sentences.map((s) => {
    const t = s.trim();
    const cues = /^The message itself shows scam patterns: (.+)\.$/.exec(t);
    if (cues) return `الرسالة نفسها تُظهر أنماط احتيال: ${cueList(cues[1])}.`;
    return fromPatterns(t, SENTENCES) ?? fromPatterns(t, MESSAGES) ?? signalTitle(t.replace(/\.$/, "")) ?? t;
  });
  return out.join(" ");
}

/** An item summary is often a signal title: translate it with the signal table. */
function signalTitle(text: string): string | null {
  for (const rule of Object.values(SIGNALS)) {
    const t = rule.t;
    if (t === undefined || typeof t === "string") continue;
    const hit = apply(text, t);
    if (hit) return hit;
  }
  return fromPatterns(text, SOURCE_TITLES);
}
