import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import htaccessRaw from '../../public/.htaccess?raw';
import asaasCustomerPhp from '../../public/api/asaas-customer.php?raw';
import asaasSubscriptionPhp from '../../public/api/asaas-subscription.php?raw';
import deleteAccountPhp from '../../public/api/delete-account.php?raw';
import parseStatementPhp from '../../public/api/parse-statement.php?raw';
import recoverPasswordPhp from '../../public/api/recover-password.php?raw';
import scanReceiptPhp from '../../public/api/scan-receipt.php?raw';
import { LEGAL_TERMS_VERSION } from '../lib/lgpd';

function ensureWindowStorage() {
  const map = new Map<string, string>();
  const storage = {
    getItem: (key: string) => (map.has(key) ? map.get(key)! : null),
    setItem: (key: string, val: string) => {
      map.set(key, String(val));
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    clear: () => {
      map.clear();
    },
  };
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: storage, setTimeout, clearTimeout },
    configurable: true,
    writable: true,
  });
}

describe('LGPD compliance and security hardening checks', () => {
  let demoService: (typeof import('../services/demoService'))['demoService'];
  let resetDemoData: (typeof import('../services/demoService'))['resetDemoData'];

  beforeAll(async () => {
    ensureWindowStorage();
    const mod = await import('../services/demoService');
    demoService = mod.demoService;
    resetDemoData = mod.resetDemoData;
  });

  beforeEach(() => {
    resetDemoData();
  });

  it('records consent metadata on signUp and exports complete LGPD Art. 18 data isolated per user', async () => {
    const { user: ana } = await demoService.signUp('ana.lgpd@familia.demo', 'secret123', 'Ana LGPD', '31995574906');
    expect(ana).not.toBeNull();
    const anaProfile = await demoService.getProfile(ana!.id);
    expect(anaProfile.terms_version).toBe(LEGAL_TERMS_VERSION);
    expect(Boolean(anaProfile.privacy_accepted_at)).toBe(true);

    const lucas = await demoService.signInWithPassword('lucas@familia.demo', '');
    await demoService.createTransaction(lucas.id, {
      group_id: null,
      category_id: 'cat-inc-salary',
      type: 'income',
      amount: 9999,
      description: 'Segredo Privado Lucas',
      transaction_date: '2027-07-01',
    });

    const maria = await demoService.signInWithPassword('maria@familia.demo', '');
    await demoService.createTransaction(maria.id, {
      group_id: null,
      category_id: 'cat-inc-salary',
      type: 'income',
      amount: 3100,
      description: 'Receita Privada Maria',
      transaction_date: '2027-07-02',
    });

    const exported = await demoService.exportUserPersonalData(maria.id);
    expect(exported.schema_version).toBe('lgpd-art18-v1');
    expect(exported.holder.id).toBe(maria.id);
    expect(exported.holder.email).toBe('maria@familia.demo');
    expect(exported.transactions.some((t) => t.description === 'Receita Privada Maria')).toBe(true);
    expect(exported.transactions.some((t) => t.description === 'Segredo Privado Lucas')).toBe(false);
    expect(exported.transactions.every((t) => t.user_id === maria.id)).toBe(true);
  });

  it('enforces HSTS, CSP, frame protection and PHP credential deny rules in public/.htaccess', () => {
    expect(htaccessRaw).toContain('Strict-Transport-Security');
    expect(htaccessRaw).toContain('Content-Security-Policy');
    expect(htaccessRaw).toContain("worker-src 'self' blob:");
    expect(htaccessRaw).toContain('X-Frame-Options "DENY"');
    expect(htaccessRaw).toContain('X-Content-Type-Options "nosniff"');
    expect(htaccessRaw).toContain('^(config(\\.example)?|asaas-common|evolution-common|whatsapp-ai-common)\\.php$');
  });

  it('hardens AI, Asaas, password recovery and LGPD account deletion PHP endpoints', () => {
    // Gemini API keys must be sent in headers, never query strings
    expect(scanReceiptPhp).not.toContain('?key=');
    expect(scanReceiptPhp).toContain('x-goog-api-key');
    expect(scanReceiptPhp).toContain('userHasActiveProAccess');

    expect(parseStatementPhp).not.toContain('?key=');
    expect(parseStatementPhp).toContain('x-goog-api-key');
    expect(parseStatementPhp).toContain('userHasActiveProAccess');

    // Rate limiting across billing endpoints
    expect(asaasCustomerPhp).toContain('checkFileRateLimit');
    expect(asaasSubscriptionPhp).toContain('checkFileRateLimit');

    // No raw HTTP_HOST reflection in SMTP EHLO and block CR/LF injection
    expect(recoverPasswordPhp).not.toContain("$_SERVER['HTTP_HOST']");
    expect(recoverPasswordPhp).toContain('parse_url');
    expect(recoverPasswordPhp).toContain('[\\r\\n]');

    // Self-service LGPD account deletion enforces password re-auth + EXCLUIR + Super Admin guard
    expect(deleteAccountPhp).toContain("confirmation !== 'EXCLUIR'");
    expect(deleteAccountPhp).toContain('grant_type=password');
    expect(deleteAccountPhp).toContain('is_super_admin');
  });
});
