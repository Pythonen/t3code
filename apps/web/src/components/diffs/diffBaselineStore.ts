import type { ReviewDiffChangeType } from "@t3tools/contracts/review";
import { create } from "zustand";

import type { DiffFileContentsReader } from "~/lib/diffFileContents";

/** A changed file as the diff names it; `readContents` takes these paths. */
export interface DiffBaselineFile {
  readonly changeType: ReviewDiffChangeType;
  readonly oldPath: string;
  readonly newPath: string;
}

/**
 * What a thread's Diff tab is showing, so a file opened elsewhere can show its changes against
 * the same baseline. Files are keyed by their workspace path, as the file viewer opens them.
 */
export interface DiffBaseline {
  readonly label: string;
  readonly cacheKey: string;
  readonly files: ReadonlyMap<string, DiffBaselineFile>;
  readonly readContents: DiffFileContentsReader;
}

interface DiffBaselineStore {
  /** Keyed by `scopedThreadKey`. */
  readonly baselines: Readonly<Record<string, DiffBaseline>>;
  readonly publish: (threadKey: string, baseline: DiffBaseline | null) => void;
}

export const useDiffBaselineStore = create<DiffBaselineStore>((set) => ({
  baselines: {},
  publish: (key, baseline) =>
    set((state) => {
      if (baseline === null) {
        if (!(key in state.baselines)) return state;
        const { [key]: _removed, ...rest } = state.baselines;
        return { baselines: rest };
      }
      return { baselines: { ...state.baselines, [key]: baseline } };
    }),
}));
