import { readdirSync, readFileSync } from "node:fs";
import { extname, join, relative } from "node:path";

import ts from "typescript";

const roots = ["api", "scripts", "src", "tests"];
const extensions = new Set([".ts", ".tsx", ".mts", ".cts"]);
const violations = [];

function sourceFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return sourceFiles(path);
    }
    return extensions.has(extname(entry.name)) ? [path] : [];
  });
}

function returnedExpression(node) {
  if (ts.isArrowFunction(node) && !ts.isBlock(node.body)) {
    return node.body;
  }
  if (node.body && ts.isBlock(node.body) && node.body.statements.length === 1) {
    const statement = node.body.statements[0];
    if (statement && ts.isReturnStatement(statement)) {
      return statement.expression;
    }
  }
  return undefined;
}

function checkFunction(node, sourceFile, filename) {
  const expression = returnedExpression(node);
  if (!expression || (!ts.isAsExpression(expression) && !ts.isTypeAssertionExpression(expression))) {
    return;
  }
  if (ts.isAsExpression(expression) && ts.isConstTypeReference(expression.type)) {
    return;
  }
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
  violations.push(`${relative(process.cwd(), filename)}:${line + 1}:${character + 1} casting-only wrapper`);
}

function visit(node, sourceFile, filename) {
  if (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node)
  ) {
    checkFunction(node, sourceFile, filename);
  }
  ts.forEachChild(node, (child) => visit(child, sourceFile, filename));
}

for (const root of roots) {
  for (const filename of sourceFiles(root)) {
    const sourceFile = ts.createSourceFile(filename, readFileSync(filename, "utf8"), ts.ScriptTarget.Latest, true);
    visit(sourceFile, sourceFile, filename);
  }
}

if (violations.length) {
  process.stderr.write(`Casting-only wrappers are not allowed:\n${violations.join("\n")}\n`);
  process.exitCode = 1;
}
