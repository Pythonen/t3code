import { describe, expect, it } from "vite-plus/test";

import { buildReviewSectionMenu } from "./review-section-menu";
import type { ReviewSectionItem } from "./reviewModel";

const turn = (id: string, hasChanges: boolean): ReviewSectionItem => ({
  id,
  kind: "turn",
  title: id,
  subtitle: null,
  diff: null,
  isLoading: false,
  hasChanges,
});

describe("buildReviewSectionMenu", () => {
  it("names the newest turn that changed files as the latest", () => {
    const menu = buildReviewSectionMenu([turn("t3", false), turn("t2", true), turn("t1", true)]);
    expect(menu.latestTurn?.id).toBe("t2");
  });

  it("falls back to the newest turn when none changed files", () => {
    const menu = buildReviewSectionMenu([turn("t2", false), turn("t1", false)]);
    expect(menu.latestTurn?.id).toBe("t2");
  });
});
