'use client'

// A link to open on another machine, with the two ways a phone has of
// getting it there. Used by the /welcome handoff and the app's
// desktop-only notice.
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/controls'
import { IconCheck, IconCopy, IconShare } from '@/components/welcome/icons'

const COPIED_MS = 2_000

export function SendToLaptop({ path }: { path: string }) {
  const [url, setUrl] = useState(path)
  // Assumed until proven otherwise: phones nearly all have it, and adding
  // the button after mount would shift the row.
  const [canShare, setCanShare] = useState(true)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const resetTimer = useRef<number | undefined>(undefined)

  useEffect(() => {
    setUrl(new URL(path, window.location.origin).href)
  }, [path])

  useEffect(() => {
    setCanShare(typeof navigator.share === 'function')
    return () => window.clearTimeout(resetTimer.current)
  }, [])

  const copy = async () => {
    window.clearTimeout(resetTimer.current)
    try {
      await navigator.clipboard.writeText(url)
      setCopyState('copied')
      resetTimer.current = window.setTimeout(() => setCopyState('idle'), COPIED_MS)
    } catch {
      setCopyState('failed')
    }
  }

  const share = async () => {
    try {
      await navigator.share({ title: 'Cribble', url })
    } catch {
      // Dismissing the share sheet rejects too, and needs no message.
    }
  }

  const copied = copyState === 'copied'

  return (
    <div>
      <p className="ui-field flex select-all items-center break-all px-3.5 py-2.5 font-data text-[14px] leading-6">
        {url.replace(/^https?:\/\//, '')}
      </p>
      <div className={`mt-3 grid gap-2.5 ${canShare ? 'grid-cols-2' : ''}`}>
        <Button variant="primary" onClick={() => void copy()}>
          {copied ? <IconCheck size={17} className="ui-pop" /> : <IconCopy size={17} />}
          {copied ? 'Copied' : 'Copy link'}
        </Button>
        {canShare && (
          <Button onClick={() => void share()}>
            <IconShare size={17} />
            Share link
          </Button>
        )}
      </div>
      <p role="status" className={copyState === 'failed' ? 'ui-small mt-3' : 'sr-only'}>
        {copied && 'Link copied'}
        {copyState === 'failed' && 'Copying is blocked here. Press and hold the link instead.'}
      </p>
    </div>
  )
}
