import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  CheckCircle2,
  Eye,
  FileSpreadsheet,
  Gauge,
  Home,
  Lock,
  Mail,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Target,
  UserCheck,
  Users,
  Wallet,
  Zap,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { isSupabaseConfigured } from '../lib/supabase';

type AuthTab = 'login' | 'signup' | 'magic';

const PAIN_POINTS = [
  {
    icon: Wallet,
    title: 'Gastos espalhados sem visibilidade',
    description:
      'Cada pessoa da casa compra no mercado, farmácia ou delivery e, no fim do mês, ninguém sabe exatamente para onde o dinheiro foi.',
  },
  {
    icon: Lock,
    title: 'Mistura entre dinheiro pessoal e da família',
    description:
      'Sem separação clara, pagar contas da casa junto com gastos pessoais gera ruído, perda de privacidade e falta de autonomia.',
  },
  {
    icon: FileSpreadsheet,
    title: 'Planilhas complexas que ninguém atualiza',
    description:
      'Fórmulas difíceis e anotações manuais no computador fazem a família abandonar o controle financeiro já na primeira semana.',
  },
  {
    icon: AlertTriangle,
    title: 'Orçamento estourando sem aviso prévio',
    description:
      'Sem um limite acompanhado em tempo real, os alertas só aparecem quando o saldo já ficou negativo e os sonhos são adiados.',
  },
];

const ADVANTAGES = [
  {
    icon: Users,
    badge: 'Multi-usuário',
    title: 'Carteira Individual + Grupos Familiares',
    description:
      'Sua conta pessoal permanece 100% privada enquanto você alterna com um toque para o orçamento compartilhado da família.',
  },
  {
    icon: Gauge,
    badge: 'Clareza imediata',
    title: 'Semáforo de Realidade Financeira',
    description:
      'Indicador visual simples (Saudável, Atenção >75% e Crítico) para toda a família enxergar o limite do mês antes de exagerar.',
  },
  {
    icon: Zap,
    badge: 'Mobile-First',
    title: 'Lançamento rápido com uma mão',
    description:
      'Botão central "+" pensado para o celular: registre uma despesa em segundos e decida se deseja refleti-la no grupo familiar.',
  },
  {
    icon: ShieldCheck,
    badge: 'Privacidade e Controle',
    title: 'Permissões por integrante',
    description:
      'O administrador convida por código ou WhatsApp e define quem pode visualizar o saldo consolidado e todas as despesas do grupo.',
  },
  {
    icon: Eye,
    badge: 'Transparência',
    title: 'Feed familiar com autoria clara',
    description:
      'No grupo, cada lançamento mostra quem registrou, categoria, data e valor em Real (R$), evitando dúvidas e cobranças.',
  },
  {
    icon: Target,
    badge: 'Objetivos juntos',
    title: 'Metas compartilhadas em tempo real',
    description:
      'Crie metas da família (viagem, reserva de emergência) onde todos acompanham o progresso e contribuem diretamente.',
  },
];

const STEPS = [
  {
    step: '01',
    title: 'Crie sua conta individual',
    description: 'Cadastre-se em segundos para ter seu espaço pessoal 100% privado.',
  },
  {
    step: '02',
    title: 'Monte ou entre em um grupo',
    description: 'Envie o código ou link no WhatsApp da família para conectar cônjuge, filhos ou pais.',
  },
  {
    step: '03',
    title: 'Acompanhe o Semáforo e realize metas',
    description: 'Registre lançamentos rápidos e conquiste objetivos juntos sem estourar o mês.',
  },
];

export function AuthScreen() {
  const {
    signInWithPassword,
    signUp,
    signInWithMagicLink,
    enterDemoMode,
    pendingInviteCode,
    showToast,
  } = useApp();

  const [tab, setTab] = useState<AuthTab>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  function jumpToAuth(targetTab: AuthTab) {
    setTab(targetTab);
    setErrorMsg(null);
    setInfoMsg(null);
    const el = document.getElementById('acesso');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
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
        if (!fullName.trim()) {
          setErrorMsg('Informe seu nome completo.');
          return;
        }
        if (password.length < 6) {
          setErrorMsg('A senha deve ter no mínimo 6 caracteres.');
          return;
        }
        const res = await signUp(email.trim(), password, fullName.trim());
        if (res.needsEmailConfirmation) {
          setInfoMsg(
            'Conta criada! Verifique sua caixa de entrada para confirmar o e-mail e fazer login.'
          );
          setTab('login');
        }
      } else {
        await signInWithMagicLink(email.trim());
        setInfoMsg('Link mágico enviado! Verifique seu e-mail para entrar com um clique.');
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
                Finanças Pessoais e Familiares
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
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
              <span>PWA Mobile-First • 100% em Português (R$)</span>
            </div>

            <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-extrabold tracking-tight leading-[1.15]">
              Organizar o dinheiro da família não precisa ser uma briga no fim do mês.
            </h1>

            <p className="text-sm sm:text-base text-emerald-100/85 leading-relaxed max-w-xl">
              No dia a dia, gastos picados, falta de transparência e planilhas complicadas fazem o
              orçamento familiar sair do trilho. O <strong>FamiCash</strong> une{' '}
              <strong>finanças pessoais privadas</strong> e <strong>grupos familiares</strong> em
              um só aplicativo simples de usar no celular.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              <div className="flex items-center gap-2 bg-white/10 border border-white/10 rounded-2xl px-3.5 py-2.5 text-xs">
                <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                <span>Carteira pessoal 100% privada</span>
              </div>
              <div className="flex items-center gap-2 bg-white/10 border border-white/10 rounded-2xl px-3.5 py-2.5 text-xs">
                <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                <span>Semáforo de gastos do mês</span>
              </div>
              <div className="flex items-center gap-2 bg-white/10 border border-white/10 rounded-2xl px-3.5 py-2.5 text-xs">
                <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                <span>Metas em família com convite</span>
              </div>
            </div>

            <div className="pt-1">
              <a
                href="#dificuldades"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-200 hover:text-white transition-colors"
              >
                <span>Entenda os desafios e as vantagens do FamiCash</span>
                <ArrowDown className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          {/* Right: Access / Signup Card */}
          <div id="acesso" className="lg:col-span-5 scroll-mt-20">
            {pendingInviteCode && (
              <div className="mb-3 bg-emerald-500/20 border border-emerald-400/40 text-emerald-100 rounded-2xl p-3.5 flex items-center gap-3">
                <Users className="w-5 h-5 text-emerald-300 shrink-0" />
                <div className="text-xs leading-relaxed">
                  <p className="font-semibold text-white">Convite familiar detectado!</p>
                  <p>
                    Entre ou crie sua conta para ingressar no grupo com o código{' '}
                    <span className="font-mono font-bold text-emerald-200">
                      {pendingInviteCode}
                    </span>
                    .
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
                    : 'Entrar com Link Mágico'}
                </h2>
                <p className="text-xs text-slate-500">
                  {tab === 'signup'
                    ? 'Comece no espaço individual e convide sua família quando quiser.'
                    : 'Seu espaço individual e seus grupos familiares no mesmo lugar.'}
                </p>
              </div>

              {/* Tabs */}
              <div className="grid grid-cols-3 bg-slate-100 p-1 rounded-2xl text-xs font-semibold">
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
                <button
                  type="button"
                  onClick={() => {
                    setTab('magic');
                    setErrorMsg(null);
                  }}
                  className={`py-2.5 rounded-xl transition-all ${
                    tab === 'magic'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-500 hover:text-slate-700'
                  }`}
                >
                  Link Mágico
                </button>
              </div>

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
                {tab === 'signup' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Nome completo
                    </label>
                    <div className="relative">
                      <UserCheck className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Ex.: Maria Silva"
                        className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        required
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">E-mail</label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="voce@email.com"
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      required
                    />
                  </div>
                </div>

                {tab !== 'magic' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Senha</label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Mínimo 6 caracteres"
                        className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        required
                      />
                    </div>
                  </div>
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
                      ? 'Entrar na minha conta'
                      : tab === 'signup'
                      ? 'Criar minha conta'
                      : 'Enviar link de acesso'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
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

      {/* Section 1: Difficulties of Personal & Family Financial Control */}
      <section id="dificuldades" className="max-w-5xl mx-auto px-4 py-12 space-y-6 scroll-mt-16">
        <div className="max-w-2xl space-y-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-100 text-rose-800 text-[11px] font-bold uppercase tracking-wider">
            O problema real
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Por que controlar as finanças em família costuma ser tão difícil?
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Controlar o próprio dinheiro já exige disciplina — quando envolve mais pessoas na mesma
            casa, os desafios se multiplicam.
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

      {/* Section 2: Advantages of FamiCash */}
      <section className="bg-white border-y border-slate-200/80 py-12 px-4">
        <div className="max-w-5xl mx-auto space-y-6">
          <div className="max-w-2xl space-y-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold uppercase tracking-wider">
              A solução FamiCash
            </span>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
              As vantagens de organizar sua vida e sua família no FamiCash
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Cada recurso foi desenhado para dar tranquilidade financeira sem invadir a privacidade
              de ninguém.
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

      {/* Section 3: How it works + Final CTA */}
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
              Pronto para dar clareza ao dinheiro da sua casa?
            </h3>
            <p className="text-xs sm:text-sm text-emerald-100/80">
              Crie sua conta individual agora ou explore a Família Silva no modo demonstração.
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
    </div>
  );
}
