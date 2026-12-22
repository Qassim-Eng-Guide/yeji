# يجي؟

تعطيه سلايدات مادتك وأسئلة السنوات السابقة، ويطلع لك السلايدات اللي تجي منها الأسئلة، وتحت كل سلايد أسئلته.

**جرّبه من الجوال أو الكمبيوتر:** https://qassim-eng-guide.github.io/yeji/

مجاني، بدون حساب، وملفاتك ما تطلع من جهازك: كل شيء يصير داخل المتصفح.

[English](#english)

![ورقة إجابة فيها 427 دائرة، دائرة لكل سلايد، والمظلل منها 65 سلايد جت منها كل الأسئلة](share.png)

## كيف تستخدمه

1. **اختر سلايدات المادة.** PDF أو PowerPoint أو Word، ملف واحد أو عدة ملفات. PDF أفضل لأن صور السلايدات تظهر معه.
2. **أضف أسئلة السنوات السابقة.** ملفات، أو نص تلصقه، أو صور. كل نموذج لحاله.
3. **ذاكر اللي يجي أول.** كل سلايد وتحته أسئلته، مع خيار إخفاء الأجوبة، وملف PDF تحمّله. واللي ما كان متأكد من سلايده يسألك عنه.

موادك تنحفظ في متصفحك، وترجع لها متى ما فتحت الصفحة من نفس الجهاز.

عندك صور جوال للاختبار؟ انسخ النص من الصورة في الآيفون، أو اطلب من أي ذكاء اصطناعي يكتبها (الطلب جاهز داخل الأداة)، والصقها. الأداة تقرأ الصور بنفسها، لكن تفوتها أسئلة.

## جرّبناه على مادة حقيقية

مادة فيها 427 سلايد (ملف 204 ميجابايت) و4 نماذج اختبارات سابقة:

| ماذا قسنا | النتيجة |
|-|-|
| السلايدات اللي جت منها كل الأسئلة الـ 114 | 65 سلايد (15%) |
| أخفينا كل اختبار ورتّب السلايدات من الباقي: أول 160 سلايد فيها جواب | 77 من 89 سؤال (87%) |
| السلايد الصحيح طلع أول واحد للسؤال | 87 من 93 |
| السلايد الصحيح من أول ستة | 91 من 93 |
| قال إنه متأكد من السلايد، وكان صحيح | 68 من 68 |
| السلايد الصحيح أول واحد، والأجوبة غير محددة في النموذج | 76 من 93 |
| قراءة الملف كامل في Chrome على جهاز بنواتين | أقل من دقيقة |

هذي مادة واحدة، ومادتك لها أرقامها. فإذا أضفت نموذجين أو أكثر يعيد الاختبار نفسه على أسئلتك ويقول لك كم يغطي ترتيبك.

**هو ترجيح وليس ضمانًا.** إذا تغيّر الدكتور أو المنهج تغيّرت النتيجة، فإن بقي وقت راجع الباقي.

## كيف يشتغل

- **الأسئلة:** يفهم الترقيم والخيارات والعلامات ومفتاح الإجابات في آخر النموذج (`js/questions.js`)، حتى لو كانت بدون ترقيم.
- **الربط:** يبحث عن كلمات السؤال وجوابه في السلايدات بعد رد الكلمات لأصولها، ويعطي الكلمة النادرة وزنًا أكبر (`js/match.js`). والسؤال اللي ما له سلايد يقول عنه ما لقيته.
- **الترتيب:** يتعلم من نماذجك صفات السلايد اللي يُسأل عنه، مثل التعريف والقائمة والحكم، ومن أي محاضرة يجي أكثر (`js/rank.js`).
- **الملفات الكبيرة:** يقرأ من الملف القطع اللي يحتاجها فقط، ولا يفك الصور إلا وقت عرضها (`js/files.js`).

ما فيه ذكاء اصطناعي خارجي، فما يستهلك اشتراكك ولا يحتاج مفتاح.

## تشغيله عندك

يحتاج [Node](https://nodejs.org) ‏20.16 أو أحدث، وما يحتاج تثبيت أي شيء:

```bash
git clone https://github.com/Qassim-Eng-Guide/yeji
cd yeji
npm start
```

ثم افتح http://localhost:8080. والاختبارات: `npm test`.

| المجلد | ما فيه |
|-|-|
| `index.html` و`js/landing.js` | الصفحة التعريفية |
| `app.html` و`js/app.js` | الأداة |
| `js/` | قراءة الأسئلة، الربط، الترتيب، ورقة الإجابة، ملف المذاكرة |
| `engine/` | قارئ الملفات من [نقي](https://github.com/Qassim-Eng-Guide/naqi) |
| `tests/` | الاختبارات، وتعاد مع كل تعديل على Chrome وFirefox ومحرك Safari |

يشتغل على متصفحات 2023 أو أحدث: جُرّب على Chrome 109 والحديث، وFirefox، وWebKit (محرك Safari).

لقيت خطأ أو عندك فكرة؟ [افتح Issue](https://github.com/Qassim-Eng-Guide/yeji/issues)، ولا ترفق فيه أسئلة اختبار أو ملفات مادتك.

## الحقوق

صنع بواسطة **منصور** [@mansouer_](https://x.com/mansouer_)

© 2026 منصور. الكود برخصة [MIT](LICENSE): استخدمه وعدّل عليه، واترك اسم صاحبه. أعمال الغير المستخدمة ورخصها في [THIRD_PARTY.md](THIRD_PARTY.md).

## English

**Yeji** («يجي؟», "will it be on the exam?") takes the slides of a course and its past exam papers, links every question to the slide that answers it, and gives back the slides worth studying first, each with its questions. It runs in the browser: no account, no server, no AI service, and no file leaves the device. The interface is Arabic; slides and questions may be Arabic or English.

On one real course (427 slides, 204 MB, four past papers), all 114 questions came from 65 slides. With each paper hidden in turn and the slides ranked from the others, the first 160 slides held the answers to 77 of 89 hidden questions. That is one course; with two or more papers the tool repeats this test on yours and shows the figure. It is an estimate, not a promise.

Made by Mansour ([@mansouer_](https://x.com/mansouer_)). MIT licence.
