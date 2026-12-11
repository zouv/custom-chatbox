import { describe, expect, it } from 'vitest'
import { getWebSearchConfigurationIssue } from './configuration-issue'

describe('getWebSearchConfigurationIssue', () => {
  it('requires sign-in only for the built-in provider without a license', () => {
    expect(getWebSearchConfigurationIssue({ provider: 'build-in' })).toBe('chatbox-ai-sign-in')
    expect(getWebSearchConfigurationIssue({ provider: 'build-in' }, 'license-key')).toBeNull()
    expect(getWebSearchConfigurationIssue({ provider: 'bing' })).toBeNull()
  })

  it('reports missing third-party provider configuration', () => {
    expect(getWebSearchConfigurationIssue({ provider: 'tavily' })).toBe('tavily-api-key')
    expect(getWebSearchConfigurationIssue({ provider: 'bocha' })).toBe('bocha-api-key')
    expect(getWebSearchConfigurationIssue({ provider: 'querit' })).toBe('querit-api-key')
    expect(getWebSearchConfigurationIssue({ provider: 'searxng', searxngBaseUrl: '  ' })).toBe('searxng-instance')
  })

  // [CUSTOM-BEGIN] CUSTOM-20261211-002 - MCP search backend
  it('reports missing or disabled MCP search configuration', () => {
    expect(getWebSearchConfigurationIssue({ provider: 'mcp' })).toBe('mcp-server')
    expect(getWebSearchConfigurationIssue({ provider: 'mcp', mcpServerId: 'server' })).toBe('mcp-tool')
    expect(
      getWebSearchConfigurationIssue({
        provider: 'mcp',
        mcpServerId: 'server',
        mcpToolName: 'search',
        mcpServerIds: ['server'],
      })
    ).toBeNull()
    expect(
      getWebSearchConfigurationIssue({
        provider: 'mcp',
        mcpServerId: 'server',
        mcpToolName: 'search',
        mcpServerIds: ['other'],
      })
    ).toBe('mcp-server')
  })
  // [CUSTOM-END] CUSTOM-20261211-002
})
