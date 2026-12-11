import type { CompanyId } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ReadFailure } from '../../../components/states.tsx'
import {
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
} from '../../../components/ui/sidebar.tsx'
import { i18n } from '../../../platform/i18n.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import { connectionsQuery } from '../../connectors/api/queries.ts'
import { lakeTablesListQuery } from '../api/lake-queries.ts'
import { lakeTablesNoteText } from '../utils/copied-table-sentences.ts'
import { connectionsOfData } from '../utils/data-systems.ts'
import { useMay } from '../utils/member.ts'
import type { DataLayer } from '../utils/search.ts'
import { LAKE_LAYER_OF } from '../utils/search.ts'

const SPACE = ' '

const ICON = '[&_svg]:size-4'
const TAIL = 'ms-auto shrink-0 text-eyebrow tabular-nums text-text-2'
const NOTE = 'px-sm text-text-2'

/** A layer of Dados as a line of the tree. Bronze is the page without `layer`, the layer the address means when it says none. */
function LayerGroup(props: { companyId: CompanyId; layer: DataLayer; count?: number }) {
  const { companyId, layer, count } = props
  const raw = layer === 'raw'
  const lake = LAKE_LAYER_OF[layer]
  return (
    <SidebarGroup>
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton
            className={`${ICON} font-semibold text-text`}
            render={
              <Link
                to="/companies/$companyId/data"
                params={{ companyId }}
                search={raw ? {} : { layer }}
                activeOptions={raw ? { exact: true } : undefined}
              />
            }
          >
            <span className="min-w-0 truncate">
              {lake === null ? i18n.t('copies:appsLayer') : layerName(lake)}
            </span>
            {SPACE}
            {count !== undefined && <span className={TAIL}>{count}</span>}
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarGroup>
  )
}

function RawGroup({ companyId }: { companyId: CompanyId }) {
  const lake = useQuery(lakeTablesListQuery(companyId))
  return (
    <>
      <LayerGroup companyId={companyId} layer="raw" count={lake.data?.length ?? 0} />
      <SidebarGroup className="pt-0">
        <RawNote companyId={companyId} />
      </SidebarGroup>
    </>
  )
}

function NoteLoading() {
  return (
    <div role="status">
      <span className="sr-only">{i18n.t('copies:loading')}</span>
      <SidebarMenuSkeleton />
      <SidebarMenuSkeleton />
      <SidebarMenuSkeleton />
    </div>
  )
}

function NoteFailure({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="px-sm">
      <ReadFailure text={i18n.t('copies:catalogFailed')} onRetry={onRetry} />
    </div>
  )
}

/** How many lake tables the person reads; with none, why. */
function RawNote({ companyId }: { companyId: CompanyId }) {
  const { manageCopies } = useMay()
  const lake = useQuery(lakeTablesListQuery(companyId))
  if (lake.isPending) return <NoteLoading />
  if (lake.isError) return <NoteFailure onRetry={() => void lake.refetch()} />
  if (lake.data.length > 0) return <p className={NOTE}>{lakeTablesNoteText(lake.data.length)}</p>
  if (!manageCopies) return <p className={NOTE}>{i18n.t('copies:noTableOfRoleShort')}</p>
  return <NothingCopiedNote companyId={companyId} />
}

/** For who manages copies, with an empty lake: whether a system is still to link or only to choose from. */
function NothingCopiedNote({ companyId }: { companyId: CompanyId }) {
  const connections = useQuery(connectionsQuery(companyId))
  if (connections.isPending) return <NoteLoading />
  if (connections.isError) return <NoteFailure onRetry={() => void connections.refetch()} />
  const { connections: held, connectors } = connections.data
  const linked = connectionsOfData(held, connectors, [], true).length > 0
  return (
    <p className={NOTE}>{linked ? i18n.t('copies:noTableCopied') : i18n.t('copies:noSystem')}</p>
  )
}

/** The tree of Dados in the frame's `nav`: Bronze, Prata, Ouro, Apps. */
export function DataTree({ companyId }: { companyId: CompanyId }) {
  const may = useMay()
  return (
    <nav aria-label={i18n.t('copies:treeLabel')} className="flex min-w-0 flex-col">
      <RawGroup companyId={companyId} />
      <LayerGroup companyId={companyId} layer="treated" />
      <LayerGroup companyId={companyId} layer="business" />
      {may.viewAppData && <LayerGroup companyId={companyId} layer="apps" />}
    </nav>
  )
}
