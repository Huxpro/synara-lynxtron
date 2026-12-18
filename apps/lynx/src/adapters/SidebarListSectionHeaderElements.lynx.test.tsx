import { fireEvent, render } from "@lynx-js/react/testing-library";
import { describe, expect, it, rs } from "@rstest/core";
import { readFileSync } from "node:fs";

import {
  SidebarListSectionHeaderAddProjectElement,
  SidebarListSectionHeaderContainerElement,
  SidebarListSectionHeaderMarkAllReadElement,
  SidebarListSectionHeaderSortElement,
  SidebarListSectionHeaderToolbarElement,
} from "./SidebarListSectionHeaderElements.lynx";

describe("sidebar list section header actions", () => {
  it("publishes a real accessible Add project action", () => {
    const onActivate = rs.fn();
    render(
      <SidebarListSectionHeaderContainerElement>
        <SidebarListSectionHeaderToolbarElement>
          <SidebarListSectionHeaderAddProjectElement onActivate={onActivate} />
        </SidebarListSectionHeaderToolbarElement>
      </SidebarListSectionHeaderContainerElement>,
    );

    const header = elementTree.root?.querySelector(".SharedSidebarListSectionHeader");
    const action = elementTree.root?.querySelector(".SharedSidebarListSectionHeaderAction");
    if (!header || !action) throw new Error("expected header Add project action");

    expect(action.getAttribute("accessibility-label")).toBe("Add project");
    fireEvent(header, new Event("bindEvent:mouseenter", { bubbles: true }));
    expect(header.getAttribute("class")).toContain("ui-hover");
    fireEvent.focus(action);
    expect(action.getAttribute("class")).toContain("ui-focus");
    fireEvent.tap(action);
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it("keeps Mark all as read in place and inert when nothing is unread", () => {
    const onActivate = rs.fn();
    const { rerender } = render(
      <SidebarListSectionHeaderMarkAllReadElement disabled onActivate={onActivate} />,
    );
    const disabled = elementTree.root?.querySelector(".SharedSidebarListSectionHeaderAction");
    if (!disabled) throw new Error("expected the Mark all as read action");
    expect(disabled.getAttribute("accessibility-label")).toBe("Mark all as read");
    expect(disabled.getAttribute("class")).toContain(
      "SharedSidebarListSectionHeaderAction--disabled",
    );
    fireEvent.tap(disabled);
    expect(onActivate).not.toHaveBeenCalled();

    rerender(
      <SidebarListSectionHeaderMarkAllReadElement disabled={false} onActivate={onActivate} />,
    );
    const enabled = elementTree.root?.querySelector(".SharedSidebarListSectionHeaderAction");
    if (!enabled) throw new Error("expected the Mark all as read action");
    expect(enabled.getAttribute("class")).not.toContain("--disabled");
    fireEvent.tap(enabled);
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it("matches the Web icon action and reveal anatomy", () => {
    const styles = readFileSync(
      new URL("./sidebar-list-section-header-elements.css", import.meta.url),
      "utf8",
    );
    const sidebarSource = readFileSync(
      new URL("../components/sidebar/Sidebar.lynx.tsx", import.meta.url),
      "utf8",
    );
    const paletteSource = readFileSync(
      new URL("../components/sidebar/SidebarSearchPalette.lynx.tsx", import.meta.url),
      "utf8",
    );

    expect(styles).toMatch(
      /\.SharedSidebarListSectionHeaderAction\s*\{[^}]*width:\s*20px;[^}]*height:\s*20px;[^}]*border-radius:\s*6px;[^}]*opacity:\s*0;[^}]*pointer-events:\s*none;/s,
    );
    expect(styles).toMatch(
      /\.SharedSidebarListSectionHeader\.ui-hover\s*\.SharedSidebarListSectionHeaderAction,\s*\.SharedSidebarListSectionHeaderAction\.ui-focus\s*\{[^}]*opacity:\s*1;[^}]*pointer-events:\s*auto;/s,
    );
    expect(styles).toMatch(
      /\.SharedSidebarListSectionHeaderActionIcon\s*\{[^}]*position:\s*absolute;[^}]*top:\s*3px;[^}]*left:\s*3px;[^}]*width:\s*14px;[^}]*height:\s*14px;/s,
    );
    expect(styles).toMatch(
      /\.SharedSidebarListSectionHeaderActionIcon--foreground\s*\{[^}]*opacity:\s*0;/s,
    );
    expect(styles).toMatch(
      /\.SharedSidebarListSectionHeaderAction\.ui-hover\s*\.SharedSidebarListSectionHeaderActionIcon--foreground,\s*\.SharedSidebarListSectionHeaderAction\.ui-focus\s*\.SharedSidebarListSectionHeaderActionIcon--foreground,\s*\.SharedSidebarListSectionHeaderAction\.ui-pressed\s*\.SharedSidebarListSectionHeaderActionIcon--foreground\s*\{[^}]*opacity:\s*1;/s,
    );
    expect(styles).toMatch(
      /\.SharedSidebarListSectionHeaderAction\.LxMenuTrigger\.ui-hover,\s*\.SharedSidebarListSectionHeaderAction\.LxMenuTrigger\.ui-pressed\s*\{[^}]*opacity:\s*1;/s,
    );
    expect(styles).toMatch(
      /\.SharedSidebarProjectSortPopup\s*\{[^}]*width:\s*176px;[^}]*min-height:\s*0;[^}]*padding:\s*4px;[^}]*border-radius:\s*10\.4px;[^}]*box-shadow:\s*0 4px 18px -6px rgba\(13, 13, 13, 0\.07\);/s,
    );
    expect(styles).toMatch(
      /\.SliceRoot--theme-dark \.SharedSidebarProjectSortPopup\s*\{[^}]*box-shadow:\s*0 6px 24px -10px rgba\(0, 0, 0, 0\.3\);/s,
    );
    expect(styles).toMatch(
      /\.SharedSidebarProjectSortPopup \.LxMenuItem\s*\{[^}]*min-height:\s*26px;[^}]*padding:\s*1px 10px;/s,
    );
    expect(styles).toMatch(
      /\.SharedSidebarProjectSortPopup \.LxMenuGroupLabel\s*\{[^}]*padding:\s*4px 8px;[^}]*font-size:\s*var\(--app-font-size-ui-sm, 12px\);[^}]*line-height:\s*16px;[^}]*font-weight:\s*500;/s,
    );
    expect(styles).toMatch(
      /\.SharedSidebarProjectSortPopup\s+\.SharedSidebarProjectSortGroupLabel--secondary\s*\{[^}]*padding-top:\s*8px;/s,
    );
    expect(sidebarSource).toContain("elementId={ADD_PROJECT_TRIGGER_ELEMENT_ID}");
    expect(
      readFileSync(new URL("./SidebarListSectionHeaderElements.lynx.tsx", import.meta.url), "utf8"),
    ).toContain("SharedSidebarListSectionHeader LynxWebHoverOwner");
    // The sidebar only requests the palette; the router owns its state and
    // the route-independent host keys the palette per open.
    const routerSource = readFileSync(new URL("../app/router.tsx", import.meta.url), "utf8");
    const paletteHostSource = readFileSync(
      new URL("../components/sidebar/SidebarSearchPaletteHost.lynx.tsx", import.meta.url),
      "utf8",
    );
    expect(sidebarSource).toContain('onOpenSearch("~/", ADD_PROJECT_TRIGGER_ELEMENT_ID)');
    expect(routerSource).toContain(
      'const [searchInitialQuery, setSearchInitialQuery] = useState("")',
    );
    expect(routerSource).toContain("paletteKey={searchPaletteKey}");
    expect(routerSource).toContain("initialQuery={searchInitialQuery}");
    expect(routerSource).toContain("focusLynxElementById(searchReturnFocusElementId)");
    expect(paletteHostSource).toContain("key={props.paletteKey}");
    expect(paletteHostSource).toContain("initialQuery={props.initialQuery}");
    expect(paletteSource).toContain("initialQuery={props.initialQuery}");
  });

  it("publishes project and thread sort radio groups", () => {
    const onProjectSortOrderChange = rs.fn();
    const onThreadSortOrderChange = rs.fn();
    render(
      <SidebarListSectionHeaderSortElement
        projectSortOrder="manual"
        threadSortOrder="updated_at"
        onProjectSortOrderChange={onProjectSortOrderChange}
        onThreadSortOrderChange={onThreadSortOrderChange}
      />,
    );

    const trigger = elementTree.root?.querySelector(".LxMenuTrigger");
    if (!trigger) throw new Error("expected project sort trigger");
    expect(trigger.getAttribute("aria-label")).toBe("Sort projects");
    fireEvent.tap(trigger);

    const items = elementTree.root?.querySelectorAll(".LxMenuItem") ?? [];
    expect(items).toHaveLength(5);
    expect(elementTree.root?.textContent).toContain("Sort projects");
    expect(elementTree.root?.textContent).toContain("Sort threads");
    expect(elementTree.root?.textContent).toContain("Last user message");
    expect(elementTree.root?.textContent).toContain("Created at");
  });

  it("persists sort choices through the canonical app-settings projection", () => {
    const sidebarSource = readFileSync(
      new URL("../components/sidebar/Sidebar.lynx.tsx", import.meta.url),
      "utf8",
    );
    expect(sidebarSource).toContain("readSettingsGeneralProjection(");
    expect(sidebarSource).toContain("writeSidebarSortProjection(");
    expect(sidebarSource).toContain(
      "setPersistedStorageItem(\n            APP_SETTINGS_STORAGE_KEY",
    );
    expect(sidebarSource).toContain("Keep the immediate sort selection.");
    expect(sidebarSource).toContain("The initialized Sidebar defaults remain usable");
    expect(sidebarSource).toContain("projectSortOrder,");
    expect(sidebarSource).toContain("threadSortOrder,");
  });
});
