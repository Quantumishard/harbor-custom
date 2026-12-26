// Zooms the Tauri webview to the UI scale. Only for the desktop app: the import fails in a browser.
export async function setWebviewZoom(scale: number): Promise<void> {
  const { getCurrentWebview } = await import("@tauri-apps/api/webview");
  await getCurrentWebview().setZoom(scale);
}
