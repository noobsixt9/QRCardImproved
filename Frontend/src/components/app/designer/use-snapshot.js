import { useSyncExternalStore } from "react"

/** The editor's current state: side, selection, layers, undo availability. */
export function useSnapshot(engine) {
  return useSyncExternalStore(engine.subscribe, engine.getSnapshot, engine.getSnapshot)
}
