'use client'

// The LINK beat's work: bind this device to the signed-in account the
// moment the handshake says it isn't, hand the extension its sync token,
// and re-ask until the extension agrees.
import { useCallback, useEffect, useRef, useState } from 'react'
import { registerDeviceWithBackend } from '@/lib/client/deviceRegistration'
import {
  notifyDeviceRegistered,
  subscribeExtensionMessages,
  type ExtensionIdentity
} from '@/lib/extensionBridge'
import { isLinked } from '@/components/welcome/extensionPhase'

/** After a successful registration the extension stores its token
 *  asynchronously. Ask it again this often, this many times — never
 *  re-posting, since every POST rotates the token. */
const LINK_RECHECK_MS = 700
const LINK_RECHECKS = 5

export interface ExtensionLink {
  linked: boolean
  failed: boolean
  /** Failures so far, counting the first. */
  failures: number
  retry: () => void
}

export function useExtensionLink(input: {
  enabled: boolean
  detected: boolean
  identity: ExtensionIdentity | null
  userId: number | null
  refresh: () => Promise<ExtensionIdentity | null>
}): ExtensionLink {
  const { enabled, detected, identity, userId, refresh } = input
  // Device uuids a registration POST has been sent for this mount. One
  // POST per device, ever, unless the user asks for a retry: every POST
  // rotates the sync token server-side, and re-posting on each identity
  // refresh would invalidate the token the extension just stored (the
  // same loop useExtensionSync's userIdRef guards against).
  const registeredUuidsRef = useRef<Set<string>>(new Set())
  // Component-level, not per effect run: StrictMode's remount and a dep
  // change mid-POST both re-run the registration effect, and the rerun
  // bails on the uuid set — so the run that posted stays the owner and
  // must still land its result. Only a real unmount stands it down.
  const unmountedRef = useRef(false)
  // The push handler reads the latest identity without re-subscribing.
  const identityRef = useRef(identity)
  const [failed, setFailed] = useState(false)
  const [failures, setFailures] = useState(0)

  useEffect(() => {
    identityRef.current = identity
  }, [identity])

  useEffect(() => {
    unmountedRef.current = false
    return () => {
      unmountedRef.current = true
    }
  }, [])

  const linked = isLinked(identity, userId)
  const deviceUuid = identity?.deviceUuid ?? null

  // Depends on the uuid and the linked bit, not the identity object, so a
  // refresh that answers "not yet" doesn't re-run this underneath the
  // recheck loop.
  useEffect(() => {
    if (!enabled || !detected || deviceUuid === null || userId === null) return
    if (linked || failed) return
    if (registeredUuidsRef.current.has(deviceUuid)) return
    registeredUuidsRef.current.add(deviceUuid)

    const fail = () => {
      registeredUuidsRef.current.delete(deviceUuid)
      if (unmountedRef.current) return
      setFailed(true)
      setFailures((n) => n + 1)
    }

    void (async () => {
      // A rejected fetch (offline) fails the same way a non-2xx does.
      const result = await registerDeviceWithBackend(userId, deviceUuid).catch(() => null)
      if (!result?.ok) {
        fail()
        return
      }
      // Hand the token over even after an unmount — the extension needs
      // it whether or not this stage is still watching.
      notifyDeviceRegistered({
        deviceUuid,
        userId,
        ...(result.syncToken ? { syncToken: result.syncToken } : {})
      })
      for (let i = 0; i < LINK_RECHECKS; i++) {
        if (unmountedRef.current) return
        if (isLinked(await refresh(), userId)) return
        await new Promise((resolve) => window.setTimeout(resolve, LINK_RECHECK_MS))
      }
      // The server has the device but the extension never confirmed.
      // Surface it; a retry re-posts, which is exactly right if the
      // extension lost the token on its side. A push that landed the
      // link between the last recheck and here wins.
      if (unmountedRef.current || isLinked(identityRef.current, userId)) return
      fail()
    })()
  }, [enabled, detected, deviceUuid, userId, linked, failed, refresh])

  // A REGISTRATION_CHANGED (relayed as CRIBBLE_EXTENSION_DETECTED) that says
  // linked while our view says otherwise triggers one handshake, so the
  // truth lands without waiting on a recheck. Our own RPC replies pass
  // through here too — the identityRef check keeps that to at most one
  // redundant handshake.
  useEffect(() => {
    if (!detected || userId === null) return
    return subscribeExtensionMessages((msg) => {
      if (msg.type !== 'CRIBBLE_EXTENSION_DETECTED') return
      const saysLinked =
        msg.isRegistered === true && msg.hasSyncToken === true && msg.userId === userId
      if (saysLinked && !isLinked(identityRef.current, userId)) void refresh()
    })
  }, [detected, userId, refresh])

  const retry = useCallback(() => setFailed(false), [])

  return { linked, failed, failures, retry }
}
