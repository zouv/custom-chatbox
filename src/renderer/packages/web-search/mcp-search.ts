// [CUSTOM-BEGIN] CUSTOM-20261211-002 - MCP server tool as a web search provider
import type { SearchResult, SearchResultItem } from '@shared/types'
import type { ToolExecutionOptions } from 'ai'
import { mcpController } from '@/packages/mcp/controller'
import WebSearch from './base'

export interface MCPSearchOptions {
  serverId: string
  toolName: string
  queryArg: string
  maxResults: number
}

interface MCPToolOutput {
  isError?: boolean
  content?: Array<{ type?: string; text?: string }>
  structuredContent?: unknown
}

const MAX_TRAVERSAL_DEPTH = 5
const LINK_FIELDS = ['link', 'url', 'href', 'sourceUrl', 'source_url'] as const
const TITLE_FIELDS = ['title', 'name', 'heading', 'label'] as const
const SNIPPET_FIELDS = ['snippet', 'content', 'summary', 'description', 'text', 'body', 'abstract'] as const

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function firstString(record: Record<string, unknown>, fields: readonly string[]): string | undefined {
  for (const field of fields) {
    const value = record[field]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return undefined
}

function textParts(output: MCPToolOutput): string[] {
  return (output.content ?? [])
    .filter((part) => part.type === 'text' && typeof part.text === 'string' && part.text.trim())
    .map((part) => part.text as string)
}

function collectArraysWithLinks(value: unknown, depth = 0): unknown[][] {
  if (depth > MAX_TRAVERSAL_DEPTH) return []
  if (Array.isArray(value)) {
    const records = value.map(asRecord).filter((record): record is Record<string, unknown> => record !== null)
    if (records.some((record) => firstString(record, LINK_FIELDS))) return [value]
    return value.flatMap((entry) => collectArraysWithLinks(entry, depth + 1))
  }
  const record = asRecord(value)
  if (!record) return []
  return Object.values(record).flatMap((entry) => collectArraysWithLinks(entry, depth + 1))
}

function toSearchResultItem(value: unknown): SearchResultItem | null {
  const record = asRecord(value)
  if (!record) return null
  const link = firstString(record, LINK_FIELDS)
  const title = firstString(record, TITLE_FIELDS)
  const snippet = firstString(record, SNIPPET_FIELDS)
  if (!link && !title && !snippet) return null
  return {
    title: title ?? link ?? 'Search result',
    link: link ?? '',
    snippet: snippet ?? '',
  }
}

function firstUrl(text: string): string | undefined {
  const markdownLink = text.match(/\[[^\]]*]\((https?:\/\/[^\s)]+)\)/)
  if (markdownLink) return markdownLink[1]
  const bareUrl = text.match(/https?:\/\/[^\s)>"']+/)
  return bareUrl?.[0]
}

function parseJson(text: string): unknown {
  const trimmed = text.trim()
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return undefined
  try {
    return JSON.parse(trimmed)
  } catch {
    return undefined
  }
}

function structuredItems(output: MCPToolOutput): SearchResultItem[] {
  const roots: unknown[] = [output.structuredContent]
  const texts = textParts(output)
  for (const text of texts) {
    const parsed = parseJson(text)
    if (parsed !== undefined) roots.push(parsed)
  }

  const items: SearchResultItem[] = []
  for (const root of roots) {
    for (const array of collectArraysWithLinks(root)) {
      for (const entry of array) {
        const item = toSearchResultItem(entry)
        if (item) items.push(item)
      }
    }
  }
  return items
}

function textFallbackItems(output: MCPToolOutput, fallbackTitle: string): SearchResultItem[] {
  const text = textParts(output).join('\n\n').trim()
  if (!text) return []
  return [
    {
      title: fallbackTitle,
      link: firstUrl(text) ?? '',
      snippet: text,
    },
  ]
}

function topLevelAnswer(value: unknown): string | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  for (const field of ['answer', 'output_text', 'text', 'summary', 'content']) {
    const candidate = record[field]
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim()
  }
  return undefined
}

function structuredAnswer(output: MCPToolOutput): string | undefined {
  const roots: unknown[] = [output.structuredContent, ...textParts(output).map(parseJson)]
  for (const root of roots) {
    const answer = topLevelAnswer(root)
    if (answer) return answer
  }
  return undefined
}

function dedupeAndLimit(items: SearchResultItem[], maxResults: number): SearchResultItem[] {
  const seen = new Set<string>()
  const result: SearchResultItem[] = []
  for (const item of items) {
    const key = item.link || `${item.title}\0${item.snippet.slice(0, 80)}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push(item)
    if (result.length >= maxResults) break
  }
  return result
}

export class MCPSearch extends WebSearch {
  override snippetMaxLength = 4000

  constructor(private readonly options: MCPSearchOptions) {
    super()
  }

  async search(query: string, signal?: AbortSignal): Promise<SearchResult> {
    const { serverId, toolName, queryArg, maxResults } = this.options
    const server = mcpController.getServer(serverId)
    if (!server) {
      throw new Error(`MCP search server "${serverId}" is not configured. Add or enable it in Settings → MCP.`)
    }
    if (server.status.state !== 'running') {
      const detail = server.status.error ? `: ${server.status.error}` : ''
      throw new Error(`MCP search server "${serverId}" is not running${detail}`)
    }
    const tool = server.getAvailableTools()[toolName]
    if (!tool?.execute) {
      const available = Object.keys(server.getAvailableTools()).join(', ')
      throw new Error(
        `MCP search tool "${toolName}" is not available on server "${serverId}".` +
          (available ? ` Available tools: ${available}` : '')
      )
    }

    const output = (await tool.execute({ [queryArg]: query }, {
      toolCallId: `mcp-web-search-${Date.now()}`,
      messages: [],
      abortSignal: signal,
      context: undefined,
    } satisfies ToolExecutionOptions<undefined>)) as MCPToolOutput

    if (output?.isError) {
      throw new Error(textParts(output).join('\n').trim() || 'MCP search failed')
    }

    const items = structuredItems(output)
    // Some search MCPs return a synthesized answer plus a citations array. Keep the
    // answer visible to the model; citations alone would drop the useful content.
    const answer = structuredAnswer(output)
    const itemsWithAnswer =
      answer && !items.some((item) => item.snippet.includes(answer.slice(0, 120)))
        ? [{ title: toolName, link: firstUrl(answer) ?? '', snippet: answer }, ...items]
        : items
    const results = itemsWithAnswer.length > 0 ? itemsWithAnswer : textFallbackItems(output, toolName)
    return { items: dedupeAndLimit(results, maxResults) }
  }
}

export async function testMCPSearchConnection(options: MCPSearchOptions, signal?: AbortSignal): Promise<void> {
  await new MCPSearch(options).search('Chatbox', signal)
}
// [CUSTOM-END] CUSTOM-20261211-002
