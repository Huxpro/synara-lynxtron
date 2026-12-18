// The control above a thread's first loaded row: upstream v1.0.2 subscribes to
// a thread with a 100-message window and loads older pages on request
// (`threadHistory.ts`, shared with Web). Labels and states follow upstream's
// `ImportedHistoryButton` as `ChatTranscriptPane` uses it for native history.

import { ThreadId } from "@synara/contracts";
import { ensureThreadHistoryLoaded, useThreadHistory } from "@synara-web/threadHistory";

import { Button } from "../components/ui/button";
import "./transcript-history-control.css";

export function historyControlLabel(history: {
  readonly nextCursor: unknown;
  readonly loading: boolean;
  readonly error: string | null;
}): string {
  if (!history.nextCursor && !history.error && !history.loading) return "Start of conversation";
  if (history.loading) return "Loading earlier messages…";
  return history.error ? "Retry loading earlier messages" : "Load earlier messages";
}

export function TranscriptHistoryControl(props: {
  readonly threadId: string;
  /** Called after older rows were merged, to keep the reader's place. */
  readonly onLoaded: () => void;
  /** Called once every older page is loaded, to show the first message. */
  readonly onFirstMessage: () => void;
}) {
  const history = useThreadHistory(props.threadId);
  if (!history.available) return null;
  const complete = !history.nextCursor && !history.error && !history.loading;
  return (
    <view className="TranscriptHistoryControl">
      <Button
        size="sm"
        variant="ghost"
        disabled={history.loading || complete}
        onClick={() => {
          void history.load().then((loaded) => {
            if (loaded) props.onLoaded();
          });
        }}
      >
        <text className="TranscriptHistoryControlLabel">{historyControlLabel(history)}</text>
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={history.loading}
        onClick={() => {
          void ensureThreadHistoryLoaded(ThreadId.makeUnsafe(props.threadId)).then(
            props.onFirstMessage,
          );
        }}
      >
        <text className="TranscriptHistoryControlLabel">Go to first message</text>
      </Button>
      {history.error ? (
        <text className="TranscriptHistoryControlError">{history.error}</text>
      ) : null}
    </view>
  );
}
