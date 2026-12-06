import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  CalendarClock,
  Camera,
  CheckCircle2,
  Crown,
  FileSpreadsheet,
  Flame,
  Gauge,
  Home,
  Landmark,
  Lock,
  Mail,
  PartyPopper,
  Plane,
  ShieldCheck,
  Smartphone,
  Sparkles,
  TrendingUp,
  Trophy,
  Users,
  Wallet,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatCurrency } from '../lib/format';
import {
  GROUP_ANNUAL_DISCOUNT_PERCENT,
  GROUP_PACKAGES,
  PRO_ANNUAL_DISCOUNT_PERCENT,
  PRO_MONTHLY_PRICE,
  PRO_YEARLY_MONTHLY_EQUIV,
  PRO_YEARLY_PRICE,
  PRO_YEARLY_SAVINGS,
} from '../lib/plans';
import { isSupabaseConfigured } from '../lib/supabase';
import { DPO_CONTACT_EMAIL } from '../lib/lgpd';
import { formatBrPhoneInput, isValidBrPhone } from '../lib/phone';
import type { BillingPlanKey } from '../types/database';
import { PrivacyTermsModal, type LegalModalTab } from './PrivacyTermsModal';

type AuthTab = 'login' | 'signup' | 'recover';

const USE_CASES = [
  {
    icon: Flame,
    tag: 'Ex.: Churrasco de Domingo',
    title: 'Churrasco & Resenha da Galera',
    description:
      'Rachou a picanha, o carvão e as bebidas? Cada pessoa fotografa o cupom do mercado, a IA lê o valor e todo mundo acompanha o total gasto ao vivo.',
    cardClass: 'bg-amber-50/70 border-amber-200/80',
    iconClass: 'bg-amber-500 text-white',
    tagClass: 'bg-amber-100 text-amber-800',
  },
  {
    icon: PartyPopper,
    tag: 'Ex.: Festa Americana da Turma',
    title: 'Festa Americana & Comemorações',
    description:
      'Aniversário, chá de bebê, Natal ou confraternização da firma: registre bolo, decoração, descartáveis e bebidas com foto do comprovante e zero confusão.',
    cardClass: 'bg-rose-50/70 border-rose-200/80',
    iconClass: 'bg-rose-500 text-white',
    tagClass: 'bg-rose-100 text-rose-800',
  },
  {
    icon: Home,
    tag: 'Ex.: Orçamento da Casa',
    title: 'Casa, Família & Dia a Dia',
    description:
      'Supermercado, contas fixas, financiamentos, parcelas e sonhos compartilhados. O Semáforo de Gastos avisa antes do orçamento do mês apertar.',
    cardClass: 'bg-emerald-50/70 border-emerald-200/80',
    iconClass: 'bg-emerald-600 text-white',
    tagClass: 'bg-emerald-100 text-emerald-800',
  },
  {
    icon: Plane,
    tag: 'Ex.: Feriadão na Praia',
    title: 'Viagem com Amigos & Passeios',
    description:
      'Casa alugada, gasolina, pedágio e passeios em um único painel. Monte a meta da viagem e acompanhe as contribuições de cada participante.',
    cardClass: 'bg-sky-50/70 border-sky-200/80',
    iconClass: 'bg-sky-600 text-white',
    tagClass: 'bg-sky-100 text-sky-800',
  },
  {
    icon: Trophy,
    tag: 'Ex.: Futebol de Quinta',
    title: 'Futebol, Formatura & Eventos',
    description:
      'Rachão da semana, república estudantil, comissão de formatura ou evento comunitário: controle mensalidades, recebimentos programados e pagamentos.',
    cardClass: 'bg-violet-50/70 border-violet-200/80',
    iconClass: 'bg-violet-600 text-white',
    tagClass: 'bg-violet-100 text-violet-800',
  },
  {
    icon: Lock,
    tag: 'Ex.: Minha Conta Privada',
    title: 'Sua Carteira Pessoal 100% Privada',
    description:
      'Participe de quantos grupos quiser mantendo seus bancos (Nubank, C6, Itaú, BB), faturas de cartão e gastos individuais totalmente invisíveis para os outros.',
    cardClass: 'bg-slate-100/80 border-slate-200',
    iconClass: 'bg-slate-800 text-white',
    tagClass: 'bg-slate-200 text-slate-800',
  },
];

const PAIN_POINTS = [
  {
    icon: Wallet,
    title: 'Aquele clássico: "quanto deu o churrasco mesmo?"',
    description:
      'Um paga o açougue, outro busca o gelo e o refrigerante, outro passa no mercado. No final do evento ou do mês, ninguém lembra quanto cada um colocou.',
  },
  {
    icon: Lock,
    title: 'Mistura entre dinheiro pessoal e dinheiro do grupo',
    description:
      'Anotar tudo no mesmo bloco ou na mesma planilha mistura suas compras pessoais com despesas da casa ou da festa, tirando sua privacidade e clareza.',
  },
  {
    icon: FileSpreadsheet,
    title: 'Notinhas amassadas e planilhas que ninguém abre',
    description:
      'Cupom fiscal some da carteira, planilha no computador trava no celular e os lançamentos ficam atrasados logo na primeira semana.',
  },
  {
    icon: AlertTriangle,
    title: 'Orçamento estourando na hora de fechar a conta',
    description:
      'Sem acompanhar o limite em tempo real, o grupo só descobre que passou da conta quando o evento acabou ou o saldo já ficou no vermelho.',
  },
];

const ADVANTAGES = [
  {
    icon: Users,
    badge: 'Multi-espaço',
    title: 'Carteira Individual + Vários Grupos e Categorias',
    description:
      'Alterne em um toque entre sua conta privada e grupos de família, churrasco, festa americana ou viagem — cada espaço com suas próprias categorias.',
  },
  {
    icon: Camera,
    badge: 'Zero digitação',
    title: 'Câmera com IA + Comprovante Sempre Salvo',
    description:
      'Fotografe a notinha na saída do mercado: a IA preenche local, valor e data automaticamente e guarda a foto com segurança vinculada ao lançamento.',
  },
  {
    icon: Landmark,
    badge: 'Bancos BR',
    title: 'Conciliação de Extratos e Faturas de Cartão',
    description:
      'Importe OFX, CSV ou PDF do Nubank, C6 Bank, Itaú, Banco do Brasil e outros bancos para identificar a conta e conciliar receitas e despesas do mês.',
  },
  {
    icon: Gauge,
    badge: 'Clareza imediata',
    title: 'Semáforo de Realidade Financeira',
    description:
      'Indicador visual (Saudável, Atenção >75% e Crítico) para você e seu grupo enxergarem na hora se os gastos cabem no orçamento combinado.',
  },
  {
    icon: CalendarClock,
    badge: 'Planejamento',
    title: 'Financiamentos, Parcelas e Programações',
    description:
      'Acompanhe parcelas de compras, financiamentos, contas recorrentes e recebimentos programados sem perder nenhum vencimento.',
  },
  {
    icon: ShieldCheck,
    badge: 'Transparência',
    title: 'Permissões, Autoria Clara e Metas Juntas',
    description:
      'Convide por código ou WhatsApp, defina quem vê o saldo consolidado, confira quem lançou cada gasto e junte dinheiro em metas compartilhadas.',
  },
  {
    icon: TrendingUp,
    badge: 'Novidade Grátis',
    title: 'Simulador Real de Investimentos + Guia Simples',
    description:
      'Compare Poupança, CDB, Tesouro Direto e LCI/LCA com IOF, Imposto de Renda e taxa B3 reais, salve cenários e compartilhe com seu grupo.',
  },
];

const STEPS = [
  {
    step: '01',
    title: 'Crie sua conta pessoal privada',
    description:
      'Cadastre-se em segundos. Seu espaço individual, seus bancos e suas categorias pessoais ficam 100% protegidos só para você.',
  },
  {
    step: '02',
    title: 'Abra grupos p/ casa, festa ou churrasco',
    description:
      'Crie quantos grupos quiser e envie o código ou link no WhatsApp para conectar família, amigos do churrasco, festa americana ou equipe do evento.',
  },
  {
    step: '03',
    title: 'Lance pela foto, concilie e acompanhe ao vivo',
    description:
      'Registre gastos tirando foto da notinha, importe extratos bancários e acompanhe o Semáforo e o rateio com transparência total.',
  },
];

export function AuthScreen() {
  const {
    signInWithPassword,
    signUp,
    requestTemporaryPassword,
    enterDemoMode,
    pendingInviteCode,
    showToast,
  } = useApp();

  const [tab, setTab] = useState<AuthTab>('login');
  const [groupPlanCycle, setGroupPlanCycle] = useState<'yearly' | 'monthly'>('yearly');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [legalModalTab, setLegalModalTab] = useState<LegalModalTab | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!pendingInviteCode) return;
    const timer = window.setTimeout(() => {
      document.getElementById('acesso')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [pendingInviteCode]);

  function jumpToAuth(targetTab: AuthTab) {
    setTab(targetTab);
    setErrorMsg(null);
    setInfoMsg(null);
    const el = document.getElementById('acesso');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function selectPlanAndJump(plan: BillingPlanKey) {
    window.sessionStorage.setItem('famicash_pending_plan', plan);
    jumpToAuth('signup');
    showToast('Crie sua conta (ou faça login) para ativar o plano escolhido!', 'info');
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!email.trim()) {
      setErrorMsg('Informe seu e-mail.');
      return;
    }

    setSubmitting(true);
    try {
      if (tab === 'login') {
        if (!password) {
          setErrorMsg('Informe sua senha.');
          return;
        }
        await signInWithPassword(email.trim(), password);
      } else if (tab === 'signup') {
        if (!isValidBrPhone(phone)) {
          setErrorMsg('Informe um número de WhatsApp / telefone brasileiro válido com DDD (ex.: (31) 99557-4906).');
          return;
        }
        if (!acceptedTerms) {
          setErrorMsg('Para criar sua conta, leia e aceite a Política de Privacidade (LGPD) e os Termos de Uso.');
          return;
        }
        if (password.length < 6) {
          setErrorMsg('A senha deve ter no mínimo 6 caracteres.');
          return;
        }
        const cleanEmail = email.trim();
        const derivedName = cleanEmail.split('@')[0] || 'Usuário';
        let res: { needsEmailConfirmation: boolean; alreadyRegistered?: boolean };
        try {
          res = await signUp(cleanEmail, password, derivedName, phone);
        } catch (signUpErr) {
          const rawMsg = signUpErr instanceof Error ? signUpErr.message : '';
          if (/já está cadastrado|already registered/i.test(rawMsg)) {
            res = { needsEmailConfirmation: false, alreadyRegistered: true };
          } else {
            throw signUpErr;
          }
        }

        if (res.alreadyRegistered) {
          try {
            await signInWithPassword(cleanEmail, password);
            if (!pendingInviteCode) {
              showToast('Você já tinha cadastro! Entramos na sua conta existente.', 'info');
            }
          } catch {
            setTab('login');
            setPassword('');
            setInfoMsg(
              pendingInviteCode
                ? `Este e-mail já possui conta no FamiCash! Informe sua senha atual abaixo para entrar e liberar o acesso ao grupo ${pendingInviteCode} (suas contas e outros grupos continuam 100% separados). Se esqueceu, use "Esqueci minha senha".`
                : 'Este e-mail já possui conta no FamiCash! Informe sua senha atual abaixo para entrar ou clique em "Esqueci minha senha".'
            );
          }
          return;
        }

        if (res.needsEmailConfirmation) {
          setInfoMsg(
            pendingInviteCode
              ? `Conta criada! Confirme o link enviado ao seu e-mail e faça login — seu acesso ao grupo ${pendingInviteCode} será liberado automaticamente.`
              : 'Conta criada! Verifique sua caixa de entrada para confirmar o e-mail e fazer login.'
          );
          setTab('login');
        }
      } else {
        const res = await requestTemporaryPassword(email.trim());
        setInfoMsg(res.message);
        setPassword('');
        setTab('login');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível autenticar.';
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Navigation */}
      <header className="sticky top-0 z-30 bg-emerald-950/95 backdrop-blur-md border-b border-white/10">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-white">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center">
              <Home className="w-4 h-4 text-emerald-300" />
            </div>
            <div>
              <span className="font-extrabold tracking-tight text-lg leading-none block">
                FamiCash
              </span>
              <span className="text-[10px] text-emerald-200/75 font-medium">
                Finanças Pessoais, Familiares e de Grupos
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href="#planos"
              className="hidden sm:inline-flex px-3 py-1.5 rounded-xl text-xs font-semibold text-emerald-100 hover:bg-white/10 transition-colors"
            >
              Planos
            </a>
            <button
              type="button"
              onClick={() => jumpToAuth('login')}
              className="px-3 py-1.5 rounded-xl text-xs font-semibold text-emerald-100 hover:bg-white/10 transition-colors"
            >
              Entrar
            </button>
            <button
              type="button"
              onClick={() => jumpToAuth('signup')}
              className="px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-colors shadow-sm"
            >
              Criar Conta
            </button>
          </div>
        </div>
      </header>

      {/* Hero + Auth Card */}
      <section className="bg-gradient-to-b from-emerald-950 via-emerald-900 to-slate-900 text-white px-4 pt-8 pb-12">
        <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left: Hero Value Proposition */}
          <div className="lg:col-span-7 space-y-5 lg:pt-4">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-200 text-xs font-semibold">
              <Smartphone className="w-3.5 h-3.5" />
              <span>Para Casa, Churrasco, Festa Americana e Qualquer Grupo • R$</span>
            </div>

            <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-extrabold tracking-tight leading-[1.15]">
              Do orçamento da casa ao churrasco da galera: dinheiro em grupo sem climão e sem planilha.
            </h1>

            <p className="text-sm sm:text-base text-emerald-100/85 leading-relaxed max-w-xl">
              Organize as contas da família, rache a carne do churrasco, monte uma festa americana,
              planeje a viagem com os amigos ou controle o caixa de qualquer evento. O{' '}
              <strong>FamiCash</strong> mantém sua <strong>carteira pessoal 100% privada</strong> e
              cria grupos compartilhados em segundos — com foto da notinha por IA, conciliação
              bancária e transparência total.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              <div className="flex items-center gap-2 bg-white/10 border border-white/10 rounded-2xl px-3.5 py-2.5 text-xs">
                <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                <span>Carteira pessoal 100% privada</span>
              </div>
              <div className="flex items-center gap-2 bg-white/10 border border-white/10 rounded-2xl px-3.5 py-2.5 text-xs">
                <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                <span>Foto da notinha com IA + comprovante salvo</span>
              </div>
              <div className="flex items-center gap-2 bg-white/10 border border-white/10 rounded-2xl px-3.5 py-2.5 text-xs">
                <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                <span>Grupos p/ Família, Festas, Churrascos & Eventos</span>
              </div>
            </div>

            <div className="pt-1 flex flex-wrap items-center gap-4">
              <a
                href="#casos-de-uso"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-200 hover:text-white transition-colors"
              >
                <span>Veja onde o FamiCash brilha na prática</span>
                <ArrowDown className="w-3.5 h-3.5" />
              </a>
              <a
                href="#planos"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-200 hover:bg-amber-400/30 text-xs font-bold transition-colors"
              >
                <Crown className="w-3.5 h-3.5" />
                <span>Ver planos (Grátis ou Pro R$ 17,90/mês • 40% OFF anual)</span>
              </a>
            </div>
          </div>

          {/* Right: Access / Signup Card */}
          <div id="acesso" className="lg:col-span-5 scroll-mt-20">
            {pendingInviteCode && (
              <div className="mb-3 bg-emerald-500/20 border border-emerald-400/40 text-emerald-100 rounded-2xl p-3.5 flex items-start gap-3">
                <Users className="w-5 h-5 text-emerald-300 shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-white">Convite de grupo detectado!</p>
                    <span className="font-mono font-bold text-[11px] px-2 py-0.5 rounded-lg bg-emerald-950/60 border border-emerald-300/30 text-emerald-200">
                      {pendingInviteCode}
                    </span>
                  </div>
                  <p>
                    <strong>Já tem conta no FamiCash?</strong> Basta entrar com seu e-mail e senha
                    (ou informá-los em <strong>Criar Conta</strong>) — o novo grupo será adicionado
                    automaticamente ao seu acesso, mantendo suas outras contas e grupos 100%
                    separados.
                  </p>
                  <p className="text-emerald-200/90">
                    Novo por aqui? Clique em <strong>Criar Conta</strong> para se cadastrar e entrar
                    direto no grupo.
                  </p>
                </div>
              </div>
            )}

            <div className="bg-white text-slate-900 rounded-3xl shadow-2xl p-5 sm:p-6 space-y-4">
              <div className="space-y-0.5">
                <h2 className="text-lg font-extrabold text-slate-900">
                  {tab === 'login'
                    ? 'Acesse sua conta'
                    : tab === 'signup'
                    ? 'Crie sua conta gratuita'
                    : 'Recuperar senha por e-mail'}
                </h2>
                <p className="text-xs text-slate-500">
                  {tab === 'signup'
                    ? pendingInviteCode
                      ? 'Cadastre-se com seu e-mail e WhatsApp para liberar o acesso ao grupo.'
                      : 'Cadastro rápido com e-mail, WhatsApp com DDD e senha.'
                    : tab === 'recover'
                    ? 'Enviaremos uma senha temporária para você entrar e definir sua nova senha.'
                    : pendingInviteCode
                    ? 'Entre com seu e-mail e senha cadastrados para liberar o acesso ao novo grupo.'
                    : 'Sua carteira privada e seus grupos (família, festas, churrascos e eventos) no mesmo lugar.'}
                </p>
              </div>

              {/* Tabs (Entrar e Criar Conta) */}
              {tab !== 'recover' && (
                <div className="grid grid-cols-2 bg-slate-100 p-1 rounded-2xl text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => {
                      setTab('login');
                      setErrorMsg(null);
                    }}
                    className={`py-2.5 rounded-xl transition-all ${
                      tab === 'login'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    Entrar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('signup');
                      setErrorMsg(null);
                    }}
                    className={`py-2.5 rounded-xl transition-all ${
                      tab === 'signup'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    Criar Conta
                  </button>
                </div>
              )}

              {!isSupabaseConfigured && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 text-[11px] text-amber-900 leading-relaxed">
                  <strong>Ambiente local ativo:</strong> você pode criar uma conta de teste aqui
                  mesmo ou clicar em <strong>Explorar em Modo Demonstração</strong> abaixo (com a
                  Família Silva já configurada).
                </div>
              )}

              {errorMsg && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium rounded-xl px-3.5 py-2.5">
                  {errorMsg}
                </div>
              )}

              {infoMsg && (
                <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium rounded-xl px-3.5 py-2.5">
                  {infoMsg}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-3">
                <div>
                  <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-700 mb-1">
                    E-mail
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="auth-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="voce@email.com"
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      required
                    />
                  </div>
                </div>

                {tab === 'signup' && (
                  <div>
                    <label htmlFor="auth-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                      WhatsApp / Telefone com DDD <span className="text-rose-600">*</span>
                    </label>
                    <div className="relative">
                      <Smartphone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="auth-phone"
                        name="phone"
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel-national"
                        value={phone}
                        onChange={(e) => setPhone(formatBrPhoneInput(e.target.value))}
                        placeholder="(31) 99557-4906"
                        className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        required
                      />
                    </div>
                    <p className="text-[10.5px] text-slate-500 mt-1">
                      Obrigatório para integração com o Assistente WhatsApp, convites e avisos de rateio.
                    </p>
                  </div>
                )}

                {tab !== 'recover' && (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-700">
                        Senha
                      </label>
                      {tab === 'login' && (
                        <button
                          type="button"
                          onClick={() => {
                            setTab('recover');
                            setErrorMsg(null);
                            setInfoMsg(null);
                          }}
                          className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-800"
                        >
                          Esqueci minha senha
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="auth-password"
                        name="password"
                        type="password"
                        autoComplete={tab === 'signup' ? 'new-password' : 'current-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={tab === 'signup' ? 'Mínimo 6 caracteres' : 'Sua senha'}
                        className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        required
                      />
                    </div>
                  </div>
                )}

                {tab === 'signup' && (
                  <label className="flex items-start gap-2 text-[11px] text-slate-600 leading-relaxed cursor-pointer select-none pt-0.5">
                    <input
                      type="checkbox"
                      checked={acceptedTerms}
                      onChange={(e) => setAcceptedTerms(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 shrink-0"
                    />
                    <span>
                      Li e aceito a{' '}
                      <button
                        type="button"
                        onClick={() => setLegalModalTab('privacy')}
                        className="font-bold text-emerald-700 hover:underline"
                      >
                        Política de Privacidade (LGPD)
                      </button>{' '}
                      e os{' '}
                      <button
                        type="button"
                        onClick={() => setLegalModalTab('terms')}
                        className="font-bold text-emerald-700 hover:underline"
                      >
                        Termos de Uso
                      </button>
                      .
                    </span>
                  </label>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] disabled:opacity-50 text-white font-bold text-sm flex items-center justify-center gap-2 transition-all shadow-md shadow-emerald-600/20"
                >
                  <span>
                    {submitting
                      ? 'Aguarde...'
                      : tab === 'login'
                      ? pendingInviteCode
                        ? 'Entrar e acessar o grupo'
                        : 'Entrar na minha conta'
                      : tab === 'signup'
                      ? pendingInviteCode
                        ? 'Cadastrar e entrar no grupo'
                        : 'Criar minha conta'
                      : 'Enviar senha temporária por e-mail'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                {tab === 'recover' && (
                  <button
                    type="button"
                    onClick={() => {
                      setTab('login');
                      setErrorMsg(null);
                    }}
                    className="w-full py-2 text-xs font-semibold text-slate-500 hover:text-slate-800"
                  >
                    Voltar para o login
                  </button>
                )}
              </form>

              <div className="relative flex py-0.5 items-center">
                <div className="flex-grow border-t border-slate-200" />
                <span className="shrink mx-3 text-[11px] font-medium text-slate-400 uppercase tracking-wider">
                  ou veja funcionando agora
                </span>
                <div className="flex-grow border-t border-slate-200" />
              </div>

              <button
                type="button"
                onClick={() => enterDemoMode()}
                className="w-full py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 active:scale-[0.99] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all"
              >
                <Sparkles className="w-4 h-4 text-emerald-400" />
                <span>Explorar em Modo Demonstração</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Section 1: Creative Group Use Cases */}
      <section id="casos-de-uso" className="max-w-5xl mx-auto px-4 pt-12 pb-6 space-y-6 scroll-mt-16">
        <div className="max-w-2xl space-y-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold uppercase tracking-wider">
            Para qualquer ocasião
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Um app, infinitos grupos — da casa ao rolê
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Cada grupo tem seu próprio feed, orçamento, categorias personalizadas, metas e integrantes.
            Organize a família e os eventos da turma sem misturar nada.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {USE_CASES.map(({ icon: Icon, tag, title, description, cardClass, iconClass, tagClass }) => (
            <div key={title} className={`rounded-3xl border p-5 space-y-3 shadow-xs ${cardClass}`}>
              <div className="flex items-center justify-between gap-2">
                <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shadow-xs ${iconClass}`}>
                  <Icon className="w-5 h-5" />
                </div>
                <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${tagClass}`}>
                  {tag}
                </span>
              </div>
              <h3 className="text-base font-bold text-slate-900">{title}</h3>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Section 2: Difficulties of Personal & Group Financial Control */}
      <section id="dificuldades" className="max-w-5xl mx-auto px-4 py-10 space-y-6 scroll-mt-16">
        <div className="max-w-2xl space-y-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-100 text-rose-800 text-[11px] font-bold uppercase tracking-wider">
            O problema real
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Por que dividir contas em grupo quase sempre dá dor de cabeça?
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Seja nas despesas da casa, na festa americana ou no churrasco do fim de semana, depender de
            memória, prints no WhatsApp ou planilhas faz todo mundo perder o controle.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {PAIN_POINTS.map(({ icon: Icon, title, description }) => (
            <div
              key={title}
              className="bg-white rounded-3xl border border-slate-200/80 p-5 shadow-xs space-y-2.5"
            >
              <div className="w-10 h-10 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center">
                <Icon className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-slate-900">{title}</h3>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Section 3: Advantages of FamiCash */}
      <section className="bg-white border-y border-slate-200/80 py-12 px-4">
        <div className="max-w-5xl mx-auto space-y-6">
          <div className="max-w-2xl space-y-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold uppercase tracking-wider">
              A solução FamiCash
            </span>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
              Tudo o que o FamiCash faz por você e pelo seu grupo
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Recursos completos de finanças pessoais, familiares e eventos no celular — com isolamento
              total entre usuários e grupos.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {ADVANTAGES.map(({ icon: Icon, badge, title, description }) => (
              <div
                key={title}
                className="rounded-3xl border border-slate-200/80 bg-slate-50/70 p-5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-xs">
                    <Icon className="w-5 h-5" />
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold uppercase tracking-wide">
                    {badge}
                  </span>
                </div>
                <h3 className="text-base font-bold text-slate-900">{title}</h3>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Section 3: Subscription Plans Showcase */}
      <section id="planos" className="max-w-5xl mx-auto px-4 pt-12 pb-4 space-y-6 scroll-mt-16">
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-[11px] font-bold uppercase tracking-wider">
            <Crown className="w-3.5 h-3.5 text-amber-600" />
            <span>Planos transparentes</span>
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Comece grátis na hora ou assine o FamiCash Pro
          </h2>
          <p className="text-sm text-slate-600">
            Todo novo cadastro já entra ativado na <strong>Versão Grátis</strong>. Quer liberar IA na
            câmera, extratos bancários, relatórios PDF e grupos ilimitados? Escolha Mensal ou Anual com{' '}
            <strong>{PRO_ANNUAL_DISCOUNT_PERCENT}% de desconto</strong>.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
          {/* Free Tier */}
          <div className="bg-white rounded-3xl border border-slate-200 p-6 flex flex-col justify-between space-y-5 shadow-xs">
            <div className="space-y-3">
              <span className="inline-block px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-[11px] font-bold">
                Ativado no cadastro
              </span>
              <h3 className="text-lg font-extrabold text-slate-900">Versão Grátis</h3>
              <p className="text-3xl font-extrabold text-slate-900 tabular-nums">
                R$ 0 <span className="text-xs font-medium text-slate-500">/sempre</span>
              </p>
              <ul className="space-y-2 text-xs text-slate-600 pt-2">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Carteira pessoal 100% privada</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>1 grupo compartilhado (família ou evento)</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Lançamentos, categorias próprias e metas</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Semáforo de Realidade Financeira</span>
                </li>
              </ul>
            </div>
            <button
              type="button"
              onClick={() => jumpToAuth('signup')}
              className="w-full py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-900 font-bold text-xs transition-colors"
            >
              Começar Grátis Agora
            </button>
          </div>

          {/* Pro Monthly */}
          <div className="bg-white rounded-3xl border-2 border-slate-200 p-6 flex flex-col justify-between space-y-5 shadow-sm">
            <div className="space-y-3">
              <span className="inline-block px-2.5 py-1 rounded-full bg-sky-100 text-sky-800 text-[11px] font-bold">
                Flexibilidade mensal
              </span>
              <h3 className="text-lg font-extrabold text-slate-900">FamiCash Pro Mensal</h3>
              <p className="text-3xl font-extrabold text-slate-900 tabular-nums">
                {formatCurrency(PRO_MONTHLY_PRICE)}
                <span className="text-xs font-medium text-slate-500"> /mês</span>
              </p>
              <ul className="space-y-2 text-xs text-slate-600 pt-2">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Tudo da Versão Grátis + Grupos ilimitados</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Leitura de notinhas por câmera com IA + foto salva</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Conciliação de extratos &amp; cartões (Nubank, C6, Itaú, BB)</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Relatórios por categoria/descrição em PDF e Excel</span>
                </li>
              </ul>
            </div>
            <button
              type="button"
              onClick={() => selectPlanAndJump('pro_monthly')}
              className="w-full py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition-colors"
            >
              Assinar Mensal ({formatCurrency(PRO_MONTHLY_PRICE)}/mês)
            </button>
          </div>

          {/* Pro Yearly - Highlighted */}
          <div className="bg-gradient-to-b from-emerald-950 to-slate-900 text-white rounded-3xl border-2 border-emerald-500 p-6 flex flex-col justify-between space-y-5 shadow-xl relative">
            <div className="space-y-3">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500 text-slate-950 text-[11px] font-extrabold uppercase">
                <Sparkles className="w-3 h-3" />
                <span>{PRO_ANNUAL_DISCOUNT_PERCENT}% OFF • Mais vantajoso</span>
              </span>
              <h3 className="text-lg font-extrabold text-white">FamiCash Pro Anual</h3>
              <div>
                <p className="text-3xl font-extrabold text-emerald-300 tabular-nums">
                  {formatCurrency(PRO_YEARLY_PRICE)}
                  <span className="text-xs font-medium text-emerald-100/80"> /ano</span>
                </p>
                <p className="text-xs text-emerald-200 mt-0.5">
                  Equivale a <strong>{formatCurrency(PRO_YEARLY_MONTHLY_EQUIV)}/mês</strong> (economize{' '}
                  {formatCurrency(PRO_YEARLY_SAVINGS)})
                </p>
              </div>
              <ul className="space-y-2 text-xs text-emerald-100/90 pt-2">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Todos os recursos Pro liberados por 12 meses</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Pagamento no Pix na hora ou Cartão de Crédito</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Rateios automáticos de festas, churrascos e viagens</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Financiamentos, parcelas e histórico completo</span>
                </li>
              </ul>
            </div>
            <button
              type="button"
              onClick={() => selectPlanAndJump('pro_yearly')}
              className="w-full py-3.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs transition-colors shadow-md"
            >
              Assinar Anual com {PRO_ANNUAL_DISCOUNT_PERCENT}% OFF
            </button>
          </div>
        </div>

        {/* Group Packages Showcase */}
        <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-5 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="space-y-1">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold uppercase">
                <Users className="w-3.5 h-3.5" />
                <span>Pacotes de Grupo • {GROUP_ANNUAL_DISCOUNT_PERCENT}% OFF no Anual</span>
              </span>
              <h3 className="text-lg sm:text-xl font-extrabold text-slate-900">
                Assinatura para Grupos (Família, Festas, Churrascos e Eventos)
              </h3>
              <p className="text-xs text-slate-600">
                Todos os pacotes liberam as <strong>mesmas funcionalidades Pro completas</strong>{' '}
                (Notinha IA, Extratos e Relatórios PDF/Excel) para o grupo inteiro.
              </p>
            </div>

            <div className="inline-flex bg-slate-100 p-1 rounded-2xl text-xs font-bold self-start shrink-0">
              <button
                type="button"
                onClick={() => setGroupPlanCycle('monthly')}
                className={`px-3 py-1.5 rounded-xl transition-all ${
                  groupPlanCycle === 'monthly'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                Mensal
              </button>
              <button
                type="button"
                onClick={() => setGroupPlanCycle('yearly')}
                className={`px-3 py-1.5 rounded-xl transition-all ${
                  groupPlanCycle === 'yearly'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-emerald-700 hover:text-emerald-800'
                }`}
              >
                Anual ({GROUP_ANNUAL_DISCOUNT_PERCENT}% OFF)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {GROUP_PACKAGES.map((pkg) => {
              const planKey = groupPlanCycle === 'yearly' ? pkg.yearlyKey : pkg.monthlyKey;
              return (
                <div
                  key={pkg.tier}
                  className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col justify-between space-y-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-800 text-[10px] font-bold">
                        Até {pkg.maxMembers} pessoas
                      </span>
                      {groupPlanCycle === 'yearly' && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-extrabold">
                          {GROUP_ANNUAL_DISCOUNT_PERCENT}% OFF
                        </span>
                      )}
                    </div>
                    <h4 className="text-sm font-extrabold text-slate-900">{pkg.title}</h4>
                    <div>
                      <p className="text-2xl font-extrabold text-emerald-700 tabular-nums">
                        {formatCurrency(
                          groupPlanCycle === 'yearly' ? pkg.yearlyPrice : pkg.monthlyPrice
                        )}
                        <span className="text-xs font-semibold text-slate-500">
                          {groupPlanCycle === 'yearly' ? ' /ano' : ' /mês'}
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-600 mt-0.5">
                        {groupPlanCycle === 'yearly'
                          ? `${formatCurrency(pkg.yearlyMonthlyEquiv)}/mês • economize ${formatCurrency(
                              pkg.yearlySavings
                            )}`
                          : `Ou ${formatCurrency(pkg.yearlyPrice)}/ano (${GROUP_ANNUAL_DISCOUNT_PERCENT}% OFF)`}
                      </p>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">{pkg.description}</p>
                  </div>

                  <button
                    type="button"
                    onClick={() => selectPlanAndJump(planKey)}
                    className="w-full py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition-colors"
                  >
                    Assinar {pkg.shortTitle}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 4: How it works + Final CTA */}
      <section className="max-w-5xl mx-auto px-4 py-12 space-y-8">
        <div className="text-center max-w-xl mx-auto space-y-2">
          <h2 className="text-2xl font-extrabold text-slate-900">Comece em 3 passos simples</h2>
          <p className="text-sm text-slate-600">
            Funciona direto no navegador e pode ser instalado na tela inicial do seu celular.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {STEPS.map((item) => (
            <div
              key={item.step}
              className="bg-white rounded-3xl border border-slate-200/80 p-5 space-y-2 shadow-xs"
            >
              <span className="inline-block text-xs font-extrabold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg">
                Passo {item.step}
              </span>
              <h3 className="text-base font-bold text-slate-900">{item.title}</h3>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{item.description}</p>
            </div>
          ))}
        </div>

        <div className="rounded-3xl bg-gradient-to-r from-emerald-900 to-slate-900 text-white p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-xl">
          <div className="space-y-1">
            <h3 className="text-lg sm:text-xl font-extrabold">
              Pronto para organizar sua casa, seu próximo churrasco ou festa em grupo?
            </h3>
            <p className="text-xs sm:text-sm text-emerald-100/80">
              Crie sua conta gratuita agora ou teste todas as telas no modo demonstração.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => jumpToAuth('signup')}
              className="px-4 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs sm:text-sm transition-colors"
            >
              Criar minha conta
            </button>
            <button
              type="button"
              onClick={() => enterDemoMode()}
              className="px-4 py-3 rounded-2xl bg-white/15 hover:bg-white/25 text-white font-semibold text-xs sm:text-sm transition-colors"
            >
              Testar Demonstração
            </button>
          </div>
        </div>
      </section>

      {/* LGPD Footer */}
      <footer className="border-t border-slate-200 bg-white px-4 py-6 text-center space-y-2">
        <div className="flex flex-wrap items-center justify-center gap-4 text-xs font-semibold text-slate-600">
          <button
            type="button"
            onClick={() => setLegalModalTab('privacy')}
            className="hover:text-emerald-700 underline"
          >
            Política de Privacidade (LGPD)
          </button>
          <button
            type="button"
            onClick={() => setLegalModalTab('terms')}
            className="hover:text-emerald-700 underline"
          >
            Termos de Uso
          </button>
          <a href={`mailto:${DPO_CONTACT_EMAIL}`} className="hover:text-emerald-700 underline">
            Encarregado (DPO): {DPO_CONTACT_EMAIL}
          </a>
        </div>
        <p className="text-[11px] text-slate-400">
          FamiCash • Controle financeiro com isolamento multi-espaço e criptografia em trânsito.
        </p>
      </footer>

      <PrivacyTermsModal
        open={legalModalTab !== null}
        tab={legalModalTab ?? 'privacy'}
        onChangeTab={(next) => setLegalModalTab(next)}
        onClose={() => setLegalModalTab(null)}
      />
    </div>
  );
}
