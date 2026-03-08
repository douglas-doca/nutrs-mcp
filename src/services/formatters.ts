// ============================================
// Formatters e helpers compartilhados
// ============================================

export function formatBRL(value: number | null | undefined): string {
  if (value == null) return 'N/A';
  return `R$ ${value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatPercent(value: number | null | undefined): string {
  if (value == null) return 'N/A';
  return `${value.toFixed(1)}%`;
}

export function formatDate(date: string | null | undefined): string {
  if (!date) return 'N/A';
  const d = new Date(date);
  return d.toLocaleDateString('pt-BR');
}

export function formatNumber(value: number | null | undefined): string {
  if (value == null) return '0';
  return value.toLocaleString('pt-BR');
}

export function toolResponse(data: unknown, summary?: string) {
  const text = summary
    ? `${summary}\n\n${JSON.stringify(data, null, 2)}`
    : JSON.stringify(data, null, 2);

  return {
    content: [{ type: "text" as const, text }]
  };
}

export function errorResponse(message: string) {
  return {
    content: [{ type: "text" as const, text: `❌ Erro: ${message}` }],
    isError: true
  };
}

export function truncateResults<T>(items: T[], limit: number = 50): { items: T[]; truncated: boolean; total: number } {
  return {
    items: items.slice(0, limit),
    truncated: items.length > limit,
    total: items.length
  };
}
