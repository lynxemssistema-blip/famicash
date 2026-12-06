import { describe, expect, it } from 'vitest';
import {
  buildWhatsAppDirectUrl,
  formatBrPhoneDisplay,
  formatBrPhoneInput,
  isValidBrPhone,
  normalizeBrPhoneE164,
} from '../lib/phone';

describe('Brazilian phone validation & formatting for Evolution API', () => {
  it('normalizes valid 11-digit and 10-digit BR phone numbers including 55 prefix', () => {
    expect(normalizeBrPhoneE164('(31) 99557-4906')).toBe('5531995574906');
    expect(normalizeBrPhoneE164('31995574906')).toBe('5531995574906');
    expect(normalizeBrPhoneE164('+55 31 99557-4906')).toBe('5531995574906');
    expect(normalizeBrPhoneE164('031995574906')).toBe('5531995574906');
    expect(normalizeBrPhoneE164('(11) 3222-4455')).toBe('551132224455');
  });

  it('rejects invalid DDDs, repeated digits, short strings and non-9 11-digit mobiles', () => {
    expect(isValidBrPhone('31995574906')).toBe(true);
    expect(isValidBrPhone('00999999999')).toBe(false);
    expect(isValidBrPhone('10999999999')).toBe(false);
    expect(isValidBrPhone('31999999999')).toBe(false);
    expect(isValidBrPhone('31888887777')).toBe(false); // 11 dígitos sem 9 inicial
    expect(isValidBrPhone('12345')).toBe(false);
    expect(isValidBrPhone('')).toBe(false);
  });

  it('formats input masks and WhatsApp direct URLs cleanly', () => {
    expect(formatBrPhoneInput('31995574906')).toBe('(31) 99557-4906');
    expect(formatBrPhoneDisplay('5531995574906')).toBe('(31) 99557-4906');
    expect(buildWhatsAppDirectUrl('31995574906', 'Oi teste')).toBe(
      'https://wa.me/5531995574906?text=Oi%20teste'
    );
  });
});
