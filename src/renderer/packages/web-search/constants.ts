export const WEB_SEARCH_PROVIDERS = [
  { value: 'build-in', label: 'Chatbox AI' },
  { value: 'bing', label: 'Bing Search' },
  { value: 'tavily', label: 'Tavily' },
  { value: 'bocha', label: 'BoCha' },
  { value: 'querit', label: 'Querit' },
  { value: 'searxng', label: 'SearXNG' },
  // [CUSTOM-BEGIN] CUSTOM-20261211-002 - MCP server tool as a search provider
  { value: 'mcp', label: 'MCP' },
  // [CUSTOM-END] CUSTOM-20261211-002
] as const

export type WebSearchProviderValue = (typeof WEB_SEARCH_PROVIDERS)[number]['value']
