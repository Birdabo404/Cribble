import { existsSync } from 'node:fs'
import path from 'node:path'
import { NextResponse } from 'next/server'
import { WRAP_TRACK_SRC } from '@/components/wrapped/wrapAudio'

// Answered once, at build time, when public/ is on disk. The player asks here
// before it touches the mp3, so a build without the track plays silently
// instead of logging a 404. The dot keeps the path clear
// of /wrapped/2026/[username]: X and GitHub handles never contain one.
export const dynamic = 'force-static'

export function GET() {
  return NextResponse.json({
    available: existsSync(path.join(process.cwd(), 'public', WRAP_TRACK_SRC))
  })
}
