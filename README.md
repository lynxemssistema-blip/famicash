# FamiCash — Controle Financeiro Pessoal e Familiar (PWA)

Aplicação web progressiva (**Mobile-First / PWA**) de controle financeiro multi-usuário com suporte a **Contas Individuais Privadas** e **Grupos Familiares (Workspaces)**, interface 100% em **Português (Brasil)**, moeda em **Real (`R$`)** e datas em **`DD/MM/AAAA`**.

## Funcionalidades Principais

- **Seletor de Contexto (Workspace Switcher):** Alterne no topo entre **Minha Conta (Individual)** — 100% privada — e qualquer **Grupo Familiar**, ou crie/entre em novos grupos.
- **Dashboard de Realidade Financeira:**
  - **Termômetro Financeiro Mensal** (Receitas Totais vs. Despesas Totais vs. Saldo Disponível).
  - **Semáforo de Realidade** (*Saudável*, *Atenção > 75%*, *Crítico*) baseado no limite mensal definido ou nas receitas do mês.
  - **Metas em Destaque** em carrossel horizontal com barra de progresso e botão rápido para **Contribuir**.
  - **Feed Transparente:** No modo família, exibe o avatar e o nome de quem realizou cada lançamento.
- **Lançamento Rápido (`+`):** Modal otimizado para uso com uma mão, com escolha de destino (Individual, Grupo ou espelhamento simultâneo), tipo (Despesa/Receita), valor numérico, categoria e data.
- **Gestão de Família e Permissões:**
  - Convite por código (`FAM-XXXX`), link direto (`/?invite=FAM-XXXX`) ou **WhatsApp**.
  - Controle granular por integrante: **`can_view_group_balance`** permite ocultar o saldo consolidado e os lançamentos de outros familiares para um membro específico.
- **PWA Ready:** `public/manifest.json`, ícones (`192x192` e `512x512`) e Service Worker (`public/sw.js`).

## Como Executar Localmente

### 1. Instalar dependências e iniciar

```bash
npm install
npm run dev
```

> **Modo Demonstração Automático:** Se `.env` não estiver configurado, o app oferece acesso imediato ao **Modo Demonstração** com a **Família Silva** pré-populada. Na aba **Grupo/Perfil**, você pode alternar instantaneamente entre **Lucas (Patriarca/Admin)**, **Maria (Membro com visão total)** e **Pedro (Membro com saldo consolidado oculto)** para validar todas as regras de permissão.

### 2. Conectar ao Supabase (Backend Real)

1. Crie um projeto no [Supabase](https://supabase.com).
2. No **SQL Editor**, execute todo o script [`supabase/schema.sql`](supabase/schema.sql). Ele cria:
   - As 7 tabelas: `profiles`, `family_groups`, `family_members`, `categories`, `transactions`, `goals`, `goal_contributions`.
   - As funções `SECURITY DEFINER` anti-recursão e RPCs (`join_group_by_invite_code`, `regenerate_invite_code`).
   - Os triggers automáticos (`on_auth_user_created`, `on_family_group_created`, `on_goal_contribution_inserted`, `on_goal_contribution_deleted`).
   - Políticas **RLS (Row Level Security)** rigorosas em todas as tabelas e seed das categorias globais.
3. Copie `.env.example` para `.env` e preencha:

```env
VITE_SUPABASE_URL=https://seu-projeto.supabase.co
VITE_SUPABASE_ANON_KEY=sua-chave-anon-publica
```

4. Execute os testes e o build de produção:

```bash
npm test
npm run build
```
