import type { WebSearchProviderValue } from './constants'

type WebSearchConfiguration = {
  provider: WebSearchProviderValue
  tavilyApiKey?: string
  bochaApiKey?: string
  queritApiKey?: string
  searxngBaseUrl?: string
  // [CUSTOM-BEGIN] CUSTOM-20261211-002 - MCP search backend
  mcpServerId?: string
  mcpToolName?: string
  mcpServerIds?: readonly string[]
  // [CUSTOM-END] CUSTOM-20261211-002
}

export type WebSearchConfigurationIssue =
  | 'chatbox-ai-sign-in'
  | 'tavily-api-key'
  | 'bocha-api-key'
  | 'querit-api-key'
  | 'searxng-instance'
  // [CUSTOM-BEGIN] CUSTOM-20261211-002 - MCP search backend
  | 'mcp-server'
  | 'mcp-tool'
// [CUSTOM-END] CUSTOM-20261211-002

export function getWebSearchConfigurationIssue(
  configuration: WebSearchConfiguration,
  licenseKey?: string
): WebSearchConfigurationIssue | null {
  switch (configuration.provider) {
    case 'build-in':
      return licenseKey ? null : 'chatbox-ai-sign-in'
    case 'tavily':
      return configuration.tavilyApiKey ? null : 'tavily-api-key'
    case 'bocha':
      return configuration.bochaApiKey ? null : 'bocha-api-key'
    case 'querit':
      return configuration.queritApiKey ? null : 'querit-api-key'
    case 'searxng':
      return configuration.searxngBaseUrl?.trim() ? null : 'searxng-instance'
    case 'bing':
      return null
    // [CUSTOM-BEGIN] CUSTOM-20261211-002 - MCP search backend
    case 'mcp': {
      const serverId = configuration.mcpServerId?.trim()
      if (!serverId) return 'mcp-server'
      if (configuration.mcpServerIds && !configuration.mcpServerIds.includes(serverId)) return 'mcp-server'
      if (!configuration.mcpToolName?.trim()) return 'mcp-tool'
      return null
    }
    // [CUSTOM-END] CUSTOM-20261211-002
  }
}
