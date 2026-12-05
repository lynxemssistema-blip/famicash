import { FileText, Lock, ShieldCheck, X } from 'lucide-react';
import { CONTROLLER_NAME, DPO_CONTACT_EMAIL, LEGAL_TERMS_VERSION } from '../lib/lgpd';

export type LegalModalTab = 'privacy' | 'terms';

interface PrivacyTermsModalProps {
  open: boolean;
  tab: LegalModalTab;
  onChangeTab: (tab: LegalModalTab) => void;
  onClose: () => void;
}

export function PrivacyTermsModal({
  open,
  tab,
  onChangeTab,
  onClose,
}: PrivacyTermsModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/65 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90dvh] bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Header */}
        <div className="shrink-0 px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-900 text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-2xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-emerald-300" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold truncate">
                Privacidade, Segurança &amp; LGPD
              </h2>
              <p className="text-[11px] text-slate-300 truncate">
                Versão {LEGAL_TERMS_VERSION} • Lei nº 13.709/2018
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar política de privacidade e termos"
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="shrink-0 px-5 pt-3">
          <div className="grid grid-cols-2 bg-slate-100 p-1 rounded-2xl text-xs font-bold">
            <button
              type="button"
              onClick={() => onChangeTab('privacy')}
              className={`py-2 px-2 rounded-xl flex items-center justify-center gap-1.5 transition-all ${
                tab === 'privacy'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <Lock className="w-3.5 h-3.5 text-emerald-600" />
              <span>Política de Privacidade</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeTab('terms')}
              className={`py-2 px-2 rounded-xl flex items-center justify-center gap-1.5 transition-all ${
                tab === 'terms'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <FileText className="w-3.5 h-3.5 text-sky-600" />
              <span>Termos de Uso</span>
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3 text-xs text-slate-700 leading-relaxed">
          {tab === 'privacy' ? (
            <>
              <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3 text-emerald-950">
                <p className="font-bold">Controlador &amp; Encarregado (DPO)</p>
                <p className="mt-0.5">
                  Controlador: <strong>{CONTROLLER_NAME}</strong> • Canal do Encarregado (DPO) para
                  requisições LGPD:{' '}
                  <a
                    href={`mailto:${DPO_CONTACT_EMAIL}`}
                    className="font-bold text-emerald-800 underline"
                  >
                    {DPO_CONTACT_EMAIL}
                  </a>
                </p>
              </div>

              <div className="space-y-1">
                <h3 className="font-extrabold text-slate-900">1. Quais dados coletamos e para quê</h3>
                <ul className="list-disc pl-4 space-y-1">
                  <li>
                    <strong>Cadastro e Autenticação:</strong> nome e e-mail (para criar sua conta,
                    recuperar senha e gerenciar grupos autorizados por você).
                  </li>
                  <li>
                    <strong>Dados Financeiros:</strong> receitas, despesas, contas bancárias,
                    extratos (CSV/OFX/PDF/ZIP), metas e fotos de comprovantes enviadas por você —
                    estritamente isolados entre suas <strong>Contas Individuais (privadas)</strong>{' '}
                    e seus <strong>Grupos</strong> via Row Level Security (RLS).
                  </li>
                  <li>
                    <strong>Cobrança e NF (quando você assina):</strong> CPF/CNPJ e telefone
                    opcional para emissão de assinatura Pix/Cartão junto ao gateway Asaas.
                  </li>
                </ul>
              </div>

              <div className="space-y-1">
                <h3 className="font-extrabold text-slate-900">
                  2. Bases Legais e Processadores (Art. 7º e Art. 33)
                </h3>
                <p>
                  Tratamos seus dados com base no seu <strong>consentimento explícito</strong>, na{' '}
                  <strong>execução de contrato</strong> e no cumprimento de obrigações legais. Para
                  operar o serviço, contamos com operadores sob sigilo e criptografia em trânsito
                  (HTTPS/TLS): <strong>Supabase</strong> (banco de dados PostgreSQL e storage
                  privado), <strong>Asaas</strong> (pagamentos no Brasil),{' '}
                  <strong>Hostinger</strong> (hospedagem web e SMTP) e{' '}
                  <strong>Google Gemini API</strong> (exclusivamente quando você aciona a leitura
                  por IA de uma foto ou extrato PDF). Seus dados não são vendidos nem compartilhados
                  para fins publicitários.
                </p>
              </div>

              <div className="space-y-1">
                <h3 className="font-extrabold text-slate-900">3. Segurança e Minimização</h3>
                <p>
                  Senhas são protegidas por hash seguro no Supabase Auth; arquivos CSV/OFX/ZIP são
                  processados localmente no navegador (e senhas de arquivos ZIP nunca saem do seu
                  dispositivo); comprovantes em nuvem usam URLs assinadas temporárias; integrantes de
                  um mesmo grupo não têm acesso ao seu e-mail, dados bancários pessoais nem dados de
                  cobranca.
                </p>
              </div>

              <div className="space-y-1">
                <h3 className="font-extrabold text-slate-900">
                  4. Seus Direitos como Titular (Art. 18 da LGPD)
                </h3>
                <p>
                  A qualquer momento, na aba <strong>Perfil &rarr; Privacidade &amp; LGPD</strong>,
                  você pode: (i) consultar e corrigir seus dados; (ii) baixar uma cópia completa em
                  formato <strong>JSON</strong> (portabilidade); e (iii) solicitar a{' '}
                  <strong>exclusão definitiva da sua conta e dados pessoais</strong>.
                </p>
              </div>
            </>
          ) : (
            <>
              <div className="space-y-1">
                <h3 className="font-extrabold text-slate-900">1. Objeto do FamiCash</h3>
                <p>
                  O <strong>FamiCash</strong> é uma ferramenta de organização financeira pessoal,
                  familiar e de grupos (festas, churrascos, viagens e eventos). O aplicativo não
                  constitui instituição financeira nem consultoria contábil ou jurídica.
                </p>
              </div>

              <div className="space-y-1">
                <h3 className="font-extrabold text-slate-900">
                  2. Responsabilidade sobre Contas e Grupos
                </h3>
                <p>
                  Você é responsável pela confidencialidade das suas credenciais e pelos códigos de
                  convite compartilhados para seus grupos. Ao ingressar em um grupo compartilhado,
                  os lançamentos cadastrados naquele espaço ficam visíveis ao administrador e aos
                  demais integrantes conforme as permissões configuradas. Suas contas individuais
                  permanecem inacessíveis a terceiros.
                </p>
              </div>

              <div className="space-y-1">
                <h3 className="font-extrabold text-slate-900">
                  3. Planos Grátis, Assinaturas Individuais e Pacotes de Grupo
                </h3>
                <p>
                  Novas contas iniciam na Versão Grátis ativa. Assinaturas pagas (Pro Individual ou
                  Pacotes de Grupo para 2, 5, 15 ou 50 pessoas, mensais ou anuais) são processadas
                  via Asaas e podem ter a renovação automática cancelada pelo assinante ou
                  administrador diretamente no aplicativo, permanecendo ativas até o término do
                  ciclo já pago.
                </p>
              </div>

              <div className="space-y-1">
                <h3 className="font-extrabold text-slate-900">4. Contato</h3>
                <p>
                  Dúvidas ou solicitações podem ser encaminhadas para{' '}
                  <a
                    href={`mailto:${DPO_CONTACT_EMAIL}`}
                    className="font-bold text-emerald-700 underline"
                  >
                    {DPO_CONTACT_EMAIL}
                  </a>
                  .
                </p>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 px-5 py-3 border-t border-slate-100 bg-slate-50 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
          >
            Entendi e Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
