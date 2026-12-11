import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getServer: vi.fn(),
  execute: vi.fn(),
}))

vi.mock('@/packages/mcp/controller', () => ({
  mcpController: { getServer: mocks.getServer },
}))

import { MCPSearch, type MCPSearchOptions, testMCPSearchConnection } from './mcp-search'

const options: MCPSearchOptions = {
  serverId: 'zwebsearch',
  toolName: 'zweb_search',
  queryArg: 'query',
  maxResults: 5,
}

function runningServer(tools: Record<string, unknown> = { zweb_search: { execute: mocks.execute } }) {
  return {
    status: { state: 'running' as const },
    getAvailableTools: () => tools,
  }
}

describe('MCPSearch', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getServer.mockReturnValue(runningServer())
  })

  it('passes the query through the configured argument name', async () => {
    mocks.execute.mockResolvedValue({
      content: [{ type: 'text', text: JSON.stringify([{ title: 'T', url: 'https://example.com', content: 'C' }]) }],
    })

    await new MCPSearch({ ...options, queryArg: 'q' }).search('hello')

    expect(mocks.execute).toHaveBeenCalledWith(
      { q: 'hello' },
      expect.objectContaining({ toolCallId: expect.any(String), messages: [] })
    )
  })

  it('normalizes structuredContent search results', async () => {
    mocks.execute.mockResolvedValue({
      content: [],
      structuredContent: {
        results: [{ title: 'Structured', url: 'https://structured.example', content: 'Structured content' }],
      },
    })

    const result = await new MCPSearch(options).search('query')

    expect(result.items).toEqual([
      { title: 'Structured', link: 'https://structured.example', snippet: 'Structured content' },
    ])
  })

  it('normalizes JSON text results and field aliases', async () => {
    mocks.execute.mockResolvedValue({
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            items: [{ name: 'Alias', link: 'https://alias.example', summary: 'Alias summary' }],
          }),
        },
      ],
    })

    const result = await new MCPSearch(options).search('query')

    expect(result.items).toEqual([{ title: 'Alias', link: 'https://alias.example', snippet: 'Alias summary' }])
  })

  it('falls back to one text result with the first URL when the tool returns prose', async () => {
    mocks.execute.mockResolvedValue({
      content: [{ type: 'text', text: 'The answer is here: [Source](https://source.example/page)' }],
    })

    const result = await new MCPSearch(options).search('query')

    expect(result.items).toHaveLength(1)
    expect(result.items[0].link).toBe('https://source.example/page')
    expect(result.items[0].snippet).toContain('The answer is here')
  })

  it('deduplicates and caps results', async () => {
    mocks.execute.mockResolvedValue({
      content: [
        {
          type: 'text',
          text: JSON.stringify([
            { title: 'A', url: 'https://a.example', content: 'a' },
            { title: 'A again', url: 'https://a.example', content: 'a' },
            { title: 'B', url: 'https://b.example', content: 'b' },
          ]),
        },
      ],
    })

    const result = await new MCPSearch({ ...options, maxResults: 1 }).search('query')

    expect(result.items).toEqual([{ title: 'A', link: 'https://a.example', snippet: 'a' }])
  })

  it('keeps a synthesized answer alongside citation results', async () => {
    mocks.execute.mockResolvedValue({
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            query: 'latest news',
            model: 'MiniMax-M3',
            answer: 'The model synthesized answer.',
            citations: [{ title: 'Source title', url: 'https://source.example' }],
            searches: [{ action: 'search', status: 'completed' }],
          }),
        },
      ],
    })

    const result = await new MCPSearch(options).search('latest news')

    expect(result.items[0]).toMatchObject({ snippet: 'The model synthesized answer.' })
    expect(result.items.some((item) => item.link === 'https://source.example')).toBe(true)
  })

  it('throws when the MCP tool reports an error', async () => {
    mocks.execute.mockResolvedValue({
      isError: true,
      content: [{ type: 'text', text: 'search quota exceeded' }],
    })

    await expect(new MCPSearch(options).search('query')).rejects.toThrow('search quota exceeded')
  })

  it('throws when the server is not running', async () => {
    mocks.getServer.mockReturnValue({
      status: { state: 'idle', error: 'connection refused' },
      getAvailableTools: () => ({}),
    })

    await expect(new MCPSearch(options).search('query')).rejects.toThrow('is not running: connection refused')
  })

  it('throws when the configured tool is missing and lists available tools', async () => {
    mocks.getServer.mockReturnValue(runningServer({ other_tool: { execute: mocks.execute } }))

    await expect(new MCPSearch(options).search('query')).rejects.toThrow('Available tools: other_tool')
  })

  it('keeps long MCP answers in the snippet budget', () => {
    const search = new MCPSearch(options)
    expect(search.snippetMaxLength).toBe(4000)
  })

  it('exposes a connection test helper', async () => {
    mocks.execute.mockResolvedValue({ content: [{ type: 'text', text: 'ok' }] })

    await expect(testMCPSearchConnection(options)).resolves.toBeUndefined()
  })
})
