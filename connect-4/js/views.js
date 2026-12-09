/*
 * views.js - Screen switching for the Connect 4 page (menu, local, online).
 *
 * Shared by local.js and multiplayer.js so neither needs the other's globals.
 */

export const menuView = document.getElementById("menu-view");
export const localView = document.getElementById("local-view");
export const onlineView = document.getElementById("online-view");

// sessionStorage marker: the LOCAL view was the last screen (survives a same-tab reload).
export const VIEW_KEY = "connect4-view";

export function showView(view) {
  menuView.classList.add("hidden");
  localView.classList.add("hidden");
  onlineView.classList.add("hidden");
  view.classList.remove("hidden");
  // Remember whether a local game is on screen (survives a same-tab reload).
  try {
    if (view === localView) sessionStorage.setItem(VIEW_KEY, "local");
    else sessionStorage.removeItem(VIEW_KEY);
  } catch (err) {
    /* storage unavailable — auto-resume just won't happen */
  }
}
