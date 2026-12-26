import "./lib/older-engines";

// Android resolves filesystem scopes on the UI thread. Starting plugin calls
// before onPageFinished returns can deadlock that thread on Tauri's plugin lock.
function startPhone() {
  void import("./main");
}

if (
  !("__TAURI_INTERNALS__" in window) ||
  document.documentElement.hasAttribute("data-phone-ready")
) {
  startPhone();
} else {
  window.addEventListener("harbor:phone-ready", startPhone, { once: true });
}
