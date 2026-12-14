/**
 * ترتيب البلاد لمسار التوصيل.
 *
 * الترتيب: **الشمال ← المركز ← الجنوب ← القدس ← الضفة** (قرار وسام
 * 12.11.2026، والضفة انفصلت 15.11.2026)، وجوّا كل منطقة من الأقصى
 * شمالاً نازل. هيك بينطابق مع تقسيم شركتي التوصيل: وحدة بتغطّي الجليل
 * والكرمل، والتانية المركز والجنوب والقدس.
 *
 * 🔑 **الضفة منطقة لحالها، مش ذيل القدس.** مين بيوصّل جوّا الخط الأخضر
 * ما بيقدر يكمّل لنابلس ورام الله — بدّه ناقل تاني وتصريح تاني. فلو
 * ضلّت الضفة ملمومة مع القدس بتصير مربوطة بسائق ما بيقدر يوصلها، والغلط
 * ما بينشاف بالورقة. القدس والجديرة وعين رافا وبيت صفافا داخل الخط،
 * وطولكرم ونابلس ورام الله وبيت لحم برّا.
 *
 * 🔑 **البلد اللي مش بالقائمة بتنزل بالآخر، مش بتنحشر بمكان قريب.**
 * بلد بمكان غلط بمسار توصيل أسوأ من بلد بالآخر: الغلط بينمرّ بصمت،
 * والآخر بينشاف وبينتصلّح بسحبة.
 *
 * والترتيب هون **نقطة البداية مش الحكم** — بعد الكبسة بتسحب السطور
 * بإيدك وبيتحفظ سحبك فوقه. **إلا بملف الوورد**: هديك القائمة بتنزل
 * بترتيب هاد الملف دايماً، عشان الضفة تضل بالآخر لحالها.
 */

export type Region = "north" | "center" | "south" | "jerusalem" | "westbank";

export const REGION_LABEL: Record<Region, string> = {
  north: "الشمال",
  center: "المركز",
  south: "الجنوب",
  jerusalem: "القدس",
  westbank: "الضفة"
};

export const REGION_ORDER: Region[] = ["north", "center", "south", "jerusalem", "westbank"];

type Town = { name: string; region: Region; aliases?: string[] };

/** البلاد بترتيب المسار جوّا كل منطقة. الإضافة هون وبس. */
export const TOWNS: Town[] = [
  // ── الشمال: الجليل الأعلى نازل للكرمل ووادي عارة ──
  { name: "الجش", region: "north", aliases: ["ג'ש", "גוש חלב", "جش"] },
  { name: "طوبا الزنغرية", region: "north", aliases: ["טובא-זנגריה", "טובא זנגריה", "الزنغرية"] },
  { name: "معليا", region: "north", aliases: ["מעיליא", "معيليا"] },
  { name: "حرفيش", region: "north", aliases: ["חורפיש"] },
  { name: "فسوطة", region: "north", aliases: ["פסוטה"] },
  { name: "البقيعة", region: "north", aliases: ["פקיעין"] },
  { name: "ساجور", region: "north", aliases: ["סאג'ור"] },
  { name: "يركا", region: "north", aliases: ["ירכא"] },
  { name: "كفر ياسيف", region: "north", aliases: ["כפר יאסיף"] },
  { name: "أبو سنان", region: "north", aliases: ["אבו סנאן"] },
  { name: "شيخ دنون", region: "north", aliases: ["שייח' דנון"] },
  { name: "نهاريا", region: "north", aliases: ["נהריה"] },
  { name: "جديدة المكر", region: "north", aliases: ["ג'דיידה מכר", "جديدة", "المكر"] },
  { name: "عكا", region: "north", aliases: ["עכו"] },
  { name: "دير الأسد", region: "north", aliases: ["דיר אל אסד"] },
  { name: "كرمئيل", region: "north", aliases: ["כרמיאל", "كرميئيل"] },
  { name: "البعينة نجيدات", region: "north", aliases: ["בענה", "نجيدات", "البعنة"] },
  { name: "سخنين", region: "north", aliases: ["סח'נין", "סחנין"] },
  { name: "عرابة", region: "north", aliases: ["עראבה"] },
  { name: "دير حنا", region: "north", aliases: ["דייר חנא", "דיר חנא"] },
  { name: "سلامة", region: "north", aliases: ["סלמה", "סלאמה"] },
  { name: "مجد الكروم", region: "north", aliases: ["מג'ד אל כרום"] },
  { name: "كفر مندا", region: "north", aliases: ["כפר מנדא"] },
  { name: "كفر مصر", region: "north", aliases: ["כפר מצר"] },
  { name: "كوكب أبو الهيجا", region: "north", aliases: ["כוכב אבו אלהיג'אא", "כוכב אבו אל-היג'א", "כוכב", "كوكب"] },
  { name: "بير المكسور", region: "north", aliases: ["ביר אל מכסור"] },
  { name: "عبلين", region: "north", aliases: ["אעבלין", "إعبلين"] },
  { name: "شعب", region: "north", aliases: ["שעב"] },
  { name: "كابول", region: "north", aliases: ["כאבול"] },
  { name: "شفاعمرو", region: "north", aliases: ["שפרעם"] },
  { name: "طمرة", region: "north", aliases: ["טמרה"] },
  { name: "المغار", region: "north", aliases: ["מע'אר", "מגאר"] },
  { name: "الحمام", region: "north", aliases: ["חמאם", "ואדי אל-חמאם", "وادي الحمام"] },
  { name: "عزير", region: "north", aliases: ["עוזייר"] },
  { name: "كفر كنا", region: "north", aliases: ["כפר כנא", "كفركنا"] },
  { name: "المشهد", region: "north", aliases: ["משהד"] },
  { name: "الرينة", region: "north", aliases: ["ריינה"] },
  { name: "عين ماهل", region: "north", aliases: ["עין מאהל"] },
  { name: "الناصرة", region: "north", aliases: ["נצרת"] },
  { name: "يافة الناصرة", region: "north", aliases: ["יפיע", "يافة"] },
  { name: "عيلوط", region: "north", aliases: ["עילוט"] },
  { name: "نوف هجليل", region: "north", aliases: ["נוף הגליל", "نتسيرت عيليت"] },
  { name: "دبورية", region: "north", aliases: ["דבוריה"] },
  { name: "الناعورة", region: "north", aliases: ["נאעורה"] },
  { name: "الطيبة (المرج)", region: "north", aliases: ["טייבה זרעאל", "الطيبة الزعبية"] },
  { name: "بسمة طبعون", region: "north", aliases: ["בסמת טבעון"] },
  { name: "زرزير", region: "north", aliases: ["זרזיר"] },
  { name: "كعبية طباش حجاجرة", region: "north", aliases: ["כעביה-טבאש-חג'אג'רה", "כעביה", "كعبية"] },
  { name: "راس علي", region: "north", aliases: ["ראס עלי", "رأس علي"] },
  { name: "حيفا", region: "north", aliases: ["חיפה"] },
  { name: "عسفيا", region: "north", aliases: ["עוספיא"] },
  { name: "جسر الزرقاء", region: "north", aliases: ["ג'סר א זרקא"] },
  { name: "الفريديس", region: "north", aliases: ["פוריידיס", "فريديس", "الفريدس"] },
  { name: "قرية مشيرفة", region: "north", aliases: ["משירפה", "مشيرفة"] },
  { name: "أم الفحم", region: "north", aliases: ["אום אל-פחם", "אום אל פחם"] },
  { name: "مصمص", region: "north", aliases: ["מוסמוס"] },
  { name: "بسمة", region: "north", aliases: ["בסמה"] },
  { name: "سالم", region: "north", aliases: ["סאלם"] },
  { name: "كفر قرع", region: "north", aliases: ["כפר קרע"] },
  { name: "عارة", region: "north", aliases: ["עארה", "عاره"] },
  { name: "عرعرة", region: "north", aliases: ["ערערה", "عرعره"] },
  { name: "باقة الغربية", region: "north", aliases: ["באקה אל גרביה", "باقة"] },
  { name: "جت", region: "north", aliases: ["ג'ת", "ג'ת אלמתלת", "جت المثلث"] },
  { name: "حريش", region: "north", aliases: ["חריש"] },

  // ── المركز: المثلث وتل أبيب والسهل ──
  { name: "قلنسوة", region: "center", aliases: ["קלנסווה"] },
  { name: "الطيبة", region: "center", aliases: ["טייבה"] },
  { name: "الطيرة", region: "center", aliases: ["טירה"] },
  { name: "جلجولية", region: "center", aliases: ["ג'לג'וליה"] },
  { name: "كفر قاسم", region: "center", aliases: ["כפר קאסם"] },
  { name: "كفر برا", region: "center", aliases: ["כפר ברא"] },
  { name: "تسور يتسحاك", region: "center", aliases: ["צור יצחק"] },
  { name: "رمات غان", region: "center", aliases: ["רמת גן"] },
  { name: "تل أبيب - يافا", region: "center", aliases: ["תל אביב", "תל אביב יפו", "تل ابيب", "يافا"] },
  { name: "اللد", region: "center", aliases: ["לוד"] },
  { name: "رحوفوت", region: "center", aliases: ["רחובות"] },

  // ── الجنوب: النقب ──
  { name: "رهط", region: "south", aliases: ["רהט"] },
  { name: "حورة", region: "south", aliases: ["חורה"] },
  { name: "كسيفة", region: "south", aliases: ["כסיפה"] },
  { name: "تل السبع", region: "south", aliases: ["תל שבע", "تل سبع"] },
  { name: "شقيب السلام", region: "south", aliases: ["שגב שלום", "سجيب السلام"] },
  { name: "أبو قويدر", region: "south", aliases: ["אבו קוידר", "ابوقويدر"] },
  { name: "أبو تلول", region: "south", aliases: ["אבו תלול"] },

  // ── القدس — داخل الخط الأخضر ──
  { name: "الجديرة", region: "jerusalem", aliases: ["جديرة", "ג'דירה"] },
  { name: "عين رافا", region: "jerusalem", aliases: ["עין ראפה"] },
  { name: "أبو غوش", region: "jerusalem", aliases: ["אבו גוש", "ابو غوش"] },
  { name: "القدس", region: "jerusalem", aliases: ["ירושלים"] },
  { name: "بيت صفافا", region: "jerusalem", aliases: ["בית צפאפא"] },

  // ── الضفة — ناقل تاني وتصريح تاني ──
  { name: "جنين", region: "westbank", aliases: ["ג'נין"] },
  { name: "طولكرم", region: "westbank", aliases: ["טולכרם"] },
  { name: "نابلس", region: "westbank", aliases: ["שכם"] },
  { name: "رام الله", region: "westbank", aliases: ["רמאללה"] },
  { name: "الرام", region: "westbank", aliases: ["אלראם", "א-ראם"] },
  { name: "بيت لحم", region: "westbank", aliases: ["בית לחם"] }
];

/**
 * تسوية الاسم قبل المقارنة.
 *
 * الاسم بينكتب بعشر صيغ: «تل أبيب» و«تل ابيب»، «ג'סר א-זרקא» و«جسر
 * الزرقاء»، و«ال» بتيجي وبتروح. التسوية بتشيل الهمزات والتاء المربوطة
 * والمسافات والشحطات وأداة التعريف من **الطرفين** — فالمقارنة بتصير
 * على نفس الأرضية.
 */
export function normalizeTown(value: string) {
  let text = (value ?? "").trim().toLowerCase();
  text = text.replace(/[ً-ْـ]/g, "");
  text = text.replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي");
  // والهمزة المفردة بتنشال.
  //
  // 🔴 كل الهمزات المحمولة انتسوّت فوق، والمفردة لأ — فـ«كوكب ابو
  // الهيجاء» (زي ما بتكتبها الزبونة) ما طابقت «كوكب أبو الهيجا» (زي ما
  // هي بالملف) لفرق حرف واحد بالآخر. النتيجة `placeOf → null`، فنزلت
  // آخر سطر بملف التوصيل — 150 من 150، بعد رام الله — بينما محلّها بعد
  // كفر مندا. انكشفت لمّا وسام سحبها بالإيد لمحلّها الصح.
  //
  // الشيل آمن: ولا بلدين بالملف بيتضاربوا بعده (انفحص على الستين).
  text = text.replace(/ء/g, "");
  text = text.replace(/["'’`\-–—()]/g, " ");
  text = text.replace(/\s+/g, "");
  text = text.replace(/^ال/, "");
  return text;
}

const INDEX = new Map<string, { region: Region; order: number }>();
TOWNS.forEach((town, order) => {
  for (const name of [town.name, ...(town.aliases ?? [])]) {
    INDEX.set(normalizeTown(name), { region: town.region, order });
  }
});

/** المنطقة ورقم البلد بالمسار، أو `null` لما ما نعرف البلد. */
export function placeOf(...names: Array<string | null | undefined>) {
  for (const name of names) {
    if (!name) {
      continue;
    }
    const hit = INDEX.get(normalizeTown(name));
    if (hit) {
      return hit;
    }
  }
  return null;
}

export type Placeable = { id: number; city: string; hebrewCity?: string };

/**
 * معرّفات السطور بترتيب المسار الرسمي.
 *
 * اللي بلا منطقة بينزلوا بالآخر، على ترتيبهم الحالي بينهم، وبينترجعوا
 * بأسمائهم عشان الشاشة تقدر تقول لمين لازم ينتبه.
 */
export function officialOrder(rows: Placeable[], learned?: Map<string, number>) {
  const ranked: Array<{ id: number; region: number; order: number; at: number }> = [];
  const unplaced: number[] = [];
  const unknownTowns = new Set<string>();

  rows.forEach((row, at) => {
    // اللي انتعلّم من ترتيب الإيد بيسبق الملف: الملف جغرافيا، والمتعلَّم
    // مسار حقيقي ساقه حدا. ومنحطّه بـ«منطقة» قبل كل المناطق حتى يضل
    // التسلسل اللي انتعلّم كما هو بلا ما تكسره المناطق.
    const key = normalizeTown(row.city || row.hebrewCity || "");
    const taught = learned?.get(key);
    if (taught !== undefined) {
      ranked.push({ id: row.id, region: -1, order: taught, at });
      return;
    }

    const place = placeOf(row.city, row.hebrewCity);
    if (!place) {
      unplaced.push(row.id);
      unknownTowns.add((row.city || row.hebrewCity || "بلا بلد").trim());
      return;
    }
    ranked.push({ id: row.id, region: REGION_ORDER.indexOf(place.region), order: place.order, at });
  });

  ranked.sort((a, b) => a.region - b.region || a.order - b.order || a.at - b.at);

  return {
    ids: [...ranked.map((row) => row.id), ...unplaced],
    placed: ranked.length,
    unplaced: unplaced.length,
    unknownTowns: [...unknownTowns]
  };
}
