import { createElement, useEffect, useState } from "@lynx-js/react";
import { FEEDBACK_CATEGORIES, type FeedbackCategory } from "@synara-web/feedback";
import { t } from "~/i18n";

import { Button } from "../ui/button.lynx";
import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "../ui/dialog.lynx";
import { useLynxInteractiveState } from "../ui/interactive-state.lynx";
import "./feedback-dialog.css";
import { NativeTextField } from "../ui/native-text-field.lynx";

interface NativeFeedbackInputEvent {
  readonly detail: { readonly value: string };
}

function FeedbackCategoryChip(props: {
  readonly category: (typeof FEEDBACK_CATEGORIES)[number];
  readonly disabled: boolean;
  readonly selected: boolean;
  readonly onSelect: () => void;
}) {
  const interaction = useLynxInteractiveState({
    baseClassName:
      "FeedbackCategoryChip" + (props.selected ? " FeedbackCategoryChip--selected" : ""),
    accessibleLabel: props.category.label + " feedback",
    disabled: props.disabled,
    onActivate: props.onSelect,
  });
  return (
    <view
      className={interaction.className}
      accessibility-role="button"
      accessibility-state={{ selected: props.selected }}
      {...interaction.eventProps}
    >
      <text className="FeedbackCategoryChipMark">{props.selected ? "−" : "+"}</text>
      <text className="FeedbackCategoryChipLabel">{props.category.label}</text>
    </view>
  );
}

export function FeedbackDialogLynx(props: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** The category an opening dialog starts on; upstream's "Report a bug" passes "bug". */
  readonly initialCategory?: FeedbackCategory | null;
}) {
  const [category, setCategory] = useState<FeedbackCategory | null>(null);
  const initialCategory = props.initialCategory ?? null;
  useEffect(() => {
    if (props.open) setCategory(initialCategory);
  }, [props.open, initialCategory]);
  const [details, setDetails] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const canSubmit = details.trim().length > 0 && !isSending;

  const handleOpenChange = (open: boolean) => {
    "background only";
    if (isSending) return;
    props.onOpenChange(open);
    if (!open) {
      setCategory(null);
      setDetails("");
      setError(null);
    }
  };

  const submit = async () => {
    "background only";
    if (!canSubmit) return;
    setIsSending(true);
    setError(null);
    try {
      const { bridgeCall } = await import(/* webpackMode: "eager" */ "../../platform/bridge");
      // The host redacts the details and sends them with the category, as upstream does.
      await bridgeCall("feedbackSubmit", { submission: { category, details } });
      setIsSending(false);
      setCategory(null);
      setDetails("");
      setError(null);
      props.onOpenChange(false);
    } catch (submissionError) {
      setIsSending(false);
      setError(
        submissionError instanceof Error
          ? submissionError.message
          : "An unexpected delivery error occurred.",
      );
    }
  };

  return (
    <Dialog open={props.open} onOpenChange={handleOpenChange}>
      <DialogPopup className="FeedbackDialogLynx" showCloseButton={!isSending}>
        <DialogHeader className="FeedbackDialogHeader">
          <DialogTitle className="FeedbackDialogTitle">
            {category === "bug" ? t("workspace:reportABug") : t("common:shareFeedback")}
          </DialogTitle>
        </DialogHeader>
        <DialogPanel className="FeedbackDialogPanel">
          <view
            className="FeedbackCategoryList"
            accessibility-element
            accessibility-label="Feedback category"
          >
            {FEEDBACK_CATEGORIES.map((option) => (
              <FeedbackCategoryChip
                key={option.value}
                category={option}
                disabled={isSending}
                selected={category === option.value}
                onSelect={() =>
                  setCategory((current) => (current === option.value ? null : option.value))
                }
              />
            ))}
          </view>
          {createElement(NativeTextField, {
            className: "FeedbackDetailsInput",
            "accessibility-element": true,
            "accessibility-label": "Feedback details",
            "default-value": details,
            disabled: isSending,
            focusable: !isSending,
            maxlength: 5000,
            maxlines: 8,
            placeholder: "Share details (required)",
            "send-composing-input": true,
            bindinput: (event: NativeFeedbackInputEvent) => {
              setDetails(event.detail.value);
              setError(null);
            },
          })}
          <text className="FeedbackPrivacyNote">{t("common:feedbackSendsCategoryAndDetails")}</text>
          {error ? (
            <text className="FeedbackDialogError" accessibility-element accessibility-role="alert">
              {error}
            </text>
          ) : null}
          <Button
            className="FeedbackSubmitButton"
            disabled={!canSubmit}
            onClick={() => void submit()}
          >
            {isSending ? "Sending…" : "Submit"}
          </Button>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
