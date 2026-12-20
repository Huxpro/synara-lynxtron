import { forwardRef, useImperativeHandle, useRef } from "@lynx-js/react";
import type {
  BaseEvent,
  CSSProperties,
  NodesRef,
  TextAreaInputEvent,
  TextAreaProps,
} from "@lynx-js/types";

import { cx } from "./shared.lynx";
import "./primitives.css";

export type NativeTextFieldProps = Omit<TextAreaProps, "className" | "style" | "bindinput"> & {
  /** With `send-composing-input`, the event also says whether an IME composition is open. */
  readonly bindinput?: (
    event: BaseEvent<"bindinput", TextAreaInputEvent & { readonly isComposing: boolean }>,
  ) => void;
  /** Field box: size, padding, line-height, font and color. Applied to the wrapper view. */
  readonly className?: string;
  readonly style?: CSSProperties | string;
  /** Rules that only the native element can take (`::placeholder`, `caret-color`). */
  readonly nativeClassName?: string;
  /** Hyphenated attributes (`aria-*`, `accessibility-*`, `main-thread:*`) pass through. */
  readonly [attribute: `${string}-${string}` | `${string}:${string}`]: unknown;
};

/**
 * The one way to put a native `<textarea>` on screen.
 *
 * Lynxtron's native text editor ignores CSS padding and line-height when it draws: text
 * starts at the element's top-left and lines are spaced at the font's own height (~1.2em).
 * So the field box lives on a wrapper view that takes the consumer's class, and the native
 * element inside is sized to the line it actually draws (see 04-lynx-patterns P-127).
 */
export const NativeTextField = forwardRef<NodesRef, NativeTextFieldProps>(function NativeTextField(
  { className, style, nativeClassName, maxlines, bindinput, ...props },
  ref,
) {
  const nativeRef = useRef<NodesRef>(null);
  const focused = useRef(false);
  useImperativeHandle(ref, () => nativeRef.current as NodesRef, []);
  const multiline = (maxlines ?? 1) > 1;

  const focusFromFieldPadding = () => {
    "background only";
    if (focused.current || props.disabled || props.readonly) return;
    nativeRef.current?.invoke({ method: "focus" } as never).exec();
  };

  return (
    <view
      className={cx(
        "LxTextField",
        multiline ? "LxTextField--multi" : "LxTextField--single",
        className,
      )}
      style={style}
      bindtap={focusFromFieldPadding}
    >
      <textarea
        {...props}
        ref={nativeRef}
        bindinput={bindinput as TextAreaProps["bindinput"]}
        className={cx("LxTextField__native", nativeClassName)}
        maxlines={maxlines ?? 1}
        bindfocus={(event) => {
          "background only";
          focused.current = true;
          props.bindfocus?.(event);
        }}
        bindblur={(event) => {
          "background only";
          focused.current = false;
          props.bindblur?.(event);
        }}
      />
    </view>
  );
});
