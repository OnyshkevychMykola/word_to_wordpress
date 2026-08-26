export type WpBlock = {
  name: string;
  attrs: Record<string, unknown>;
  innerBlocks: WpBlock[];
  innerHTML: string;
  raw: string;
};

function parseJsonObject(source: string, start: number): { value: Record<string, unknown>; end: number } {
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < source.length; i++) {
    const ch = source[i]!;
    if (inString) {
      if (escape) escape = false;
      else if (ch === "\\") escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        return { value: JSON.parse(source.slice(start, i + 1)) as Record<string, unknown>, end: i + 1 };
      }
    }
  }
  throw new Error("Unclosed Gutenberg attribute JSON.");
}

type Token =
  | { kind: "open"; name: string; attrs: Record<string, unknown>; selfClosing: boolean; start: number; end: number }
  | { kind: "close"; name: string; start: number; end: number };

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  const re = /<!--\s+(\/)?wp:([\w/-]+)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(source))) {
    const start = match.index;
    const isClose = Boolean(match[1]);
    const name = match[2]!;
    let i = re.lastIndex;
    while (source[i] === " " || source[i] === "\t") i++;
    let attrs: Record<string, unknown> = {};
    if (!isClose && source[i] === "{") {
      const parsed = parseJsonObject(source, i);
      attrs = parsed.value;
      i = parsed.end;
      while (source[i] === " " || source[i] === "\t") i++;
    }
    const selfClosing = !isClose && source[i] === "/";
    if (selfClosing) i++;
    while (source[i] === " " || source[i] === "\t") i++;
    if (source.slice(i, i + 3) !== "-->") {
      const close = source.indexOf("-->", i);
      if (close === -1) throw new Error("Unclosed Gutenberg comment.");
      i = close;
    }
    const end = i + 3;
    re.lastIndex = end;
    tokens.push(
      isClose
        ? { kind: "close", name, start, end }
        : { kind: "open", name, attrs, selfClosing, start, end },
    );
  }
  return tokens;
}

export function parseGutenberg(source: string): WpBlock[] {
  const tokens = tokenize(source);
  const roots: WpBlock[] = [];
  const stack: Array<WpBlock & { _start: number; _innerStart: number }> = [];

  const attach = (block: WpBlock) => {
    const parent = stack[stack.length - 1];
    if (parent) parent.innerBlocks.push(block);
    else roots.push(block);
  };

  for (const token of tokens) {
    if (token.kind === "open") {
      const block: WpBlock & { _start: number; _innerStart: number } = {
        name: token.name.includes("/") ? token.name : `core/${token.name}`,
        attrs: token.attrs,
        innerBlocks: [],
        innerHTML: "",
        raw: source.slice(token.start, token.end),
        _start: token.start,
        _innerStart: token.end,
      };
      attach(block);
      if (!token.selfClosing) stack.push(block);
      continue;
    }
    const open = stack.pop();
    if (!open) throw new Error(`Unexpected close for wp:${token.name}.`);
    const expected = open.name.replace(/^core\//, "");
    if (token.name !== expected && token.name !== open.name) {
      throw new Error(`Mismatched Gutenberg close: expected ${open.name}, got ${token.name}.`);
    }
    open.innerHTML = source.slice(open._innerStart, token.start);
    open.raw = source.slice(open._start, token.end);
  }

  if (stack.length > 0) throw new Error("Unclosed Gutenberg block.");
  return roots;
}

export function containsBlock(block: WpBlock, name: string): boolean {
  if (block.name === name) return true;
  return block.innerBlocks.some((child) => containsBlock(child, name));
}

export function findBlocks(blocks: WpBlock[], name: string): WpBlock[] {
  const found: WpBlock[] = [];
  const walk = (nodes: WpBlock[]) => {
    for (const node of nodes) {
      if (node.name === name) found.push(node);
      walk(node.innerBlocks);
    }
  };
  walk(blocks);
  return found;
}

export function acfData(block: WpBlock): Record<string, unknown> {
  const data = block.attrs.data;
  return data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
}
