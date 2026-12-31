export type LegalSection = {
  id?: string;
  title: string;
  /** Plain text; "[label](href)" becomes a link (an app path, or mailto:). */
  paragraphs: string[];
};

export type LegalDocument = {
  lastUpdated: string;
  /** Plain text; may hold "[label](href)" links like a paragraph. */
  intro: string;
  sections: LegalSection[];
};

type LegalContent = {
  privacy: LegalDocument;
  terms: LegalDocument;
};

export type LegalLanguage = "he" | "en" | "ar";

/** The legal language for the app's language. The Hebrew text governs; English and Arabic are translations of it. */
export function legalLanguage(language: string | undefined): LegalLanguage {
  const base = (language || "").toLowerCase().split("-")[0];
  return base === "en" || base === "ar" ? base : "he";
}

export const legalContent: Record<LegalLanguage, LegalContent> = {
  he: {
    privacy: {
      lastUpdated: "23 בדצמבר 2026",
      intro:
        "MotorClub IL (\"האפליקציה\", \"השירות\") מופעלת על ידי הנהלת MotorClub (\"אנחנו\"), האחראית למאגר המידע של השירות. מדיניות זו מסבירה אילו נתונים אנו אוספים, כיצד אנו משתמשים בהם, היכן הם נשמרים ומהן זכויותיך. לכל פנייה: [support@motorclub.co.il](mailto:support@motorclub.co.il).",
      sections: [
        {
          title: "איזה מידע אנו אוספים",
          paragraphs: [
            "פרטי חשבון: שם, שם משתמש, כתובת דוא\"ל, סיסמה (נשמרת באופן מוצפן דרך Amazon Cognito).",
            "אם נכנסת עם Google או עם Apple, אנו מקבלים מהן את השם, את כתובת הדוא\"ל ומזהה קבוע של החשבון שלך אצלן. איננו מקבלים את הסיסמה שלך שם. אם בחרת ב־Apple להסתיר את הדוא\"ל, אנו מקבלים רק כתובת חלופית ש־Apple יצרה, והודעות אליה מועברות אליך דרך Apple.",
            "תוכן שאתה מפרסם: פוסטים, תמונות, סטוריז, הודעות, תגובות, מיקום (אם הוזן), ופרטי רכב במוסך.",
            "נתוני שימוש: לוגים טכניים, סוג מכשיר, ופעילות באפליקציה לצורך אבטחה, תמיכה ושיפור השירות.",
            "בעמוד של עסק נרשמות כניסה לעמוד ולחיצה על התקשרות, WhatsApp, ניווט או שיתוף. העסק רואה רק את מספר הפעולות, ולא מי ביצע אותן.",
            "אינך חייב/ת על פי דין למסור לנו מידע. בלי שם, שם משתמש וכתובת דוא\"ל אי אפשר לפתוח חשבון, ושאר הפרטים נמסרים לפי בחירתך.",
          ],
        },
        {
          title: "כיצד אנו משתמשים במידע",
          paragraphs: [
            "להפעלת החשבון והצגת התוכן בקהילה.",
            "לשליחת הודעות מערכת (אימות חשבון, איפוס סיסמה) מכתובת accounts@motorclub.co.il.",
            "לשמירה על אבטחה, מניעת שימוש לרעה, וטיפול בתקלות.",
            "תמונות שמועלות לאפליקציה נבדקות אוטומטית בשירות Amazon Rekognition של AWS, כדי לחסום תוכן מיני מפורש, אלימות גרפית וסמלי שנאה. עד שהבדיקה מסתיימת התמונה שמורה במקום פרטי ולא גלויה לאחרים. כשמבקשים בדיקה נוספת, איש צוות רואה את התמונה.",
            "סרטונים מתפרסמים מיד ונבדקים ידנית על ידי הצוות אחרי הפרסום. כל חבר יכול לדווח על תוכן, וצוות הניהול יכול להסיר סרטון או פוסט שמפר את הכללים.",
            "אפשר לדווח גם על תגובה, על הודעה פרטית או בקבוצה, על נושא או תשובה בפורום ועל ביקורת. כשמדווחים על הודעה, הצוות רואה את ההודעה שדווחה, מי כתב אותה ומי דיווח, ולא את שאר השיחה. הצוות יכול למחוק תוכן שדווח.",
            "לשיפור חוויית המשתמש ופיתוח פיצ'רים חדשים.",
          ],
        },
        {
          title: "דרכון הרכב",
          paragraphs: [
            "אם בחרת לשמור את מספר הרישוי של כלי, הוא נשמר מוצפן ורק אתה רואה אותו. אנו משתמשים בו כדי לבדוק במאגרים הציבוריים של משרד התחבורה (data.gov.il) את תוקף רישיון הרכב, את תאריך הטסט האחרון ואם יש ריקול פתוח, בהוספה ואחר כך פעם בחודש. המספר נשלח רק לחיפוש במאגרים האלה. אפשר להסיר אותו בכל עת בעמוד הכלי, והוא נמחק עם הכלי ועם החשבון.",
            "תאריכי ביטוח ומסמכים שהעלית לדרכון (רישיון רכב, פוליסה, קבלות) פרטיים: רק אתה יכול לראות ולפתוח אותם. הם לא נבדקים אוטומטית, לא מוצגים לאחרים, ונמחקים עם הכלי או עם החשבון.",
            "תזכורות לטסט, לביטוח ולריקולים נשלחות באפליקציה ובדוא\"ל, לכל היותר הודעת דוא\"ל אחת בשבוע. אפשר לכבות את הדוא\"ל בהגדרות או בקישור שבכל הודעה.",
          ],
        },
        {
          title: "התראות לטלפון",
          paragraphs: [
            "באפליקציית MotorClub לאייפון אפשר לקבל התראות לטלפון, רק אחרי שאישרת אותן. לשם כך אנו שומרים את המזהה ש־Apple נותנת לאפליקציה בטלפון שלך (device token) ומקשרים אותו לחשבון. המזהה הזה לא מזהה אותך מחוץ ל־MotorClub.",
            "ההתראות נשלחות דרך שירות ההתראות של Apple (Apple Push Notification service). Apple מקבלת את המזהה ואת הטקסט שמופיע במסך הנעילה: מי ומה, למשל «דני הגיב לפוסט שלך», ובתזכורות לרכב גם שם הרכב והמועד. תוכן של הודעות פרטיות, תגובות ופוסטים לא נשלח בהתראה.",
            "בהגדרות › העדפות אפשר לבחור אילו התראות לקבל, ובהגדרות של האייפון אפשר לכבות את כולן. כשמתנתקים מהאפליקציה בטלפון, המזהה נמחק מהחשבון. הוא נמחק גם במחיקת החשבון, וכש־Apple מודיעה שהאפליקציה הוסרה מהטלפון.",
          ],
        },
        {
          title: "שיתוף מידע עם צדדים שלישיים",
          paragraphs: [
            "אנו משתמשים בתשתיות ענן (AWS, Neon) לצורך אחסון, אימות, בדיקת תמונות והגשת השירות, וב־Resend לשליחת מיילים.",
            "בהרשמה ובהתחברות פועל Cloudflare Turnstile, שמבדיל בין אדם לתוכנה אוטומטית. לשם כך Cloudflare מקבלת את כתובת ה־IP ונתונים טכניים על הדפדפן.",
            "כניסה עם Google או עם Apple עוברת דרכן, והן יודעות שנכנסת ל־MotorClub. הגופן של האתר נטען מ־Google, ומפה של עסק נטענת מ־Google רק כשלוחצים להציג אותה.",
            "לא נמכור את המידע האישי שלך לצדדים שלישיים.",
            "ייתכן שנחשוף מידע אם נידרש לפי דין, צו בית משפט, או לצורך הגנה על זכויותינו ומשתמשינו.",
          ],
        },
        {
          title: "היכן המידע נשמר וכמה זמן",
          paragraphs: [
            "המידע נשמר בשרתים של Amazon Web Services ושל Neon בפרנקפורט, גרמניה (באיחוד האירופי). Resend, Cloudflare, Google ו־Apple עשויות לעבד את המידע שהן מקבלות גם במדינות אחרות, כולל ארצות הברית. בשימוש בשירות את/ה מסכים/ה להעברת המידע אל מחוץ לישראל לצורך זה.",
            "פרטי החשבון והתוכן נשמרים כל עוד החשבון קיים. במחיקת החשבון הם נמחקים מהמערכות הפעילות, ועותקי גיבוי של מסד הנתונים מתחלפים ונמחקים בתוך זמן מוגבל.",
            "יומני השרת נשמרים עד 30 יום, ועותק של פנייה ל־support@motorclub.co.il נשמר 60 יום.",
          ],
        },
        {
          title: "אחסון ואבטחה",
          paragraphs: [
            "הנתונים מאוחסנים בשרתים מאובטחים. אנו נוקטים באמצעי הגנה סבירים, אך אין אבטחה מוחלטת ברשת.",
            "תוכן שפרסמת בקהילה עשוי להישאר גלוי למשתמשים אחרים בהתאם להגדרות הפרופיל והפלטפורמה.",
          ],
        },
        {
          title: "קטינים",
          paragraphs: [
            "השירות מיועד לבני 13 ומעלה. איננו אוספים ביודעין מידע על ילדים מתחת לגיל 13, ואם יתברר לנו שנפתח חשבון כזה, נמחק אותו.",
          ],
        },
        {
          title: "עוגיות ואחסון מקומי",
          paragraphs: [
            "האפליקציה עשויה לשמור טוקן התחברות ומידע מקומי (localStorage/sessionStorage) לצורך שמירת מצב ההתחברות והעדפות.",
          ],
        },
        {
          title: "זכויותיך",
          paragraphs: [
            "לפי חוק הגנת הפרטיות, התשמ\"א-1981, באפשרותך לעיין במידע עליך ולבקש לתקן אותו או למחוק אותו.",
            "אפשר למחוק את החשבון בכל עת בהגדרות, בלשונית אבטחה. המחיקה כוללת את הפרופיל, הפוסטים, התגובות, הסטוריז, הרכבים, המוצרים, ההודעות והתמונות שהעלית. אפשר גם למחוק בנפרד כל פוסט, תגובה, נושא בפורום או סטורי.",
            "לכל שאלה או בקשה בנושא פרטיות אפשר לכתוב אל [support@motorclub.co.il](mailto:support@motorclub.co.il). הפנייה מגיעה לתיבת הדוא\"ל של הנהלת האתר ב־Gmail, ועותק שלה נשמר אצלנו 60 יום.",
            "אם לדעתך לא טיפלנו כראוי בבקשה שלך, אפשר לפנות לרשות להגנת הפרטיות.",
          ],
        },
        {
          title: "עדכונים למדיניות",
          paragraphs: [
            "ייתכן שנעדכן מדיניות זו מעת לעת. תאריך העדכון האחרון מופיע בראש העמוד.",
            "המדיניות מתפרסמת בעברית, באנגלית ובערבית. במקרה של סתירה בין הנוסחים, הנוסח העברי קובע.",
          ],
        },
      ],
    },
    terms: {
      lastUpdated: "30 בדצמבר 2026",
      intro:
        "ברוכים הבאים ל־MotorClub IL, שמופעלת על ידי הנהלת MotorClub (\"הנהלת האתר\", \"אנחנו\"). השימוש באתר ובאפליקציה כפוף לתנאים אלה ול[מדיניות הפרטיות](/privacy-policy). אם אינך מסכים/ה, אל תשתמש/י בשירות.",
      sections: [
        {
          title: "כשירות לשימוש",
          paragraphs: [
            "השירות מיועד למשתמשים בני 13 ומעלה. משתמש/ת מתחת לגיל 18 מצהיר/ה שהוריו או האפוטרופוס שלו מסכימים לשימוש בשירות.",
            "עליך לספק פרטים נכונים בעת ההרשמה ולשמור על סודיות פרטי ההתחברות.",
          ],
        },
        {
          id: "community-rules",
          title: "כללי הקהילה",
          paragraphs: [
            "אין לפרסם תוכן מיני, אלימות גרפית או סמלי שנאה.",
            "אין סובלנות לתוכן פוגעני או למשתמשים פוגעניים. אפשר לדווח על פוסט, סטורי, תגובה, הודעה, נושא בפורום, ביקורת או כלי, ולחסום כל משתמש. חסימה של משתמש מעבירה דיווח עליו גם לצוות. נטפל בכל דיווח תוך 24 שעות: תוכן שמפר את הכללים יוסר, ומי שפרסם אותו יורחק מהשירות, באופן זמני או לצמיתות.",
            "פרסום תכנים ושיתופם באתר ובאפליקציה, ככל שיהיו, נתונים לשיקול דעתה הבלעדי של הנהלת האתר.",
            "כל משתמש/ת אחראי/ת לשימוש שלו/ה באתר ובאפליקציה. במידה המרבית המותרת לפי דין, הנהלת האתר אינה אחראית לנזק שנגרם משימוש לא הגון של משתמשים אחרים.",
            "חלק מהחשבונות בקהילה מופעלים על ידי הנהלת MotorClub, ומפרסמים פוסטים, תגובות ולייקים כדי להעשיר את הקהילה.",
          ],
        },
        {
          title: "התנהגות משתמשים",
          paragraphs: [
            "אסור לפרסם תוכן בלתי חוקי, מטעה, פוגעני, מאיים, או המפר זכויות צד שלישי.",
            "אסור להטריד משתמשים, לבצע ספאם, או לנסות לפרוץ את המערכת.",
            "אנו רשאים להסיר תוכן או לחסום חשבונות שמפרים תנאים אלה.",
          ],
        },
        {
          title: "תוכן משתמשים",
          paragraphs: [
            "בפרסום תוכן, אתה מעניק לנו רשות לא בלעדית וללא תמורה להציג, לאחסן, להפיץ ולהתאים את התוכן (למשל להקטין תמונה) במסגרת השירות ולקידומו. הרשות מסתיימת כשהתוכן נמחק, למעט עותקים ששותפו לפני כן ועותקי גיבוי לזמן מוגבל.",
            "אתה אחראי/ת לכל תוכן שאתה מפרסם, כולל תמונות וטקסט, ומצהיר/ה שיש לך זכות לפרסם אותו.",
          ],
        },
        {
          title: "קנייה ומכירה",
          paragraphs: [
            "בחנות מתפרסמות מודעות של חברים ושל עסקים. הקנייה, התשלום והמסירה נעשים ישירות בין הקונה למוכר, מחוץ לאפליקציה. הנהלת האתר אינה צד לעסקה, אינה בודקת את המוצרים או את המוכרים, ואינה אחראית למוצר, למחירו או לקיום העסקה.",
            "לפני תשלום כדאי לבדוק את המוצר ואת המוכר. ברכב משומש מומלץ לבדוק את הרכב במכון בדיקה ולוודא את פרטי הרישום.",
            "אסור לפרסם מוצר שמכירתו אסורה לפי דין, מוצר גנוב או מודעה מטעה.",
          ],
        },
        {
          title: "דרכון הרכב ותזכורות",
          paragraphs: [
            "המידע בדרכון הרכב, כולל תוקף הרישיון, מועד הטסט וריקולים, מגיע ממאגרי המידע הציבוריים של משרד התחבורה ומוצג כפי שהוא. הוא עשוי להיות חלקי, שגוי או לא מעודכן.",
            "התזכורות הן שירות עזר. האחריות לחדש רישיון, לבצע טסט ולחדש ביטוח במועד היא של בעל הרכב, והנהלת האתר אינה אחראית לנזק שנגרם מתזכורת שלא נשלחה, שאיחרה או שהייתה שגויה.",
          ],
        },
        {
          title: "קניין רוחני",
          paragraphs: [
            "הלוגו, העיצוב והקוד של MotorClub IL שייכים לבעלי הפלטפורמה.",
            "אין להעתיק, לשכפל או לעשות שימוש מסחרי בתוכן הפלטפורמה ללא אישור.",
          ],
        },
        {
          title: "הגבלת אחריות",
          paragraphs: [
            "השירות ניתן \"כפי שהוא\" (AS IS). איננו מתחייבים לזמינות רציפה או לתוכן שמפרסמים משתמשים.",
            "MotorClub IL לא תישא באחריות לנזקים ישירים או עקיפים הנובעים מהשימוש בשירות, בכפוף לדין.",
          ],
        },
        {
          title: "סיום שימוש",
          paragraphs: [
            "באפשרותך להפסיק את השימוש בכל עת ולמחוק את החשבון [בהגדרות](/settings?tab=account). הנהלת האתר רשאית להשעות או למחוק חשבון לפי שיקול דעתה, בין היתר במקרה של הפרת תנאים אלה.",
          ],
        },
        {
          id: "business-terms",
          title: "תנאים לעסקים",
          paragraphs: [
            "פרטי העסק שנמסרו בבקשת השדרוג ובהגדרות העסק נכונים, ומי שמגיש/ה אותם מורשה לפעול בשם העסק.",
            "האחריות למוצרים ולשירותים שהעסק מציע, למחיריהם, לאיכותם ולעמידה בדין, כולל דיני הגנת הצרכן, היא של העסק בלבד. הנהלת האתר אינה צד לעסקה בין העסק ללקוחותיו.",
            "פרטי העסק, המוצרים, השירותים והביקורות מוצגים לכל משתמשי האתר.",
            "הנהלת האתר רשאית לבדוק בקשה לפרופיל עסקי, לאשר או לדחות אותה, ולהסיר פרופיל עסקי, מוצר או שירות, בכל שלב שהוא לפי שיקול דעתה.",
            "פתיחת פרופיל עסקי וניהולו אינם כרוכים כיום בתשלום. הנהלת האתר רשאית לקבוע בעתיד דמי שימוש סמליים לפרופיל עסקי. על כך תימסר הודעה מראש לבעלי הפרופילים העסקיים, לפחות 30 יום לפני תחילת החיוב, ולא ייגבה תשלום בלי הסכמה מפורשת של העסק. עסק שלא יסכים לתשלום יוכל לסגור את הפרופיל העסקי בלי כל חיוב.",
            "הנהלת האתר רשאית לשנות את התנאים לעסקים בכל שלב. הנוסח העדכני מוצג תמיד בעמוד זה, והמשך השימוש בפרופיל העסקי אחרי השינוי מהווה הסכמה לנוסח המעודכן.",
          ],
        },
        {
          title: "עדכונים לתנאי השימוש",
          paragraphs: [
            "הנהלת האתר רשאית לעדכן את תנאי השימוש, ומעדכנת אותם מעת לעת. אפשר לצפות בנוסח העדכני בכל עת בעמוד זה, ותאריך העדכון האחרון מופיע בראשו.",
            "התנאים מתפרסמים בעברית, באנגלית ובערבית. במקרה של סתירה בין הנוסחים, הנוסח העברי קובע.",
          ],
        },
        {
          title: "דין וסמכות שיפוט",
          paragraphs: [
            "על תנאים אלה יחולו דיני מדינת ישראל. סמכות השיפוט הבלעדית — בתי המשפט המוסמכים בישראל.",
            "לשאלות: [support@motorclub.co.il](mailto:support@motorclub.co.il)",
          ],
        },
      ],
    },
  },
  en: {
    privacy: {
      lastUpdated: "December 23, 2026",
      intro:
        "MotorClub IL (\"the App\", \"the service\") is operated by MotorClub management (\"we\"), which is responsible for the service's database. This policy explains what data we collect, how we use it, where it is stored, and your rights. For any request: [support@motorclub.co.il](mailto:support@motorclub.co.il).",
      sections: [
        {
          title: "Information we collect",
          paragraphs: [
            "Account details: name, username, email, password (stored securely via Amazon Cognito).",
            "If you sign in with Google or Apple, they give us your name, your email address and a permanent identifier of your account with them. We do not receive your password there. If you choose to hide your email with Apple, we receive only a relay address that Apple created, and messages to it reach you through Apple.",
            "Content you publish: posts, photos, stories, messages, comments, location (if provided), and garage vehicle details.",
            "Usage data: technical logs, device type, and in-app activity for security, support, and product improvement.",
            "On a business's page, opening the page and tapping call, WhatsApp, directions or share are recorded. The business sees only how many times each happened, not who did it.",
            "You are not required by law to give us any information. Without a name, username and email address an account cannot be opened; anything else you provide is your choice.",
          ],
        },
        {
          title: "How we use information",
          paragraphs: [
            "To operate your account and display community content.",
            "To send system emails (verification, password reset) from accounts@motorclub.co.il.",
            "To maintain security, prevent abuse, and troubleshoot issues.",
            "Uploaded photos are checked automatically by AWS's Amazon Rekognition to block explicit sexual content, graphic violence, and hate symbols. Until the check finishes, the photo is stored privately and is not visible to others. When you ask for another review, a staff member sees the photo.",
            "Videos are published right away and reviewed by staff afterwards. Any member can report content, and the moderation team can remove a video or post that breaks the rules.",
            "Comments, private and group messages, forum topics and replies, and reviews can be reported too. When a message is reported, staff see that message, who wrote it and who reported it, and not the rest of the conversation. Staff can delete reported content.",
            "To improve user experience and develop new features.",
          ],
        },
        {
          title: "Vehicle passport",
          paragraphs: [
            "If you choose to keep a vehicle's licence plate, it is stored encrypted and only you can see it. We use it to look up, in the Ministry of Transport's public registries (data.gov.il), the vehicle licence's expiry, the last test date and any open recall: when you add it, and then once a month. The plate is sent only to search those registries. You can remove it at any time on the vehicle's page, and it is deleted with the vehicle and with your account.",
            "Insurance dates and documents you add to the passport (vehicle licence, policy, receipts) are private: only you can see and open them. They are not scanned automatically, not shown to others, and are deleted with the vehicle or your account.",
            "Reminders for the test, insurance and recalls arrive in the app and by email, at most one email a week. You can turn the emails off in settings or through the link in every email.",
          ],
        },
        {
          title: "Phone notifications",
          paragraphs: [
            "In the MotorClub iPhone app you can receive notifications on your phone, only after you allow them. For this we keep the identifier Apple gives the app on your phone (device token) and link it to your account. It does not identify you outside MotorClub.",
            "Notifications are sent through Apple's notification service (Apple Push Notification service). Apple receives the identifier and the text shown on the lock screen: who and what, for example \"Dani commented on your post\", and for vehicle reminders also the vehicle's name and the date. The content of private messages, comments and posts is not sent in a notification.",
            "In Settings › Preferences you can choose which notifications you get, and in the iPhone's settings you can turn them all off. When you sign out of the app on the phone, the identifier is removed from your account. It is also removed when the account is deleted, and when Apple reports that the app was removed from the phone.",
          ],
        },
        {
          title: "Sharing with third parties",
          paragraphs: [
            "We use cloud infrastructure (AWS, Neon) for storage, authentication, photo checks, and delivery, and Resend to send email.",
            "Cloudflare Turnstile runs at sign-up and sign-in to tell people from automated software. For this, Cloudflare receives the IP address and technical details about the browser.",
            "Signing in with Google or Apple goes through them, and they know you signed in to MotorClub. The site's font loads from Google, and a business's map loads from Google only when you choose to show it.",
            "We do not sell your personal information.",
            "We may disclose information when required by law or to protect our users and rights.",
          ],
        },
        {
          title: "Where data is kept and for how long",
          paragraphs: [
            "Data is stored on Amazon Web Services and Neon servers in Frankfurt, Germany (in the European Union). Resend, Cloudflare, Google and Apple may process the data they receive in other countries too, including the United States. By using the service you agree to your data being transferred outside Israel for this purpose.",
            "Account details and content are kept for as long as the account exists. When the account is deleted they are removed from our live systems, and database backups roll over and are deleted within a limited time.",
            "Server logs are kept for up to 30 days, and a copy of a message to support@motorclub.co.il is kept for 60 days.",
          ],
        },
        {
          title: "Storage and security",
          paragraphs: [
            "Data is stored on secured servers. We apply reasonable safeguards, but no online service is 100% secure.",
            "Content you publish may remain visible to other users according to profile and platform settings.",
          ],
        },
        {
          title: "Minors",
          paragraphs: [
            "The service is meant for people aged 13 and over. We do not knowingly collect information about children under 13, and if we learn that such an account was opened, we will delete it.",
          ],
        },
        {
          title: "Cookies and local storage",
          paragraphs: [
            "The app may store login tokens and local preferences (localStorage/sessionStorage) to keep you signed in.",
          ],
        },
        {
          title: "Your rights",
          paragraphs: [
            "Under Israel's Protection of Privacy Law, 5741-1981, you may review the information about you and ask us to correct or delete it.",
            "You can delete your account at any time in Settings, under Security. This deletes your profile, posts, comments, stories, vehicles, products, messages, and the photos you uploaded. You can also delete any single post, comment, forum topic, or story.",
            "For any privacy question or request, write to [support@motorclub.co.il](mailto:support@motorclub.co.il). Your message reaches the site management's Gmail mailbox, and we keep a copy of it for 60 days.",
            "If you believe we did not handle your request properly, you may contact Israel's Privacy Protection Authority.",
          ],
        },
        {
          title: "Policy updates",
          paragraphs: [
            "We may update this policy from time to time. The latest revision date appears at the top of this page.",
            "This policy is published in Hebrew, English and Arabic. If the versions differ, the Hebrew version governs.",
          ],
        },
      ],
    },
    terms: {
      lastUpdated: "December 30, 2026",
      intro:
        "Welcome to MotorClub IL, operated by MotorClub management (\"the site's management\", \"we\"). Your use of the site and the app is subject to these terms and to the [privacy policy](/privacy-policy). If you do not agree, do not use the service.",
      sections: [
        {
          title: "Eligibility",
          paragraphs: [
            "You must be at least 13 years old to use the service. If you are under 18, you confirm that your parent or guardian agrees to your use of the service.",
            "You must provide accurate registration details and keep your credentials secure.",
          ],
        },
        {
          id: "community-rules",
          title: "Community rules",
          paragraphs: [
            "Do not publish sexual content, graphic violence, or hate symbols.",
            "There is no tolerance for objectionable content or abusive users. You can report a post, story, comment, message, forum topic, review or vehicle, and block any user. Blocking a user also reports them to our team. We act on every report within 24 hours: content that breaks the rules is removed, and whoever posted it is removed from the service, temporarily or permanently.",
            "Publishing and sharing any content on the site and in the app is at the sole discretion of the site's management.",
            "Each user is responsible for their own use of the site and the app. To the fullest extent permitted by law, the site's management is not liable for harm caused by improper use by other users.",
            "Some accounts in the community are operated by MotorClub management, and publish posts, comments and likes to enrich the community.",
          ],
        },
        {
          title: "User conduct",
          paragraphs: [
            "Do not post illegal, misleading, abusive, threatening, or infringing content.",
            "Do not harass users, spam, or attempt to compromise the platform.",
            "We may remove content or suspend accounts that violate these terms.",
          ],
        },
        {
          title: "User content",
          paragraphs: [
            "By posting content, you grant us a non-exclusive, royalty-free permission to display, host, distribute and adapt it (for example, resize a photo) within the service and to promote the service. The permission ends when the content is deleted, except for copies shared before then and backups kept for a limited time.",
            "You are responsible for all content you publish, including images and text, and confirm that you have the right to publish it.",
          ],
        },
        {
          title: "Buying and selling",
          paragraphs: [
            "The shop shows listings from members and from businesses. Buying, payment and delivery are arranged directly between the buyer and the seller, outside the app. The site's management is not a party to the transaction, does not check the products or the sellers, and is not responsible for the product, its price or the completion of the deal.",
            "Check the product and the seller before you pay. For a used vehicle, we recommend an inspection at a testing station and checking its registration details.",
            "Do not list a product whose sale is prohibited by law, a stolen product, or a misleading listing.",
          ],
        },
        {
          title: "Vehicle passport and reminders",
          paragraphs: [
            "The information in the vehicle passport, including the licence's expiry, the test date and recalls, comes from the Ministry of Transport's public registries and is shown as is. It may be incomplete, wrong or out of date.",
            "Reminders are a convenience. Renewing the licence, passing the test and renewing insurance on time is the vehicle owner's responsibility, and the site's management is not liable for harm caused by a reminder that was not sent, was late or was wrong.",
          ],
        },
        {
          title: "Intellectual property",
          paragraphs: [
            "MotorClub IL branding, design, and code belong to the platform owners.",
            "Do not copy or commercially reuse platform assets without permission.",
          ],
        },
        {
          title: "Disclaimer",
          paragraphs: [
            "The service is provided \"as is\". We do not guarantee uninterrupted availability or user-generated content accuracy.",
            "MotorClub IL is not liable for direct or indirect damages arising from use of the service, to the extent permitted by law.",
          ],
        },
        {
          title: "Termination",
          paragraphs: [
            "You may stop using the service at any time and delete your account [in Settings](/settings?tab=account). The site's management may suspend or delete an account at its discretion, including when these terms are broken.",
          ],
        },
        {
          id: "business-terms",
          title: "Terms for businesses",
          paragraphs: [
            "The business details given in the upgrade request and in the business settings are accurate, and whoever submits them is authorized to act on behalf of the business.",
            "The business alone is responsible for the products and services it offers, their prices and quality, and compliance with the law, including consumer protection law. The site's management is not a party to any transaction between the business and its customers.",
            "The business details, products, services and reviews are shown to all users of the site.",
            "The site's management may review a business profile request, approve or reject it, and remove a business profile, product or service at any stage, at its discretion.",
            "Opening and running a business profile is currently free of charge. The site's management may introduce a nominal fee for business profiles in the future. Business profile owners will be notified at least 30 days before any charge begins, and no payment will be collected without the business's explicit consent. A business that does not agree to the fee may close its business profile at no charge.",
            "The site's management may change these terms for businesses at any stage. The current version is always shown on this page, and continuing to use the business profile after a change constitutes acceptance of the updated version.",
          ],
        },
        {
          title: "Changes to these terms",
          paragraphs: [
            "The site's management may update these terms, and does so from time to time. The current version can be viewed at any time on this page, and the date of the latest update appears at the top.",
            "These terms are published in Hebrew, English and Arabic. If the versions differ, the Hebrew version governs.",
          ],
        },
        {
          title: "Governing law",
          paragraphs: [
            "These terms are governed by the laws of the State of Israel. Exclusive jurisdiction: competent courts in Israel.",
            "Questions: [support@motorclub.co.il](mailto:support@motorclub.co.il)",
          ],
        },
      ],
    },
  },
  ar: {
    privacy: {
      lastUpdated: "23 ديسمبر 2026",
      intro:
        "تُدير MotorClub IL (\"التطبيق\"، \"الخدمة\") إدارةُ MotorClub (\"نحن\")، وهي المسؤولة عن قاعدة بيانات الخدمة. توضّح هذه السياسة البيانات التي نجمعها، وكيف نستخدمها، وأين تُحفظ، وما هي حقوقك. لأي طلب: [support@motorclub.co.il](mailto:support@motorclub.co.il).",
      sections: [
        {
          title: "المعلومات التي نجمعها",
          paragraphs: [
            "بيانات الحساب: الاسم، اسم المستخدم، عنوان البريد الإلكتروني، كلمة المرور (تُحفظ بشكل مشفّر عبر Amazon Cognito).",
            "إذا سجّلت الدخول عبر Google أو Apple، فإننا نتلقى منهما الاسم وعنوان البريد الإلكتروني ومعرّفاً ثابتاً لحسابك لديهما. لا نتلقى كلمة المرور الخاصة بك هناك. إذا اخترت إخفاء بريدك الإلكتروني في Apple، فإننا نتلقى فقط عنواناً بديلاً أنشأته Apple، وتصلك الرسائل المرسلة إليه عبر Apple.",
            "المحتوى الذي تنشره: المنشورات، الصور، القصص، الرسائل، التعليقات، الموقع (إذا أدخلته)، وتفاصيل المركبات في الكراج.",
            "بيانات الاستخدام: سجلات تقنية، نوع الجهاز، والنشاط في التطبيق لأغراض الأمان والدعم وتحسين الخدمة.",
            "في صفحة العمل التجاري يُسجَّل الدخول إلى الصفحة والضغط على الاتصال أو WhatsApp أو الملاحة أو المشاركة. يرى العمل التجاري عدد هذه الإجراءات فقط، ولا يرى من قام بها.",
            "لست ملزَماً قانوناً بتزويدنا بأي معلومات. من دون الاسم واسم المستخدم وعنوان البريد الإلكتروني لا يمكن فتح حساب، وأي تفاصيل أخرى تقدّمها حسب اختيارك.",
          ],
        },
        {
          title: "كيف نستخدم المعلومات",
          paragraphs: [
            "لتشغيل حسابك وعرض المحتوى في المجتمع.",
            "لإرسال رسائل النظام (تأكيد الحساب، إعادة تعيين كلمة المرور) من العنوان accounts@motorclub.co.il.",
            "للحفاظ على الأمان ومنع إساءة الاستخدام ومعالجة الأعطال.",
            "تُفحص الصور التي تُرفع إلى التطبيق تلقائياً بواسطة خدمة Amazon Rekognition من AWS، لحجب المحتوى الجنسي الصريح والعنف الصادم ورموز الكراهية. إلى أن ينتهي الفحص، تُحفظ الصورة في مكان خاص ولا تكون مرئية للآخرين. عند طلب مراجعة إضافية، يرى أحد أعضاء الفريق الصورة.",
            "تُنشر مقاطع الفيديو فوراً، ويراجعها الفريق يدوياً بعد النشر. يمكن لأي عضو الإبلاغ عن محتوى، ويمكن لفريق الإشراف إزالة فيديو أو منشور يخالف القواعد.",
            "يمكن أيضاً الإبلاغ عن تعليق، أو رسالة خاصة أو في مجموعة، أو موضوع أو رد في منتدى، أو تقييم. عند الإبلاغ عن رسالة، يرى الفريق الرسالة التي أُبلغ عنها، ومن كتبها ومن أبلغ عنها، ولا يرى بقية المحادثة. يمكن للفريق حذف المحتوى الذي أُبلغ عنه.",
            "لتحسين تجربة المستخدم وتطوير ميزات جديدة.",
          ],
        },
        {
          title: "جواز المركبة",
          paragraphs: [
            "إذا اخترت حفظ رقم لوحة مركبة، فإنه يُحفظ مشفّراً ولا يراه أحد غيرك. نستخدمه للتحقق في قواعد البيانات العامة لوزارة المواصلات (data.gov.il) من صلاحية رخصة المركبة، وتاريخ الفحص السنوي الأخير، ووجود استدعاء مفتوح، عند الإضافة ثم مرة كل شهر. يُرسل الرقم فقط للبحث في قواعد البيانات هذه. يمكنك إزالته في أي وقت من صفحة المركبة، ويُحذف مع المركبة ومع الحساب.",
            "مواعيد التأمين والمستندات التي أضفتها إلى الجواز (رخصة المركبة، البوليصة، الإيصالات) خاصة: أنت وحدك يمكنك رؤيتها وفتحها. لا تُفحص تلقائياً، ولا تُعرض للآخرين، وتُحذف مع المركبة أو مع الحساب.",
            "تُرسل التذكيرات بالفحص السنوي والتأمين والاستدعاءات في التطبيق وبالبريد الإلكتروني، برسالة بريد إلكتروني واحدة في الأسبوع على الأكثر. يمكنك إيقاف رسائل البريد الإلكتروني من الإعدادات أو عبر الرابط الموجود في كل رسالة.",
          ],
        },
        {
          title: "الإشعارات على الهاتف",
          paragraphs: [
            "في تطبيق MotorClub للآيفون يمكنك تلقي إشعارات على هاتفك، فقط بعد أن توافق عليها. لهذا الغرض نحفظ المعرّف الذي تمنحه Apple للتطبيق على هاتفك (device token) ونربطه بحسابك. هذا المعرّف لا يحدّد هويتك خارج MotorClub.",
            "تُرسل الإشعارات عبر خدمة الإشعارات من Apple (Apple Push Notification service). تتلقى Apple المعرّف والنص الذي يظهر على شاشة القفل: من وماذا، مثلاً «علّق داني على منشورك»، وفي تذكيرات المركبة أيضاً اسم المركبة والموعد. لا يُرسل محتوى الرسائل الخاصة والتعليقات والمنشورات في الإشعار.",
            "في الإعدادات › التفضيلات يمكنك اختيار الإشعارات التي تريد تلقيها، ومن إعدادات الآيفون يمكنك إيقافها كلها. عند تسجيل الخروج من التطبيق على الهاتف، يُحذف المعرّف من الحساب. ويُحذف أيضاً عند حذف الحساب، وعندما تُبلغ Apple بأن التطبيق أُزيل من الهاتف.",
          ],
        },
        {
          title: "مشاركة المعلومات مع أطراف ثالثة",
          paragraphs: [
            "نستخدم بنى تحتية سحابية (AWS، Neon) للتخزين والمصادقة وفحص الصور وتقديم الخدمة، و Resend لإرسال رسائل البريد الإلكتروني.",
            "عند التسجيل وتسجيل الدخول تعمل خدمة Cloudflare Turnstile، التي تميّز بين الإنسان والبرامج الآلية. لهذا الغرض تتلقى Cloudflare عنوان IP وبيانات تقنية عن المتصفح.",
            "يمر تسجيل الدخول عبر Google أو Apple من خلالهما، وتعرفان أنك سجّلت الدخول إلى MotorClub. يُحمَّل خط الموقع من Google، وتُحمَّل خريطة العمل التجاري من Google فقط عند الضغط لعرضها.",
            "لن نبيع معلوماتك الشخصية لأطراف ثالثة.",
            "قد نكشف معلومات إذا طُلب منا ذلك بموجب القانون أو أمر محكمة، أو لحماية حقوقنا وحقوق مستخدمينا.",
          ],
        },
        {
          title: "أين تُحفظ المعلومات ولأي مدة",
          paragraphs: [
            "تُحفظ المعلومات على خوادم Amazon Web Services و Neon في فرانكفورت، ألمانيا (في الاتحاد الأوروبي). قد تعالج Resend و Cloudflare و Google و Apple المعلومات التي تتلقاها في دول أخرى أيضاً، بما فيها الولايات المتحدة. باستخدامك للخدمة فإنك توافق على نقل المعلومات إلى خارج إسرائيل لهذا الغرض.",
            "تُحفظ بيانات الحساب والمحتوى ما دام الحساب موجوداً. عند حذف الحساب تُحذف من الأنظمة الفعّالة، وتُستبدل النسخ الاحتياطية لقاعدة البيانات وتُحذف خلال مدة محدودة.",
            "تُحفظ سجلات الخادم حتى 30 يوماً، وتُحفظ نسخة من الرسالة المرسلة إلى support@motorclub.co.il لمدة 60 يوماً.",
          ],
        },
        {
          title: "التخزين والأمان",
          paragraphs: [
            "تُخزَّن البيانات على خوادم آمنة. نتخذ إجراءات حماية معقولة، لكن لا يوجد أمان مطلق على الإنترنت.",
            "قد يبقى المحتوى الذي نشرته في المجتمع مرئياً للمستخدمين الآخرين وفقاً لإعدادات الملف الشخصي والمنصة.",
          ],
        },
        {
          title: "القاصرون",
          paragraphs: [
            "الخدمة مخصّصة لمن هم في سن 13 عاماً فما فوق. لا نجمع عن علم معلومات عن أطفال دون سن 13، وإذا تبيّن لنا أنه فُتح حساب كهذا، فسنحذفه.",
          ],
        },
        {
          title: "ملفات تعريف الارتباط والتخزين المحلي",
          paragraphs: [
            "قد يحفظ التطبيق رمز تسجيل الدخول ومعلومات محلية (localStorage/sessionStorage) للحفاظ على حالة تسجيل الدخول والتفضيلات.",
          ],
        },
        {
          title: "حقوقك",
          paragraphs: [
            "وفقاً لقانون حماية الخصوصية الإسرائيلي لسنة 1981، يمكنك الاطلاع على المعلومات المتعلقة بك وطلب تصحيحها أو حذفها.",
            "يمكنك حذف الحساب في أي وقت من الإعدادات، في تبويب الأمان. يشمل الحذف الملف الشخصي والمنشورات والتعليقات والقصص والمركبات والمنتجات والرسائل والصور التي رفعتها. يمكنك أيضاً حذف أي منشور أو تعليق أو موضوع في المنتدى أو قصة بشكل منفصل.",
            "لأي سؤال أو طلب يتعلق بالخصوصية، يمكنك الكتابة إلى [support@motorclub.co.il](mailto:support@motorclub.co.il). تصل رسالتك إلى صندوق بريد إدارة الموقع في Gmail، ونحتفظ بنسخة منها لمدة 60 يوماً.",
            "إذا رأيت أننا لم نعالج طلبك كما يجب، يمكنك التوجّه إلى سلطة حماية الخصوصية في إسرائيل.",
          ],
        },
        {
          title: "تحديثات السياسة",
          paragraphs: [
            "قد نحدّث هذه السياسة من وقت لآخر. يظهر تاريخ آخر تحديث في أعلى الصفحة.",
            "تُنشر هذه السياسة بالعبرية والإنجليزية والعربية. في حال وجود تعارض بين النصوص، يكون النص العبري هو المعتمد.",
          ],
        },
      ],
    },
    terms: {
      lastUpdated: "30 ديسمبر 2026",
      intro:
        "مرحباً بك في MotorClub IL، التي تديرها إدارة MotorClub (\"إدارة الموقع\"، \"نحن\"). يخضع استخدامك للموقع وللتطبيق لهذه الشروط ول[سياسة الخصوصية](/privacy-policy). إذا كنت لا توافق عليها، فلا تستخدم الخدمة.",
      sections: [
        {
          title: "أهلية الاستخدام",
          paragraphs: [
            "الخدمة مخصّصة للمستخدمين في سن 13 عاماً فما فوق. إذا كان عمرك أقل من 18 عاماً، فإنك تُقرّ بأن والديك أو الوصي عليك يوافقون على استخدامك للخدمة.",
            "عليك تقديم تفاصيل صحيحة عند التسجيل والحفاظ على سرية بيانات تسجيل الدخول.",
          ],
        },
        {
          id: "community-rules",
          title: "قواعد المجتمع",
          paragraphs: [
            "يُمنع نشر محتوى جنسي أو عنف صادم أو رموز كراهية.",
            "لا تساهل مع المحتوى المسيء أو المستخدمين المسيئين. يمكنك الإبلاغ عن منشور أو قصة أو تعليق أو رسالة أو موضوع في المنتدى أو تقييم أو مركبة، وحظر أي مستخدم. حظر مستخدم يُرسل بلاغًا عنه إلى فريقنا أيضًا. نتعامل مع كل بلاغ خلال 24 ساعة: يُزال المحتوى المخالف للقواعد، ويُبعَد من نشره عن الخدمة مؤقتًا أو نهائيًا.",
            "يخضع نشر المحتوى ومشاركته في الموقع والتطبيق، أياً كان، للتقدير الحصري لإدارة الموقع.",
            "كل مستخدم مسؤول عن استخدامه للموقع والتطبيق. إلى أقصى حد يسمح به القانون، لا تتحمل إدارة الموقع المسؤولية عن ضرر ناتج عن استخدام غير لائق من قِبل مستخدمين آخرين.",
            "بعض الحسابات في المجتمع تديرها إدارة MotorClub، وتنشر منشورات وتعليقات وإعجابات لإثراء المجتمع.",
          ],
        },
        {
          title: "سلوك المستخدمين",
          paragraphs: [
            "يُمنع نشر محتوى غير قانوني أو مضلّل أو مسيء أو مهدِّد أو ينتهك حقوق طرف ثالث.",
            "يُمنع إزعاج المستخدمين أو إرسال رسائل مزعجة (سبام) أو محاولة اختراق النظام.",
            "يحق لنا إزالة المحتوى أو حظر الحسابات التي تخالف هذه الشروط.",
          ],
        },
        {
          title: "محتوى المستخدمين",
          paragraphs: [
            "بنشرك للمحتوى، فإنك تمنحنا إذناً غير حصري ومن دون مقابل لعرض المحتوى وتخزينه وتوزيعه وتكييفه (مثلاً تصغير صورة) في إطار الخدمة ولترويجها. ينتهي هذا الإذن عند حذف المحتوى، باستثناء النسخ التي شوركت قبل ذلك والنسخ الاحتياطية لمدة محدودة.",
            "أنت مسؤول عن كل محتوى تنشره، بما في ذلك الصور والنصوص، وتُقرّ بأن لديك الحق في نشره.",
          ],
        },
        {
          title: "البيع والشراء",
          paragraphs: [
            "يعرض المتجر إعلانات من الأعضاء ومن الأعمال التجارية. يتم الشراء والدفع والتسليم مباشرة بين المشتري والبائع، خارج التطبيق. إدارة الموقع ليست طرفاً في الصفقة، ولا تفحص المنتجات أو البائعين، وليست مسؤولة عن المنتج أو سعره أو إتمام الصفقة.",
            "افحص المنتج والبائع قبل الدفع. في المركبة المستعملة، ننصح بفحصها في مركز فحص والتحقق من تفاصيل تسجيلها.",
            "يُمنع نشر منتج يحظر القانون بيعه، أو منتج مسروق، أو إعلان مضلّل.",
          ],
        },
        {
          title: "جواز المركبة والتذكيرات",
          paragraphs: [
            "المعلومات في جواز المركبة، بما في ذلك صلاحية الرخصة وموعد الفحص السنوي والاستدعاءات، مصدرها قواعد البيانات العامة لوزارة المواصلات، وتُعرض كما هي. قد تكون ناقصة أو خاطئة أو غير محدّثة.",
            "التذكيرات خدمة مساعِدة. تجديد الرخصة وإجراء الفحص السنوي وتجديد التأمين في موعدها مسؤولية مالك المركبة، ولا تتحمل إدارة الموقع المسؤولية عن ضرر ناتج عن تذكير لم يُرسل أو تأخّر أو كان خاطئاً.",
          ],
        },
        {
          title: "الملكية الفكرية",
          paragraphs: [
            "الشعار والتصميم والشيفرة البرمجية الخاصة بـ MotorClub IL مملوكة لأصحاب المنصة.",
            "يُمنع نسخ محتوى المنصة أو استنساخه أو استخدامه تجارياً دون إذن.",
          ],
        },
        {
          title: "تحديد المسؤولية",
          paragraphs: [
            "تُقدَّم الخدمة \"كما هي\" (AS IS). لا نضمن التوفر المتواصل ولا دقة المحتوى الذي ينشره المستخدمون.",
            "لن تتحمل MotorClub IL المسؤولية عن الأضرار المباشرة أو غير المباشرة الناتجة عن استخدام الخدمة، وفقاً للقانون.",
          ],
        },
        {
          title: "إنهاء الاستخدام",
          paragraphs: [
            "يمكنك التوقف عن الاستخدام في أي وقت وحذف الحساب [من الإعدادات](/settings?tab=account). يحق لإدارة الموقع تعليق حساب أو حذفه وفق تقديرها، ومن ذلك في حال مخالفة هذه الشروط.",
          ],
        },
        {
          id: "business-terms",
          title: "شروط الأعمال التجارية",
          paragraphs: [
            "تفاصيل العمل التجاري المقدّمة في طلب الترقية وفي إعدادات العمل صحيحة، ومن يقدّمها مخوَّل بالتصرّف باسم العمل التجاري.",
            "المسؤولية عن المنتجات والخدمات التي يقدّمها العمل التجاري، وعن أسعارها وجودتها والتزامها بالقانون، بما في ذلك قوانين حماية المستهلك، تقع على العمل التجاري وحده. إدارة الموقع ليست طرفاً في أي صفقة بين العمل التجاري وزبائنه.",
            "تُعرض تفاصيل العمل التجاري ومنتجاته وخدماته وتقييماته لجميع مستخدمي الموقع.",
            "يحق لإدارة الموقع مراجعة طلب ملف تجاري، والموافقة عليه أو رفضه، وإزالة ملف تجاري أو منتج أو خدمة في أي مرحلة، وفق تقديرها.",
            "فتح الملف التجاري وإدارته مجانيان حالياً. يحق لإدارة الموقع أن تحدّد مستقبلاً رسوم استخدام رمزية للملف التجاري. سيُبلَّغ أصحاب الملفات التجارية بذلك مسبقاً، قبل 30 يوماً على الأقل من بدء الدفع، ولن يُحصَّل أي مبلغ دون موافقة صريحة من العمل التجاري. يمكن للعمل التجاري الذي لا يوافق على الدفع إغلاق ملفه التجاري دون أي تكلفة.",
            "يحق لإدارة الموقع تغيير شروط الأعمال التجارية في أي مرحلة. النص المحدّث يُعرض دائماً في هذه الصفحة، واستمرار استخدام الملف التجاري بعد التغيير يُعدّ موافقة على النص المحدّث.",
          ],
        },
        {
          title: "تحديثات شروط الاستخدام",
          paragraphs: [
            "يحق لإدارة الموقع تحديث شروط الاستخدام، وهي تحدّثها من وقت لآخر. يمكن الاطلاع على النص المحدّث في أي وقت في هذه الصفحة، ويظهر تاريخ آخر تحديث في أعلاها.",
            "تُنشر هذه الشروط بالعبرية والإنجليزية والعربية. في حال وجود تعارض بين النصوص، يكون النص العبري هو المعتمد.",
          ],
        },
        {
          title: "القانون والاختصاص القضائي",
          paragraphs: [
            "تخضع هذه الشروط لقوانين دولة إسرائيل. الاختصاص القضائي الحصري للمحاكم المختصة في إسرائيل.",
            "للأسئلة: [support@motorclub.co.il](mailto:support@motorclub.co.il)",
          ],
        },
      ],
    },
  },
};
