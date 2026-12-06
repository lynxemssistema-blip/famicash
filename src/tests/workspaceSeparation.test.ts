import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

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

describe('multi-account & shared group strict data separation', () => {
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

  it('creates isolated extra private accounts and shared groups under the same login without mixing data', async () => {
    const user = await demoService.signInWithPassword('lucas@familia.demo', '');
    const privateAccount = await demoService.createGroup(user.id, 'Minha Empresa', 4000, 'personal');
    const sharedGroup = await demoService.createGroup(user.id, 'Viagem Dezembro', 3000, 'group');

    expect(privateAccount.group.space_kind).toBe('personal');
    expect(sharedGroup.group.space_kind).toBe('group');

    // Use a future isolated month to avoid seeded demo entries
    const period = { year: 2027, month: 5 };
    const txDate = '2027-05-10';

    await demoService.createTransaction(user.id, {
      group_id: null,
      category_id: 'cat-inc-salary',
      type: 'income',
      amount: 1000,
      description: 'Salário Principal',
      transaction_date: txDate,
    });
    await demoService.createTransaction(user.id, {
      group_id: privateAccount.group.id,
      category_id: 'cat-inc-freelance',
      type: 'income',
      amount: 2500,
      description: 'Venda Loja Privada',
      transaction_date: txDate,
    });
    await demoService.createTransaction(user.id, {
      group_id: sharedGroup.group.id,
      category_id: 'cat-exp-leisure',
      type: 'expense',
      amount: 600,
      description: 'Hotel Viagem Grupo',
      transaction_date: txDate,
    });

    const principalTxs = await demoService.getTransactions(user.id, null, period);
    const extraPrivateTxs = await demoService.getTransactions(
      user.id,
      privateAccount.group.id,
      period
    );
    const groupTxs = await demoService.getTransactions(user.id, sharedGroup.group.id, period);

    expect(principalTxs.map((t) => t.description)).toEqual(['Salário Principal']);
    expect(extraPrivateTxs.map((t) => t.description)).toEqual(['Venda Loja Privada']);
    expect(groupTxs.map((t) => t.description)).toEqual(['Hotel Viagem Grupo']);

    // Verify bank accounts & goals also remain completely isolated across spaces
    await demoService.createBankAccount(user.id, {
      group_id: privateAccount.group.id,
      bank_name: 'Inter',
      account_type: 'checking',
      account_number: '99881-0',
      nickname: 'Conta Empresa',
      current_balance: 2500,
    });
    await demoService.createGoal(user.id, {
      group_id: sharedGroup.group.id,
      title: 'Meta Passagens',
      target_amount: 5000,
      deadline: '2027-12-01',
    });

    const principalAccounts = await demoService.getBankAccounts(user.id, null);
    const extraPrivateAccounts = await demoService.getBankAccounts(
      user.id,
      privateAccount.group.id
    );
    const groupAccounts = await demoService.getBankAccounts(user.id, sharedGroup.group.id);

    expect(extraPrivateAccounts.map((a) => a.nickname)).toEqual(['Conta Empresa']);
    expect(principalAccounts.some((a) => a.nickname === 'Conta Empresa')).toBe(false);
    expect(groupAccounts.some((a) => a.nickname === 'Conta Empresa')).toBe(false);

    const extraPrivateGoals = await demoService.getGoals(user.id, privateAccount.group.id);
    const groupGoals = await demoService.getGoals(user.id, sharedGroup.group.id);
    expect(extraPrivateGoals).toHaveLength(0);
    expect(groupGoals.map((g) => g.title)).toContain('Meta Passagens');
  });

  it('prevents another user from joining a private individual account via invite code', async () => {
    const owner = await demoService.signInWithPassword('lucas@familia.demo', '');
    const privateAccount = await demoService.createGroup(owner.id, 'Reserva Secreta', 0, 'personal');

    const otherUser = await demoService.signInWithPassword('maria@familia.demo', '');
    await expect(
      demoService.joinGroupByCode(otherUser.id, privateAccount.group.invite_code)
    ).rejects.toThrow(/Código de convite inválido/i);

    const sharedGroup = await demoService.createGroup(owner.id, 'Churrasco Sabado', 500, 'group');
    const joinedId = await demoService.joinGroupByCode(otherUser.id, sharedGroup.group.invite_code);
    expect(joinedId).toBe(sharedGroup.group.id);
  });

  it('signals alreadyRegistered on duplicate signUp and lets an existing user join a new invited group without mixing spaces', async () => {
    const owner = await demoService.signInWithPassword('lucas@familia.demo', '');
    const newGroup = await demoService.createGroup(owner.id, 'Festa Americana', 1200, 'group');

    const period = { year: 2027, month: 6 };
    await demoService.createTransaction(owner.id, {
      group_id: newGroup.group.id,
      category_id: 'cat-exp-food',
      type: 'expense',
      amount: 180,
      description: 'Bolo Festa Americana',
      transaction_date: '2027-06-15',
    });

    // Already-registered user attempts signup form with their existing e-mail
    const signUpAttempt = await demoService.signUp('maria@familia.demo', 'secret123', 'Maria', '31995574906');
    expect(signUpAttempt.alreadyRegistered).toBe(true);
    expect(signUpAttempt.user).toBeNull();
    expect(signUpAttempt.needsEmailConfirmation).toBe(false);

    // Existing user signs in cleanly and adds the invited group
    const maria = await demoService.signInWithPassword('maria@familia.demo', 'secret123');
    await demoService.createTransaction(maria.id, {
      group_id: null,
      category_id: 'cat-inc-salary',
      type: 'income',
      amount: 4200,
      description: 'Salário Privado Maria',
      transaction_date: '2027-06-15',
    });

    const joinedId = await demoService.joinGroupByCode(maria.id, newGroup.group.invite_code);
    expect(joinedId).toBe(newGroup.group.id);

    const mariaGroups = await demoService.getUserGroups(maria.id);
    expect(mariaGroups.map((g) => g.group.name)).toEqual(
      expect.arrayContaining(['Família Silva', 'Festa Americana'])
    );

    const mariaPrivateTxs = await demoService.getTransactions(maria.id, null, period);
    const mariaFestaTxs = await demoService.getTransactions(maria.id, newGroup.group.id, period);
    expect(mariaPrivateTxs.map((t) => t.description)).toEqual(['Salário Privado Maria']);
    expect(mariaFestaTxs.map((t) => t.description)).toEqual(['Bolo Festa Americana']);
  });

  it('enforces group member limit and allows Super Admin to grant long free/Pro access to users and groups', async () => {
    const lucas = await demoService.signInWithPassword('lucas@familia.demo', '');
    const freeGroup = await demoService.createGroup(lucas.id, 'Grupo Dupla', 500, 'group');
    expect(freeGroup.group.max_members).toBe(2);

    // 2nd member joins fine
    await demoService.joinGroupByCode('demo-user-maria', freeGroup.group.invite_code);

    // 3rd member is blocked by default 2-person cap
    await expect(
      demoService.joinGroupByCode('demo-user-pedro', freeGroup.group.invite_code)
    ).rejects.toThrow(/atingiu o limite de 2 pessoas/i);

    // Super Admin upgrades the group to 5-person package (or courtesy capacity) until 2028
    const updatedGroup = await demoService.updateGroupAccessBySuperAdmin(freeGroup.group.id, {
      plan_tier: 'group_5',
      plan_status: 'active',
      max_members: 5,
      plan_expires_at: '2028-12-31T23:59:59.000Z',
    });
    expect(updatedGroup.plan_tier).toBe('group_5');
    expect(updatedGroup.max_members).toBe(5);
    expect(updatedGroup.plan_expires_at).toBe('2028-12-31T23:59:59.000Z');

    // Now the 3rd member joins smoothly
    const joinedId = await demoService.joinGroupByCode(
      'demo-user-pedro',
      freeGroup.group.invite_code
    );
    expect(joinedId).toBe(freeGroup.group.id);

    // Super Admin grants extended courtesy Pro access to a specific user
    const updatedMaria = await demoService.updateUserAccessBySuperAdmin('demo-user-maria', {
      plan_tier: 'pro',
      plan_status: 'active',
      plan_expires_at: '2028-06-30T23:59:59.000Z',
    });
    expect(updatedMaria.plan_tier).toBe('pro');
    expect(updatedMaria.plan_status).toBe('active');
    expect(updatedMaria.plan_expires_at).toBe('2028-06-30T23:59:59.000Z');
  });
});
