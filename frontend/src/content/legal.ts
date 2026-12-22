export type LegalSection = {
  id?: string;
  title: string;
  /** Plain text; "[label](href)" becomes a link (an app path, or mailto:). */
  paragraphs: string[];
};

export type LegalDocument = {
  lastUpdated: string;
  intro: string;
  sections: LegalSection[];
};

type LegalContent = {
  privacy: LegalDocument;
  terms: LegalDocument;
};

export const legalContent: Record<"he" | "en", LegalContent> = {
  he: {
    privacy: {
      lastUpdated: "22 בדצמבר 2026",
      intro:
        "MotorClub IL (\"האפליקציה\", \"אנחנו\") מכבדת את פרטיות המשתמשים. מדיניות זו מסבירה אילו נתונים אנו אוספים, כיצד אנו משתמשים בהם, ומהן זכויותיך.",
      sections: [
        {
          title: "איזה מידע אנו אוספים",
          paragraphs: [
            "פרטי חשבון: שם, שם משתמש, כתובת דוא\"ל, סיסמה (נשמרת באופן מוצפן דרך Amazon Cognito).",
            "אם נכנסת עם Google או עם Apple, אנו מקבלים מהן את השם, את כתובת הדוא\"ל ומזהה קבוע של החשבון שלך אצלן. איננו מקבלים את הסיסמה שלך שם. אם בחרת ב־Apple להסתיר את הדוא\"ל, אנו מקבלים רק כתובת חלופית ש־Apple יצרה, והודעות אליה מועברות אליך דרך Apple.",
            "תוכן שאתה מפרסם: פוסטים, תמונות, סטוריז, הודעות, תגובות, מיקום (אם הוזן), ופרטי רכב במוסך.",
            "נתוני שימוש: לוגים טכניים, סוג מכשיר, ופעילות באפליקציה לצורך אבטחה, תמיכה ושיפור השירות.",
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
          title: "אחסון ואבטחה",
          paragraphs: [
            "הנתונים מאוחסנים בשרתים מאובטחים. אנו נוקטים באמצעי הגנה סבירים, אך אין אבטחה מוחלטת ברשת.",
            "תוכן שפרסמת בקהילה עשוי להישאר גלוי למשתמשים אחרים בהתאם להגדרות הפרופיל והפלטפורמה.",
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
            "בכפוף לדין, באפשרותך לבקש גישה, תיקון או מחיקה של המידע האישי שלך.",
            "אפשר למחוק את החשבון בכל עת בהגדרות, בלשונית אבטחה. המחיקה כוללת את הפרופיל, הפוסטים, התגובות, הסטוריז, הרכבים, המוצרים, ההודעות והתמונות שהעלית. אפשר גם למחוק בנפרד כל פוסט, תגובה, נושא בפורום או סטורי.",
            "לכל שאלה או בקשה בנושא פרטיות אפשר לכתוב אל [support@motorclub.co.il](mailto:support@motorclub.co.il). הפנייה מגיעה לתיבת הדוא\"ל של הנהלת האתר ב־Gmail, ועותק שלה נשמר אצלנו 60 יום.",
          ],
        },
        {
          title: "עדכונים למדיניות",
          paragraphs: [
            "ייתכן שנעדכן מדיניות זו מעת לעת. תאריך העדכון האחרון מופיע בראש העמוד.",
          ],
        },
      ],
    },
    terms: {
      lastUpdated: "21 בדצמבר 2026",
      intro:
        "ברוכים הבאים ל-MotorClub IL. השימוש באפליקציה כפוף לתנאים אלה. אם אינך מסכים/ה — אל תשתמש/י בשירות.",
      sections: [
        {
          title: "כשירות לשימוש",
          paragraphs: [
            "השירות מיועד למשתמשים בני 12 ומעלה.",
            "עליך לספק פרטים נכונים בעת ההרשמה ולשמור על סודיות פרטי ההתחברות.",
          ],
        },
        {
          id: "community-rules",
          title: "כללי הקהילה",
          paragraphs: [
            "אין לפרסם תוכן מיני, אלימות גרפית או סמלי שנאה.",
            "פרסום תכנים ושיתופם באתר ובאפליקציה, ככל שיהיו, נתונים לשיקול דעתה הבלעדי של הנהלת האתר.",
            "השימוש באתר ובאפליקציה הוא באחריות המשתמשים בלבד, והנהלת האתר לא תהיה חשופה לתביעה מכל סוג בגין שימוש לא הגון של משתמשים באתר.",
            "הנהלת האתר רשאית להשתמש בתכנים המפורסמים באתר לצרכיו העסקיים של האתר.",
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
            "בפרסום תוכן, אתה מעניק לנו רשות להציג, לאחסן ולהפיץ את התוכן במסגרת השירות.",
            "אתה אחראי/ת לכל תוכן שאתה מפרסם, כולל תמונות וטקסט.",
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
            "באפשרותך להפסיק את השימוש בכל עת ולמחוק את החשבון [בהגדרות](/settings?tab=account). הנהלת האתר רשאית להשעות או למחוק חשבון לפי שיקול דעתה.",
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
      lastUpdated: "December 22, 2026",
      intro:
        "MotorClub IL (\"the App\", \"we\") respects your privacy. This policy explains what data we collect, how we use it, and your rights.",
      sections: [
        {
          title: "Information we collect",
          paragraphs: [
            "Account details: name, username, email, password (stored securely via Amazon Cognito).",
            "If you sign in with Google or Apple, they give us your name, your email address and a permanent identifier of your account with them. We do not receive your password there. If you choose to hide your email with Apple, we receive only a relay address that Apple created, and messages to it reach you through Apple.",
            "Content you publish: posts, photos, stories, messages, comments, location (if provided), and garage vehicle details.",
            "Usage data: technical logs, device type, and in-app activity for security, support, and product improvement.",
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
          title: "Storage and security",
          paragraphs: [
            "Data is stored on secured servers. We apply reasonable safeguards, but no online service is 100% secure.",
            "Content you publish may remain visible to other users according to profile and platform settings.",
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
            "Subject to applicable law, you may request access, correction, or deletion of your personal data.",
            "You can delete your account at any time in Settings, under Security. This deletes your profile, posts, comments, stories, vehicles, products, messages, and the photos you uploaded. You can also delete any single post, comment, forum topic, or story.",
            "For any privacy question or request, write to [support@motorclub.co.il](mailto:support@motorclub.co.il). Your message reaches the site management's Gmail mailbox, and we keep a copy of it for 60 days.",
          ],
        },
        {
          title: "Policy updates",
          paragraphs: [
            "We may update this policy from time to time. The latest revision date appears at the top of this page.",
          ],
        },
      ],
    },
    terms: {
      lastUpdated: "December 21, 2026",
      intro:
        "Welcome to MotorClub IL. By using the app you agree to these terms. If you do not agree, do not use the service.",
      sections: [
        {
          title: "Eligibility",
          paragraphs: [
            "You must be at least 12 years old to use the service.",
            "You must provide accurate registration details and keep your credentials secure.",
          ],
        },
        {
          id: "community-rules",
          title: "Community rules",
          paragraphs: [
            "Do not publish sexual content, graphic violence, or hate symbols.",
            "Publishing and sharing any content on the site and in the app is at the sole discretion of the site's management.",
            "Users use the site and the app at their own responsibility only, and the site's management will not be exposed to any claim of any kind arising from improper use of the site by users.",
            "The site's management may use content published on the site for the site's business purposes.",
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
            "By posting content, you grant us permission to display, host, and distribute it within the service.",
            "You are responsible for all content you publish, including images and text.",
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
            "You may stop using the service at any time and delete your account [in Settings](/settings?tab=account). The site's management may suspend or delete an account at its discretion.",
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
};
