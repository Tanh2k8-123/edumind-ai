import 'dotenv/config';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { HttpEduMindApiClient } from './api-client';
import { registerEduMindTools } from './tools/register-tools';

async function main() {
  const apiUrl = process.env.EDUMIND_API_URL ?? 'http://localhost:3001/api/v1';
  const userToken = process.env.EDUMIND_USER_TOKEN ?? '';

  const server = new McpServer({
    name: 'edumind-lms-mcp',
    version: '1.0.0',
  });

  const apiClient = new HttpEduMindApiClient(apiUrl, userToken);
  registerEduMindTools(server, apiClient);

  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`[edumind-mcp] Connected via stdio -> forwarding user JWT to ${apiUrl}`);
}

main().catch((err) => {
  console.error('[edumind-mcp] Fatal startup error:', err);
  process.exit(1);
});
