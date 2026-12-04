// A tiled speck field laid out as one thin strip per row of each lattice,
// instead of one viewport-sized layer of tiled gradients.
//
// The picture is identical — a strip repeats the same speck at the tile's
// period, at the tile's y — but only the strips are painted. Firefox's
// software WebRender repaints every pixel of a tiled-gradient layer on
// each frame that moves anything over or under it, so a full-viewport
// star layer weighed on every frame of the descent scroll; the strips are
// a percent or two of that area.
//
// The speck itself (gradient + horizontal period) lives on each lattice's
// class in globals.css, next to the tiled backgrounds it mirrors.

export interface StarLattice {
  className: string
  /** Tile size, i.e. the gap between rows, in px. */
  period: number
  /** The speck's y inside the tile, i.e. the first row, in px. */
  y: number
}

/** Mirrors .lx-descent's two speck tiles. */
export const ATMO_STAR_LATTICES: readonly StarLattice[] = [
  { className: 'lx-atmo-stars-a', period: 240, y: 63 },
  { className: 'lx-atmo-stars-b', period: 300, y: 158 }
]

// Rows are laid out for fields up to this tall; the parent clips the rest.
const MAX_FIELD_HEIGHT = 2600

export function StarRows({
  className,
  lattices
}: {
  className: string
  lattices: readonly StarLattice[]
}) {
  return (
    <div aria-hidden className={className}>
      {lattices.flatMap(({ className: lattice, period, y }) =>
        Array.from({ length: Math.ceil((MAX_FIELD_HEIGHT - y) / period) }, (_, row) => (
          <span key={`${lattice}-${row}`} className={lattice} style={{ top: y + row * period }} />
        ))
      )}
    </div>
  )
}
