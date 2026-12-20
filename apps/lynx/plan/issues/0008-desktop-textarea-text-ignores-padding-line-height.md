# Draft issue 0008 — target: Lynxtron (desktop runtime), cc lynx-family/lynx

Filed as [lynxtron#500](https://github.com/lynx-family/lynxtron/issues/500) on 2026-12-20 (personal paths removed, the 0.0.21 input-crash note dropped).

**Suggested title:** [Desktop] `<textarea>` draws its text at the element's top-left and
ignores CSS `padding` and `line-height`

**Labels:** bug, css, platform/desktop

---

## Environment

- macOS 27.2 arm64
- `@lynx-js/lynxtron` `0.0.34` (devtool runtime)
- ReactLynx bundle built with `@lynx-js/rspeedy`, `enableCSSInheritance: true`
- System UI font (SF Pro), DPR 2

## Reproduction

```tsx
<view style={{ width: "180px", backgroundColor: "#00ff00" }}>
  <textarea
    maxlines={1}
    placeholder="Hxg Hxg"
    style={{
      height: "32px",
      paddingTop: "6px",
      paddingLeft: "10px",
      lineHeight: "18px",
      fontSize: "12px",
    }}
  />
</view>
```

Variants tried, with the same result: padding from a class, inline, as a shorthand and as
longhands; `line-height` 18/24/30/40px; heights 15–60px; font sizes 12 and 16px; Menlo;
1px border; `box-sizing: border-box`; `maxlines` 1 and 3; value set with `setValue` and
placeholder only.

## Actual

The text (value and placeholder) is drawn from the element's border-box top-left, about 2px
in from the left edge, at the font's own line spacing (about 1.2em):

| Style                                            | Ink top (12px text)              | Ink left |
| ------------------------------------------------ | -------------------------------- | -------- |
| no padding, no line-height                       | 3.0px                            | 3.0px    |
| `padding-top: 6px; line-height: 18px`            | 3.0px                            | 3.0px    |
| `padding-top: 10px` (class, inline or shorthand) | 3.0px                            | 3.0px    |
| `padding-left: 20px`                             | 3.0px                            | 3.0px    |
| `line-height: 40px`, 3 lines                     | 3.0px, then 14.5px between lines | 3.0px    |

`padding` and `line-height` change the element's layout size (an auto-height textarea with
`line-height: 40px` and three lines is 120px tall) but not where the text is drawn.
`vertical-align`, `text-single-line-vertical-align`, `line-height-mode`, the `line-spacing`
attribute and `text-indent` have no effect. `text-align`, `font-size`, `color` and
`::placeholder` are applied.

`<input>` behaves like a browser: its text is vertically centered in the content box and
honors `padding`.

## Expected

The same as the web and as `<input>`: text laid out inside the content box (inside
`padding`), each line box `line-height` tall with the glyphs centered in it (half-leading).

## Impact

Every Synara text field on Lynx Desktop uses a one-line `<textarea>`, because a focused
single-line `<input>` aborted on the first typed character (`Flutter text model must not be
null`, 0.0.21). All of them drew their text 1.5–9px above Electron's position. Synara now
works around it in one component (`apps/lynx/src/components/ui/native-text-field.lynx.tsx`,
04-lynx-patterns P-127): the field box is a wrapper view, and the native element is given
`line-height: 1.2` so its layout box is the line it draws. Multi-line line spacing cannot be
worked around: text stays ~1.2em apart instead of `line-height` apart (about 4px per line at
13px/19.5px).
