// طبقة الدفع: مكان واحد بس بيتغيّر لما نركّب إنستاباي أو محفظة أو بطاقة.
// القاعدة: مفيش أي مفتاح أو سر هنا. أي مفتاح لازم يفضل على سيرفر، عمره ما يدخل
// جوه التطبيق أو الصفحة العامة، لأن أي حد يقدر يقرا الكود.

export const PLANS = {
  free: {
    id: 'free',
    name: 'مجاني',
    exportsPerDay: 3,
    pagesPerDoc: Infinity,
  },
  pro: {
    id: 'pro',
    name: 'Zeko Scanner Pro',
    prices: { monthly: 49, yearly: 399 },
    currency: 'جنيه',
    exportsPerDay: Infinity,
    pagesPerDoc: Infinity,
  },
};

const providers = new Map();

// provider = { id, label, start({planId, cycle, price}) -> Promise<{ok, url?, message?}> }
export function registerProvider(id, impl) {
  providers.set(id, impl);
}

export function availableProviders() {
  return Array.from(providers.values()).map((p) => ({ id: p.id, label: p.label }));
}

export async function startCheckout({ planId, cycle }) {
  const plan = PLANS[planId];
  if (!plan || !plan.prices) return { ok: false, reason: 'unknown-plan' };
  const provider = providers.get('default');
  if (!provider) return { ok: false, reason: 'no-provider' };
  try {
    return await provider.start({ planId, cycle, price: plan.prices[cycle] });
  } catch (e) {
    return { ok: false, reason: 'provider-error', message: String(e && e.message ? e.message : e) };
  }
}
