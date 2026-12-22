/** Exact filesystem ownership snapshots; these do not authenticate an external writer. */
import { lstatSync } from 'node:fs';

export const evidencePathState = (path) => lstatSync(path, { bigint: true });
const equalFields = (left, right, fields) => fields.every((key) =>
  typeof left?.[key] === 'bigint' && typeof right?.[key] === 'bigint' && left[key] === right[key]);
export const sameEvidenceIdentity = (left, right) => equalFields(left, right, ['dev', 'ino']);
export const sameEvidenceFile = (left, right) => equalFields(left, right, ['dev', 'ino', 'size', 'mtimeNs', 'ctimeNs']);
