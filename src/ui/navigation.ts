import { t } from "../i18n.ts";

export const views = [
  ["agenda", "agendaView"],
  ["projects", "projects"],
  ["areas", "areas"],
  ["inbox", "inbox"],
  ["documents", "documents"],
] as const;

export type View = typeof views[number][0];

export function viewNavigation(count: number, active: View, navigate: (view: View) => void, capture: () => void) {
  const nav = document.createElement("nav");
  nav.className = "view-nav";
  for (const [view, label] of views) {
    const link = document.createElement("button");
    link.type = "button";
    link.className = view + "-link";
    link.textContent = t(label) + (view === "inbox" ? " · " + count : "");
    if (active === view) link.setAttribute("aria-current", "page");
    link.onclick = () => navigate(view);
    nav.append(link);
  }
  const quick = document.createElement("button");
  quick.type = "button";
  quick.className = "inbox-capture";
  quick.setAttribute("aria-label", t("addLabel"));
  quick.textContent = "+ ";
  const label = document.createElement("span");
  label.textContent = t("addLabel");
  quick.append(label);
  quick.onclick = capture;
  nav.append(quick);
  return nav;
}
