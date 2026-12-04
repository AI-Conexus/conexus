// A wide diagram shrinks to its column until its letters cannot be read; "Expand" opens it at the
// size it was drawn. This wraps the theme's Mermaid, which Docusaurus does not list as safe to wrap
// (@docusaurus/theme-mermaid has no swizzle config), so check it when the theme is upgraded.
import Translate, { translate } from '@docusaurus/Translate'
import Mermaid from '@theme-original/Mermaid'
import type { ComponentProps } from 'react'
import { useRef } from 'react'

export default function ZoomableMermaid(props: ComponentProps<typeof Mermaid>) {
  const figure = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const full = useRef<HTMLDivElement>(null)

  function open() {
    // The theme draws after the page loads; the first match is the figure's, never the dialog's copy.
    const drawn = figure.current?.querySelector<SVGSVGElement>(
      '.docusaurus-mermaid-container > svg',
    )
    if (!drawn) return
    const copy = drawn.cloneNode(true)
    if (!(copy instanceof SVGSVGElement)) return
    // Mermaid draws the SVG at 100% of its column; the viewBox holds the width it was drawn at, and
    // the CSS keeps its height in proportion.
    copy.setAttribute('width', String(drawn.viewBox.baseVal.width))
    full.current?.replaceChildren(copy)
    dialog.current?.showModal()
  }

  return (
    <div className="diagram" ref={figure}>
      <Mermaid {...props} />
      <button type="button" className="diagram-button diagram-zoom" onClick={open}>
        <Translate id="diagram.expand">Expand</Translate>
      </button>
      <dialog
        className="diagram-dialog"
        ref={dialog}
        aria-label={translate({ id: 'diagram.expanded', message: 'Expanded diagram' })}
        onClose={() => full.current?.replaceChildren()}
      >
        <form method="dialog">
          <button type="submit" className="diagram-button">
            <Translate id="diagram.close">Close</Translate>
          </button>
        </form>
        <div className="docusaurus-mermaid-container" ref={full} />
      </dialog>
    </div>
  )
}
