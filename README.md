# Zeko Scanner — الكود المصدري

تطبيق مسح ضوئي عربي: تصوّر الورقة بالكاميرا، البرنامج يعدّلها ويطلّعها PDF أو Word.

## المجلدات

- `index.html` واجهة التطبيق.
- `styles.css` التنسيق والهوية.
- `app.js` الملف المبني اللي الموقع بيحمّله (اتبنى من src/).
- `src/` الكود الأصلي: app.js (الشاشات والمسح والتصدير)، pdftext.js (PDF عربي بخط حقيقي)، pdfimage.js (تجميع الصفحات)، docx.js (Word)، imaging.js (قص المنظور والست فلاتر)، detect.js (كشف حدود الورقة)، ocr.js (قراءة النص)، store.js (الحفظ على الجهاز)، config.js (الأسعار ورقم التحصيل ومدة التجربة)، owner.js (لوحة المالك)، payments.js (طبقة الدفع).
- `android/` مشروع أندرويد: app/build.gradle، AndroidManifest.xml، ZekoCameraPlugin.java (كاميرا بجافا)، MainActivity.java، res/ (الأيقونات).
- `test/` سكربتات البناء والاختبار.
- `icons/` و`fonts/` أيقونات وخطوط عربية.

## طريقة البناء

```bash
npm install
npx esbuild src/app.js --bundle --format=iife --target=es2019 --outfile=app.js --minify
npx cap sync android
cd android && ./gradlew assembleRelease
```

التوقيع بيقرا المفتاح من متغيرات بيئة: ZEKO_KEYSTORE و ZEKO_STORE_PASS و ZEKO_KEY_ALIAS و ZEKO_KEY_PASS. مفيش أي مفتاح أو كلمة سر في المستودع.

## ملاحظة

ملفات المستخدم بتفضل على جهازه، مفيش سيرفر بيخزّن مستنداته.
