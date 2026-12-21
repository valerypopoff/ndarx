/**
 * Compatibility namespace for the experimental `p2Array` export.
 *
 * The construction/grid slice lives in `p2-array.ts`; deferred array helpers
 * remain implemented by `p2-core.ts` until their own domain extraction. Keep
 * this adapter thin so the real domain module never depends on the barrel.
 */

export * from './p2-array.js';
export {
  diagflat,
  tri,
  tile,
  repeat,
  append,
  delete_,
  insert,
  resize,
  trim_zeros,
  pad,
  choose,
  place,
  put,
  putmask,
  fill_diagonal,
  mask_indices,
} from './p2-core.js';
