import "./index.css";
import { root, useEffect, useState } from "@lynx-js/react";

declare const NativeModules: { nodejs: { exposed: Record<string, (...a: unknown[]) => unknown> } };
const props = lynx.__globalProps as { mode: string; rows: number; reps?: number };
const MODE = props.mode;
const ROWS = props.rows;
const REPS = props.reps ?? 12;

function log(o: unknown) {
  "background only";
  NativeModules.nodejs.exposed.log(JSON.stringify(o));
}

const PALETTE = ["#c678dd", "#61afef", "#98c379", "#e5c07b", "#abb2bf", "#56b6c2", "#e06c75"];
const WORDS = "the renderer keeps a list of rows and measures each item before it paints the visible window again".split(" ");
function para(i: number, n: number) {
  const out: string[] = [];
  for (let k = 0; k < n; k++) out.push(WORDS[(i * 7 + k * 3) % WORDS.length]);
  return out.join(" ");
}
type Tok = { c: string; color: string };
function codeLines(i: number): Tok[][] {
  const lines: Tok[][] = [];
  for (let l = 0; l < 5; l++) {
    const toks: Tok[] = [];
    for (let t = 0; t < 9; t++) toks.push({ c: (t % 2 ? " " : "") + WORDS[(i + l * 5 + t) % WORDS.length], color: PALETTE[(l + t) % PALETTE.length] });
    lines.push(toks);
  }
  return lines;
}

function InlinePara({ i }: { i: number }) {
  return (
    <view className="p">
      <text className="t">
        <text>{para(i, 14)} </text>
        <text className="code">inlineCode()</text>
        <text> {para(i + 1, 10)} </text>
        <text className="b">bold words</text>
        <text> {para(i + 2, 12)}</text>
      </text>
    </view>
  );
}

function RowTree({ i }: { i: number }) {
  const lines = codeLines(i);
  return (
    <view className="row">
      <InlinePara i={i} />
      <view className="ul">
        {[0, 1, 2].map((k) => (
          <view className="li" key={k}>
            <view className="marker"><text className="t">•</text></view>
            <view className="libody"><text className="t">{para(i + k, 9)}</text></view>
          </view>
        ))}
      </view>
      <view className="codeshell">
        <view className="codehdr">
          <view className="codetitle"><text className="t small">ts</text></view>
          <view className="codeactions"><view className="btn" /><view className="btn" /></view>
        </view>
        <scroll-view className="codescroll" scroll-x>
          <view className="codeblock">
            <text className="t mono">
              {lines.map((line, li) => (
                <text key={li}>
                  {line.map((tok, ti) => (
                    <text key={ti} style={{ color: tok.color }}>{tok.c}</text>
                  ))}
                  {li < lines.length - 1 ? "\n" : ""}
                </text>
              ))}
            </text>
          </view>
        </scroll-view>
      </view>
      <InlinePara i={i + 3} />
      <view className="footer"><view className="btn" /><view className="btn" /><view className="btn" /></view>
    </view>
  );
}

function RowFlat({ i }: { i: number }) {
  const lines = codeLines(i);
  return (
    <view className="row">
      <view className="p"><text className="t">{`${para(i, 14)} inlineCode() ${para(i + 1, 10)} bold words ${para(i + 2, 12)}`}</text></view>
      <view className="ul"><text className="t">{[0, 1, 2].map((k) => `•  ${para(i + k, 9)}`).join("\n")}</text></view>
      <view className="codeshell">
        <view className="codeblock">
          <text className="t mono">{lines.map((l) => l.map((t) => t.c).join("")).join("\n")}</text>
        </view>
      </view>
      <view className="p"><text className="t">{`${para(i + 3, 14)} inlineCode() ${para(i + 4, 10)} bold words ${para(i + 5, 12)}`}</text></view>
    </view>
  );
}

function rowMarkdown(i: number) {
  const lines = codeLines(i);
  return `${para(i, 14)} \`inlineCode()\` ${para(i + 1, 10)} **bold words** ${para(i + 2, 12)}\n\n${[0, 1, 2]
    .map((k) => `- ${para(i + k, 9)}`)
    .join("\n")}\n\n\`\`\`ts\n${lines.map((l) => l.map((t) => t.c).join("")).join("\n")}\n\`\`\`\n\n${para(i + 3, 14)} \`inlineCode()\` ${para(i + 4, 10)} **bold words** ${para(i + 5, 12)}`;
}

function RowSingle({ i }: { i: number }) {
  return (
    <view className="row">
      <text className="t">{rowMarkdown(i)}</text>
    </view>
  );
}

function RowMarkdown({ i }: { i: number }) {
  return (
    <view className="row" bindlayoutchange={(e: any) => { if (i === 0) log({ mdLayout: e.detail }); }}>
      {/* @ts-expect-error probe */}
      <markdown className="md" content={rowMarkdown(i)} />
    </view>
  );
}

let t0 = 0;
const ROW = { tree: RowTree, flat: RowFlat, single: RowSingle, markdown: RowMarkdown }[MODE] ?? RowTree;

function Probe() {
  const [rep, setRep] = useState(0);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const obs = lynx.performance.createObserver((e: any) => {
      if (e.entryType !== "pipeline") return;
      const id = e.identifier as string;
      if (!id || !id.startsWith("open-")) return;
      log({ mode: MODE, rows: ROWS, id, mts: e.mtsRenderEnd - e.mtsRenderStart, resolve: e.resolveEnd - e.resolveStart, layout: e.layoutEnd - e.layoutStart, paintOps: e.paintingUiOperationExecuteEnd - e.paintingUiOperationExecuteStart, layoutOps: e.layoutUiOperationExecuteEnd - e.layoutUiOperationExecuteStart, total: e.paintEnd - e.pipelineStart, e2e: e.paintEnd - t0, dom: e.dom_size, bgRender: e.frameworkRenderingTiming ? e.frameworkRenderingTiming.diffVdomEnd - e.frameworkRenderingTiming.diffVdomStart : null, draw: e.hostPlatformTiming ? e.hostPlatformTiming.doDrawEnd - e.paintEnd : null, raw: rep === 0 ? e : undefined });
    });
    obs.observe(["pipeline"]);
  }, []);
  useEffect(() => {
    const t = setTimeout(() => {
      if (shown) {
        setShown(false);
        if (rep + 1 >= REPS) { log({ done: true, mode: MODE }); NativeModules.nodejs.exposed.quit(); }
        else setRep(rep + 1);
      } else { t0 = Date.now(); setShown(true); }
    }, shown ? 600 : 400);
    return () => clearTimeout(t);
  }, [shown, rep]);
  return (
    <scroll-view className="root" scroll-y>
      {shown ? (
        <view __lynx_timing_flag={`open-${rep}`} className="list">
          {Array.from({ length: ROWS }, (_, i) => <ROW key={`${rep}-${i}`} i={i + rep} />)}
        </view>
      ) : <view className="list" />}
    </scroll-view>
  );
}

function Inputs() {
  useEffect(() => { setTimeout(() => NativeModules.nodejs.exposed.quit(), Number((lynx.__globalProps as any).holdMs ?? 30000)); }, []);
  const on = (tag: string) => ({
    bindinput: (e: any) => log({ tag, input: e.detail, t: Date.now() }),
    bindlayoutchange: (e: any) => log({ tag, layout: e.detail }),
    bindfocus: () => log({ tag, focus: true }),
  });
  const X: any = {};
  return (
    <view className="list">
      <text className="t">textarea</text>
      <textarea className="inp" placeholder="textarea" {...on("textarea")} />
      <text className="t">x-textarea-ng</text>
      {/* @ts-expect-error probe */}
      <x-textarea-ng className="inp" placeholder="x-textarea-ng" {...on("x-textarea-ng")} />
      <text className="t">x-textarea</text>
      {/* @ts-expect-error probe */}
      <x-textarea className="inp" placeholder="x-textarea" {...on("x-textarea")} />
      <text className="t">input</text>
      <input className="inp" placeholder="input" {...on("input")} />
      <text className="t">x-input-ng</text>
      {/* @ts-expect-error probe */}
      <x-input-ng className="inp" placeholder="x-input-ng" {...on("x-input-ng")} />
      <text className="t">x-input</text>
      {/* @ts-expect-error probe */}
      <x-input className="inp" placeholder="x-input" {...on("x-input")} />
    </view>
  );
}

root.render(MODE === "inputs" ? <Inputs /> : <Probe />);
