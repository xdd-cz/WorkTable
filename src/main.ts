import { Plugin, WorkspaceLeaf } from "obsidian";
import { HomeView, VIEW_TYPE_HOME } from "./homeView";

export default class WorkTablePlugin extends Plugin {
  async onload(): Promise<void> {
    this.registerView(VIEW_TYPE_HOME, (leaf) => new HomeView(leaf));

    this.addRibbonIcon("table-2", "Open Work Table", () => {
      void this.activateHome();
    });

    this.addCommand({
      id: "open-home",
      name: "Open home page",
      callback: () => {
        void this.activateHome();
      },
    });
  }

  async activateHome(): Promise<void> {
    const { workspace } = this.app;
    let leaf: WorkspaceLeaf | null = workspace.getLeavesOfType(VIEW_TYPE_HOME)[0] ?? null;
    if (!leaf) {
      leaf = workspace.getLeaf(true);
      await leaf.setViewState({ type: VIEW_TYPE_HOME, active: true });
    }
    workspace.revealLeaf(leaf);
  }
}
