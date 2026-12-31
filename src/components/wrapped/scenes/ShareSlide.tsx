'use client'

import { useMemo, useRef, useState, type CSSProperties } from 'react'
import Link from 'next/link'
import type { WrapData } from '@/lib/wrapped/types'
import {
  copyBlobToClipboard,
  downloadBlob,
  openXIntent
} from '@/components/leaderboard/share/capture'
import { SocialIcon } from '@/components/leaderboard/icons'
import { Button, StatusLine, type StatusKind } from '@/components/ui/controls'
import { CARD_SIZES, CARD_SIZE_IDS, type CardSize, type CardSizeId } from '../card/cardLayout'
import { useCardSize, useCardTheme } from '../card/cardChoice'
import { CardPicker, type CardOption } from '../card/CardPicker'
import { CARD_THEMES, CARD_THEME_IDS, type CardTheme, type CardThemeId } from '../card/cardThemes'
import { ShareCard } from '../card/ShareCard'
import { useCardBuildIn } from '../card/useCardBuildIn'
import { IconCopy, IconDownload } from '../icons'
import { wrapFilename, wrapShareText } from '../shareText'
import { useCardImage } from '../useCardImage'

/** Long enough for the build-in to finish first. */
const PREPARE_AFTER_MS = 2_000

function Swatch({ theme }: { theme: CardTheme }) {
  return (
    <span
      aria-hidden
      className="flex h-4 w-4 shrink-0 overflow-hidden rounded-[5px] ring-1 ring-inset ring-ui-line-strong"
      style={{ background: theme.ground }}
    >
      <span className="ml-auto h-full w-1/2" style={{ background: theme.tiles.lead.fill }} />
    </span>
  )
}

function Shape({ size }: { size: CardSize }) {
  const scale = 14 / Math.max(size.width, size.height)
  return (
    <span
      aria-hidden
      className="shrink-0 rounded-[2px] border-[1.5px] border-current"
      style={{ width: size.width * scale, height: size.height * scale }}
    />
  )
}

const THEME_OPTIONS: Array<CardOption<CardThemeId>> = CARD_THEME_IDS.map((id) => ({
  id,
  name: CARD_THEMES[id].name,
  mark: <Swatch theme={CARD_THEMES[id]} />
}))
const SIZE_OPTIONS: Array<CardOption<CardSizeId>> = CARD_SIZE_IDS.map((id) => ({
  id,
  name: CARD_SIZES[id].name,
  mark: <Shape size={CARD_SIZES[id]} />
}))

interface Status {
  kind: StatusKind
  title: string
}

export function ShareSlide({
  data,
  isOwn,
  origin,
  onRestart
}: {
  data: WrapData
  isOwn: boolean
  origin: string
  onRestart: () => void
}) {
  const [themeId, chooseTheme] = useCardTheme()
  const [sizeId, chooseSize] = useCardSize()
  const theme = CARD_THEMES[themeId]
  const size = CARD_SIZES[sizeId]
  const host = useMemo(() => new URL(origin).host, [origin])

  const cardRef = useRef<HTMLDivElement>(null)
  const previewRef = useRef<HTMLDivElement>(null)
  const image = useCardImage(cardRef, `${themeId} ${sizeId}`, PREPARE_AFTER_MS)
  useCardBuildIn(previewRef)

  const [status, setStatus] = useState<Status | null>(null)
  const [busy, setBusy] = useState(false)
  const filename = wrapFilename(data.user.username, sizeId)

  const run = async (action: () => Promise<Status>) => {
    if (busy) return
    setBusy(true)
    if (!image.ready()) setStatus({ kind: 'waiting', title: 'Preparing the card' })
    try {
      setStatus(await action())
    } catch {
      setStatus({ kind: 'problem', title: 'The card did not render. Try again.' })
    } finally {
      setBusy(false)
    }
  }

  const download = () =>
    run(async () => {
      downloadBlob(await image.get(), filename)
      return { kind: 'done', title: 'Card saved to your downloads' }
    })

  const copy = () =>
    run(async () => {
      const blob = await image.get()
      if (await copyBlobToClipboard(blob)) return { kind: 'done', title: 'Card copied' }
      downloadBlob(blob, filename)
      return { kind: 'done', title: 'This browser cannot copy images, so the card was downloaded' }
    })

  const shareToX = () => {
    // The composer takes focus, and browsers refuse clipboard writes without
    // it, so a finished card starts copying first. Neither call waits.
    const taken = image.ready()
    const earlyCopy = taken ? copyBlobToClipboard(taken) : null
    const opened = openXIntent(wrapShareText(data, { isOwn, origin }))
    void run(async () => {
      const blob = taken ?? (await image.get())
      const copied = await (earlyCopy ?? copyBlobToClipboard(blob))
      if (!copied) downloadBlob(blob, filename)
      const next = copied ? 'Card copied. Paste it into your post.' : 'Card downloaded. Attach it to your post.'
      return opened
        ? { kind: 'done', title: next }
        : { kind: 'problem', title: `Your browser blocked the X window. ${next}` }
    })
  }

  // The whole card always fits the space it is given, whatever its shape.
  const unit = `min(100cqw / ${size.width}, 100cqh / ${size.height})`
  const frame: CSSProperties = {
    width: `calc(${unit} * ${size.width})`,
    height: `calc(${unit} * ${size.height})`
  }

  return (
    <div className="flex h-full flex-col gap-4 md:grid md:grid-cols-[minmax(0,1fr)_340px] md:grid-rows-[minmax(0,1fr)] md:items-center md:gap-14">
      <div className="flex min-h-0 flex-1 items-center justify-center [container-type:size] md:h-full">
        <div
          ref={previewRef}
          role="img"
          aria-label={`Share card for @${data.user.username}, ${theme.name}, ${size.width} by ${size.height}`}
          className="overflow-hidden rounded-xl"
          style={frame}
        >
          <ShareCard data={data} theme={theme} size={size} host={host} unit={`calc(${unit})`} />
        </div>
      </div>

      <div className="mx-auto w-full max-w-[420px]">
        <h2 className="wrap-enter mb-5 hidden text-[15px] font-semibold leading-[22px] text-ui-ink md:[@media(min-height:481px)]:block">
          {isOwn ? 'That was your 2026 so far' : `That was @${data.user.username}'s 2026 so far`}
        </h2>
        <div className="wrap-enter flex flex-col gap-2">
          <CardPicker
            legend="Card theme"
            name="wrap-card-theme"
            options={THEME_OPTIONS}
            value={themeId}
            locked={busy}
            onChange={chooseTheme}
          />
          <CardPicker
            legend="Card size"
            name="wrap-card-size"
            options={SIZE_OPTIONS}
            value={sizeId}
            locked={busy}
            onChange={chooseSize}
          />
        </div>
        <div className="wrap-enter mt-4 grid grid-cols-2 gap-2">
          <Button variant="primary" className="col-span-2" onClick={shareToX} disabled={busy}>
            <SocialIcon kind="x" size={15} />
            Share to X
          </Button>
          <Button onClick={copy} disabled={busy}>
            <IconCopy />
            Copy image
          </Button>
          <Button onClick={download} disabled={busy}>
            <IconDownload />
            Download PNG
          </Button>
        </div>
        <div className="wrap-enter mt-2 flex min-h-[44px] items-center justify-center gap-6 text-[13px] leading-5 md:justify-start">
          {status ? (
            <StatusLine kind={status.kind} title={status.title} />
          ) : (
            <>
              {!isOwn && (
                <Link href="/wrapped/2026" className="ui-link">
                  Make yours
                </Link>
              )}
              <button type="button" onClick={onRestart} className="ui-link">
                Watch again
              </button>
            </>
          )}
        </div>
      </div>

      <div aria-hidden className="pointer-events-none fixed left-[-20000px] top-0">
        <ShareCard ref={cardRef} data={data} theme={theme} size={size} host={host} />
      </div>
    </div>
  )
}
