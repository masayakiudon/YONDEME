import { parseExpression } from 'vega-expression';

type Node = ReturnType<typeof parseExpression>;
type Numeric = (x: number) => number;

// Evaluate a small numeric subset only. Neither code nor user field names enter Vega.
export function formula(source: string, field: string, parameter?: { name: string; value: number }): Numeric {
  if (source.length > 512 || /[\x60'"\\]/.test(source)) throw Error('Unsupported formula');
  let budget = 80;
  function compile(node: Node): Numeric {
    if (--budget < 0) throw Error('Formula too complex');
    if (node.type === 'Literal' && typeof node.value === 'number' && Number.isFinite(node.value)) {
      const n = node.value;
      return () => n;
    }
    if (node.type === 'Identifier' && parameter && node.name === parameter.name) return () => parameter.value;
    if (node.type === 'MemberExpression' && !node.computed &&
        node.object.type === 'Identifier' && node.object.name === 'datum' &&
        node.property.type === 'Identifier' && node.property.name === field) return x => x;
    if (node.type === 'UnaryExpression' && node.operator === '-') {
      const a = compile(node.argument);
      return x => -a(x);
    }
    if (node.type === 'BinaryExpression' && node.left.type !== 'PrivateIdentifier') {
      const a = compile(node.left), b = compile(node.right);
      switch (node.operator) {
        case '+': return x => a(x) + b(x);
        case '-': return x => a(x) - b(x);
        case '*': return x => a(x) * b(x);
        case '/': return x => a(x) / b(x);
        case '<': return x => Number(a(x) < b(x));
        case '>': return x => Number(a(x) > b(x));
        case '>=': return x => Number(a(x) >= b(x));
        case '<=': return x => Number(a(x) <= b(x));
        case '==': case '===': return x => Number(a(x) === b(x));
      }
    }
    if (node.type === 'ConditionalExpression') {
      const test = compile(node.test), yes = compile(node.consequent), no = compile(node.alternate);
      return x => test(x) ? yes(x) : no(x);
    }
    if (node.type === 'CallExpression' && node.callee.type === 'Identifier') {
      const args = node.arguments.map(arg => {
        if (arg.type === 'SpreadElement') throw Error('Unsupported argument');
        return compile(arg);
      });
      const [a, b] = args;
      if (args.length === 2) {
        switch (node.callee.name) {
          case 'min': return x => Math.min(a(x), b(x));
          case 'max': return x => Math.max(a(x), b(x));
          case 'pow': return x => Math.pow(a(x), b(x));
        }
      }
      if (args.length === 1) {
        switch (node.callee.name) {
          case 'abs': return x => Math.abs(a(x));
          case 'sqrt': return x => Math.sqrt(a(x));
          case 'sin': return x => Math.sin(a(x));
          case 'cos': return x => Math.cos(a(x));
        }
      }
    }
    throw Error('Unsupported formula');
  }
  return compile(parseExpression(source));
}
