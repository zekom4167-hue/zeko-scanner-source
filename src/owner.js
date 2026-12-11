// لوحة المالك: الباب بيتفتح بكلمة سر المالك بس.
// المخزّن هنا بصمة الكلمة (PBKDF2-SHA256 150000 مرة مع ملح)، مش الكلمة نفسها.
// الكلمة الحقيقية في خزنة صاحب البرنامج، وعمرها ما بتتحط في الكود العام.
export const OWNER = {
  salt: 'ea0305d43ab869f2a503148f58ba9c43',
  hash: '9cdaa314ee52f555473da6c8300ed415bd5b3c7747f95417c04090ed9d37c448',
  iterations: 150000,
};

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

function toHex(bytes) {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function checkOwnerPass(input) {
  const clean = String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.length < 8) return false;
  try {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(clean), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: hexToBytes(OWNER.salt), iterations: OWNER.iterations, hash: 'SHA-256' },
      key,
      256
    );
    return toHex(new Uint8Array(bits)) === OWNER.hash;
  } catch (e) {
    return false;
  }
}
