// Rewrites `\p{Name}` inside a regular expression's character class to the
// code points the property holds, for the upstream files listed in
// `UNICODE_PROPERTY_CLASS_SOURCES` (lynx.config.ts).
//
// Why: the Lynx engine has no Unicode property escapes. The encoder refuses a
// main-thread script that holds such a literal ("invalid escape sequence in
// regular expression"), and a `new RegExp` with one throws when it runs. Most
// upstream uses sit inside functions the main thread never reaches, and the
// bundler drops them from its script; a module that builds its expressions
// while it loads (upstream's `@synara/shared/diagnosticsRedaction`, v2.3.0)
// keeps them there and stops the build.
//
// How: the members come from this Node's own `\p{Name}`, so the class matches
// exactly what upstream's expression matches on V8 with the same Unicode
// version. Only a property inside `[...]` is rewritten, which is where
// replacing it by a list of members means the same thing; the text is the same
// in a regex literal and in a `String.raw` template. Every expression must
// carry the `u` flag, because the members are written as `\u{...}`.
// `unicode-property-class-loader.test.mjs` checks both, and the equivalence.

const PROPERTY_ESCAPE = /\\p\{([A-Za-z_=]+)\}/g;
const MAX_CODE_POINT = 0x10ffff;
const expansions = new Map();

function escapeCodePoint(codePoint) {
  return `\\u{${codePoint.toString(16).toUpperCase()}}`;
}

/** The members of `\p{name}` as the body of a `u`-flag character class. */
export function expandUnicodeProperty(name) {
  const cached = expansions.get(name);
  if (cached !== undefined) return cached;
  const property = new RegExp(`^\\p{${name}}$`, "u");
  let body = "";
  let rangeStart = -1;
  for (let codePoint = 0; codePoint <= MAX_CODE_POINT + 1; codePoint += 1) {
    const member = codePoint <= MAX_CODE_POINT && property.test(String.fromCodePoint(codePoint));
    if (member && rangeStart < 0) rangeStart = codePoint;
    if (!member && rangeStart >= 0) {
      const rangeEnd = codePoint - 1;
      body += escapeCodePoint(rangeStart);
      if (rangeEnd > rangeStart) body += `-${escapeCodePoint(rangeEnd)}`;
      rangeStart = -1;
    }
  }
  expansions.set(name, body);
  return body;
}

/** Whether the text before `index` leaves a character class open. */
function insideCharacterClass(source, index) {
  const lineStart = source.lastIndexOf("\n", index) + 1;
  let open = false;
  for (let position = lineStart; position < index; position += 1) {
    const character = source[position];
    if (character === "\\") position += 1;
    else if (character === "[") open = true;
    else if (character === "]") open = false;
  }
  return open;
}

export function rewriteUnicodePropertyClasses(source) {
  return source.replace(PROPERTY_ESCAPE, (match, name, index) => {
    if (!insideCharacterClass(source, index)) {
      throw new Error(
        `unicode-property-class-loader: ${match} at offset ${index} is not inside a character class`,
      );
    }
    return expandUnicodeProperty(name);
  });
}

export default function unicodePropertyClassLoader(source) {
  return rewriteUnicodePropertyClasses(source);
}
