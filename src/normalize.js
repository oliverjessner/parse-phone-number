/** Controlled digit normalization: ASCII, Arabic-Indic, Extended Arabic-Indic,
 * Devanagari and fullwidth decimal digits. Other scripts are rejected. */
export function normalizeDigits(value) {
  return value.replace(/[\u0660-\u0669\u06f0-\u06f9\u0966-\u096f\uff10-\uff19]/gu, char => {
    const point = char.codePointAt(0);
    const base = point >= 0xff10 ? 0xff10 : point >= 0x0966 ? 0x0966 : point >= 0x06f0 ? 0x06f0 : 0x0660;
    return String(point - base);
  });
}

export function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const item of Object.values(value)) deepFreeze(item);
    Object.freeze(value);
  }
  return value;
}
