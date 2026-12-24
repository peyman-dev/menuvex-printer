# فایل‌های نصب MenuVex Hub

این مخزن دو برنامهٔ دسکتاپ مستقل می‌سازد: نسخهٔ مدرن برای Windows 10/11، Linux و macOS، و نسخهٔ چاپ‌محور Legacy برای Windows 7 SP1. کد PWA در این مخزن نیست و هیچ فایل نصب تا زمان build موفق در Actions آمادهٔ دانلود محسوب نمی‌شود.

مشتری Node.js، Rust، npm یا ابزار build نصب نمی‌کند؛ این‌ها فقط برای توسعه و runnerهای GitHub هستند. نصب driver یا مجوز دسترسی پرینتر، مرحله‌ای جداگانه است.

## Artifacts

| نام Artifact                            | محتوا                                               |
| --------------------------------------- | --------------------------------------------------- |
| `MenuVex-Installer-Windows-x64`         | نصب‌کنندهٔ NSIS نسخهٔ مدرن (`-setup.exe`)           |
| `MenuVex-Installer-Linux-x64`           | بسته‌های `.deb` و `.AppImage`                       |
| `MenuVex-Installer-macOS-Apple-Silicon` | فایل `.dmg` برای macOS نوع ARM64                    |
| `MenuVex-Installer-macOS-Intel`         | فایل `.dmg` برای macOS نوع Intel                    |
| `MenuVex-Hub-Legacy-Windows7`           | نصب‌کننده‌های Windows 7 SP1 (x86 و x64) در workflow جداگانه |

GitHub אורז כל Artifact כ־ZIP; ה־ZIP אינו קוד מקור. חלץ אותו ובחר את קובץ ההתקנה והארכיטקטורה המתאימים. קובצי checksum ו־manifest נכללים ב־Artifacts. קובצי `Build-Lock-*` מיועדים לבדיקת תלויות ואינם מיועדים ללקוחות. ה־Artifacts נשמרים לזמן מוגבל של 14 יום ואינם מתפרסמים אוטומטית באתר או כ־GitHub Release.

## הפעלת workflows והורדת קובץ

ה־workflows כבר נמצאים תחת `.github/workflows/`:

- `Build MenuVex Installers` בונה את הגרסה המודרנית על PR, push ל־`main` או ל־`arena/**`, או בהפעלה ידנית דרך **Actions → Build MenuVex Installers → Run workflow**.
- `MenuVex Hub Legacy (Windows 7) installer` מופעל ידנית דרך **Actions → MenuVex Hub Legacy (Windows 7) installer → Run workflow**, וגם על PR שמשנה קובצי Legacy רלוונטיים.

פתח את ריצת ה־workflow של ה־PR או ה־branch הנוכחי. רק לאחר הצלחה, הורד את ה־Artifact המתאים מחלק **Artifacts** בתחתית דף הריצה. אם workflows או Actions מושבתים בהגדרות המאגר, בעל הרשאות המאגר צריך להפעיל אותם; אין צורך להעתיק template או ליצור workflow נוסף.

## Windows 7 SP1 — Legacy

הגרסה המודרנית אינה נתמכת ב־Windows 7. התקן רק את `MenuVex-Hub-Legacy-1.0.0-windows7-x86-setup.exe` או `...-x64-setup.exe` מתוך ה־Artifact הנפרד. בתוך ה־ZIP יש תיקיות `x86` ו־`x64`, עם `SHA256SUMS.txt`, `manifest.json`, `imports-audit.txt` ורישיונות צד שלישי. את סוג המערכת בודקים ב־`Control Panel → System → System type` (`winver` אינו מציג ארכיטקטורה).

אפשר להשוות SHA-256 אחרי ההורדה, למשל ב־Windows:

```powershell
certutil -hashfile <file> SHA256
```

המתקינים אינם חתומים והם `test-candidate` בלבד. לפני שימוש אמיתי נדרשים בדיקת התקנה/הסרה ושדרוג, בדיקה על אותו מחשב Windows 7, והדפסת בדיקה והזמנה על דגם הפרינטר המיועד. זיהוי תור הדפסה או תגובת פרוטוקול אינם הוכחה שהנייר הודפס.

## מגבלות לפני הפצה

- Windows: קובץ ההתקנה אינו כולל driver ייעודי לכל מדפסת; Windows 7 Legacy משתמש בתורי RAW spooler או בכתובת LAN פרטית שהוזנה ידנית, ללא סריקת subnet אוטומטית.
- macOS: build ללא Developer ID ו־notarization עלול להיחסם ב־Gatekeeper. אין לבקש מהמשתמשים לבטל הגנות מערכת.
- Linux: חבילת deb מתקינה תלות מערכת; USB עשוי לדרוש הגדרת udev על ידי מנהל מערכת.
- הקוד וה־SDK במאגר עצמאיים; ה־PWA, pairing באתר, אירועי הזמנה ונתיב הורדה אינם חלק מהמאגר ואינם נוצרים על ידי קובץ ההתקנה.
- Artifact מוצלח, checksum, build או בדיקת תוכנה אינם תעודת תאימות לחומרה. נדרשים חתימת Windows, חתימה ו־notarization ל־macOS, ומטריצת בדיקות התקנה/driver/הדפסה לפני הפצה ציבורית.
