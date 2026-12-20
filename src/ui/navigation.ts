import { t } from "../i18n.ts";

export type View = "agenda" | "inbox" | "projects" | "documents";

export function viewNavigation(count: number, active: View, navigate: (view: View) => void, capture: () => void) {
  const nav = document.createElement("nav");
  nav.className = "view-nav";
  for (const [view, label] of [
    ["agenda", t("agendaView")],
    ["inbox", t("inbox") + " · " + count],
    ["projects", t("projects")],
    ["documents", t("documents")],
  ] as const) {
    const link = document.createElement("button");
    link.type = "button";
    link.className = view + "-link";
    link.textContent = label;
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
