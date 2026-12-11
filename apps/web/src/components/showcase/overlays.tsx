import { Link } from '@tanstack/react-router'
import { DatabaseIcon, HouseIcon, PlusIcon, SearchIcon, UsersIcon } from 'lucide-react'
import { useState } from 'react'
import type { PaletteGroup } from '../palette.tsx'
import { Palette } from '../palette.tsx'
import { AlertDialog, AlertDialogContent, AlertDialogTrigger } from '../ui/alert-dialog.tsx'
import {
  Autocomplete,
  AutocompleteEmpty,
  AutocompleteInput,
  AutocompleteInputGroup,
  AutocompleteItem,
  AutocompleteList,
} from '../ui/autocomplete.tsx'
import { Button } from '../ui/button.tsx'
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogTrigger } from '../ui/dialog.tsx'
import { Drawer, DrawerContent, DrawerTrigger } from '../ui/drawer.tsx'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu.tsx'
import { Input } from '../ui/input.tsx'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover.tsx'
import { Sheet, SheetContent, SheetTrigger } from '../ui/sheet.tsx'
import { Slider } from '../ui/slider.tsx'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip.tsx'

import { entry } from './kit.tsx'
import type { ShowcaseEntry } from './types.ts'

const OVERLAY_TEXT = 'Isto abre por cima da página.'

const PALETTE: readonly PaletteGroup[] = [
  {
    id: 'places',
    heading: 'Ir para',
    entries: [
      { id: 'home', label: 'Início', icon: HouseIcon, link: <Link to="/" /> },
      { id: 'data', label: 'Dados', icon: DatabaseIcon, link: <Link to="/" /> },
    ],
  },
  {
    id: 'settings',
    heading: 'Configurações',
    entries: [
      { id: 'people', label: 'Pessoas e convites', icon: UsersIcon, link: <Link to="/" /> },
    ],
  },
]

function OpensPalette() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>Buscar</Button>
      <Palette open={open} onOpenChange={setOpen} groups={PALETTE} />
    </>
  )
}

function Places({ items }: { items: readonly string[] }) {
  return (
    <Autocomplete open inline items={items}>
      <AutocompleteInputGroup>
        <SearchIcon aria-hidden="true" />
        <AutocompleteInput aria-label="Buscar" placeholder="Buscar ou ir para…" />
      </AutocompleteInputGroup>
      <AutocompleteEmpty>Nada encontrado.</AutocompleteEmpty>
      <AutocompleteList>
        {(item: string) => (
          <AutocompleteItem key={item} value={item}>
            {item}
          </AutocompleteItem>
        )}
      </AutocompleteList>
    </Autocomplete>
  )
}

export const OVERLAYS: readonly ShowcaseEntry[] = [
  entry(
    'palette.tsx',
    'Sobreposições',
    'Ir a um lugar pelo teclado: Ctrl K ou "Buscar" no pé do trilho.',
    () => <OpensPalette />,
  ),
  entry(
    'autocomplete.tsx',
    'Sobreposições',
    'Um campo que filtra a lista abaixo dele enquanto se digita, como na busca dos lugares.',
    () => <Places items={['Início', 'Dados', 'Pessoas e convites']} />,
    [['empty', () => <Places items={[]} />]],
  ),
  entry('dialog.tsx', 'Sobreposições', 'Uma tarefa curta que pede a atenção inteira.', () => (
    <Dialog>
      <DialogTrigger render={<Button />}>Abrir caixa</DialogTrigger>
      <DialogContent title="Convidar pessoa" description={OVERLAY_TEXT}>
        <DialogBody>
          <Input aria-label="E-mail" />
        </DialogBody>
        <DialogFooter>
          <Button variant="primary">Convidar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )),
  entry('alert-dialog.tsx', 'Sobreposições', 'Confirmar o que não se desfaz.', () => (
    <AlertDialog>
      <AlertDialogTrigger render={<Button variant="danger" />}>Apagar</AlertDialogTrigger>
      <AlertDialogContent title="Apagar o Projeto?" description="Isto não se desfaz.">
        <Button variant="danger-confirm">Apagar</Button>
      </AlertDialogContent>
    </AlertDialog>
  )),
  entry(
    'alert-dialog.tsx',
    'Sobreposições',
    'Ler antes do sim, com a tela toda no celular.',
    () => (
      <AlertDialog>
        <AlertDialogTrigger render={<Button />}>Ler e ligar</AlertDialogTrigger>
        <AlertDialogContent size="page" title="Ligar venda v2?" description={OVERLAY_TEXT}>
          <Button variant="primary">Ligar</Button>
        </AlertDialogContent>
      </AlertDialog>
    ),
  ),
  entry(
    'sheet.tsx',
    'Sobreposições',
    'Um painel que desliza do lado, como a navegação do celular.',
    () => (
      <Sheet>
        <SheetTrigger render={<Button />}>Abrir painel</SheetTrigger>
        <SheetContent title="Navegação">{OVERLAY_TEXT}</SheetContent>
      </Sheet>
    ),
  ),
  entry('drawer.tsx', 'Sobreposições', 'Uma gaveta de baixo para cima no celular.', () => (
    <Drawer>
      <DrawerTrigger render={<Button />}>Abrir gaveta</DrawerTrigger>
      <DrawerContent title="Escolher">{OVERLAY_TEXT}</DrawerContent>
    </Drawer>
  )),
  entry('popover.tsx', 'Sobreposições', 'Um controle pequeno junto do gatilho.', () => (
    <Popover>
      <PopoverTrigger render={<Button />}>Raciocínio</PopoverTrigger>
      <PopoverContent>
        <Slider label="Raciocínio" min={0} max={4} step={1} defaultValue={3} />
      </PopoverContent>
    </Popover>
  )),
  entry('dropdown-menu.tsx', 'Sobreposições', 'Poucas ações sobre uma coisa.', () => (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button />}>Ações</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem>Renomear</DropdownMenuItem>
        <DropdownMenuItem>Apagar</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )),
  entry('tooltip.tsx', 'Sobreposições', 'O nome de um botão só de ícone.', () => (
    <Tooltip>
      <TooltipTrigger render={<Button size="icon" aria-label="Enviar" />}>
        <PlusIcon aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent>Enviar</TooltipContent>
    </Tooltip>
  )),
]
