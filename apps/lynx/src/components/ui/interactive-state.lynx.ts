import { useState } from "@lynx-js/react";
import { useLynxInteractionDisabled } from "./interaction-scope.lynx";
import { consumeProgrammaticLynxFocus } from "./focus.lynx";
import {
  announceLynxUnavailable,
  LYNX_UNAVAILABLE_ACCESSIBILITY_VALUE,
  LYNX_UNAVAILABLE_CLASS_NAME,
  LYNX_UNAVAILABLE_STYLE,
  useLynxUnavailableFeature,
} from "./unavailable.lynx";

export interface LynxInteractiveState {
  readonly focused: boolean;
  readonly hovered: boolean;
  readonly pressed: boolean;
}

export type LynxAccessibilityTrait =
  | "text"
  | "image"
  | "button"
  | "link"
  | "header"
  | "search"
  | "selected"
  | "playable"
  | "keyboard"
  | "summary"
  | "disabled"
  | "updating"
  | "adjustable"
  | "tabbar"
  | "none";

export interface LynxInteractiveAccessibilityOptions {
  readonly accessibilityElement?: boolean;
  readonly accessibilityTraits?: LynxAccessibilityTrait;
  readonly accessibilityValue?: string;
  readonly accessibleLabel?: string;
  readonly onActivate?: (() => void) | undefined;
  readonly onIntent?: (() => void) | undefined;
}

export function lynxInteractiveAccessibilityProps(options: LynxInteractiveAccessibilityOptions) {
  const hasAccessibleLabel = Boolean(options.accessibleLabel?.trim());
  const actionable = options.onActivate !== undefined;
  const accessibilityElement =
    options.accessibilityElement ?? (hasAccessibleLabel || actionable ? true : undefined);
  return {
    "accessibility-element": accessibilityElement,
    "accessibility-label": options.accessibleLabel,
    "accessibility-trait":
      options.accessibilityTraits ?? (accessibilityElement ? "button" : undefined),
    "accessibility-value": options.accessibilityValue,
  } as const;
}

export function isLynxActivationKey(key: string): boolean {
  return key === "Enter" || key === " " || key === "Space" || key === "Spacebar";
}

export function handleLynxActivationKey(
  event: { key: string; preventDefault?: () => void },
  onActivate: () => void,
): boolean {
  if (!isLynxActivationKey(event.key)) return false;
  event.preventDefault?.();
  onActivate();
  return true;
}

export function lynxInteractiveClassName(
  baseClassName: string,
  state: LynxInteractiveState,
): string {
  return `${baseClassName}${state.hovered ? " ui-hover" : ""}${
    state.focused ? " ui-focus" : ""
  }${state.pressed ? " ui-pressed" : ""}`;
}

export function lynxNestedInteractiveEventProps(
  eventProps: ReturnType<typeof useLynxInteractiveState>["eventProps"],
) {
  const {
    bindmousedown,
    bindmouseup,
    bindtouchstart,
    bindtouchend,
    bindtouchcancel,
    bindtap,
    ...nonPointerEventProps
  } = eventProps;
  return {
    ...nonPointerEventProps,
    catchmousedown: bindmousedown,
    catchmouseup: bindmouseup,
    catchtouchstart: bindtouchstart,
    catchtouchend: bindtouchend,
    catchtouchcancel: bindtouchcancel,
    catchtap: bindtap,
  };
}

export function useLynxInteractiveState(
  options: {
    readonly baseClassName: string;
    readonly disabled?: boolean;
    readonly focusable?: boolean;
    readonly programmaticFocusId?: string;
    /** A feature the Native app does not have yet; overrides an enclosing `LynxUnavailable`. */
    readonly unavailable?: string | null;
  } & LynxInteractiveAccessibilityOptions,
) {
  const scopeDisabled = useLynxInteractionDisabled();
  const scopeUnavailable = useLynxUnavailableFeature();
  const disabled = scopeDisabled || (options.disabled ?? false);
  const unavailable = disabled ? null : (options.unavailable ?? scopeUnavailable);
  const inert = disabled || unavailable !== null;
  const onActivate =
    unavailable !== null ? () => announceLynxUnavailable(unavailable) : options.onActivate;
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pressed, setPressed] = useState(false);
  const state = { hovered, focused, pressed };
  const clearPressed = () => setPressed(false);
  const className = lynxInteractiveClassName(options.baseClassName, state);
  return {
    disabled,
    unavailable,
    className: unavailable !== null ? `${className} ${LYNX_UNAVAILABLE_CLASS_NAME}` : className,
    eventProps: {
      ...lynxInteractiveAccessibilityProps({
        ...options,
        onActivate,
        accessibilityValue:
          unavailable !== null ? LYNX_UNAVAILABLE_ACCESSIBILITY_VALUE : options.accessibilityValue,
      }),
      ...(unavailable !== null ? { style: LYNX_UNAVAILABLE_STYLE } : {}),
      focusable: !inert && (options.focusable ?? onActivate !== undefined),
      "aria-disabled": inert,
      bindmouseenter: inert
        ? undefined
        : () => {
            setHovered(true);
            options.onIntent?.();
          },
      bindmouseleave: inert
        ? undefined
        : () => {
            setHovered(false);
            clearPressed();
          },
      bindmousedown: inert ? undefined : () => setPressed(true),
      bindmouseup: inert ? undefined : clearPressed,
      bindtouchstart: inert ? undefined : () => setPressed(true),
      bindtouchend: inert ? undefined : clearPressed,
      bindtouchcancel: inert ? undefined : clearPressed,
      bindfocus: inert
        ? undefined
        : () => {
            setFocused(
              options.programmaticFocusId
                ? !consumeProgrammaticLynxFocus(options.programmaticFocusId)
                : true,
            );
            options.onIntent?.();
          },
      bindblur: inert
        ? undefined
        : () => {
            setFocused(false);
            clearPressed();
          },
      bindkeydown:
        inert || !onActivate
          ? undefined
          : (event: { key: string; preventDefault?: () => void }) => {
              handleLynxActivationKey(event, onActivate);
            },
      bindtap: disabled || !onActivate ? undefined : onActivate,
    },
  };
}
