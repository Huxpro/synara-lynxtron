// Upstream's hook reads reduced motion from `matchMedia`, which never matches on Lynx.
import { useEffect, useRef, useState } from "@lynx-js/react";
import {
  createSmoothRevealState,
  stepSmoothReveal,
  type SmoothRevealState,
} from "../generated/smoothReveal.generated";

import { useLynxReducedMotion } from "../platform/motion.lynx";
import { window as lynxWindow } from "../platform/browserEnvironment.lynx";

export function useSmoothStreamedText(text: string, isStreaming: boolean): string {
  const reduceMotion = useLynxReducedMotion();
  const animate = isStreaming && !reduceMotion;
  const [revealed, setRevealed] = useState(text);
  const targetRef = useRef(text);
  const stateRef = useRef<SmoothRevealState>(createSmoothRevealState(text.length));
  const emittedRef = useRef(text.length);
  const frameRef = useRef<number | null>(null);

  useEffect(() => {
    "background only";
    const cancel = () => {
      if (frameRef.current !== null) lynxWindow.cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    };
    const tick = (now: number) => {
      frameRef.current = null;
      const target = targetRef.current;
      const step = stepSmoothReveal(stateRef.current, now, target.length, emittedRef.current);
      if (step.emitCount !== null) {
        emittedRef.current = step.emitCount;
        setRevealed(step.emitCount >= target.length ? target : target.slice(0, step.emitCount));
      }
      if (!step.done) frameRef.current = lynxWindow.requestAnimationFrame(tick);
    };
    const previousTarget = targetRef.current;
    const isAppendOnly = text.length >= previousTarget.length && text.startsWith(previousTarget);
    targetRef.current = text;
    if (!animate || !isAppendOnly) {
      cancel();
      stateRef.current = createSmoothRevealState(text.length);
      emittedRef.current = text.length;
      setRevealed(text);
      return;
    }
    if (text.length > stateRef.current.shown && frameRef.current === null)
      frameRef.current = lynxWindow.requestAnimationFrame(tick);
  }, [animate, text]);

  useEffect(
    () => () => {
      "background only";
      if (frameRef.current !== null) lynxWindow.cancelAnimationFrame(frameRef.current);
    },
    [],
  );

  return animate ? revealed : text;
}
