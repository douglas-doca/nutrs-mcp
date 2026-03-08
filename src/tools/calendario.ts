import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { calendarQuery } from '../services/calendar-db.js';
import { toolResponse, errorResponse, formatDate } from '../services/formatters.js';

export function registerCalendarTools(server: McpServer) {

  server.registerTool(
    "calendario_pendentes",
    {
      title: "Tarefas Pendentes e Atrasadas",
      description: `Lista eventos/tarefas pendentes ou atrasadas do calendário NUTRS.`,
      inputSchema: {
        filial_id: z.number().optional().describe("ID da filial para filtrar"),
        categoria_id: z.number().optional().describe("ID da categoria"),
        incluir_atrasados: z.boolean().default(true).describe("Incluir tarefas com prazo vencido"),
        incluir_pendentes: z.boolean().default(true).describe("Incluir tarefas futuras abertas"),
        limit: z.number().min(1).max(100).default(30).describe("Máximo de resultados")
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    },
    async ({ filial_id, categoria_id, incluir_atrasados, incluir_pendentes, limit }) => {
      try {
        const conditions: string[] = [];
        const params: unknown[] = [];
        let paramIdx = 1;

        if (filial_id) {
          conditions.push(`e."filialId" = $${paramIdx++}`);
          params.push(filial_id);
        }
        if (categoria_id) {
          conditions.push(`e."categoriaId" = $${paramIdx++}`);
          params.push(categoria_id);
        }

        const statusConditions: string[] = [];
        if (incluir_atrasados) {
          statusConditions.push(`(e."dataFim" < NOW() AND e.status != 'CONCLUIDO')`);
        }
        if (incluir_pendentes) {
          statusConditions.push(`(e."dataFim" >= NOW() AND e.status IN ('PLANEJADO', 'CONFIRMADO', 'EM_EXECUCAO'))`);
        }

        if (statusConditions.length > 0) {
          conditions.push(`(${statusConditions.join(' OR ')})`);
        }

        const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

        const sql = `
          SELECT e.*,
                 f.nome_fantasia as filial_nome,
                 c.nome as categoria_nome,
                 CASE WHEN e."dataFim" < NOW() AND e.status != 'CONCLUIDO' THEN true ELSE false END as atrasado
          FROM cal_eventos e
          LEFT JOIN filiais f ON f.filial_id::text = e."filialId"
          LEFT JOIN cal_categorias c ON c.id = e."categoriaId"
          ${where}
          ORDER BY atrasado DESC, e."dataFim" ASC
          LIMIT ${limit}
        `;

        const eventos = await calendarQuery(sql, params);
        const atrasados = eventos.filter((e: any) => e.atrasado);
        const pendentes = eventos.filter((e: any) => !e.atrasado);

        return toolResponse({
          resumo: { total: eventos.length, atrasados: atrasados.length, pendentes: pendentes.length },
          atrasados,
          pendentes
        }, atrasados.length > 0
          ? `🚨 ${atrasados.length} tarefas atrasadas + ${pendentes.length} pendentes`
          : `📋 ${pendentes.length} tarefas pendentes`);
      } catch (err: unknown) {
        return errorResponse((err as Error).message);
      }
    }
  );

  server.registerTool(
    "calendario_semana",
    {
      title: "Agenda da Semana",
      description: `Retorna eventos da semana atual ou de uma data de referência.`,
      inputSchema: {
        filial_id: z.number().optional().describe("ID da filial"),
        data_referencia: z.string().optional().describe("Data de referência (YYYY-MM-DD), default = hoje"),
        categoria_id: z.number().optional().describe("ID da categoria para filtrar")
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    },
    async ({ filial_id, data_referencia, categoria_id }) => {
      try {
        const ref = data_referencia || new Date().toISOString().split('T')[0];
        const conditions: string[] = [];
        const params: unknown[] = [ref];
        let paramIdx = 2;

        conditions.push(`e."dataInicio" <= (date_trunc('week', $1::date) + interval '6 days')::date`);
        conditions.push(`e."dataFim" >= date_trunc('week', $1::date)::date`);

        if (filial_id) {
          conditions.push(`e."filialId" = $${paramIdx++}`);
          params.push(filial_id);
        }
        if (categoria_id) {
          conditions.push(`e."categoriaId" = $${paramIdx++}`);
          params.push(categoria_id);
        }

        const where = `WHERE ${conditions.join(' AND ')}`;

        const sql = `
          SELECT e.*,
                 f.nome_fantasia as filial_nome,
                 c.nome as categoria_nome
          FROM cal_eventos e
          LEFT JOIN filiais f ON f.filial_id::text = e."filialId"
          LEFT JOIN cal_categorias c ON c.id = e."categoriaId"
          ${where}
          ORDER BY e."dataInicio" ASC
        `;

        const eventos = await calendarQuery(sql, params);

        const porDia: Record<string, unknown[]> = {};
        for (const e of eventos as any[]) {
          const dia = formatDate(e.dataInicio);
          if (!porDia[dia]) porDia[dia] = [];
          porDia[dia].push(e);
        }

        return toolResponse({
          semana_referencia: ref,
          total_eventos: eventos.length,
          por_dia: porDia,
          eventos
        }, `📅 ${eventos.length} eventos na semana de ${ref}`);
      } catch (err: unknown) {
        return errorResponse((err as Error).message);
      }
    }
  );

  server.registerTool(
    "calendario_stats",
    {
      title: "Estatísticas do Calendário",
      description: `Métricas consolidadas: tarefas concluídas, taxa de conclusão, por categoria, por filial.`,
      inputSchema: {
        data_inicio: z.string().optional().describe("Período início (YYYY-MM-DD)"),
        data_fim: z.string().optional().describe("Período fim (YYYY-MM-DD)"),
        filial_id: z.number().optional().describe("ID da filial")
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    },
    async ({ data_inicio, data_fim, filial_id }) => {
      try {
        const conditions: string[] = [];
        const params: unknown[] = [];
        let paramIdx = 1;

        if (data_inicio) { conditions.push(`e."dataInicio" >= $${paramIdx++}`); params.push(data_inicio); }
        if (data_fim) { conditions.push(`e."dataFim" <= $${paramIdx++}`); params.push(data_fim); }
        if (filial_id) { conditions.push(`e."filialId" = $${paramIdx++}`); params.push(filial_id); }

        const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

        const geral = await calendarQuery(`
          SELECT
            COUNT(*) as total,
            COUNT(*) FILTER (WHERE e.status = 'CONCLUIDO') as concluidos,
            COUNT(*) FILTER (WHERE e.status = 'EM_EXECUCAO') as em_andamento,
            COUNT(*) FILTER (WHERE e.status = 'PLANEJADO') as abertos,
            COUNT(*) FILTER (WHERE e."dataFim" < NOW() AND e.status != 'CONCLUIDO') as atrasados
          FROM cal_eventos e ${where}
        `, params);

        const porCategoria = await calendarQuery(`
          SELECT c.nome as categoria,
            COUNT(*) as total,
            COUNT(*) FILTER (WHERE e.status = 'CONCLUIDO') as concluidos
          FROM cal_eventos e
          LEFT JOIN cal_categorias c ON c.id = e."categoriaId"
          ${where}
          GROUP BY c.nome ORDER BY total DESC
        `, params);

        const porFilial = await calendarQuery(`
          SELECT f.nome_fantasia as filial,
            COUNT(*) as total,
            COUNT(*) FILTER (WHERE e.status = 'CONCLUIDO') as concluidos
          FROM cal_eventos e
          LEFT JOIN filiais f ON f.filial_id::text = e."filialId"
          ${where}
          GROUP BY f.nome_fantasia ORDER BY total DESC
        `, params);

        const stats = geral[0] as any;
        const taxaConclusao = stats.total > 0 ? (stats.concluidos / stats.total * 100) : 0;

        return toolResponse({
          resumo: {
            total: stats.total,
            concluidos: stats.concluidos,
            em_andamento: stats.em_andamento,
            abertos: stats.abertos,
            atrasados: stats.atrasados,
            taxa_conclusao: `${taxaConclusao.toFixed(1)}%`
          },
          por_categoria: porCategoria,
          por_filial: porFilial
        }, `📊 ${stats.total} eventos | ${taxaConclusao.toFixed(1)}% concluídos | ${stats.atrasados} atrasados`);
      } catch (err: unknown) {
        return errorResponse((err as Error).message);
      }
    }
  );
}
