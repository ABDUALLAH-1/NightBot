// Finds texts people can see, so tests can check that each one is translated (docs/adr/0002).
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const isLiteral = (n) =>
  ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n) || ts.isJsxText(n);
const isFile = (name) => /\.tsx?$/.test(name) && !/\.(test|d)\.tsx?$/.test(name);

/** The words of a text, with a stand-in for each inserted value. */
function sample(node) {
  if (!ts.isTemplateExpression(node)) return node.text;
  return node.head.text + node.templateSpans.map((span) => `X1${span.literal.text}`).join('');
}

/** Like `sample`, with one text for each side of `${accepted ? 'Accepted' : 'Denied'}`. */
function variants(node) {
  if (!ts.isTemplateExpression(node)) return [node.text];
  return node.templateSpans.reduce(
    (texts, span) => {
      const choice = ts.isConditionalExpression(span.expression) ? span.expression : null;
      const values = choice && isLiteral(choice.whenTrue) ? [choice.whenTrue, choice.whenFalse].map(sample) : ['X1'];
      return texts.flatMap((text) => values.map((value) => text + value + span.literal.text));
    },
    [node.head.text]
  );
}

function sources(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory())
      return ['__tests__', 'i18n', 'node_modules', 'dist'].includes(entry.name) ? [] : sources(full);
    if (!isFile(entry.name)) return [];
    const kind = full.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    return [ts.createSourceFile(full, fs.readFileSync(full, 'utf8'), ts.ScriptTarget.Latest, true, kind)];
  });
}

const walk = (node, visit) => {
  if (visit(node) !== false) ts.forEachChild(node, (child) => walk(child, visit));
};
const where = (file, node, text) =>
  `${path.basename(file.fileName)}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${text.trim()}`;
const calls = (node) => (ts.isCallExpression(node) ? node.expression.getText() : '');
const insideFunction = (node) => {
  for (let p = node.parent; p; p = p.parent) if (ts.isFunctionLike(p)) return true;
  return false;
};

/** Every string in the source files under a folder, to find translations nothing uses any more. */
export function allStrings(dir) {
  const found = new Set();
  for (const file of sources(dir)) {
    walk(file, (node) => {
      if (isLiteral(node)) found.add(sample(node));
    });
  }
  return found;
}

const TEXT_ATTRIBUTES = /^(label|hint|placeholder|title|aria-label|alt|caption|description|subtitle|emptyText)$/;
const SHOWN_CALLS = /^(toast\.\w+|setLoadError|errors\.push|(window\.)?confirm)$/;
const hasWords = (text) => /[A-Za-z]{2,}/.test(text.replace(/\{[^}]*\}|https?:\S+|\S+\.(com|gg)\S*/g, ''));
/** Names and samples that are the same in every language. */
const SAME_EVERYWHERE =
  /^(NightBot|Night|Bot|TM|All In One|Discord Bot|AR|EN|Ctrl K|English|HTTP X1|nb_\S+|my-community|rules|#\S+|\/|\.\w+)$/;

/** Dashboard texts that are shown without `tx`. */
export function unwrappedTexts(dir) {
  const found = [];
  for (const file of sources(dir)) {
    walk(file, (node) => {
      if (ts.isImportDeclaration(node) || ts.isTypeNode(node)) return false;
      if (/^(tx|txNodes|txListed|txWord|t)$/.test(calls(node))) return false;
      if (!isLiteral(node)) return true;
      const text = sample(node);
      if (!hasWords(text) || SAME_EVERYWHERE.test(text.trim())) return true;
      let parent = node.parent;
      let child = node;
      while (
        ts.isConditionalExpression(parent) ||
        ts.isParenthesizedExpression(parent) ||
        ts.isBinaryExpression(parent)
      ) {
        if (ts.isConditionalExpression(parent) && parent.condition === child) return true;
        if (ts.isBinaryExpression(parent) && !/^(\|\||\?\?|&&)$/.test(parent.operatorToken.getText())) return true;
        child = parent;
        parent = parent.parent;
      }
      const attribute = ts.isJsxAttribute(parent) ? parent : ts.isJsxAttribute(parent.parent) ? parent.parent : null;
      const shown = attribute
        ? TEXT_ATTRIBUTES.test(attribute.name.getText())
        : ts.isJsxText(node) || ts.isJsxExpression(parent) || SHOWN_CALLS.test(calls(parent));
      if (shown) found.push(where(file, node, text));
      return true;
    });
  }
  return found;
}

/** Translating at the top of a file would freeze the text in the first language. */
export function translatedTooEarly(dir) {
  const found = [];
  for (const file of sources(dir)) {
    walk(file, (node) => {
      if (/^(tx|txNodes|txListed|txWord|txOptions)$/.test(calls(node)) && !insideFunction(node)) {
        found.push(where(file, node, node.getText()));
      }
    });
  }
  return found;
}

/** Labels in lists at the top of dashboard files; `txListed` and `txOptions` look them up while drawing. */
export function listedTexts(dir) {
  const found = [];
  for (const file of sources(dir)) {
    walk(file, (node) => {
      if (!isLiteral(node) || ts.isJsxText(node) || insideFunction(node)) return;
      const { parent } = node;
      const labelled =
        ts.isPropertyAssignment(parent) && /^(label|desc|category|name|detail|action)$/.test(parent.name.getText());
      const option =
        ts.isArrayLiteralExpression(parent) &&
        parent.elements.length === 2 &&
        parent.elements[1] === node &&
        ts.isStringLiteral(parent.elements[0]);
      // Lowercase values are stored ones; `txWord` turns those into words.
      if ((labelled || option) && hasWords(node.text) && !/^[a-z_-]+$/.test(node.text)) found.push(node.text);
    });
  }
  return [...new Set(found)];
}

/** Messages the server sends to the dashboard: errors, and the lines of the usage log. */
export function serverMessages(dirs) {
  const found = new Set();
  const collect = (node) => {
    if (isLiteral(node)) {
      for (const text of variants(node)) if (/\s/.test(text)) found.add(text);
    } else if (ts.isConditionalExpression(node)) {
      collect(node.whenTrue);
      collect(node.whenFalse);
    } else if (ts.isBinaryExpression(node)) {
      collect(node.left);
      collect(node.right);
    }
  };
  for (const file of dirs.flatMap(sources)) {
    walk(file, (node) => {
      if (ts.isPropertyAssignment(node) && /^(message|summary)$/.test(node.name.getText())) collect(node.initializer);
      if (calls(node) === 'badRequest') collect(node.arguments[2]);
      if (calls(node) === 'log') collect(node.arguments[1]);
      if (calls(node) === 'warnings.push') collect(node.arguments[0]);
      if (ts.isReturnStatement(node) && node.expression) {
        const texts = ts.isConditionalExpression(node.expression)
          ? [node.expression.whenTrue, node.expression.whenFalse]
          : [node.expression];
        for (const text of texts) if (isLiteral(text) && /[.]$/.test(sample(text))) collect(text);
      }
    });
  }
  return [...found];
}

const BOT_OUTPUT =
  /(^|\.)(reply|send|followUp|editReply|update|edit|setLabel|setTitle|setDescription|setPlaceholder|refuse|privately|buildNightEmbed|buildModal|toReplyBody|post|emitGuildLog|addFields)$/;

/** Bot texts that go to Discord without `tr`. */
export function unwrappedBotTexts(dirs) {
  const found = [];
  for (const file of dirs.flatMap(sources)) {
    walk(file, (node) => {
      if (ts.isImportDeclaration(node) || ts.isTypeNode(node)) return false;
      if (/^(tr|trListed|trText|changed)$/.test(calls(node))) return false;
      if (!isLiteral(node)) return true;
      const text = sample(node);
      const words = text.replace(/`[^`]*`|X1/g, '');
      const readable = /[A-Za-z]{2,}[^A-Za-z]+[A-Za-z]{2,}|\*\*[A-Za-z]|^[A-Z][a-z]{2,}/.test(words);
      if (!readable || /^nb_|\.txt$/.test(text)) return true;
      let child = node;
      for (let p = node.parent; p && !ts.isBlock(p); child = p, p = p.parent) {
        if (ts.isBinaryExpression(p) && /^[=!]==?$/.test(p.operatorToken.getText())) return true;
        if (ts.isElementAccessExpression(p) || (ts.isConditionalExpression(p) && p.condition === child)) return true;
        if (ts.isPropertyAssignment(p) && p.name === child) return true;
        if (!ts.isCallExpression(p)) continue;
        if (BOT_OUTPUT.test(calls(p)) && p.expression !== child) found.push(where(file, node, sample(node)));
        if (!/^(\w+\.)?(join|trim|slice|filter|map|catch)$/.test(calls(p).split('.').slice(-2).join('.'))) return true;
      }
      return true;
    });
  }
  return found;
}
