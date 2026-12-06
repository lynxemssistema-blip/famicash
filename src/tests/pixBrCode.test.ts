import { describe, expect, it } from 'vitest';
import {
  computeCrc16Ccitt,
  formatPixKeyDisplay,
  generatePixBrCode,
  isValidPixKey,
  normalizePixKey,
  sanitizePixText,
} from '../lib/pixBrCode';

describe('Banco Central EMVCo Pix BR Code generator', () => {
  it('validates and normalizes all 5 Pix key types', () => {
    expect(isValidPixKey('cpf', '529.982.247-25')).toBe(true);
    expect(normalizePixKey('cpf', '529.982.247-25')).toBe('52998224725');
    expect(isValidPixKey('cnpj', '11.222.333/0001-81')).toBe(true);
    expect(isValidPixKey('phone', '(31) 99557-4906')).toBe(true);
    expect(normalizePixKey('phone', '(31) 99557-4906')).toBe('+5531995574906');
    expect(isValidPixKey('email', 'suporte@lynxems.com.br')).toBe(true);
    expect(isValidPixKey('random', '123e4567-e89b-12d3-a456-426614174000')).toBe(true);
    expect(isValidPixKey('cpf', '11111111111')).toBe(false);
    expect(formatPixKeyDisplay('cpf', '52998224725')).toBe('529.982.247-25');
  });

  it('sanitizes Portuguese accents and appends valid CRC16-CCITT checksum', () => {
    expect(sanitizePixText('João Café — Churrasco!', 25)).toBe('Joao Cafe Churrasco');

    const payload = generatePixBrCode({
      pixKeyType: 'phone',
      pixKey: '31995574906',
      merchantName: 'Lucas Silva (Ávila)',
      merchantCity: 'Belo Horizonte',
      amount: 142.85,
      txid: 'CHURRAS-01',
      description: 'Rateio Churrasco',
    });

    expect(payload).toContain('br.gov.bcb.pix');
    expect(payload).toContain('+5531995574906');
    expect(payload).toContain('5406142.85');
    expect(payload).toContain('5802BR');
    expect(payload.slice(-8, -4)).toBe('6304');

    const bodyForCrc = payload.slice(0, -4);
    const crc = payload.slice(-4);
    expect(computeCrc16Ccitt(bodyForCrc)).toBe(crc);
  });
});
