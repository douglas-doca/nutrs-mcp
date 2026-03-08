import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { queryTable } from '../services/supabase.js';
import { toolResponse, errorResponse, formatBRL } from '../services/formatters.js';

export function registerCardapioTools(server: McpServer) {

  // ============================================
  // 1. RECEITAS - Catálogo com custos
  // ============================================
  server.registerTool(
    "cardapio_receitas",
    {
      title: "Catálogo de Receitas",
      description: `Lista receitas disponíveis com custo por porção calculado.

Filtre por categoria (PP1, PP2, Guarnicao, Salada, etc) ou busque por nome.
Cada receita inclui ingredientes e custo atualizado.

Ideal para "quais receitas de frango temos?" ou "receitas mais baratas de proteína"`,
      inputSchema: {
        categoria: z.string().optional().describe("Categoria: PP1, PP2, Guarnicao, Salada, Sobremesa, Suco"),
        busca: z.string().optional().describe("Buscar por nome da receita"),
        ordem_custo: z.enum(['asc', 'desc']).optional().describe("Ordenar por custo: asc (mais baratas) ou desc (mais caras)"),
        limit: z.number().min(1).max(100).default(30).describe("Máximo de resultados")
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    },
    async ({ categoria, busca, ordem_custo, limit }) => {
      try {
        // Buscar receitas
        const eq: Record<string, unknown> = {};
        if (categoria) eq['categoria'] = categoria;

        let receitas = await queryTable('receitas', {
          eq: Object.keys(eq).length > 0 ? eq : undefined,
          order: ordem_custo
            ? { column: 'custo_por_porcao', ascending: ordem_custo === 'asc' }
            : { column: 'nome', ascending: true },
          limit: busca ? 200 : limit // Se tem busca, pega mais pra filtrar
        });

        // Filtrar por nome se busca informada
        if (busca) {
          const termo = busca.toLowerCase();
          receitas = (receitas as any[]).filter((r: any) =>
            r.nome?.toLowerCase().includes(termo)
          ).slice(0, limit);
        }

        return toolResponse({
          total: (receitas as any[]).length,
          receitas
        }, `🍽️ ${(receitas as any[]).length} receitas encontradas`);
      } catch (err: unknown) {
        return errorResponse((err as Error).message);
      }
    }
  );

  // ============================================
  // 2. CUSTO POR FILIAL - Orçamento
  // ============================================
  server.registerTool(
    "cardapio_custo_filial",
    {
      title: "Custo e Orçamento por Filial",
      description: `Retorna orçamento de custo por refeição de cada filial, por dia da semana.

Tabela custos_filiais: RefCustoTerca, RefCustoQuarta, etc.
Ideal para saber o budget de cada unidade.`,
      inputSchema: {
        filial_id: z.number().optional().describe("ID da filial específica")
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    },
    async ({ filial_id }) => {
      try {
        const eq: Record<string, unknown> = {};
        if (filial_id) eq['filial_id'] = filial_id;

        const custos = await queryTable('custos_filiais', {
          eq: Object.keys(eq).length > 0 ? eq : undefined
        });

        return toolResponse({
          total: (custos as any[]).length,
          custos_filiais: custos
        }, `💲 Orçamento de ${(custos as any[]).length} filiais`);
      } catch (err: unknown) {
        return errorResponse((err as Error).message);
      }
    }
  );

  // ============================================
  // 3. ESTIMATIVA DE PROPOSTA COMERCIAL
  // ============================================
  server.registerTool(
    "cardapio_estimar_proposta",
    {
      title: "Estimar Proposta Comercial",
      description: `Gera estimativa de custo para proposta comercial a prospectos.

Informe: refeições/dia, dias/semana, componentes desejados.
Retorna custo por refeição estimado baseado nos preços reais do sistema.

Ideal para "faça uma estimativa para 200 refeições/dia com 2 proteínas, arroz, feijão, 2 saladas, suco e 2 sobremesas".

NOTA: Esta tool retorna dados estruturados. Para gerar a planilha XLSX formatada, o Claude pode usar os dados retornados + a skill de XLSX.`,
      inputSchema: {
        refeicoes_dia: z.number().min(1).describe("Quantidade de refeições por dia"),
        dias_semana: z.number().min(1).max(7).default(5).describe("Dias por semana (default: 5)"),
        proteinas: z.number().min(1).max(3).default(2).describe("Quantidade de opções de proteína"),
        tem_guarnicao: z.boolean().default(true).describe("Inclui guarnição"),
        saladas: z.number().min(0).max(4).default(2).describe("Quantidade de opções de salada"),
        tem_suco: z.boolean().default(true).describe("Inclui suco"),
        sobremesas: z.number().min(0).max(3).default(1).describe("Quantidade de opções de sobremesa"),
        custo_alvo: z.number().optional().describe("Custo alvo por refeição em R$ (ex: 7.30)")
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    },
    async ({ refeicoes_dia, dias_semana, proteinas, tem_guarnicao, saladas, tem_suco, sobremesas, custo_alvo }) => {
      try {
        // Buscar custos médios por categoria do catálogo de receitas
        const todasReceitas = await queryTable('receitas', {
          select: 'categoria, custo_por_porcao, nome',
          order: { column: 'custo_por_porcao', ascending: true }
        }) as any[];

        // Calcular custo médio por categoria
        const custoCategoria: Record<string, { media: number; min: number; max: number; qtde: number }> = {};
        for (const r of todasReceitas) {
          if (!r.custo_por_porcao || r.custo_por_porcao <= 0) continue;
          const cat = r.categoria || 'outros';
          if (!custoCategoria[cat]) custoCategoria[cat] = { media: 0, min: Infinity, max: 0, qtde: 0 };
          custoCategoria[cat].qtde += 1;
          custoCategoria[cat].min = Math.min(custoCategoria[cat].min, r.custo_por_porcao);
          custoCategoria[cat].max = Math.max(custoCategoria[cat].max, r.custo_por_porcao);
        }
        for (const cat of Object.keys(custoCategoria)) {
          const items = todasReceitas.filter((r: any) => r.categoria === cat && r.custo_por_porcao > 0);
          custoCategoria[cat].media = items.reduce((acc: number, r: any) => acc + r.custo_por_porcao, 0) / items.length;
        }

        // Base fixa (arroz + feijão)
        const custoBase = custoCategoria['Base']?.media || 0.70;

        // Montar composição
        const composicao: Array<{ componente: string; custo_estimado: number; qtde: number }> = [];

        // Base
        composicao.push({ componente: 'Arroz + Feijão (Base)', custo_estimado: custoBase, qtde: 1 });

        // Proteínas
        const custoPP1 = custoCategoria['PP1']?.media || 2.50;
        const custoPP2 = custoCategoria['PP2']?.media || 1.80;
        if (proteinas >= 1) composicao.push({ componente: 'Proteína Principal (PP1)', custo_estimado: custoPP1, qtde: 1 });
        if (proteinas >= 2) composicao.push({ componente: 'Proteína Secundária (PP2)', custo_estimado: custoPP2, qtde: 1 });
        if (proteinas >= 3) composicao.push({ componente: 'Proteína Extra', custo_estimado: (custoPP1 + custoPP2) / 2, qtde: 1 });

        // Guarnição
        if (tem_guarnicao) {
          composicao.push({ componente: 'Guarnição', custo_estimado: custoCategoria['Guarnicao']?.media || 0.80, qtde: 1 });
        }

        // Saladas
        const custoSalada = custoCategoria['Salada']?.media || 0.40;
        if (saladas > 0) {
          composicao.push({ componente: `Salada (${saladas} opções)`, custo_estimado: custoSalada * saladas, qtde: saladas });
        }

        // Suco
        if (tem_suco) {
          composicao.push({ componente: 'Suco', custo_estimado: custoCategoria['Suco']?.media || 0.50, qtde: 1 });
        }

        // Sobremesa
        const custoSobremesa = custoCategoria['Sobremesa']?.media || 0.60;
        if (sobremesas > 0) {
          composicao.push({ componente: `Sobremesa (${sobremesas} opções)`, custo_estimado: custoSobremesa * sobremesas, qtde: sobremesas });
        }

        const custoPorRefeicao = composicao.reduce((acc, c) => acc + c.custo_estimado, 0);
        const refeicoesMes = refeicoes_dia * dias_semana * 4.33; // ~4.33 semanas por mês
        const custoMensal = custoPorRefeicao * refeicoesMes;
        const custoDiario = custoPorRefeicao * refeicoes_dia;
        const custoSemanal = custoDiario * dias_semana;

        return toolResponse({
          parametros: {
            refeicoes_dia,
            dias_semana,
            refeicoes_mes: Math.round(refeicoesMes),
            proteinas,
            guarnicao: tem_guarnicao,
            saladas,
            suco: tem_suco,
            sobremesas,
            custo_alvo: custo_alvo ? formatBRL(custo_alvo) : 'N/A'
          },
          composicao: composicao.map(c => ({
            ...c,
            custo_estimado: formatBRL(c.custo_estimado)
          })),
          estimativa: {
            custo_por_refeicao: formatBRL(custoPorRefeicao),
            custo_diario: formatBRL(custoDiario),
            custo_semanal: formatBRL(custoSemanal),
            custo_mensal: formatBRL(custoMensal),
            dentro_alvo: custo_alvo ? custoPorRefeicao <= custo_alvo : null
          },
          custos_referencia_categorias: Object.entries(custoCategoria).map(([cat, dados]) => ({
            categoria: cat,
            custo_medio: formatBRL(dados.media),
            custo_min: formatBRL(dados.min),
            custo_max: formatBRL(dados.max),
            receitas_disponiveis: dados.qtde
          }))
        }, `📋 Proposta: ${refeicoes_dia} ref/dia × ${dias_semana} dias = ${formatBRL(custoPorRefeicao)}/ref | ${formatBRL(custoMensal)}/mês`);
      } catch (err: unknown) {
        return errorResponse((err as Error).message);
      }
    }
  );
}
