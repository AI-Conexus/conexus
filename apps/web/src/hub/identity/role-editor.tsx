import type { CompanyId, ConnectorEntry, RoleView } from '@conexus/hub-api'
import { ROLE_LABEL_MAX, RoleChange, RoleConnectors, RoleCreate } from '@conexus/hub-api'
import { useMutation } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ArrowLeftIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useController, useFormContext } from 'react-hook-form'
import { HubFailure, unconfirmedText } from '../../platform/hub.ts'
import { buttonVariants } from '../../ui/button.tsx'
import { cn } from '../../ui/cn.ts'
import {
  Form,
  FormAlert,
  SubmitButton,
  setWriteError,
  TextField,
  useSchemaForm,
} from '../../ui/form.tsx'
import { SettingsPageTitle } from '../../ui/list.tsx'
import { DeleteRole } from './role-delete.tsx'
import { ConnectorPicker } from './role-picker.tsx'
import { changeCompanyRole, createCompanyRole } from './role-queries.ts'
import { UnattendedAction } from './role-unattended.tsx'

const UNCONFIRMED = unconfirmedText('a gravação', 'Veja a lista de papéis.')

type Connectors = Record<string, string[]>

function Picked(props: { kit: readonly ConnectorEntry[]; readOnly: boolean; logo: Logo }) {
  const { control } = useFormContext()
  const { field } = useController({ name: 'connectors', control })
  const value: Connectors = field.value
  return (
    <div className="flex flex-col gap-md">
      {props.kit.map((entry) => (
        <ConnectorPicker
          key={entry.id}
          entry={entry}
          held={value[entry.id] ?? []}
          readOnly={props.readOnly}
          logo={props.logo}
          onChange={(next) => {
            const { [entry.id]: _, ...others } = value
            field.onChange(next.length === 0 ? others : { ...others, [entry.id]: next })
          }}
        />
      ))}
    </div>
  )
}

export function Back({ companyId }: { companyId: CompanyId }) {
  return (
    <Link
      to="/companies/$companyId/settings/roles"
      params={{ companyId }}
      search={{}}
      className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'self-start')}
    >
      <ArrowLeftIcon aria-hidden="true" className="size-4" />
      Papéis
    </Link>
  )
}

type Logo = (entry: ConnectorEntry) => ReactNode
type Common = {
  companyId: CompanyId
  kit: readonly ConnectorEntry[]
  logo: Logo
  onDone: () => void
}

/** "Novo papel": the name, then what the role uses of each connector. */
export function NewRole({ companyId, kit, logo, onDone }: Common) {
  const send = useMutation(createCompanyRole)
  const form = useSchemaForm(RoleCreate, {
    label: '',
    connectors: {},
  })
  return (
    <div className="flex flex-col gap-lg">
      <Back companyId={companyId} />
      <SettingsPageTitle>Novo papel</SettingsPageTitle>
      <Form
        form={form}
        onSubmit={async (values) => {
          try {
            await send.mutateAsync({ companyId, ...values })
            onDone()
          } catch (error) {
            if (error instanceof HubFailure && error.authCode === 'ROLE_NAME_IS_ALREADY_TAKEN')
              form.setError('label', { type: 'server', message: error.text })
            else setWriteError(form, error, UNCONFIRMED)
          }
        }}
      >
        <TextField
          name="label"
          label="Nome do papel"
          type="text"
          autoComplete="off"
          maxLength={ROLE_LABEL_MAX}
          invalid={`Escreva o nome do papel, com até ${ROLE_LABEL_MAX} letras.`}
        />
        <Picked kit={kit} readOnly={false} logo={logo} />
        <FormAlert />
        <SubmitButton idle="Criar papel" pending="Criando…" />
      </Form>
    </div>
  )
}

/** An open role: the owner and the administrator only read, the others change what they use of each connector. */
export function OpenRole({ companyId, kit, logo, role, onDone }: Common & { role: RoleView }) {
  const send = useMutation(changeCompanyRole)
  const fixed = role.kind === 'ALL'
  const form = useSchemaForm(RoleChange, {
    connectors: fixed
      ? Object.fromEntries(
          kit.map((entry) => [
            entry.id,
            entry.subjects.flatMap((subject) => subject.operations.map((one) => one.id)),
          ]),
        )
      : Object.fromEntries(
          Object.entries(role.connectors).map(([id, operations]) => [id, [...operations]]),
        ),
    unattended: role.unattended,
  })
  return (
    <div className="flex flex-col gap-lg">
      <Back companyId={companyId} />
      <SettingsPageTitle>{role.label}</SettingsPageTitle>
      {fixed && (
        <p className="text-text-2">
          Dono e Administrador usam tudo de todos os conectores, sempre. Este papel não muda.
        </p>
      )}
      <Form
        form={form}
        onSubmit={async (values) => {
          try {
            await send.mutateAsync({
              companyId,
              role: role.role,
              connectors: RoleConnectors.parse(values.connectors),
              unattended: values.unattended,
            })
            onDone()
          } catch (error) {
            setWriteError(form, error, UNCONFIRMED)
          }
        }}
      >
        <Picked kit={kit} readOnly={fixed} logo={logo} />
        {role.role !== 'member' && role.kind !== 'CUSTOM' && <UnattendedAction readOnly={fixed} />}
        <FormAlert />
        {!fixed && <SubmitButton idle="Salvar" pending="Salvando…" />}
      </Form>
      {role.kind === 'CUSTOM' && (
        <DeleteRole companyId={companyId} role={role.role} label={role.label} onDeleted={onDone} />
      )}
    </div>
  )
}
