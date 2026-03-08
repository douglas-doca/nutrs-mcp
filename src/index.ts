import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import express, { Request, Response, NextFunction } from 'express';
import Anthropic from '@anthropic-ai/sdk';
import { createRemoteJWKSet, jwtVerify } from 'jose';

import { registerRadarTools } from './tools/radar.js';
import { registerCalendarTools } from './tools/calendario.js';
import { registerCardapioTools } from './tools/cardapio.js';
import { calendarQuery } from './services/calendar-db.js';

// ============================================
// MCP Server NUTRS
// ============================================
const server = new McpServer({ name: "nutrs-mcp-server", version: "1.0.0" });
registerRadarTools(server);
registerCalendarTools(server);
registerCardapioTools(server);
console.error('✅ NUTRS MCP Server - Tools registradas');

// ============================================
// System prompts
// ============================================
const SYSTEM_PROMPTS: Record<string, string> = {
  radar: `Você é o assistente de IA do sistema Radar NUTRS, especializado em operações de refeições coletivas.
Responda sempre em português brasileiro, de forma clara e objetiva.
Use os dados fornecidos no contexto para fundamentar suas respostas.
Formate números com separadores brasileiros (R$ 1.234,56).
Seja direto e destaque os pontos mais importantes.`,

  cardapio: `Você é o assistente de IA do sistema de Cardápio NUTRS, especializado em planejamento de menus e custos.
Responda sempre em português brasileiro, de forma clara e objetiva.
Formate valores monetários no padrão brasileiro (R$ 1.234,56).`,

  calendario: `Você é o assistente de IA do sistema de Calendário NUTRS, especializado em gestão de tarefas e agenda operacional.
Responda sempre em português brasileiro, de forma clara e objetiva.
Priorize destacar itens críticos e atrasados.`,
};

// ============================================
// Types
// ============================================
type UserRole = 'OWNER' | 'ADMIN' | 'MANAGER' | 'AGENT' | 'VIEWER';

interface UserContext {
  logtoId: string;
  userId: string;
  role: UserRole;
  isFullAccess: boolean;   // OWNER ou ADMIN → todas as filiais
  allowedFiliais: string[]; // vazio se isFullAccess
}

interface AuthRequest extends Request {
  user?: UserContext;
}

// Roles com acesso total (sem filtro de filial)
const FULL_ACCESS_ROLES: UserRole[] = ['OWNER', 'ADMIN'];

// ============================================
// Logto JWT validation
// ============================================
const LOGTO_ENDPOINT = process.env.LOGTO_ENDPOINT || 'https://login.docaperformance.com.br';
const JWKS = createRemoteJWKSet(new URL(`${LOGTO_ENDPOINT}/oidc/jwks`));

async function validateToken(token: string): Promise<string> {
  const appId = process.env.LOGTO_APP_ID || 'viqcav8y2qx8rmbepiz6j';
  const { payload } = await jwtVerify(token, JWKS, {
    issuer: `${LOGTO_ENDPOINT}/oidc`,
    audience: appId,
  });
  return payload.sub as string;
}

async function getUserContext(logtoId: string): Promise<UserContext | null> {
  try {
    const users = await calendarQuery<any>(
      `SELECT id, "logtoId", role, ativo FROM cal_users WHERE "logtoId" = $1 AND ativo = true LIMIT 1`,
      [logtoId]
    );
    if (!users.length) return null;

    const user = users[0];
    const role = user.role as UserRole;
    const isFullAccess = FULL_ACCESS_ROLES.includes(role);

    let allowedFiliais: string[] = [];
    if (!isFullAccess) {
      const filiais = await calendarQuery<any>(
        `SELECT "filialId" FROM cal_user_filiais WHERE "userId" = $1`,
        [user.id]
      );
      allowedFiliais = filiais.map((f: any) => f.filialId);
    }

    return { logtoId, userId: user.id, role, isFullAccess, allowedFiliais };
  } catch {
    return null;
  }
}

// ============================================
// Auth middleware
// ============================================
async function authMiddleware(req: AuthRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Token não fornecido' });
    return;
  }

  try {
    const logtoId = await validateToken(authHeader.slice(7));
    const userCtx = await getUserContext(logtoId);
    if (!userCtx) {
      res.status(403).json({ error: 'Usuário não encontrado ou inativo' });
      return;
    }
    req.user = userCtx;
    next();
  } catch (err: any) {
    res.status(401).json({ error: 'Token inválido', message: err.message });
  }
}

// ============================================
// Tools por contexto com filtro de filiais
// ============================================
function getToolsForContext(
  context: string,
  message: string,
  user: UserContext
): Array<{ name: string; arguments: Record<string, any> }> {
  const msg = message.toLowerCase();

  // Filial arg: só passa se restrito a 1 filial
  const filialArg = !user.isFullAccess && user.allowedFiliais.length === 1
    ? { filial_id: parseInt(user.allowedFiliais[0]) }
    : {};

  if (context === 'radar') {
    if (msg.includes('alerta') || msg.includes('crítico'))
      return [{ name: 'radar_alertas', arguments: filialArg }];
    if (msg.includes('econom') || msg.includes('saving'))
      return [{ name: 'radar_economia', arguments: filialArg }];
    if (msg.includes('compra') || msg.includes('pedido'))
      return [{ name: 'radar_pedidos_compra', arguments: filialArg }];
    if (msg.includes('filial') || msg.includes('unidade'))
      return [{ name: 'radar_filiais', arguments: {} }];
    if (msg.includes('acréscimo') || msg.includes('acrescimo'))
      return [{ name: 'radar_acrescimos', arguments: filialArg }];
    if (msg.includes('duplicata') || msg.includes('nota fiscal'))
      return [{ name: 'radar_duplicatas', arguments: filialArg }];
    return [{ name: 'radar_dashboard', arguments: filialArg }];
  }

  if (context === 'cardapio') {
    if (msg.includes('receita') || msg.includes('menu'))
      return [{ name: 'cardapio_receitas', arguments: {} }];
    if (msg.includes('custo') || msg.includes('orçamento'))
      return [{ name: 'cardapio_custo_filial', arguments: filialArg }];
    if (msg.includes('estimat') || msg.includes('proposta'))
      return [{ name: 'cardapio_estimar_proposta', arguments: filialArg }];
    return [{ name: 'cardapio_receitas', arguments: {} }];
  }

  if (context === 'calendario') {
    if (msg.includes('atrasad') || msg.includes('pendente'))
      return [{ name: 'calendario_pendentes', arguments: filialArg }];
    if (msg.includes('semana') || msg.includes('agenda'))
      return [{ name: 'calendario_semana', arguments: filialArg }];
    if (msg.includes('stat') || msg.includes('taxa') || msg.includes('métrica'))
      return [{ name: 'calendario_stats', arguments: filialArg }];
    return [
      { name: 'calendario_pendentes', arguments: filialArg },
      { name: 'calendario_semana', arguments: filialArg },
    ];
  }

  return [];
}

async function callMcpTool(baseUrl: string, toolName: string, toolArgs: Record<string, any>): Promise<string | null> {
  try {
    const response = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: Date.now(),
        method: 'tools/call',
        params: { name: toolName, arguments: toolArgs }
      }),
    });
    if (!response.ok) return null;
    const data = await response.json() as any;
    return data?.result?.content?.[0]?.text || null;
  } catch {
    return null;
  }
}

// ============================================
// HTTP Server
// ============================================
async function runHTTP() {
  const app = express();
  app.use(express.json());

  app.use((_req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (_req.method === 'OPTIONS') { res.sendStatus(200); return; }
    next();
  });

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', server: 'nutrs-mcp-server', version: '1.0.0', timestamp: new Date().toISOString() });
  });

  app.post('/mcp', async (req, res) => {
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true
    });
    res.on('close', () => transport.close());
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });

  // ============================================
  // /api/chat — autenticado + filtrado por role/filial
  // ============================================
  app.post('/api/chat', authMiddleware, async (req: AuthRequest, res: Response) => {
    try {
      const { messages, context = 'radar' } = req.body;
      const user = req.user!;

      if (!messages || !Array.isArray(messages)) {
        res.status(400).json({ error: 'messages array é obrigatório' });
        return;
      }

      const apiKey = process.env.ANTHROPIC_API_KEY;
      if (!apiKey) {
        res.status(500).json({ error: 'ANTHROPIC_API_KEY não configurada' });
        return;
      }

      const port = process.env.PORT || '3101';
      const mcpBase = `http://localhost:${port}`;
      const lastUserMessage = [...messages].reverse().find((m: any) => m.role === 'user')?.content || '';

      // Buscar dados com filtro de permissão
      let toolContext = '';
      const toolsToCall = getToolsForContext(context, lastUserMessage, user);

      for (const tool of toolsToCall) {
        if (!user.isFullAccess && user.allowedFiliais.length > 1) {
          // MANAGER/AGENT/VIEWER com múltiplas filiais: itera
          for (const filialId of user.allowedFiliais) {
            const result = await callMcpTool(mcpBase, tool.name, {
              ...tool.arguments,
              filial_id: parseInt(filialId),
            });
            if (result) toolContext += `\n\n### ${tool.name} (filial ${filialId}):\n${result}`;
          }
        } else {
          const result = await callMcpTool(mcpBase, tool.name, tool.arguments);
          if (result) toolContext += `\n\n### ${tool.name}:\n${result}`;
        }
      }

      const roleLabel: Record<UserRole, string> = {
        OWNER: 'Proprietário (acesso total)',
        ADMIN: 'Administrador (acesso total)',
        MANAGER: 'Gerente',
        AGENT: 'Agente',
        VIEWER: 'Visualizador',
      };

      const userInfo = `\n\n## Usuário autenticado:\n- Role: ${roleLabel[user.role] || user.role}\n- Filiais: ${user.isFullAccess ? 'TODAS' : user.allowedFiliais.join(', ') || 'nenhuma'}`;
      const basePrompt = SYSTEM_PROMPTS[context] || SYSTEM_PROMPTS.radar;
      const systemPrompt = basePrompt + userInfo + (toolContext ? `\n\n## Dados em tempo real:${toolContext}` : '');

      const anthropic = new Anthropic({ apiKey });
      const response = await anthropic.messages.create({
        model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-20250514',
        max_tokens: 2048,
        system: systemPrompt,
        messages,
      });

      const text = response.content
        .filter((c: any) => c.type === 'text')
        .map((c: any) => c.text)
        .join('\n');

      res.json({ content: response.content, text, model: response.model, usage: response.usage, stop_reason: response.stop_reason });

    } catch (err: any) {
      console.error('Erro /api/chat:', err);
      res.status(500).json({ error: 'Erro interno', message: err.message });
    }
  });

  app.get('/api/chat/health', (_req, res) => {
    res.json({ status: 'ok', proxy: 'anthropic-mcp', timestamp: new Date().toISOString() });
  });

  const port = parseInt(process.env.PORT || '3101');
  app.listen(port, '0.0.0.0', () => {
    console.error(`🚀 NUTRS MCP Server em http://0.0.0.0:${port}`);
  });
}

async function runStdio() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

const transport = process.env.TRANSPORT || 'http';
if (transport === 'stdio') {
  runStdio().catch(err => { console.error('Erro fatal:', err); process.exit(1); });
} else {
  runHTTP().catch(err => { console.error('Erro fatal:', err); process.exit(1); });
}