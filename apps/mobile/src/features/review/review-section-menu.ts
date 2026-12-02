import type { ReviewSectionItem } from "./reviewModel";

export interface ReviewSectionMenu {
  readonly workingTree: ReviewSectionItem | null;
  readonly branchChanges: ReviewSectionItem | null;
  readonly latestTurn: ReviewSectionItem | null;
  readonly turns: ReadonlyArray<ReviewSectionItem>;
}

export function buildReviewSectionMenu(
  sections: ReadonlyArray<ReviewSectionItem>,
): ReviewSectionMenu {
  const turns = sections.filter((section) => section.kind === "turn");

  return {
    workingTree: sections.find((section) => section.kind === "working-tree") ?? null,
    branchChanges: sections.find((section) => section.kind === "branch-range") ?? null,
    // A turn that only answered leaves an empty diff; "latest" means the latest one that changed files.
    latestTurn: turns.find((turn) => turn.hasChanges) ?? turns[0] ?? null,
    turns,
  };
}
