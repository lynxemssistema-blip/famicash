import { useMemo, useState, type FormEvent } from 'react';
import { FolderPlus, Lock, Plus, RotateCcw, Shield, Trash2, Users } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Category, TransactionType } from '../types/database';
import { CATEGORY_ICON_OPTIONS, CategoryIcon } from './CategoryIcon';

export function CategoryManagerPanel() {
  const {
    workspace,
    isSharedGroup,
    categories,
    allWorkspaceCategories,
    hiddenCategoryIds,
    isGroupAdmin,
    isSuperAdmin,
    addCategory,
    removeCategory,
    restoreDefaultCategory,
    showToast,
  } = useApp();

  const isGroup = isSharedGroup;
  const canManage = workspace.type === 'personal' || !isGroup || isGroupAdmin || isSuperAdmin;

  const [activeType, setActiveType] = useState<TransactionType>('expense');
  const [newName, setNewName] = useState('');
  const [newIcon, setNewIcon] = useState('flame');
  const [submitting, setSubmitting] = useState(false);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showHidden, setShowHidden] = useState(false);

  const visibleOfType = useMemo(
    () => categories.filter((c) => c.type === activeType),
    [categories, activeType]
  );

  const hiddenDefaults = useMemo(() => {
    const hiddenSet = new Set(hiddenCategoryIds);
    return allWorkspaceCategories.filter(
      (c) => c.group_id === null && c.user_id === null && hiddenSet.has(c.id)
    );
  }, [allWorkspaceCategories, hiddenCategoryIds]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!canManage || submitting) return;
    if (!newName.trim()) {
      showToast('Digite um nome para a categoria.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await addCategory(newName.trim(), activeType, newIcon);
      setNewName('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao criar categoria.', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmRemove(cat: Category) {
    if (!canManage || busyId) return;
    setBusyId(cat.id);
    try {
      await removeCategory(cat);
      setConfirmRemoveId(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao remover categoria.', 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRestore(categoryId: string) {
    if (!canManage || busyId) return;
    setBusyId(categoryId);
    try {
      await restoreDefaultCategory(categoryId);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao restaurar categoria.', 'error');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="bg-white rounded-3xl border border-slate-100 p-4 space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <FolderPlus className="w-4 h-4 text-emerald-600" />
            <h3 className="text-sm font-bold text-slate-900">Categorias do Espaço</h3>
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Adicione ou remova categorias exclusivas para este ambiente sem afetar outros usuários ou grupos.
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold shrink-0 ${
            isGroup ? 'bg-sky-50 text-sky-700' : 'bg-emerald-50 text-emerald-700'
          }`}
        >
          {isGroup ? <Users className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
          <span className="truncate max-w-[120px]">
            {workspace.type === 'group' ? workspace.group.name : 'Minha Conta'}
          </span>
        </span>
      </div>

      {/* Type Tabs */}
      <div className="grid grid-cols-2 bg-slate-100 p-1 rounded-2xl text-xs font-semibold">
        <button
          type="button"
          onClick={() => {
            setActiveType('expense');
            setConfirmRemoveId(null);
          }}
          className={`py-2 rounded-xl transition-all ${
            activeType === 'expense'
              ? 'bg-white text-rose-700 shadow-xs'
              : 'text-slate-500 hover:text-slate-700'
          }`}
        >
          Despesas ({categories.filter((c) => c.type === 'expense').length})
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveType('income');
            setConfirmRemoveId(null);
          }}
          className={`py-2 rounded-xl transition-all ${
            activeType === 'income'
              ? 'bg-white text-emerald-700 shadow-xs'
              : 'text-slate-500 hover:text-slate-700'
          }`}
        >
          Receitas ({categories.filter((c) => c.type === 'income').length})
        </button>
      </div>

      {/* Add Category Form */}
      {canManage ? (
        <form onSubmit={handleCreate} className="rounded-2xl bg-slate-50 border border-slate-200/70 p-3 space-y-2.5">
          <div className="flex gap-2">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              maxLength={32}
              placeholder={
                activeType === 'expense'
                  ? 'Ex.: Carnes, Bebidas, Carvão, Decoração...'
                  : 'Ex.: Rateio Amigos, Cota Churrasco...'
              }
              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <button
              type="submit"
              disabled={submitting}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1 shrink-0 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{submitting ? '...' : 'Adicionar'}</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {CATEGORY_ICON_OPTIONS.map((opt) => {
              const active = newIcon === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  title={opt.label}
                  onClick={() => setNewIcon(opt.id)}
                  className={`p-2 rounded-xl border shrink-0 transition-all ${
                    active
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                      : 'border-slate-200 bg-white text-slate-500 hover:text-slate-700'
                  }`}
                >
                  <CategoryIcon name={opt.id} className="w-4 h-4" />
                </button>
              );
            })}
          </div>
        </form>
      ) : (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 px-3 py-2.5 text-[11px] text-amber-800 flex items-center gap-2">
          <Shield className="w-4 h-4 shrink-0 text-amber-600" />
          <span>Apenas o administrador deste grupo pode adicionar ou remover categorias.</span>
        </div>
      )}

      {/* Categories List */}
      <div className="space-y-1.5 max-h-64 overflow-y-auto pr-0.5">
        {visibleOfType.length === 0 ? (
          <p className="text-xs text-slate-500 text-center py-4">
            Nenhuma categoria ativa neste tipo. Adicione uma acima.
          </p>
        ) : (
          visibleOfType.map((cat) => {
            const isDefault = cat.group_id === null && cat.user_id === null;
            const confirming = confirmRemoveId === cat.id;

            return (
              <div
                key={cat.id}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-slate-50 border border-slate-100"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                      cat.type === 'expense'
                        ? 'bg-rose-100 text-rose-700'
                        : 'bg-emerald-100 text-emerald-700'
                    }`}
                  >
                    <CategoryIcon name={cat.icon} className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">{cat.name}</p>
                    <p className="text-[10px] text-slate-400">
                      {isDefault
                        ? 'Padrão (remoção apenas neste espaço)'
                        : isGroup
                        ? 'Personalizada do grupo'
                        : 'Personalizada sua'}
                    </p>
                  </div>
                </div>

                {canManage && (
                  confirming ? (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === cat.id}
                        onClick={() => setConfirmRemoveId(null)}
                        className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-semibold text-slate-600"
                      >
                        Não
                      </button>
                      <button
                        type="button"
                        disabled={busyId === cat.id}
                        onClick={() => handleConfirmRemove(cat)}
                        className="px-2 py-1 rounded-lg bg-rose-600 text-[11px] font-bold text-white"
                      >
                        {busyId === cat.id ? '...' : isDefault ? 'Remover' : 'Excluir'}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmRemoveId(cat.id)}
                      aria-label={`Remover categoria ${cat.name}`}
                      title={
                        isDefault
                          ? 'Remover categoria padrão apenas deste espaço'
                          : 'Excluir categoria personalizada'
                      }
                      className="p-1.5 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Hidden Defaults Recovery */}
      {hiddenDefaults.length > 0 && canManage && (
        <div className="pt-1 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setShowHidden((prev) => !prev)}
            className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 inline-flex items-center gap-1"
          >
            <RotateCcw className="w-3 h-3" />
            <span>
              {showHidden ? 'Ocultar' : 'Ver'} categorias padrão removidas ({hiddenDefaults.length})
            </span>
          </button>

          {showHidden && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {hiddenDefaults.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  disabled={busyId === cat.id}
                  onClick={() => handleRestore(cat.id)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-emerald-50 text-slate-700 hover:text-emerald-800 text-[11px] font-semibold transition-colors"
                >
                  <CategoryIcon name={cat.icon} className="w-3.5 h-3.5" />
                  <span>{cat.name}</span>
                  <span className="text-emerald-700 font-bold">• Restaurar</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
