import { createTauriAdapter } from './platform/tauri'
import { createElectronAdapter } from './platform/electron'
import type { DesktopAPI } from './platform/contract'

export let desktop: DesktopAPI | undefined
export async function initializeDesktop() {
  desktop = createElectronAdapter()
  if (desktop) return
  const { isTauri } = await import('@tauri-apps/api/core')
  if (!isTauri()) return
  desktop = await createTauriAdapter()
  window.desktop = desktop
}
