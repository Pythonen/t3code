import { getMessages, msg } from "gt-react";
import type { FileDiffContentsLoader, FileDiffMetadata } from "@pierre/diffs";
import {
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationGetTurnDiffFileContentsInput,
  OrchestrationGetTurnDiffFileContentsResult,
} from "@t3tools/contracts/checkpointDiff";
import type {
  PullRequestDiffFileContentsInput,
  PullRequestDiffFileContentsResult,
  PullRequestRef,
} from "@t3tools/contracts/pullRequest";
import type {
  ReviewDiffFileContentsInput,
  ReviewDiffFileContentsResult,
  ReviewDiffPreviewSourceKind,
} from "@t3tools/contracts/review";

import { GIT_IGNORED_WHITESPACE } from "@t3tools/client-runtime/whitespace-changes";

import { resolveFileDiffPath } from "./diffRendering";

interface GitDiffFileContentsSource {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly sourceKind: ReviewDiffPreviewSourceKind;
  readonly baseRef: string | null;
  readonly headRef: string | null;
  readonly cacheKey: string;
}

interface PullRequestDiffFileContentsSource {
  readonly environmentId: EnvironmentId;
  readonly reference: PullRequestRef;
  readonly commit: string | null;
  readonly cacheKey: string;
}

type GetDiffFileContents<E> = (request: {
  readonly environmentId: EnvironmentId;
  readonly input: ReviewDiffFileContentsInput;
}) => Promise<AtomCommandResult<ReviewDiffFileContentsResult, E>>;

type GetTurnDiffFileContents<E> = (request: {
  readonly environmentId: EnvironmentId;
  readonly input: OrchestrationGetTurnDiffFileContentsInput;
}) => Promise<AtomCommandResult<OrchestrationGetTurnDiffFileContentsResult, E>>;

interface TurnDiffFileContentsSource {
  readonly environmentId: EnvironmentId;
  readonly threadId: OrchestrationGetTurnDiffFileContentsInput["threadId"];
  readonly fromTurnCount: number;
  readonly toTurnCount: number;
  readonly cacheKey: string;
  /** A tracked repository's file, as the turn diff names it from the thread's folder. */
  readonly repositoryFile: (
    path: string,
  ) => { readonly repositoryPath: string; readonly path: string } | null;
}

type GetPullRequestDiffFileContents<E> = (request: {
  readonly environmentId: EnvironmentId;
  readonly input: PullRequestDiffFileContentsInput;
}) => Promise<AtomCommandResult<PullRequestDiffFileContentsResult, E>>;

// Mirrors Pierre's splitFileContents so line counts match its hydration.
function splitLines(contents: string): ReadonlyArray<string> {
  const lines: string[] = [];
  let start = 0;
  for (let end = contents.indexOf("\n"); end !== -1; end = contents.indexOf("\n", start)) {
    lines.push(contents.slice(start, end + 1));
    start = end + 1;
  }
  if (start < contents.length) lines.push(contents.slice(start));
  return lines;
}

// Whitespace-insensitive: `git diff -w` prints context lines from only one side.
function sameLine(patchLine: string | undefined, fileLine: string | undefined): boolean {
  return (
    patchLine !== undefined &&
    fileLine !== undefined &&
    (patchLine === fileLine ||
      patchLine.replace(GIT_IGNORED_WHITESPACE, "") ===
        fileLine.replace(GIT_IGNORED_WHITESPACE, ""))
  );
}

function hunkSideEnd(start: number, count: number): number {
  return start - (count === 0 ? 0 : 1) + count;
}

function hunkSideMatches(
  patchLines: ReadonlyArray<string>,
  patchIndex: number,
  fileLines: ReadonlyArray<string>,
  start: number,
  count: number,
): boolean {
  const fileIndex = hunkSideEnd(start, count) - count;
  for (let offset = 0; offset < count; offset++) {
    if (!sameLine(patchLines[patchIndex + offset], fileLines[fileIndex + offset])) return false;
  }
  return true;
}

// Pierre hydrates a partial patch by trusting its hunk positions, so contents that
// changed since the patch was computed make it render corrupt hunks or throw.
function reproducesPatch(fileDiff: FileDiffMetadata, oldContents: string, newContents: string) {
  const lastHunk = fileDiff.hunks.at(-1);
  if (lastHunk === undefined) return true;
  const oldLines = splitLines(oldContents);
  const newLines = splitLines(newContents);
  const hunksMatch = fileDiff.hunks.every(
    (hunk) =>
      hunkSideMatches(
        fileDiff.deletionLines,
        hunk.deletionLineIndex,
        oldLines,
        hunk.deletionStart,
        hunk.deletionCount,
      ) &&
      hunkSideMatches(
        fileDiff.additionLines,
        hunk.additionLineIndex,
        newLines,
        hunk.additionStart,
        hunk.additionCount,
      ),
  );
  return (
    hunksMatch &&
    oldLines.length - hunkSideEnd(lastHunk.deletionStart, lastHunk.deletionCount) ===
      newLines.length - hunkSideEnd(lastHunk.additionStart, lastHunk.additionCount)
  );
}

/** Reads both sides of one changed file, named by the paths its diff uses. */
export type DiffFileContentsReader = (input: {
  readonly changeType: PullRequestDiffFileContentsInput["changeType"];
  readonly oldPath: string;
  readonly newPath: string;
}) => Promise<{ readonly oldContents: string; readonly newContents: string }>;

export function createDiffFileContentsLoader(
  load: DiffFileContentsReader,
  cacheKey: string,
): FileDiffContentsLoader {
  return async (fileDiff) => {
    const newPath = resolveFileDiffPath(fileDiff);
    const oldPath = fileDiff.prevName
      ? resolveFileDiffPath({ ...fileDiff, name: fileDiff.prevName })
      : newPath;
    const contents = await load({ changeType: fileDiff.type, oldPath, newPath });
    const newFile = {
      name: newPath,
      contents: contents.newContents,
      cacheKey: `${cacheKey}:new:${newPath}`,
    };
    if (fileDiff.type === "rename-pure") {
      return { oldFile: null, newFile };
    }
    if (!reproducesPatch(fileDiff, contents.oldContents, contents.newContents)) {
      throw new Error(
        (await getMessages())(
          msg("This file changed since the diff was loaded. Refresh the diff to expand it."),
        ),
      );
    }
    return {
      oldFile: {
        name: oldPath,
        contents: contents.oldContents,
        cacheKey: `${cacheKey}:old:${oldPath}`,
      },
      newFile,
    };
  };
}

export function readGitDiffFileContents<E>(
  getDiffFileContents: GetDiffFileContents<E>,
  source: Omit<GitDiffFileContentsSource, "cacheKey">,
): DiffFileContentsReader {
  return async ({ changeType, oldPath, newPath }) => {
    const result = await getDiffFileContents({
      environmentId: source.environmentId,
      input: {
        cwd: source.cwd,
        sourceKind: source.sourceKind,
        changeType,
        baseRef: source.baseRef,
        headRef: source.headRef,
        oldPath,
        newPath,
      },
    });
    if (result._tag !== "Success") {
      throw squashAtomCommandFailure(result);
    }
    return result.value;
  };
}

export function createGitDiffFileContentsLoader<E>(
  getDiffFileContents: GetDiffFileContents<E>,
  source: GitDiffFileContentsSource,
): FileDiffContentsLoader {
  return createDiffFileContentsLoader(
    readGitDiffFileContents(getDiffFileContents, source),
    source.cacheKey,
  );
}

export function readTurnDiffFileContents<E>(
  getTurnDiffFileContents: GetTurnDiffFileContents<E>,
  source: Omit<TurnDiffFileContentsSource, "cacheKey">,
): DiffFileContentsReader {
  return async ({ changeType, oldPath, newPath }) => {
    const repositoryFile = source.repositoryFile(newPath);
    const result = await getTurnDiffFileContents({
      environmentId: source.environmentId,
      input: {
        threadId: source.threadId,
        fromTurnCount: source.fromTurnCount,
        toTurnCount: source.toTurnCount,
        changeType,
        ...(repositoryFile === null
          ? { oldPath, newPath }
          : {
              repositoryPath: repositoryFile.repositoryPath,
              oldPath: source.repositoryFile(oldPath)?.path ?? oldPath,
              newPath: repositoryFile.path,
            }),
      },
    });
    if (result._tag !== "Success") {
      throw squashAtomCommandFailure(result);
    }
    return result.value;
  };
}

export function createTurnDiffFileContentsLoader<E>(
  getTurnDiffFileContents: GetTurnDiffFileContents<E>,
  source: TurnDiffFileContentsSource,
): FileDiffContentsLoader {
  return createDiffFileContentsLoader(
    readTurnDiffFileContents(getTurnDiffFileContents, source),
    source.cacheKey,
  );
}

export function createPullRequestDiffFileContentsLoader<E>(
  getDiffFileContents: GetPullRequestDiffFileContents<E>,
  source: PullRequestDiffFileContentsSource,
): FileDiffContentsLoader {
  return createDiffFileContentsLoader(async ({ changeType, oldPath, newPath }) => {
    const result = await getDiffFileContents({
      environmentId: source.environmentId,
      input: {
        ...source.reference,
        ...(source.commit === null ? {} : { commit: source.commit }),
        changeType,
        oldPath,
        newPath,
      },
    });
    if (result._tag !== "Success") {
      throw squashAtomCommandFailure(result);
    }
    return result.value;
  }, source.cacheKey);
}
