const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '../src');
const dictionaryFile = path.join(root, 'i18n/zh-CN.ts');
const parse = file => ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
const dictionary = new Map();
const errors = [];
const report = (file, node, message) => errors.push(`${path.relative(root, file.fileName)}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${message}`);
function walk(node, fn) { fn(node); ts.forEachChild(node, child => walk(child, fn)); }
const dict = parse(dictionaryFile);
walk(dict, node => {
  if (!ts.isPropertyAssignment(node) || !ts.isStringLiteral(node.name) || !ts.isStringLiteral(node.initializer)) return;
  const key = node.name.text, value = node.initializer.text;
  if (dictionary.has(key)) report(dict, node, `Duplicate translation: ${key}`);
  dictionary.set(key, value);
  if (!value.trim() && key !== 's') report(dict, node, `Empty translation: ${key}`);
  const slots = text => [...text.matchAll(/\{\{\s*([^}]+?)\s*\}\}/g)].map(match => match[1]).sort().join('|');
  if (slots(key) !== slots(value)) report(dict, node, `Interpolation mismatch: ${key}`);
});
const allowed = /^(AgentScope(?: Service)?|ASDP|SSE|MCP|GitHub|KB|AgentTask|AGENTS\.md|MCP_TOKEN|defaultAgentId|mcpServers|environment_variable|[\W\d_]+)$/;
const technical = /^(?:⌘K|v|· v|USER|PT30S|agentscope\.json|https?:\/\/\S+|(?:workspace|subagents|\/hooks)\/\S+|\/SKILL\.md|run\.input\.request|repository-reviewer|default-local|skill-name)$/;
const human = value => !technical.test(value.trim()) && /[a-zA-Z\u4e00-\u9fff]/.test(value) && !allowed.test(value.trim());
function scan(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) { if (entry.name !== 'i18n') scan(file); continue; }
    if (!/\.tsx?$/.test(file) || /\.(test|spec)\./.test(file)) continue;
    const source = parse(file);
    walk(source, node => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && ['translate', 't'].includes(node.expression.text)) {
        const key = node.arguments[0];
        if (key && ts.isStringLiteral(key) && !dictionary.has(key.text)) report(source, key, `Missing translation: ${key.text}`);
      }
      if (ts.isJsxText(node) && human(node.text.trim())) report(source, node, `Untranslated JSX text: ${node.text.trim()}`);
      if (ts.isJsxAttribute(node) && /^(title|placeholder|aria-label)$/.test(node.name.getText()) && node.initializer && ts.isStringLiteral(node.initializer) && human(node.initializer.text)) report(source, node, `Untranslated ${node.name.getText()}: ${node.initializer.text}`);
    });
  }
}
scan(root);
if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
else console.log(`i18n source checks passed (${dictionary.size} Chinese translations).`);
