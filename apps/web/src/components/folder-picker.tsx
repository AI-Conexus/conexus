import type { LakeFolder, ListedFolder } from '@conexus/hub-api'
import { FolderIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useEffect, useId, useRef } from 'react'
import { cn } from '../platform/cn.ts'
import { i18n } from '../platform/i18n.ts'
import { foldersIn, levelName, stepsOf } from '../platform/lake-folders.ts'
import { RadioGroup, RadioGroupItem } from './ui/radio-group.tsx'

export type FolderChoice = {
  /** null: the layer's top ("Prata, sem pasta"). */
  folder: LakeFolder | null
  name: string
  depth: 0 | 1 | 2
  /** Why this one cannot be chosen, shown beside it; absent, it can. */
  refusal?: string
}

/** The layer's top, then each folder followed by the folders inside it. */
export function folderChoices(layer: string, listed: readonly ListedFolder[]): FolderChoice[] {
  function inside(at: LakeFolder | null): FolderChoice[] {
    return foldersIn(listed, at).flatMap(({ path }) => [
      { folder: path, name: levelName(path), depth: stepsOf(path).length > 1 ? 2 : 1 },
      ...inside(path),
    ])
  }
  return [{ folder: null, name: i18n.t('common:folderTop', { layer }), depth: 0 }, ...inside(null)]
}

const INDENT = { 0: '', 1: 'pl-xl', 2: 'pl-2xl' } as const

function Choice({ choice }: { choice: FolderChoice }) {
  const id = useId()
  const refused = choice.refusal !== undefined
  return (
    <div
      className={cn(
        'flex min-h-row items-center gap-sm rounded-control px-sm has-data-checked:bg-raised has-data-checked:shadow-1 pointer-coarse:min-h-11',
        INDENT[choice.depth],
      )}
    >
      <RadioGroupItem
        id={id}
        value={choice.folder ?? ''}
        disabled={refused}
        aria-labelledby={`${id}-name`}
        aria-describedby={refused ? `${id}-refusal` : undefined}
      />
      <label
        id={`${id}-name`}
        htmlFor={id}
        className={cn('flex min-w-0 items-center gap-sm', refused && 'text-text-2')}
      >
        {choice.depth > 0 && <FolderIcon aria-hidden="true" className="size-4 shrink-0" />}
        <span className="wrap-anywhere">{choice.name}</span>
      </label>
      {refused && (
        <span id={`${id}-refusal`} className="ml-auto text-label text-text-2">
          {choice.refusal}
        </span>
      )}
    </div>
  )
}

/** One folder of a layer, or its top, among the choices given. */
export function FolderPicker(props: {
  label: string
  /** The dialog's own description already says what is chosen: the label is read, not drawn. */
  labelHidden?: true
  choices: readonly FolderChoice[]
  value: LakeFolder | null
  onValueChange: (folder: LakeFolder | null) => void
}): ReactNode {
  const id = useId()
  const list = useRef<HTMLDivElement>(null)
  // The list opens at its first row ("Prata, sem pasta"), whatever the chosen one is.
  useEffect(() => {
    if (list.current !== null) list.current.scrollTop = 0
  }, [])
  return (
    <div className="flex flex-col gap-sm">
      <span id={id} className={cn('text-label font-medium', props.labelHidden && 'sr-only')}>
        {props.label}
      </span>
      <RadioGroup
        ref={list}
        aria-labelledby={id}
        className="max-h-64 gap-0 overflow-y-auto rounded-control bg-surface-3 px-xs py-sm"
        value={props.value ?? ''}
        onValueChange={(value) => {
          const chosen = props.choices.find(({ folder }) => (folder ?? '') === value)
          if (chosen !== undefined) props.onValueChange(chosen.folder)
        }}
      >
        {props.choices.map((choice) => (
          <Choice key={choice.folder ?? ''} choice={choice} />
        ))}
      </RadioGroup>
    </div>
  )
}
