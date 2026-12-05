export const HARD_MIN_WA_DELAY_SECONDS = 60; // piso anti-ban Meta (1 min)
export const MIN_WA_DELAY_SECONDS = 90; // 1,5 min padrão seguro Meta
export const MAX_WA_DELAY_SECONDS = 210; // 3,5 min padrão seguro Meta
export const DEFAULT_DAILY_WA_LIMIT = 60;
export const WA_BATCH_REST_EVERY = 10;

export interface FamiCashCreativeOption {
  id: string;
  title: string;
  path: string;
  summary: string;
}

export const FAMICASH_CREATIVES: FamiCashCreativeOption[] = [
  {
    id: 'hero',
    title: 'App FamiCash no Celular',
    path: '/criativos/01_hero_celular.jpg',
    summary: 'Visão geral de conta pessoal privada + grupos',
  },
  {
    id: 'gratis',
    title: 'Comece Grátis Agora',
    path: '/criativos/13_versao_gratis.jpg',
    summary: 'Destaque direto da Versão Grátis sem cartão',
  },
  {
    id: 'churrasco',
    title: 'Churrasco da Galera',
    path: '/criativos/02_churrasco.jpg',
    summary: 'Rateio de churrasco e resenha sem climão',
  },
  {
    id: 'festa',
    title: 'Festa Americana',
    path: '/criativos/03_festa_americana.jpg',
    summary: 'Controle de compras e bebidas para festas',
  },
  {
    id: 'camera_ia',
    title: 'Notinha com IA',
    path: '/criativos/04_camera_ia.jpg',
    summary: 'Foto do cupom fiscal preenchida automaticamente',
  },
  {
    id: 'semaforo',
    title: 'Semáforo de Orçamento',
    path: '/criativos/05_semaforo.jpg',
    summary: 'Alerta visual antes do mês apertar',
  },
  {
    id: 'bancos',
    title: 'Conciliação de Bancos',
    path: '/criativos/06_conciliacao.jpg',
    summary: 'Extratos OFX, CSV, PDF e ZIP do banco',
  },
  {
    id: 'relatorios',
    title: 'Relatórios em PDF/Excel',
    path: '/criativos/07_relatorios.jpg',
    summary: 'Prestação de contas pronta em 1 clique',
  },
  {
    id: 'privacidade',
    title: 'Carteira 100% Privada',
    path: '/criativos/09_privacidade.jpg',
    summary: 'Dados pessoais separados de todos os grupos',
  },
  {
    id: 'familia',
    title: 'Família Organizada',
    path: '/criativos/12_familia.jpg',
    summary: 'Orçamento da casa e metas compartilhadas',
  },
  {
    id: 'simulador_investimentos',
    title: 'Novidade: Simulador de Investimentos',
    path: '/criativos/14_simulador_investimentos.jpg',
    summary: 'Simule Poupança, CDB, Tesouro e LCI/LCA com impostos reais grátis',
  },
];

function extractFirstName(rawName: string): string {
  const cleaned = (rawName ?? '').trim().replace(/\s+/g, ' ');
  if (!cleaned || /^\+?\d+$/.test(cleaned)) return '';
  const first = cleaned.split(' ')[0]?.replace(/[^\p{L}]/gu, '') ?? '';
  return first.length >= 2 ? first.slice(0, 22) : '';
}

export function buildUniqueWhatsAppMessage(params: {
  contactName: string;
  trackingUrl: string;
  variantSeed: number;
  includeOptOutFooter?: boolean;
}): string {
  const first = extractFirstName(params.contactName);
  const seed = Math.abs(Math.floor(params.variantSeed));

  const greetings = first
    ? [
        `Olá, ${first}! Tudo bem?`,
        `Oi, ${first}! Passando rapidinho por aqui.`,
        `Olá, ${first}, espero que esteja tudo ótimo!`,
        `Oi ${first}, tudo certo por aí?`,
        `E aí, ${first}! Uma dica rápida pra facilitar seu dia:`,
        `Olá, ${first}! Quero te apresentar uma novidade prática:`,
      ]
    : [
        'Olá! Tudo bem?',
        'Oi! Passando rapidinho por aqui.',
        'Olá, tudo ótimo por aí?',
        'Oi! Uma dica rápida e útil para o seu dia:',
        'Olá! Quero te mostrar algo bem prático:',
        'Oi! Tudo bem com você?',
      ];

  const bodies = [
    'Conhece o *FamiCash*? É um app simples para organizar suas contas pessoais, da família, churrascos e eventos em um só lugar — sem planilha.',
    'Sabe quando fica confuso controlar gastos pessoais e contas da casa ou da galera? O *FamiCash* separa sua carteira privada dos seus grupos com transparência.',
    'Com o *FamiCash* você registra gastos na hora (até por foto da notinha) e acompanha orçamento, metas e rateios de casa, viagens ou festas.',
    'Estamos liberando o *FamiCash* para quem quer clareza no dinheiro do mês: sua conta individual fica 100% privada e os grupos ficam sempre organizados.',
    'Chega de notinha perdida ou conta errada no fim do mês! No *FamiCash* você organiza finanças pessoais e de grupos direto pelo celular.',
    'Quer saber para onde o dinheiro está indo sem complicação? O *FamiCash* traz Semáforo de Gastos, metas e espaço separado para você e sua família.',
    'Novidade no *FamiCash*: agora além de controlar contas pessoais e grupos, você também simula quanto seu dinheiro rende na Poupança, CDB, Tesouro Direto e LCI/LCA com impostos reais.',
  ];

  const freeHooks = [
    'Você já começa na *Versão Grátis* na hora, sem precisar de cartão:',
    'O acesso inicial na *Versão Grátis* já vem liberado assim que você cria sua conta:',
    'Você pode criar sua conta na *Versão Grátis* em menos de 1 minuto:',
    'Experimente gratuitamente hoje mesmo com a *Versão Grátis* ativa no cadastro:',
    'Comece agora sem custo na *Versão Grátis*:',
  ];

  const g = greetings[seed % greetings.length];
  const b = bodies[Math.floor(seed / 2) % bodies.length];
  const f = freeHooks[(Math.floor(seed / 3) + seed) % freeHooks.length];

  let msg = `${g}\n\n${b}\n\n${f}\n${params.trackingUrl}`;
  if (params.includeOptOutFooter !== false) {
    msg += '\n\n_Se não quiser receber avisos, responda PARAR._';
  }
  return msg;
}

export function randomDelaySeconds(
  minSeconds: number = MIN_WA_DELAY_SECONDS,
  maxSeconds: number = MAX_WA_DELAY_SECONDS,
  rng: () => number = Math.random
): number {
  const min = Math.min(minSeconds, maxSeconds);
  const max = Math.max(minSeconds, maxSeconds);
  return Math.floor(rng() * (max - min + 1)) + min;
}

export function getCurrentYearMonth(now: Date = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function isBlockedByMonthlyLimit(
  lastSentMonth: string | null | undefined,
  targetMonth: string = getCurrentYearMonth()
): boolean {
  if (!lastSentMonth) return false;
  return lastSentMonth.trim() === targetMonth.trim();
}
