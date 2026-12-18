import { type ReactNode } from "react";

import { PanelStateMessageElement } from "~/components/chat/PanelStateMessageElements";
import type { SystemStateIntent } from "~/components/systemStateSemantics";

export function PanelStateMessage(props: {
  children: ReactNode;
  density?: "comfortable" | "compact";
  fill?: "full" | "flex";
  className?: string;
  intent?: SystemStateIntent;
  announcement?: string;
}) {
  const density = props.density ?? "comfortable";
  const fill = props.fill ?? "full";
  return (
    <PanelStateMessageElement
      density={density}
      fill={fill}
      className={props.className}
      intent={props.intent ?? "plain"}
      announcement={props.announcement}
    >
      {props.children}
    </PanelStateMessageElement>
  );
}
