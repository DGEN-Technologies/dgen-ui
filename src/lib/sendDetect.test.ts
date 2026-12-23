import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { compile } from "svelte/compiler";
import ts from "typescript";
import { detectSendInputType } from "./sendDetect";

describe("detectSendInputType (Send page label)", () => {
  const cases: [string, string, ReturnType<typeof detectSendInputType>][] = [
    ["Bitcoin bech32", "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4", "bitcoin"],
    [
      "Bitcoin taproot",
      "bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0",
      "bitcoin",
    ],
    [
      "Bitcoin URI",
      "bitcoin:bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4?amount=0.001",
      "bitcoin",
    ],
    [
      "Lightning invoice",
      "lnbc10u1pjqexampleexampleexampleexampleexampleexample",
      "lightning",
    ],
    ["Lightning URI", "lightning:LNBC10U1PJQEXAMPLE", "lightning"],
    ["Lightning address", "alice@dgentech.io", "lnurl"],
    [
      "Liquid bech32",
      "lq1qq2xvpcvfup5j8zscjq05u2wxxjcyewk7979f3mmz5l7uw5pqmx6xf5xy50hsn6vhkm5euwt72x878eq6zxx2z58hd7zrsg9qn",
      "liquid",
    ],
    [
      "EVM 0x address",
      "0x742d35Cc6634C0532925a3b844Bc454e4438f44e",
      "crosschain",
    ],
    ["Tron address", "T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb", "crosschain"],
    [
      "Solana address",
      "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
      "crosschain",
    ],
    ["nonsense", "this-is-not-a-payment", null],
    ["empty", "", null],
  ];

  for (const [name, input, expected] of cases) {
    it("labels " + name + " as " + expected, () => {
      expect(detectSendInputType(input)).toBe(expected);
    });
  }

  it("handles surrounding whitespace and missing input without throwing", () => {
    expect(
      detectSendInputType("  0x742d35Cc6634C0532925a3b844Bc454e4438f44e \n"),
    ).toBe("crosschain");
    expect(detectSendInputType(undefined)).toBeNull();
    expect(detectSendInputType(null)).toBeNull();
  });
});

// Guard against undefined names (missing imports) in Send and Receive screens.
// Svelte compiles a use:action to "name?.(...)", and optional chaining does
// not protect an undeclared name, so a missing import throws a ReferenceError
// in the browser. This compiles each screen and reports any name that is read
// but never declared or imported.
const GLOBALS = new Set(
  "window document navigator console localStorage sessionStorage fetch setTimeout clearTimeout setInterval clearInterval requestAnimationFrame cancelAnimationFrame Promise JSON Math Object Array String Number Boolean Date RegExp Error Map Set WeakMap WeakSet Symbol BigInt URL URLSearchParams Blob File FileReader FormData Headers Request Response AbortController AbortSignal crypto location history alert confirm prompt undefined NaN Infinity parseInt parseFloat isNaN isFinite encodeURIComponent decodeURIComponent encodeURI decodeURI Intl performance queueMicrotask structuredClone globalThis CustomEvent Event KeyboardEvent MouseEvent HTMLElement Element Node Image Audio indexedDB atob btoa TextEncoder TextDecoder Uint8Array Uint32Array ArrayBuffer DataView IntersectionObserver ResizeObserver MutationObserver Notification screen matchMedia getComputedStyle DOMParser WebSocket self global Reflect Proxy TypeError RangeError DOMException CSS Function NDEFReader".split(
    /\s+/,
  ),
);

function declaredNames(node: any, out: Set<string>) {
  if (!node) return;
  switch (node.type) {
    case "Identifier":
      out.add(node.name);
      break;
    case "ObjectPattern":
      for (const p of node.properties)
        declaredNames(p.type === "RestElement" ? p.argument : p.value, out);
      break;
    case "ArrayPattern":
      for (const el of node.elements) declaredNames(el, out);
      break;
    case "RestElement":
      declaredNames(node.argument, out);
      break;
    case "AssignmentPattern":
      declaredNames(node.left, out);
      break;
  }
}

function undefinedNames(file: string): string[] {
  const js = compile(readFileSync(file, "utf8"), {
    filename: file,
    generate: "client",
  }).js.code;
  const sf = ts.createSourceFile(
    "compiled.js",
    js,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );

  // Every name declared or imported anywhere in the compiled output.
  const declared = new Set<string>();
  const declareBinding = (name: ts.BindingName) => {
    if (ts.isIdentifier(name)) declared.add(name.text);
    else
      for (const el of name.elements)
        if (!ts.isOmittedExpression(el)) declareBinding(el.name);
  };
  const collect = (n: ts.Node) => {
    if (ts.isVariableDeclaration(n) || ts.isParameter(n))
      declareBinding(n.name);
    else if (
      (ts.isFunctionDeclaration(n) ||
        ts.isFunctionExpression(n) ||
        ts.isClassDeclaration(n) ||
        ts.isClassExpression(n)) &&
      n.name
    )
      declared.add(n.name.text);
    else if (ts.isImportDeclaration(n) && n.importClause) {
      const c = n.importClause;
      if (c.name) declared.add(c.name.text);
      if (c.namedBindings) {
        if (ts.isNamespaceImport(c.namedBindings))
          declared.add(c.namedBindings.name.text);
        else
          for (const e of c.namedBindings.elements) declared.add(e.name.text);
      }
    } else if (ts.isCatchClause(n) && n.variableDeclaration)
      declareBinding(n.variableDeclaration.name);
    ts.forEachChild(n, collect);
  };
  collect(sf);

  // Names that are read as values (not property names, labels, etc.).
  const undef = new Set<string>();
  const visit = (n: ts.Node) => {
    if (ts.isIdentifier(n)) {
      const p = n.parent;
      const skip =
        (ts.isPropertyAccessExpression(p) && p.name === n) ||
        (ts.isPropertyAssignment(p) && p.name === n) ||
        (ts.isPropertyDeclaration(p) && p.name === n) ||
        (ts.isMethodDeclaration(p) && p.name === n) ||
        ((ts.isGetAccessorDeclaration(p) || ts.isSetAccessorDeclaration(p)) &&
          p.name === n) ||
        (ts.isLabeledStatement(p) && p.label === n) ||
        ((ts.isBreakStatement(p) || ts.isContinueStatement(p)) &&
          p.label === n) ||
        ts.isMetaProperty(p) ||
        ts.isImportSpecifier(p) ||
        ts.isImportClause(p) ||
        ts.isNamespaceImport(p) ||
        ts.isExportSpecifier(p) ||
        (ts.isVariableDeclaration(p) && p.name === n) ||
        false;
      // Binding names inside destructuring patterns are declarations.
      let inBinding = false;
      for (let q: ts.Node | undefined = p; q; q = q.parent) {
        if (
          ts.isBindingElement(q) ||
          ts.isObjectBindingPattern(q) ||
          ts.isArrayBindingPattern(q)
        ) {
          inBinding = true;
          break;
        }
        if (ts.isVariableDeclaration(q) || ts.isParameter(q)) break;
        if (ts.isExpression(q) || ts.isStatement(q)) break;
      }
      if (!skip && !inBinding && !declared.has(n.text) && !GLOBALS.has(n.text))
        undef.add(n.text);
      return;
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return [...undef].sort();
}

function svelteFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...svelteFiles(p));
    else if (p.endsWith(".svelte")) out.push(p);
  }
  return out;
}

describe("Send and Receive screens have no undefined names", () => {
  const root = join(process.cwd(), "src/routes/(app)");
  const files = [
    ...svelteFiles(join(root, "send")),
    ...svelteFiles(join(root, "receive")),
  ];

  it("finds the Send and Receive screens", () => {
    expect(files.some((f) => f.includes("send/[...text]"))).toBe(true);
    expect(files.some((f) => f.includes("receive/"))).toBe(true);
  });

  for (const file of files) {
    const rel = file.slice(process.cwd().length + 1);
    // The Nostr zap screen is disabled (Nostr is not used) and is left as is.
    if (rel.includes("/send/zap/")) continue;
    it(rel + " only uses declared or imported names", () => {
      expect(undefinedNames(file)).toEqual([]);
    });
  }
});
