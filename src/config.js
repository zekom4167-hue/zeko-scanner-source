// كل الأرقام والإعدادات القابلة للتغيير في مكان واحد.
// الأولوية: إعدادات المالك على الجهاز، وبعدها config.json (بيتغيّر من غير rebuild)،
// وبعدها القيم الافتراضية اللي هنا. مفيش أي مفتاح سري في الملف ده.

export const DEFAULT_CONFIG = {
  trialDays: 7,
  prices: { monthly: 100, yearly: 1000, lifetime: 1999 },
  payMethod: 'إنستاباي',
  payNumber: '01003381110',
  payName: 'محمد ماجد',
};

const KEY = 'zs_config';

function readLocal() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch (e) {
    return {};
  }
}

export function effectiveConfig() {
  return { ...DEFAULT_CONFIG, ...readLocal() };
}

export function saveConfigLocal(patch) {
  const next = { ...readLocal(), ...patch };
  localStorage.setItem(KEY, JSON.stringify(next));
  return { ...DEFAULT_CONFIG, ...next };
}

// config.json جوه نفس الموقع: تعدّله مرة واحدة وكل الأجهزة تاخده من غير ما نعيد بناء التطبيق.
export async function loadRemoteConfig() {
  try {
    const res = await fetch('config.json', { cache: 'no-store' });
    if (res.ok) {
      const remote = await res.json();
      const merged = { ...readLocal(), ...remote, _remote: true };
      localStorage.setItem(KEY, JSON.stringify(merged));
      return { ...DEFAULT_CONFIG, ...merged };
    }
  } catch (e) {
    /* أوفلاين: بنكمل بالنسخة المحفوظة */
  }
  return effectiveConfig();
}

// سطر الملكية — مكان واحد، بيتغيّر من هنا وبس
export const OWNER_LINE = {
  ar: 'محمد ماجد، مالك ومطور',
  en: 'ENG/ MOHAMED MAGED · OWNER & DEVELOPER',
};
