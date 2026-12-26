import { BRAND_MARKS, type BrandId } from '@/components/brand/brandMarks'

/** A tool's or browser's own mark. Decorative: the name always sits beside
 *  it as text, so it is hidden from assistive tech. */
export function BrandIcon({
  id,
  size = 20,
  className = ''
}: {
  id: BrandId
  size?: number
  className?: string
}) {
  const mark = BRAND_MARKS[id]
  if (mark.kind === 'ink') {
    return (
      <svg
        viewBox={mark.viewBox}
        width={size}
        height={size}
        fill="currentColor"
        fillRule={mark.fillRule}
        aria-hidden
        className={`shrink-0 ${className}`}
      >
        <path d={mark.path} />
      </svg>
    )
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- small static marks; next/image has nothing to optimise
    <img
      src={mark.src}
      alt=""
      width={size}
      height={size}
      draggable={false}
      className={`shrink-0 object-contain ${className}`}
      style={{
        width: size,
        height: size,
        borderRadius: mark.kind === 'tile' ? Math.round(size * 0.22) : undefined
      }}
    />
  )
}
