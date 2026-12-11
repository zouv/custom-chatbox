import { cachified } from '@epic-web/cachified'
import type { SearchResultItem } from '@shared/types'
import { truncate } from 'lodash'
import platform from '@/platform'
import { getExtensionSettings, getLanguage, getLicenseKey } from '@/stores/settingActions'
// [CUSTOM-BEGIN] CUSTOM-20261211-002 - read MCP settings via the safe snapshot accessor
import { getSettingsSnapshot } from '@/stores/settingsStore'
// [CUSTOM-END] CUSTOM-20261211-002
import { ChatboxAIAPIError } from '../../../shared/models/errors'
import type WebSearch from './base'
import { BingSearch } from './bing'
import { BingNewsSearch } from './bing-news'
import { BochaSearch } from './bocha'
import { ChatboxSearch } from './chatbox-search'
// [CUSTOM-BEGIN] CUSTOM-20261211-002 - MCP server tool as a search provider
import { MCPSearch } from './mcp-search'
// [CUSTOM-END] CUSTOM-20261211-002
import { QueritSearch } from './querit'
import { normalizeSearxngBaseUrl, SearxngSearch } from './searxng'
import { TavilySearch } from './tavily'

const MAX_CONTEXT_ITEMS = 10

// 根据配置的搜索提供方来选择搜索服务
function getSearchProviders() {
  const settings = getExtensionSettings()
  const licenseKey = getLicenseKey()

  const selectedProviders: WebSearch[] = []
  const provider = settings.webSearch.provider
  const language = getLanguage()

  switch (provider) {
    case 'build-in':
      if (!licenseKey) {
        throw ChatboxAIAPIError.fromCodeName(
          'chatbox_search_license_key_required',
          'chatbox_search_license_key_required'
        )
      }
      selectedProviders.push(new ChatboxSearch(licenseKey))
      break
    case 'bing':
      selectedProviders.push(new BingSearch())
      if (language !== 'zh-Hans' && platform.type !== 'mobile') {
        selectedProviders.push(new BingNewsSearch()) // 国内和移动端容易被重定向到 Bing 首页
      }
      break
    case 'tavily':
      if (!settings.webSearch.tavilyApiKey) {
        throw ChatboxAIAPIError.fromCodeName('tavily_api_key_required', 'tavily_api_key_required')
      }
      selectedProviders.push(new TavilySearch(settings.webSearch.tavilyApiKey))
      break
    case 'bocha':
      if (!settings.webSearch.bochaApiKey) {
        throw ChatboxAIAPIError.fromCodeName('bocha_api_key_required', 'bocha_api_key_required')
      }
      selectedProviders.push(new BochaSearch(settings.webSearch.bochaApiKey))
      break
    case 'querit':
      if (!settings.webSearch.queritApiKey) {
        throw ChatboxAIAPIError.fromCodeName('querit_api_key_required', 'querit_api_key_required')
      }
      selectedProviders.push(
        new QueritSearch(
          settings.webSearch.queritApiKey,
          settings.webSearch.queritMaxResults,
          settings.webSearch.queritTimeRange
        )
      )
      break
    case 'searxng': {
      const searxngBaseUrl = normalizeSearxngBaseUrl(settings.webSearch.searxngBaseUrl ?? '')
      if (!searxngBaseUrl) {
        throw ChatboxAIAPIError.fromCodeName('searxng_base_url_required', 'searxng_base_url_required')
      }
      selectedProviders.push(new SearxngSearch(searxngBaseUrl))
      break
    }
    // [CUSTOM-BEGIN] CUSTOM-20261211-002 - MCP server tool as a search provider
    case 'mcp': {
      if (platform.type === 'mobile') {
        throw new Error('MCP search is not available on mobile. Choose another search provider.')
      }
      const mcp = getSettingsSnapshot().mcp
      const serverId = settings.webSearch.mcpServerId?.trim()
      const toolName = settings.webSearch.mcpToolName?.trim()
      if (!serverId || !toolName) {
        throw new Error('MCP search is not configured. Choose a server and tool in Settings → Web Search.')
      }
      const enabled =
        mcp.servers.some((server) => server.id === serverId && server.enabled) ||
        mcp.enabledBuiltinServers.includes(serverId)
      if (!enabled) {
        throw new Error(`MCP search server "${serverId}" is not enabled. Enable it in Settings → MCP.`)
      }
      selectedProviders.push(
        new MCPSearch({
          serverId,
          toolName,
          queryArg: settings.webSearch.mcpQueryArg?.trim() || 'query',
          maxResults: Math.max(1, Math.min(settings.webSearch.mcpMaxResults ?? 5, MAX_CONTEXT_ITEMS)),
        })
      )
      break
    }
    // [CUSTOM-END] CUSTOM-20261211-002
    default:
      throw new Error(`Unsupported search provider: ${provider}`)
  }

  return selectedProviders
}

async function _searchRelatedResults(query: string, signal?: AbortSignal) {
  const providers = getSearchProviders()
  const results = await Promise.all(
    providers.map(async (provider) => {
      try {
        const result = await provider.search(query, signal)
        console.debug(`web search result for "${query}":`, result.items)
        return { result }
      } catch (err) {
        console.error(err)
        return { error: err }
      }
    })
  )

  const successfulResults = results.flatMap((entry) => (entry.result ? [entry.result] : []))
  if (successfulResults.length === 0) {
    throw results[0]?.error ?? new Error('Web search failed')
  }

  const items: SearchResultItem[] = []

  // add items in turn
  let i = 0
  let hasMore = false
  do {
    hasMore = false
    for (const result of successfulResults) {
      const item = result.items[i]
      if (item) {
        hasMore = true
        items.push(item)
      } else {
      }
    }
    i++
  } while (hasMore && items.length < MAX_CONTEXT_ITEMS)

  console.debug('web search items', items)

  // [CUSTOM-BEGIN] CUSTOM-20261211-002 - providers may opt into longer snippets (MCP answers)
  const maxSnippetLength = Math.max(...providers.map((provider) => provider.snippetMaxLength))
  return items.map((item) => ({
    title: item.title,
    snippet: truncate(item.snippet, { length: maxSnippetLength }),
    link: item.link,
  }))
  // [CUSTOM-END] CUSTOM-20261211-002
}

export async function testWebSearchConnection(signal?: AbortSignal): Promise<void> {
  await _searchRelatedResults('Chatbox', signal)
}

const cache = new Map()

export const webSearchExecutor = async (
  { query }: { query: string },
  { abortSignal }: { abortSignal?: AbortSignal }
) => {
  const webSearch = getExtensionSettings().webSearch
  const provider = webSearch.provider
  const cacheIdentity =
    provider === 'searxng'
      ? `${provider}:${normalizeSearxngBaseUrl(webSearch.searxngBaseUrl ?? '')}`
      : provider === 'mcp'
        ? // [CUSTOM-BEGIN] CUSTOM-20261211-002 - MCP cache identity includes server/tool/arg
          `${provider}:${webSearch.mcpServerId ?? ''}:${webSearch.mcpToolName ?? ''}:${webSearch.mcpQueryArg ?? 'query'}`
        : // [CUSTOM-END] CUSTOM-20261211-002
          provider
  const searchResults = await cachified({
    cache,
    key: `search-context:${cacheIdentity}:${query}`,
    ttl: 1000 * 60 * 5,
    getFreshValue: () => _searchRelatedResults(query, abortSignal),
  })
  return { query, searchResults }
}

/**
 * Single source of truth: which configured providers offer the parse_link tool.
 * Keep in sync with the provider classes' `supportsParseLink` flags.
 */
export const PROVIDERS_WITH_PARSE_LINK: ReadonlySet<string> = new Set(['build-in', 'tavily'])

/**
 * Returns the first configured search provider that supports parseLink.
 * Throws the underlying provider error (e.g. missing API key) — caller decides how to handle.
 */
export function getParseLinkProvider(): WebSearch | null {
  const providers = getSearchProviders()
  return providers.find((p) => p.supportsParseLink) ?? null
}

export type { SearchResultItem }
