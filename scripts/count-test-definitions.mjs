import ts from 'typescript';

// Count declarations once, regardless of how many cases Vitest expands.
// A text search also counts RegExp.test(), comments and embedded test sources.
export function countTestDefinitions(source) {
  const file = ts.createSourceFile('spec.ts', source, ts.ScriptTarget.Latest);
  let count = 0;
  function visit(node) {
    if (ts.isCallExpression(node)) {
      let callee = node.expression;
      if (ts.isCallExpression(callee) && ts.isPropertyAccessExpression(callee.expression)
          && ['each', 'runIf', 'skipIf'].includes(callee.expression.name.text)) {
        callee = callee.expression.expression;
      }
      if (ts.isIdentifier(callee) && (callee.text === 'it' || callee.text === 'test')) count++;
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return count;
}
