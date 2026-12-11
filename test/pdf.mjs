import fs from 'fs';
import { buildTextPdf } from '../src/pdftext.js';
import { buildDocx } from '../src/docx.js';

const fonts = {
  amiri: {
    regular: fs.readFileSync('/tmp/fonts/Amiri-Regular.ttf'),
    bold: fs.readFileSync('/tmp/fonts/Amiri-Bold.ttf'),
  },
  almarai: {
    regular: fs.readFileSync('/tmp/fonts/Almarai-Regular.ttf'),
    bold: fs.readFileSync('/tmp/fonts/Almarai-Bold.ttf'),
  },
};

const body = `# الفصل الأول: مقدمة في إدارة الأعمال

هذا مستند تجريبي للتأكد أن النص العربي يظهر متصلاً وبالاتجاه الصحيح، مع أرقام مثل 2026 و 15% و 1,250 جنيه.

## لماذا هذا الاختبار مهم

لأن أي برنامج مستندات لا يقرأ العربية بشكل سليم لا قيمة له. نختبر الآن: التشكيل، الاتجاه من اليمين لليسار، الأرقام، الكلمات الإنجليزية مثل PDF و Word، والترقيم.

- العنصر الأول في القائمة
- العنصر الثاني وفيه كلمة English في النص
- العنصر الثالث طويل بعض الشيء حتى نرى كيف ينكسر السطر عند الحافة اليمنى للصفحة بشكل صحيح

> اقتباس: الجودة ليست في كثرة المزايا، بل في أن يعمل الشيء الواحد كما ينبغي.

وهذه فقرة عادية بعد الاقتباس، فيها علامات ترقيم: (قوسان) و«علامات تنصيص» وفاصلة، ثم جملة أخيرة للتأكد من المحاذاة.

---

آخر سطر في المستند.`;

const pdf = await buildTextPdf({
  title: 'تقرير تجريبي — زيكو سكانر',
  body,
  family: 'amiri',
  fontSize: 12,
  pageSize: 'A4',
  footerNote: '',
  fontBytes: fonts.amiri,
});
fs.writeFileSync('/tmp/test-amiri.pdf', pdf);

const pdf2 = await buildTextPdf({
  title: 'تقرير تجريبي — خط حديث',
  body,
  family: 'almarai',
  fontSize: 12,
  fontBytes: fonts.almarai,
});
fs.writeFileSync('/tmp/test-almarai.pdf', pdf2);

const docx = buildDocx({ title: 'تقرير تجريبي', body });
fs.writeFileSync('/tmp/test.docx', docx);

console.log('pdf amiri bytes', pdf.length, 'pdf almarai bytes', pdf2.length, 'docx bytes', docx.length);
