import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { queryTable, queryView, rpcCall } from '../services/supabase.js';
import { toolResponse, errorResponse, formatBRL, formatPercent, formatDate, formatNumber } from '../services/formatters.js';

export function registerRadarTools(server: McpServer) {

  // ============================================
  // 1. RADAR DASHBOARD - Visão executiva
  // ============================================
  server.registerTool(
    "radar_dashboard",
    {
      title: "Dashboard do Radar NUTRS",
      description: `Visão executiva do Radar de operações NUTRS. Retorna ciclos recentes com métricas consolidadas: eficiência, custo/refeição, variação, tendência.
      
Sem parâmetros retorna os 20 ciclos mais recentes de todas as filiais.
Use filial_id para filtrar uma unidade específica.
Use semana_de/semana_ate para filtrar período.

Dados vêm da view rd-view-dashboard que cruza ciclos + filiais + métricas.`,
      inputSchema: {
        filial_id: z.number().optional().describe("ID da filial para filtrar"),
        semana_de: z.string().optional().describe("Filtro: ciclos a partir desta data (YYYY-MM-DD)"),
        semana_ate: z.string().optional().describe("Filtro: ciclos até esta data (YYYY-MM-DD)"),
        limit: z.number().min(1).max(100).default(20).describe("Máximo de resultados")
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    },
    async ({ filial_id, semana_de, semana_ate, limit }) => {
      try {
        const options: Record<string, unknown> = {};
        const eq: Record<string, unknown> = {};
        const gte: Record<string, string> = {};
        const lte: Record<string, string> = {};

        if (filial_id) eq['filial_id'] = filial_id;
        if (semana_de) gte['semana_de'] = semana_de;
        if (semana_ate) lte['semana_de'] = semana_ate;

        const ciclos = await queryView('rd-view-dashboard', {
          eq: Object.keys(eq).length > 0 ? eq : undefined,
          gte: Object.keys(gte).length > 0 ? gte : undefined,
          lte: Object.keys(lte).length > 0 ? lte : undefined,
          order: { column: 'semana_de', ascending: false },
          limit
        });

        const totalCiclos = ciclos.length;
        const concluidos = ciclos.filter((c: any) => c.status === 'concluido').length;
        const emAndamento = ciclos.filter((c: any) => c.status === 'em_andamento').length;

        const comMetricas = ciclos.filter((c: any) => c.eficiencia_producao != null);
        const eficienciaMedia = comMetricas.length > 0
          ? comMetricas.reduce((acc: number, c: any) => acc + (c.eficiencia_producao || 0), 0) / comMetricas.length
          : null;

        const custoMedioRefeicao = comMetricas.length > 0
          ? comMetricas.reduce((acc: number, c: any) => acc + (c.custo_por_refeicao_real || 0), 0) / comMetricas.length
          : null;

        return toolResponse({
          resumo: {
            total_ciclos: totalCiclos,
            concluidos,
            emAndamento,
            eficiencia_media: eficienciaMedia ? formatPercent(eficienciaMedia) : 'N/A',
            custo_medio_refeicao: custoMedioRefeicao ? formatBRL(custoMedioRefeicao) : 'N/A'
          },
          ciclos
        }, `📊 Dashboard Radar: ${totalCiclos} ciclos encontrados`);
      } catch (err: unknown) {
        return errorResponse((err as Error).message);
      }
    }
  );

  // ============================================
  // 2. CICLO STATUS - Detalhes de um ciclo
  // ============================================
  server.registerTool(
    "radar_ciclo_detalhe",
    {
      title: "Detalhe de Ciclo",
      description: `Retorna dados completos de um ciclo específico: diários, itens solicitados, acréscimos, pedidos de compra e métricas.
      
Use solicitacao_compra_id para buscar um ciclo específico.
OU use filial_id + semana_de para encontrar o ciclo de uma filial em uma semana.

Ideal para perguntas como "como foi o ciclo da filial X na semana Y?"`,
      inputSchema: {
        solicitacao_compra_id: z.number().optional().describe("ID da solicitação de compra (ciclo)"),
        filial_id: z.number().optional().describe("ID da filial"),
        semana_de: z.string().optional().describe("Data início da semana (YYYY-MM-DD)")
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    },
    async ({ solicitacao_compra_id, filial_id, semana_de }) => {
      try {
        // Encontrar o ciclo
        let ciclos;
        if (solicitacao_compra_id) {
          ciclos = await queryView('rd-view-dashboard', {
            eq: { solicitacao_compra_id }
          });
        } else if (filial_id && semana_de) {
          ciclos = await queryView('rd-view-dashboard', {
            eq: { filial_id },
            gte: { semana_de },
            limit: 1
          });
        } else {
          return errorResponse('Informe solicitacao_compra_id OU filial_id + semana_de');
        }

        if (!ciclos.length) return errorResponse('Ciclo não encontrado');
        const ciclo = ciclos[0] as any;
        const cicloId = ciclo.solicitacao_compra_id;

        // Buscar dados relacionados em paralelo
        const [diarios, itens, acrescimos, pedidos] = await Promise.all([
          queryTable('rd-diarios', { eq: { solicitacao_compra_id: cicloId }, order: { column: 'data', ascending: true } }),
          queryTable('rd-solicitacao-itens', { eq: { solicitacao_compra_id: cicloId } }),
          queryView('rd-view-acrescimos', { eq: { solicitacao_compra_id: cicloId } }),
          queryTable('rd-pedidos-compra', { eq: { solicitacao_compra_id: cicloId } })
        ]);

        // Para cada pedido, buscar itens
        const pedidosComItens = await Promise.all(
          (pedidos as any[]).map(async (p: any) => {
            const pedidoItens = await queryTable('rd-pedidos-compra-itens', {
              eq: { pedido_compra_id: p.pedido_compra_id }
            });
            return { ...p, itens: pedidoItens };
          })
        );

        const totalCompras = (pedidos as any[]).reduce((acc: number, p: any) => acc + (p.valor_total || 0), 0);
        const totalEconomia = (pedidos as any[]).reduce((acc: number, p: any) => acc + (p.economia_cotacao || 0), 0);

        return toolResponse({
          ciclo,
          diarios: { total: (diarios as any[]).length, registros: diarios },
          itens_solicitados: { total: (itens as any[]).length, registros: itens },
          acrescimos: { total: (acrescimos as any[]).length, registros: acrescimos },
          pedidos_compra: {
            total: (pedidos as any[]).length,
            valor_total: formatBRL(totalCompras),
            economia_total: formatBRL(totalEconomia),
            registros: pedidosComItens
          }
        }, `📋 Ciclo ${ciclo.filial_nome} | ${formatDate(ciclo.semana_de)} a ${formatDate(ciclo.semana_ate)}`);
      } catch (err: unknown) {
        return errorResponse((err as Error).message);
      }
    }
  );

  // ============================================
  // 3. DIÁRIOS - Dados dia a dia
  // ============================================
  server.registerTool(
    "radar_diarios",
    {
      title: "Diários do Radar",
      description: `Retorna dados diários de refeições: planejado vs realizado, eficiência, custo.
      
Filtre por filial e/ou período. Ideal para análise dia a dia.
Campos calculados: eficiencia (realizado/planejado), custo_realizado.`,
      inputSchema: {
        filial_id: z.number().optional().describe("ID da filial"),
        data_inicio: z.string().optional().describe("Data início (YYYY-MM-DD)"),
        data_fim: z.string().optional().describe("Data fim (YYYY-MM-DD)"),
        solicitacao_compra_id: z.number().optional().describe("ID do ciclo específico"),
        limit: z.number().min(1).max(200).default(50).describe("Máximo de resultados")
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    },
    async ({ filial_id, data_inicio, data_fim, solicitacao_compra_id, limit }) => {
      try {
        const eq: Record<string, unknown> = {};
        const gte: Record<string, string> = {};
        const lte: Record<string, string> = {};

        if (filial_id) eq['filial_id'] = filial_id;
        if (solicitacao_compra_id) eq['solicitacao_compra_id'] = solicitacao_compra_id;
        if (data_inicio) gte['data'] = data_inicio;
        if (data_fim) lte['data'] = data_fim;

        const diarios = await queryView('rd-view-diarios', {
          eq: Object.keys(eq).length > 0 ? eq : undefined,
          gte: Object.keys(gte).length > 0 ? gte : undefined,
          lte: Object.keys(lte).length > 0 ? lte : undefined,
          order: { column: 'data', ascending: false },
          limit
        });

        const totalPlanejado = (diarios as any[]).reduce((acc: number, d: any) => acc + (d.qtde_planejada || 0), 0);
        const totalRealizado = (diarios as any[]).reduce((acc: number, d: any) => acc + (d.qtde_realizada || 0), 0);
        const eficienciaGeral = totalPlanejado > 0 ? (totalRealizado / totalPlanejado * 100) : 0;

        return toolResponse({
          resumo: {
            dias: (diarios as any[]).length,
            total_planejado: formatNumber(totalPlanejado),
            total_realizado: formatNumber(totalRealizado),
            eficiencia_geral: formatPercent(eficienciaGeral)
          },
          diarios
        }, `📅 ${(diarios as any[]).length} registros diários`);
      } catch (err: unknown) {
        return errorResponse((err as Error).message);
      }
    }
  );

  // ============================================
  // 4. ACRÉSCIMOS - Pedidos extras
  // ============================================
  server.registerTool(
    "radar_acrescimos",
    {
      title: "Acréscimos e Pedidos Extras",
      description: `Lista acréscimos (pedidos extras fora do planejamento). 
Alta taxa de acréscimo indica problema no planejamento.

Retorna produto, quantidade, data, filial. Faz JOIN com produtos_mercado para nome e categoria.`,
      inputSchema: {
        filial_id: z.number().optional().describe("ID da filial"),
        data_inicio: z.string().optional().describe("Data início (YYYY-MM-DD)"),
        data_fim: z.string().optional().describe("Data fim (YYYY-MM-DD)"),
        solicitacao_compra_id: z.number().optional().describe("ID do ciclo específico"),
        limit: z.number().min(1).max(200).default(50).describe("Máximo de resultados")
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    },
    async ({ filial_id, data_inicio, data_fim, solicitacao_compra_id, limit }) => {
      try {
        const eq: Record<string, unknown> = {};
        const gte: Record<string, string> = {};
        const lte: Record<string, string> = {};

        if (filial_id) eq['filial_id'] = filial_id;
        if (solicitacao_compra_id) eq['solicitacao_compra_id'] = solicitacao_compra_id;
        if (data_inicio) gte['data'] = data_inicio;
        if (data_fim) lte['data'] = data_fim;

        const acrescimos = await queryView('rd-view-acrescimos', {
          eq: Object.keys(eq).length > 0 ? eq : undefined,
          gte: Object.keys(gte).length > 0 ? gte : undefined,
          lte: Object.keys(lte).length > 0 ? lte : undefined,
          order: { column: 'data', ascending: false },
          limit
        });

        const totalItens = (acrescimos as any[]).length;

        // Agrupar por produto para ranking
        const porProduto: Record<string, { nome: string; qtde: number; vezes: number }> = {};
        for (const a of acrescimos as any[]) {
          const key = a.produto_mercado_id || a.descricao || 'desconhecido';
          if (!porProduto[key]) {
            porProduto[key] = { nome: a.produto_nome || a.descricao || key, qtde: 0, vezes: 0 };
          }
          porProduto[key].qtde += a.quantidade || 0;
          porProduto[key].vezes += 1;
        }

        const ranking = Object.values(porProduto)
          .sort((a, b) => b.vezes - a.vezes)
          .slice(0, 10);

        return toolResponse({
          resumo: {
            total_acrescimos: totalItens,
            produtos_diferentes: Object.keys(porProduto).length
          },
          top_10_produtos: ranking,
          acrescimos
        }, `📦 ${totalItens} acréscimos encontrados`);
      } catch (err: unknown) {
        return errorResponse((err as Error).message);
      }
    }
  );

  // ============================================
  // 5. ECONOMIA - Relatório de savings
  // ============================================
  server.registerTool(
    "radar_economia",
    {
      title: "Relatório de Economia nas Compras",
      description: `Relatório de economia obtida nas negociações de compra.
      
Compara valor cotado vs valor comprado dos pedidos de compra.
Campo economia_cotacao é calculado automaticamente (GENERATED).

Ideal para responder "quanto economizamos esse mês?" ou "qual fornecedor deu melhor preço?"`,
      inputSchema: {
        filial_id: z.number().optional().describe("ID da filial"),
        data_inicio: z.string().optional().describe("Data início (YYYY-MM-DD)"),
        data_fim: z.string().optional().describe("Data fim (YYYY-MM-DD)"),
        limit: z.number().min(1).max(200).default(50).describe("Máximo de resultados")
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    },
    async ({ filial_id, data_inicio, data_fim, limit }) => {
      try {
        const eq: Record<string, unknown> = {};
        const gte: Record<string, string> = {};
        const lte: Record<string, string> = {};

        if (filial_id) eq['filial_id'] = filial_id;
        if (data_inicio) gte['data_compra'] = data_inicio;
        if (data_fim) lte['data_compra'] = data_fim;

        const pedidos = await queryTable('rd-pedidos-compra', {
          eq: Object.keys(eq).length > 0 ? eq : undefined,
          gte: Object.keys(gte).length > 0 ? gte : undefined,
          lte: Object.keys(lte).length > 0 ? lte : undefined,
          order: { column: 'data_compra', ascending: false },
          limit
        });

        const totalCompras = (pedidos as any[]).reduce((acc: number, p: any) => acc + (p.valor_total || 0), 0);
        const totalEconomia = (pedidos as any[]).reduce((acc: number, p: any) => acc + (p.economia_cotacao || 0), 0);
        const percentEconomia = totalCompras > 0 ? (totalEconomia / (totalCompras + totalEconomia)) * 100 : 0;

        // Agrupar por fornecedor
        const porFornecedor: Record<string, { nome: string; total: number; economia: number; pedidos: number }> = {};
        for (const p of pedidos as any[]) {
          const key = p.fornecedor_nome || p.fornecedor_id || 'desconhecido';
          if (!porFornecedor[key]) {
            porFornecedor[key] = { nome: key, total: 0, economia: 0, pedidos: 0 };
          }
          porFornecedor[key].total += p.valor_total || 0;
          porFornecedor[key].economia += p.economia_cotacao || 0;
          porFornecedor[key].pedidos += 1;
        }

        const rankingFornecedores = Object.values(porFornecedor)
          .sort((a, b) => b.economia - a.economia);

        return toolResponse({
          resumo: {
            total_pedidos: (pedidos as any[]).length,
            valor_total_compras: formatBRL(totalCompras),
            economia_total: formatBRL(totalEconomia),
            percentual_economia: formatPercent(percentEconomia)
          },
          por_fornecedor: rankingFornecedores.map(f => ({
            ...f,
            total: formatBRL(f.total),
            economia: formatBRL(f.economia)
          })),
          pedidos
        }, `💰 Economia total: ${formatBRL(totalEconomia)} (${formatPercent(percentEconomia)})`);
      } catch (err: unknown) {
        return errorResponse((err as Error).message);
      }
    }
  );

  // ============================================
  // 6. PEDIDOS DE COMPRA - Ordens de compra
  // ============================================
  server.registerTool(
    "radar_pedidos_compra",
    {
      title: "Pedidos de Compra",
      description: `Lista pedidos/ordens de compra com detalhes: fornecedor, valor, itens, condição de pagamento.

Use para ver o que foi comprado, de quem, a quanto. Inclui itens detalhados se include_itens=true.`,
      inputSchema: {
        filial_id: z.number().optional().describe("ID da filial"),
        solicitacao_compra_id: z.number().optional().describe("ID do ciclo"),
        data_inicio: z.string().optional().describe("Data início (YYYY-MM-DD)"),
        data_fim: z.string().optional().describe("Data fim (YYYY-MM-DD)"),
        include_itens: z.boolean().default(false).describe("Incluir itens detalhados de cada pedido"),
        limit: z.number().min(1).max(100).default(30).describe("Máximo de resultados")
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    },
    async ({ filial_id, solicitacao_compra_id, data_inicio, data_fim, include_itens, limit }) => {
      try {
        const eq: Record<string, unknown> = {};
        const gte: Record<string, string> = {};
        const lte: Record<string, string> = {};

        if (filial_id) eq['filial_id'] = filial_id;
        if (solicitacao_compra_id) eq['solicitacao_compra_id'] = solicitacao_compra_id;
        if (data_inicio) gte['data_compra'] = data_inicio;
        if (data_fim) lte['data_compra'] = data_fim;

        const pedidos = await queryTable('rd-pedidos-compra', {
          eq: Object.keys(eq).length > 0 ? eq : undefined,
          gte: Object.keys(gte).length > 0 ? gte : undefined,
          lte: Object.keys(lte).length > 0 ? lte : undefined,
          order: { column: 'data_compra', ascending: false },
          limit
        });

        let resultado = pedidos;

        if (include_itens) {
          resultado = await Promise.all(
            (pedidos as any[]).map(async (p: any) => {
              const itens = await queryTable('rd-pedidos-compra-itens', {
                eq: { pedido_compra_id: p.pedido_compra_id }
              });
              return { ...p, itens };
            })
          );
        }

        return toolResponse({
          total: (pedidos as any[]).length,
          pedidos: resultado
        }, `🛒 ${(pedidos as any[]).length} pedidos de compra`);
      } catch (err: unknown) {
        return errorResponse((err as Error).message);
      }
    }
  );

  // ============================================
  // 7. DUPLICATAS - Financeiro
  // ============================================
  server.registerTool(
    "radar_duplicatas",
    {
      title: "Duplicatas e Financeiro",
      description: `Lista duplicatas (faturas) dos pedidos de compra: valores, vencimentos, status de pagamento.

Use para controle financeiro e fluxo de caixa.`,
      inputSchema: {
        pedido_compra_id: z.number().optional().describe("ID do pedido de compra"),
        data_vencimento_inicio: z.string().optional().describe("Vencimento a partir de (YYYY-MM-DD)"),
        data_vencimento_fim: z.string().optional().describe("Vencimento até (YYYY-MM-DD)"),
        limit: z.number().min(1).max(200).default(50).describe("Máximo de resultados")
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    },
    async ({ pedido_compra_id, data_vencimento_inicio, data_vencimento_fim, limit }) => {
      try {
        const eq: Record<string, unknown> = {};
        const gte: Record<string, string> = {};
        const lte: Record<string, string> = {};

        if (pedido_compra_id) eq['pedido_compra_id'] = pedido_compra_id;
        if (data_vencimento_inicio) gte['data_vencimento'] = data_vencimento_inicio;
        if (data_vencimento_fim) lte['data_vencimento'] = data_vencimento_fim;

        const duplicatas = await queryTable('rd-duplicatas', {
          eq: Object.keys(eq).length > 0 ? eq : undefined,
          gte: Object.keys(gte).length > 0 ? gte : undefined,
          lte: Object.keys(lte).length > 0 ? lte : undefined,
          order: { column: 'data_vencimento', ascending: true },
          limit
        });

        const totalValor = (duplicatas as any[]).reduce((acc: number, d: any) => acc + (d.valor || 0), 0);

        return toolResponse({
          resumo: {
            total_duplicatas: (duplicatas as any[]).length,
            valor_total: formatBRL(totalValor)
          },
          duplicatas
        }, `💳 ${(duplicatas as any[]).length} duplicatas | Total: ${formatBRL(totalValor)}`);
      } catch (err: unknown) {
        return errorResponse((err as Error).message);
      }
    }
  );

  // ============================================
  // 8. MÉTRICAS - Recalcular
  // ============================================
  server.registerTool(
    "radar_recalcular_metricas",
    {
      title: "Recalcular Métricas",
      description: `Recalcula métricas de um ciclo ou de todos os ciclos.

Use para atualizar o cache de indicadores após sync de dados.
Com ciclo_id: recalcula apenas um ciclo.
Sem ciclo_id: recalcula todos.`,
      inputSchema: {
        solicitacao_compra_id: z.number().optional().describe("ID do ciclo (se vazio, recalcula todos)")
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    },
    async ({ solicitacao_compra_id }) => {
      try {
        if (solicitacao_compra_id) {
          await rpcCall('rd-recalcular-metricas', { p_solicitacao_compra_id: solicitacao_compra_id });
          return toolResponse({ recalculado: solicitacao_compra_id }, `✅ Métricas recalculadas para ciclo ${solicitacao_compra_id}`);
        } else {
          await rpcCall('rd-recalcular-todas-metricas');
          return toolResponse({ recalculado: 'todos' }, '✅ Todas as métricas recalculadas');
        }
      } catch (err: unknown) {
        return errorResponse((err as Error).message);
      }
    }
  );

  // ============================================
  // 9. FILIAIS - Lista de unidades
  // ============================================
  server.registerTool(
    "radar_filiais",
    {
      title: "Lista de Filiais",
      description: `Retorna lista de filiais NUTRS com nome, cidade, tipo.
Use para descobrir IDs de filiais antes de filtrar outros dados.`,
      inputSchema: {
        ativa: z.boolean().optional().describe("Filtrar apenas filiais ativas")
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    },
    async ({ ativa }) => {
      try {
        const eq: Record<string, unknown> = {};
        if (ativa !== undefined) eq['ativa'] = ativa;

        const filiais = await queryTable('filiais', {
          eq: Object.keys(eq).length > 0 ? eq : undefined,
          order: { column: 'nome', ascending: true }
        });

        return toolResponse({
          total: (filiais as any[]).length,
          filiais
        }, `🏢 ${(filiais as any[]).length} filiais`);
      } catch (err: unknown) {
        return errorResponse((err as Error).message);
      }
    }
  );

  // ============================================
  // 10. ALERTAS - Indicadores críticos
  // ============================================
  server.registerTool(
    "radar_alertas",
    {
      title: "Alertas e Indicadores Críticos",
      description: `Verifica condições de alerta no Radar NUTRS:
- Ciclos com eficiência abaixo de 85%
- Ciclos com variação de custo acima de 15%
- Ciclos com alta taxa de acréscimo
- Tendências em declínio

Retorna lista de alertas prioritizados.`,
      inputSchema: {
        dias: z.number().min(1).max(90).default(30).describe("Analisar últimos N dias")
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    },
    async ({ dias }) => {
      try {
        const dataLimite = new Date();
        dataLimite.setDate(dataLimite.getDate() - dias);
        const dataStr = dataLimite.toISOString().split('T')[0];

        const ciclos = await queryView('rd-view-dashboard', {
          gte: { semana_de: dataStr },
          order: { column: 'semana_de', ascending: false }
        });

        const alertas: Array<{ tipo: string; severidade: string; mensagem: string; ciclo: unknown }> = [];

        for (const c of ciclos as any[]) {
          if (c.eficiencia_producao != null && c.eficiencia_producao < 85) {
            alertas.push({
              tipo: 'eficiencia_baixa',
              severidade: c.eficiencia_producao < 70 ? 'critico' : 'aviso',
              mensagem: `${c.filial_nome}: eficiência ${formatPercent(c.eficiencia_producao)} (semana ${formatDate(c.semana_de)})`,
              ciclo: c
            });
          }

          if (c.variacao_custo != null && Math.abs(c.variacao_custo) > 15) {
            alertas.push({
              tipo: 'variacao_custo_alta',
              severidade: Math.abs(c.variacao_custo) > 25 ? 'critico' : 'aviso',
              mensagem: `${c.filial_nome}: variação de custo ${formatPercent(c.variacao_custo)} (semana ${formatDate(c.semana_de)})`,
              ciclo: c
            });
          }

          if (c.total_acrescimos != null && c.total_acrescimos > 5) {
            alertas.push({
              tipo: 'acrescimos_altos',
              severidade: c.total_acrescimos > 10 ? 'critico' : 'aviso',
              mensagem: `${c.filial_nome}: ${c.total_acrescimos} acréscimos (semana ${formatDate(c.semana_de)})`,
              ciclo: c
            });
          }

          if (c.trend_direction === 'declining') {
            alertas.push({
              tipo: 'tendencia_declinio',
              severidade: 'aviso',
              mensagem: `${c.filial_nome}: tendência em declínio (semana ${formatDate(c.semana_de)})`,
              ciclo: c
            });
          }
        }

        // Ordenar por severidade
        alertas.sort((a, b) => {
          const sev = { critico: 0, aviso: 1, info: 2 };
          return (sev[a.severidade as keyof typeof sev] || 2) - (sev[b.severidade as keyof typeof sev] || 2);
        });

        const criticos = alertas.filter(a => a.severidade === 'critico').length;
        const avisos = alertas.filter(a => a.severidade === 'aviso').length;

        return toolResponse({
          resumo: {
            total_alertas: alertas.length,
            criticos,
            avisos,
            periodo: `últimos ${dias} dias`
          },
          alertas
        }, criticos > 0
          ? `🚨 ${criticos} alertas críticos + ${avisos} avisos`
          : avisos > 0
            ? `⚠️ ${avisos} avisos encontrados`
            : '✅ Nenhum alerta — tudo operando normalmente');
      } catch (err: unknown) {
        return errorResponse((err as Error).message);
      }
    }
  );
}
