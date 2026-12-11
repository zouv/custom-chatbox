import { Button, Flex, NumberInput, Select, Text, TextInput, UnstyledButton } from '@mantine/core'
import type { Settings } from '@shared/types'
import { IconCheck, IconX } from '@tabler/icons-react'
import { createFileRoute } from '@tanstack/react-router'
import { ofetch } from 'ofetch'
import { useEffect, useId, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { trackJkClickEvent } from '@/analytics/jk'
import { JK_EVENTS, JK_PAGE_NAMES } from '@/analytics/jk-events'
import { AdaptiveSelect } from '@/components/AdaptiveSelect'
import { CheckedFieldRow } from '@/components/settings/CheckedFieldRow'
import { SettingRow, SettingsPage, SettingsSection } from '@/components/settings/SettingsLayout'
import { AppTooltip as Tooltip } from '@/components/ui/tooltip'
import { useMCPServerStatus } from '@/hooks/mcp'
import { BUILTIN_MCP_SERVERS } from '@/packages/mcp/builtin'
import { mcpController } from '@/packages/mcp/controller'
import { PROVIDERS_WITH_PARSE_LINK } from '@/packages/web-search'
import { BochaSearch } from '@/packages/web-search/bocha'
import { WEB_SEARCH_PROVIDERS, type WebSearchProviderValue } from '@/packages/web-search/constants'
// [CUSTOM-BEGIN] CUSTOM-20261211-002 - MCP search connection test
import { testMCPSearchConnection } from '@/packages/web-search/mcp-search'
// [CUSTOM-END] CUSTOM-20261211-002
import { QUERIT_SEARCH_URL } from '@/packages/web-search/querit'
import { SearxngSearch } from '@/packages/web-search/searxng'
import platform from '@/platform'
import { useMcpSettings, useSettingsStore } from '@/stores/settingsStore'

export const Route = createFileRoute('/settings/web-search')({
  component: RouteComponent,
})

type WebSearchSettings = Settings['extension']['webSearch']

const QUERIT_MAX_RESULTS = Array.from({ length: 10 }, (_, index) => String(index + 1))

async function checkTavily(apiKey: string) {
  await ofetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: { query: 'Chatbox', search_depth: 'basic', include_domains: [], exclude_domains: [] },
  })
}

async function checkQuerit(apiKey: string) {
  await ofetch(QUERIT_SEARCH_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: { query: 'Chatbox' },
  })
}

function ProvidedTools({ provider }: { provider: WebSearchProviderValue }) {
  const { t } = useTranslation()
  const tools = [
    { label: t('Web Search'), supported: true },
    { label: t('Read Webpage'), supported: PROVIDERS_WITH_PARSE_LINK.has(provider) },
  ]
  return (
    <Flex gap="sm" wrap="wrap" align="center" mt={2}>
      <Text fz={12} lh="18px" c="chatbox-tertiary">
        {t('Provided tools')}
      </Text>
      {tools.map(({ label, supported }) => (
        <Flex key={label} align="center" gap={4}>
          {supported ? (
            <IconCheck size={14} className="text-chatbox-tint-success" />
          ) : (
            <IconX size={14} className="text-chatbox-tint-tertiary" />
          )}
          <Text fz={12} lh="18px" c={supported ? 'chatbox-secondary' : 'chatbox-tertiary'}>
            {label}
          </Text>
        </Flex>
      ))}
    </Flex>
  )
}

// [CUSTOM-BEGIN] CUSTOM-20261211-002 - MCP server tool as the web search backend
function MCPProviderSettings({
  webSearch,
  updateWebSearch,
}: {
  webSearch: WebSearchSettings
  updateWebSearch: (patch: Partial<WebSearchSettings>) => void
}) {
  const { t } = useTranslation()
  const mcp = useMcpSettings()
  // [CUSTOM-BEGIN] CUSTOM-20261211-002 - stable unique ids for the MCP settings rows
  const serverFieldId = useId()
  const toolFieldId = useId()
  const queryArgFieldId = useId()
  const maxResultsFieldId = useId()
  // [CUSTOM-END] CUSTOM-20261211-002
  const serverId = webSearch.mcpServerId ?? ''
  const serverStatus = useMCPServerStatus(serverId)
  const [toolNames, setToolNames] = useState<string[]>([])
  const [checking, setChecking] = useState(false)
  const [available, setAvailable] = useState<boolean>()

  const serverOptions = useMemo(() => {
    const custom = mcp.servers.map((server) => ({
      value: server.id,
      label: server.enabled ? server.name : `${server.name} (${t('disabled')})`,
    }))
    const builtin = BUILTIN_MCP_SERVERS.map((server) => ({
      value: server.id,
      label: mcp.enabledBuiltinServers.includes(server.id) ? server.name : `${server.name} (${t('disabled')})`,
    }))
    return [...custom, ...builtin]
  }, [mcp, t])

  useEffect(() => {
    const state = serverStatus?.state
    if (!serverId || state !== 'running') {
      setToolNames([])
      return
    }
    const server = mcpController.getServer(serverId)
    setToolNames(server ? Object.keys(server.getAvailableTools()) : [])
  }, [serverId, serverStatus?.state])

  const toolOptions = useMemo(() => {
    const names = [...toolNames]
    const selected = webSearch.mcpToolName?.trim()
    if (selected && !names.includes(selected)) names.unshift(selected)
    return names.map((name) => ({ value: name, label: name }))
  }, [toolNames, webSearch.mcpToolName])

  const check = async () => {
    setChecking(true)
    setAvailable(undefined)
    try {
      await testMCPSearchConnection({
        serverId,
        toolName: webSearch.mcpToolName?.trim() ?? '',
        queryArg: webSearch.mcpQueryArg?.trim() || 'query',
        maxResults: webSearch.mcpMaxResults ?? 5,
      })
      setAvailable(true)
    } catch {
      setAvailable(false)
    } finally {
      setChecking(false)
    }
  }

  return (
    <SettingsSection title={t('MCP Search')}>
      <SettingRow
        id={serverFieldId}
        label={t('MCP Server')}
        description={t('Choose an enabled MCP server that exposes a search tool.')}
        control={(fieldId) => (
          <Select
            id={fieldId}
            w={260}
            comboboxProps={{ withinPortal: true, withArrow: true }}
            aria-label={t('MCP Server') ?? undefined}
            data={serverOptions}
            value={serverId || null}
            onChange={(value) => {
              setAvailable(undefined)
              updateWebSearch({ mcpServerId: value ?? '', mcpToolName: '' })
            }}
            placeholder={t('Select a server') ?? undefined}
          />
        )}
      />
      <SettingRow
        id={toolFieldId}
        label={t('MCP Tool')}
        description={t('The MCP tool that performs the web search.')}
        control={(fieldId) => (
          <Select
            id={fieldId}
            w={260}
            comboboxProps={{ withinPortal: true, withArrow: true }}
            aria-label={t('MCP Tool') ?? undefined}
            data={toolOptions}
            value={webSearch.mcpToolName || null}
            onChange={(value) => {
              setAvailable(undefined)
              updateWebSearch({ mcpToolName: value ?? '' })
            }}
            placeholder={t('Select a tool') ?? undefined}
            disabled={toolOptions.length === 0}
          />
        )}
      />
      <SettingRow
        id={queryArgFieldId}
        label={t('Search Query Argument')}
        description={t('The MCP tool parameter that receives the search query.')}
        control={(fieldId) => (
          <TextInput
            id={fieldId}
            w={160}
            value={webSearch.mcpQueryArg ?? ''}
            onChange={(event) => updateWebSearch({ mcpQueryArg: event.currentTarget.value })}
            placeholder="query"
          />
        )}
      />
      <SettingRow
        id={maxResultsFieldId}
        label={t('Max Results')}
        description={t('Maximum number of results to return.')}
        control={(fieldId) => (
          <NumberInput
            id={fieldId}
            w={120}
            min={1}
            max={10}
            value={webSearch.mcpMaxResults ?? 5}
            onChange={(value) =>
              updateWebSearch({ mcpMaxResults: typeof value === 'number' ? value : Number(value) || 5 })
            }
          />
        )}
      />
      <Flex gap="sm" align="center" wrap="wrap">
        <Button
          variant="light"
          size="xs"
          onClick={check}
          loading={checking}
          disabled={!serverId || !webSearch.mcpToolName?.trim()}
        >
          {t('Check')}
        </Button>
        {available === true && (
          <Text fz={12} c="chatbox-success">
            {t('Connection successful!')}
          </Text>
        )}
        {available === false && (
          <Text fz={12} c="chatbox-error">
            {t('Connection failed!')}
          </Text>
        )}
        {serverId && serverStatus?.state !== 'running' && (
          <Text fz={12} c="chatbox-tertiary">
            {t('Enable the selected server in MCP settings first.')}
          </Text>
        )}
      </Flex>
    </SettingsSection>
  )
}
// [CUSTOM-END] CUSTOM-20261211-002

export function RouteComponent() {
  const { t } = useTranslation()
  const setSettings = useSettingsStore((state) => state.setSettings)
  const extension = useSettingsStore((state) => state.extension)
  const licenseKey = useSettingsStore((state) => state.licenseKey)
  const webSearch = extension.webSearch
  const provider = webSearch.provider

  const updateWebSearch = (patch: Partial<WebSearchSettings>) =>
    setSettings({ extension: { ...extension, webSearch: { ...webSearch, ...patch } } })

  const providerNote =
    provider === 'build-in'
      ? t('Chatbox Search is a paid feature with advanced capabilities and better performance.')
      : provider === 'bing'
        ? t('Bing Search is provided for free use, but it may have limitations and is subject to change by Microsoft.')
        : undefined

  return (
    <SettingsPage title={t('Web Search')} description={t('The search service used when a model searches the web.')}>
      <SettingsSection title={t('Search Provider')}>
        <SettingRow
          id="search-provider"
          label={t('Search Provider')}
          description={providerNote}
          status={<ProvidedTools provider={provider} />}
          controlLayout="block"
          control={(fieldId) => (
            <AdaptiveSelect
              id={fieldId}
              comboboxProps={{ withinPortal: true, withArrow: true }}
              aria-label={t('Search Provider') ?? undefined}
              data={WEB_SEARCH_PROVIDERS.filter(
                // [CUSTOM-BEGIN] CUSTOM-20261211-002 - MCP servers are desktop-only
                (provider) => provider.value !== 'mcp' || platform.isDesktopLike
                // [CUSTOM-END] CUSTOM-20261211-002
              ).map((p) => ({ value: p.value, label: p.label }))}
              value={provider}
              onChange={(value) => value && updateWebSearch({ provider: value as WebSearchProviderValue })}
            />
          )}
        />
        {provider === 'searxng' && (
          <CheckedFieldRow
            key="searxng"
            id="searxng-url"
            label={t('SearXNG Instance URL')}
            description={t('The SearXNG instance must enable JSON output format in search settings.')}
            value={webSearch.searxngBaseUrl}
            onChange={(searxngBaseUrl) => updateWebSearch({ searxngBaseUrl })}
            placeholder="https://searx.example.com"
            check={async (url) => {
              await new SearxngSearch(url).search('Chatbox')
            }}
            failureMessage={t('Connection failed!')}
          />
        )}
        {provider === 'tavily' && (
          <CheckedFieldRow
            key="tavily"
            id="tavily-api-key"
            label={t('Tavily API Key')}
            secret
            value={webSearch.tavilyApiKey}
            onChange={(tavilyApiKey) => updateWebSearch({ tavilyApiKey })}
            check={checkTavily}
            failureMessage={t('API key invalid!')}
            getKeyUrl="https://app.tavily.com?utm_source=chatbox"
          />
        )}
        {provider === 'bocha' && (
          <CheckedFieldRow
            key="bocha"
            id="bocha-api-key"
            label={t('BoCha API Key')}
            secret
            value={webSearch.bochaApiKey}
            onChange={(bochaApiKey) => updateWebSearch({ bochaApiKey })}
            check={async (apiKey) => {
              await new BochaSearch(apiKey).search('Chatbox')
            }}
            failureMessage={t('API key invalid!')}
            getKeyUrl="https://open.bochaai.com"
          />
        )}
        {provider === 'querit' && (
          <CheckedFieldRow
            key="querit"
            id="querit-api-key"
            label={t('Querit API Key')}
            secret
            value={webSearch.queritApiKey}
            onChange={(queritApiKey) => updateWebSearch({ queritApiKey })}
            placeholder={t('Enter your Querit API Key') ?? undefined}
            check={checkQuerit}
            failureMessage={t('API key invalid!')}
            getKeyUrl="https://www.querit.ai"
          />
        )}
      </SettingsSection>

      {/* [CUSTOM-BEGIN] CUSTOM-20261211-002 - MCP server tool as the web search backend */}
      {provider === 'mcp' && <MCPProviderSettings webSearch={webSearch} updateWebSearch={updateWebSearch} />}
      {/* [CUSTOM-END] CUSTOM-20261211-002 */}

      {provider === 'querit' && (
        <SettingsSection title={t('Querit Search Options')}>
          <SettingRow
            id="querit-max-results"
            label={t('Max Results')}
            description={t('Maximum number of results to return.')}
            control={(fieldId) => (
              <Select
                id={fieldId}
                w={120}
                comboboxProps={{ withinPortal: true, withArrow: true }}
                aria-label={t('Max Results') ?? undefined}
                data={QUERIT_MAX_RESULTS}
                value={String(webSearch.queritMaxResults || 5)}
                onChange={(value) => value && updateWebSearch({ queritMaxResults: Number.parseInt(value, 10) })}
              />
            )}
          />
          <SettingRow
            id="querit-time-range"
            label={t('Time Range')}
            description={t('Time range of the search. For example, the last month.')}
            control={(fieldId) => (
              <Select
                id={fieldId}
                w={120}
                comboboxProps={{ withinPortal: true, withArrow: true }}
                aria-label={t('Time Range') ?? undefined}
                data={[
                  { value: 'none', label: 'None' },
                  { value: 'd1', label: 'Day' },
                  { value: 'w1', label: 'Week' },
                  { value: 'm1', label: 'Month' },
                  { value: 'y1', label: 'Year' },
                ]}
                value={webSearch.queritTimeRange || 'none'}
                onChange={(value) => value && updateWebSearch({ queritTimeRange: value })}
              />
            )}
          />
        </SettingsSection>
      )}

      {provider !== 'build-in' && !licenseKey && (
        <Tooltip
          label={t(
            'Note: If you have never had a license before, you can claim it after logging in on the official website. Quota refreshed daily.'
          )}
          withArrow
          multiline
          maw={280}
          position="bottom-start"
        >
          <UnstyledButton
            className="self-start px-1 text-xs text-chatbox-tint-tertiary"
            onClick={() => {
              trackJkClickEvent(JK_EVENTS.FREE_LICENSE_CLAIM_CLICK, {
                pageName: JK_PAGE_NAMES.SETTING_PAGE,
                content: 'settings_websearch',
              })
              platform.openLink('https://chatboxai.app/login')
            }}
          >
            {t('You can ')}
            <span className="text-chatbox-tint-brand underline decoration-dotted">{t('try Chatbox AI')}</span>
            {t(' for free now!')}
          </UnstyledButton>
        </Tooltip>
      )}
    </SettingsPage>
  )
}
