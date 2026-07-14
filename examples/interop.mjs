import { createRequire } from 'node:module';

// This exact file is also executed from retained-package consumers.
const require = createRequire(import.meta.url);
const {
  fromFloat64Array,
  frombuffer,
  toBuffer,
  toTypedArray,
  tolist,
} = require('ndarx');

const source = new Float64Array([1.5, 2.5, 3.5, 4.5]);
const matrix = fromFloat64Array(source, [2, 2]);

// Interop is copy-based in the alpha contract. Mutating the JavaScript input
// after construction must not mutate the ndarray.
source[0] = 99;

const typedCopy = toTypedArray(matrix);
const binaryCopy = toBuffer(matrix);
const binaryRoundtrip = frombuffer(
  binaryCopy,
  { dtype: 'float64' },
).reshape([2, 2]);

console.log('typed array:', typedCopy.constructor.name, Array.from(typedCopy));
console.log('buffer bytes:', binaryCopy.byteLength);
console.log('roundtrip:', tolist(binaryRoundtrip));
