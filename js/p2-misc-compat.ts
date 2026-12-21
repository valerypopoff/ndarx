/**
 * Compatibility namespace for miscellaneous helpers.
 *
 * The characterized iteration/broadcast/runtime slice lives in `p2-misc.ts`.
 * This adapter combines focused owners with the remaining `p2-core.ts` long
 * tail until each helper has its own characterized domain and tests.
 */

export * from './p2-misc.js';
export { partition, argpartition, lexsort } from './p2-stats.js';
export {
  block,
  dstack,
  columnStack,
  rowStack,
  vsplit,
  hsplit,
  dsplit,
  unstack,
} from './p2-stack.js';
export {
  nanToNum,
  applyAlongAxis,
  vectorize,
  select,
  convolve,
  correlate,
  interp,
  piecewise,
  apply_over_axes,
  info,
  source,
  lookfor,
  finfo,
  iinfo,
  promote_types,
  result_type,
  can_cast,
  intp,
  uintp,
  NumpyError,
  AxisError,
  DTypePromotionError,
  exceptions,
  to_dlpack,
  from_dlpack,
  array_api,
  unwrap,
  angle,
  real_if_close,
  meshgrid,
  frompyfunc,
  delete_ as delete,
  char,
  datetime_as_string,
  busday_offset,
  busday_count,
  is_busday,
  polynomial,
  bartlett,
  hanning,
  hamming,
  blackman,
  kaiser,
  emath,
  seterr,
  geterr,
  errstate,
  packbits,
  unpackbits,
  testing,
} from './p2-core.js';
export type {
  DLPackCapsuleLike,
  FInfoResult,
  IInfoResult,
} from './p2-core.js';
