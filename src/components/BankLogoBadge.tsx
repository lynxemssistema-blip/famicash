export function BankLogoBadge({ bankName }: { bankName: string }) {
  const n = bankName.toLowerCase();
  let bg = 'bg-slate-700 text-white';
  let label = bankName.slice(0, 2).toUpperCase() || 'BK';

  if (n.includes('nubank') || n.includes('nu ')) {
    bg = 'bg-purple-700 text-white';
    label = 'NU';
  } else if (n.includes('c6')) {
    bg = 'bg-slate-900 text-white';
    label = 'C6';
  } else if (n.includes('itaú') || n.includes('itau')) {
    bg = 'bg-orange-500 text-white';
    label = 'IT';
  } else if (n.includes('brasil') || n === 'bb') {
    bg = 'bg-amber-400 text-blue-950';
    label = 'BB';
  } else if (n.includes('inter')) {
    bg = 'bg-orange-600 text-white';
    label = 'IN';
  } else if (n.includes('bradesco')) {
    bg = 'bg-rose-600 text-white';
    label = 'BR';
  } else if (n.includes('santander')) {
    bg = 'bg-red-600 text-white';
    label = 'ST';
  } else if (n.includes('caixa')) {
    bg = 'bg-blue-700 text-white';
    label = 'CX';
  }

  return (
    <span
      className={`w-8 h-8 rounded-xl ${bg} text-[11px] font-extrabold flex items-center justify-center shrink-0`}
    >
      {label}
    </span>
  );
}
