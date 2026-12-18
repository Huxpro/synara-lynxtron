import { root } from "@lynx-js/react";

import { HostInputProbe } from "./HostInputProbe";

root.render(<HostInputProbe />);

if (import.meta.webpackHot) {
  import.meta.webpackHot.accept();
}
