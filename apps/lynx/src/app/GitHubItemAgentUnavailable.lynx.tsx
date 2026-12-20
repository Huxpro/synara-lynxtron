// FILE: GitHubItemAgentUnavailable.lynx.tsx
// Purpose: Where upstream's Code review detail offers "Send to agent" and the Ask side chat
//   (GitHubItemAgentActions, GitHubItemFloatingComposer, GitHubInboxSidechatDock), the
//   Native app shows the same two actions as unavailable and says why. Their backing (thread
//   start with an item context card, the route's side chat dock) is not ported.

import { Button } from "../components/ui/button";
import { LynxUnavailable } from "../components/ui/unavailable.lynx";

export const GITHUB_ITEM_AGENT_UNAVAILABLE_COPY =
  "Send to agent and Ask are not available in the Native app yet.";

export function GitHubItemAgentUnavailable(props: { readonly noun: "pull request" | "issue" }) {
  return (
    <view className="GitHubInboxAgentRow">
      <LynxUnavailable feature="Send to agent">
        <Button size="sm" variant="outline" aria-label="Send to agent">
          Send to agent
        </Button>
      </LynxUnavailable>
      <LynxUnavailable feature="Ask">
        <Button size="sm" variant="outline" aria-label={`Ask about this ${props.noun}`}>
          Ask
        </Button>
      </LynxUnavailable>
      <text className="GitHubInboxAgentNote">{GITHUB_ITEM_AGENT_UNAVAILABLE_COPY}</text>
    </view>
  );
}
