import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { MultiFileDiff, Virtualizer } from "@pierre/diffs/react";
import type { FileDiff } from "@pierre/diffs";
import { useGT } from "gt-react";
import { Suspense, use, useRef } from "react";

import { Button } from "~/components/ui/button";
import { useDiffThemeName } from "~/lib/diffRendering";
import { PREFERRED_HIGHLIGHTER } from "~/lib/syntaxHighlighting";
import { DiffWorkerPoolProvider } from "../DiffWorkerPoolProvider";
import type { DiffBaseline, DiffBaselineFile } from "../diffs/diffBaselineStore";
import { useGoToDefinition } from "../diffs/goToDefinition";
import { projectFileCacheKey } from "./fileContentRevision";
import {
  FILE_LINK_REVEAL_UNSAFE_CSS,
  FileSurfaceFailure,
  FileSurfaceLoading,
} from "./fileSurfaceChrome";

type BaselineRead =
  | { readonly ok: true; readonly contents: string }
  | { readonly ok: false; readonly message: string };

// Reopening a file, or toggling back to its changes, reuses the baseline already read.
const MAX_CACHED_BASELINES = 24;
const baselineReads = new Map<string, Promise<BaselineRead>>();

function readBaseline(baseline: DiffBaseline, file: DiffBaselineFile): Promise<BaselineRead> {
  const key = JSON.stringify([baseline.cacheKey, file.oldPath, file.newPath]);
  const cached = baselineReads.get(key);
  if (cached) return cached;
  const read: Promise<BaselineRead> =
    file.changeType === "new"
      ? Promise.resolve({ ok: true, contents: "" })
      : baseline.readContents(file).then(
          (contents) => ({ ok: true, contents: contents.oldContents }),
          (error: unknown) => {
            baselineReads.delete(key);
            return { ok: false, message: thrownErrorMessage(error) ?? String(error) };
          },
        );
  baselineReads.set(key, read);
  if (baselineReads.size > MAX_CACHED_BASELINES) {
    const oldest = baselineReads.keys().next().value;
    if (oldest !== undefined) baselineReads.delete(oldest);
  }
  return read;
}

interface FileChangesSurfaceProps {
  readonly environmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef;
  readonly cwd: string;
  readonly relativePath: string;
  readonly contents: string;
  readonly baseline: DiffBaseline;
  readonly baselineFile: DiffBaselineFile;
  readonly resolvedTheme: "light" | "dark";
  readonly wordWrap: boolean;
  readonly revealLine: number | null;
  readonly revealRequestId: number;
  readonly onShowFile: () => void;
}

/** The whole file on disk with what changed since the Diff tab's baseline marked inline. */
export function FileChangesSurface(props: FileChangesSurfaceProps) {
  return (
    <Suspense fallback={<FileSurfaceLoading />}>
      <FileChangesDiff {...props} read={readBaseline(props.baseline, props.baselineFile)} />
    </Suspense>
  );
}

function FileChangesDiff({
  environmentId,
  threadRef,
  cwd,
  relativePath,
  contents,
  baselineFile,
  baseline,
  resolvedTheme,
  wordWrap,
  revealLine,
  revealRequestId,
  onShowFile,
  read,
}: FileChangesSurfaceProps & { readonly read: Promise<BaselineRead> }) {
  const gt = useGT();
  const result = use(read);
  const diffThemeName = useDiffThemeName(resolvedTheme);
  const goToDefinition = useGoToDefinition({
    threadRef,
    environmentId,
    cwd,
    sourcePath: relativePath,
    enabled: true,
  });
  const revealedRequestRef = useRef<number | null>(null);

  if (!result.ok) {
    return (
      <FileSurfaceFailure
        message={gt`Could not load this file's changes: ${{ message: result.message }}`}
        actions={
          <Button type="button" size="xs" variant="outline" onClick={onShowFile}>
            {gt`Show file`}
          </Button>
        }
      />
    );
  }

  // The jump target is a line of the file on disk, the diff's new side.
  const handlePostRender = (_node: HTMLElement, instance: FileDiff<undefined>) => {
    if (revealLine === null || revealedRequestRef.current === revealRequestId) return;
    if (!("scrollToLine" in instance) || typeof instance.scrollToLine !== "function") return;
    revealedRequestRef.current = revealRequestId;
    instance.scrollToLine(revealLine, "center", () => {});
  };

  return (
    <DiffWorkerPoolProvider>
      <div className="flex min-h-0 flex-1">
        <Virtualizer
          className="file-preview-virtualizer min-h-0 flex-1 overflow-auto"
          config={{ overscrollSize: 600, intersectionObserverMargin: 1200 }}
        >
          <MultiFileDiff
            oldFile={{
              name: baselineFile.oldPath,
              contents: result.contents,
              cacheKey: `${baseline.cacheKey}:old:${baselineFile.oldPath}`,
            }}
            newFile={{
              name: relativePath,
              contents,
              cacheKey: `changes:${environmentId}:${projectFileCacheKey(cwd, relativePath, contents)}`,
            }}
            options={{
              diffStyle: "unified",
              expandUnchanged: true,
              disableFileHeader: true,
              overflow: wordWrap ? "wrap" : "scroll",
              theme: diffThemeName,
              preferredHighlighter: PREFERRED_HIGHLIGHTER,
              themeType: resolvedTheme,
              unsafeCSS: FILE_LINK_REVEAL_UNSAFE_CSS,
              onPostRender: handlePostRender,
              ...goToDefinition.tokenOptions,
            }}
            className="min-h-full"
          />
        </Virtualizer>
        {goToDefinition.picker}
      </div>
    </DiffWorkerPoolProvider>
  );
}
